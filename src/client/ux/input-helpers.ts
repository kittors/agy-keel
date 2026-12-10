import type { KeelClientBoot } from '../types.d.ts';
import { compressImageBatch, redispatchFilesEvent, shouldCompressImageFile } from './image-compress.ts';

const ONE_MIB = 1024 * 1024;
const MAX_PASTE_BYTES = 32 * ONE_MIB;
const MAX_PASTE_FILE_BYTES = 64 * ONE_MIB;
const SSH_VALUE_FLAGS = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w', '-B']);

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif', 'tif', 'tiff', 'svg', 'ico', 'jfif']);
const MEDIA_EXTS = new Set(['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'flv', 'wmv', 'mpeg', 'mpg', '3gp', 'mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg', 'opus']);
const DOC_DATA_EXTS = new Set(['xlsx', 'xls', 'xlsm', 'xlsb', 'csv', 'tsv', 'numbers', 'ods', 'docx', 'doc', 'pptx', 'ppt', 'pages', 'key', 'pdf', 'rtf', 'epub', 'parquet', 'sqlite', 'sqlite3', 'db', 'sql', 'jsonl', 'ndjson', 'har', 'pcap', 'log']);
const ARCHIVE_BIN_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'pkg', 'iso', 'bin', 'exe', 'apk', 'ipa', 'wasm']);

function tokenizeShell(raw: string): string[] {
  const out: string[] = [];
  let cur = '', quote: '"' | "'" | '' = '', escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) { cur += ch; escaped = false; continue; }
    if (ch === '\\' && quote !== "'") { escaped = true; continue; }
    if (quote) { if (ch === quote) quote = ''; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) { if (cur) { out.push(cur); cur = ''; } continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export function parseSshCommandToTarget(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 1024 || /\r?\n/.test(trimmed)) return null;
  const tokens = tokenizeShell(trimmed);
  if (tokens.length === 0) return null;
  let idx = 0;
  while (idx < tokens.length) {
    const tk = tokens[idx];
    if (tk === 'sshpass') {
      idx++;
      if (tokens[idx] === '-p' || tokens[idx] === '-f' || tokens[idx] === '-d') idx += 2;
      else if (tokens[idx]?.startsWith('-p')) idx++;
      continue;
    }
    if (tk === 'env' || tk === 'sudo' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tk)) { idx++; continue; }
    break;
  }
  if (!/^(?:\/[^\s]+\/)?ssh$/i.test(tokens[idx] || '')) return null;
  idx++;
  let user = '', port = '', hostToken = '';
  while (idx < tokens.length) {
    const tk = tokens[idx];
    if (tk === '--') { idx++; break; }
    if (tk.startsWith('-') && tk.length >= 2) {
      if (tk === '-p' && tokens[idx + 1]) { port = tokens[idx + 1].trim(); idx += 2; continue; }
      if (/^-p\d+$/.test(tk)) { port = tk.slice(2); idx++; continue; }
      if (tk === '-l' && tokens[idx + 1]) { user = tokens[idx + 1].trim(); idx += 2; continue; }
      idx += SSH_VALUE_FLAGS.has(tk) ? 2 : 1;
      continue;
    }
    hostToken = tk; break;
  }
  if (!hostToken && idx < tokens.length) hostToken = tokens[idx];
  if (!hostToken) return null;
  let cleanHost = hostToken.replace(/^ssh:\/\//i, '').replace(/\/.*$/, '');
  const atIdx = cleanHost.lastIndexOf('@');
  if (atIdx > 0) {
    const rawUser = cleanHost.slice(0, atIdx);
    user = rawUser.includes(':') ? rawUser.slice(0, rawUser.indexOf(':')) : rawUser;
    cleanHost = cleanHost.slice(atIdx + 1);
  }
  const hostPortMatch = /^(\[[0-9a-fA-F:]+\]|[^:\s]+):(\d{1,5})$/.exec(cleanHost);
  if (hostPortMatch) { cleanHost = hostPortMatch[1]; if (!port) port = hostPortMatch[2]; }
  if (!cleanHost || !/^[a-zA-Z0-9._:\-\[\]]+$/.test(cleanHost)) return null;
  const portNum = port ? Number(port) : 0;
  const validPort = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 && portNum !== 22 ? String(portNum) : '';
  return `${user ? `${user}@` : ''}${cleanHost}${validPort ? `:${validPort}` : ''}`;
}

export function inferTextPasteExt(rawText: string): string {
  const t = String(rawText || '').trim();
  if (!t) return 'txt';
  if (((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) && t.length <= 2 * ONE_MIB) {
    try { JSON.parse(t); return 'json'; } catch {}
  }
  const lines = t.split(/\r?\n/).filter(l => l.trim().length > 0).slice(0, 8);
  if (lines.length >= 3 && lines.every(l => l.includes('\t'))) return 'tsv';
  if (lines.length >= 4) {
    const cols = lines.map(l => l.split(',').length);
    if (cols[0] >= 2 && cols[0] <= 40 && cols.every(c => c === cols[0])) return 'csv';
  }
  if (/^(?:--[^\n]*\n\s*)*(?:SELECT|WITH|INSERT\s+INTO|UPDATE\s+\w+|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(t)) {
    return 'sql';
  }
  if (/^#{1,3}\s+\S/m.test(t) && (/(?:^|\n)[-*+]\s+\S/.test(t) || /```/.test(t))) return 'md';
  return 'txt';
}

export function isImageLikeFile(file: { name?: string; type?: string }): boolean {
  const mime = String(file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const name = String(file?.name || '').trim();
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  return IMAGE_EXTS.has(ext);
}

export function shouldCollapseFileToLink(
  file: { name?: string; type?: string; size?: number },
  maxInlineBytes = 2 * ONE_MIB
): { collapse: boolean; reason: 'media' | 'document' | 'archive' | 'oversize' | 'keep' } {
  // 图片始终走原生图片上传（含微信高清原图），绝不按体积误压成链接
  if (isImageLikeFile(file)) return { collapse: false, reason: 'keep' };
  const name = String(file?.name || '').trim();
  const mime = String(file?.type || '').toLowerCase();
  const size = Math.max(0, Number(file?.size) || 0);
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';

  if (mime.startsWith('video/') || mime.startsWith('audio/') || MEDIA_EXTS.has(ext)) return { collapse: true, reason: 'media' };
  if (DOC_DATA_EXTS.has(ext) || mime === 'application/pdf' || /spreadsheet|excel|wordprocessingml|presentationml/.test(mime) || mime === 'text/csv' || mime === 'text/tab-separated-values') return { collapse: true, reason: 'document' };
  if (ARCHIVE_BIN_EXTS.has(ext) || mime === 'application/zip' || mime === 'application/x-tar' || mime === 'application/gzip') return { collapse: true, reason: 'archive' };
  if (size > Math.max(256 * 1024, maxInlineBytes)) return { collapse: true, reason: 'oversize' };
  return { collapse: false, reason: 'keep' };
}

export function shouldCollapseImageBatchToPaths(
  files: ReadonlyArray<{ name?: string; type?: string }>,
  enabled: boolean,
  threshold = 9
): boolean {
  if (!enabled) return false;
  const limit = Math.max(2, Math.min(50, Number(threshold) || 9));
  let imgCount = 0;
  for (const f of files) {
    if (isImageLikeFile(f)) imgCount++;
  }
  return imgCount > limit;
}

export function isEphemeralSandboxPath(rawPath: string): boolean {
  const norm = String(rawPath || '').replace(/\\/g, '/');
  return !/\/agy-keel-paste(?:-\d+)?\//i.test(norm) && /\/Library\/Containers\/|\/var\/folders\/|\/temp\/RWTemp\/|\/AppData\/Local\/Temp\//i.test(norm);
}

export function formatFileLinkSnippet(absPath: string): string {
  const normalized = String(absPath || '').trim().replace(/\\/g, '/');
  return normalized || '';
}

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const TOAST_ID = 'agy-keel-ux-toast';
  let pasteListener: ((e: ClipboardEvent) => void) | null = null;
  let dropListener: ((e: DragEvent) => void) | null = null;
  let bypassSynthetic = false;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showHint = (msg: string): void => {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 2400);
  };

  const fmtBytes = (n: number): string => (
    n >= ONE_MIB ? `${(n / ONE_MIB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
  );

  const setNativeInputValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const isSshHostInput = (el: HTMLElement): boolean => {
    if (!(el instanceof HTMLInputElement)) return false;
    const meta = [el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('name'), el.id, el.getAttribute('data-testid')].join(' ').toLowerCase();
    if (/ssh|host|user@host|remote/.test(meta)) return true;
    const dialog = el.closest('[role="dialog"]');
    if (dialog && /\bssh\b/i.test((dialog.textContent || '').slice(0, 300))) {
      const inputs = [...dialog.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')];
      return inputs[0] === el;
    }
    return false;
  };

  const isChatComposerTarget = (el: HTMLElement): boolean => Boolean(
    el.closest('[data-testid="agent-input-box"]')
    || el.matches('[aria-label="Message input"], [data-agy-original-aria-label="Message input"], textarea')
    || (el.isContentEditable && el.closest('form, main'))
  );

  const insertPlainText = (target: HTMLElement, snippet: string): void => {
    target.focus();
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      setNativeInputValue(target, target.value.slice(0, start) + snippet + target.value.slice(end));
      return;
    }
    try { document.execCommand('insertText', false, snippet); } catch {}
  };

  const resolveNativeFilePath = (f: File): string => {
    try {
      const native = (window as unknown as { electronNative?: { getPathForFile?: (file: File) => string } }).electronNative;
      return native?.getPathForFile?.(f) || (f as File & { path?: string }).path || '';
    } catch {
      return '';
    }
  };

  const extractUriListPaths = (dt: DataTransfer | null): string[] => {
    if (!dt) return [];
    const out: string[] = [];
    for (const ln of (dt.getData('text/uri-list') || '').split(/\r?\n/)) {
      const s = ln.trim();
      if (!s || s.startsWith('#') || !/^file:\/\//i.test(s)) continue;
      try { out.push(decodeURIComponent(s.replace(/^file:\/\//i, '')).replace(/^\/([A-Za-z]:\/)/, '$1')); } catch { out.push(s.replace(/^file:\/\//i, '').replace(/^\/([A-Za-z]:\/)/, '$1')); }
    }
    return out;
  };
  const collapseLongTextToLink = (target: HTMLElement, text: string, bytes: number): void => {
    void api.apiFetch<{ ok?: boolean; path?: string; name?: string }>('/api/ux/paste-attachment', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text, ext: inferTextPasteExt(text) })
    }).then(saved => {
      if (saved?.ok && saved.path) {
        insertPlainText(target, `${formatFileLinkSnippet(saved.path)}\n`);
        showHint(`长文本（${fmtBytes(bytes)}）已自动保存为本地文件，避免上下文溢出`);
      } else insertPlainText(target, text);
    });
  };

  const resolveOrPersistFile = async (f: File): Promise<{ path: string; bytes: number; name: string } | null> => {
    const nativePath = resolveNativeFilePath(f);
    if (nativePath && !isEphemeralSandboxPath(nativePath)) {
      return { path: nativePath, bytes: f.size || 0, name: f.name || nativePath.split(/[\\/]/).pop() || 'file' };
    }
    if ((f.size || 0) > MAX_PASTE_FILE_BYTES) {
      if (nativePath) return { path: nativePath, bytes: f.size || 0, name: f.name || nativePath.split(/[\\/]/).pop() || 'file' };
      showHint(`${f.name || '文件'} 超过 64 MB，请在文件管理器中复制或直接拖入文件`);
      return null;
    }
    const saved = await api.apiFetch<{ ok?: boolean; path?: string; name?: string; bytes?: number }>(
      `/api/ux/paste-file?name=${encodeURIComponent(f.name || 'pasted-file.bin')}`,
      { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }
    );
    if (saved?.ok && saved.path) return { path: saved.path, bytes: saved.bytes || f.size || 0, name: saved.name || f.name || 'file' };
    if (nativePath) return { path: nativePath, bytes: f.size || 0, name: f.name || nativePath.split(/[\\/]/).pop() || 'file' };
    return null;
  };

  const collapseFilesToLinks = (target: HTMLElement, files: File[], plainPathMode = false): void => {
    void Promise.all(files.map(resolveOrPersistFile)).then(results => {
      const okList = results.filter((x): x is { path: string; bytes: number; name: string } => Boolean(x && x.path));
      if (!okList.length) return;
      insertPlainText(target, `${okList.map(x => formatFileLinkSnippet(x.path)).join('\n')}\n`);
      if (plainPathMode) {
        showHint(`已将 ${okList.length} 张图片转为本机绝对路径`);
        return;
      }
      const totalBytes = okList.reduce((s, x) => s + x.bytes, 0);
      const sz = totalBytes > 0 ? `（${okList.length > 1 ? '共 ' : ''}${fmtBytes(totalBytes)}）` : '';
      showHint(okList.length === 1 ? `已将 ${okList[0].name}${sz} 转为本地文件路径，避免上下文溢出` : `已将 ${okList.length} 个文件${sz}转为本地文件路径`);
    });
  };

  const unbind = (): void => {
    if (pasteListener) { document.removeEventListener('paste', pasteListener, true); pasteListener = null; }
    if (dropListener) { document.removeEventListener('drop', dropListener, true); dropListener = null; }
  };

  const bind = (boot: KeelClientBoot | null): void => {
    unbind();
    const ux = boot?.config?.ux;
    if (!ux || (!ux.sshPasteParse && !ux.pasteCollapse && !ux.fileLinkPaste && !ux.imageBatchToPath && !ux.imageCompress)) return;
    const threshold = Math.max(500, Number(ux.pasteCollapseThreshold) || 2000);
    const maxFileBytes = Math.max(1, Math.min(32, Number(ux.fileLinkMaxMb) || 2)) * ONE_MIB;
    const imgBatchEnabled = Boolean(ux.imageBatchToPath);
    const imgBatchLimit = Math.max(2, Math.min(50, Number(ux.imageBatchThreshold) || 9));
    const imgCompressEnabled = Boolean(ux.imageCompress);
    const imgCompressQuality = Math.max(55, Math.min(95, Number(ux.imageCompressQuality) || 85));

    const compressAndRedispatchImages = (target: HTMLElement, kind: 'paste' | 'drop', files: File[]): void => {
      void compressImageBatch(files, imgCompressEnabled, imgCompressQuality).then(({ outFiles, shrunkCount, beforeBytes, afterBytes }) => {
        try { bypassSynthetic = true; redispatchFilesEvent(target, kind, outFiles); }
        finally { bypassSynthetic = false; }
        if (shrunkCount > 0) {
          const pct = beforeBytes > 0 ? Math.max(1, Math.round((1 - afterBytes / beforeBytes) * 100)) : 0;
          showHint(`${shrunkCount === 1 ? '图片已高清压缩' : `${shrunkCount} 张图片已高清压缩`}：${fmtBytes(beforeBytes)} → ${fmtBytes(afterBytes)}（节省 ${pct}%）`);
        }
      });
    };

    const tryInterceptFiles = (e: Event, kind: 'paste' | 'drop', target: HTMLElement, files: File[]): boolean => {
      if (!files.length) return false;
      if (shouldCollapseImageBatchToPaths(files, imgBatchEnabled, imgBatchLimit)) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        collapseFilesToLinks(target, files, true);
        return true;
      }
      if (ux.fileLinkPaste && files.some(f => shouldCollapseFileToLink(f, maxFileBytes).collapse)) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        collapseFilesToLinks(target, files, false);
        return true;
      }
      if (imgCompressEnabled && files.some(f => shouldCompressImageFile(f, { enabled: true }))) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        compressAndRedispatchImages(target, kind, files);
        return true;
      }
      return false;
    };

    pasteListener = e => {
      if (bypassSynthetic) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target) return;
      const dt = e.clipboardData;
      const text = dt?.getData('text/plain') || '';

      if (ux.sshPasteParse && text && isSshHostInput(target)) {
        const parsed = parseSshCommandToTarget(text);
        if (parsed) {
          e.preventDefault(); e.stopPropagation();
          setNativeInputValue(target as HTMLInputElement, parsed);
          showHint(`已提取 SSH 目标：${parsed}`);
          return;
        }
      }
      if (!isChatComposerTarget(target)) return;

      const files = dt?.files ? [...dt.files] : [];
      if (ux.pasteCollapse && text.length >= threshold) {
        const bytes = new Blob([text]).size;
        const onlySyntheticImg = files.length > 0 && files.every(f => !resolveNativeFilePath(f) && isImageLikeFile(f));
        if (files.length === 0 || onlySyntheticImg) {
          if (bytes > MAX_PASTE_BYTES) { showHint('粘贴文本超过 32 MiB 上限，保持原文粘贴'); return; }
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
          collapseLongTextToLink(target, text, bytes);
          return;
        }
      }

      if (tryInterceptFiles(e, 'paste', target, files)) return;

      const uriPaths = extractUriListPaths(dt);
      if (uriPaths.length > 0) {
        const uriItems = uriPaths.map(p => ({ name: p.split(/[\\/]/).pop() || p, path: p }));
        if (shouldCollapseImageBatchToPaths(uriItems, imgBatchEnabled, imgBatchLimit)) {
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
          insertPlainText(target, `${uriPaths.join('\n')}\n`);
          showHint(`已将 ${uriPaths.length} 张图片转为本机绝对路径`);
          return;
        }
        if (ux.fileLinkPaste) {
          const linkableUris = uriPaths.filter(p => shouldCollapseFileToLink({ name: p.split(/[\\/]/).pop() || p, size: 0 }, maxFileBytes).collapse);
          if (linkableUris.length > 0) {
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            insertPlainText(target, `${linkableUris.map(p => formatFileLinkSnippet(p)).join('\n')}\n`);
            showHint(`已将 ${linkableUris.length} 个本地文件转为文件路径`);
          }
        }
      }
    };

    dropListener = e => {
      if (bypassSynthetic) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target || !isChatComposerTarget(target)) return;
      const files = e.dataTransfer?.files ? [...e.dataTransfer.files] : [];
      tryInterceptFiles(e, 'drop', target, files);
    };

    document.addEventListener('paste', pasteListener, true);
    document.addEventListener('drop', dropListener, true);
  };

  api.registerSlice('ux-input', {
    init(_a, boot) { bind(boot); },
    onState(_s, boot) { bind(boot); },
    dispose() {
      unbind();
      if (toastTimer) clearTimeout(toastTimer);
    }
  });
}

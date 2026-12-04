import type { KeelClientBoot } from '../types.d.ts';

const ONE_MIB = 1024 * 1024;
const MAX_PASTE_BYTES = 32 * ONE_MIB;
const MAX_PASTE_FILE_BYTES = 64 * ONE_MIB;
const SSH_VALUE_FLAGS = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w', '-B']);

const MEDIA_EXTS = new Set(['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'flv', 'wmv', 'mpeg', 'mpg', '3gp', 'mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg', 'opus']);
const DOC_DATA_EXTS = new Set(['xlsx', 'xls', 'xlsm', 'xlsb', 'csv', 'tsv', 'numbers', 'ods', 'docx', 'doc', 'pptx', 'ppt', 'pages', 'key', 'pdf', 'rtf', 'epub', 'parquet', 'sqlite', 'sqlite3', 'db', 'sql', 'jsonl', 'ndjson', 'har', 'pcap', 'log']);
const ARCHIVE_BIN_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'pkg', 'iso', 'bin', 'exe', 'apk', 'ipa', 'wasm']);

function tokenizeShell(raw: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | '' = '';
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) { cur += ch; escaped = false; continue; }
    if (ch === '\\' && quote !== "'") { escaped = true; continue; }
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (cur) { out.push(cur); cur = ''; }
      continue;
    }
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
    if (tk === 'env' || tk === 'sudo') { idx++; continue; }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tk)) { idx++; continue; }
    break;
  }

  const head = tokens[idx] || '';
  if (!/^(?:\/[^\s]+\/)?ssh$/i.test(head)) return null;
  idx++;

  let user = '';
  let port = '';
  let hostToken = '';
  while (idx < tokens.length) {
    const tk = tokens[idx];
    if (tk === '--') { idx++; break; }
    if (tk.startsWith('-') && tk.length >= 2) {
      if (tk === '-p' && tokens[idx + 1]) { port = tokens[idx + 1].trim(); idx += 2; continue; }
      if (/^-p\d+$/.test(tk)) { port = tk.slice(2); idx++; continue; }
      if (tk === '-l' && tokens[idx + 1]) { user = tokens[idx + 1].trim(); idx += 2; continue; }
      if (SSH_VALUE_FLAGS.has(tk)) { idx += 2; continue; }
      idx++;
      continue;
    }
    hostToken = tk;
    break;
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
  if (hostPortMatch) {
    cleanHost = hostPortMatch[1];
    if (!port) port = hostPortMatch[2];
  }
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

export function shouldCollapseFileToLink(
  file: { name?: string; type?: string; size?: number },
  maxInlineBytes = 2 * ONE_MIB
): { collapse: boolean; reason: 'media' | 'document' | 'archive' | 'oversize' | 'keep' } {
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

export function formatFileLinkSnippet(absPath: string, displayName?: string): string {
  const normalized = String(absPath || '').trim().replace(/\\/g, '/');
  if (!normalized) return '';
  const base = String(displayName || normalized.split('/').pop() || 'file').replace(/[\[\]\r\n]/g, '');
  const isWinDrive = /^[a-zA-Z]:\//.test(normalized);
  const encoded = normalized
    .split('/')
    .map((seg, i) => (i === 0 && isWinDrive ? seg : encodeURIComponent(seg)))
    .join('/');
  const uri = isWinDrive ? `file:///${encoded}` : (encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`);
  return `[${base}](${uri})`;
}

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const TOAST_ID = 'agy-keel-ux-toast';
  let pasteListener: ((e: ClipboardEvent) => void) | null = null;
  let dropListener: ((e: DragEvent) => void) | null = null;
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
    const raw = dt.getData('text/uri-list') || '';
    const out: string[] = [];
    for (const ln of raw.split(/\r?\n/)) {
      const s = ln.trim();
      if (!s || s.startsWith('#') || !/^file:\/\//i.test(s)) continue;
      try { out.push(decodeURIComponent(s.replace(/^file:\/\//i, ''))); }
      catch { out.push(s.replace(/^file:\/\//i, '')); }
    }
    return out;
  };

  const collapseLongTextToLink = (target: HTMLElement, text: string, bytes: number): void => {
    const ext = inferTextPasteExt(text);
    void api.apiFetch<{ ok?: boolean; path?: string; name?: string }>('/api/ux/paste-attachment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, ext })
    }).then(saved => {
      if (saved?.ok && saved.path) {
        insertPlainText(target, `${formatFileLinkSnippet(saved.path, saved.name)} `);
        showHint(`长文本（${fmtBytes(bytes)}）已自动压为本地文件链接，避免上下文溢出`);
      } else {
        insertPlainText(target, text);
      }
    });
  };

  const collapseFilesToLinks = (target: HTMLElement, files: File[]): void => {
    void Promise.all(files.map(async f => {
      const nativePath = resolveNativeFilePath(f);
      if (nativePath) {
        return { snippet: formatFileLinkSnippet(nativePath, f.name), bytes: f.size || 0, name: f.name || nativePath.split('/').pop() || 'file' };
      }
      if ((f.size || 0) > MAX_PASTE_FILE_BYTES) {
        showHint(`${f.name || '文件'} 超过 64 MB，请在访达中复制或直接拖入文件`);
        return null;
      }
      const saved = await api.apiFetch<{ ok?: boolean; path?: string; name?: string; bytes?: number }>(
        `/api/ux/paste-file?name=${encodeURIComponent(f.name || 'pasted-file.bin')}`,
        { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }
      );
      if (saved?.ok && saved.path) {
        return { snippet: formatFileLinkSnippet(saved.path, saved.name || f.name), bytes: saved.bytes || f.size || 0, name: saved.name || f.name || 'file' };
      }
      return null;
    })).then(results => {
      const okList = results.filter((x): x is { snippet: string; bytes: number; name: string } => Boolean(x && x.snippet));
      if (!okList.length) return;
      insertPlainText(target, `${okList.map(x => x.snippet).join(' ')} `);
      const totalBytes = okList.reduce((s, x) => s + x.bytes, 0);
      if (okList.length === 1) {
        const sz = totalBytes > 0 ? `（${fmtBytes(totalBytes)}）` : '';
        showHint(`已将 ${okList[0].name}${sz} 压为本地文件链接，避免上下文溢出`);
      } else {
        const sz = totalBytes > 0 ? `（共 ${fmtBytes(totalBytes)}）` : '';
        showHint(`已将 ${okList.length} 个文件${sz}压为本地文件链接`);
      }
    });
  };

  const unbind = (): void => {
    if (pasteListener) { document.removeEventListener('paste', pasteListener, true); pasteListener = null; }
    if (dropListener) { document.removeEventListener('drop', dropListener, true); dropListener = null; }
  };

  const bind = (boot: KeelClientBoot | null): void => {
    unbind();
    const ux = boot?.config?.ux;
    if (!ux || (!ux.sshPasteParse && !ux.pasteCollapse && !ux.fileLinkPaste)) return;
    const threshold = Math.max(500, Number(ux.pasteCollapseThreshold) || 2000);
    const maxFileBytes = Math.max(1, Math.min(32, Number(ux.fileLinkMaxMb) || 2)) * ONE_MIB;

    pasteListener = e => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target) return;
      const dt = e.clipboardData;
      const text = dt?.getData('text/plain') || '';

      // 1) SSH 命令粘贴解析（同步截断，自动剥离密码）
      if (ux.sshPasteParse && text && isSshHostInput(target)) {
        const parsed = parseSshCommandToTarget(text);
        if (parsed) {
          e.preventDefault();
          e.stopPropagation();
          setNativeInputValue(target as HTMLInputElement, parsed);
          showHint(`已提取 SSH 目标：${parsed}`);
          return;
        }
      }

      if (!isChatComposerTarget(target)) return;

      // 2) Excel/表格或富文本长文剪贴板（同时带超长文本与表格截图时优先压为本地文本/TSV 文件链接）
      const files = dt?.files ? [...dt.files] : [];
      if (ux.pasteCollapse && text.length >= threshold) {
        const bytes = new Blob([text]).size;
        const onlySyntheticImg = files.length > 0 && files.every(f => !resolveNativeFilePath(f) && String(f.type || '').startsWith('image/'));
        if (files.length === 0 || onlySyntheticImg) {
          if (bytes > MAX_PASTE_BYTES) {
            showHint('粘贴文本超过 32 MiB 上限，保持原文粘贴');
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          collapseLongTextToLink(target, text, bytes);
          return;
        }
      }

      // 3) 视频 / xlsx / PDF / 压缩包 / 超阈值大文件复制粘贴自动压为本地文件链接
      if (ux.fileLinkPaste) {
        if (files.length > 0 && files.some(f => shouldCollapseFileToLink(f, maxFileBytes).collapse)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          collapseFilesToLinks(target, files);
          return;
        }
        const uriPaths = extractUriListPaths(dt);
        const linkableUris = uriPaths.filter(p => shouldCollapseFileToLink({ name: p.split('/').pop() || p, size: 0 }, maxFileBytes).collapse);
        if (linkableUris.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          insertPlainText(target, `${linkableUris.map(p => formatFileLinkSnippet(p)).join(' ')} `);
          showHint(`已将 ${linkableUris.length} 个本地文件压为文件链接`);
        }
      }
    };

    dropListener = e => {
      if (!ux.fileLinkPaste) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target || !isChatComposerTarget(target)) return;
      const files = e.dataTransfer?.files ? [...e.dataTransfer.files] : [];
      if (!files.length) return;
      if (!files.some(f => shouldCollapseFileToLink(f, maxFileBytes).collapse)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      collapseFilesToLinks(target, files);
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

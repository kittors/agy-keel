import type { KeelClientBoot } from '../types.d.ts';

const ONE_MIB = 1024 * 1024;
const MAX_PASTE_BYTES = 32 * 1024 * 1024;
const SSH_VALUE_FLAGS = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w', '-B']);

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

/**
 * 解析粘贴的 SSH 命令并提取干净的 user@host[:port]，自动剥离 sshpass 密码与无关选项。
 */
export function parseSshCommandToTarget(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 1024 || /\r?\n/.test(trimmed)) return null;
  const tokens = tokenizeShell(trimmed);
  if (tokens.length === 0) return null;

  let idx = 0;
  // 跳过 sshpass -p <password> / env VAR=... 等前导封装并彻底剥离密码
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
      if (tk === '-p' && tokens[idx + 1]) {
        port = tokens[idx + 1].trim();
        idx += 2;
        continue;
      }
      if (/^-p\d+$/.test(tk)) {
        port = tk.slice(2);
        idx++;
        continue;
      }
      if (tk === '-l' && tokens[idx + 1]) {
        user = tokens[idx + 1].trim();
        idx += 2;
        continue;
      }
      if (SSH_VALUE_FLAGS.has(tk)) {
        idx += 2;
        continue;
      }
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
    // 自动剥离 user:password@host 中的明文密码部分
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

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const TOAST_ID = 'agy-keel-ux-toast';
  let pasteListener: ((e: ClipboardEvent) => void) | null = null;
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
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 2200);
  };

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
    const meta = [
      el.getAttribute('placeholder'),
      el.getAttribute('aria-label'),
      el.getAttribute('name'),
      el.id,
      el.getAttribute('data-testid')
    ].join(' ').toLowerCase();
    if (/ssh|host|user@host|remote/.test(meta)) return true;
    const dialog = el.closest('[role="dialog"]');
    if (dialog && /\bssh\b/i.test((dialog.textContent || '').slice(0, 300))) {
      const inputs = [...dialog.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')];
      if (inputs[0] === el) return true;
    }
    return false;
  };

  const isChatComposerTarget = (el: HTMLElement): boolean => Boolean(
    el.closest('[data-testid="agent-input-box"]')
    || el.matches('[aria-label="Message input"], [data-agy-original-aria-label="Message input"], textarea')
    || (el.isContentEditable && el.closest('form, main'))
  );

  const tryAttachNativeTxtFile = (target: HTMLElement, text: string): boolean => {
    const scope = target.closest('[data-testid="agent-input-box"]')?.parentElement
      || target.closest('form')
      || document;
    const fileInput = scope.querySelector<HTMLInputElement>('input[type="file"]')
      || document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput || typeof DataTransfer !== 'function') return false;
    try {
      const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
      const file = new File([text], `pasted-text-${stamp}.txt`, { type: 'text/plain' });
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  };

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

  const bind = (boot: KeelClientBoot | null): void => {
    if (pasteListener) { document.removeEventListener('paste', pasteListener, true); pasteListener = null; }
    const ux = boot?.config?.ux;
    if (!ux || (!ux.sshPasteParse && !ux.pasteCollapse)) return;
    const threshold = Math.max(500, Number(ux.pasteCollapseThreshold) || 2000);

    pasteListener = e => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target) return;
      const text = e.clipboardData?.getData('text/plain') || '';
      if (!text) return;

      // 1) SSH 命令粘贴解析（同步截断，避免原始密码落入输入框）
      if (ux.sshPasteParse && isSshHostInput(target)) {
        const parsed = parseSshCommandToTarget(text);
        if (parsed) {
          e.preventDefault();
          e.stopPropagation();
          setNativeInputValue(target as HTMLInputElement, parsed);
          showHint(`已提取 SSH 目标：${parsed}`);
          return;
        }
      }

      // 2) 长文本自动转附件（<= 1 MiB 原生 .txt 附件，1 MiB ~ 32 MiB 落盘本地引用）
      if (!ux.pasteCollapse || text.length < threshold || !isChatComposerTarget(target)) return;
      const bytes = new Blob([text]).size;
      if (bytes > MAX_PASTE_BYTES) {
        showHint('粘贴文本超过 32 MiB 上限，保持原文粘贴');
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      if (bytes <= ONE_MIB && tryAttachNativeTxtFile(target, text)) {
        showHint(`已转为 .txt 附件（${text.length} 字符）`);
        return;
      }

      void api.apiFetch<{ ok?: boolean; path?: string; bytes?: number }>('/api/ux/paste-attachment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text })
      }).then(saved => {
        if (saved?.ok && saved.path) {
          insertPlainText(target, `@${saved.path} `);
          const sizeLabel = bytes >= ONE_MIB ? `${(bytes / ONE_MIB).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
          showHint(`长文本（${sizeLabel}）已保存为本地附件引用`);
        } else {
          insertPlainText(target, text);
        }
      });
    };
    document.addEventListener('paste', pasteListener, true);
  };

  api.registerSlice('ux-input', {
    init(_a, boot) { bind(boot); },
    onState(_s, boot) { bind(boot); },
    dispose() {
      if (pasteListener) { document.removeEventListener('paste', pasteListener, true); pasteListener = null; }
      if (toastTimer) clearTimeout(toastTimer);
    }
  });
}

import type { KeelClientBoot } from '../types.d.ts';

export interface ParsedFileRef {
  path: string;
  line: number | null;
}

const PROTOCOL_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
const WIN_ABS_RE = /^[A-Za-z]:[\\/]/;
const KNOWN_ROOT_SEG_RE = /^(?:Users|Volumes|Applications|opt|var|tmp|etc|Library|private|home|root|srv|mnt|workspace|data|app|System|nix|usr|Program Files|Program Files \(x86\)|ProgramData|Windows)$/i;
const REAL_EXT_RE = /\.[a-zA-Z][a-zA-Z0-9]{0,11}$/;
const IPV4_LIKE_RE = /^\d{1,3}(?:\.\d{1,3}){1,3}$/;

export function normalizeRawPath(raw: string, opts: { allowBareDir?: boolean } = {}): ParsedFileRef | null {
  let clean = String(raw || '').trim();
  if (!clean) return null;
  const fromFileUri = /^file:\/\//i.test(clean);
  if (fromFileUri) {
    const stripped = clean.replace(/^file:\/\//i, '');
    try { clean = decodeURIComponent(stripped); } catch { clean = stripped; }
    if (/^localhost\//i.test(clean)) clean = clean.slice('localhost'.length);
  } else if (PROTOCOL_RE.test(clean) || clean.startsWith('//')) {
    return null;
  }
  // 修复 file:///C:/foo 解析后残留的前导斜杠 /C:/foo
  if (/^[\\/][A-Za-z]:[\\/]/.test(clean)) clean = clean.slice(1);

  let line: number | null = null;
  const hashIdx = clean.indexOf('#');
  if (hashIdx > 0) {
    const m = /^L(\d+)/i.exec(clean.slice(hashIdx + 1));
    if (m) line = Number(m[1]);
    clean = clean.slice(0, hashIdx);
  }
  const colonMatch = /^((?:[A-Za-z]:[\\/]|\/|~\/)[^\r\n"'`<>:]+):(\d+)(?::\d+)?$/.exec(clean);
  if (colonMatch) {
    clean = colonMatch[1];
    line = Number(colonMatch[2]);
  }
  const isWinAbs = WIN_ABS_RE.test(clean);
  const isHome = clean.startsWith('~/') || clean.startsWith('~\\');
  if (!isWinAbs && !isHome && !clean.startsWith('/')) return null;
  if (/[\r\n"'`<>]/.test(clean) || clean.length < 3 || clean.includes('://')) return null;
  const allowBareDir = Boolean(opts.allowBareDir || fromFileUri);
  if (!allowBareDir && /\s/.test(clean) && !REAL_EXT_RE.test(clean)) return null;

  const rest = isWinAbs ? clean.slice(3) : (isHome ? clean.slice(2) : clean.slice(1));
  const segs = rest.split(/[\\/]+/).filter(Boolean);
  if (segs.length === 0) return null;
  const last = segs[segs.length - 1];
  if (IPV4_LIKE_RE.test(segs[0]) || IPV4_LIKE_RE.test(last)) return null;

  if (!allowBareDir) {
    const hasRealExt = REAL_EXT_RE.test(last);
    if (!hasRealExt) {
      if (!isHome && !isWinAbs && !(segs.length >= 2 && KNOWN_ROOT_SEG_RE.test(segs[0]))) return null;
      if (isWinAbs && segs.length < 2 && !KNOWN_ROOT_SEG_RE.test(segs[0])) return null;
    } else if (!isHome && !isWinAbs && segs.length < 2) {
      return null;
    }
  }
  return { path: clean, line };
}

export function extractPathFromText(rawText: string): ParsedFileRef | null {
  const trimmed = String(rawText || '').trim();
  if (!trimmed || trimmed.length > 320) return null;
  if (trimmed.split(/\r?\n/).length > 2) return null;
  const stripped = trimmed.replace(/[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\S+/g, ' ').trim();
  if (!stripped) return null;
  const m = /(?:^|[\s([{"'`,;])((?:[A-Za-z]:[\\/]|\/|~\/)[a-zA-Z0-9._\-\/\\\u4e00-\u9fa5]+\.[a-zA-Z][a-zA-Z0-9]{0,11})(?::(\d+))?(?=$|[\s)\]}"'`,;])/.exec(stripped);
  if (!m) return null;
  const rest = stripped.replace(m[0], '').replace(/\s+/g, '');
  if (rest.length > 48) return null;
  const parsed = normalizeRawPath(m[2] ? `${m[1]}:${m[2]}` : m[1], { allowBareDir: false });
  return parsed;
}

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const STYLE_ID = 'agy-keel-file-menu-css';
  const MENU_ID = 'agy-keel-file-ctx-menu';
  const TOAST_ID = 'agy-keel-ux-toast';

  let ctxListener: ((e: MouseEvent) => void) | null = null;
  let downListener: ((e: MouseEvent) => void) | null = null;
  let keyListener: ((e: KeyboardEvent) => void) | null = null;
  let dismissListener: (() => void) | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const closeNativeHostMenu = (): void => {
    try {
      const native = (window as unknown as { electronNative?: { closeContextMenu?: () => unknown } }).electronNative;
      native?.closeContextMenu?.();
    } catch {}
  };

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
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 1800);
  };

  const hideMenu = (): void => { document.getElementById(MENU_ID)?.remove(); };

  const extractPathFromFiber = (el: Element | null): ParsedFileRef | null => {
    if (!el) return null;
    const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
    if (!fk) return null;
    let node = (el as unknown as Record<string, unknown>)[fk] as Record<string, unknown> | null;
    for (let depth = 0; node && depth < 6; depth++) {
      const props = (node.memoizedProps || node) as Record<string, unknown> | undefined;
      if (props && typeof props === 'object') {
        const strongCandidates = [
          props.filePath,
          props.fullPath,
          props.absPath,
          (props.node as Record<string, unknown> | undefined)?.fullPath
        ];
        for (const c of strongCandidates) {
          if (typeof c === 'string') {
            const parsed = normalizeRawPath(c, { allowBareDir: true });
            if (parsed) return parsed;
          }
        }
        const weakCandidates = [
          props.path,
          props.uri,
          (props.node as Record<string, unknown> | undefined)?.path,
          (props.node as Record<string, unknown> | undefined)?.uri,
          (props.item as Record<string, unknown> | undefined)?.path,
          (props.entry as Record<string, unknown> | undefined)?.path
        ];
        for (const c of weakCandidates) {
          if (typeof c === 'string') {
            const parsed = normalizeRawPath(c, { allowBareDir: false });
            if (parsed) return parsed;
          }
        }
      }
      node = (node.return as Record<string, unknown> | null) || null;
    }
    return null;
  };

  const extractFileRef = (target: EventTarget | null): ParsedFileRef | null => {
    const el = target instanceof Element ? target : null;
    if (!el) return null;
    if (el.closest(`#${MENU_ID}, input, textarea, [contenteditable="true"], [role="menu"]`)) return null;

    // 非 file:// 链接（如 http:// / https:// / mailto:）绝不误触发文件菜单
    const anyLink = el.closest('a[href]');
    if (anyLink) {
      const href = String(anyLink.getAttribute('href') || '').trim();
      if (/^file:\/\//i.test(href)) return normalizeRawPath(href, { allowBareDir: true });
      return null;
    }

    const treeNode = el.closest('[data-file-path], [data-path], [data-uri], [data-testid*="file-tree"], [role="treeitem"]');
    if (treeNode) {
      const strongAttr = treeNode.getAttribute('data-file-path') || treeNode.getAttribute('data-uri');
      if (strongAttr) {
        const parsed = normalizeRawPath(strongAttr, { allowBareDir: true });
        if (parsed) return parsed;
      }
      const weakAttr = treeNode.getAttribute('data-path') || treeNode.getAttribute('title');
      if (weakAttr) {
        const parsed = normalizeRawPath(weakAttr, { allowBareDir: false });
        if (parsed) return parsed;
      }
      const fiberParsed = extractPathFromFiber(treeNode);
      if (fiberParsed) return fiberParsed;
    }

    // 选中了一段正文想使用系统「复制」时，不抢占系统右键菜单
    const selText = window.getSelection?.()?.toString?.().trim() || '';
    if (selText.length > 0) return null;

    const fiberParsed = extractPathFromFiber(el);
    if (fiberParsed) return fiberParsed;

    // 仅在行内代码 / 短标签元素上识别文本路径，避免整段正文误触发
    const inlineHost = el.closest('code, span, [data-file-link]');
    if (inlineHost && !inlineHost.closest('pre')) {
      return extractPathFromText(inlineHost.textContent || '');
    }
    return null;
  };

  const insertIntoComposer = (snippet: string): boolean => {
    const box = document.querySelector<HTMLElement>('[data-testid="agent-input-box"] [contenteditable="true"], [aria-label="Message input"], [data-agy-original-aria-label="Message input"], form textarea');
    if (!box) return false;
    box.focus();
    if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement) {
      const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const next = (box.value ? `${box.value} ` : '') + snippet;
      if (setter) setter.call(box, next);
      else box.value = next;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    try {
      document.execCommand('insertText', false, snippet);
      return true;
    } catch {
      return false;
    }
  };

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      showHint(`已复制${label}`);
    } catch {
      showHint('复制失败，请检查剪贴板权限');
    }
  };

  const buildCss = (): string => `
    #${MENU_ID}{position:fixed;z-index:10020;min-width:206px;max-width:280px;border-radius:10px;padding:5px;border:1px solid var(--border,rgba(128,128,128,.22));background:var(--popover,var(--background,#fff));color:var(--foreground,#0a0a0c);box-shadow:0 12px 32px rgba(0,0,0,.22);font-size:12px;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);}
    #${MENU_ID} .keel-fm-path{padding:4px 9px 6px;font-size:11px;color:var(--muted-foreground,#64748b);max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-bottom:1px solid var(--border,rgba(128,128,128,.14));margin-bottom:4px;}
    #${MENU_ID} .keel-fm-sep{height:1px;background:var(--border,rgba(128,128,128,.14));margin:4px 6px;}
    #${MENU_ID} .keel-fm-tip{padding:4px 9px 2px;font-size:10.5px;color:var(--muted-foreground,#64748b);opacity:.78;}
    #${MENU_ID} button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;text-align:left;font-size:12px;transition:background-color 110ms ease-out;}
    #${MENU_ID} button:hover{background:var(--secondary,rgba(128,128,128,.14));}
    #${TOAST_ID}{position:fixed;left:50%;bottom:24px;transform:translate(-50%,8px);opacity:0;pointer-events:none;z-index:10030;padding:7px 14px;border-radius:999px;background:var(--foreground,#111827);color:var(--background,#fff);font-size:12px;font-weight:500;box-shadow:0 8px 24px rgba(0,0,0,.22);transition:opacity 150ms ease-out,transform 150ms ease-out;}
    #${TOAST_ID}.is-show{opacity:1;transform:translate(-50%,0);}
  `;

  const unbind = (): void => {
    hideMenu();
    if (ctxListener) { window.removeEventListener('contextmenu', ctxListener, true); ctxListener = null; }
    if (downListener) { window.removeEventListener('mousedown', downListener, true); downListener = null; }
    if (keyListener) { window.removeEventListener('keydown', keyListener, true); keyListener = null; }
    if (dismissListener) {
      window.removeEventListener('blur', dismissListener);
      window.removeEventListener('resize', dismissListener);
      document.removeEventListener('scroll', dismissListener, true);
      dismissListener = null;
    }
  };

  const bind = (boot: KeelClientBoot | null): void => {
    unbind();
    if (!boot?.config?.ux?.fileContextMenu) return;
    api.injectStyle(STYLE_ID, buildCss());

    ctxListener = e => {
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest(`#${MENU_ID}`)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        hideMenu();
        return;
      }
      // 每次右键第一时间清除残留菜单，绝不与即将弹出的系统菜单重叠
      hideMenu();
      if (e.shiftKey || e.altKey) return;

      const ref = extractFileRef(e.target);
      if (!ref) return;

      // 彻底阻断传播到 Antigravity 宿主 contextmenu 处理器，并关闭可能已存在的原生菜单
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeNativeHostMenu();

      const baseName = ref.path.split(/[\\/]/).pop() || ref.path;
      const pathWithLine = ref.line ? `${ref.path}:${ref.line}` : ref.path;
      const ua = String(navigator.userAgent || navigator.platform || '');
      const revealLabel = /Win/i.test(ua) ? '在资源管理器中定位' : (/Mac/i.test(ua) ? '在访达中定位' : '在文件管理器中定位');
      const menu = document.createElement('div');
      menu.id = MENU_ID;
      menu.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      menu.style.left = '0px';
      menu.style.top = '0px';

      const items: Array<{ sep?: boolean; act?: string; label?: string; hint?: string }> = [
        { act: 'open:code', label: '在 VS Code 中打开', hint: ref.line ? `:${ref.line}` : '' },
        { act: 'open:cursor', label: '在 Cursor 中打开', hint: ref.line ? `:${ref.line}` : '' },
        { act: 'open:finder', label: revealLabel },
        { act: 'open:default', label: '用系统默认程序打开' },
        { sep: true },
        { act: 'quote', label: '引用到输入框', hint: '@' },
        { act: 'copy-path', label: '复制完整路径' },
        ...(ref.line ? [{ act: 'copy-line', label: '复制路径含行号', hint: `:${ref.line}` }] : []),
        { act: 'copy-name', label: '复制文件名' }
      ];
      menu.innerHTML = `<div class="keel-fm-path" title="${pathWithLine.replace(/"/g, '&quot;')}">${baseName.replace(/</g, '&lt;')}${ref.line ? `:${ref.line}` : ''}</div>`
        + items.map(it => it.sep
          ? '<div class="keel-fm-sep"></div>'
          : `<button type="button" data-act="${it.act}"><span>${it.label}</span>${it.hint ? `<span style="opacity:.55;font-size:11px;">${it.hint}</span>` : ''}</button>`
        ).join('')
        + '<div class="keel-fm-sep"></div><div class="keel-fm-tip">按住 Shift 右键可唤出系统菜单</div>';

      menu.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          const act = btn.getAttribute('data-act') || '';
          hideMenu();
          if (act.startsWith('open:')) {
            const editor = act.slice(5);
            void api.apiFetch<{ ok?: boolean; error?: string }>('/api/ux/open-file', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: ref.path, line: ref.line, editor })
            }).then(res => {
              if (res && res.ok === false) showHint(res.error || '无法打开目标文件');
            });
          } else if (act === 'quote') {
            const ok = insertIntoComposer(ref.line ? `@${ref.path}:${ref.line} ` : `@${ref.path} `);
            showHint(ok ? '已引用到输入框' : '未找到活动输入框');
          } else if (act === 'copy-path') {
            void copyText(ref.path, '完整路径');
          } else if (act === 'copy-line') {
            void copyText(pathWithLine, '路径含行号');
          } else if (act === 'copy-name') {
            void copyText(baseName, '文件名');
          }
        });
      });

      document.body.appendChild(menu);
      const mw = menu.offsetWidth || 224;
      const mh = menu.offsetHeight || 290;
      const left = Math.max(8, Math.min(window.innerWidth - mw - 8, e.clientX));
      const top = Math.max(8, Math.min(window.innerHeight - mh - 8, e.clientY));
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
    };

    downListener = e => {
      if (!(e.target instanceof Element) || !e.target.closest(`#${MENU_ID}`)) hideMenu();
    };
    keyListener = e => { if (e.key === 'Escape') hideMenu(); };
    dismissListener = () => { hideMenu(); };

    window.addEventListener('contextmenu', ctxListener, true);
    window.addEventListener('mousedown', downListener, true);
    window.addEventListener('keydown', keyListener, true);
    window.addEventListener('blur', dismissListener);
    window.addEventListener('resize', dismissListener);
    document.addEventListener('scroll', dismissListener, true);
  };

  api.registerSlice('ux-file-menu', {
    init(_a, boot) { bind(boot); },
    onState(_s, boot) { bind(boot); },
    dispose() {
      unbind();
      if (toastTimer) clearTimeout(toastTimer);
      api.injectStyle(STYLE_ID, '');
    }
  });
}

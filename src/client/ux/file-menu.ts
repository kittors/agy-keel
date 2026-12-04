import type { KeelClientBoot } from '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const STYLE_ID = 'agy-keel-file-menu-css';
  const MENU_ID = 'agy-keel-file-ctx-menu';
  const TOAST_ID = 'agy-keel-ux-toast';

  let ctxListener: ((e: MouseEvent) => void) | null = null;
  let clickListener: ((e: MouseEvent) => void) | null = null;
  let keyListener: ((e: KeyboardEvent) => void) | null = null;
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
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 1800);
  };

  const hideMenu = (): void => { document.getElementById(MENU_ID)?.remove(); };

  const normalizeRawPath = (raw: string): { path: string; line: number | null } | null => {
    let clean = String(raw || '').trim();
    if (!clean) return null;
    if (clean.startsWith('file://')) {
      try { clean = decodeURIComponent(clean.replace(/^file:\/\//, '')); } catch { clean = clean.replace(/^file:\/\//, ''); }
    }
    let line: number | null = null;
    const hashIdx = clean.indexOf('#');
    if (hashIdx > 0) {
      const m = /^L(\d+)/i.exec(clean.slice(hashIdx + 1));
      if (m) line = Number(m[1]);
      clean = clean.slice(0, hashIdx);
    }
    const colonMatch = /^((?:\/|~\/)[^\s"'`<>:]+):(\d+)(?::\d+)?$/.exec(clean);
    if (colonMatch) {
      clean = colonMatch[1];
      line = Number(colonMatch[2]);
    }
    if (!/^(?:\/|~\/)[^\s"'`<>]+$/.test(clean) || clean.length < 3) return null;
    return { path: clean, line };
  };

  const extractPathFromFiber = (el: Element | null): string => {
    if (!el) return '';
    const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
    if (!fk) return '';
    let node = (el as unknown as Record<string, unknown>)[fk] as Record<string, unknown> | null;
    for (let depth = 0; node && depth < 7; depth++) {
      const props = (node.memoizedProps || node) as Record<string, unknown> | undefined;
      if (props && typeof props === 'object') {
        const candidates = [
          props.filePath,
          props.fullPath,
          props.absPath,
          props.path,
          props.uri,
          (props.node as Record<string, unknown> | undefined)?.path,
          (props.node as Record<string, unknown> | undefined)?.fullPath,
          (props.node as Record<string, unknown> | undefined)?.uri,
          (props.item as Record<string, unknown> | undefined)?.path,
          (props.entry as Record<string, unknown> | undefined)?.path
        ];
        for (const c of candidates) {
          if (typeof c === 'string' && /^(?:file:\/\/|\/|~\/)/.test(c)) return c;
        }
      }
      node = (node.return as Record<string, unknown> | null) || null;
    }
    return '';
  };

  const extractFileRef = (target: EventTarget | null): { path: string; line: number | null } | null => {
    const el = target instanceof Element ? target : null;
    if (!el) return null;
    const link = el.closest('a[href^="file://"]');
    if (link) {
      const parsed = normalizeRawPath(link.getAttribute('href') || '');
      if (parsed) return parsed;
    }
    const treeNode = el.closest('[data-path], [data-file-path], [data-uri], [data-testid*="file-tree"], [role="treeitem"]');
    if (treeNode) {
      const attrPath = treeNode.getAttribute('data-file-path')
        || treeNode.getAttribute('data-path')
        || treeNode.getAttribute('data-uri')
        || treeNode.getAttribute('title')
        || extractPathFromFiber(treeNode);
      const parsed = normalizeRawPath(attrPath || '');
      if (parsed) return parsed;
    }
    const fiberPath = extractPathFromFiber(el);
    if (fiberPath) {
      const parsed = normalizeRawPath(fiberPath);
      if (parsed) return parsed;
    }
    const text = (el.textContent || '').trim();
    if (text.length <= 400) {
      const m = /((?:\/|~\/)[a-zA-Z0-9._\-\/\u4e00-\u9fa5]+\.[a-zA-Z0-9]{1,12})(?::(\d+))?/.exec(text);
      if (m) return { path: m[1], line: m[2] ? Number(m[2]) : null };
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
    #${MENU_ID}{position:fixed;z-index:10020;min-width:196px;border-radius:10px;padding:5px;border:1px solid var(--border,rgba(128,128,128,.22));background:var(--popover,var(--background,#fff));color:var(--foreground,#0a0a0c);box-shadow:0 12px 32px rgba(0,0,0,.18);font-size:12px;backdrop-filter:blur(12px);}
    #${MENU_ID} .keel-fm-path{padding:4px 9px 6px;font-size:11px;color:var(--muted-foreground,#64748b);max-width:250px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-bottom:1px solid var(--border,rgba(128,128,128,.14));margin-bottom:4px;}
    #${MENU_ID} .keel-fm-sep{height:1px;background:var(--border,rgba(128,128,128,.14));margin:4px 6px;}
    #${MENU_ID} button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;text-align:left;font-size:12px;transition:background-color 110ms ease-out;}
    #${MENU_ID} button:hover{background:var(--secondary,rgba(128,128,128,.14));}
    #${TOAST_ID}{position:fixed;left:50%;bottom:24px;transform:translate(-50%,8px);opacity:0;pointer-events:none;z-index:10030;padding:7px 14px;border-radius:999px;background:var(--foreground,#111827);color:var(--background,#fff);font-size:12px;font-weight:500;box-shadow:0 8px 24px rgba(0,0,0,.22);transition:opacity 150ms ease-out,transform 150ms ease-out;}
    #${TOAST_ID}.is-show{opacity:1;transform:translate(-50%,0);}
  `;

  const unbind = (): void => {
    hideMenu();
    if (ctxListener) { document.removeEventListener('contextmenu', ctxListener, true); ctxListener = null; }
    if (clickListener) { document.removeEventListener('click', clickListener, true); clickListener = null; }
    if (keyListener) { document.removeEventListener('keydown', keyListener, true); keyListener = null; }
  };

  const bind = (boot: KeelClientBoot | null): void => {
    unbind();
    if (!boot?.config?.ux?.fileContextMenu) return;
    api.injectStyle(STYLE_ID, buildCss());

    ctxListener = e => {
      const ref = extractFileRef(e.target);
      if (!ref) return;
      e.preventDefault();
      hideMenu();
      const baseName = ref.path.split('/').pop() || ref.path;
      const pathWithLine = ref.line ? `${ref.path}:${ref.line}` : ref.path;
      const menu = document.createElement('div');
      menu.id = MENU_ID;
      menu.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      menu.style.left = `${Math.min(window.innerWidth - 224, Math.max(8, e.clientX))}px`;
      menu.style.top = `${Math.min(window.innerHeight - 280, Math.max(8, e.clientY))}px`;

      const items: Array<{ sep?: boolean; act?: string; label?: string; hint?: string }> = [
        { act: 'open:code', label: '在 VS Code 中打开', hint: ref.line ? `:${ref.line}` : '' },
        { act: 'open:cursor', label: '在 Cursor 中打开', hint: ref.line ? `:${ref.line}` : '' },
        { act: 'open:finder', label: '在访达中定位' },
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
        ).join('');

      menu.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          const act = btn.getAttribute('data-act') || '';
          hideMenu();
          if (act.startsWith('open:')) {
            const editor = act.slice(5);
            api.apiFetch('/api/ux/open-file', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: ref.path, line: ref.line, editor })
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
    };
    clickListener = e => {
      if (!(e.target instanceof Element) || !e.target.closest(`#${MENU_ID}`)) hideMenu();
    };
    keyListener = e => { if (e.key === 'Escape') hideMenu(); };
    document.addEventListener('contextmenu', ctxListener, true);
    document.addEventListener('click', clickListener, true);
    document.addEventListener('keydown', keyListener, true);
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

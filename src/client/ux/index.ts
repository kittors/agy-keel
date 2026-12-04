import type { KeelConfig } from '../../types/config.ts';
import type { KeelClientBoot, KeelClientState } from '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const STYLE_ID = 'agy-keel-ux-css';
  const CUSTOM_STYLE_ID = 'agy-keel-custom-css';
  const SEARCH_BOX_ID = 'agy-keel-native-search-ext';
  const CTX_MENU_ID = 'agy-keel-file-ctx-menu';

  let baseTitle = document.title.replace(/^\(\d+\)\s*/, '');
  let pasteListener: ((e: ClipboardEvent) => void) | null = null;
  let ctxMenuListener: ((e: MouseEvent) => void) | null = null;
  let globalClickListener: ((e: MouseEvent) => void) | null = null;
  let searchDebounce: ReturnType<typeof setTimeout> | null = null;
  let lastSearchInput: HTMLInputElement | null = null;

  const buildUxCss = (ux: Partial<KeelConfig['ux']> = {}): string => {
    const rules: string[] = [];
    if (ux.compactLayout) {
      rules.push(`
        main article, [class*="markdown"], [class*="message-content"] { line-height: 1.46 !important; }
        main article p, [class*="markdown"] p { margin-top: 0.42em !important; margin-bottom: 0.42em !important; }
      `);
    }
    if (ux.keepTurnOutline) {
      rules.push('.conversation-navigator.invisible { visibility: visible !important; opacity: 0.85 !important; pointer-events: auto !important; }');
    }
    if (ux.pinOverviewNarrow) {
      rules.push('[data-testid="overview-panel"] { display: flex !important; }');
    }
    if (ux.customFont) {
      const weight = ux.customFontWeight ? `font-weight: ${ux.customFontWeight} !important;` : '';
      rules.push(`body { font-family: ${JSON.stringify(ux.customFont)}, -apple-system, BlinkMacSystemFont, sans-serif !important; ${weight} }`);
    }
    if (ux.userBubbleTint) {
      const color = ux.userBubbleColor || '#2F75C3';
      const alpha = Math.max(8, Math.min(60, Number(ux.userBubbleStrength) || 18));
      rules.push(`[data-role="user"], [class*="user-message"] { background: color-mix(in srgb, ${color} ${alpha}%, transparent) !important; border: 1px solid color-mix(in srgb, ${color} ${Math.min(45, alpha + 12)}%, transparent) !important; border-radius: 10px; }`);
    }
    rules.push(`
      #${SEARCH_BOX_ID} { margin-top:8px; padding-top:8px; border-top:1px solid var(--border,rgba(128,128,128,.16)); }
      #${SEARCH_BOX_ID} .keel-sr-head { font-size:11px; font-weight:600; color:var(--muted-foreground,#64748b); padding:2px 8px 6px; }
      #${SEARCH_BOX_ID} .keel-sr-row { padding:6px 8px; border-radius:7px; cursor:pointer; font-size:12px; }
      #${SEARCH_BOX_ID} .keel-sr-row:hover { background:var(--secondary,rgba(128,128,128,.1)); }
      #${CTX_MENU_ID} { position:fixed; z-index:10000; min-width:168px; border-radius:9px; padding:4px; border:1px solid var(--border,rgba(128,128,128,.22)); background:var(--popover,var(--background,#fff)); color:var(--foreground,#0a0a0c); box-shadow:0 10px 28px rgba(0,0,0,.2); font-size:12px; }
      #${CTX_MENU_ID} button { display:flex; width:100%; align-items:center; justify-content:space-between; padding:6px 10px; border:0; border-radius:6px; background:transparent; color:inherit; cursor:pointer; text-align:left; font-size:12px; }
      #${CTX_MENU_ID} button:hover { background:var(--secondary,rgba(128,128,128,.12)); }
      .keel-turn-meta { display:inline-flex; align-items:center; gap:8px; font-size:11px; color:var(--muted-foreground,#64748b); margin-bottom:4px; }
      .keel-msg-act { opacity:0; margin-left:8px; border:0; background:transparent; color:var(--muted-foreground,#64748b); font-size:11px; cursor:pointer; transition:opacity 120ms ease-out; }
      [data-role="user"]:hover .keel-msg-act, [class*="user-message"]:hover .keel-msg-act { opacity:.9; }
    `);
    return rules.join('\n');
  };

  const syncTitleBadge = (state: KeelClientState, boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.taskbarUnreadBadge) {
      if (/^\(\d+\)\s*/.test(document.title)) document.title = baseTitle;
      return;
    }
    const clean = document.title.replace(/^\(\d+\)\s*/, '');
    if (clean) baseTitle = clean;
    const completed = Number(state?.spotlight?.counts?.completed || 0);
    const waiting = Number(state?.spotlight?.counts?.waiting || 0);
    const badge = document.hidden ? (completed + waiting) : 0;
    const target = badge > 0 ? `(${badge}) ${baseTitle}` : baseTitle;
    if (document.title !== target) document.title = target;
  };

  const attachNativeSearchBridge = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.sessionFullTextSearch) {
      document.getElementById(SEARCH_BOX_ID)?.remove();
      return;
    }
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog || dialog.querySelector('[data-testid="settings-search-input"]')) return;
    const input = dialog.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search"], input[placeholder*="搜索"]');
    if (!input || input === lastSearchInput) return;
    lastSearchInput = input;

    input.addEventListener('input', () => {
      if (searchDebounce) clearTimeout(searchDebounce);
      const q = (input.value || '').trim();
      const existing = dialog.querySelector(`#${SEARCH_BOX_ID}`);
      if (q.length < 2) { existing?.remove(); return; }
      searchDebounce = setTimeout(async () => {
        const data = await api.apiFetch<{ results?: Array<{ conversationId: string; title?: string; turnNumber?: number; snippet?: string }> }>(
          `/api/search?q=${encodeURIComponent(q)}`
        );
        const items = data?.results || [];
        let box = dialog.querySelector<HTMLElement>(`#${SEARCH_BOX_ID}`);
        if (!items.length) { box?.remove(); return; }
        if (!box) {
          box = document.createElement('div');
          box.id = SEARCH_BOX_ID;
          box.setAttribute('data-agy-ext-root', api.EXT_ROOT);
          dialog.appendChild(box);
        }
        box.innerHTML = `<div class="keel-sr-head">Keel 全文匹配 (${items.length})</div>` + items.slice(0, 6).map(r => `
          <div class="keel-sr-row" data-keel-sr-id="${r.conversationId}">
            <div style="font-weight:500;">${String(r.title || '').replace(/</g, '&lt;')} <span style="opacity:.6;font-size:11px;">第 ${r.turnNumber} 轮</span></div>
            <div style="font-size:11px;opacity:.72;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${String(r.snippet || '').replace(/</g, '&lt;')}</div>
          </div>`).join('');
        box.querySelectorAll('[data-keel-sr-id]').forEach(row => {
          row.addEventListener('click', () => {
            const id = row.getAttribute('data-keel-sr-id') || '';
            const { router } = api.getHostHandles?.() || {};
            if (router?.navigate) { try { router.navigate({ to: `/c/${encodeURIComponent(id)}` }); return; } catch {} }
            try { history.pushState({}, '', `/c/${encodeURIComponent(id)}`); window.dispatchEvent(new PopStateEvent('popstate')); } catch {}
          });
        });
      }, 220);
    });
  };

  const attachInlineMessageEdit = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.messageEdit) {
      document.querySelectorAll('.keel-msg-act').forEach(el => el.remove());
      return;
    }
    const nodes = document.querySelectorAll('[data-role="user"], [class*="user-message"]');
    for (const el of nodes) {
      if (el.querySelector('.keel-msg-act')) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'keel-msg-act';
      btn.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      btn.textContent = '编辑重发';
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const text = (el.textContent || '').replace(/编辑重发$/, '').trim();
        const input = document.querySelector<HTMLElement>('[data-testid="chat-input"], form textarea, [contenteditable="true"]');
        if (!input || !text) return;
        input.focus();
        if (input instanceof HTMLTextAreaElement) {
          input.value = text;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          document.execCommand?.('selectAll', false);
          document.execCommand?.('insertText', false, text);
        }
      });
      el.appendChild(btn);
    }
  };

  const hideCtxMenu = (): void => { document.getElementById(CTX_MENU_ID)?.remove(); };

  const extractFileRefFromEvent = (target: EventTarget | null): { path: string; line: number | null } | null => {
    const el = target instanceof Element ? target : null;
    const link = el?.closest?.('a[href^="file://"]');
    if (link) {
      const href = link.getAttribute('href') || '';
      const clean = decodeURIComponent(href.replace(/^file:\/\//, ''));
      const [pathPart, hashPart] = clean.split('#');
      const lineMatch = /^L(\d+)/i.exec(hashPart || '');
      return { path: pathPart, line: lineMatch ? Number(lineMatch[1]) : null };
    }
    const text = (el?.textContent || '').trim();
    const m = /(\/[a-zA-Z0-9._\-\/]+\.[a-zA-Z0-9]{1,10})(?::(\d+))?/.exec(text);
    if (m) return { path: m[1], line: m[2] ? Number(m[2]) : null };
    return null;
  };

  const bindContextMenu = (boot: KeelClientBoot | null): void => {
    if (ctxMenuListener) { document.removeEventListener('contextmenu', ctxMenuListener, true); ctxMenuListener = null; }
    if (globalClickListener) { document.removeEventListener('click', globalClickListener, true); globalClickListener = null; }
    if (!boot?.config?.ux?.fileContextMenu) return;

    ctxMenuListener = e => {
      const ref = extractFileRefFromEvent(e.target);
      if (!ref) return;
      e.preventDefault();
      hideCtxMenu();
      const menu = document.createElement('div');
      menu.id = CTX_MENU_ID;
      menu.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      menu.style.left = `${Math.min(window.innerWidth - 190, e.clientX)}px`;
      menu.style.top = `${Math.min(window.innerHeight - 140, e.clientY)}px`;
      const editors: Array<[string, string]> = [
        ['code', '在 VS Code 中打开'],
        ['cursor', '在 Cursor 中打开'],
        ['finder', '在访达中显示'],
        ['default', '用系统默认程序打开']
      ];
      menu.innerHTML = editors.map(([id, lbl]) => `<button type="button" data-ed="${id}">${lbl}</button>`).join('');
      menu.querySelectorAll('button[data-ed]').forEach(btn => {
        btn.addEventListener('click', () => {
          const editor = btn.getAttribute('data-ed');
          hideCtxMenu();
          api.apiFetch('/api/open-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: ref.path, line: ref.line, editor })
          });
        });
      });
      document.body.appendChild(menu);
    };
    globalClickListener = e => {
      if (!(e.target instanceof Element) || !e.target.closest(`#${CTX_MENU_ID}`)) hideCtxMenu();
    };
    document.addEventListener('contextmenu', ctxMenuListener, true);
    document.addEventListener('click', globalClickListener, true);
  };

  const bindPasteGuard = (boot: KeelClientBoot | null): void => {
    if (pasteListener) { document.removeEventListener('paste', pasteListener, true); pasteListener = null; }
    if (!boot?.config?.ux?.pasteCollapse) return;
    const threshold = Number(boot.config.ux.pasteCollapseThreshold) || 2000;
    pasteListener = async e => {
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.length < threshold) return;
      const target = e.target as HTMLElement | null;
      if (!target || (!target.matches('textarea') && !target.isContentEditable)) return;
      const saved = await api.apiFetch<{ ok?: boolean; path?: string }>('/api/paste-attachment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text })
      });
      if (saved?.ok && saved.path) {
        e.preventDefault();
        document.execCommand?.('insertText', false, `[粘贴长文本附件: ${saved.path}]`);
      }
    };
    document.addEventListener('paste', pasteListener, true);
  };

  api.registerSlice('ux', {
    init(_api, boot, state) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      api.injectStyle(CUSTOM_STYLE_ID, boot?.customCss || '');
      bindPasteGuard(boot);
      bindContextMenu(boot);
      syncTitleBadge(state, boot);
      attachNativeSearchBridge(boot);
      attachInlineMessageEdit(boot);
    },
    onState(state, boot) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      bindPasteGuard(boot);
      bindContextMenu(boot);
      syncTitleBadge(state, boot);
      attachNativeSearchBridge(boot);
      attachInlineMessageEdit(boot);
    },
    onTick(state, boot) {
      syncTitleBadge(state, boot);
      attachNativeSearchBridge(boot);
      attachInlineMessageEdit(boot);
    },
    dispose() {
      if (searchDebounce) clearTimeout(searchDebounce);
      hideCtxMenu();
      if (pasteListener) document.removeEventListener('paste', pasteListener, true);
      if (ctxMenuListener) document.removeEventListener('contextmenu', ctxMenuListener, true);
      if (globalClickListener) document.removeEventListener('click', globalClickListener, true);
      pasteListener = ctxMenuListener = globalClickListener = null;
      api.injectStyle(STYLE_ID, '');
      api.injectStyle(CUSTOM_STYLE_ID, '');
    }
  });
}

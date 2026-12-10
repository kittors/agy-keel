import type { BubblePreset, KeelConfig } from '../../types/config.ts';
import type { KeelClientBoot, KeelClientState } from '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const STYLE_ID = 'agy-keel-ux-css';
  const CUSTOM_STYLE_ID = 'agy-keel-custom-css';
  const SEARCH_BOX_ID = 'agy-keel-native-search-ext';
  const PROJ_MORE_ID = 'agy-keel-proj-more-btn';

  const PRESET_HEX: Record<BubblePreset, string> = {
    accent: '#2F75C3',
    slate: '#64748B',
    ocean: '#0284C7',
    sage: '#2E7D5B',
    sand: '#B45309',
    custom: '#2F75C3'
  };

  let baseTitle = document.title.replace(/^\(\d+\)\s*/, '');
  let searchDebounce: ReturnType<typeof setTimeout> | null = null;
  let lastSearchInput: HTMLInputElement | null = null;
  let projectsExpanded = false;
  let lastOverviewConvPath = '';
  let pendingJump: { convId: string; turnNumber: number; stepIndex: number | null; query: string; tries: number } | null = null;
  let jumpTimer: ReturnType<typeof setTimeout> | null = null;

  const resolveBubbleHex = (ux: Partial<KeelConfig['ux']>): string => {
    const preset = (ux.userBubblePreset || 'accent') as BubblePreset;
    if (preset === 'custom' && ux.userBubbleColor) return ux.userBubbleColor;
    return PRESET_HEX[preset] || '#2F75C3';
  };

  const buildUxCss = (ux: Partial<KeelConfig['ux']> = {}): string => {
    const rules: string[] = [];
    if (ux.compactLayout) {
      rules.push(`
        main article, [class*="markdown"], [class*="message-content"] { line-height: 1.46 !important; }
        main article p, [class*="markdown"] p { margin-top: 0.42em !important; margin-bottom: 0.42em !important; }
      `);
    }
    if (ux.longChatRenderTrim !== false) {
      rules.push('[data-testid="user-input-step"], [data-testid="assistant-step"], [data-testid="step-container"], main article { content-visibility: auto; contain-intrinsic-size: auto 140px; }');
    }
    if (ux.keepTurnOutline) {
      rules.push('.conversation-navigator.invisible { visibility: visible !important; opacity: 0.85 !important; pointer-events: auto !important; }');
    }
    if (ux.pinOverviewNarrow) {
      rules.push('[data-testid="overview-panel"], [data-testid="overview-panel-host"] { display: flex !important; }');
    }
    if (ux.customFont) {
      const weight = ux.customFontWeight ? `font-weight: ${ux.customFontWeight} !important;` : '';
      rules.push(`body { font-family: ${JSON.stringify(ux.customFont)}, -apple-system, BlinkMacSystemFont, sans-serif !important; ${weight} }`);
    }
    if (ux.userBubbleTint) {
      const color = resolveBubbleHex(ux);
      const alpha = Math.max(8, Math.min(60, Number(ux.userBubbleStrength) || 18));
      rules.push(`[data-testid="user-input-step"] > div, [data-role="user"], [class*="user-message"] { background: color-mix(in srgb, ${color} ${alpha}%, transparent) !important; border: 1px solid color-mix(in srgb, ${color} ${Math.min(48, alpha + 12)}%, transparent) !important; border-radius: 10px; }`);
    }
    rules.push(`
      #${SEARCH_BOX_ID} { margin-top:8px; padding-top:8px; border-top:1px solid var(--border,rgba(128,128,128,.16)); }
      #${SEARCH_BOX_ID} .keel-sr-head { font-size:11px; font-weight:600; color:var(--muted-foreground,#64748b); padding:2px 8px 6px; }
      #${SEARCH_BOX_ID} .keel-sr-row { padding:6px 8px; border-radius:7px; cursor:pointer; font-size:12px; }
      #${SEARCH_BOX_ID} .keel-sr-row:hover { background:var(--secondary,rgba(128,128,128,.1)); }
      #${SEARCH_BOX_ID} .keel-sr-tag { display:inline-block; padding:1px 5px; margin-left:6px; border-radius:4px; font-size:10px; background:var(--secondary,rgba(128,128,128,.14)); color:var(--muted-foreground,#64748b); }
      .keel-jump-flash { border-radius:10px; box-shadow:0 0 0 2px var(--primary,#2563eb), 0 0 18px color-mix(in srgb,var(--primary,#2563eb) 28%,transparent) !important; transition:box-shadow 400ms ease-out; }
      #${PROJ_MORE_ID} { width:calc(100% - 16px); margin:4px 8px; padding:5px 8px; border:0; border-radius:7px; background:transparent; color:var(--muted-foreground,#64748b); font-size:12px; cursor:pointer; text-align:left; }
      #${PROJ_MORE_ID}:hover { background:var(--secondary,rgba(128,128,128,.1)); color:var(--foreground,#0f172a); }
      .keel-msg-act { opacity:0; margin-left:8px; border:0; background:transparent; color:var(--muted-foreground,#64748b); font-size:11px; cursor:pointer; transition:opacity 120ms ease-out; }
      [data-role="user"]:hover .keel-msg-act, [class*="user-message"]:hover .keel-msg-act { opacity:.9; }
      img:is([src*="shields.io"],[src*="/badge.svg"],[src*="/badges/"],[src*="badgen.net"]) { display:inline-block !important; width:auto !important; max-width:100% !important; height:20px !important; max-height:22px !important; min-height:0 !important; margin:2px 3px !important; padding:0 !important; border:0 !important; border-radius:4px !important; box-shadow:none !important; background:transparent !important; object-fit:contain !important; vertical-align:middle !important; }
      :is(figure,a,span):has(> img:is([src*="shields.io"],[src*="/badge.svg"],[src*="/badges/"],[src*="badgen.net"])), figure:has(img:is([src*="shields.io"],[src*="/badge.svg"],[src*="/badges/"],[src*="badgen.net"])), div:not(:has(h1,h2,h3,p,ul,ol,table,pre,section,article,nav)):has(> img:is([src*="shields.io"],[src*="/badge.svg"],[src*="/badges/"],[src*="badgen.net"])) { display:inline-flex !important; align-items:center !important; gap:4px !important; width:auto !important; max-width:none !important; margin:2px 3px !important; padding:0 !important; border:0 !important; background:transparent !important; box-shadow:none !important; vertical-align:middle !important; }
      figure:has(img:is([src*="shields.io"],[src*="/badge.svg"],[src*="/badges/"],[src*="badgen.net"])) figcaption { display:none !important; }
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

  const syncKeepOverviewOpen = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.keepOverviewOpen) return;
    const curPath = location.pathname || '';
    if (!curPath.startsWith('/c/') || curPath === lastOverviewConvPath) return;
    const toggle = document.querySelector<HTMLButtonElement>('[data-testid="toggle-overview-panel"]');
    const host = document.querySelector<HTMLElement>('[data-testid="overview-panel-host"]');
    if (!toggle) return;
    lastOverviewConvPath = curPath;
    const visible = Boolean(host && host.getBoundingClientRect().width > 40);
    if (!visible && toggle.getAttribute('aria-pressed') !== 'true') {
      try { toggle.click(); } catch {}
    }
  };

  const syncSidebarProjectLimit = (boot: KeelClientBoot | null): void => {
    const limit = Number(boot?.config?.ux?.sidebarProjectLimit || 0);
    const headers = [...document.querySelectorAll<HTMLElement>('[data-testid="project-header-container"]')];
    const items = headers.map(h => h.parentElement?.parentElement).filter((el): el is HTMLElement => Boolean(el));
    if (limit <= 0 || items.length <= limit) {
      for (const item of items) {
        if (item.dataset.keelProjHid) { item.style.display = ''; delete item.dataset.keelProjHid; }
      }
      document.getElementById(PROJ_MORE_ID)?.remove();
      return;
    }
    let hiddenCount = 0;
    for (let i = 0; i < items.length; i++) {
      const shouldHide = !projectsExpanded && i >= limit && !items[i].dataset.keelPinOrder;
      if (shouldHide) {
        items[i].style.display = 'none';
        items[i].dataset.keelProjHid = '1';
        hiddenCount++;
      } else if (items[i].dataset.keelProjHid) {
        items[i].style.display = '';
        delete items[i].dataset.keelProjHid;
      }
    }
    const parent = items[items.length - 1]?.parentElement;
    if (!parent) return;
    let btn = document.getElementById(PROJ_MORE_ID) as HTMLButtonElement | null;
    if (!btn) {
      btn = document.createElement('button');
      btn.id = PROJ_MORE_ID;
      btn.type = 'button';
      btn.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      btn.addEventListener('click', () => {
        projectsExpanded = !projectsExpanded;
        syncSidebarProjectLimit(api.getBoot());
      });
      parent.appendChild(btn);
    }
    btn.textContent = projectsExpanded ? '收起多余项目' : `展开其余 ${hiddenCount} 个项目`;
  };

  const readStepIndexFromEl = (el: Element): number | null => {
    const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    if (!fk) return null;
    let n: Record<string, unknown> | null = (el as unknown as Record<string, Record<string, unknown>>)[fk] || null;
    for (let i = 0; n && i < 12; i++) {
      const p = n.memoizedProps as Record<string, unknown> | undefined;
      if (p && typeof p.userStepIndex === 'number') return p.userStepIndex;
      n = (n.return as Record<string, unknown> | null) || null;
    }
    return null;
  };

  const tryScrollToPendingTurn = (): void => {
    if (!pendingJump) return;
    if (!location.pathname.includes(pendingJump.convId)) {
      if (pendingJump.tries++ < 14) jumpTimer = setTimeout(tryScrollToPendingTurn, 220);
      else pendingJump = null;
      return;
    }
    const steps = [...document.querySelectorAll<HTMLElement>('[data-testid="user-input-step"]')];
    if (!steps.length && pendingJump.tries++ < 14) {
      jumpTimer = setTimeout(tryScrollToPendingTurn, 220);
      return;
    }
    let target: HTMLElement | null = null;
    if (pendingJump.stepIndex !== null) {
      for (const s of steps) {
        const idx = readStepIndexFromEl(s);
        if (idx !== null && idx <= pendingJump.stepIndex) target = s;
      }
    }
    if (!target && pendingJump.turnNumber > 0 && pendingJump.turnNumber <= steps.length) {
      target = steps[pendingJump.turnNumber - 1];
    }
    if (!target && pendingJump.query) {
      const lq = pendingJump.query.toLowerCase();
      target = [...document.querySelectorAll<HTMLElement>('main article, [data-testid="user-input-step"], main pre')]
        .find(el => (el.textContent || '').toLowerCase().includes(lq)) || null;
    }
    if (!target && pendingJump.tries++ < 10) {
      jumpTimer = setTimeout(tryScrollToPendingTurn, 240);
      return;
    }
    pendingJump = null;
    if (target) {
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
      target.classList.add('keel-jump-flash');
      setTimeout(() => { target?.classList.remove('keel-jump-flash'); }, 2600);
    }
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
        const data = await api.apiFetch<{ results?: Array<{ conversationId: string; title?: string; turnNumber?: number; stepIndex?: number | null; kind?: string; snippet?: string }> }>(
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
        const kindMap: Record<string, string> = { code: '代码', command: '命令', text: '正文' };
        box.innerHTML = `<div class="keel-sr-head">Keel 全文匹配 (${items.length})</div>` + items.slice(0, 8).map(r => `
          <div class="keel-sr-row" data-keel-sr-id="${r.conversationId}" data-keel-sr-turn="${r.turnNumber || 1}" data-keel-sr-step="${r.stepIndex ?? ''}">
            <div style="font-weight:500;">${String(r.title || '').replace(/</g, '&lt;')} <span style="opacity:.6;font-size:11px;">第 ${r.turnNumber || 1} 轮</span><span class="keel-sr-tag">${kindMap[r.kind || 'text'] || '正文'}</span></div>
            <div style="font-size:11px;opacity:.72;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${String(r.snippet || '').replace(/</g, '&lt;')}</div>
          </div>`).join('');
        box.querySelectorAll('[data-keel-sr-id]').forEach(row => {
          row.addEventListener('click', () => {
            const id = row.getAttribute('data-keel-sr-id') || '';
            const turnNumber = Number(row.getAttribute('data-keel-sr-turn') || 1);
            const rawStep = row.getAttribute('data-keel-sr-step');
            const stepIndex = rawStep !== null && rawStep !== '' && Number.isFinite(Number(rawStep)) ? Number(rawStep) : null;
            pendingJump = { convId: id, turnNumber, stepIndex, query: q, tries: 0 };
            if (jumpTimer) clearTimeout(jumpTimer);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            const { router } = api.getHostHandles?.() || {};
            if (router?.navigate) { try { router.navigate({ to: `/c/${encodeURIComponent(id)}` }); } catch {} }
            else { try { history.pushState({}, '', `/c/${encodeURIComponent(id)}`); window.dispatchEvent(new PopStateEvent('popstate')); } catch {} }
            jumpTimer = setTimeout(tryScrollToPendingTurn, 320);
          });
        });
      }, 220);
    });
  };

  api.registerSlice('ux', {
    init(_api, boot, state) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      api.injectStyle(CUSTOM_STYLE_ID, boot?.customCss || '');
      syncTitleBadge(state, boot);
      syncKeepOverviewOpen(boot);
      syncSidebarProjectLimit(boot);
      attachNativeSearchBridge(boot);
    },
    onState(state, boot) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      api.injectStyle(CUSTOM_STYLE_ID, boot?.customCss || '');
      syncTitleBadge(state, boot);
      syncSidebarProjectLimit(boot);
      attachNativeSearchBridge(boot);
    },
    onTick(state, boot) {
      syncTitleBadge(state, boot);
      syncKeepOverviewOpen(boot);
      syncSidebarProjectLimit(boot);
      attachNativeSearchBridge(boot);
    },
    dispose() {
      if (searchDebounce) clearTimeout(searchDebounce);
      if (jumpTimer) clearTimeout(jumpTimer);
      pendingJump = null;
      document.getElementById(PROJ_MORE_ID)?.remove();
      document.querySelectorAll<HTMLElement>('[data-keel-proj-hid]').forEach(el => {
        el.style.display = '';
        delete el.dataset.keelProjHid;
      });
      api.injectStyle(STYLE_ID, '');
      api.injectStyle(CUSTOM_STYLE_ID, '');
    }
  });
}

(function () {
  const EXT_ROOT = 'agy-keel';
  const BTN_ID = 'agy-keel-titlebar-btn';
  const SETTINGS_NAV_ID = 'settings-nav-item-Keel';
  const SETTINGS_WRAP_ID = 'agy-keel-settings-nav-wrap';
  const SETTINGS_PANEL_ID = 'agy-keel-settings-panel';
  const SIDECAR_ID = 'agy-keel/keel';
  const SIDECAR_URL_SLUG = 'agy-keel--keel';
  const TAB_ID = 'sidecar__' + SIDECAR_ID + '__/';

  const prev = window.__AGY_KEEL__;
  if (prev && typeof prev.dispose === 'function') {
    try { prev.dispose({ preserveSettings: true }); } catch {}
  }

  const slices = new Map();
  const tickHandlers = new Set();
  const stateHandlers = new Set();
  const fastMutateHandlers = new Set();
  const cleanupFns = [];

  const handoff = window.__AGY_KEEL_SETTINGS_HANDOFF__ || null;
  if (handoff) delete window.__AGY_KEEL_SETTINGS_HANDOFF__;

  let boot = null;
  let state = {};
  let observer = null;
  let tickTimer = null;
  let disposed = false;
  let cachedStore = null;
  let cachedRouter = null;
  let settingsActive = Boolean(handoff?.settingsActive && document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`));
  let pendingOpenSettings = false;
  let pendingSettingsCat = '';
  let hiddenNativeNodes = settingsActive && Array.isArray(handoff?.hiddenNativeNodes) ? handoff.hiddenNativeNodes : [];

  function findHostHandles() {
    if (
      cachedStore && typeof cachedStore.getState === 'function' && typeof cachedStore.dispatch === 'function'
      && cachedRouter && typeof cachedRouter.navigate === 'function'
    ) {
      return { store: cachedStore, router: cachedRouter };
    }
    const rootEl = document.getElementById('root') || document.body?.firstElementChild;
    if (!rootEl) return { store: cachedStore, router: cachedRouter };
    const fk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
    if (!fk) return { store: cachedStore, router: cachedRouter };
    const queue = [rootEl[fk]];
    for (let i = 0; i < queue.length && i < 900; i++) {
      const node = queue[i];
      if (!node) continue;
      const v = node.memoizedProps?.value;
      if (!cachedStore) {
        const s = v?.store || node.memoizedProps?.store || node.stateNode?.store;
        if (s && typeof s.getState === 'function' && typeof s.dispatch === 'function') cachedStore = s;
      }
      if (!cachedRouter && v && typeof v.navigate === 'function' && v.state && v.state.location) {
        cachedRouter = v;
      }
      if (cachedStore && cachedRouter) break;
      if (node.child) queue.push(node.child);
      if (node.sibling) queue.push(node.sibling);
    }
    return { store: cachedStore, router: cachedRouter };
  }

  function collectLeafPanes(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (node.type === 'pane' && node.cascadeId) { out.push(node); return out; }
    if (Array.isArray(node.children)) node.children.forEach(c => collectLeafPanes(c, out));
    if (node.first) collectLeafPanes(node.first, out);
    if (node.second) collectLeafPanes(node.second, out);
    return out;
  }

  function resolvePanelScope(store) {
    const m = /^\/c\/([a-zA-Z0-9_-]+)/.exec(location.pathname || '');
    if (m && m[1]) return { kind: 'cascadeId', cascadeId: m[1] };
    const st = store?.getState?.();
    if ((location.pathname || '/') === '/') {
      const projectId = new URLSearchParams(location.search || '').get('project') || 'outside-of-project';
      const draftMap = st?.sidePanelV2?.draftCascadeIds || {};
      let draftId = draftMap[projectId];
      if (!draftId && store) {
        draftId = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : ('draft-' + Date.now());
        store.dispatch({ type: 'sidePanelV2/ensureDraftCascadeId', payload: { projectId, cascadeId: draftId } });
      }
      if (draftId) return { kind: 'draft', cascadeId: draftId, projectId };
    }
    const layout = st?.multiConvoLayout;
    if (layout?.rootNode) {
      const leaves = collectLeafPanes(layout.rootNode);
      const focused = leaves.find(p => p.id === layout.focusedPaneId || p.cascadeId === layout.focusedPaneId) || leaves[0];
      if (focused?.cascadeId) return { kind: 'cascadeId', cascadeId: focused.cascadeId };
    }
    const convId = st?.conversation?.activeConversationId || st?.conversation?.cascadeId || '';
    return convId ? { kind: 'cascadeId', cascadeId: convId } : null;
  }

  function injectStyle(id, css) {
    let el = document.getElementById(id);
    if (!css) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      el.setAttribute('data-agy-ext-root', EXT_ROOT);
      document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
  }

  function apiFetch(path, opts = {}) {
    if (!boot?.baseUrl) return Promise.resolve(null);
    const headers = Object.assign({ 'x-keel-token': boot.token || '' }, opts.headers || {});
    return fetch(`${boot.baseUrl}${path}`, Object.assign({}, opts, { headers }))
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
  }

  function collectHostThemeVars() {
    const cs = getComputedStyle(document.documentElement);
    const keys = ['--background', '--foreground', '--card', '--primary', '--primary-foreground', '--secondary', '--secondary-foreground', '--muted', '--muted-foreground', '--border', '--sidebar'];
    const vars = {};
    for (const k of keys) {
      const v = cs.getPropertyValue(k).trim();
      if (v) vars[k] = v;
    }
    return vars;
  }

  function pushThemeToIframe(frame) {
    if (frame?.contentWindow) {
      try { frame.contentWindow.postMessage({ type: 'theme-change', payload: { cssVariables: collectHostThemeVars() } }, '*'); } catch {}
    }
  }

  function findKeelSidecarIframes() {
    return [...document.querySelectorAll('[data-testid="sidecar-iframe"]')].filter(f => {
      const src = f.getAttribute('src') || '';
      const title = f.getAttribute('title') || '';
      return src.includes(SIDECAR_URL_SLUG) || title === 'Keel';
    });
  }

  function resolveLiveSidecarUrl() {
    const f = findKeelSidecarIframes()[0];
    if (f) {
      try {
        const u = new URL(f.getAttribute('src') || '');
        u.searchParams.delete('conversationId');
        u.searchParams.delete('view');
        return u.toString();
      } catch {
        const raw = f.getAttribute('src') || '';
        if (raw) return raw;
      }
    }
    const uiBase = boot?.pluginBaseUrl || boot?.baseUrl || '';
    if (!uiBase) return '';
    return `${uiBase}/?token=${encodeURIComponent(boot?.token || '')}`;
  }

  function buildSettingsIframeUrl(cat) {
    const raw = resolveLiveSidecarUrl();
    if (!raw) return '';
    try {
      const u = new URL(raw);
      u.searchParams.set('view', 'settings');
      if (cat) u.searchParams.set('cat', cat);
      return u.toString();
    } catch {
      return raw + (raw.includes('?') ? '&' : '?') + 'view=settings' + (cat ? `&cat=${encodeURIComponent(cat)}` : '');
    }
  }

  function isNativeKeelPaneOpen() {
    return findKeelSidecarIframes().some(f => {
      const r = f.getBoundingClientRect();
      return r.width > 16 && r.height > 16;
    });
  }

  function openHostPane(tabId, content) {
    const { store, router } = findHostHandles();
    const panelScope = resolvePanelScope(store);
    if (!store || !panelScope) return false;
    store.dispatch({ type: 'sidePanelV2/setContent', payload: { panelScope, content, tabId } });
    store.dispatch({ type: 'sidePanel/setContent', payload: { panelScope, content, tabId } });
    store.dispatch({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: true } });
    try { router?.navigate?.({ search: p => ({ ...(p || {}), tab: tabId }), replace: true, unsafeRelative: 'path' }); } catch {}
    return true;
  }

  function openSidecarDrawer(route = '/') {
    const { store, router } = findHostHandles();
    if (route === '/' && store) {
      const panelScope = resolvePanelScope(store);
      if (panelScope) {
        if (isNativeKeelPaneOpen()) {
          store.dispatch({ type: 'sidePanelV2/clearContent', payload: { panelScope, tabId: TAB_ID } });
          store.dispatch({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: false } });
          try { router?.navigate?.({ search: p => { const n = { ...(p || {}) }; if (n.tab === TAB_ID) delete n.tab; return n; }, replace: true, unsafeRelative: 'path' }); } catch {}
        } else {
          const url = resolveLiveSidecarUrl();
          openHostPane(TAB_ID, { type: 'sidecarView', sidecarView: { sidecarId: SIDECAR_ID, path: '/', url, title: 'Keel', queryParams: {} } });
        }
        setTimeout(scheduleTick, 120);
        setTimeout(scheduleTick, 360);
        return;
      }
    }

    const existing = document.getElementById('agy-keel-drawer');
    const uiBase = boot.pluginBaseUrl || boot.baseUrl;
    const targetSrc = `${uiBase}${route}${route.includes('?') ? '&' : '?'}drawer=1&token=${encodeURIComponent(boot.token || '')}`;
    if (existing) {
      const f = existing.querySelector('iframe');
      if (f && f.getAttribute('data-route') !== route) { f.setAttribute('data-route', route); f.src = targetSrc; return; }
      existing.remove();
      return;
    }
    const wrap = document.createElement('div');
    wrap.id = 'agy-keel-drawer';
    wrap.setAttribute('data-agy-ext-root', EXT_ROOT);
    wrap.style.cssText = 'position:fixed;top:44px;right:12px;width:440px;max-width:calc(100vw - 24px);height:min(760px,calc(100vh - 60px));z-index:9998;border-radius:14px;overflow:hidden;border:1px solid var(--border,rgba(15,23,42,.12));background:var(--background,#fff);box-shadow:0 16px 42px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.06);display:flex;flex-direction:column;';
    const f = document.createElement('iframe');
    f.setAttribute('data-route', route);
    f.src = targetSrc;
    f.style.cssText = 'width:100%;height:100%;border:0;background:transparent;';
    f.addEventListener('load', () => pushThemeToIframe(f));
    wrap.appendChild(f);
    document.body.appendChild(wrap);
  }

  function mountTitlebarToggle() {
    injectStyle('agy-keel-shell-css',
      `[data-testid="${BTN_ID}"]{position:relative;-webkit-app-region:no-drag;transition:transform 100ms cubic-bezier(0,0,.58,1),background-color 140ms cubic-bezier(0,0,.58,1),color 140ms cubic-bezier(0,0,.58,1);}` +
      `[data-testid="${BTN_ID}"]:active{transform:scale(.91);}` +
      `[data-testid="${BTN_ID}"] .keel-tb-dot{position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:9999px;pointer-events:none;box-shadow:0 0 0 1.5px var(--background,#fff);opacity:0;transform:scale(.6);transition:opacity 150ms cubic-bezier(0,0,.58,1),transform 180ms cubic-bezier(.22,1,.36,1);}` +
      `[data-testid="${BTN_ID}"][data-keel-tone="WARN"] .keel-tb-dot{opacity:1;transform:none;background:#b25000;}` +
      `[data-testid="${BTN_ID}"][data-keel-tone="CRITICAL"] .keel-tb-dot{opacity:1;transform:none;background:#d92d20;}` +
      `.dark [data-testid="${BTN_ID}"][data-keel-tone="WARN"] .keel-tb-dot{background:#ffd60a;}` +
      `.dark [data-testid="${BTN_ID}"][data-keel-tone="CRITICAL"] .keel-tb-dot{background:#ff6961;}` +
      `[data-testid="${SETTINGS_PANEL_ID}"]{width:100%;height:100%;display:flex;flex-direction:column;background:var(--background,#fff);}` +
      `[data-testid="${SETTINGS_PANEL_ID}"] iframe{width:100%;height:100%;border:0;display:block;background:transparent;}` +
      `[data-keel-settings-active="1"] [data-testid^="settings-nav-item-"]:not([data-testid="${SETTINGS_NAV_ID}"]){background:transparent !important;}`
    );

    if (!boot?.config?.titlebarQuickToggle) {
      document.querySelectorAll(`[data-testid="${BTN_ID}"]`).forEach(el => el.remove());
      return;
    }

    const anchors = [...document.querySelectorAll('[data-testid="titlebar-more-actions"]')];
    const targets = anchors.length ? anchors : [...document.querySelectorAll('[data-testid="toggle-overview-panel"]')];
    const open = isNativeKeelPaneOpen();

    for (const anchor of targets) {
      const parent = anchor.parentElement;
      if (!parent) continue;
      let btn = parent.querySelector(`:scope > [data-testid="${BTN_ID}"]`);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-testid', BTN_ID);
        btn.setAttribute('data-agy-ext-root', EXT_ROOT);
        btn.className = 'agy-button agy-button-icon-lg inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 h-7 w-7 shrink-0 rounded-lg group bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary';
        btn.innerHTML =
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" opacity="0.52"/>' +
          '<rect x="5" y="5" width="14" height="14" rx="3.5"/>' +
          '<path d="M8 12h2l1.2-2.6L13 14.6l1.1-2.6H16"/>' +
          '</svg>' +
          '<span class="keel-tb-dot" aria-hidden="true"></span>';
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSidecarDrawer('/'); });
        parent.insertBefore(btn, anchor);
      }
      const mem = state?.memory;
      const tone = mem?.status === 'CRITICAL' ? 'CRITICAL' : (mem?.status === 'WARN' ? 'WARN' : 'HEALTHY');
      const totalTxt = mem?.ag_total_mb ? (mem.ag_total_mb >= 1024 ? `${(mem.ag_total_mb / 1024).toFixed(2)} GB` : `${Math.round(mem.ag_total_mb)} MB`) : '';
      const suffix = tone === 'CRITICAL' ? '（占用过高）' : (tone === 'WARN' ? '（占用偏高）' : '');
      const label = 'Keel' + (totalTxt ? ` · ${totalTxt}` : '') + suffix;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', String(open));
      btn.dataset.keelTone = tone;
      btn.classList.toggle('bg-secondary', open);
      btn.classList.toggle('text-foreground', open);
      btn.classList.toggle('text-secondary-foreground', !open);
      btn.classList.toggle('bg-transparent', !open);
    }
  }

  function findSettingsContainers() {
    const searchInput = document.querySelector('[data-testid="settings-search-input"]');
    const anchorBtn = document.querySelector('[data-testid="settings-nav-item-Browser"]')
      || document.querySelector('[data-testid="settings-nav-item-Models"]')
      || document.querySelector('[data-testid="settings-nav-item-General"]');
    if (!searchInput || !anchorBtn) return null;
    let sideCol = searchInput.parentElement;
    while (sideCol && sideCol.parentElement && sideCol.parentElement !== document.body) {
      const parent = sideCol.parentElement;
      const kids = [...parent.children].filter(el => el.nodeType === 1);
      if (kids.length >= 2) {
        const idx = kids.indexOf(sideCol);
        const sibling = kids[idx + 1];
        if (sibling && sibling.getBoundingClientRect().width >= 260) {
          return { anchorBtn, sideCol, contentCol: sibling };
        }
      }
      sideCol = parent;
    }
    return null;
  }

  function deactivateSettingsView() {
    settingsActive = false;
    for (const item of hiddenNativeNodes) {
      if (item.node?.isConnected) item.node.style.display = item.prevDisplay;
    }
    hiddenNativeNodes = [];
    document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`)?.remove();
    const ctx = findSettingsContainers();
    if (ctx?.sideCol) delete ctx.sideCol.dataset.keelSettingsActive;
    const navBtn = document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`);
    if (navBtn) {
      navBtn.classList.remove('bg-sidebar-secondary');
      navBtn.classList.add('hover:bg-sidebar-muted');
    }
  }

  function activateSettingsView(cat) {
    const ctx = findSettingsContainers();
    if (!ctx) return;
    const { sideCol, contentCol } = ctx;
    const url = buildSettingsIframeUrl(cat);
    if (!url) return;
    if (!settingsActive) {
      hiddenNativeNodes = [];
      for (const ch of [...contentCol.children]) {
        if (ch.getAttribute('data-testid') === SETTINGS_PANEL_ID) continue;
        const cs = getComputedStyle(ch);
        if (cs.position === 'absolute' && ch.tagName === 'BUTTON') continue;
        hiddenNativeNodes.push({ node: ch, prevDisplay: ch.style.display || '' });
        ch.style.display = 'none';
      }
    }
    settingsActive = true;
    sideCol.dataset.keelSettingsActive = '1';
    const navBtn = document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`);
    if (navBtn) {
      navBtn.classList.add('bg-sidebar-secondary');
      navBtn.classList.remove('hover:bg-sidebar-muted');
    }
    let panel = contentCol.querySelector(`:scope > [data-testid="${SETTINGS_PANEL_ID}"]`);
    if (!panel) {
      panel = document.createElement('div');
      panel.setAttribute('data-testid', SETTINGS_PANEL_ID);
      panel.setAttribute('data-agy-ext-root', EXT_ROOT);
      const frame = document.createElement('iframe');
      frame.title = 'Keel 设置';
      frame.src = url;
      frame.addEventListener('load', () => { pushThemeToIframe(frame); setTimeout(() => pushThemeToIframe(frame), 120); });
      panel.appendChild(frame);
      contentCol.appendChild(panel);
    } else {
      const frame = panel.querySelector('iframe');
      if (cat && frame) {
        try { frame.contentWindow?.postMessage?.({ type: 'agy-keel-set-cat', cat }, '*'); } catch {}
      }
      pushThemeToIframe(frame);
    }
  }

  function openNativeSettingsToKeel(cat) {
    pendingOpenSettings = true;
    pendingSettingsCat = typeof cat === 'string' ? cat : '';
    if (document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`)) {
      pendingOpenSettings = false;
      const targetCat = pendingSettingsCat;
      pendingSettingsCat = '';
      activateSettingsView(targetCat);
      return;
    }
    const { router } = findHostHandles();
    try { router?.navigate?.({ search: p => ({ ...(p || {}), settingsOpen: true }), replace: true, unsafeRelative: 'path' }); } catch {}
    setTimeout(mountNativeSettingsEntry, 120);
    setTimeout(mountNativeSettingsEntry, 320);
  }

  function mountNativeSettingsEntry() {
    const ctx = findSettingsContainers();
    if (!ctx) {
      if (settingsActive) { settingsActive = false; hiddenNativeNodes = []; }
      return;
    }
    const { anchorBtn, sideCol } = ctx;
    const anchorWrap = anchorBtn.parentElement;
    if (!anchorWrap?.parentElement) return;
    if (!sideCol.querySelector(`[data-testid="${SETTINGS_WRAP_ID}"]`)) {
      const wrap = document.createElement('div');
      wrap.setAttribute('data-testid', SETTINGS_WRAP_ID);
      wrap.setAttribute('data-agy-ext-root', EXT_ROOT);
      wrap.className = 'relative group/nav-item mx-2';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', SETTINGS_NAV_ID);
      btn.className = 'flex items-center gap-1.5 w-full px-2 py-1 rounded-lg cursor-pointer border-none text-left transition-all outline-none hover:bg-sidebar-muted';
      btn.innerHTML = '<span class="transition-colors select-none truncate flex-1 text-secondary-foreground group-hover/nav-item:text-foreground">Keel</span>';
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); window.__AGY_KEEL__?.activateSettingsView?.(); });
      wrap.appendChild(btn);
      anchorWrap.insertAdjacentElement('afterend', wrap);
    }
    if (!sideCol.dataset.keelClickBound) {
      sideCol.dataset.keelClickBound = '1';
      sideCol.addEventListener('click', (e) => {
        const hit = e.target?.closest?.('[data-testid^="settings-nav-item-"]');
        const live = window.__AGY_KEEL__;
        if (hit && hit.getAttribute('data-testid') !== SETTINGS_NAV_ID && live?.isSettingsOpen?.()) {
          live.deactivateSettingsView?.();
        }
      }, true);
    }
    if (pendingOpenSettings) {
      pendingOpenSettings = false;
      const targetCat = pendingSettingsCat;
      pendingSettingsCat = '';
      activateSettingsView(targetCat);
    } else if (settingsActive) {
      pushThemeToIframe(document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"] iframe`));
    }
  }

  function scheduleTick() {
    if (disposed || document.hidden || tickTimer) return;
    tickTimer = setTimeout(() => {
      tickTimer = null;
      if (disposed || document.hidden) return;
      mountTitlebarToggle();
      mountNativeSettingsEntry();
      for (const fn of tickHandlers) { try { fn(state, boot); } catch {} }
    }, 100);
  }

  function registerSlice(name, slice) {
    slices.set(name, slice);
    if (typeof slice?.onTick === 'function') tickHandlers.add(slice.onTick);
    if (typeof slice?.onState === 'function') stateHandlers.add(slice.onState);
    if (boot && typeof slice?.init === 'function') { try { slice.init(api, boot, state); } catch {} }
  }

  function applyState(patch) {
    if (disposed || !patch || typeof patch !== 'object') return;
    if (patch.config && boot) {
      boot = Object.assign({}, boot, { config: patch.config });
    }
    state = Object.assign({}, state, patch);
    for (const fn of stateHandlers) { try { fn(state, boot); } catch {} }
    scheduleTick();
  }

  function startObserver() {
    if (observer || typeof MutationObserver !== 'function') return;
    observer = new MutationObserver((mutations) => {
      if (fastMutateHandlers.size > 0) {
        for (const fn of fastMutateHandlers) { try { fn(mutations); } catch {} }
      }
      scheduleTick();
    });
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-describedby', 'data-tooltip-id', 'data-state', 'data-open', 'class', 'data-theme'] });
    const visHandler = () => { if (!document.hidden) scheduleTick(); };
    const msgHandler = (ev) => {
      const d = ev?.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'agy-keel-open-settings') return openNativeSettingsToKeel(d.cat || '');
      if (d.type === 'agy-keel-close-drawer') { document.getElementById('agy-keel-drawer')?.remove(); return; }
      if (d.type === 'agy-keel-open-conversation' && d.id) {
        const to = '/c/' + encodeURIComponent(String(d.id));
        const { router } = findHostHandles();
        if (router?.navigate) { try { router.navigate({ to }); return; } catch {} }
        try { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); } catch {}
        return;
      }
      if (d.type === 'agy-keel-open-browser' && /^https?:\/\//i.test(String(d.url || ''))) {
        const u = String(d.url);
        const tid = 'keel-br-' + u.replace(/\W/g, '').slice(-14);
        openHostPane(tid, { type: 'customView', customView: { customPaneKey: 'browser', serializedInputs: JSON.stringify({ tabId: tid, agentTabId: tid, initialUrl: u, entryUrl: u, pageTitle: String(d.title || u) }) } });
      }
    };
    document.addEventListener('visibilitychange', visHandler);
    window.addEventListener('message', msgHandler);
    cleanupFns.push(() => document.removeEventListener('visibilitychange', visHandler));
    cleanupFns.push(() => window.removeEventListener('message', msgHandler));
  }

  const api = {
    hash: '',
    EXT_ROOT,
    injectStyle,
    apiFetch,
    openSidecarDrawer,
    openNativeSettingsToKeel,
    activateSettingsView,
    deactivateSettingsView,
    isSettingsOpen: () => Boolean(settingsActive),
    getHostHandles: findHostHandles,
    registerSlice,
    registerFastMutate(fn) { if (typeof fn === 'function') fastMutateHandlers.add(fn); },
    unregisterFastMutate(fn) { fastMutateHandlers.delete(fn); },
    applyState,
    getBoot: () => boot,
    getState: () => state,
    boot(bootCfg, initialState) {
      boot = bootCfg;
      api.hash = bootCfg.hash || '';
      state = initialState || {};
      for (const [, slice] of slices) {
        if (typeof slice?.init === 'function') { try { slice.init(api, boot, state); } catch {} }
      }
      startObserver();
      scheduleTick();
    },
    dispose(opts) {
      const keepSettings = Boolean(opts && opts.preserveSettings && settingsActive && document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`));
      disposed = true;
      if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
      if (observer) { observer.disconnect(); observer = null; }
      for (const fn of cleanupFns) { try { fn(); } catch {} }
      if (keepSettings) {
        window.__AGY_KEEL_SETTINGS_HANDOFF__ = { settingsActive: true, hiddenNativeNodes };
      } else {
        deactivateSettingsView();
      }
      for (const [, slice] of slices) { if (typeof slice?.dispose === 'function') { try { slice.dispose(); } catch {} } }
      document.querySelectorAll(`[data-agy-ext-root="${EXT_ROOT}"]`).forEach(el => {
        if (keepSettings) {
          const tid = el.getAttribute('data-testid');
          if (tid === SETTINGS_PANEL_ID || tid === SETTINGS_WRAP_ID || el.id === 'agy-keel-shell-css') return;
        }
        el.remove();
      });
      tickHandlers.clear();
      stateHandlers.clear();
      fastMutateHandlers.clear();
      slices.clear();
    }
  };

  window.__AGY_KEEL__ = api;
})();

(function () {
  const EXT_ROOT = 'agy-keel';
  const prev = window.__AGY_KEEL__;
  if (prev && typeof prev.dispose === 'function') {
    try { prev.dispose(); } catch {}
  }

  const slices = new Map();
  const tickHandlers = new Set();
  const stateHandlers = new Set();
  const cleanupFns = [];

  let boot = null;
  let state = {};
  let observer = null;
  let tickTimer = null;
  let disposed = false;

  function scheduleTick() {
    if (disposed || document.hidden || tickTimer) return;
    tickTimer = setTimeout(() => {
      tickTimer = null;
      if (disposed || document.hidden) return;
      for (const fn of tickHandlers) {
        try { fn(state, boot); } catch {}
      }
      mountTitlebarToggle();
      mountNativeSettingsEntry();
    }, 120);
  }

  function injectStyle(id, css) {
    let el = document.getElementById(id);
    if (!css) {
      el?.remove();
      return;
    }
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

  function openSidecarDrawer(route = '/') {
    const existing = document.getElementById('agy-keel-drawer');
    if (existing) {
      const iframe = existing.querySelector('iframe');
      const targetSrc = `${boot.baseUrl}${route}${route.includes('?') ? '&' : '?'}token=${encodeURIComponent(boot.token || '')}`;
      if (iframe && iframe.getAttribute('data-route') !== route) {
        iframe.setAttribute('data-route', route);
        iframe.src = targetSrc;
        return;
      }
      existing.remove();
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'agy-keel-drawer';
    wrap.setAttribute('data-agy-ext-root', EXT_ROOT);
    wrap.style.cssText = 'position:fixed;top:44px;right:12px;width:410px;max-width:calc(100vw - 24px);height:min(760px,calc(100vh - 60px));z-index:9998;border-radius:12px;overflow:hidden;border:1px solid var(--border,rgba(128,128,128,.22));background:var(--background,#ffffff);box-shadow:0 14px 36px rgba(0,0,0,.18);display:flex;flex-direction:column;';

    const iframe = document.createElement('iframe');
    iframe.setAttribute('data-route', route);
    iframe.src = `${boot.baseUrl}${route}${route.includes('?') ? '&' : '?'}token=${encodeURIComponent(boot.token || '')}`;
    iframe.style.cssText = 'width:100%;height:100%;border:0;background:transparent;';
    wrap.appendChild(iframe);
    document.body.appendChild(wrap);
  }

  function mountTitlebarToggle() {
    if (!boot?.config?.titlebarQuickToggle) {
      document.getElementById('agy-keel-titlebar-btn')?.remove();
      return;
    }
    if (document.getElementById('agy-keel-titlebar-btn')) {
      updateTitlebarStatusDot();
      return;
    }
    const anchor = document.querySelector('[data-testid="conversation-header-actions"], header button[aria-label*="More"], header button[aria-label*="菜单"]');
    const parent = anchor?.parentElement;
    if (!parent) return;

    const btn = document.createElement('button');
    btn.id = 'agy-keel-titlebar-btn';
    btn.type = 'button';
    btn.title = 'Keel 控制台（内存守护 · 聚光灯 · 用量）';
    btn.setAttribute('data-agy-ext-root', EXT_ROOT);
    btn.style.cssText = 'position:relative;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;border:0;background:transparent;color:var(--foreground,currentColor);cursor:pointer;opacity:.84;transition:background-color .15s ease,opacity .15s ease;';
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L20 12L12 21L4 12L12 3Z"/><path d="M12 3V21"/></svg><span id="agy-keel-tb-dot" style="position:absolute;top:4px;right:4px;width:6px;height:6px;border-radius:99px;display:none;"></span>';
    btn.addEventListener('mouseenter', () => { btn.style.opacity = '1'; btn.style.background = 'var(--accent,rgba(128,128,128,.12))'; });
    btn.addEventListener('mouseleave', () => { btn.style.opacity = '.84'; btn.style.background = 'transparent'; });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSidecarDrawer('/');
    });
    parent.insertBefore(btn, anchor);
    updateTitlebarStatusDot();
  }

  function updateTitlebarStatusDot() {
    const dot = document.getElementById('agy-keel-tb-dot');
    if (!dot) return;
    const memStatus = state?.memory?.status;
    const waiting = Number(state?.spotlight?.counts?.waiting || 0);
    if (memStatus === 'CRITICAL') {
      dot.style.display = 'block';
      dot.style.background = '#d93025';
    } else if (memStatus === 'WARN' || waiting > 0) {
      dot.style.display = 'block';
      dot.style.background = '#d97706';
    } else if (Number(state?.spotlight?.counts?.active || 0) > 0) {
      dot.style.display = 'block';
      dot.style.background = '#2f75c3';
    } else {
      dot.style.display = 'none';
    }
  }

  function mountNativeSettingsEntry() {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return;
    const navButtons = Array.from(dialog.querySelectorAll('nav button, aside button'));
    if (navButtons.length < 3) return;
    if (dialog.querySelector('[data-testid="agy-keel-settings-nav"]')) return;

    const browserBtn = navButtons.find(b => /browser|浏览器/i.test(b.textContent || '')) || navButtons[navButtons.length - 1];
    const navItem = browserBtn.cloneNode(false);
    navItem.setAttribute('data-testid', 'agy-keel-settings-nav');
    navItem.setAttribute('data-agy-ext-root', EXT_ROOT);
    navItem.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="margin-right:8px;flex-shrink:0;"><path d="M12 3L20 12L12 21L4 12L12 3Z"/><path d="M12 3V21"/></svg><span>Keel</span>';
    navItem.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const contentHost = dialog.querySelector('[role="tabpanel"], main') || dialog.lastElementChild;
      if (!contentHost) {
        openSidecarDrawer('/settings');
        return;
      }
      let frame = dialog.querySelector('[data-testid="agy-keel-settings-panel"]');
      if (!frame) {
        frame = document.createElement('iframe');
        frame.setAttribute('data-testid', 'agy-keel-settings-panel');
        frame.setAttribute('data-agy-ext-root', EXT_ROOT);
        frame.src = `${boot.baseUrl}/settings?embedded=1&token=${encodeURIComponent(boot.token || '')}`;
        frame.style.cssText = 'width:100%;height:100%;min-height:520px;border:0;background:transparent;';
        Array.from(contentHost.children).forEach(ch => { ch.style.display = 'none'; });
        contentHost.appendChild(frame);
      } else {
        frame.style.display = 'block';
      }
    });
    browserBtn.insertAdjacentElement('afterend', navItem);
  }

  function registerSlice(name, slice) {
    slices.set(name, slice);
    if (typeof slice?.onTick === 'function') tickHandlers.add(slice.onTick);
    if (typeof slice?.onState === 'function') stateHandlers.add(slice.onState);
    if (boot && typeof slice?.init === 'function') {
      try { slice.init(api, boot, state); } catch {}
    }
  }

  function applyState(patch) {
    if (disposed || !patch || typeof patch !== 'object') return;
    state = Object.assign({}, state, patch);
    updateTitlebarStatusDot();
    for (const fn of stateHandlers) {
      try { fn(state, boot); } catch {}
    }
    scheduleTick();
  }

  function startObserver() {
    if (observer || typeof MutationObserver !== 'function') return;
    observer = new MutationObserver(() => scheduleTick());
    observer.observe(document.body, { childList: true, subtree: true });
    const visHandler = () => { if (!document.hidden) scheduleTick(); };
    document.addEventListener('visibilitychange', visHandler);
    cleanupFns.push(() => document.removeEventListener('visibilitychange', visHandler));
  }

  const api = {
    hash: '',
    EXT_ROOT,
    injectStyle,
    apiFetch,
    openSidecarDrawer,
    registerSlice,
    applyState,
    getBoot: () => boot,
    getState: () => state,
    boot(bootCfg, initialState) {
      boot = bootCfg;
      api.hash = bootCfg.hash || '';
      state = initialState || {};
      for (const [, slice] of slices) {
        if (typeof slice?.init === 'function') {
          try { slice.init(api, boot, state); } catch {}
        }
      }
      startObserver();
      scheduleTick();
    },
    dispose() {
      disposed = true;
      if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
      if (observer) { observer.disconnect(); observer = null; }
      for (const fn of cleanupFns) { try { fn(); } catch {} }
      for (const [, slice] of slices) {
        if (typeof slice?.dispose === 'function') {
          try { slice.dispose(); } catch {}
        }
      }
      document.querySelectorAll(`[data-agy-ext-root="${EXT_ROOT}"]`).forEach(el => el.remove());
      tickHandlers.clear();
      stateHandlers.clear();
      slices.clear();
    }
  };

  window.__AGY_KEEL__ = api;
})();

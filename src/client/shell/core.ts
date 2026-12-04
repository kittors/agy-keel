import type {
  FastMutateCallback,
  KeelClientApi,
  KeelClientBoot,
  KeelClientSlice,
  KeelClientState
} from '../types.d.ts';
import {
  activateSettingsView,
  deactivateSettingsView,
  findHostHandles,
  isNativeKeelPaneOpen,
  mountNativeSettingsEntry,
  openHostPane,
  openNativeSettingsToKeel,
  openSidecarDrawer
} from './drawer.ts';
import {
  BTN_ID,
  buildShellCss,
  EXT_ROOT,
  SETTINGS_PANEL_ID,
  SETTINGS_WRAP_ID,
  shellRt
} from './styles.ts';

function injectStyle(id: string, css: string): void {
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

function apiFetch<T = Record<string, unknown>>(path: string, opts: RequestInit = {}): Promise<T | null> {
  if (!shellRt.boot?.baseUrl) return Promise.resolve(null);
  const headers = Object.assign({ 'x-keel-token': shellRt.boot.token || '' }, opts.headers || {});
  return fetch(`${shellRt.boot.baseUrl}${path}`, Object.assign({}, opts, { headers }))
    .then(r => (r.ok ? (r.json() as Promise<T>) : null))
    .catch(() => null);
}

function mountTitlebarToggle(): void {
  injectStyle('agy-keel-shell-css', buildShellCss());

  if (!shellRt.boot?.config?.titlebarQuickToggle) {
    document.querySelectorAll(`[data-testid="${BTN_ID}"]`).forEach(el => el.remove());
    return;
  }

  const anchors = [...document.querySelectorAll('[data-testid="titlebar-more-actions"]')];
  const targets = anchors.length ? anchors : [...document.querySelectorAll('[data-testid="toggle-overview-panel"]')];
  const open = isNativeKeelPaneOpen();

  for (const anchor of targets) {
    const parent = anchor.parentElement;
    if (!parent) continue;
    let btn = parent.querySelector<HTMLButtonElement>(`:scope > [data-testid="${BTN_ID}"]`);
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
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openSidecarDrawer('/'); });
      parent.insertBefore(btn, anchor);
    }
    const mem = shellRt.state?.memory;
    const tone = mem?.status === 'CRITICAL' ? 'CRITICAL' : (mem?.status === 'WARN' ? 'WARN' : 'HEALTHY');
    const totalTxt = mem?.ag_total_mb
      ? (mem.ag_total_mb >= 1024 ? `${(mem.ag_total_mb / 1024).toFixed(2)} GB` : `${Math.round(mem.ag_total_mb)} MB`)
      : '';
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

function scheduleTick(): void {
  if (shellRt.disposed || document.hidden || shellRt.tickTimer) return;
  shellRt.tickTimer = setTimeout(() => {
    shellRt.tickTimer = null;
    if (shellRt.disposed || document.hidden) return;
    mountTitlebarToggle();
    mountNativeSettingsEntry();
    for (const fn of shellRt.tickHandlers) { try { fn(shellRt.state, shellRt.boot); } catch {} }
  }, 100);
}
shellRt.scheduleTick = scheduleTick;

function unregisterSlice(name: string): void {
  const prev = shellRt.slices.get(name);
  if (prev) {
    if (typeof prev.onTick === 'function') shellRt.tickHandlers.delete(prev.onTick);
    if (typeof prev.onState === 'function') shellRt.stateHandlers.delete(prev.onState);
    try { prev.dispose?.(); } catch {}
    shellRt.slices.delete(name);
  }
  shellRt.remoteSliceHashes.delete(name);
}

function registerSlice(name: string, slice: KeelClientSlice): void {
  unregisterSlice(name);
  shellRt.slices.set(name, slice);
  if (typeof slice?.onTick === 'function') shellRt.tickHandlers.add(slice.onTick);
  if (typeof slice?.onState === 'function') shellRt.stateHandlers.add(slice.onState);
  if (shellRt.boot && typeof slice?.init === 'function') { try { slice.init(api, shellRt.boot, shellRt.state); } catch {} }
}

function markRemoteSlice(name: string, hash: string): void {
  if (name && hash) shellRt.remoteSliceHashes.set(name, hash);
}

function getRemoteSliceMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of shellRt.remoteSliceHashes.entries()) out[k] = v;
  return out;
}

function applyState(patch: Partial<KeelClientState>): void {
  if (shellRt.disposed || !patch || typeof patch !== 'object') return;
  if (patch.config && shellRt.boot) {
    shellRt.boot = Object.assign({}, shellRt.boot, { config: patch.config });
  }
  shellRt.state = Object.assign({}, shellRt.state, patch);
  for (const fn of shellRt.stateHandlers) { try { fn(shellRt.state, shellRt.boot); } catch {} }
  scheduleTick();
}

function isOwnNode(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement;
  return Boolean(el?.closest?.(`[data-agy-ext-root="${EXT_ROOT}"]`));
}

function isOwnMutation(m: MutationRecord): boolean {
  if (m.type === 'attributes' && /^(?:data-agy-sp-|data-keel-)/.test(m.attributeName || '')) return true;
  if (isOwnNode(m.target)) return true;
  if (m.type === 'childList' && m.addedNodes.length + m.removedNodes.length > 0) {
    for (const n of m.addedNodes) if (!isOwnNode(n)) return false;
    for (const n of m.removedNodes) if (!isOwnNode(n)) return false;
    return true;
  }
  return false;
}

function startObserver(): void {
  if (shellRt.observer || typeof MutationObserver !== 'function') return;
  shellRt.observer = new MutationObserver(mutations => {
    const external = mutations.filter(m => !isOwnMutation(m));
    if (external.length === 0) return;
    if (shellRt.fastMutateHandlers.size > 0) {
      for (const fn of shellRt.fastMutateHandlers.values()) { try { fn(external); } catch {} }
    }
    scheduleTick();
  });
  shellRt.observer.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-describedby', 'data-tooltip-id', 'data-state', 'data-open', 'class', 'data-theme']
  });
  const visHandler = (): void => { if (!document.hidden) scheduleTick(); };
  const msgHandler = (ev: MessageEvent): void => {
    const d = ev?.data as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'agy-keel-open-settings') { openNativeSettingsToKeel(String(d.cat || '')); return; }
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
      openHostPane(tid, {
        type: 'customView',
        customView: {
          customPaneKey: 'browser',
          serializedInputs: JSON.stringify({ tabId: tid, agentTabId: tid, initialUrl: u, entryUrl: u, pageTitle: String(d.title || u) })
        }
      });
    }
  };
  document.addEventListener('visibilitychange', visHandler);
  window.addEventListener('message', msgHandler);
  shellRt.cleanupFns.push(() => document.removeEventListener('visibilitychange', visHandler));
  shellRt.cleanupFns.push(() => window.removeEventListener('message', msgHandler));
}

const api: KeelClientApi = {
  hash: '',
  EXT_ROOT,
  injectStyle,
  apiFetch,
  openSidecarDrawer,
  openNativeSettingsToKeel,
  activateSettingsView,
  deactivateSettingsView,
  isSettingsOpen: () => Boolean(shellRt.settingsActive),
  getHostHandles: findHostHandles,
  registerSlice,
  unregisterSlice,
  markRemoteSlice,
  getRemoteSliceMap,
  registerFastMutate(fnOrKey: FastMutateCallback | string, maybeFn?: FastMutateCallback): void {
    if (typeof fnOrKey === 'function') shellRt.fastMutateHandlers.set(fnOrKey, fnOrKey);
    else if (typeof fnOrKey === 'string' && typeof maybeFn === 'function') shellRt.fastMutateHandlers.set(fnOrKey, maybeFn);
  },
  unregisterFastMutate(fnOrKey: FastMutateCallback | string): void {
    shellRt.fastMutateHandlers.delete(fnOrKey);
  },
  applyState,
  getBoot: () => shellRt.boot,
  getState: () => shellRt.state,
  boot(bootCfg: KeelClientBoot, initialState?: KeelClientState): void {
    shellRt.boot = bootCfg;
    api.hash = bootCfg.hash || '';
    shellRt.state = initialState || {};
    for (const [, slice] of shellRt.slices) {
      if (typeof slice?.init === 'function') { try { slice.init(api, shellRt.boot, shellRt.state); } catch {} }
    }
    startObserver();
    scheduleTick();
  },
  dispose(opts?: { preserveSettings?: boolean }): void {
    const keepSettings = Boolean(opts?.preserveSettings && shellRt.settingsActive && document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`));
    shellRt.disposed = true;
    if (shellRt.tickTimer) { clearTimeout(shellRt.tickTimer); shellRt.tickTimer = null; }
    if (shellRt.observer) { shellRt.observer.disconnect(); shellRt.observer = null; }
    for (const fn of shellRt.cleanupFns) { try { fn(); } catch {} }
    if (keepSettings) {
      window.__AGY_KEEL_SETTINGS_HANDOFF__ = { settingsActive: true, hiddenNativeNodes: shellRt.hiddenNativeNodes };
    } else {
      deactivateSettingsView();
    }
    for (const [, slice] of shellRt.slices) { if (typeof slice?.dispose === 'function') { try { slice.dispose(); } catch {} } }
    document.querySelectorAll(`[data-agy-ext-root="${EXT_ROOT}"]`).forEach(el => {
      if (keepSettings) {
        const tid = el.getAttribute('data-testid');
        if (tid === SETTINGS_PANEL_ID || tid === SETTINGS_WRAP_ID || el.id === 'agy-keel-shell-css') return;
      }
      el.remove();
    });
    shellRt.tickHandlers.clear();
    shellRt.stateHandlers.clear();
    shellRt.fastMutateHandlers.clear();
    shellRt.slices.clear();
    shellRt.remoteSliceHashes.clear();
  }
};

window.__AGY_KEEL__ = api;

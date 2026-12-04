import type { HostHandles, HostStore } from '../types.d.ts';
import {
  EXT_ROOT,
  SETTINGS_NAV_ID,
  SETTINGS_PANEL_ID,
  SETTINGS_WRAP_ID,
  shellRt,
  SIDECAR_ID,
  SIDECAR_URL_SLUG,
  TAB_ID
} from './styles.ts';

interface FiberNode {
  memoizedProps?: { value?: { store?: HostStore; navigate?: unknown; state?: { location?: unknown } }; store?: HostStore };
  stateNode?: { store?: HostStore };
  child?: FiberNode;
  sibling?: FiberNode;
}

interface LayoutNode {
  type?: string;
  id?: string;
  cascadeId?: string;
  children?: LayoutNode[];
  first?: LayoutNode;
  second?: LayoutNode;
}

export function findHostHandles(): HostHandles {
  if (
    shellRt.cachedStore && typeof shellRt.cachedStore.getState === 'function' && typeof shellRt.cachedStore.dispatch === 'function'
    && shellRt.cachedRouter && typeof shellRt.cachedRouter.navigate === 'function'
  ) {
    return { store: shellRt.cachedStore, router: shellRt.cachedRouter };
  }
  const rootEl = document.getElementById('root') || document.body?.firstElementChild;
  if (!rootEl) return { store: shellRt.cachedStore, router: shellRt.cachedRouter };
  const fk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
  if (!fk) return { store: shellRt.cachedStore, router: shellRt.cachedRouter };
  const queue: FiberNode[] = [(rootEl as unknown as Record<string, FiberNode>)[fk]];
  for (let i = 0; i < queue.length && i < 900; i++) {
    const node = queue[i];
    if (!node) continue;
    const v = node.memoizedProps?.value;
    if (!shellRt.cachedStore) {
      const s = v?.store || node.memoizedProps?.store || node.stateNode?.store;
      if (s && typeof s.getState === 'function' && typeof s.dispatch === 'function') shellRt.cachedStore = s;
    }
    if (!shellRt.cachedRouter && v && typeof v.navigate === 'function' && v.state && v.state.location) {
      shellRt.cachedRouter = v as HostHandles['router'];
    }
    if (shellRt.cachedStore && shellRt.cachedRouter) break;
    if (node.child) queue.push(node.child);
    if (node.sibling) queue.push(node.sibling);
  }
  return { store: shellRt.cachedStore, router: shellRt.cachedRouter };
}

function collectLeafPanes(node: LayoutNode | null | undefined, out: LayoutNode[] = []): LayoutNode[] {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'pane' && node.cascadeId) { out.push(node); return out; }
  if (Array.isArray(node.children)) node.children.forEach(c => collectLeafPanes(c, out));
  if (node.first) collectLeafPanes(node.first, out);
  if (node.second) collectLeafPanes(node.second, out);
  return out;
}

export function resolvePanelScope(store: HostStore | null): Record<string, unknown> | null {
  const m = /^\/c\/([a-zA-Z0-9_-]+)/.exec(location.pathname || '');
  if (m && m[1]) return { kind: 'cascadeId', cascadeId: m[1] };
  const st = (store?.getState?.() || {}) as Record<string, Record<string, unknown>>;
  if ((location.pathname || '/') === '/') {
    const projectId = new URLSearchParams(location.search || '').get('project') || 'outside-of-project';
    const draftMap = (st?.sidePanelV2?.draftCascadeIds || {}) as Record<string, string>;
    let draftId = draftMap[projectId];
    if (!draftId && store) {
      draftId = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : ('draft-' + Date.now());
      store.dispatch?.({ type: 'sidePanelV2/ensureDraftCascadeId', payload: { projectId, cascadeId: draftId } });
    }
    if (draftId) return { kind: 'draft', cascadeId: draftId, projectId };
  }
  const layout = st?.multiConvoLayout as { rootNode?: LayoutNode; focusedPaneId?: string } | undefined;
  if (layout?.rootNode) {
    const leaves = collectLeafPanes(layout.rootNode);
    const focused = leaves.find(p => p.id === layout.focusedPaneId || p.cascadeId === layout.focusedPaneId) || leaves[0];
    if (focused?.cascadeId) return { kind: 'cascadeId', cascadeId: focused.cascadeId };
  }
  const convId = String(st?.conversation?.activeConversationId || st?.conversation?.cascadeId || '');
  return convId ? { kind: 'cascadeId', cascadeId: convId } : null;
}

export function collectHostThemeVars(): Record<string, string> {
  const cs = getComputedStyle(document.documentElement);
  const keys = ['--background', '--foreground', '--card', '--primary', '--primary-foreground', '--secondary', '--secondary-foreground', '--muted', '--muted-foreground', '--border', '--sidebar'];
  const vars: Record<string, string> = {};
  for (const k of keys) {
    const v = cs.getPropertyValue(k).trim();
    if (v) vars[k] = v;
  }
  return vars;
}

export function pushThemeToIframe(frame: HTMLIFrameElement | null): void {
  if (frame?.contentWindow) {
    try { frame.contentWindow.postMessage({ type: 'theme-change', payload: { cssVariables: collectHostThemeVars() } }, '*'); } catch {}
  }
}

export function findKeelSidecarIframes(): HTMLIFrameElement[] {
  return [...document.querySelectorAll<HTMLIFrameElement>('[data-testid="sidecar-iframe"]')].filter(f => {
    const src = f.getAttribute('src') || '';
    const title = f.getAttribute('title') || '';
    return src.includes(SIDECAR_URL_SLUG) || title === 'Keel';
  });
}

export function resolveLiveSidecarUrl(): string {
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
  const uiBase = shellRt.boot?.pluginBaseUrl || shellRt.boot?.baseUrl || '';
  if (!uiBase) return '';
  return `${uiBase}/?token=${encodeURIComponent(shellRt.boot?.token || '')}`;
}

export function buildSettingsIframeUrl(cat?: string): string {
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

export function isNativeKeelPaneOpen(): boolean {
  return findKeelSidecarIframes().some(f => {
    const r = f.getBoundingClientRect();
    return r.width > 16 && r.height > 16;
  });
}

export function openHostPane(tabId: string, content: Record<string, unknown>): boolean {
  const { store, router } = findHostHandles();
  const panelScope = resolvePanelScope(store);
  if (!store || !panelScope) return false;
  store.dispatch?.({ type: 'sidePanelV2/setContent', payload: { panelScope, content, tabId } });
  store.dispatch?.({ type: 'sidePanel/setContent', payload: { panelScope, content, tabId } });
  store.dispatch?.({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: true } });
  try { router?.navigate?.({ search: (p: Record<string, unknown>) => ({ ...(p || {}), tab: tabId }), replace: true, unsafeRelative: 'path' }); } catch {}
  return true;
}

export function openSidecarDrawer(route = '/'): void {
  const { store, router } = findHostHandles();
  if (route === '/' && store) {
    const panelScope = resolvePanelScope(store);
    if (panelScope) {
      if (isNativeKeelPaneOpen()) {
        store.dispatch?.({ type: 'sidePanelV2/clearContent', payload: { panelScope, tabId: TAB_ID } });
        store.dispatch?.({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: false } });
        try {
          router?.navigate?.({
            search: (p: Record<string, unknown>) => {
              const n = { ...(p || {}) };
              if (n.tab === TAB_ID) delete n.tab;
              return n;
            },
            replace: true,
            unsafeRelative: 'path'
          });
        } catch {}
      } else {
        const url = resolveLiveSidecarUrl();
        openHostPane(TAB_ID, { type: 'sidecarView', sidecarView: { sidecarId: SIDECAR_ID, path: '/', url, title: 'Keel', queryParams: {} } });
      }
      setTimeout(() => shellRt.scheduleTick(), 120);
      setTimeout(() => shellRt.scheduleTick(), 360);
      return;
    }
  }

  const existing = document.getElementById('agy-keel-drawer');
  const uiBase = shellRt.boot?.pluginBaseUrl || shellRt.boot?.baseUrl || '';
  const targetSrc = `${uiBase}${route}${route.includes('?') ? '&' : '?'}drawer=1&token=${encodeURIComponent(shellRt.boot?.token || '')}`;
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

export function findSettingsContainers(): { anchorBtn: HTMLElement; sideCol: HTMLElement; contentCol: HTMLElement } | null {
  const searchInput = document.querySelector<HTMLElement>('[data-testid="settings-search-input"]');
  const anchorBtn = document.querySelector<HTMLElement>('[data-testid="settings-nav-item-Browser"]')
    || document.querySelector<HTMLElement>('[data-testid="settings-nav-item-Models"]')
    || document.querySelector<HTMLElement>('[data-testid="settings-nav-item-General"]');
  if (!searchInput || !anchorBtn) return null;
  let sideCol = searchInput.parentElement;
  while (sideCol && sideCol.parentElement && sideCol.parentElement !== document.body) {
    const parent = sideCol.parentElement;
    const kids = [...parent.children].filter((el): el is HTMLElement => el.nodeType === 1);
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

export function deactivateSettingsView(): void {
  shellRt.settingsActive = false;
  for (const item of shellRt.hiddenNativeNodes) {
    if (item.node?.isConnected) item.node.style.display = item.prevDisplay;
  }
  shellRt.hiddenNativeNodes = [];
  document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`)?.remove();
  const ctx = findSettingsContainers();
  if (ctx?.sideCol) delete ctx.sideCol.dataset.keelSettingsActive;
  const navBtn = document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`);
  if (navBtn) {
    navBtn.classList.remove('bg-sidebar-secondary');
    navBtn.classList.add('hover:bg-sidebar-muted');
  }
}

export function activateSettingsView(cat?: string): void {
  const ctx = findSettingsContainers();
  if (!ctx) return;
  const { sideCol, contentCol } = ctx;
  const url = buildSettingsIframeUrl(cat);
  if (!url) return;
  if (!shellRt.settingsActive) {
    shellRt.hiddenNativeNodes = [];
    for (const ch of [...contentCol.children] as HTMLElement[]) {
      if (ch.getAttribute('data-testid') === SETTINGS_PANEL_ID) continue;
      const cs = getComputedStyle(ch);
      if (cs.position === 'absolute' && ch.tagName === 'BUTTON') continue;
      shellRt.hiddenNativeNodes.push({ node: ch, prevDisplay: ch.style.display || '' });
      ch.style.display = 'none';
    }
  }
  shellRt.settingsActive = true;
  sideCol.dataset.keelSettingsActive = '1';
  const navBtn = document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`);
  if (navBtn) {
    navBtn.classList.add('bg-sidebar-secondary');
    navBtn.classList.remove('hover:bg-sidebar-muted');
  }
  let panel = contentCol.querySelector<HTMLElement>(`:scope > [data-testid="${SETTINGS_PANEL_ID}"]`);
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

export function openNativeSettingsToKeel(cat?: string): void {
  shellRt.pendingOpenSettings = true;
  shellRt.pendingSettingsCat = typeof cat === 'string' ? cat : '';
  if (document.querySelector(`[data-testid="${SETTINGS_NAV_ID}"]`)) {
    shellRt.pendingOpenSettings = false;
    const targetCat = shellRt.pendingSettingsCat;
    shellRt.pendingSettingsCat = '';
    activateSettingsView(targetCat);
    return;
  }
  const { router } = findHostHandles();
  try { router?.navigate?.({ search: (p: Record<string, unknown>) => ({ ...(p || {}), settingsOpen: true }), replace: true, unsafeRelative: 'path' }); } catch {}
  setTimeout(mountNativeSettingsEntry, 120);
  setTimeout(mountNativeSettingsEntry, 320);
}

export function mountNativeSettingsEntry(): void {
  const ctx = findSettingsContainers();
  if (!ctx) {
    if (shellRt.settingsActive) { shellRt.settingsActive = false; shellRt.hiddenNativeNodes = []; }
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
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); window.__AGY_KEEL__?.activateSettingsView?.(); });
    wrap.appendChild(btn);
    anchorWrap.insertAdjacentElement('afterend', wrap);
  }
  if (!sideCol.dataset.keelClickBound) {
    sideCol.dataset.keelClickBound = '1';
    sideCol.addEventListener('click', e => {
      const hit = (e.target as Element | null)?.closest?.('[data-testid^="settings-nav-item-"]');
      const live = window.__AGY_KEEL__;
      if (hit && hit.getAttribute('data-testid') !== SETTINGS_NAV_ID && live?.isSettingsOpen?.()) {
        live.deactivateSettingsView?.();
      }
    }, true);
  }
  if (shellRt.pendingOpenSettings) {
    shellRt.pendingOpenSettings = false;
    const targetCat = shellRt.pendingSettingsCat;
    shellRt.pendingSettingsCat = '';
    activateSettingsView(targetCat);
  } else if (shellRt.settingsActive) {
    pushThemeToIframe(document.querySelector<HTMLIFrameElement>(`[data-testid="${SETTINGS_PANEL_ID}"] iframe`));
  }
}

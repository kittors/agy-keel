import type { KeelClientState } from '../types.d.ts';
import { spReadHostStoreActiveMap } from './host-store.ts';
import { hideHoverCard, renderHoverCard, requestPriorityTelemetry } from './hover-card.ts';
import { clearRow, collectDockSessions, filterDockSessions, resolveRowSession, upsertInlineTimer } from './row-sync.ts';
import { findNativeActivityIndicator, findSidebarRows, getRowConversationId, startTipSuppression } from './sidebar-dom.ts';
import type { SpotlightSession } from './state.ts';
import {
  SP_COMPLETED_TTL_MS,
  SP_DOCK_COLLAPSED_KEY,
  SP_DOCK_FILTER_KEY,
  SP_EXT_ATTR,
  SP_STYLE_ID,
  spAcknowledgeAllCompleted,
  spAcknowledgeCompleted,
  spExtractConversationId,
  spGetCfg,
  spGetCurrentConversationId,
  spLoadPersistedCompleted,
  spPersistCompleted,
  spRt,
  spSetDockCollapsed,
  spSetDockFilter
} from './state.ts';
import { buildSpotlightStyles } from './styles.ts';
import { spCopyText, spFormatAgo, spFormatCompact, spFormatReadableProject, spIsInteractiveEl, spSyncOpaqueSidebarBase } from './utils.ts';

if (spRt.api) {
  const api = spRt.api;
  let colorSchemeMql: MediaQueryList | null = null;

  const navigateToConversation = (id: string): void => {
    if (!id) return;
    if (spRt.completedSessions.has(id)) spAcknowledgeCompleted(id, Date.now());
    spRt.hideDockPopover(true);
    hideHoverCard();
    for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href^="/c/"]')) {
      if (link.closest?.(`[${SP_EXT_ATTR}="${spRt.extId}"]`)) continue;
      if (spExtractConversationId(link.getAttribute('href') || '') === id) {
        link.click();
        scheduleSync();
        return;
      }
    }
    const { router } = api.getHostHandles?.() || {};
    if (router?.navigate) {
      try { router.navigate({ to: `/c/${encodeURIComponent(id)}` }); scheduleSync(); return; } catch {}
    }
    try {
      history.pushState({}, '', `/c/${encodeURIComponent(id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      scheduleSync();
    } catch {}
  };
  api.navigateToConversation = navigateToConversation;
  spRt.navigateToConversation = navigateToConversation;

  const pruneMaps = (nowMs: number, visibleIds: Set<string>): void => {
    if (nowMs - spRt.lastPruneMs < 60_000) return;
    spRt.lastPruneMs = nowMs;
    for (const [id, ts] of spRt.ackedCompletedAt.entries()) if (nowMs - ts > SP_COMPLETED_TTL_MS * 2) spRt.ackedCompletedAt.delete(id);
    for (const [id, ts] of spRt.recentClickAckMs.entries()) if (nowMs - ts > 60_000) spRt.recentClickAckMs.delete(id);
    let dirty = false;
    for (const [id, entry] of spRt.completedSessions.entries()) {
      if (nowMs - entry.completedAtMs > SP_COMPLETED_TTL_MS) { spRt.completedSessions.delete(id); dirty = true; }
    }
    if (dirty) spPersistCompleted();
    for (const map of [spRt.domIdleObservedAt, spRt.localRunningSince, spRt.localPausedElapsed, spRt.activeObserved, spRt.lastDomActiveSeenMs, spRt.dockOrderTime] as Array<Map<string, unknown>>) {
      for (const id of map.keys()) if (!spRt.sessionMap.has(id) && !visibleIds.has(id)) map.delete(id);
    }
    if (spRt.requestedTelemetryIds.size > 120) spRt.requestedTelemetryIds.clear();
    if (spRt.priorityTelemetryCache.size > 120) spRt.priorityTelemetryCache.clear();
  };

  const syncAll = (): void => {
    if (spRt.destroyed) return;
    const cfg = spGetCfg();
    if (!spRt.styleInjected || !document.getElementById(SP_STYLE_ID)) {
      api.injectStyle(SP_STYLE_ID, buildSpotlightStyles());
      spRt.styleInjected = true;
    }
    const styleName = ['pill', 'aurora', 'subtle'].includes(cfg.highlightStyle) ? cfg.highlightStyle : 'pill';
    if (document.documentElement.getAttribute('data-agy-sp-style') !== styleName) {
      document.documentElement.setAttribute('data-agy-sp-style', styleName);
    }

    const nowMs = Date.now();
    const currentId = spGetCurrentConversationId();
    const hostActiveMap = cfg.enabled ? spReadHostStoreActiveMap() : new Map();
    const rows = findSidebarRows();
    if (rows.length > 0) spSyncOpaqueSidebarBase(rows[0], false);

    const rowEntries: Array<{ row: Element; id: string; indicator: ReturnType<typeof findNativeActivityIndicator> }> = [];
    const primaryById = new Map<string, { row: Element; indicator: ReturnType<typeof findNativeActivityIndicator> }>();
    for (const row of rows) {
      if (!cfg.enabled) { clearRow(row); continue; }
      const id = getRowConversationId(row);
      if (!id) continue;
      const indicator = findNativeActivityIndicator(row);
      rowEntries.push({ row, id, indicator });
      const prev = primaryById.get(id);
      if (!prev || (!prev.indicator && indicator)) primaryById.set(id, { row, indicator });
    }

    const resolvedById = new Map<string, SpotlightSession>();
    const visibleIds = new Set<string>([...primaryById.keys(), ...hostActiveMap.keys()]);
    for (const [id, primary] of primaryById.entries()) {
      resolvedById.set(id, resolveRowSession(primary.row, id, nowMs, primary.indicator, cfg, hostActiveMap.get(id) || null));
    }

    for (const { row, id, indicator } of rowEntries) {
      const session = resolvedById.get(id);
      if (!session) continue;
      const isCurrentRow = Boolean((currentId && id === currentId) || row.classList?.contains('bg-sidebar-secondary'));
      if (isCurrentRow) {
        if (row.getAttribute('data-agy-sp-current') !== 'true') row.setAttribute('data-agy-sp-current', 'true');
      } else if (row.hasAttribute('data-agy-sp-current')) {
        row.removeAttribute('data-agy-sp-current');
      }
      const isHighlighted = ['running', 'waiting', 'cancelling', 'completed'].includes(session.status);
      if (isHighlighted) {
        if (row.getAttribute('data-agy-sp-running') !== 'true') row.setAttribute('data-agy-sp-running', 'true');
        if (row.getAttribute('data-agy-sp-status') !== session.status) row.setAttribute('data-agy-sp-status', session.status);
      } else {
        if (row.hasAttribute('data-agy-sp-running')) row.removeAttribute('data-agy-sp-running');
        if (row.hasAttribute('data-agy-sp-status')) row.removeAttribute('data-agy-sp-status');
      }
      upsertInlineTimer(row, session, nowMs, indicator?.el || null, cfg);
    }

    spRt.syncDock(resolvedById, hostActiveMap, nowMs, cfg);
    spRt.syncFilter(resolvedById, hostActiveMap, nowMs, cfg);
    pruneMaps(nowMs, visibleIds);

    if (spRt.hoveredRow && !spRt.hoveredRow.isConnected && spRt.hoveredSessionId) {
      const escId = spRt.hoveredSessionId.replace(/["\\]/g, '\\$&');
      const rebound = document.querySelector(`[data-conversation-id="${escId}"]:hover, a[href*="${escId}"]:hover`);
      if (rebound && rebound.isConnected && !rebound.closest?.('.agy-sp-dock-popover')) {
        spRt.hoveredRow = rebound;
      }
    }
    if (spRt.hoveredRow && spRt.hoveredRow.isConnected && spRt.hoveredSessionId) renderHoverCard(spRt.hoveredRow, spRt.hoveredSessionId);
    else if (spRt.hoveredRow && !spRt.hoveredRow.isConnected) hideHoverCard();
  };

  const scheduleSync = (): void => {
    if (spRt.syncScheduled || spRt.destroyed) return;
    spRt.syncScheduled = true;
    requestAnimationFrame(() => { spRt.syncScheduled = false; syncAll(); });
  };
  spRt.scheduleSync = scheduleSync;

  const onPointerOver = (event: PointerEvent): void => {
    const cfg = spGetCfg();
    if (!cfg.enabled || !cfg.showHoverCard) return;
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row], .agy-sp-dock-item');
    if (!row || row.closest?.('.agy-sp-dock-popover')) {
      if (spRt.hoveredRow) hideHoverCard();
      return;
    }
    if (spIsInteractiveEl(target, row)) {
      if (spRt.hoveredRow) hideHoverCard();
      return;
    }
    const id = getRowConversationId(row);
    if (!id) return;
    if (row === spRt.hoveredRow && id === spRt.hoveredSessionId) return;

    if (spRt.hoverOpenTimer) clearTimeout(spRt.hoverOpenTimer);
    spRt.hoveredRow = row;
    spRt.hoveredSessionId = id;
    const cachedSession = spRt.sessionMap.get(id);
    if (cachedSession?.telemetry?.source !== 'sqlite') requestPriorityTelemetry(id);
    startTipSuppression(row, cachedSession?.title || '');
    spRt.hoverOpenTimer = setTimeout(() => {
      spRt.hoverOpenTimer = null;
      if (spRt.hoveredRow === row && row.isConnected) renderHoverCard(row, id);
    }, 140);
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (!spRt.hoveredRow) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (related && spRt.hoveredRow.contains(related) && !spIsInteractiveEl(related, spRt.hoveredRow)) return;
    const nextRow = related?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row], .agy-sp-dock-item');
    if (nextRow && nextRow === spRt.hoveredRow && !spIsInteractiveEl(related, spRt.hoveredRow)) return;
    hideHoverCard();
  };

  const onRowClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row]');
    if (!row || spIsInteractiveEl(target, row)) return;
    const id = getRowConversationId(row);
    if (!id) return;
    const nowMs = Date.now();
    spRt.recentClickAckMs.set(id, nowMs);
    if (spRt.completedSessions.has(id)) spAcknowledgeCompleted(id, nowMs);
    scheduleSync();
    setTimeout(scheduleSync, 90);
  };

  const onWindowFocus = (): void => { spSyncOpaqueSidebarBase(null, true); scheduleSync(); };
  const onColorSchemeChange = (): void => { spSyncOpaqueSidebarBase(null, true); scheduleSync(); };
  const onBlurOrPointerDown = (): void => { if (spRt.hoveredRow) hideHoverCard(); spRt.hideDockPopover(true); };
  const onAnyScroll = (event: Event): void => {
    const tgt = event?.target;
    const isDoc = tgt === window || tgt === document || tgt === document.documentElement || tgt === document.body;
    if (spRt.hoveredRow) {
      const scroller = tgt instanceof Element ? tgt : null;
      if (isDoc || !scroller || scroller.contains(spRt.hoveredRow)) hideHoverCard();
    }
    if (spRt.dockPopover?.getAttribute('data-open') === 'true') {
      const scroller = tgt instanceof Element ? tgt : null;
      if (isDoc || (scroller && !spRt.dockPopover.contains(scroller) && (!spRt.dockEl || scroller.contains(spRt.dockEl)))) {
        spRt.hideDockPopover(true);
      }
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => { if (event?.key === 'Escape') { if (spRt.hoveredRow) hideHoverCard(); spRt.hideDockPopover(true); } };

  const ingestState = (state: KeelClientState): void => {
    const list = state?.spotlight?.sessions;
    if (!Array.isArray(list)) return;
    spRt.sessionMap.clear();
    for (const item of list) {
      const s = item as unknown as SpotlightSession;
      if (s?.id) spRt.sessionMap.set(s.id, s);
    }
  };

  api.registerSlice('spotlight', {
    init(_api, _boot, state) {
      spRt.destroyed = false;
      spLoadPersistedCompleted();
      try {
        const savedCol = localStorage.getItem(SP_DOCK_COLLAPSED_KEY);
        if (savedCol !== null) {
          spRt.dockCollapsed = savedCol === 'true';
          spRt.dockUserToggled = true;
        }
        const savedFilter = localStorage.getItem(SP_DOCK_FILTER_KEY);
        if (savedFilter === 'todo' || savedFilter === 'running' || savedFilter === 'all') spRt.dockFilter = savedFilter;
      } catch {}
      ingestState(state);

      document.addEventListener('pointerover', onPointerOver, true);
      document.addEventListener('pointerout', onPointerOut, true);
      document.addEventListener('pointerdown', onBlurOrPointerDown, true);
      document.addEventListener('click', onRowClick, true);
      document.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('scroll', onAnyScroll, true);
      window.addEventListener('blur', onBlurOrPointerDown);
      window.addEventListener('focus', onWindowFocus);
      window.addEventListener('popstate', onWindowFocus);
      try {
        colorSchemeMql = window.matchMedia?.('(prefers-color-scheme: dark)') || null;
        colorSchemeMql?.addEventListener?.('change', onColorSchemeChange);
      } catch {}

      spRt.tickTimer = setInterval(() => {
        if (spRt.destroyed || document.hidden) return;
        const hasLive = spRt.lastDockItems.length > 0 || spRt.completedSessions.size > 0 || Boolean(spRt.hoveredRow);
        if (!hasLive) {
          spRt.idleTickCounter++;
          if (spRt.idleTickCounter < 5) return;
        }
        spRt.idleTickCounter = 0;
        syncAll();
      }, 1000);

      api.spotlightBridge = {
        rt: spRt,
        getCfg: spGetCfg,
        getCurrentId: spGetCurrentConversationId,
        collectDockSessions,
        filterDockSessions,
        ackCompleted: spAcknowledgeCompleted,
        ackAllCompleted: spAcknowledgeAllCompleted,
        setCollapsed: spSetDockCollapsed,
        setFilter: spSetDockFilter,
        copyText: spCopyText,
        formatAgo: spFormatAgo,
        formatCompact: spFormatCompact,
        formatProject: spFormatReadableProject,
        scheduleSync
      };
      syncAll();
    },
    onState(state) { ingestState(state); scheduleSync(); },
    onTick() { scheduleSync(); },
    dispose() {
      spRt.destroyed = true;
      if (spRt.tickTimer) { clearInterval(spRt.tickTimer); spRt.tickTimer = null; }
      if (spRt.hoverOpenTimer) { clearTimeout(spRt.hoverOpenTimer); spRt.hoverOpenTimer = null; }
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onBlurOrPointerDown, true);
      document.removeEventListener('click', onRowClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onAnyScroll, true);
      window.removeEventListener('blur', onBlurOrPointerDown);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('popstate', onWindowFocus);
      try { colorSchemeMql?.removeEventListener?.('change', onColorSchemeChange); } catch {}
      colorSchemeMql = null;
      hideHoverCard();
      spRt.removeDock();
      spRt.removeFilter();
      delete api.spotlightBridge;
      spRt.dockPopover?.remove();
      spRt.hoverCard?.remove();
      spRt.dockPopover = spRt.hoverCard = null;
      spRt.colorProbeCtx = null;
      document.documentElement.style.removeProperty('--agy-sp-opaque-base');
      document.documentElement.removeAttribute('data-agy-sp-style');
      for (const row of findSidebarRows()) clearRow(row);
      spRt.styleInjected = false;
      spRt.lastDomActiveSeenMs.clear();
      spRt.dockOrderTime.clear();
      spRt.dockEmptySinceMs = 0;
      api.injectStyle(SP_STYLE_ID, '');
    }
  });
}

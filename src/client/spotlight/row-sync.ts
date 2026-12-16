import type { HostStoreActivity } from './host-store.ts';
import { spBuildHostStoreDockSession, spReadHostStoreUnreadList, spReadHostSummaryLastModMs } from './host-store.ts';
import type { NativeIndicator } from './sidebar-dom.ts';
import { findNativeRelativeAgeEl, findNativeUnreadDotEl } from './sidebar-dom.ts';
import type { SpotlightCfg, SpotlightDockFilter, SpotlightSession } from './state.ts';
import {
  SP_COMPLETED_TTL_MS,
  SP_EXT_ATTR,
  SP_IDLE_GRACE_MS,
  SP_REFOCUS_COMPLETED_HOLD_MS,
  spAcknowledgeCompleted,
  spGetCurrentConversationId,
  spIsWindowFocused,
  spMarkSessionCompleted,
  spPersistCompleted,
  spRt
} from './state.ts';
import { spCopyText, spFormatCompact } from './utils.ts';

export function resolveRowSession(
  row: Element,
  id: string,
  nowMs: number,
  indicator: NativeIndicator | null,
  cfg: SpotlightCfg,
  hostActive: HostStoreActivity | null = null
): SpotlightSession {
  const fromBackend = spRt.sessionMap.get(id) || null;
  const sbState = row.getAttribute('data-agy-sb-state') || '';
  const sbIsUnreadOrRead = sbState === 'unread' || sbState === 'read';
  const domRunning = Boolean(indicator?.el || (row.getAttribute('data-agy-sb-running') === 'true' && !sbIsUnreadOrRead) || row.getAttribute('data-native-running') === 'true');
  const nativeAgeEl = !domRunning ? findNativeRelativeAgeEl(row) : null;
  const nativeShowsIdleAge = Boolean(nativeAgeEl);
  const domWaiting = sbState === 'waiting';
  const storeActive = Boolean(hostActive);
  const storeWaiting = hostActive?.status === 'waiting';
  const backendTrustedOverIdleAge = Boolean(fromBackend && (fromBackend.runStateSource === 'api' || fromBackend.status === 'waiting' || fromBackend.activityKind === 'subagent' || fromBackend.activityKind === 'background'));
  const backendActive = Boolean(fromBackend && ['running', 'waiting', 'cancelling'].includes(fromBackend.status) && (!nativeShowsIdleAge || backendTrustedOverIdleAge));
  const nativeUnreadDot = !domRunning && !domWaiting ? findNativeUnreadDotEl(row) : null;

  if (domRunning || domWaiting) spRt.lastDomActiveSeenMs.set(id, nowMs);
  let isRunning = domRunning || domWaiting || backendActive || storeActive;
  if (isRunning) {
    spRt.lastActiveSeenMs.set(id, nowMs);
    spRt.domIdleObservedAt.delete(id);
  } else {
    const lastSeen = spRt.lastActiveSeenMs.get(id) || 0;
    const lastDomSeen = spRt.lastDomActiveSeenMs.get(id) || 0;
    const domRecentlyActive = lastDomSeen > 0 && nowMs - lastDomSeen <= SP_IDLE_GRACE_MS;
    const canHoldGrace = !nativeShowsIdleAge && !nativeUnreadDot && (
      domRecentlyActive
      || (fromBackend?.runStateSource !== 'api' && lastSeen > 0 && nowMs - lastSeen <= SP_IDLE_GRACE_MS)
    );
    if (canHoldGrace) {
      isRunning = true;
      spRt.domIdleObservedAt.delete(id);
    } else {
      spRt.lastActiveSeenMs.delete(id);
      spRt.lastDomActiveSeenMs.delete(id);
      if (nativeShowsIdleAge) spRt.domIdleObservedAt.set(id, fromBackend?.updatedAtMs || 0);
    }
  }

  let status = 'idle';
  if (isRunning) {
    if (fromBackend?.status === 'waiting' || domWaiting || storeWaiting) status = 'waiting';
    else if (fromBackend?.status === 'cancelling') status = 'cancelling';
    else status = 'running';
  }
  const activityKind = isRunning
    ? (status === 'waiting' ? 'waiting' : (fromBackend?.activityKind && fromBackend.activityKind !== 'idle' ? fromBackend.activityKind : (hostActive?.activityKind || (indicator?.kind === 'background' ? 'background' : 'main'))))
    : 'idle';

  const backendStartMs = (backendActive ? (fromBackend?.activeTurnStartedAtMs || fromBackend?.lastTurnStartedAtMs || null) : null)
    || fromBackend?.lastTurnStartedAtMs
    || hostActive?.startedAtMs
    || null;
  if (isRunning) {
    const started = backendStartMs || spRt.localRunningSince.get(id) || nowMs;
    spRt.localRunningSince.set(id, started);
    spRt.activeObserved.set(id, { startedAtMs: started, lastStatus: status });
    if (spRt.completedSessions.delete(id)) spPersistCompleted();
  } else {
    const observed = spRt.activeObserved.get(id);
    const domUnread = sbState === 'unread' || row.getAttribute('data-unread') === 'true' || Boolean(nativeUnreadDot);
    if (observed) {
      spRt.activeObserved.delete(id);
      const dur = typeof fromBackend?.lastTurnDurationMs === 'number' && Number.isFinite(fromBackend.lastTurnDurationMs)
        ? fromBackend.lastTurnDurationMs
        : Math.max(0, nowMs - observed.startedAtMs);
      spMarkSessionCompleted(id, { completedAtMs: fromBackend?.completedAtMs || nowMs, durationMs: dur, nowMs });
    } else if (typeof fromBackend?.completedAtMs === 'number' && Number.isFinite(fromBackend.completedAtMs)) {
      spMarkSessionCompleted(id, { completedAtMs: fromBackend.completedAtMs, durationMs: fromBackend.lastTurnDurationMs, nowMs });
    } else if (domUnread) {
      const lastModMs = fromBackend?.updatedAtMs ?? spReadHostSummaryLastModMs(id);
      if (!lastModMs || nowMs - lastModMs <= SP_COMPLETED_TTL_MS) {
        spMarkSessionCompleted(id, { completedAtMs: lastModMs || nowMs, durationMs: fromBackend?.lastTurnDurationMs, nowMs });
      }
    }
    spRt.localRunningSince.delete(id);
    spRt.localPausedElapsed.delete(id);
  }

  let completedEntry = cfg.highlightCompleted ? (spRt.completedSessions.get(id) || null) : null;
  if (completedEntry) {
    const currentId = spGetCurrentConversationId();
    const focused = spIsWindowFocused();
    const staleHostMod = completedEntry.durationMs == null ? spReadHostSummaryLastModMs(id) : null;
    const expired = (nowMs - completedEntry.completedAtMs > SP_COMPLETED_TTL_MS)
      || (staleHostMod !== null && nowMs - staleHostMod > SP_COMPLETED_TTL_MS)
      || (completedEntry.autoClearAtMs !== null && Number.isFinite(completedEntry.autoClearAtMs) && nowMs >= completedEntry.autoClearAtMs);
    if (expired) {
      spAcknowledgeCompleted(id, nowMs);
      completedEntry = null;
    } else if (currentId && currentId === id && focused) {
      if (completedEntry.completedOnBlur) {
        completedEntry.completedOnBlur = false;
        completedEntry.autoClearAtMs = nowMs + SP_REFOCUS_COMPLETED_HOLD_MS;
        spPersistCompleted();
      } else if (completedEntry.autoClearAtMs === null || !Number.isFinite(completedEntry.autoClearAtMs)) {
        spAcknowledgeCompleted(id, nowMs);
        completedEntry = null;
      }
    }
  }
  if (!isRunning && completedEntry) status = 'completed';

  const activeTurnStartedAtMs = isRunning ? (backendStartMs || spRt.localRunningSince.get(id) || nowMs) : null;
  let pausedElapsedMs: number | null = null;
  if (status === 'waiting') {
    if (typeof fromBackend?.pausedElapsedMs === 'number' && Number.isFinite(fromBackend.pausedElapsedMs)) {
      pausedElapsedMs = Math.max(0, fromBackend.pausedElapsedMs);
      spRt.localPausedElapsed.set(id, pausedElapsedMs);
    } else if (spRt.localPausedElapsed.has(id)) {
      pausedElapsedMs = spRt.localPausedElapsed.get(id) ?? 0;
    } else {
      pausedElapsedMs = activeTurnStartedAtMs ? Math.max(0, nowMs - activeTurnStartedAtMs) : 0;
      spRt.localPausedElapsed.set(id, pausedElapsedMs);
    }
  } else {
    spRt.localPausedElapsed.delete(id);
  }

  const explicitTitle = row.querySelector?.('.keel-pf-title, .agy-sp-dock-item-title')?.textContent;
  const link = row.matches?.('a[href^="/c/"]') ? row : row.querySelector?.('a[href^="/c/"]');
  const titleRoot = explicitTitle ? null : ((link || row).cloneNode(true) as Element);
  if (titleRoot) for (const junk of titleRoot.querySelectorAll(`[${SP_EXT_ATTR}], .agy-sp-inline-timer, [data-agy-sp-muted-age], [data-testid="status-unread-dot"], button`)) junk.remove();
  const domTitle = String(explicitTitle || titleRoot?.textContent || '').replace(/\s+/g, ' ').replace(/[\s✓✔✅]+$/u, '').trim();
  const cachedTel = spRt.priorityTelemetryCache.get(id);
  const telemetry = (fromBackend?.telemetry?.source === 'sqlite' ? fromBackend.telemetry : null) || cachedTel || fromBackend?.telemetry || null;
  const t = spCopyText(cfg.isEn);

  return {
    id,
    title: fromBackend?.title || domTitle || id,
    projectId: fromBackend?.projectId || '',
    projectName: fromBackend?.projectName || '',
    status,
    activityKind,
    turnCount: fromBackend?.turnCount || 0,
    currentTurnNumber: fromBackend?.currentTurnNumber || fromBackend?.turnCount || 0,
    currentStage: fromBackend?.currentStage || fromBackend?.stage || (activityKind === 'background' ? t.bgFallbackStage : ''),
    model: telemetry?.modelName || fromBackend?.model || '',
    activeTurnStartedAtMs,
    pausedElapsedMs,
    completedAtMs: completedEntry?.completedAtMs ?? null,
    lastTurnStartedAtMs: fromBackend?.lastTurnStartedAtMs ?? null,
    lastTurnDurationMs: fromBackend?.lastTurnDurationMs ?? completedEntry?.durationMs ?? null,
    updatedAtMs: fromBackend?.updatedAtMs ?? fromBackend?.lastActivityAtMs ?? null,
    backgroundTasks: Number(fromBackend?.backgroundTasks || 0),
    subagents: Number(fromBackend?.subagents || 0),
    telemetry,
    nativeAgeEl
  };
}

export function restoreMutedNodes(row: Element): void {
  for (const el of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) el.removeAttribute('data-agy-sp-muted-age');
  for (const el of row.querySelectorAll('[data-agy-sp-muted-dot="true"]')) el.removeAttribute('data-agy-sp-muted-dot');
}

export function clearRow(row: Element): void {
  row.removeAttribute('data-agy-sp-running');
  row.removeAttribute('data-agy-sp-status');
  row.removeAttribute('data-agy-sp-current');
  restoreMutedNodes(row);
  for (const b of row.querySelectorAll(`[${SP_EXT_ATTR}="${spRt.extId}"].agy-sp-inline-timer`)) b.remove();
}

function mountBadgeAtRowRight(row: Element, badge: HTMLElement, nativeSpinner: Element | null): void {
  if (nativeSpinner && nativeSpinner.parentElement && row.contains(nativeSpinner)) {
    const rowWidth = row.getBoundingClientRect?.()?.width || 0;
    let anchor: Element = nativeSpinner;
    while (anchor.parentElement && anchor.parentElement !== row) {
      const parent = anchor.parentElement;
      const pRect = parent.getBoundingClientRect?.();
      const pStyle = getComputedStyle(parent);
      const isFlex = Boolean(pStyle && (pStyle.display === 'flex' || pStyle.display === 'inline-flex'));
      const clips = Boolean(pStyle && (pStyle.overflowX === 'hidden' || pStyle.overflowX === 'clip' || pStyle.overflow === 'hidden'));
      const wideEnough = !pRect || rowWidth <= 0 || pRect.width >= Math.max(120, rowWidth * 0.55);
      if (isFlex && wideEnough && !clips) break;
      anchor = parent;
    }
    badge.setAttribute('data-placement', 'before-spinner');
    if (anchor.parentElement && (badge.parentElement !== anchor.parentElement || badge.nextElementSibling !== anchor)) {
      anchor.parentElement.insertBefore(badge, anchor);
    }
    return;
  }
  badge.setAttribute('data-placement', 'tail');
  if (badge.parentElement !== row || row.lastElementChild !== badge) row.appendChild(badge);
}

export function upsertInlineTimer(
  row: Element,
  session: SpotlightSession,
  nowMs: number,
  nativeSpinner: Element | null,
  cfg: SpotlightCfg
): void {
  const existing = [...row.querySelectorAll<HTMLElement>(`[${SP_EXT_ATTR}="${spRt.extId}"].agy-sp-inline-timer`)];
  let badge = existing[0] || null;
  for (let i = 1; i < existing.length; i++) existing[i].remove();

  const isActiveStatus = ['running', 'waiting', 'cancelling'].includes(session.status);
  const isCompletedStatus = session.status === 'completed';
  const shouldShow = cfg.enabled && cfg.showInlineTimer && (
    (isActiveStatus && (session.status === 'waiting' ? Number.isFinite(session.pausedElapsedMs) : Boolean(session.activeTurnStartedAtMs)))
    || isCompletedStatus
  );
  if (!shouldShow) {
    restoreMutedNodes(row);
    if (badge) badge.remove();
    return;
  }

  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'agy-sp-inline-timer';
    badge.setAttribute(SP_EXT_ATTR, spRt.extId);
    badge.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'agy-sp-inline-text';
    badge.appendChild(text);
  }

  const ageEl = !nativeSpinner ? (session.nativeAgeEl || findNativeRelativeAgeEl(row)) : null;
  const statusSlot = row.querySelector('.agy-row-status');
  const mountAnchor = nativeSpinner || ageEl || statusSlot || null;
  if (isCompletedStatus || ageEl) {
    mountBadgeAtRowRight(row, badge, mountAnchor);
    for (const old of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) {
      if (old !== ageEl) old.removeAttribute('data-agy-sp-muted-age');
    }
    if (ageEl && ageEl.getAttribute('data-agy-sp-muted-age') !== 'true') ageEl.setAttribute('data-agy-sp-muted-age', 'true');
  } else {
    for (const old of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) old.removeAttribute('data-agy-sp-muted-age');
    mountBadgeAtRowRight(row, badge, mountAnchor);
  }

  const unreadDot = isCompletedStatus ? findNativeUnreadDotEl(row) : null;
  for (const oldDot of row.querySelectorAll('[data-agy-sp-muted-dot="true"]')) {
    if (oldDot !== unreadDot) oldDot.removeAttribute('data-agy-sp-muted-dot');
  }
  if (unreadDot && unreadDot.getAttribute('data-agy-sp-muted-dot') !== 'true') {
    unreadDot.setAttribute('data-agy-sp-muted-dot', 'true');
  }

  badge.setAttribute('data-status', session.status);
  const textNode = badge.querySelector('.agy-sp-inline-text');
  let formatted = '';
  if (isCompletedStatus) {
    formatted = typeof session.lastTurnDurationMs === 'number' && Number.isFinite(session.lastTurnDurationMs) && session.lastTurnDurationMs >= 0
      ? `✓ ${spFormatCompact(session.lastTurnDurationMs)}`
      : '✓';
  } else {
    const elapsedMs = session.status === 'waiting'
      ? Math.max(0, session.pausedElapsedMs || 0)
      : Math.max(0, nowMs - (session.activeTurnStartedAtMs || nowMs));
    formatted = spFormatCompact(elapsedMs);
  }
  if (textNode && textNode.textContent !== formatted) textNode.textContent = formatted;
}

export function collectDockSessions(
  resolvedById: Map<string, SpotlightSession>,
  hostActiveMap: Map<string, HostStoreActivity>,
  nowMs: number,
  cfg: SpotlightCfg
): SpotlightSession[] {
  for (const [id, comp] of [...spRt.completedSessions.entries()]) {
    const staleMod = comp.durationMs == null ? spReadHostSummaryLastModMs(id) : null;
    if (nowMs - comp.completedAtMs > SP_COMPLETED_TTL_MS || (staleMod !== null && nowMs - staleMod > SP_COMPLETED_TTL_MS)) {
      spAcknowledgeCompleted(id, nowMs);
    }
  }
  const merged = new Map<string, SpotlightSession>();
  const currentId = spGetCurrentConversationId();
  const focused = spIsWindowFocused();
  for (const [id, session] of resolvedById.entries()) {
    if (['waiting', 'running', 'cancelling', 'completed'].includes(session.status)) merged.set(id, session);
  }
  for (const [id, entry] of hostActiveMap.entries()) {
    if (merged.has(id)) continue;
    merged.set(id, spBuildHostStoreDockSession(entry, spRt.sessionMap.get(id) || null, nowMs));
  }
  for (const [id, item] of spRt.sessionMap.entries()) {
    if (resolvedById.has(id) || merged.has(id)) continue;
    const isBackendActive = ['waiting', 'running', 'cancelling'].includes(item.status);
    if (isBackendActive) {
      const backendTrusted = item.runStateSource === 'api' || item.status === 'waiting' || item.activityKind === 'subagent';
      const idleObservedUpdatedAt = spRt.domIdleObservedAt.get(id);
      if (!backendTrusted && idleObservedUpdatedAt !== undefined) {
        if ((item.updatedAtMs || 0) <= idleObservedUpdatedAt) continue;
        spRt.domIdleObservedAt.delete(id);
      }
      merged.set(id, item);
      continue;
    }
    if (cfg.highlightCompleted) {
      if (typeof item.completedAtMs === 'number' && Number.isFinite(item.completedAtMs)) {
        spMarkSessionCompleted(id, { completedAtMs: item.completedAtMs, durationMs: item.lastTurnDurationMs, nowMs });
      }
      const comp = spRt.completedSessions.get(id);
      if (comp) {
        const staleMod = comp.durationMs == null ? spReadHostSummaryLastModMs(id) : null;
        const expired = (nowMs - comp.completedAtMs > SP_COMPLETED_TTL_MS)
          || (staleMod !== null && nowMs - staleMod > SP_COMPLETED_TTL_MS)
          || (comp.autoClearAtMs !== null && Number.isFinite(comp.autoClearAtMs) && nowMs >= comp.autoClearAtMs);
        if (expired) {
          spAcknowledgeCompleted(id, nowMs);
        } else if (currentId && currentId === id && focused && comp.completedOnBlur) {
          comp.completedOnBlur = false;
          comp.autoClearAtMs = nowMs + SP_REFOCUS_COMPLETED_HOLD_MS;
          spPersistCompleted();
          merged.set(id, { ...item, status: 'completed', completedAtMs: comp.completedAtMs, lastTurnDurationMs: item.lastTurnDurationMs ?? comp.durationMs ?? null });
        } else if (currentId && currentId === id && focused && (comp.autoClearAtMs === null || !Number.isFinite(comp.autoClearAtMs))) {
          spAcknowledgeCompleted(id, nowMs);
        } else {
          merged.set(id, { ...item, status: 'completed', completedAtMs: comp.completedAtMs, lastTurnDurationMs: item.lastTurnDurationMs ?? comp.durationMs ?? null });
        }
      }
    }
  }
  if (cfg.highlightCompleted) {
    const activeIds = new Set<string>([...merged.keys(), ...hostActiveMap.keys()]);
    for (const u of spReadHostStoreUnreadList(activeIds, currentId, nowMs)) {
      if (merged.has(u.id)) continue;
      const fb = spRt.sessionMap.get(u.id);
      merged.set(u.id, {
        ...(fb || {}),
        id: u.id,
        title: fb?.title || u.title || u.id,
        projectId: fb?.projectId || u.projectId || '',
        projectName: fb?.projectName || '',
        status: 'completed',
        completedAtMs: u.updatedAtMs,
        updatedAtMs: fb?.updatedAtMs ?? u.updatedAtMs,
        lastTurnDurationMs: fb?.lastTurnDurationMs ?? null
      });
    }
  }
  for (const id of [...spRt.dockOrderTime.keys()]) if (!merged.has(id)) spRt.dockOrderTime.delete(id);
  for (const [id, item] of merged.entries()) {
    if (!spRt.dockOrderTime.has(id)) {
      spRt.dockOrderTime.set(id, item.completedAtMs || item.activeTurnStartedAtMs || item.updatedAtMs || nowMs);
    }
  }
  const rank = (s: string): number => (s === 'waiting' ? 0 : s === 'running' ? 1 : s === 'cancelling' ? 2 : 3);
  return [...merged.values()].sort((a, b) => {
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    const tDiff = (spRt.dockOrderTime.get(b.id) || 0) - (spRt.dockOrderTime.get(a.id) || 0);
    return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
  });
}

export function filterDockSessions(items: SpotlightSession[], filter: SpotlightDockFilter): { list: SpotlightSession[]; isRecentFallback: boolean } {
  if (filter === 'todo') return { list: items.filter(i => i.status === 'waiting' || i.status === 'completed'), isRecentFallback: false };
  if (filter === 'running') return { list: items.filter(i => i.status === 'running' || i.status === 'cancelling'), isRecentFallback: false };
  if (items.length > 0) return { list: items, isRecentFallback: false };
  const recent = [...spRt.sessionMap.values()]
    .filter(s => s?.id && s.status === 'idle')
    .sort((a, b) => Number(b.updatedAtMs || b.lastActivityAtMs || 0) - Number(a.updatedAtMs || a.lastActivityAtMs || 0))
    .slice(0, 4);
  return { list: recent, isRecentFallback: recent.length > 0 };
}

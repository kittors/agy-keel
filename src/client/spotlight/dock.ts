import type { SpotlightCfg, SpotlightSession } from './state.ts';
import {
  SP_COMPLETED_TTL_MS,
  SP_DOCK_TEST_ID,
  SP_EXT_ATTR,
  spAcknowledgeCompleted,
  spGetCfg,
  spGetCurrentConversationId,
  spMarkSessionCompleted,
  spRt,
  spSetDockCollapsed
} from './state.ts';
import { spCopyText, spFormatCompact } from './utils.ts';

function findDockMountAnchor(): { parent: Element; before: ChildNode | null } | null {
  const nav = document.querySelector('[data-testid="sidebar-navigation-items"]');
  const link = document.querySelector('a[href="/customizations"],[data-testid="plugins-button"]');
  if (link?.parentElement) {
    let row: Element = link;
    let p: Element | null = link.parentElement;
    if (nav?.contains(link)) {
      while (p && p !== nav) { row = p; p = p.parentElement; }
    } else {
      for (let i = 0; i < 4 && p?.parentElement; i++) {
        const cs = getComputedStyle(p);
        if (!/flex$/.test(cs.display) || cs.flexDirection.startsWith('column')) break;
        row = p;
        p = p.parentElement;
      }
    }
    if (p) {
      let after: Element = row;
      for (let c = row.nextElementSibling; c; c = c.nextElementSibling) {
        if (c === spRt.dockEl || c.getAttribute?.(SP_EXT_ATTR) === spRt.extId) continue;
        const h = c.getAttribute?.('href') || c.querySelector?.('a[href]')?.getAttribute?.('href') || '';
        if (h === '/powertools' || h === '/automations' || c.getAttribute?.('data-agy-powertools-root') === 'management') {
          after = c;
          continue;
        }
        break;
      }
      return { parent: p, before: after.nextSibling || null };
    }
  }
  if (nav) return { parent: nav, before: null };
  const sb = document.querySelector('[data-testid="sidebar"],aside,nav');
  return sb ? { parent: sb, before: sb.firstChild || null } : null;
}

function createDockSvg(w: number, h: number, viewBox: string, shapes: Array<[string, Record<string, string>]>): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.appendChild(node);
  }
  return svg;
}

function ensureDockPopover(): HTMLElement {
  if (spRt.dockPopover && spRt.dockPopover.isConnected) return spRt.dockPopover;
  spRt.dockPopover = document.createElement('div');
  spRt.dockPopover.className = 'agy-sp-dock-popover';
  spRt.dockPopover.setAttribute(SP_EXT_ATTR, spRt.extId);
  spRt.dockPopover.setAttribute('aria-hidden', 'true');
  spRt.dockPopover.addEventListener('pointerenter', () => {
    if (spRt.dockPopoverCloseTimer) { clearTimeout(spRt.dockPopoverCloseTimer); spRt.dockPopoverCloseTimer = null; }
  });
  spRt.dockPopover.addEventListener('pointerleave', () => scheduleHideDockPopover());
  document.body?.appendChild(spRt.dockPopover);
  return spRt.dockPopover;
}

export function hideDockPopover(immediate = false): void {
  if (spRt.dockPopoverOpenTimer) { clearTimeout(spRt.dockPopoverOpenTimer); spRt.dockPopoverOpenTimer = null; }
  if (spRt.dockPopoverCloseTimer) { clearTimeout(spRt.dockPopoverCloseTimer); spRt.dockPopoverCloseTimer = null; }
  if (!spRt.dockPopover) return;
  spRt.dockPopover.setAttribute('data-open', 'false');
  spRt.dockPopover.setAttribute('aria-hidden', 'true');
  if (immediate) return;
}
spRt.hideDockPopover = hideDockPopover;

function scheduleOpenDockPopover(anchor: Element): void {
  if (!spGetCfg().showDockPopover) return;
  if (spRt.dockPopoverCloseTimer) { clearTimeout(spRt.dockPopoverCloseTimer); spRt.dockPopoverCloseTimer = null; }
  if (spRt.dockPopoverOpenTimer) clearTimeout(spRt.dockPopoverOpenTimer);
  spRt.dockPopoverOpenTimer = setTimeout(() => {
    spRt.dockPopoverOpenTimer = null;
    if (spRt.dockCollapsed && anchor?.isConnected && spRt.lastDockItems.length > 0) {
      openDockPopover(anchor, spRt.lastDockItems, Date.now());
    }
  }, 120);
}

function scheduleHideDockPopover(): void {
  if (spRt.dockPopoverOpenTimer) { clearTimeout(spRt.dockPopoverOpenTimer); spRt.dockPopoverOpenTimer = null; }
  if (spRt.dockPopoverCloseTimer) clearTimeout(spRt.dockPopoverCloseTimer);
  spRt.dockPopoverCloseTimer = setTimeout(() => { spRt.dockPopoverCloseTimer = null; hideDockPopover(true); }, 180);
}

function updateDockItemEl(el: Element, item: SpotlightSession, nowMs: number, currentId: string, showInlineTimer: boolean): void {
  if (el.getAttribute('data-status') !== item.status) el.setAttribute('data-status', item.status);
  if (currentId && currentId === item.id) {
    if (el.getAttribute('data-current') !== 'true') el.setAttribute('data-current', 'true');
  } else if (el.hasAttribute('data-current')) {
    el.removeAttribute('data-current');
  }
  const titleEl = el.querySelector('.agy-sp-dock-item-title');
  const nextTitle = item.title || item.id;
  if (titleEl && titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;

  let timeText = '';
  if (item.status === 'completed') {
    timeText = typeof item.lastTurnDurationMs === 'number' && Number.isFinite(item.lastTurnDurationMs) && item.lastTurnDurationMs >= 0
      ? `✓ ${spFormatCompact(item.lastTurnDurationMs)}`
      : '✓';
  } else if (item.status === 'waiting') {
    timeText = spFormatCompact(Math.max(0, item.pausedElapsedMs || 0));
  } else if (item.activeTurnStartedAtMs) {
    timeText = spFormatCompact(Math.max(0, nowMs - item.activeTurnStartedAtMs));
  }

  let timeEl = el.querySelector('.agy-sp-dock-item-time');
  if (timeText && showInlineTimer) {
    if (!timeEl) {
      timeEl = document.createElement('span');
      timeEl.className = 'agy-sp-dock-item-time';
      el.appendChild(timeEl);
    }
    if (timeEl.textContent !== timeText) timeEl.textContent = timeText;
  } else if (timeEl) {
    timeEl.remove();
  }
}

function buildDockItemEl(item: SpotlightSession, nowMs: number, currentId: string, showInlineTimer: boolean): HTMLAnchorElement {
  const el = document.createElement('a');
  el.className = 'agy-sp-dock-item';
  el.setAttribute(SP_EXT_ATTR, spRt.extId);
  el.setAttribute('href', `/c/${encodeURIComponent(item.id)}`);
  el.setAttribute('data-conversation-id', item.id);
  const dotEl = document.createElement('span');
  dotEl.className = 'agy-sp-dock-dot';
  dotEl.setAttribute('aria-hidden', 'true');
  el.appendChild(dotEl);
  const titleEl = document.createElement('span');
  titleEl.className = 'agy-sp-dock-item-title';
  el.appendChild(titleEl);
  updateDockItemEl(el, item, nowMs, currentId, showInlineTimer);
  el.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    spRt.navigateToConversation(item.id);
  });
  return el;
}

function reconcileDockList(listEl: Element, items: SpotlightSession[], nowMs: number, currentId: string, showInlineTimer: boolean): void {
  const existingById = new Map<string, Element>();
  for (const child of [...(listEl.children || [])]) {
    const cid = child.getAttribute?.('data-conversation-id');
    if (cid) existingById.set(cid, child);
    else child.remove();
  }
  const nextIds = new Set(items.map(it => it.id));
  for (const [cid, node] of existingById.entries()) {
    if (!nextIds.has(cid)) { node.remove(); existingById.delete(cid); }
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let node = existingById.get(item.id);
    if (node) updateDockItemEl(node, item, nowMs, currentId, showInlineTimer);
    else node = buildDockItemEl(item, nowMs, currentId, showInlineTimer);
    const curAtIdx = listEl.children?.[i] || null;
    if (curAtIdx !== node) listEl.insertBefore(node, curAtIdx);
  }
}

function openDockPopover(anchor: Element, items: SpotlightSession[], nowMs: number): void {
  const cfg = spGetCfg();
  if (!spRt.dockCollapsed || !cfg.showDockPopover || !anchor || !items.length) { hideDockPopover(true); return; }
  if (spRt.dockPopoverCloseTimer) { clearTimeout(spRt.dockPopoverCloseTimer); spRt.dockPopoverCloseTimer = null; }
  const pop = ensureDockPopover();
  const t = spCopyText(cfg.isEn);
  const currentId = spGetCurrentConversationId();
  pop.textContent = '';

  const head = document.createElement('div');
  head.className = 'agy-sp-dock-popover-head';
  const headTitle = document.createElement('span');
  headTitle.textContent = `${t.dockTitle} (${items.length})`;
  const headTip = document.createElement('span');
  headTip.textContent = t.dockPopoverTip;
  head.appendChild(headTitle);
  head.appendChild(headTip);
  pop.appendChild(head);

  const list = document.createElement('div');
  list.className = 'agy-sp-dock-popover-list';
  for (const item of items) list.appendChild(buildDockItemEl(item, nowMs, currentId, cfg.showInlineTimer));
  pop.appendChild(list);

  const rect = anchor.getBoundingClientRect();
  const sidebarRect = anchor.closest('aside, nav, [data-testid="sidebar"]')?.getBoundingClientRect() || rect;
  const vw = Math.max(320, window.innerWidth || 1280);
  const vh = Math.max(240, window.innerHeight || 800);
  const pw = Math.max(220, pop.offsetWidth || 268);
  const ph = Math.max(64, pop.offsetHeight || 160);
  const left = Math.max(10, Math.min(vw - pw - 10, Math.max(rect.right, sidebarRect.right) + 10));
  const top = Math.max(10, Math.min(vh - ph - 10, rect.top - 4));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.setAttribute('data-open', 'true');
  pop.setAttribute('aria-hidden', 'false');
}

export function removeDock(): void {
  hideDockPopover(true);
  if (spRt.dockEl) { spRt.dockEl.remove(); spRt.dockEl = null; }
  spRt.lastDockItems = [];
}

function collectDockSessions(resolvedById: Map<string, SpotlightSession>, nowMs: number, cfg: SpotlightCfg): SpotlightSession[] {
  const merged = new Map<string, SpotlightSession>();
  for (const [id, session] of resolvedById.entries()) {
    if (['waiting', 'running', 'cancelling', 'completed'].includes(session.status)) merged.set(id, session);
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
        const expired = (nowMs - comp.completedAtMs > SP_COMPLETED_TTL_MS)
          || (comp.autoClearAtMs !== null && Number.isFinite(comp.autoClearAtMs) && nowMs >= comp.autoClearAtMs);
        if (expired) spAcknowledgeCompleted(id, nowMs);
        else merged.set(id, { ...item, status: 'completed', completedAtMs: comp.completedAtMs, lastTurnDurationMs: item.lastTurnDurationMs ?? comp.durationMs ?? null });
      }
    }
  }
  const rank = (s: string): number => (s === 'waiting' ? 0 : s === 'running' ? 1 : s === 'cancelling' ? 2 : 3);
  return [...merged.values()].sort((a, b) => {
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    return (b.completedAtMs || b.activeTurnStartedAtMs || b.updatedAtMs || 0) - (a.completedAtMs || a.activeTurnStartedAtMs || a.updatedAtMs || 0);
  });
}

export function syncDock(resolvedById: Map<string, SpotlightSession>, nowMs: number, cfg: SpotlightCfg): void {
  if (!cfg.enabled || !cfg.showActiveDock) { removeDock(); return; }
  const items = collectDockSessions(resolvedById, nowMs, cfg);
  spRt.lastDockItems = items;
  if (items.length === 0) { removeDock(); return; }
  const anchor = findDockMountAnchor();
  if (!anchor?.parent) { removeDock(); return; }

  if (!spRt.dockEl || !spRt.dockEl.isConnected) {
    spRt.dockEl = document.createElement('section');
    spRt.dockEl.className = 'agy-sp-dock';
    spRt.dockEl.setAttribute(SP_EXT_ATTR, spRt.extId);
    spRt.dockEl.setAttribute('data-testid', SP_DOCK_TEST_ID);
  }
  if (spRt.dockEl.parentElement !== anchor.parent) anchor.parent.insertBefore(spRt.dockEl, anchor.before || null);
  spRt.dockEl.setAttribute('data-collapsed', spRt.dockCollapsed ? 'true' : 'false');

  const waitingCount = items.filter(i => i.status === 'waiting').length;
  const runningCount = items.filter(i => i.status === 'running' || i.status === 'cancelling').length;
  const completedCount = items.filter(i => i.status === 'completed').length;
  const t = spCopyText(cfg.isEn);
  const currentId = spGetCurrentConversationId();

  let headBtn = spRt.dockEl.querySelector<HTMLButtonElement>('.agy-sp-dock-head');
  let listEl = spRt.dockEl.querySelector<HTMLElement>('.agy-sp-dock-list');
  if (!headBtn || !listEl) {
    spRt.dockEl.textContent = '';
    headBtn = document.createElement('button');
    headBtn.type = 'button';
    headBtn.className = 'agy-sp-dock-head';
    headBtn.setAttribute('data-testid', 'agy-sp-dock-toggle');

    const headLeft = document.createElement('span');
    headLeft.className = 'agy-sp-dock-head-left';
    const iconWrap = document.createElement('span');
    iconWrap.className = 'agy-sp-dock-icon';
    iconWrap.appendChild(createDockSvg(15, 15, '0 0 24 24', [['polyline', { points: '22 12 18 12 15 20 9 4 6 12 2 12' }]]));
    const label = document.createElement('span');
    label.className = 'agy-sp-dock-label';
    headLeft.appendChild(iconWrap);
    headLeft.appendChild(label);
    headBtn.appendChild(headLeft);

    const headRight = document.createElement('span');
    headRight.className = 'agy-sp-dock-head-right';
    const countsWrap = document.createElement('span');
    countsWrap.className = 'agy-sp-dock-counts';
    const chevWrap = document.createElement('span');
    chevWrap.className = 'agy-sp-dock-chevron';
    chevWrap.appendChild(createDockSvg(13, 13, '0 0 24 24', [['polyline', { points: '6 9 12 15 18 9' }]]));
    headRight.appendChild(countsWrap);
    headRight.appendChild(chevWrap);
    headBtn.appendChild(headRight);

    const boundHead = headBtn;
    boundHead.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      hideDockPopover(true);
      spSetDockCollapsed(!spRt.dockCollapsed);
    });
    boundHead.addEventListener('pointerenter', () => {
      if (spRt.dockCollapsed && spRt.lastDockItems.length > 0) scheduleOpenDockPopover(boundHead);
    });
    boundHead.addEventListener('pointerleave', () => {
      if (spRt.dockCollapsed) scheduleHideDockPopover();
    });

    const collapseWrap = document.createElement('div');
    collapseWrap.className = 'agy-sp-dock-collapse';
    const collapseInner = document.createElement('div');
    collapseInner.className = 'agy-sp-dock-collapse-inner';
    listEl = document.createElement('div');
    listEl.className = 'agy-sp-dock-list';
    collapseInner.appendChild(listEl);
    collapseWrap.appendChild(collapseInner);
    spRt.dockEl.appendChild(headBtn);
    spRt.dockEl.appendChild(collapseWrap);
  }

  headBtn.setAttribute('aria-expanded', String(!spRt.dockCollapsed));
  const labelEl = headBtn.querySelector('.agy-sp-dock-label');
  if (labelEl && labelEl.textContent !== t.dockTitle) labelEl.textContent = t.dockTitle;

  const countsKey = `${waitingCount}|${runningCount}|${completedCount}`;
  const countsWrap = headBtn.querySelector('.agy-sp-dock-counts');
  if (countsWrap && countsWrap.getAttribute('data-counts-key') !== countsKey) {
    countsWrap.setAttribute('data-counts-key', countsKey);
    countsWrap.textContent = '';
    const pushCount = (kind: string, n: number): void => {
      if (n <= 0) return;
      const span = document.createElement('span');
      span.className = 'agy-sp-dock-count';
      span.setAttribute('data-kind', kind);
      span.textContent = String(n);
      countsWrap.appendChild(span);
    };
    pushCount('waiting', waitingCount);
    pushCount('running', runningCount);
    pushCount('completed', completedCount);
  }

  reconcileDockList(listEl, items, nowMs, currentId, cfg.showInlineTimer);
  if (!spRt.dockCollapsed) hideDockPopover(true);
  else if (spRt.dockPopover?.getAttribute('data-open') === 'true') openDockPopover(headBtn, items, nowMs);
}

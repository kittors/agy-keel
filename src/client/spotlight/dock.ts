import type { HostStoreActivity } from './host-store.ts';
import type { SpotlightCfg, SpotlightSession } from './state.ts';
import { buildDockItemNode, dockMakeSvg, dockMk, SP_DOCK_EXT_ATTR, updateDockItemNode } from './dock-item.ts';
import { buildSpotlightDockStyles, SP_DOCK_STYLE_ID } from './dock-styles.ts';

const dockApi = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (dockApi) {
  const SP_DOCK_TEST_ID = 'agy-keel-active-dock';
  const getBridge = () => dockApi.spotlightBridge;

  const findMountAnchor = (): { parent: Element; before: ChildNode | null } | null => {
    const rt = getBridge()?.rt;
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
          if (c === rt?.dockEl || c.getAttribute?.(SP_DOCK_EXT_ATTR) === rt?.extId) continue;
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
  };

  const hidePopover = (): void => {
    const rt = getBridge()?.rt;
    if (!rt) return;
    if (rt.dockPopoverOpenTimer) { clearTimeout(rt.dockPopoverOpenTimer); rt.dockPopoverOpenTimer = null; }
    if (rt.dockPopoverCloseTimer) { clearTimeout(rt.dockPopoverCloseTimer); rt.dockPopoverCloseTimer = null; }
    if (!rt.dockPopover) return;
    rt.dockPopover.setAttribute('data-open', 'false');
    rt.dockPopover.setAttribute('aria-hidden', 'true');
  };

  const scheduleHidePopover = (): void => {
    const rt = getBridge()?.rt;
    if (!rt) return;
    if (rt.dockPopoverOpenTimer) { clearTimeout(rt.dockPopoverOpenTimer); rt.dockPopoverOpenTimer = null; }
    if (rt.dockPopoverCloseTimer) clearTimeout(rt.dockPopoverCloseTimer);
    rt.dockPopoverCloseTimer = setTimeout(() => { rt.dockPopoverCloseTimer = null; hidePopover(); }, 180);
  };

  const ensurePopover = (): HTMLElement => {
    const rt = getBridge()!.rt;
    if (rt.dockPopover && rt.dockPopover.isConnected) return rt.dockPopover;
    const pop = dockMk('div', 'agy-sp-dock-popover');
    pop.setAttribute(SP_DOCK_EXT_ATTR, rt.extId);
    pop.setAttribute('aria-hidden', 'true');
    pop.addEventListener('pointerenter', () => {
      if (rt.dockPopoverCloseTimer) { clearTimeout(rt.dockPopoverCloseTimer); rt.dockPopoverCloseTimer = null; }
    });
    pop.addEventListener('pointerleave', scheduleHidePopover);
    document.body?.appendChild(pop);
    rt.dockPopover = pop;
    return pop;
  };

  const openPopover = (anchor: Element, items: SpotlightSession[], nowMs: number): void => {
    const br = getBridge();
    if (!br) return;
    const cfg = br.getCfg();
    if (!br.rt.dockCollapsed || !cfg.showDockPopover || !anchor || !items.length) { hidePopover(); return; }
    if (br.rt.dockPopoverCloseTimer) { clearTimeout(br.rt.dockPopoverCloseTimer); br.rt.dockPopoverCloseTimer = null; }
    const pop = ensurePopover();
    const t = br.copyText(cfg.isEn);
    const curId = br.getCurrentId();
    let head = pop.querySelector<HTMLElement>('.agy-sp-dock-popover-head');
    let list = pop.querySelector<HTMLElement>('.agy-sp-dock-popover-list');
    if (!head || !list) {
      pop.textContent = '';
      head = dockMk('div', 'agy-sp-dock-popover-head');
      head.append(dockMk('span', 'agy-sp-dock-pop-t'), dockMk('span', 'agy-sp-dock-pop-tip'));
      list = dockMk('div', 'agy-sp-dock-popover-list');
      pop.append(head, list);
    }
    const tEl = head.firstElementChild;
    const tipEl = head.lastElementChild;
    const nextT = `${t.dockTitle} (${items.length})`;
    if (tEl && tEl.textContent !== nextT) tEl.textContent = nextT;
    if (tipEl && tipEl.textContent !== t.dockPopoverTip) tipEl.textContent = t.dockPopoverTip;
    reconcileList(list, items, nowMs, curId, cfg);

    const rect = anchor.getBoundingClientRect();
    const sbRect = anchor.closest('aside, nav, [data-testid="sidebar"]')?.getBoundingClientRect() || rect;
    const left = Math.max(10, Math.min(Math.max(320, innerWidth) - Math.max(230, pop.offsetWidth || 274) - 10, Math.max(rect.right, sbRect.right) + 10));
    const top = Math.max(10, Math.min(Math.max(240, innerHeight) - Math.max(64, pop.offsetHeight || 160) - 10, rect.top));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.setAttribute('data-open', 'true');
    pop.setAttribute('aria-hidden', 'false');
  };

  const syncDockFade = (el: HTMLElement | null): void => {
    if (!el) return;
    const ov = el.scrollHeight - el.clientHeight > 3;
    const top = ov && el.scrollTop > 2;
    const bot = ov && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    const val = top && bot ? 'both' : (top ? 'top' : (bot ? 'bottom' : ''));
    if (val) {
      if (el.getAttribute('data-keel-fade') !== val) el.setAttribute('data-keel-fade', val);
    } else if (el.hasAttribute('data-keel-fade')) {
      el.removeAttribute('data-keel-fade');
    }
  };

  const buildShell = (): { headBtn: HTMLButtonElement; listEl: HTMLElement } => {
    const br = getBridge()!;
    const headBtn = dockMk('button', 'agy-sp-dock-head');
    headBtn.type = 'button';
    headBtn.setAttribute('data-testid', 'agy-sp-dock-toggle');
    const hl = dockMk('span', 'agy-sp-dock-head-left');
    const ic = dockMk('span', 'agy-sp-dock-icon');
    ic.appendChild(dockMakeSvg(15, 15, '22 12 18 12 15 20 9 4 6 12 2 12'));
    hl.append(ic, dockMk('span', 'agy-sp-dock-label'));
    const hr = dockMk('span', 'agy-sp-dock-head-right');
    const ch = dockMk('span', 'agy-sp-dock-chevron');
    ch.appendChild(dockMakeSvg(13, 13, '6 9 12 15 18 9'));
    hr.append(dockMk('span', 'agy-sp-dock-counts'), ch);
    headBtn.append(hl, hr);

    headBtn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); hidePopover(); br.setCollapsed(!br.rt.dockCollapsed); });
    headBtn.addEventListener('pointerenter', () => {
      const rt = br.rt;
      if (!rt.dockCollapsed || !br.getCfg().showDockPopover || rt.lastDockItems.length === 0) return;
      if (rt.dockPopoverCloseTimer) { clearTimeout(rt.dockPopoverCloseTimer); rt.dockPopoverCloseTimer = null; }
      if (rt.dockPopoverOpenTimer) clearTimeout(rt.dockPopoverOpenTimer);
      rt.dockPopoverOpenTimer = setTimeout(() => {
        rt.dockPopoverOpenTimer = null;
        if (rt.dockCollapsed && headBtn.isConnected && rt.lastDockItems.length > 0) openPopover(headBtn, rt.lastDockItems, Date.now());
      }, 120);
    });
    headBtn.addEventListener('pointerleave', () => { if (br.rt.dockCollapsed) scheduleHidePopover(); });

    const wrap = dockMk('div', 'agy-sp-dock-collapse');
    const inner = dockMk('div', 'agy-sp-dock-collapse-inner');
    const listEl = dockMk('div', 'agy-sp-dock-list');
    listEl.addEventListener('scroll', () => syncDockFade(listEl), { passive: true });
    inner.appendChild(listEl);
    wrap.appendChild(inner);
    br.rt.dockEl!.textContent = '';
    br.rt.dockEl!.append(headBtn, wrap);
    return { headBtn, listEl };
  };

  const reconcileList = (listEl: Element, items: SpotlightSession[], nowMs: number, currentId: string, cfg: SpotlightCfg): void => {
    const br = getBridge()!;
    const byId = new Map<string, Element>();
    for (const c of [...listEl.children]) {
      const cid = c.getAttribute?.('data-conversation-id');
      if (cid) byId.set(cid, c);
      else c.remove();
    }
    const nextIds = new Set(items.map(i => i.id));
    for (const [cid, n] of byId.entries()) if (!nextIds.has(cid)) { n.remove(); byId.delete(cid); }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const node = byId.get(it.id) || buildDockItemNode(br, it, nowMs, currentId, cfg);
      if (byId.has(it.id)) updateDockItemNode(br, node, it, nowMs, currentId, cfg);
      const slot = listEl.children[i] || null;
      if (slot !== node) listEl.insertBefore(node, slot);
    }
  };

  const removeDock = (): void => {
    hidePopover();
    const rt = getBridge()?.rt;
    if (!rt) return;
    if (rt.dockEl) { rt.dockEl.remove(); rt.dockEl = null; }
    rt.lastDockItems = [];
    rt.dockEmptySinceMs = 0;
    rt.dockOrderTime.clear();
  };

  const syncDock = (resolvedById: Map<string, SpotlightSession>, hostActiveMap: Map<string, HostStoreActivity>, nowMs: number, cfg: SpotlightCfg): void => {
    const br = getBridge();
    if (!br) return;
    if (!cfg.enabled || !cfg.showActiveDock) { removeDock(); return; }
    if (!document.getElementById(SP_DOCK_STYLE_ID)) dockApi.injectStyle(SP_DOCK_STYLE_ID, buildSpotlightDockStyles());

    const rt = br.rt;
    const items = br.collectDockSessions(resolvedById, hostActiveMap, nowMs, cfg);
    if (items.length === 0) {
      const hasGrace = [...rt.lastDomActiveSeenMs.values()].some(ts => nowMs - ts <= 1200);
      if (rt.dockEl?.isConnected && rt.lastDockItems.length > 0 && hasGrace) {
        if (!rt.dockEmptySinceMs) rt.dockEmptySinceMs = nowMs;
        if (nowMs - rt.dockEmptySinceMs < 1200) return;
      }
      removeDock();
      return;
    }
    rt.dockEmptySinceMs = 0;
    rt.lastDockItems = items;

    const anchor = findMountAnchor();
    if (!anchor?.parent) { removeDock(); return; }

    if (!rt.dockEl || !rt.dockEl.isConnected) {
      rt.dockEl = dockMk('section', 'agy-sp-dock');
      rt.dockEl.setAttribute(SP_DOCK_EXT_ATTR, rt.extId);
      rt.dockEl.setAttribute('data-testid', SP_DOCK_TEST_ID);
    }
    if (rt.dockEl.parentElement !== anchor.parent) anchor.parent.insertBefore(rt.dockEl, anchor.before || null);
    const nextCol = rt.dockCollapsed ? 'true' : 'false';
    if (rt.dockEl.getAttribute('data-collapsed') !== nextCol) rt.dockEl.setAttribute('data-collapsed', nextCol);

    const wCnt = items.filter(i => i.status === 'waiting').length;
    const rCnt = items.filter(i => i.status === 'running' || i.status === 'cancelling').length;
    const cCnt = items.filter(i => i.status === 'completed').length;
    const t = br.copyText(cfg.isEn);

    let headBtn = rt.dockEl.querySelector<HTMLButtonElement>('.agy-sp-dock-head');
    let listEl = rt.dockEl.querySelector<HTMLElement>('.agy-sp-dock-list');
    if (!headBtn || !listEl) ({ headBtn, listEl } = buildShell());

    const nextExp = String(!rt.dockCollapsed);
    if (headBtn.getAttribute('aria-expanded') !== nextExp) headBtn.setAttribute('aria-expanded', nextExp);
    const lblEl = headBtn.querySelector('.agy-sp-dock-label');
    if (lblEl && lblEl.textContent !== t.dockTitle) lblEl.textContent = t.dockTitle;

    const cKey = `${wCnt}|${rCnt}|${cCnt}`;
    const cWrap = headBtn.querySelector('.agy-sp-dock-counts');
    if (cWrap && cWrap.getAttribute('data-counts-key') !== cKey) {
      cWrap.setAttribute('data-counts-key', cKey);
      cWrap.textContent = '';
      for (const [k, n] of [['waiting', wCnt], ['running', rCnt], ['completed', cCnt]] as const) {
        if (n <= 0) continue;
        const sp = dockMk('span', 'agy-sp-dock-count', String(n));
        sp.setAttribute('data-kind', k);
        cWrap.appendChild(sp);
      }
    }

    reconcileList(listEl, items, nowMs, br.getCurrentId(), cfg);
    requestAnimationFrame(() => syncDockFade(listEl));
    if (!rt.dockCollapsed) hidePopover();
    else if (rt.dockPopover?.getAttribute('data-open') === 'true') openPopover(headBtn, items, nowMs);
  };

  dockApi.registerSlice('spotlight-dock', {
    init() {
      dockApi.injectStyle(SP_DOCK_STYLE_ID, buildSpotlightDockStyles());
      const br = getBridge();
      if (br) {
        br.rt.syncDock = syncDock;
        br.rt.removeDock = removeDock;
        br.rt.hideDockPopover = hidePopover;
        br.scheduleSync();
      }
    },
    dispose() {
      removeDock();
      const br = getBridge();
      if (br) {
        br.rt.syncDock = () => {};
        br.rt.removeDock = () => {};
        br.rt.hideDockPopover = () => {};
      }
      dockApi.injectStyle(SP_DOCK_STYLE_ID, '');
    }
  });
}

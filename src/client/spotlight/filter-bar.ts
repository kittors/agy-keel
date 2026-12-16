import type { HostStoreActivity } from './host-store.ts';
import type { SpotlightCfg, SpotlightDockFilter, SpotlightSession } from './state.ts';
import { extractHostCatalogSessions, groupSessionsByProject, type HostProjectEntry } from './filter-data.ts';
import { patchFilterRowLive, PF_EXT_ATTR, pfMakeSvg, pfMk, renderProjectGroupedList } from './filter-render.ts';
import { buildSpotlightFilterStyles, SP_FILTER_STYLE_ID } from './filter-styles.ts';

const pfApi = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (pfApi) {
  const BAR_TEST_ID = 'keel-project-filter-bar';
  const LIST_TEST_ID = 'keel-project-filtered-list';

  let searchQuery = '';
  let imeComposing = false;
  let barEl: HTMLElement | null = null;
  let listEl: HTMLElement | null = null;
  let hostEl: HTMLElement | null = null;
  let hiddenNativeEl: HTMLElement | null = null;
  let lastRenderSig = '';
  let lastViewKey = '';
  let latestActiveItems: SpotlightSession[] = [];
  const collapsedGroups = new Set<string>();

  const setFlag = (el: Element, k: string, on: boolean): void => {
    if (on) { if (el.getAttribute(k) !== '1') el.setAttribute(k, '1'); }
    else if (el.hasAttribute(k)) el.removeAttribute(k);
  };
  const syncFade = (el: HTMLElement | null): void => {
    if (!el || !el.isConnected) return;
    const ov = el.scrollHeight - el.clientHeight > 3;
    const sc = ov && el.scrollTop > 2;
    setFlag(el, 'data-sc', sc);
    if (ov && el.scrollTop + el.clientHeight < el.scrollHeight - 2) el.setAttribute('data-keel-fade', 'bottom'); else el.removeAttribute('data-keel-fade');
    const top = el.getBoundingClientRect().top;
    for (const hd of el.querySelectorAll<HTMLElement>('.keel-pf-grp-hd')) setFlag(hd, 'data-keel-pinned', sc && Math.abs(hd.getBoundingClientRect().top - top) <= 4);
  };
  const syncTabThumb = (tabsWrap: HTMLElement | null): void => {
    if (!tabsWrap) return;
    const thumb = tabsWrap.querySelector<HTMLElement>('.keel-pf-thumb');
    const active = tabsWrap.querySelector<HTMLElement>('.keel-pf-tab[aria-selected="true"]');
    if (!thumb || !active || active.offsetWidth <= 0) return;
    const key = `${active.offsetLeft}:${active.offsetWidth}`;
    if (thumb.getAttribute('data-pos') === key) return;
    thumb.setAttribute('data-pos', key);
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translate3d(${active.offsetLeft}px,0,0)`;
    if (tabsWrap.getAttribute('data-ready') !== '1') {
      tabsWrap.setAttribute('data-ready', '1');
      requestAnimationFrame(() => tabsWrap.setAttribute('data-anim', '1'));
    }
  };

  const getBr = () => pfApi.spotlightBridge;

  const findProjectSectionHost = (): { flexParent: HTMLElement; listHost: HTMLElement } | null => {
    const convList = document.querySelector<HTMLElement>('[data-testid="conversation-list-sidebar"]');
    if (!convList) return null;
    let cur: HTMLElement | null = convList;
    for (let i = 0; i < 4 && cur?.parentElement; i++) {
      const p: HTMLElement = cur.parentElement;
      const cs = getComputedStyle(p);
      if (cs.display === 'flex' && cs.flexDirection.startsWith('column')) {
        return { flexParent: p, listHost: cur };
      }
      cur = p;
    }
    return convList.parentElement ? { flexParent: convList.parentElement, listHost: convList } : null;
  };

  const restoreHiddenNative = (): void => {
    if (hiddenNativeEl) {
      hiddenNativeEl.removeAttribute('data-keel-filter-hidden');
      hiddenNativeEl = null;
    }
  };

  const clearSearchInput = (): void => {
    searchQuery = '';
    const inp = barEl?.querySelector<HTMLInputElement>('.keel-pf-search');
    const clr = barEl?.querySelector<HTMLButtonElement>('.keel-pf-clear');
    const wrap = barEl?.querySelector<HTMLElement>('.keel-pf-search-wrap');
    if (inp) inp.value = '';
    if (clr) clr.hidden = true;
    wrap?.removeAttribute('data-has-query');
    lastRenderSig = '';
    getBr()?.scheduleSync();
  };

  const buildFilterBar = (): HTMLElement => {
    const br = getBr()!;
    const bar = pfMk('div', 'keel-pf-bar');
    bar.setAttribute(PF_EXT_ATTR, br.rt.extId);
    bar.setAttribute('data-testid', BAR_TEST_ID);

    const row = pfMk('div', 'keel-pf-row');
    const tabs = pfMk('div', 'keel-pf-tabs');
    tabs.setAttribute('role', 'tablist');
    const thumb = pfMk('span', 'keel-pf-thumb');
    thumb.setAttribute('aria-hidden', 'true');
    tabs.appendChild(thumb);
    for (const fk of ['all', 'todo', 'running'] as const) {
      const btn = pfMk('button', 'keel-pf-tab');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-filter', fk);
      btn.setAttribute('data-testid', `agy-sp-filter-${fk}`);
      btn.append(pfMk('span', 'keel-pf-lbl'), pfMk('span', 'keel-pf-num'));
      btn.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); br.setFilter(fk); };
      tabs.appendChild(btn);
    }

    const readAll = pfMk('button', 'keel-pf-readall');
    readAll.type = 'button';
    readAll.setAttribute('data-testid', 'agy-sp-dock-readall');
    readAll.onclick = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      const ids = latestActiveItems.filter(it => it.status === 'completed').map(it => it.id);
      if (ids.length) { lastRenderSig = ''; br.ackAllCompleted(ids, Date.now()); }
    };
    row.append(tabs, readAll);

    const sWrap = pfMk('div', 'keel-pf-search-wrap');
    const sIc = pfMk('span', 'keel-pf-search-ic');
    sIc.appendChild(pfMakeSvg(12, 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35'));
    const inp = pfMk('input', 'keel-pf-search no-focus-ring');
    inp.type = 'text';
    inp.setAttribute('data-testid', 'agy-sp-filter-search');
    inp.autocomplete = 'off';
    inp.spellcheck = false;

    const clr = pfMk('button', 'keel-pf-clear', '×');
    clr.type = 'button'; clr.hidden = true;
    clr.setAttribute('data-testid', 'agy-sp-filter-clear');
    clr.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); clearSearchInput(); inp.focus(); };
    const onQuery = (v: string, sync: boolean) => {
      clr.hidden = !v;
      setFlag(sWrap, 'data-has-query', Boolean(v));
      if (!sync) return;
      searchQuery = v; lastRenderSig = ''; br.scheduleSync();
    };
    inp.addEventListener('compositionstart', () => { imeComposing = true; });
    inp.addEventListener('compositionend', () => { imeComposing = false; onQuery(inp.value, true); });
    inp.oninput = () => onQuery(inp.value, !imeComposing);
    inp.onkeydown = ev => { if (ev.key === 'Escape' && inp.value) { ev.preventDefault(); ev.stopPropagation(); clearSearchInput(); } };
    sWrap.append(sIc, inp, clr); bar.append(row, sWrap);
    return bar;
  };

  const removeFilterUi = (): void => {
    restoreHiddenNative();
    hostEl?.removeAttribute('data-keel-pf-host');
    hostEl = null;
    barEl?.remove(); listEl?.remove();
    barEl = listEl = null;
    lastRenderSig = lastViewKey = '';
    latestActiveItems = [];
  };

  const syncFilterPanel = (
    resolvedById: Map<string, SpotlightSession>,
    hostActiveMap: Map<string, HostStoreActivity>,
    nowMs: number,
    cfg: SpotlightCfg
  ): void => {
    const br = getBr();
    if (!br) return;
    if (!cfg.enabled) { removeFilterUi(); return; }

    const attr = (el: Element, k: string, v: string | null) => { if (v === null) el.removeAttribute(k); else if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
    const host = findProjectSectionHost();
    if (!host) return;
    if (!document.getElementById(SP_FILTER_STYLE_ID)) pfApi.injectStyle(SP_FILTER_STYLE_ID, buildSpotlightFilterStyles());
    if (hostEl && hostEl !== host.flexParent) hostEl.removeAttribute('data-keel-pf-host');
    hostEl = host.flexParent;
    attr(hostEl, 'data-keel-pf-host', '1');
    if (!barEl || !barEl.isConnected) barEl = buildFilterBar();
    if (barEl.parentElement !== host.flexParent || barEl.nextSibling !== host.listHost) host.flexParent.insertBefore(barEl, host.listHost);
    if (!listEl || !listEl.isConnected) {
      listEl = pfMk('div', 'keel-pf-list');
      listEl.setAttribute(PF_EXT_ATTR, br.rt.extId);
      listEl.setAttribute('data-testid', LIST_TEST_ID);
      listEl.hidden = true;
      listEl.addEventListener('scroll', () => syncFade(listEl), { passive: true });
    }
    if (listEl.parentElement !== host.flexParent) host.flexParent.insertBefore(listEl, host.listHost.nextSibling);

    const t = br.copyText(cfg.isEn);
    const activeItems = br.collectDockSessions(resolvedById, hostActiveMap, nowMs, cfg);
    latestActiveItems = activeItems;
    if (!cfg.showActiveDock) br.rt.lastDockItems = activeItems;
    let wCnt = 0; let rCnt = 0; let cCnt = 0;
    for (const i of activeItems) { if (i.status === 'waiting') wCnt++; else if (i.status === 'running' || i.status === 'cancelling') rCnt++; else if (i.status === 'completed') cCnt++; }
    const filter = br.rt.dockFilter;
    const meta: Record<SpotlightDockFilter, [string, number, string]> = { all: [t.tabAll, 0, ''], todo: [t.tabTodo, wCnt + cCnt, wCnt > 0 ? 'warn' : (cCnt > 0 ? 'done' : '')], running: [t.tabRunning, rCnt, rCnt > 0 ? 'run' : ''] };
    for (const tab of barEl.querySelectorAll<HTMLButtonElement>('.keel-pf-tab')) {
      const fk = (tab.getAttribute('data-filter') || 'all') as SpotlightDockFilter;
      attr(tab, 'aria-selected', String(filter === fk));
      const [label, count, tone] = meta[fk];
      const lbl = tab.querySelector('.keel-pf-lbl');
      if (lbl && lbl.textContent !== label) lbl.textContent = label;
      const num = tab.querySelector<HTMLElement>('.keel-pf-num');
      if (num) {
        const show = fk !== 'all' && count > 0;
        const txt = show ? (count > 99 ? '99+' : String(count)) : '';
        if (num.textContent !== txt) num.textContent = txt;
        num.hidden = !show;
        attr(num, 'data-tone', tone || null);
      }
    }
    const readAll = barEl.querySelector<HTMLButtonElement>('.keel-pf-readall');
    if (readAll) { readAll.hidden = !cCnt; if (readAll.textContent !== t.markAllRead) readAll.textContent = t.markAllRead; }
    const inp = barEl.querySelector<HTMLInputElement>('.keel-pf-search');
    const ph = cfg.isEn ? 'Search projects or sessions…' : '搜索项目或会话…';
    if (inp && inp.placeholder !== ph) inp.placeholder = ph;
    requestAnimationFrame(() => syncTabThumb(barEl?.querySelector<HTMLElement>('.keel-pf-tabs') || null));
    if (filter === 'all' && !searchQuery.trim()) {
      restoreHiddenNative(); listEl.hidden = true; lastRenderSig = lastViewKey = ''; return;
    }
    if (hiddenNativeEl && hiddenNativeEl !== host.listHost) restoreHiddenNative();
    hiddenNativeEl = host.listHost;
    attr(host.listHost, 'data-keel-filter-hidden', '1');
    listEl.hidden = false;
    const ov = new Map<string, SpotlightSession>();
    for (const [id, s] of br.rt.sessionMap.entries()) ov.set(id, s.status === 'completed' ? { ...s, status: 'idle' } : s);
    for (const [id, s] of resolvedById.entries()) ov.set(id, s.status === 'completed' ? { ...s, status: 'idle' } : s);
    for (const s of activeItems) ov.set(s.id, s);
    const st = pfApi.getHostHandles?.()?.store?.getState?.() as { trajectorySummaries?: { summaries?: unknown }; sidebarProjects?: { projects?: HostProjectEntry[] } } | undefined;
    const { sessions, projectOrder } = extractHostCatalogSessions(st?.trajectorySummaries?.summaries, Array.isArray(st?.sidebarProjects?.projects) ? st!.sidebarProjects!.projects! : [], ov, nowMs);
    const { groups } = groupSessionsByProject({ sessions, filter, query: searchQuery, projectOrder, standaloneLabel: cfg.isEn ? 'Conversations' : '独立会话' });
    const curId = br.getCurrentId();
    const sig = `${filter}|${searchQuery}|${curId}|${cfg.isEn ? 1 : 0}|${wCnt}:${rCnt}:${cCnt}|${[...collapsedGroups]}|${groups.map(g => `${g.projectKey}:${g.sessions.map(s => `${s.id}:${s.status}:${s.title || ''}`)}`).join(';')}`;
    if (sig === lastRenderSig) {
      patchFilterRowLive(listEl, new Map(sessions.map(s => [s.id, s])), br, nowMs, cfg.isEn);
      return;
    }
    lastRenderSig = sig;
    const viewKey = `${filter}|${searchQuery.trim()}`;
    const viewChanged = viewKey !== lastViewKey;
    lastViewKey = viewKey;
    renderProjectGroupedList({
      br, container: listEl, groups, filter, query: searchQuery, nowMs, currentId: curId, cfg, collapsedGroups,
      onToggleGroup(key) { if (collapsedGroups.has(key)) collapsedGroups.delete(key); else collapsedGroups.add(key); lastRenderSig = ''; br.scheduleSync(); },
      onClearQuery: clearSearchInput,
      onMutate() { lastRenderSig = ''; br.scheduleSync(); }
    });
    if (viewChanged && listEl) { listEl.setAttribute('data-enter', '1'); setTimeout(() => listEl?.removeAttribute('data-enter'), 200); }
    requestAnimationFrame(() => syncFade(listEl));
  };

  pfApi.registerSlice('spotlight-filter', {
    init() {
      pfApi.injectStyle(SP_FILTER_STYLE_ID, buildSpotlightFilterStyles());
      const br = getBr();
      if (br) {
        br.rt.syncFilter = syncFilterPanel;
        br.rt.removeFilter = removeFilterUi;
        br.scheduleSync();
      }
    },
    dispose() {
      removeFilterUi();
      const br = getBr();
      if (br) {
        br.rt.syncFilter = () => {};
        br.rt.removeFilter = () => {};
      }
      pfApi.injectStyle(SP_FILTER_STYLE_ID, '');
    }
  });
}

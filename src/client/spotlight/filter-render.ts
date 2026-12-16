import type { SpotlightDockBridge } from '../types.d.ts';
import type { ProjectGroupedSessions } from './filter-data.ts';
import type { SpotlightCfg, SpotlightDockFilter, SpotlightSession } from './state.ts';

export const PF_EXT_ATTR = 'data-agy-ext-root';

export function formatFilterRowTime(br: SpotlightDockBridge, s: SpotlightSession, nowMs: number, isEn: boolean): string {
  const dMs = s.lastTurnDurationMs;
  if (s.status === 'completed') return typeof dMs === 'number' && Number.isFinite(dMs) && dMs >= 0 ? `✓ ${br.formatCompact(dMs)}` : '✓';
  if (s.status === 'waiting') return br.formatCompact(Math.max(0, s.pausedElapsedMs || 0));
  if (s.status === 'running' || s.status === 'cancelling') return s.activeTurnStartedAtMs ? br.formatCompact(Math.max(0, nowMs - s.activeTurnStartedAtMs)) : '';
  return br.formatAgo(s.updatedAtMs || s.lastActivityAtMs, nowMs, isEn);
}

export function formatFilterRowSub(s: SpotlightSession, isEn: boolean): string {
  const st = String(s.currentStage || s.stage || '').trim();
  if (s.status === 'waiting') return st || (isEn ? 'Needs attention' : '等待操作确认');
  if (s.status === 'running' || s.status === 'cancelling') return st;
  return s.status === 'completed' ? (isEn ? 'Ready to review' : '已完成 · 待查看') : '';
}

export function patchFilterRowLive(container: HTMLElement, byId: ReadonlyMap<string, SpotlightSession>, br: SpotlightDockBridge, nowMs: number, isEn: boolean): void {
  for (const row of container.querySelectorAll<HTMLElement>('.keel-pf-item[data-conversation-id]')) {
    const s = byId.get(row.dataset.conversationId || '');
    if (!s) continue;
    const tEl = row.querySelector<HTMLElement>('.keel-pf-time');
    const nextT = formatFilterRowTime(br, s, nowMs, isEn);
    if (tEl && tEl.textContent !== nextT) tEl.textContent = nextT;
    const nextSub = formatFilterRowSub(s, isEn);
    const sEl = row.querySelector<HTMLElement>('.keel-pf-sub');
    if (nextSub) {
      if (sEl) { if (sEl.textContent !== nextSub) sEl.textContent = nextSub; }
      else row.appendChild(pfMk('div', 'keel-pf-sub', nextSub));
    } else if (sEl) {
      sEl.remove();
    }
  }
}

export function pfMk<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function pfMakeSvg(size: number, d: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  const p = document.createElementNS(ns, 'path');
  for (const [k, v] of [['width', String(size)], ['height', String(size)], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.9'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) s.setAttribute(k, v);
  p.setAttribute('d', d);
  s.appendChild(p);
  return s;
}

function setTitleWithHighlight(el: HTMLElement, text: string, query: string): void {
  const q = query.trim();
  if (!q) { el.textContent = text; return; }
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  let bestIdx = -1;
  let bestLen = 0;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) { bestIdx = idx; bestLen = tok.length; }
  }
  if (bestIdx === -1) { el.textContent = text; return; }
  el.textContent = '';
  if (bestIdx > 0) el.appendChild(document.createTextNode(text.slice(0, bestIdx)));
  el.appendChild(pfMk('mark', '', text.slice(bestIdx, bestIdx + bestLen)));
  if (bestIdx + bestLen < text.length) el.appendChild(document.createTextNode(text.slice(bestIdx + bestLen)));
}

export function renderProjectGroupedList({
  br,
  container,
  groups,
  filter,
  query,
  nowMs,
  currentId,
  cfg,
  collapsedGroups,
  onToggleGroup,
  onClearQuery,
  onMutate
}: {
  br: SpotlightDockBridge;
  container: HTMLElement;
  groups: ProjectGroupedSessions[];
  filter: SpotlightDockFilter;
  query: string;
  nowMs: number;
  currentId: string;
  cfg: SpotlightCfg;
  collapsedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  onClearQuery: () => void;
  onMutate: () => void;
}): void {
  const t = br.copyText(cfg.isEn);
  const prevScroll = container.scrollTop;
  container.textContent = '';

  if (groups.length === 0) {
    const empty = pfMk('div', 'keel-pf-empty');
    const msg = query.trim()
      ? (cfg.isEn ? `No matches for "${query.trim()}"` : `未找到匹配“${query.trim()}”的会话或项目`)
      : (filter === 'todo' ? t.emptyTodo : (filter === 'running' ? t.emptyRunning : t.emptyAll));
    empty.appendChild(pfMk('div', '', msg));
    if (query.trim()) {
      const btn = pfMk('button', 'keel-pf-empty-btn', cfg.isEn ? 'Clear search' : '清空搜索');
      btn.type = 'button';
      btn.addEventListener('click', onClearQuery);
      empty.appendChild(btn);
    }
    container.appendChild(empty);
    return;
  }

  for (const grp of groups) {
    const gEl = pfMk('section', 'keel-pf-grp');
    gEl.setAttribute('data-project-key', grp.projectKey);
    const isCol = collapsedGroups.has(grp.projectKey);
    if (isCol) gEl.setAttribute('data-collapsed', 'true');

    const hd = pfMk('button', 'keel-pf-grp-hd');
    hd.type = 'button';
    hd.setAttribute('aria-expanded', String(!isCol));
    hd.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); onToggleGroup(grp.projectKey); });

    const hdL = pfMk('span', 'keel-pf-grp-l');
    const chev = pfMk('span', 'keel-pf-grp-chev');
    chev.appendChild(pfMakeSvg(11, 'M6 9l6 6 6-6'));
    const ic = pfMk('span', 'keel-pf-grp-ic');
    ic.appendChild(pfMakeSvg(13, grp.isStandalone
      ? 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'
      : 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z'));
    const nameEl = pfMk('span', 'keel-pf-grp-name');
    setTitleWithHighlight(nameEl, grp.projectName, query);
    hdL.append(chev, ic, nameEl);
    hd.append(hdL, pfMk('span', 'keel-pf-grp-cnt', String(grp.sessions.length)));
    gEl.appendChild(hd);

    const grpWrap = pfMk('div', 'keel-pf-grp-wrap');
    const grpIn = pfMk('div', 'keel-pf-grp-in');
    const itemsWrap = pfMk('div', 'keel-pf-grp-items');
    for (const s of grp.sessions) {
      const row = pfMk('a', 'keel-pf-item');
      row.setAttribute(PF_EXT_ATTR, br.rt.extId);
      row.setAttribute('data-agy-spotlight-row', 'true');
      row.href = `/c/${encodeURIComponent(s.id)}`;
      row.dataset.conversationId = s.id;
      row.dataset.status = s.status;
      if (currentId && currentId === s.id) row.dataset.current = 'true';
      const main = pfMk('div', 'keel-pf-main');
      const dot = pfMk('span', 'keel-pf-dot');
      dot.setAttribute('aria-hidden', 'true');
      const titleEl = pfMk('span', 'keel-pf-title');
      setTitleWithHighlight(titleEl, String(s.title || s.id).replace(/[\s✓✔✅]+$/u, '').trim() || s.id, query);
      const tail = pfMk('span', 'keel-pf-tail');
      tail.appendChild(pfMk('span', 'keel-pf-time', formatFilterRowTime(br, s, nowMs, cfg.isEn)));
      const ack = pfMk('button', 'keel-pf-ack', '✓');
      ack.type = 'button'; ack.hidden = s.status !== 'completed'; ack.title = t.markReadTip;
      ack.setAttribute('aria-label', t.markReadTip);
      ack.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); br.ackCompleted(s.id, Date.now()); onMutate(); };
      tail.appendChild(ack);
      main.append(dot, titleEl, tail);
      row.appendChild(main);
      const subText = formatFilterRowSub(s, cfg.isEn);
      if (subText) row.appendChild(pfMk('div', 'keel-pf-sub', subText));
      row.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); br.rt.navigateToConversation(s.id); };
      itemsWrap.appendChild(row);
    }
    grpIn.appendChild(itemsWrap);
    grpWrap.appendChild(grpIn);
    gEl.appendChild(grpWrap);
    container.appendChild(gEl);
  }
  container.scrollTop = prevScroll;
}

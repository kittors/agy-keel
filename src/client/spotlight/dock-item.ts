import type { SpotlightCfg, SpotlightSession } from './state.ts';
import type { SpotlightDockBridge } from '../types.d.ts';

export const SP_DOCK_EXT_ATTR = 'data-agy-ext-root';

export function dockMk<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function dockMakeSvg(w: number, h: number, points: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const pl = document.createElementNS(NS, 'polyline');
  pl.setAttribute('points', points);
  svg.appendChild(pl);
  return svg;
}

export function buildDockMetaLine(br: SpotlightDockBridge, item: SpotlightSession, isEn: boolean): string {
  const parts: string[] = [];
  const proj = br.formatProject(item);
  if (proj) parts.push(proj);
  const stage = String(item.currentStage || item.stage || '').trim();
  if (item.status === 'waiting') parts.push(stage || (isEn ? 'Needs attention' : '等待操作确认'));
  else if (item.status === 'running' || item.status === 'cancelling') {
    if (stage) parts.push(stage);
    else {
      const ex: string[] = [];
      if ((item.subagents || 0) > 0) ex.push(isEn ? `Sub ${item.subagents}` : `子代理 ${item.subagents}`);
      if ((item.backgroundTasks || 0) > 0) ex.push(isEn ? `BG ${item.backgroundTasks}` : `后台 ${item.backgroundTasks}`);
      if (ex.length) parts.push(ex.join(' · '));
    }
  } else if (item.status === 'completed') parts.push(isEn ? 'Ready to review' : '已完成 · 待查看');
  return parts.join(' · ');
}

export function updateDockItemNode(
  br: SpotlightDockBridge,
  el: Element,
  item: SpotlightSession,
  nowMs: number,
  currentId: string,
  cfg: SpotlightCfg
): void {
  if (el.getAttribute('data-status') !== item.status) el.setAttribute('data-status', item.status);
  if (currentId && currentId === item.id) {
    if (el.getAttribute('data-current') !== 'true') el.setAttribute('data-current', 'true');
  } else if (el.hasAttribute('data-current')) el.removeAttribute('data-current');

  const titleEl = el.querySelector('.agy-sp-dock-item-title');
  const nextTitle = item.title || item.id;
  if (titleEl && titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;

  const metaEl = el.querySelector<HTMLElement>('.agy-sp-dock-meta');
  const nextMeta = buildDockMetaLine(br, item, cfg.isEn);
  if (metaEl) {
    if (metaEl.textContent !== nextMeta) metaEl.textContent = nextMeta;
    metaEl.hidden = !nextMeta;
  }

  let timeText = '';
  if (item.status === 'completed') {
    timeText = typeof item.lastTurnDurationMs === 'number' && Number.isFinite(item.lastTurnDurationMs) && item.lastTurnDurationMs >= 0
      ? `✓ ${br.formatCompact(item.lastTurnDurationMs)}`
      : '✓';
  } else if (item.status === 'waiting') timeText = br.formatCompact(Math.max(0, item.pausedElapsedMs || 0));
  else if (item.status === 'idle') timeText = br.formatAgo(item.updatedAtMs || item.lastActivityAtMs, nowMs, cfg.isEn);
  else if (item.activeTurnStartedAtMs) timeText = br.formatCompact(Math.max(0, nowMs - item.activeTurnStartedAtMs));

  const timeEl = el.querySelector<HTMLElement>('.agy-sp-dock-item-time');
  if (timeEl) {
    const show = Boolean(timeText) && (cfg.showInlineTimer || item.status === 'idle');
    const txt = show ? timeText : '';
    if (timeEl.textContent !== txt) timeEl.textContent = txt;
    timeEl.hidden = !show;
  }
  const ackBtn = el.querySelector<HTMLButtonElement>('.agy-sp-dock-ack');
  if (ackBtn) {
    ackBtn.hidden = item.status !== 'completed';
    const tip = br.copyText(cfg.isEn).markReadTip;
    if (ackBtn.title !== tip) { ackBtn.title = tip; ackBtn.setAttribute('aria-label', tip); }
  }
}

export function buildDockItemNode(
  br: SpotlightDockBridge,
  item: SpotlightSession,
  nowMs: number,
  currentId: string,
  cfg: SpotlightCfg
): HTMLAnchorElement {
  const el = dockMk('a', 'agy-sp-dock-item');
  el.setAttribute(SP_DOCK_EXT_ATTR, br.rt.extId);
  el.setAttribute('href', `/c/${encodeURIComponent(item.id)}`);
  el.setAttribute('data-conversation-id', item.id);

  const mainRow = dockMk('div', 'agy-sp-dock-main');
  const dotEl = dockMk('span', 'agy-sp-dock-dot');
  dotEl.setAttribute('aria-hidden', 'true');
  const tail = dockMk('span', 'agy-sp-dock-tail');
  const ackBtn = dockMk('button', 'agy-sp-dock-ack', '✓');
  ackBtn.type = 'button';
  ackBtn.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    br.ackCompleted(el.getAttribute('data-conversation-id') || item.id, Date.now());
    br.scheduleSync();
  });
  tail.append(dockMk('span', 'agy-sp-dock-item-time'), ackBtn);
  mainRow.append(dotEl, dockMk('span', 'agy-sp-dock-item-title'), tail);
  el.append(mainRow, dockMk('div', 'agy-sp-dock-meta'));
  updateDockItemNode(br, el, item, nowMs, currentId, cfg);
  el.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); br.rt.navigateToConversation(item.id); });
  return el;
}

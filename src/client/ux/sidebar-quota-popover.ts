import {
  buildQuotaWinTooltip,
  formatQuotaInt,
  formatQuotaResetText,
  formatQuotaTokens,
  formatQuotaUpdatedAgo,
  quotaToneColor,
  type ParsedQuotaWin,
  type ParsedSidebarQuota
} from './sidebar-quota-data.ts';

const NS = 'http://www.w3.org/2000/svg';

export function gqSvgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

export function gqMk<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, txt?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (txt !== undefined) n.textContent = txt;
  return n;
}

function buildGeminiStarSvg(size: number, gradId: string): SVGSVGElement {
  const s = gqSvgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const defs = gqSvgEl('defs', {});
  const lg = gqSvgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
  lg.append(
    gqSvgEl('stop', { offset: '0%', 'stop-color': '#a855f7' }),
    gqSvgEl('stop', { offset: '52%', 'stop-color': '#6366f1' }),
    gqSvgEl('stop', { offset: '100%', 'stop-color': '#38bdf8' })
  );
  defs.appendChild(lg);
  s.append(defs, gqSvgEl('path', { d: 'M12 2.5C12 8.2 8.2 12 2.5 12C8.2 12 12 15.8 12 21.5C12 15.8 15.8 12 21.5 12C15.8 12 12 8.2 12 2.5Z', fill: `url(#${gradId})` }));
  return s;
}

export function renderSidebarQuotaPopover(opts: {
  popEl: HTMLElement;
  quota: ParsedSidebarQuota | null;
  fetching: boolean;
  en: boolean;
  dark: boolean;
  tokenUnit?: string;
  onRefresh: () => void;
}): void {
  const { popEl, quota, fetching, en, dark, tokenUnit, onRefresh } = opts;
  popEl.textContent = '';

  const hd = gqMk('div', 'keel-gq-hd');
  const hl = gqMk('span', 'keel-gq-hl');
  hl.append(buildGeminiStarSvg(14, 'keel-gq-grad-pop'), gqMk('span', 'keel-gq-title', en ? 'Gemini Quota' : 'Gemini 额度'));
  if (quota?.tier) {
    const tierEl = gqMk('span', 'keel-gq-tier', quota.tier);
    if (quota.tierFull || quota.tier) tierEl.title = quota.tierFull || quota.tier;
    hl.appendChild(tierEl);
  }

  const refBtn = gqMk('button', 'keel-gq-ref no-focus-ring');
  refBtn.type = 'button';
  refBtn.title = en ? 'Refresh quota' : '刷新额度';
  if (fetching) refBtn.dataset.spin = '1';
  const rSvg = gqSvgEl('svg', { width: '13', height: '13', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  rSvg.append(gqSvgEl('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }), gqSvgEl('path', { d: 'M21 3v6h-6' }));
  refBtn.appendChild(rSvg);
  refBtn.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); onRefresh(); };
  hd.append(hl, refBtn);
  popEl.appendChild(hd);

  if (!quota?.available) {
    popEl.appendChild(gqMk('div', 'keel-gq-empty', fetching ? (en ? 'Syncing Gemini quota…' : '正在同步 Gemini 额度…') : (en ? 'Quota unavailable. Click refresh to retry.' : '暂未获取到额度，可点右上角重试')));
    return;
  }

  const rows = gqMk('div', 'keel-gq-rows');
  const addStatCell = (label: string, val: string, valCls: string): HTMLElement => {
    const cell = gqMk('div', 'keel-gq-stat');
    cell.append(gqMk('span', 'keel-gq-sk', label), gqMk('span', `keel-gq-sv${valCls ? ` ${valCls}` : ''}`, val));
    return cell;
  };

  const addRow = (title: string, ringTag: string, win: ParsedQuotaWin, showInlineReqs: boolean) => {
    const col = quotaToneColor(win.pct, dark);
    const r = gqMk('div', 'keel-gq-row');
    const top = gqMk('div', 'keel-gq-rtop');
    const rl = gqMk('span', 'keel-gq-rl');
    const dot = gqMk('span', 'keel-gq-dot');
    dot.style.background = col;
    rl.append(dot, gqMk('span', 'keel-gq-lbl', title), gqMk('span', 'keel-gq-ringtag', ringTag));
    const pctEl = gqMk('span', 'keel-gq-pct', win.pct !== null ? `${win.pct.toFixed(1).replace(/\.0$/, '')}%` : '—');
    pctEl.style.color = col;
    top.append(rl, pctEl);

    const bar = gqMk('div', 'keel-gq-bar');
    const fill = gqMk('span', 'keel-gq-fill');
    fill.style.width = `${win.pct ?? 0}%`;
    fill.style.background = col;
    bar.appendChild(fill);

    const hasCap = win.capTokens !== null && win.capTokens > 0;
    const isFull = !hasCap && win.pct !== null && win.pct >= 99.9 && win.usedTokens === 0;
    const isResamp = !hasCap && win.estStatus === 'reset_resampling';
    const usedText = formatQuotaTokens(win.usedTokens, { unit: tokenUnit, en });
    const remText = hasCap
      ? formatQuotaTokens(win.remTokens, { approx: win.isRefEst, unit: tokenUnit, en })
      : (isFull ? (en ? 'Full' : '满额') : (isResamp ? (en ? 'Calibrating' : '校准中') : (en ? 'Sampling' : '采样中')));
    const capText = hasCap
      ? formatQuotaTokens(win.capTokens, { approx: win.isRefEst, unit: tokenUnit, en })
      : (isResamp ? (en ? 'Calibrating' : '校准中') : (en ? 'Sampling' : '采样中'));
    const estCls = hasCap ? (win.isRefEst ? 'is-ref' : '') : 'is-dim';

    const stats = gqMk('div', 'keel-gq-stats');
    stats.title = buildQuotaWinTooltip(win, en, tokenUnit);
    const hasExtGap = win.externalGapTokens > 0;
    stats.append(
      addStatCell(hasExtGap ? (en ? 'Local Used' : '本机已耗') : (en ? 'Used' : '已消耗'), usedText, win.usedTokens <= 0 ? 'is-dim' : ''),
      addStatCell(en ? 'Est. Left' : '预计剩余', remText, estCls),
      addStatCell(en ? 'Est. Cap' : '预估满额', capText, estCls)
    );

    const subRow = gqMk('div', 'keel-gq-subrow');
    subRow.appendChild(gqMk('span', 'keel-gq-sub', formatQuotaResetText(win.resetMs, win.pct, en)));
    if (showInlineReqs && (win.usedRequests > 0 || hasExtGap)) {
      const tp: string[] = [];
      if (win.usedRequests > 0) tp.push(en ? `${formatQuotaInt(win.usedRequests)} reqs` : `${formatQuotaInt(win.usedRequests)} 次`);
      if (hasExtGap) tp.push(en ? '+ext' : '含跨端');
      subRow.appendChild(gqMk('span', 'keel-gq-req', tp.join(' · ')));
    }

    r.append(top, bar, stats, subRow);
    rows.appendChild(r);
  };

  addRow(en ? '5-Hour Limit' : '5 小时限制', en ? 'Inner' : '内环', quota.gemini5h, true);
  addRow(en ? 'Weekly Limit' : '7 天周限制', en ? 'Outer' : '外环', quota.geminiWeekly, false);
  popEl.appendChild(rows);

  const hasCycle = Boolean(quota.cycleStats && quota.cycleStats.requests > 0);
  const hasOther = Boolean(quota.otherLabel && (quota.otherWeeklyPct !== null || quota.other5hPct !== null));
  if (hasCycle || hasOther) {
    const sum = gqMk('div', 'keel-gq-summary');
    if (hasCycle && quota.cycleStats) {
      const cs = quota.cycleStats;
      const line = gqMk('div', 'keel-gq-extra');
      const bits = [en ? `${formatQuotaInt(cs.requests)} reqs` : `${formatQuotaInt(cs.requests)} 次`];
      if (cs.cacheHitPct !== null) bits.push(en ? `Cache ${cs.cacheHitPct.toFixed(0)}%` : `缓存 ${cs.cacheHitPct.toFixed(1).replace(/\.0$/, '')}%`);
      line.title = en
        ? `Cycle total: ${formatQuotaTokens(cs.tokens, { unit: tokenUnit, en })} tokens · $${cs.costUsd.toFixed(2)}`
        : `本 7 天周期全模型总计 ${formatQuotaTokens(cs.tokens, { unit: tokenUnit, en })} Token · 参考费 $${cs.costUsd.toFixed(2)}`;
      line.append(gqMk('span', '', en ? 'Cycle Total' : '本周期总计'), gqMk('b', '', bits.join(' · ')));
      sum.appendChild(line);
    }
    if (hasOther) {
      const ex = gqMk('div', 'keel-gq-extra');
      const parts: string[] = [];
      if (quota.otherWeeklyPct !== null) parts.push(`${en ? '7d' : '周'} ${quota.otherWeeklyPct.toFixed(0)}%`);
      if (quota.other5hPct !== null) parts.push(`5h ${quota.other5hPct.toFixed(0)}%`);
      if (quota.otherWeekly && (quota.otherWeekly.usedTokens > 0 || quota.otherWeekly.capTokens !== null)) {
        ex.title = buildQuotaWinTooltip(quota.otherWeekly, en, tokenUnit);
      }
      ex.append(gqMk('span', '', quota.otherLabel), gqMk('b', '', parts.join(' · ')));
      sum.appendChild(ex);
    }
    popEl.appendChild(sum);
  }

  const foot = gqMk('div', 'keel-gq-foot');
  const emailEl = gqMk('span', 'keel-gq-email', quota.email || (en ? 'Signed in' : '当前账号'));
  if (quota.email) emailEl.title = quota.email;
  foot.append(emailEl, gqMk('span', '', formatQuotaUpdatedAgo(quota.fetchedAt, en)));
  popEl.appendChild(foot);
}

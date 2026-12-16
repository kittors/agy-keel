import type { KeelClientBoot, KeelClientState } from '../types.d.ts';
import type { ComposerTelemetry } from './styles.ts';
import {
  CP_CHIP_ID,
  CP_POPOVER_ID,
  cpCtxColor,
  cpCtxLabel,
  cpEsc,
  cpFmtCost,
  cpFmtDurationMs,
  cpFmtTok,
  cpFmtTps,
  cpFmtTtft,
  cpRt
} from './styles.ts';

export function buildSmoothAreaChartSvg(values: number[], avgVal: number | null | undefined): string {
  if (!Array.isArray(values) || values.length < 2) return '<div class="keel-cp-empty-chart">采集更多对话轮次后显示吞吐曲线</div>';
  const w = 256;
  const h = 54;
  const padX = 5;
  const padTop = 7;
  const padBot = 6;
  const maxV = Math.max(20, ...values) * 1.12;
  const pts = values.map((v, i) => ({
    x: padX + (i / (values.length - 1)) * (w - padX * 2),
    y: h - padBot - (Math.max(0, v) / maxV) * (h - padTop - padBot)
  }));
  let lineD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = Math.max(padTop - 2, Math.min(h - padBot, p1.y + (p2.y - p0.y) / 6));
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = Math.max(padTop - 2, Math.min(h - padBot, p2.y - (p3.y - p1.y) / 6));
    lineD += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  const areaD = `${lineD} L ${last.x.toFixed(1)} ${(h - padBot).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padBot).toFixed(1)} Z`;
  const avgY = avgVal && avgVal > 0 ? (h - padBot - (Math.min(maxV, avgVal) / maxV) * (h - padTop - padBot)).toFixed(1) : null;
  return `<svg class="keel-cp-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="keel-cp-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6" stop-opacity=".28"/><stop offset="100%" stop-color="#3b82f6" stop-opacity=".01"/></linearGradient></defs>${avgY ? `<line x1="${padX}" y1="${avgY}" x2="${w - padX}" y2="${avgY}" stroke="currentColor" stroke-opacity=".22" stroke-width="1" stroke-dasharray="3 3"/>` : ''}<path d="${areaD}" fill="url(#keel-cp-grad)"/><path d="${lineD}" fill="none" stroke="#3b82f6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="5" fill="#3b82f6" fill-opacity=".22"/><circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="2.6" fill="#2563eb"/></svg>`;
}

export function renderDualQuotaRingSvg(h5: number | null | undefined, wk: number | null | undefined): string {
  const p5 = typeof h5 === 'number' ? h5 : 100;
  const pw = typeof wk === 'number' ? wk : 100;
  const c5 = p5 <= 15 ? '#d92d20' : p5 <= 35 ? '#d97706' : '#2f75c3';
  const cw = pw <= 15 ? '#d92d20' : pw <= 35 ? '#d97706' : '#1f883d';
  return `<svg width="14" height="14" viewBox="0 0 16 16" aria-label="额度双环"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="1.8"/><circle cx="8" cy="8" r="6" fill="none" stroke="${c5}" stroke-width="1.8" stroke-dasharray="${Math.round((p5 / 100) * 38)} 38" transform="rotate(-90 8 8)"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-width="1.6"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="${cw}" stroke-width="1.6" stroke-dasharray="${Math.round((pw / 100) * 23)} 23" transform="rotate(-90 8 8)"/></svg>`;
}

export function syncTriggerStates(): void {
  const chip = document.getElementById(CP_CHIP_ID);
  if (!chip) return;
  chip.querySelectorAll('[data-keel-trigger]').forEach(btn => {
    btn.setAttribute('data-open', String(Boolean(cpRt.popoverMode) && btn.getAttribute('data-keel-trigger') === cpRt.popoverMode));
  });
}

export function closePopover(): void {
  if (cpRt.popoverEl) { cpRt.popoverEl.remove(); cpRt.popoverEl = null; }
  cpRt.popoverMode = '';
  syncTriggerStates();
}

export function renderContextPopoverBody(t: ComposerTelemetry): void {
  const pop = cpRt.popoverEl;
  if (!pop) return;
  const cw = t.contextBreakdown || {
    usedTokens: t.contextUsed || 0,
    maxTokens: t.contextWindow || null,
    usedPercent: t.contextPercent ?? null,
    cacheReadTokens: t.cacheReadTokens || 0,
    inputTokens: t.inputTokens || 0,
    compactions: 0,
    categories: []
  };
  const rawCats = Array.isArray(cw.categories) ? cw.categories.slice() : [];
  const freeCat = rawCats.filter(c => c.key === 'free' || c.tone === 'free');
  const activeCats = rawCats.filter(c => c.key !== 'free' && c.tone !== 'free').sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
  const ordered = [...activeCats, ...freeCat];

  const headline = cw.usedPercent != null ? `已使用 ${Number(cw.usedPercent).toFixed(1)}%` : cpFmtTok(cw.usedTokens);
  const capText = cw.maxTokens ? `${cpFmtTok(cw.usedTokens)} / ${cpFmtTok(cw.maxTokens)}` : cpFmtTok(cw.usedTokens);
  const segsHtml = activeCats.filter(c => (c.percent || 0) > 0 || (c.tokens || 0) > 0).map((c, idx) => {
    const w = cw.maxTokens ? Math.max(0.6, Number(c.percent || 0)) : Math.max(2, (c.tokens / Math.max(1, cw.usedTokens || 1)) * 100);
    return `<span class="keel-ctx-seg" data-ctx-key="${cpEsc(c.key)}" style="width:${w.toFixed(2)}%;background:${cpCtxColor(c, idx)};" title="${cpEsc(cpCtxLabel(c.label))} · ${cpEsc(cpFmtTok(c.tokens))}"></span>`;
  }).join('');
  const rowsHtml = ordered.map((c, idx) => {
    const isFree = c.key === 'free' || c.tone === 'free';
    return `<div class="keel-ctx-row" data-ctx-key="${cpEsc(c.key)}"><span class="keel-ctx-sw${isFree ? ' is-free' : ''}" style="background:${cpCtxColor(c, idx)};"></span><span class="keel-ctx-name">${cpEsc(cpCtxLabel(c.label))}</span><span class="keel-ctx-tok">${cpEsc(cpFmtTok(c.tokens))}</span><span class="keel-ctx-pct">${c.percent == null ? '-' : `${Number(c.percent).toFixed(1)}%`}</span></div>`;
  }).join('');

  const stepIn = Number(cw.inputTokens || 0);
  const stepCache = Number(cw.cacheReadTokens || 0);
  const stepTotal = stepIn + stepCache;
  const cachePct = stepTotal > 0 ? (stepCache / stepTotal) * 100 : 0;
  const newPct = stepTotal > 0 ? Math.max(0, 100 - cachePct) : 0;
  const stepHtml = stepTotal > 0 ? `
    <div class="keel-cp-sep"></div>
    <div class="keel-cache-bar" title="最近一次请求的输入缓存复用占比">
      ${cachePct > 0 ? `<span style="width:${cachePct.toFixed(2)}%;background:var(--primary,#3b82f6);border-radius:999px;"></span>` : ''}
      ${newPct > 0 ? `<span style="width:${newPct.toFixed(2)}%;background:#f59e0b;border-radius:999px;"></span>` : ''}
    </div>
    <div class="keel-ctx-row"><span class="keel-cache-dot" style="background:var(--primary,#3b82f6);"></span><span class="keel-ctx-name">缓存复用上下文</span><span class="keel-ctx-tok">${cpEsc(cpFmtTok(stepCache))}</span><span class="keel-ctx-pct">${cachePct.toFixed(1)}%</span></div>
    <div class="keel-ctx-row"><span class="keel-cache-dot" style="background:#f59e0b;"></span><span class="keel-ctx-name">本步新增输入</span><span class="keel-ctx-tok">${cpEsc(cpFmtTok(stepIn))}</span><span class="keel-ctx-pct">${newPct.toFixed(1)}%</span></div>
  ` : '';

  pop.innerHTML = `
    <div class="keel-cp-hd">
      <span class="keel-cp-title">上下文窗口</span>
      ${(cw.compactions || 0) > 0 ? `<span class="keel-cp-badge">已压缩 ${cw.compactions} 次</span>` : ''}
    </div>
    <div class="keel-cp-hero">
      <span class="keel-cp-hero-val">${cpEsc(headline)}</span>
      <span class="keel-cp-hero-cap">${cpEsc(capText)}</span>
    </div>
    <div class="keel-ctx-bar">${segsHtml}</div>
    <div class="keel-ctx-list">${rowsHtml || '<div class="keel-cp-empty-chart">暂无分类明细</div>'}</div>
    ${stepHtml}
  `;

  const setHi = (key: string): void => {
    pop.querySelectorAll('[data-ctx-key]').forEach(el => {
      const k = el.getAttribute('data-ctx-key');
      el.classList.toggle('is-hi', Boolean(key) && k === key);
      el.classList.toggle('is-dim', Boolean(key) && k !== key);
    });
  };
  pop.querySelectorAll('[data-ctx-key]').forEach(el => {
    el.addEventListener('mouseenter', () => setHi(el.getAttribute('data-ctx-key') || ''));
    el.addEventListener('mouseleave', () => setHi(''));
  });
}

export function renderStatsPopoverBody(
  t: ComposerTelemetry,
  quota: KeelClientState['quota'],
  boot: KeelClientBoot | null
): void {
  const pop = cpRt.popoverEl;
  if (!pop) return;
  const currency = boot?.config?.currency || 'USD';
  const comp = boot?.config?.composer;
  const recentTps = Array.isArray(t.recentTps) ? t.recentTps : [];
  const recentAvg = t.recentAvgTps ?? (recentTps.length ? Number((recentTps.reduce((a, b) => a + b, 0) / recentTps.length).toFixed(1)) : t.avgTps);
  const hasSteps = t.turnCount != null && t.stepCount != null;
  const latestOutStr = (t.latestOutputTokens || 0) > 0 ? `输出 ${cpFmtTok(t.latestOutputTokens)}` : `总输出 ${cpFmtTok(t.outputTokens)}`;
  const showMore = comp?.turnTiming !== false || comp?.subagentSummary !== false;
  const sub = t.subagents;
  const row = (k: string, v: string): string => `<div class="keel-cp-row"><span class="keel-cp-k">${k}</span><span class="keel-cp-v">${cpEsc(v)}</span></div>`;

  const subHtml = (comp?.subagentSummary !== false && sub && sub.count > 0)
    ? `<div class="keel-cp-sep"></div><div class="keel-cp-sub-hd"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/></svg><span>子智能体汇总</span><span class="keel-cp-sub-badge">${sub.count}</span></div>`
      + row('子智能体 Token', cpFmtTok(sub.totalTokens))
      + row('含子智能体总计', cpFmtTok(sub.combinedTotalTokens))
      + row('请求 / 工具调用', `${sub.requestCount} / ${sub.toolCallCount}`)
      + row('子智能体缓存命中', sub.cacheHitPercent != null ? `${sub.cacheHitPercent}%` : '--')
      + row('子智能体参考费用', cpFmtCost(sub.costUsd, currency))
      + row('含子智能体总费用', cpFmtCost(sub.combinedCostUsd, currency))
    : '';

  pop.innerHTML =
    '<div class="keel-cp-hd"><span class="keel-cp-title" style="color:var(--foreground,#111827);font-weight:600;">会话统计</span><button type="button" class="keel-cp-link no-focus-ring" data-keel-open-usage>用量看板</button></div>'
    + row(hasSteps ? '轮次 / 步数' : '请求次数', hasSteps ? `${t.turnCount} / ${t.stepCount}` : `${t.requestCount || 0} 次请求`)
    + row('累计 Token', cpFmtTok(t.totalTokens))
    + row('API 参考费用', cpFmtCost(t.costUsd, currency))
    + row('平均速度', cpFmtTps(t.avgTps))
    + row('峰值速度', cpFmtTps(t.peakTps))
    + row('最近速度', cpFmtTps(t.latestTps ?? t.avgTps))
    + `<div class="keel-cp-chart-card"><div class="keel-cp-chart-hd"><span>近期吞吐趋势</span><span>${recentTps.length ? `近 ${recentTps.length} 次 均值 ${cpEsc(cpFmtTps(recentAvg))}` : '等待样本'}</span></div>${buildSmoothAreaChartSvg(recentTps, recentAvg)}<div class="keel-cp-chart-ft"><span>${cpEsc(latestOutStr)}&nbsp;&nbsp;TTFT ${cpEsc(cpFmtTtft(t.latestTtftMs ?? t.avgTtftMs))}</span><span class="keel-cp-tag">${t.latestIsStreaming !== false ? '流式' : '非流式'}</span></div></div>`
    + row('缓存命中', t.cacheHitPercent != null ? `${Math.round(t.cacheHitPercent)}%` : '--')
    + (quota?.available ? row('额度剩余 (5h / 周)', `${quota.fiveHourRemaining ?? '-'}% / ${quota.weeklyRemaining ?? '-'}%`) : '')
    + (showMore
      ? `<button type="button" class="keel-cp-more-btn no-focus-ring" data-keel-more-toggle aria-expanded="${cpRt.moreExpanded ? 'true' : 'false'}"><span>更多统计</span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button>`
        + `<div class="keel-cp-more-wrap${cpRt.moreExpanded ? ' is-open' : ''}" data-keel-more-wrap><div class="keel-cp-more-in"><div class="keel-cp-sep"></div>`
        + row('模型用时', cpFmtDurationMs(t.modelDurationMs))
        + row('工具用时', cpFmtDurationMs(t.toolDurationMs))
        + row('首 Token 延迟', cpFmtTtft(t.avgTtftMs))
        + subHtml + '</div></div>'
      : '');

  pop.querySelector('[data-keel-open-usage]')?.addEventListener('click', () => { closePopover(); cpRt.api?.openSidecarDrawer('/?tab=usage'); });
  const moreBtn = pop.querySelector('[data-keel-more-toggle]');
  const moreWrap = pop.querySelector('[data-keel-more-wrap]');
  if (moreBtn && moreWrap) {
    moreBtn.addEventListener('click', e => {
      e.stopPropagation();
      cpRt.moreExpanded = !cpRt.moreExpanded;
      moreBtn.setAttribute('aria-expanded', String(cpRt.moreExpanded));
      moreWrap.classList.toggle('is-open', cpRt.moreExpanded);
    });
  }
}

export function renderPopoverBody(
  t: ComposerTelemetry,
  quota: KeelClientState['quota'],
  boot: KeelClientBoot | null
): void {
  if (!cpRt.popoverEl || !t) return;
  if (cpRt.popoverMode === 'context') renderContextPopoverBody(t);
  else renderStatsPopoverBody(t, quota, boot);
}

export function openOrTogglePopover(
  mode: string,
  triggerEl: Element,
  t: ComposerTelemetry,
  quota: KeelClientState['quota'],
  boot: KeelClientBoot | null,
  convId: string
): void {
  if (cpRt.popoverMode === mode && cpRt.popoverEl) {
    closePopover();
    return;
  }
  if (!cpRt.popoverEl) {
    cpRt.popoverEl = document.createElement('div');
    cpRt.popoverEl.id = CP_POPOVER_ID;
    cpRt.popoverEl.setAttribute('data-agy-ext-root', cpRt.api?.EXT_ROOT || 'agy-keel');
    document.body.appendChild(cpRt.popoverEl);
  }
  cpRt.popoverMode = mode;
  const rect = triggerEl.getBoundingClientRect();
  const popW = mode === 'context' ? 316 : 296;
  cpRt.popoverEl.style.width = `${popW}px`;
  const left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left - 16));
  const bottom = Math.max(16, window.innerHeight - rect.top + 10);
  cpRt.popoverEl.style.left = `${left}px`;
  cpRt.popoverEl.style.bottom = `${bottom}px`;
  renderPopoverBody(t, quota, boot);
  syncTriggerStates();
  if (convId) cpRt.fetchSessionDetailed(convId, true);
}

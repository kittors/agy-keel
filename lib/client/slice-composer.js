(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const CHIP_ID = 'agy-keel-composer-chip';
  const POPOVER_ID = 'agy-keel-composer-popover';
  const STYLE_ID = 'agy-keel-composer-css';
  let popoverEl = null;
  let popoverOpen = false;
  let moreExpanded = true;
  let activeDetailedCache = { id: '', ts: 0, data: null };
  let activeFetchInFlight = '';
  let fastMutateTimer = null;
  let lastConvId = '';

  function findActiveConversationId() {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '') || location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return m ? (m[1] || m[0]) : '';
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTok(n) {
    const v = Number(n) || 0;
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
    return String(Math.round(v));
  }

  function fmtCost(usd, currency) {
    if (usd == null || !Number.isFinite(Number(usd))) return '--';
    const v = Number(usd);
    if (currency === 'CNY') return `¥${(v * 7.25).toFixed(2)}`;
    return `$${v.toFixed(2)}`;
  }

  function fmtTps(v) {
    if (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) return '--';
    return `${Number(v).toFixed(1)} tok/s`;
  }

  function fmtDurationMs(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n < 1000) return `${Math.round(n)}毫秒`;
    const totalSec = Math.round(n / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}小时${m}分${s}秒`;
    if (m > 0) return `${m}分${s}秒`;
    return `${s}秒`;
  }

  function fmtTtft(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n < 1000) return `${Math.round(n)}ms`;
    const sec = n / 1000;
    return sec >= 10 ? `${Math.round(sec)}秒` : `${sec.toFixed(1)}秒`;
  }

  function buildSmoothAreaChartSvg(values, avgVal) {
    if (!Array.isArray(values) || values.length < 2) {
      return '<div class="keel-cp-empty-chart">采集更多对话轮次后显示吞吐曲线</div>';
    }
    const w = 256, h = 54, padX = 5, padTop = 7, padBot = 6;
    const maxV = Math.max(20, ...values) * 1.12;
    const minV = 0;
    const pts = values.map((v, i) => {
      const x = padX + (i / (values.length - 1)) * (w - padX * 2);
      const y = h - padBot - ((Math.max(0, v) - minV) / (maxV - minV)) * (h - padTop - padBot);
      return { x, y, v };
    });

    // Catmull-Rom 平滑曲线路径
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

    const avgY = avgVal != null && avgVal > 0
      ? (h - padBot - ((Math.min(maxV, avgVal) - minV) / (maxV - minV)) * (h - padTop - padBot)).toFixed(1)
      : null;

    return `<svg class="keel-cp-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true">`
      + `<defs><linearGradient id="keel-cp-grad" x1="0" y1="0" x2="0" y2="1">`
      + `<stop offset="0%" stop-color="#3b82f6" stop-opacity="0.28"/>`
      + `<stop offset="100%" stop-color="#3b82f6" stop-opacity="0.01"/>`
      + `</linearGradient></defs>`
      + (avgY ? `<line x1="${padX}" y1="${avgY}" x2="${w - padX}" y2="${avgY}" stroke="currentColor" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 3"/>` : '')
      + `<path d="${areaD}" fill="url(#keel-cp-grad)"/>`
      + `<path d="${lineD}" fill="none" stroke="#3b82f6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="5" fill="#3b82f6" fill-opacity="0.22"/>`
      + `<circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="2.6" fill="#2563eb"/>`
      + `</svg>`;
  }

  function renderDualQuotaRingSvg(h5, wk) {
    const p5 = typeof h5 === 'number' ? h5 : 100;
    const pw = typeof wk === 'number' ? wk : 100;
    const c5 = p5 <= 15 ? '#d92d20' : p5 <= 35 ? '#d97706' : '#2f75c3';
    const cw = pw <= 15 ? '#d92d20' : pw <= 35 ? '#d97706' : '#1f883d';
    const d5 = `${Math.round((p5 / 100) * 38)} 38`;
    const dw = `${Math.round((pw / 100) * 23)} 23`;
    return `<svg width="14" height="14" viewBox="0 0 16 16" aria-label="额度双环"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="1.8"/><circle cx="8" cy="8" r="6" fill="none" stroke="${c5}" stroke-width="1.8" stroke-dasharray="${d5}" transform="rotate(-90 8 8)"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-width="1.6"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="${cw}" stroke-width="1.6" stroke-dasharray="${dw}" transform="rotate(-90 8 8)"/></svg>`;
  }

  function findInlineToolbarAnchor() {
    // 优先精准命中 Antigravity 2.0 主聊天框底栏 `.agy-composer-footer`（跳过侧栏旁白输入框）
    const footers = [...document.querySelectorAll('.agy-composer-footer')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 180 && r.height > 16;
    });

    // 选出最左/主对话区域的 footer（主聊天区在页面中间，旁白对话在最右）
    footers.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    for (const footer of footers) {
      if (footer.querySelector('[data-agy-powertools-root], [class*="pt-ctx"], [class*="pt-speed"], [data-testid*="powertools"]')) {
        return null;
      }
      const modelBtn = footer.querySelector('button[aria-label^="Select model"]')
        || [...footer.querySelectorAll('button')].find(b => {
          if (b.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)) return false;
          const txt = (b.textContent || '').trim();
          return /(?:Gemini|Claude|GPT|Orchestrator|Sonnet|Opus|Flash|Neon|Carbon)/i.test(txt) && txt.length < 48;
        });
      if (!modelBtn) continue;
      // 找到左侧 flex 行容器内的直接子项（通常是 `.no-focus-agent-input`），把指标紧跟模型选择项之后同排渲染
      const leftRow = footer.querySelector('.flex.items-center') || modelBtn.parentElement?.parentElement;
      const modelWrapper = modelBtn.closest('.no-focus-agent-input') || modelBtn.parentElement;
      if (leftRow && modelWrapper && modelWrapper.parentElement === leftRow) {
        return { parent: leftRow, after: modelWrapper };
      }
      if (modelBtn.parentElement) {
        return { parent: modelBtn.parentElement, after: modelBtn };
      }
    }

    // 兜底匹配旧版 DOM 结构
    const fallbackBtn = [...document.querySelectorAll('button[aria-label^="Select model"]')].find(b => b.getBoundingClientRect().width > 20);
    if (fallbackBtn && fallbackBtn.parentElement) {
      const wrap = fallbackBtn.closest('.no-focus-agent-input') || fallbackBtn;
      if (wrap.parentElement) return { parent: wrap.parentElement, after: wrap };
    }
    return null;
  }

  function resolveTelemetryForConv(convId, state) {
    const sess = convId ? (state?.spotlight?.sessions || []).find(s => s.id === convId) : null;
    const base = sess?.telemetry || null;
    if (activeDetailedCache.id === convId && activeDetailedCache.data) {
      return Object.assign({}, base || {}, activeDetailedCache.data);
    }
    return base;
  }

  function fetchSessionDetailed(convId, detailed) {
    if (!convId || activeFetchInFlight === `${convId}:${detailed ? 1 : 0}`) return;
    activeFetchInFlight = `${convId}:${detailed ? 1 : 0}`;
    api.apiFetch(`/api/usage/session?id=${encodeURIComponent(convId)}&detailed=${detailed ? '1' : '0'}`)
      .then(res => {
        if (res && res.ok && res.session) {
          activeDetailedCache = { id: convId, ts: Date.now(), data: res.session };
          renderChip(api.getState(), api.getBoot());
          if (popoverOpen && popoverEl) {
            updatePopoverContent(res.session, api.getState()?.quota, api.getBoot());
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        activeFetchInFlight = '';
      });
  }

  function ensureStyles() {
    api.injectStyle(STYLE_ID, `
      #${CHIP_ID} {
        display: inline-flex; align-items: center; gap: 6px; margin-left: 6px;
        flex-shrink: 0; white-space: nowrap; font-variant-numeric: tabular-nums;
      }
      .keel-ci-btn {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px;
        height: 24px; padding: 0 7px; border-radius: 999px; cursor: pointer;
        font-size: 12px; font-weight: 500; line-height: 1; color: var(--muted-foreground, #64748b);
        transition: background-color 140ms ease, color 140ms ease, transform 100ms ease;
      }
      .keel-ci-btn:hover { background: color-mix(in srgb, var(--foreground, #0f172a) 6%, transparent); color: var(--foreground, #0f172a); }
      .keel-ci-btn:active { transform: scale(.96); }
      .keel-ci-speed {
        background: rgba(34, 197, 94, 0.11); color: #16a34a;
        padding: 0 9px 0 7px; border: 1px solid rgba(34, 197, 94, 0.18);
      }
      .keel-ci-speed:hover { background: rgba(34, 197, 94, 0.18); color: #15803d; }
      .keel-ci-speed.is-mid { background: color-mix(in srgb, var(--foreground, #0f172a) 5.5%, transparent); color: var(--muted-foreground, #64748b); border-color: color-mix(in srgb, var(--foreground, #0f172a) 10%, transparent); }
      .dark .keel-ci-speed, html.dark .keel-ci-speed { background: rgba(48, 209, 88, 0.14); color: #34d399; border-color: rgba(48, 209, 88, 0.24); }
      .dark .keel-ci-speed:hover, html.dark .keel-ci-speed:hover { background: rgba(48, 209, 88, 0.22); color: #4ade80; }
      @keyframes keel-cp-in {
        from { opacity: 0; transform: translate3d(0, 6px, 0) scale(.985); }
        to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
      }
      #${POPOVER_ID} {
        position: fixed; z-index: 10040; width: 296px; max-height: min(76vh, 620px); overflow-y: auto;
        padding: 13px 15px 14px; border-radius: 14px;
        border: 1px solid var(--border, rgba(15, 23, 42, .12));
        background: color-mix(in srgb, var(--popover, var(--background, #ffffff)) 96%, transparent);
        backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        color: var(--popover-foreground, var(--foreground, #111827));
        box-shadow: 0 14px 38px rgba(15, 23, 42, .14), 0 2px 6px rgba(15, 23, 42, .06);
        font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif);
        font-variant-numeric: tabular-nums; box-sizing: border-box;
        animation: keel-cp-in 180ms cubic-bezier(.16, 1, .3, 1);
      }
      .dark #${POPOVER_ID}, html.dark #${POPOVER_ID} {
        box-shadow: 0 18px 46px rgba(0, 0, 0, .5), 0 2px 8px rgba(0, 0, 0, .3);
      }
      .keel-cp-hd { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
      .keel-cp-title { font-size: 13px; font-weight: 600; letter-spacing: -.01em; }
      .keel-cp-link { all: unset; cursor: pointer; font-size: 11.5px; font-weight: 500; color: var(--primary, #2f75c3); opacity: .88; transition: opacity 120ms; }
      .keel-cp-link:hover { opacity: 1; text-decoration: underline; }
      .keel-cp-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 26px; font-size: 13px; }
      .keel-cp-k { color: var(--muted-foreground, #6b7280); font-weight: 450; }
      .keel-cp-v { color: var(--foreground, #111827); font-weight: 560; text-align: right; }
      .keel-cp-chart-card {
        margin: 8px 0 9px; padding: 9px 10px 8px; border-radius: 10px;
        background: color-mix(in srgb, var(--foreground, #0f172a) 3.8%, transparent);
        border: 1px solid color-mix(in srgb, var(--foreground, #0f172a) 6%, transparent);
      }
      .keel-cp-chart-hd { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: var(--muted-foreground, #6b7280); margin-bottom: 5px; }
      .keel-cp-spark { display: block; width: 100%; height: 54px; overflow: visible; }
      .keel-cp-empty-chart { height: 42px; display: grid; place-items: center; font-size: 11.5px; color: var(--muted-foreground, #6b7280); }
      .keel-cp-chart-ft { display: flex; align-items: center; justify-content: space-between; margin-top: 5px; font-size: 11.5px; color: var(--muted-foreground, #6b7280); }
      .keel-cp-tag { padding: 1px 6px; border-radius: 5px; font-size: 11px; border: 1px solid color-mix(in srgb, var(--foreground, #0f172a) 12%, transparent); background: color-mix(in srgb, var(--background, #fff) 65%, transparent); }
      .keel-cp-more-btn {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 4px;
        margin-top: 6px; padding: 3px 0; cursor: pointer; font-size: 13px; font-weight: 560;
        color: var(--foreground, #111827); transition: opacity 120ms;
      }
      .keel-cp-more-btn:hover { opacity: .78; }
      .keel-cp-more-btn svg { transition: transform 200ms cubic-bezier(.16, 1, .3, 1); opacity: .65; }
      .keel-cp-more-btn[aria-expanded="true"] svg { transform: rotate(90deg); }
      .keel-cp-more-wrap { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms cubic-bezier(.16, 1, .3, 1), opacity 180ms ease; }
      .keel-cp-more-wrap.is-open { grid-template-rows: 1fr; opacity: 1; }
      .keel-cp-more-in { min-height: 0; overflow: hidden; }
      .keel-cp-sep { height: 1px; background: var(--border, rgba(15, 23, 42, .08)); margin: 9px 0 8px; }
      .keel-cp-sub-hd { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 560; color: var(--muted-foreground, #6b7280); margin-bottom: 5px; }
      .keel-cp-sub-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 600; background: color-mix(in srgb, var(--foreground, #0f172a) 7%, transparent); color: var(--foreground, #111827); }
    `);
  }

  function closePopover() {
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    popoverOpen = false;
  }

  function updatePopoverContent(t, quota, boot) {
    if (!popoverEl || !t) return;
    const currency = boot?.config?.currency || 'USD';
    const comp = boot?.config?.composer || {};
    const recentTps = Array.isArray(t.recentTps) ? t.recentTps : [];
    const recentAvg = t.recentAvgTps ?? (recentTps.length ? Number((recentTps.reduce((a, b) => a + b, 0) / recentTps.length).toFixed(1)) : t.avgTps);
    const turnStepVal = (t.turnCount != null && t.stepCount != null)
      ? `${t.turnCount} / ${t.stepCount}`
      : `${t.requestCount || 0} 次请求`;
    const turnStepLbl = (t.turnCount != null && t.stepCount != null) ? '轮次 / 步数' : '请求次数';
    const cacheStr = t.cacheHitPercent != null ? `${Math.round(t.cacheHitPercent)}%` : '--';
    const latestOutStr = t.latestOutputTokens > 0 ? `输出 ${fmtTok(t.latestOutputTokens)}` : `总输出 ${fmtTok(t.outputTokens)}`;
    const latestTtftStr = fmtTtft(t.latestTtftMs ?? t.avgTtftMs);
    const showMore = comp.turnTiming !== false || comp.subagentSummary !== false;
    const sub = t.subagents;

    const subHtml = (comp.subagentSummary !== false && sub && sub.count > 0) ? `
      <div class="keel-cp-sep"></div>
      <div class="keel-cp-sub-hd">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/></svg>
        <span>子智能体汇总</span>
        <span class="keel-cp-sub-badge">${sub.count}</span>
      </div>
      <div class="keel-cp-row"><span class="keel-cp-k">子智能体 Token</span><span class="keel-cp-v">${esc(fmtTok(sub.totalTokens))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">含子智能体总计</span><span class="keel-cp-v">${esc(fmtTok(sub.combinedTotalTokens))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">请求 / 工具调用</span><span class="keel-cp-v">${sub.requestCount} / ${sub.toolCallCount}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">子智能体缓存命中</span><span class="keel-cp-v">${sub.cacheHitPercent != null ? `${sub.cacheHitPercent}%` : '--'}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">子智能体参考费用</span><span class="keel-cp-v">${esc(fmtCost(sub.costUsd, currency))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">含子智能体总费用</span><span class="keel-cp-v">${esc(fmtCost(sub.combinedCostUsd, currency))}</span></div>
    ` : '';

    popoverEl.innerHTML = `
      <div class="keel-cp-hd">
        <span class="keel-cp-title">会话统计</span>
        <button type="button" class="keel-cp-link" data-keel-open-usage>用量看板</button>
      </div>
      <div class="keel-cp-row"><span class="keel-cp-k">${turnStepLbl}</span><span class="keel-cp-v">${esc(turnStepVal)}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">累计 Token</span><span class="keel-cp-v">${esc(fmtTok(t.totalTokens))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">API 参考费用</span><span class="keel-cp-v">${esc(fmtCost(t.costUsd, currency))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">平均速度</span><span class="keel-cp-v">${esc(fmtTps(t.avgTps))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">峰值速度</span><span class="keel-cp-v">${esc(fmtTps(t.peakTps))}</span></div>
      <div class="keel-cp-row"><span class="keel-cp-k">最近速度</span><span class="keel-cp-v">${esc(fmtTps(t.latestTps ?? t.avgTps))}</span></div>
      <div class="keel-cp-chart-card">
        <div class="keel-cp-chart-hd">
          <span>近期吞吐趋势</span>
          <span>${recentTps.length ? `近 ${recentTps.length} 次 均值 ${esc(fmtTps(recentAvg))}` : '等待样本'}</span>
        </div>
        ${buildSmoothAreaChartSvg(recentTps, recentAvg)}
        <div class="keel-cp-chart-ft">
          <span>${esc(latestOutStr)}&nbsp;&nbsp;TTFT ${esc(latestTtftStr)}</span>
          <span class="keel-cp-tag">${t.latestIsStreaming !== false ? '流式' : '非流式'}</span>
        </div>
      </div>
      <div class="keel-cp-row"><span class="keel-cp-k">缓存命中</span><span class="keel-cp-v">${esc(cacheStr)}</span></div>
      ${quota?.available ? `<div class="keel-cp-row"><span class="keel-cp-k">额度剩余 (5h / 周)</span><span class="keel-cp-v">${quota.fiveHourRemaining ?? '-'}% / ${quota.weeklyRemaining ?? '-'}%</span></div>` : ''}
      ${showMore ? `
        <button type="button" class="keel-cp-more-btn" data-keel-more-toggle aria-expanded="${moreExpanded ? 'true' : 'false'}">
          <span>更多统计</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
        <div class="keel-cp-more-wrap${moreExpanded ? ' is-open' : ''}" data-keel-more-wrap>
          <div class="keel-cp-more-in">
            <div class="keel-cp-sep"></div>
            <div class="keel-cp-row"><span class="keel-cp-k">上下文占用</span><span class="keel-cp-v">${esc(fmtTok(t.contextUsed))} / ${esc(fmtTok(t.contextWindow))} (${t.contextPercent ?? 0}%)</span></div>
            <div class="keel-cp-row"><span class="keel-cp-k">模型用时</span><span class="keel-cp-v">${esc(fmtDurationMs(t.modelDurationMs))}</span></div>
            <div class="keel-cp-row"><span class="keel-cp-k">工具用时</span><span class="keel-cp-v">${esc(fmtDurationMs(t.toolDurationMs))}</span></div>
            <div class="keel-cp-row"><span class="keel-cp-k">首 Token 延迟</span><span class="keel-cp-v">${esc(fmtTtft(t.avgTtftMs))}</span></div>
            ${subHtml}
          </div>
        </div>
      ` : ''}
    `;

    popoverEl.querySelector('[data-keel-open-usage]')?.addEventListener('click', () => {
      closePopover();
      api.openSidecarDrawer('/?tab=usage');
    });
    const moreBtn = popoverEl.querySelector('[data-keel-more-toggle]');
    const moreWrap = popoverEl.querySelector('[data-keel-more-wrap]');
    if (moreBtn && moreWrap) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moreExpanded = !moreExpanded;
        moreBtn.setAttribute('aria-expanded', moreExpanded ? 'true' : 'false');
        moreWrap.classList.toggle('is-open', moreExpanded);
      });
    }
  }

  function togglePopover(anchorRect, t, quota, boot, convId) {
    if (popoverOpen && popoverEl) {
      closePopover();
      return;
    }
    popoverEl = document.createElement('div');
    popoverEl.id = POPOVER_ID;
    popoverEl.setAttribute('data-agy-ext-root', api.EXT_ROOT);
    const left = Math.min(window.innerWidth - 310, Math.max(12, anchorRect.left - 18));
    const bottom = Math.max(16, window.innerHeight - anchorRect.top + 10);
    popoverEl.style.left = `${left}px`;
    popoverEl.style.bottom = `${bottom}px`;
    updatePopoverContent(t, quota, boot);
    document.body.appendChild(popoverEl);
    popoverOpen = true;
    // 打开弹卡时立刻拉取一次含完整子智能体汇总的最新详情
    if (convId) fetchSessionDetailed(convId, true);
  }

  function onDocPointerDown(ev) {
    if (!popoverOpen || !popoverEl) return;
    if (popoverEl.contains(ev.target)) return;
    const chip = document.getElementById(CHIP_ID);
    if (chip && chip.contains(ev.target)) return;
    closePopover();
  }

  function onDocKeyDown(ev) {
    if (ev.key === 'Escape' && popoverOpen) closePopover();
  }

  function renderChip(state, boot) {
    const comp = boot?.config?.composer;
    if (!comp || (!comp.contextRing && !comp.speedStats && !comp.quotaRing)) {
      document.getElementById(CHIP_ID)?.remove();
      closePopover();
      return;
    }

    const convId = findActiveConversationId();
    if (convId !== lastConvId) {
      lastConvId = convId;
      closePopover();
    }

    const t = resolveTelemetryForConv(convId, state);
    const quota = state?.quota;

    // 若当前会话暂未在 spotlight 前 50 中或数据未刷新，异步拉取按会话实时统计
    if (convId && (!t || !(Number(t.totalTokens) > 0) || (activeDetailedCache.id !== convId && Date.now() - activeDetailedCache.ts > 6000))) {
      if (Date.now() - activeDetailedCache.ts > 4500 || activeDetailedCache.id !== convId) {
        fetchSessionDetailed(convId, false);
      }
    }

    if (!t || !(Number(t.totalTokens) > 0)) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    const anchor = findInlineToolbarAnchor();
    if (!anchor) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    ensureStyles();

    let chip = document.getElementById(CHIP_ID);
    if (!chip) {
      chip = document.createElement('div');
      chip.id = CHIP_ID;
      chip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const curState = api.getState();
        const curBoot = api.getBoot();
        const cid = findActiveConversationId();
        const curTel = resolveTelemetryForConv(cid, curState);
        if (curTel) togglePopover(chip.getBoundingClientRect(), curTel, curState?.quota, curBoot, cid);
      });
    }
    if (chip.parentElement !== anchor.parent || chip.previousElementSibling !== anchor.after) {
      anchor.after.insertAdjacentElement('afterend', chip);
    }

    const parts = [];
    if (comp.contextRing && typeof t.contextPercent === 'number') {
      const pct = Number(t.contextPercent);
      const pctStr = pct % 1 === 0 ? `${pct}%` : `${pct.toFixed(1)}%`;
      const color = comp.indicatorTone === 'muted'
        ? 'currentColor'
        : pct >= 85 ? '#d92d20' : pct >= 65 ? '#d97706' : 'var(--foreground, #374151)';
      const circ = 37.7;
      const dash = `${((Math.min(100, Math.max(0, pct)) / 100) * circ).toFixed(1)} ${circ}`;
      parts.push(
        `<button type="button" class="keel-ci-btn" title="上下文占用 ${pctStr}，点击查看完整会话统计">`
        + `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="1.9"/><circle cx="8" cy="8" r="6" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 8 8)"/></svg>`
        + (comp.compactIcons ? '' : `<span>${pctStr}</span>`)
        + `</button>`
      );
    }

    const speedVal = (typeof t.latestTps === 'number' && t.latestTps > 0) ? t.latestTps : t.avgTps;
    if (comp.speedStats && typeof speedVal === 'number' && speedVal > 0) {
      const spdText = `${speedVal.toFixed(1)} tok/s`;
      const cls = comp.indicatorTone === 'muted' || speedVal < 40 ? 'keel-ci-btn keel-ci-speed is-mid' : 'keel-ci-btn keel-ci-speed';
      parts.push(
        `<button type="button" class="${cls}" title="最近生成速度 ${spdText}，点击查看吞吐趋势与会话统计">`
        + `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12 16 8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>`
        + `<span>${spdText}</span>`
        + `</button>`
      );
    }

    if (comp.quotaRing && quota?.available) {
      const lbl = comp.compactIcons ? '' : `<span>${quota.fiveHourRemaining ?? quota.weeklyRemaining ?? '-'}%</span>`;
      parts.push(`<button type="button" class="keel-ci-btn" title="账号额度余量">${renderDualQuotaRingSvg(quota.fiveHourRemaining, quota.weeklyRemaining)}${lbl}</button>`);
    }

    if (!parts.length) {
      chip.remove();
      return;
    }
    const nextHtml = parts.join('');
    if (chip.dataset.keelHtml !== nextHtml) {
      chip.dataset.keelHtml = nextHtml;
      chip.innerHTML = nextHtml;
    }
  }

  function onFastMutate() {
    if (fastMutateTimer) return;
    fastMutateTimer = setTimeout(() => {
      fastMutateTimer = null;
      renderChip(api.getState(), api.getBoot());
    }, 220);
  }

  api.registerSlice('composer', {
    init(_api, boot, state) {
      document.addEventListener('pointerdown', onDocPointerDown, true);
      document.addEventListener('keydown', onDocKeyDown, true);
      api.registerFastMutate?.('composer', onFastMutate);
      renderChip(state, boot);
    },
    onState(state, boot) { renderChip(state, boot); },
    onTick(state, boot) { renderChip(state, boot); },
    dispose() {
      if (fastMutateTimer) { clearTimeout(fastMutateTimer); fastMutateTimer = null; }
      api.unregisterFastMutate?.('composer');
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
      closePopover();
      document.getElementById(CHIP_ID)?.remove();
      api.injectStyle(STYLE_ID, '');
    }
  });
})();

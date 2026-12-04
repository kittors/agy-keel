(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const CHIP_ID = 'agy-keel-composer-chip';
  const POPOVER_ID = 'agy-keel-composer-popover';
  const STYLE_ID = 'agy-keel-composer-css';
  let popoverEl = null;
  let popoverMode = '';
  let moreExpanded = true;
  let activeDetailedCache = { id: '', ts: 0, data: null };
  let activeFetchInFlight = '';
  let fastMutateTimer = null;
  let lastConvId = '';

  const CTX_LABELS = {
    'system prompt': '系统提示',
    'system tools': '系统工具',
    'tools': '系统工具',
    'mcp tools': 'MCP 工具',
    'rules': '规则',
    'skills': '技能',
    'plugins': '插件',
    'subagents': '子智能体',
    'chat messages': '对话消息',
    'messages': '对话消息',
    'files': '引用文件',
    'input context': '输入上下文',
    'free space': '剩余空间'
  };
  const CTX_COLORS = {
    'chat messages': '#3b82f6',
    'messages': '#3b82f6',
    'tools': '#8b5cf6',
    'system tools': '#8b5cf6',
    'rules': '#f59e0b',
    'skills': '#10b981',
    'subagents': '#06b6d4',
    'system prompt': '#6366f1',
    'plugins': '#ec4899',
    'mcp tools': '#14b8a6',
    'files': '#f97316',
    'input context': '#3b82f6'
  };
  const CTX_FALLBACK = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#06b6d4', '#ec4899', '#6366f1', '#14b8a6'];

  function findActiveConversationId() {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '') || location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return m ? (m[1] || m[0]) : '';
  }
  function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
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
    return currency === 'CNY' ? `¥${(v * 7.25).toFixed(2)}` : `$${v.toFixed(2)}`;
  }
  function fmtTps(v) { return (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) ? '--' : `${Number(v).toFixed(1)} tok/s`; }
  function fmtDurationMs(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n < 1000) return `${Math.round(n)}毫秒`;
    const s = Math.round(n / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h > 0 ? `${h}小时${m}分${r}秒` : (m > 0 ? `${m}分${r}秒` : `${r}秒`);
  }
  function fmtTtft(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n < 1000) return `${Math.round(n)}ms`;
    const sec = n / 1000;
    return sec >= 10 ? `${Math.round(sec)}秒` : `${sec.toFixed(1)}秒`;
  }
  function ctxLabel(raw) {
    const k = String(raw || '').trim().toLowerCase();
    return CTX_LABELS[k] || raw || '其他';
  }
  function ctxColor(cat, idx) {
    if (cat.key === 'free' || cat.tone === 'free') return 'var(--secondary, rgba(128,128,128,.2))';
    const k = String(cat.label || '').trim().toLowerCase();
    return CTX_COLORS[k] || CTX_FALLBACK[idx % CTX_FALLBACK.length];
  }

  function buildSmoothAreaChartSvg(values, avgVal) {
    if (!Array.isArray(values) || values.length < 2) return '<div class="keel-cp-empty-chart">采集更多对话轮次后显示吞吐曲线</div>';
    const w = 256, h = 54, padX = 5, padTop = 7, padBot = 6;
    const maxV = Math.max(20, ...values) * 1.12;
    const pts = values.map((v, i) => ({
      x: padX + (i / (values.length - 1)) * (w - padX * 2),
      y: h - padBot - (Math.max(0, v) / maxV) * (h - padTop - padBot)
    }));
    let lineD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = Math.max(padTop - 2, Math.min(h - padBot, p1.y + (p2.y - p0.y) / 6));
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = Math.max(padTop - 2, Math.min(h - padBot, p2.y - (p3.y - p1.y) / 6));
      lineD += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    const areaD = `${lineD} L ${last.x.toFixed(1)} ${(h - padBot).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padBot).toFixed(1)} Z`;
    const avgY = avgVal > 0 ? (h - padBot - (Math.min(maxV, avgVal) / maxV) * (h - padTop - padBot)).toFixed(1) : null;
    return `<svg class="keel-cp-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="keel-cp-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6" stop-opacity=".28"/><stop offset="100%" stop-color="#3b82f6" stop-opacity=".01"/></linearGradient></defs>${avgY ? `<line x1="${padX}" y1="${avgY}" x2="${w - padX}" y2="${avgY}" stroke="currentColor" stroke-opacity=".22" stroke-width="1" stroke-dasharray="3 3"/>` : ''}<path d="${areaD}" fill="url(#keel-cp-grad)"/><path d="${lineD}" fill="none" stroke="#3b82f6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="5" fill="#3b82f6" fill-opacity=".22"/><circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="2.6" fill="#2563eb"/></svg>`;
  }

  function renderDualQuotaRingSvg(h5, wk) {
    const p5 = typeof h5 === 'number' ? h5 : 100, pw = typeof wk === 'number' ? wk : 100;
    const c5 = p5 <= 15 ? '#d92d20' : p5 <= 35 ? '#d97706' : '#2f75c3';
    const cw = pw <= 15 ? '#d92d20' : pw <= 35 ? '#d97706' : '#1f883d';
    return `<svg width="14" height="14" viewBox="0 0 16 16" aria-label="额度双环"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="1.8"/><circle cx="8" cy="8" r="6" fill="none" stroke="${c5}" stroke-width="1.8" stroke-dasharray="${Math.round((p5 / 100) * 38)} 38" transform="rotate(-90 8 8)"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-width="1.6"/><circle cx="8" cy="8" r="3.6" fill="none" stroke="${cw}" stroke-width="1.6" stroke-dasharray="${Math.round((pw / 100) * 23)} 23" transform="rotate(-90 8 8)"/></svg>`;
  }

  function findInlineToolbarAnchor() {
    const footers = [...document.querySelectorAll('.agy-composer-footer')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 180 && r.height > 16;
    });
    footers.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    for (const footer of footers) {
      if (footer.querySelector('[data-agy-powertools-root], [class*="pt-ctx"], [class*="pt-speed"], [data-testid*="powertools"]')) return null;
      const modelBtn = footer.querySelector('[data-testid="model-selector-trigger"], button[aria-label^="Select model"]')
        || [...footer.querySelectorAll('button')].find(b => {
          if (b.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)) return false;
          const txt = (b.textContent || '').trim();
          return /(?:Gemini|Claude|GPT|Orchestrator|Sonnet|Opus|Flash|Neon|Carbon)/i.test(txt) && txt.length < 48;
        });
      if (!modelBtn) continue;
      // 沿父链找到首个 display:flex 的横向工具行，与模型选择器块同级并排插入，绝不塞进内层 block 挤成两行
      let anchor = modelBtn;
      while (anchor.parentElement && anchor.parentElement !== footer) {
        const disp = getComputedStyle(anchor.parentElement).display;
        if (disp === 'flex' || disp === 'inline-flex') break;
        anchor = anchor.parentElement;
      }
      if (anchor.parentElement) return { parent: anchor.parentElement, after: anchor };
    }
    return null;
  }

  function resolveTelemetryForConv(convId, state) {
    const sess = convId ? (state?.spotlight?.sessions || []).find(s => s.id === convId) : null;
    const base = sess?.telemetry || null;
    return (activeDetailedCache.id === convId && activeDetailedCache.data) ? Object.assign({}, base || {}, activeDetailedCache.data) : base;
  }

  function fetchSessionDetailed(convId, detailed) {
    if (!convId || activeFetchInFlight === `${convId}:${detailed ? 1 : 0}`) return;
    activeFetchInFlight = `${convId}:${detailed ? 1 : 0}`;
    api.apiFetch(`/api/usage/session?id=${encodeURIComponent(convId)}&detailed=${detailed ? '1' : '0'}`)
      .then(res => {
        if (res && res.ok && res.session) {
          activeDetailedCache = { id: convId, ts: Date.now(), data: res.session };
          renderChip(api.getState(), api.getBoot());
          if (popoverMode && popoverEl) renderPopoverBody(res.session, api.getState()?.quota, api.getBoot());
        }
      })
      .catch(() => {})
      .finally(() => { activeFetchInFlight = ''; });
  }

  function ensureStyles() {
    api.injectStyle(STYLE_ID, `
      .agy-composer-footer:has(#${CHIP_ID}) > :first-child{overflow:hidden}
      #${CHIP_ID}{display:inline-flex;align-items:center;gap:4px;margin-left:2px;flex-shrink:0;white-space:nowrap;font-variant-numeric:tabular-nums}
      .keel-ci-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 7px;border-radius:999px;cursor:pointer;font-size:12.5px;font-weight:500;line-height:1;color:var(--muted-foreground,#64748b);transition:background-color 140ms ease,color 140ms ease,transform 100ms ease}
      .keel-ci-btn:hover,.keel-ci-btn[data-open="true"]{background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:var(--foreground,#0f172a)}
      .keel-ci-btn:active{transform:scale(.96)}
      .keel-ci-speed{color:#16a34a}
      .keel-ci-speed:hover,.keel-ci-speed[data-open="true"]{background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:#15803d}
      .keel-ci-speed.is-mid{color:var(--muted-foreground,#64748b)}
      .dark .keel-ci-speed,html.dark .keel-ci-speed{color:#34d399}
      .dark .keel-ci-speed:hover,.dark .keel-ci-speed[data-open="true"],html.dark .keel-ci-speed:hover,html.dark .keel-ci-speed[data-open="true"]{color:#4ade80}
      @container input-footer (max-width: 480px){
        #${CHIP_ID} [data-keel-trigger="stats"]{width:26px;padding:0;justify-content:center}
        #${CHIP_ID} [data-keel-trigger="stats"] .keel-ci-lbl{display:none}
      }
      @container input-footer (max-width: 390px){
        #${CHIP_ID} [data-keel-trigger="context"]{width:26px;padding:0;justify-content:center}
        #${CHIP_ID} [data-keel-trigger="context"] .keel-ci-lbl{display:none}
      }
      @keyframes keel-cp-in{from{opacity:0;transform:translate3d(0,6px,0) scale(.985)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
      #${POPOVER_ID}{position:fixed;z-index:10040;width:304px;max-height:min(84vh,740px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:12px 14px 13px;border-radius:14px;border:1px solid var(--border,rgba(15,23,42,.12));background:color-mix(in srgb,var(--popover,var(--background,#fff)) 96%,transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);color:var(--popover-foreground,var(--foreground,#111827));box-shadow:0 14px 38px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.06);font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif);font-variant-numeric:tabular-nums;box-sizing:border-box;animation:keel-cp-in 170ms cubic-bezier(.16,1,.3,1)}
      #${POPOVER_ID}::-webkit-scrollbar{width:0;height:0}
      .dark #${POPOVER_ID},html.dark #${POPOVER_ID}{box-shadow:0 18px 46px rgba(0,0,0,.5),0 2px 8px rgba(0,0,0,.3)}
      .keel-cp-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
      .keel-cp-title{font-size:12.5px;font-weight:560;color:var(--muted-foreground,#6b7280)}
      .keel-cp-badge{font-size:11px;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--foreground,#0f172a) 6%,transparent);color:var(--muted-foreground,#6b7280)}
      .keel-cp-link{all:unset;cursor:pointer;font-size:11.5px;font-weight:500;color:var(--primary,#2f75c3);opacity:.88}
      .keel-cp-link:hover{opacity:1;text-decoration:underline}
      .keel-cp-hero{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:9px}
      .keel-cp-hero-val{font-size:15px;font-weight:650;color:var(--foreground,#111827)}
      .keel-cp-hero-cap{font-size:12px;color:var(--muted-foreground,#6b7280)}
      .keel-ctx-bar{display:flex;height:7px;gap:1.5px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);margin-bottom:10px}
      .keel-ctx-seg{height:100%;cursor:pointer;transition:opacity 140ms ease,filter 140ms ease}
      .keel-ctx-seg.is-hi{filter:brightness(1.14)}
      .keel-ctx-seg.is-dim{opacity:.28}
      .keel-ctx-list{display:flex;flex-direction:column;gap:2px}
      .keel-ctx-row{display:flex;align-items:center;gap:8px;padding:4px 6px;margin-inline:-6px;border-radius:7px;font-size:12.5px;transition:background-color 120ms ease,opacity 140ms ease}
      .keel-ctx-row:hover,.keel-ctx-row.is-hi{background:color-mix(in srgb,var(--foreground,#0f172a) 5.5%,transparent)}
      .keel-ctx-row.is-dim{opacity:.42}
      .keel-ctx-sw{width:10px;height:10px;border-radius:2.5px;flex:none}
      .keel-ctx-sw.is-free{box-shadow:inset 0 0 0 1px var(--border,rgba(15,23,42,.18))}
      .keel-ctx-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--foreground,#111827)}
      .keel-ctx-tok{color:var(--muted-foreground,#6b7280);font-size:12px;white-space:nowrap}
      .keel-ctx-pct{min-width:3.4em;text-align:right;font-weight:560;color:var(--foreground,#111827);white-space:nowrap}
      .keel-cache-bar{display:flex;height:6px;gap:2px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);margin-bottom:7px}
      .keel-cache-dot{width:8px;height:8px;border-radius:999px;flex:none}
      .keel-cp-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:23px;font-size:12.5px}
      .keel-cp-k{color:var(--muted-foreground,#6b7280);font-weight:450}
      .keel-cp-v{color:var(--foreground,#111827);font-weight:560;text-align:right}
      .keel-cp-chart-card{margin:7px 0 7px;padding:8px 10px 7px;border-radius:10px;background:color-mix(in srgb,var(--foreground,#0f172a) 3.8%,transparent);border:1px solid color-mix(in srgb,var(--foreground,#0f172a) 6%,transparent)}
      .keel-cp-chart-hd{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--muted-foreground,#6b7280);margin-bottom:5px}
      .keel-cp-spark{display:block;width:100%;height:54px;overflow:visible}
      .keel-cp-empty-chart{height:42px;display:grid;place-items:center;font-size:11.5px;color:var(--muted-foreground,#6b7280)}
      .keel-cp-chart-ft{display:flex;align-items:center;justify-content:space-between;margin-top:5px;font-size:11.5px;color:var(--muted-foreground,#6b7280)}
      .keel-cp-tag{padding:1px 6px;border-radius:5px;font-size:11px;border:1px solid color-mix(in srgb,var(--foreground,#0f172a) 12%,transparent)}
      .keel-cp-more-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:3px 0;cursor:pointer;font-size:13px;font-weight:560;color:var(--foreground,#111827)}
      .keel-cp-more-btn svg{transition:transform 200ms cubic-bezier(.16,1,.3,1);opacity:.65}
      .keel-cp-more-btn[aria-expanded="true"] svg{transform:rotate(90deg)}
      .keel-cp-more-wrap{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows 220ms cubic-bezier(.16,1,.3,1),opacity 180ms ease}
      .keel-cp-more-wrap.is-open{grid-template-rows:1fr;opacity:1}
      .keel-cp-more-in{min-height:0;overflow:hidden}
      .keel-cp-sep{height:1px;background:var(--border,rgba(15,23,42,.08));margin:9px 0 8px}
      .keel-cp-sub-hd{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:560;color:var(--muted-foreground,#6b7280);margin-bottom:5px}
      .keel-cp-sub-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;padding:0 6px;border-radius:999px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:var(--foreground,#111827)}
    `);
  }

  function syncTriggerStates() {
    const chip = document.getElementById(CHIP_ID);
    if (!chip) return;
    chip.querySelectorAll('[data-keel-trigger]').forEach(btn => {
      btn.setAttribute('data-open', String(Boolean(popoverMode) && btn.getAttribute('data-keel-trigger') === popoverMode));
    });
  }

  function closePopover() {
    if (popoverEl) { popoverEl.remove(); popoverEl = null; }
    popoverMode = '';
    syncTriggerStates();
  }

  function renderContextPopoverBody(t) {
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

    const headline = cw.usedPercent != null ? `已使用 ${Number(cw.usedPercent).toFixed(1)}%` : fmtTok(cw.usedTokens);
    const capText = cw.maxTokens ? `${fmtTok(cw.usedTokens)} / ${fmtTok(cw.maxTokens)}` : fmtTok(cw.usedTokens);
    const segsHtml = activeCats.filter(c => (c.percent || 0) > 0 || (c.tokens || 0) > 0).map((c, idx) => {
      const w = cw.maxTokens ? Math.max(0.6, Number(c.percent || 0)) : Math.max(2, (c.tokens / Math.max(1, cw.usedTokens)) * 100);
      return `<span class="keel-ctx-seg" data-ctx-key="${esc(c.key)}" style="width:${w.toFixed(2)}%;background:${ctxColor(c, idx)};" title="${esc(ctxLabel(c.label))} · ${esc(fmtTok(c.tokens))}"></span>`;
    }).join('');
    const rowsHtml = ordered.map((c, idx) => {
      const isFree = c.key === 'free' || c.tone === 'free';
      return `<div class="keel-ctx-row" data-ctx-key="${esc(c.key)}"><span class="keel-ctx-sw${isFree ? ' is-free' : ''}" style="background:${ctxColor(c, idx)};"></span><span class="keel-ctx-name">${esc(ctxLabel(c.label))}</span><span class="keel-ctx-tok">${esc(fmtTok(c.tokens))}</span><span class="keel-ctx-pct">${c.percent == null ? '-' : `${Number(c.percent).toFixed(1)}%`}</span></div>`;
    }).join('');

    const stepIn = Number(cw.inputTokens || 0), stepCache = Number(cw.cacheReadTokens || 0), stepTotal = stepIn + stepCache;
    const cachePct = stepTotal > 0 ? (stepCache / stepTotal) * 100 : 0;
    const newPct = stepTotal > 0 ? Math.max(0, 100 - cachePct) : 0;
    const stepHtml = stepTotal > 0 ? `
      <div class="keel-cp-sep"></div>
      <div class="keel-cache-bar" title="最近一次请求的输入缓存复用占比">
        ${cachePct > 0 ? `<span style="width:${cachePct.toFixed(2)}%;background:var(--primary,#3b82f6);border-radius:999px;"></span>` : ''}
        ${newPct > 0 ? `<span style="width:${newPct.toFixed(2)}%;background:#f59e0b;border-radius:999px;"></span>` : ''}
      </div>
      <div class="keel-ctx-row"><span class="keel-cache-dot" style="background:var(--primary,#3b82f6);"></span><span class="keel-ctx-name">缓存复用上下文</span><span class="keel-ctx-tok">${esc(fmtTok(stepCache))}</span><span class="keel-ctx-pct">${cachePct.toFixed(1)}%</span></div>
      <div class="keel-ctx-row"><span class="keel-cache-dot" style="background:#f59e0b;"></span><span class="keel-ctx-name">本步新增输入</span><span class="keel-ctx-tok">${esc(fmtTok(stepIn))}</span><span class="keel-ctx-pct">${newPct.toFixed(1)}%</span></div>
    ` : '';

    popoverEl.innerHTML = `
      <div class="keel-cp-hd">
        <span class="keel-cp-title">上下文窗口</span>
        ${cw.compactions > 0 ? `<span class="keel-cp-badge">已压缩 ${cw.compactions} 次</span>` : ''}
      </div>
      <div class="keel-cp-hero">
        <span class="keel-cp-hero-val">${esc(headline)}</span>
        <span class="keel-cp-hero-cap">${esc(capText)}</span>
      </div>
      <div class="keel-ctx-bar">${segsHtml}</div>
      <div class="keel-ctx-list">${rowsHtml || '<div class="keel-cp-empty-chart">暂无分类明细</div>'}</div>
      ${stepHtml}
    `;

    // 悬停进度条与分类行双向联动高亮
    const setHi = (key) => {
      popoverEl.querySelectorAll('[data-ctx-key]').forEach(el => {
        const k = el.getAttribute('data-ctx-key');
        el.classList.toggle('is-hi', Boolean(key) && k === key);
        el.classList.toggle('is-dim', Boolean(key) && k !== key);
      });
    };
    popoverEl.querySelectorAll('[data-ctx-key]').forEach(el => {
      el.addEventListener('mouseenter', () => setHi(el.getAttribute('data-ctx-key')));
      el.addEventListener('mouseleave', () => setHi(''));
    });
  }

  function renderStatsPopoverBody(t, quota, boot) {
    const currency = boot?.config?.currency || 'USD';
    const comp = boot?.config?.composer || {};
    const recentTps = Array.isArray(t.recentTps) ? t.recentTps : [];
    const recentAvg = t.recentAvgTps ?? (recentTps.length ? Number((recentTps.reduce((a, b) => a + b, 0) / recentTps.length).toFixed(1)) : t.avgTps);
    const hasSteps = t.turnCount != null && t.stepCount != null;
    const latestOutStr = t.latestOutputTokens > 0 ? `输出 ${fmtTok(t.latestOutputTokens)}` : `总输出 ${fmtTok(t.outputTokens)}`;
    const showMore = comp.turnTiming !== false || comp.subagentSummary !== false;
    const sub = t.subagents;
    const row = (k, v) => `<div class="keel-cp-row"><span class="keel-cp-k">${k}</span><span class="keel-cp-v">${esc(v)}</span></div>`;

    const subHtml = (comp.subagentSummary !== false && sub && sub.count > 0)
      ? `<div class="keel-cp-sep"></div><div class="keel-cp-sub-hd"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/></svg><span>子智能体汇总</span><span class="keel-cp-sub-badge">${sub.count}</span></div>`
        + row('子智能体 Token', fmtTok(sub.totalTokens))
        + row('含子智能体总计', fmtTok(sub.combinedTotalTokens))
        + row('请求 / 工具调用', `${sub.requestCount} / ${sub.toolCallCount}`)
        + row('子智能体缓存命中', sub.cacheHitPercent != null ? `${sub.cacheHitPercent}%` : '--')
        + row('子智能体参考费用', fmtCost(sub.costUsd, currency))
        + row('含子智能体总费用', fmtCost(sub.combinedCostUsd, currency))
      : '';

    popoverEl.innerHTML =
      `<div class="keel-cp-hd"><span class="keel-cp-title" style="color:var(--foreground,#111827);font-weight:600;">会话统计</span><button type="button" class="keel-cp-link" data-keel-open-usage>用量看板</button></div>`
      + row(hasSteps ? '轮次 / 步数' : '请求次数', hasSteps ? `${t.turnCount} / ${t.stepCount}` : `${t.requestCount || 0} 次请求`)
      + row('累计 Token', fmtTok(t.totalTokens))
      + row('API 参考费用', fmtCost(t.costUsd, currency))
      + row('平均速度', fmtTps(t.avgTps))
      + row('峰值速度', fmtTps(t.peakTps))
      + row('最近速度', fmtTps(t.latestTps ?? t.avgTps))
      + `<div class="keel-cp-chart-card"><div class="keel-cp-chart-hd"><span>近期吞吐趋势</span><span>${recentTps.length ? `近 ${recentTps.length} 次 均值 ${esc(fmtTps(recentAvg))}` : '等待样本'}</span></div>${buildSmoothAreaChartSvg(recentTps, recentAvg)}<div class="keel-cp-chart-ft"><span>${esc(latestOutStr)}&nbsp;&nbsp;TTFT ${esc(fmtTtft(t.latestTtftMs ?? t.avgTtftMs))}</span><span class="keel-cp-tag">${t.latestIsStreaming !== false ? '流式' : '非流式'}</span></div></div>`
      + row('缓存命中', t.cacheHitPercent != null ? `${Math.round(t.cacheHitPercent)}%` : '--')
      + (quota?.available ? row('额度剩余 (5h / 周)', `${quota.fiveHourRemaining ?? '-'}% / ${quota.weeklyRemaining ?? '-'}%`) : '')
      + (showMore
        ? `<button type="button" class="keel-cp-more-btn" data-keel-more-toggle aria-expanded="${moreExpanded ? 'true' : 'false'}"><span>更多统计</span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button>`
          + `<div class="keel-cp-more-wrap${moreExpanded ? ' is-open' : ''}" data-keel-more-wrap><div class="keel-cp-more-in"><div class="keel-cp-sep"></div>`
          + row('模型用时', fmtDurationMs(t.modelDurationMs))
          + row('工具用时', fmtDurationMs(t.toolDurationMs))
          + row('首 Token 延迟', fmtTtft(t.avgTtftMs))
          + subHtml + `</div></div>`
        : '');

    popoverEl.querySelector('[data-keel-open-usage]')?.addEventListener('click', () => { closePopover(); api.openSidecarDrawer('/?tab=usage'); });
    const moreBtn = popoverEl.querySelector('[data-keel-more-toggle]');
    const moreWrap = popoverEl.querySelector('[data-keel-more-wrap]');
    if (moreBtn && moreWrap) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moreExpanded = !moreExpanded;
        moreBtn.setAttribute('aria-expanded', String(moreExpanded));
        moreWrap.classList.toggle('is-open', moreExpanded);
      });
    }
  }

  function renderPopoverBody(t, quota, boot) {
    if (!popoverEl || !t) return;
    if (popoverMode === 'context') renderContextPopoverBody(t);
    else renderStatsPopoverBody(t, quota, boot);
  }

  function openOrTogglePopover(mode, triggerEl, t, quota, boot, convId) {
    if (popoverMode === mode && popoverEl) {
      closePopover();
      return;
    }
    if (!popoverEl) {
      popoverEl = document.createElement('div');
      popoverEl.id = POPOVER_ID;
      popoverEl.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      document.body.appendChild(popoverEl);
    }
    popoverMode = mode;
    const rect = triggerEl.getBoundingClientRect();
    const popW = mode === 'context' ? 316 : 296;
    popoverEl.style.width = `${popW}px`;
    const left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left - 16));
    const bottom = Math.max(16, window.innerHeight - rect.top + 10);
    popoverEl.style.left = `${left}px`;
    popoverEl.style.bottom = `${bottom}px`;
    renderPopoverBody(t, quota, boot);
    syncTriggerStates();
    if (convId) fetchSessionDetailed(convId, true);
  }

  function onDocPointerDown(ev) {
    if (!popoverMode || !popoverEl) return;
    if (popoverEl.contains(ev.target)) return;
    const chip = document.getElementById(CHIP_ID);
    if (chip && chip.contains(ev.target)) return;
    closePopover();
  }
  function onDocKeyDown(ev) { if (ev.key === 'Escape' && popoverMode) closePopover(); }

  function renderChip(state, boot) {
    const comp = boot?.config?.composer;
    if (!comp || (!comp.contextRing && !comp.speedStats && !comp.quotaRing)) {
      document.getElementById(CHIP_ID)?.remove();
      closePopover();
      return;
    }
    const convId = findActiveConversationId();
    if (convId !== lastConvId) { lastConvId = convId; closePopover(); }
    const t = resolveTelemetryForConv(convId, state);
    const quota = state?.quota;

    if (convId && (!t || !(Number(t.totalTokens) > 0) || (activeDetailedCache.id !== convId && Date.now() - activeDetailedCache.ts > 6000))) {
      if (Date.now() - activeDetailedCache.ts > 4500 || activeDetailedCache.id !== convId) fetchSessionDetailed(convId, false);
    }
    if (!t || !(Number(t.totalTokens) > 0)) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    const anchor = findInlineToolbarAnchor();
    if (!anchor) { document.getElementById(CHIP_ID)?.remove(); return; }
    ensureStyles();

    let chip = document.getElementById(CHIP_ID);
    if (!chip) {
      chip = document.createElement('span');
      chip.id = CHIP_ID;
      chip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      chip.addEventListener('click', (e) => {
        const trigger = e.target?.closest?.('[data-keel-trigger]');
        if (!trigger) return;
        e.stopPropagation();
        const mode = trigger.getAttribute('data-keel-trigger') || 'stats';
        const curState = api.getState();
        const curBoot = api.getBoot();
        const cid = findActiveConversationId();
        const curTel = resolveTelemetryForConv(cid, curState);
        if (curTel) openOrTogglePopover(mode === 'context' ? 'context' : 'stats', trigger, curTel, curState?.quota, curBoot, cid);
      });
    }
    if (chip.parentElement !== anchor.parent || chip.previousElementSibling !== anchor.after) {
      anchor.after.insertAdjacentElement('afterend', chip);
    }

    const parts = [];
    if (comp.contextRing && typeof t.contextPercent === 'number') {
      const pct = Number(t.contextPercent);
      const pctStr = pct % 1 === 0 ? `${pct}%` : `${pct.toFixed(1)}%`;
      const color = comp.indicatorTone === 'muted' ? 'currentColor' : pct >= 90 ? '#d92d20' : pct >= 75 ? '#d97706' : 'var(--foreground,#374151)';
      const dash = `${((Math.min(100, Math.max(0, pct)) / 100) * 37.7).toFixed(1)} 37.7`;
      parts.push(`<button type="button" class="keel-ci-btn" data-keel-trigger="context" title="上下文窗口 ${pctStr}，点击查看上下文构成拆解"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="1.9"/><circle cx="8" cy="8" r="6" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 8 8)"/></svg>${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${pctStr}</span>`}</button>`);
    }
    const speedVal = (typeof t.latestTps === 'number' && t.latestTps > 0) ? t.latestTps : t.avgTps;
    if (comp.speedStats && typeof speedVal === 'number' && speedVal > 0) {
      const spdText = `${speedVal.toFixed(1)} tok/s`;
      const cls = comp.indicatorTone === 'muted' || speedVal < 40 ? 'keel-ci-btn keel-ci-speed is-mid' : 'keel-ci-btn keel-ci-speed';
      parts.push(`<button type="button" class="${cls}" data-keel-trigger="stats" title="生成速度 ${spdText}，点击查看会话统计与吞吐趋势"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12 16 8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${spdText}</span>`}</button>`);
    }
    if (comp.quotaRing && quota?.available) {
      parts.push(`<button type="button" class="keel-ci-btn" data-keel-trigger="stats" title="账号额度余量">${renderDualQuotaRingSvg(quota.fiveHourRemaining, quota.weeklyRemaining)}${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${quota.fiveHourRemaining ?? quota.weeklyRemaining ?? '-'}%</span>`}</button>`);
    }
    if (!parts.length) { chip.remove(); return; }
    const nextHtml = parts.join('');
    if (chip.dataset.keelHtml !== nextHtml) {
      chip.dataset.keelHtml = nextHtml;
      chip.innerHTML = nextHtml;
      syncTriggerStates();
    }
  }

  function onFastMutate() {
    if (fastMutateTimer) return;
    fastMutateTimer = setTimeout(() => { fastMutateTimer = null; renderChip(api.getState(), api.getBoot()); }, 220);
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

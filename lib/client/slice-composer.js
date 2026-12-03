(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const CHIP_ID = 'agy-keel-composer-chip';
  const POPOVER_ID = 'agy-keel-composer-popover';
  const STYLE_ID = 'agy-keel-composer-css';
  let popoverEl = null;
  let popoverOpen = false;

  function findActiveConversationId() {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '') || location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return m ? m[1] || m[0] : '';
  }

  function fmtTok(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return String(Math.round(v));
  }

  function buildSparkSvg(values) {
    if (!Array.isArray(values) || values.length < 2) return '<div style="font-size:11px;opacity:.6;">暂无近期吞吐样本</div>';
    const w = 236, h = 42;
    const maxV = Math.max(10, ...values);
    const pts = values.map((v, i) => {
      const x = ((i / (values.length - 1)) * w).toFixed(1);
      const y = (h - 4 - (v / maxV) * (h - 8)).toFixed(1);
      return `${x},${y}`;
    }).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;width:100%;height:${h}px;"><polyline fill="none" stroke="var(--primary,#2f75c3)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg>`;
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
    const inputEl = document.querySelector('[data-testid="chat-input"], form textarea, form [contenteditable="true"]');
    const form = inputEl?.closest('form, [class*="composer"]');
    if (!form) return null;

    // 检测到 Powertools 已在同输入框渲染同类指示器时静默退避，避免双份指示器打架
    if (form.querySelector('[data-agy-powertools-root], [class*="pt-ctx"], [class*="pt-speed"], [data-testid*="powertools"]')) {
      return null;
    }

    // 精准定位工具栏内模型选择器按钮，将指标与原生工具按钮排在同一水平行，绝不另起底部空行
    const buttons = [...form.querySelectorAll('button')].filter(b => !b.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`));
    const modelBtn = buttons.find(b => {
      const txt = (b.textContent || '').trim();
      return /(?:Gemini|Claude|GPT|Orchestrator|Sonnet|Opus|Flash|Auto)/i.test(txt) && txt.length < 48;
    });
    if (modelBtn && modelBtn.parentElement) {
      return { parent: modelBtn.parentElement, after: modelBtn };
    }
    return null;
  }

  function togglePopover(anchorRect, session, quota) {
    if (popoverOpen && popoverEl) {
      popoverEl.remove();
      popoverEl = null;
      popoverOpen = false;
      return;
    }
    const t = session?.telemetry || {};
    const totalIn = (t.inputTokens || 0) + (t.cacheReadTokens || 0);
    const totalAll = Math.max(1, totalIn + (t.outputTokens || 0));
    const pNew = Math.round(((t.inputTokens || 0) / totalAll) * 100);
    const pCache = Math.round(((t.cacheReadTokens || 0) / totalAll) * 100);
    const pOut = Math.max(0, 100 - pNew - pCache);

    popoverEl = document.createElement('div');
    popoverEl.id = POPOVER_ID;
    popoverEl.setAttribute('data-agy-ext-root', api.EXT_ROOT);
    popoverEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <strong style="font-size:12px;">上下文与吞吐拆解</strong>
        <button type="button" data-keel-open-usage style="border:0;background:transparent;color:var(--primary,#2f75c3);font-size:11px;cursor:pointer;">完整看板</button>
      </div>
      <div style="font-size:11px;display:flex;justify-content:space-between;opacity:.8;font-variant-numeric:tabular-nums;">
        <span>上下文 ${fmtTok(t.contextUsed)} / ${fmtTok(t.contextWindow)}</span>
        <span>${t.contextPercent ?? 0}%</span>
      </div>
      <div style="display:flex;height:6px;border-radius:99px;overflow:hidden;gap:2px;margin:6px 0;background:rgba(128,128,128,.16);">
        <span style="width:${pCache}%;background:#2f75c3;" title="缓存复用"></span>
        <span style="width:${pNew}%;background:#6d9cd2;" title="新输入"></span>
        <span style="width:${pOut}%;background:#1f883d;" title="输出"></span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;opacity:.75;margin-bottom:8px;font-variant-numeric:tabular-nums;">
        <span>缓存 ${fmtTok(t.cacheReadTokens)}</span>
        <span>新输入 ${fmtTok(t.inputTokens)}</span>
        <span>输出 ${fmtTok(t.outputTokens)}</span>
      </div>
      <div style="font-size:11px;opacity:.75;margin-bottom:4px;display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;">
        <span>近期吞吐折线</span>
        <span>均速 ${t.avgTps ?? '-'} tok/s · 首字 ${t.avgTtftMs ? `${t.avgTtftMs}ms` : '-'}</span>
      </div>
      ${buildSparkSvg(t.recentTps || [])}
      ${quota?.available ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border,rgba(128,128,128,.16));display:flex;justify-content:space-between;font-size:11px;font-variant-numeric:tabular-nums;"><span>5 小时剩余 ${quota.fiveHourRemaining ?? '-'}%</span><span>周限额剩余 ${quota.weeklyRemaining ?? '-'}%</span></div>` : ''}
    `;

    const left = Math.min(window.innerWidth - 280, Math.max(12, anchorRect.left));
    const bottom = Math.max(16, window.innerHeight - anchorRect.top + 8);
    popoverEl.style.cssText = `position:fixed;left:${left}px;bottom:${bottom}px;width:268px;z-index:9999;padding:10px 12px;border-radius:12px;border:1px solid var(--border,rgba(128,128,128,.22));background:color-mix(in srgb, var(--popover,var(--background,#fff)) 96%, transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:var(--foreground,#0a0a0c);box-shadow:0 12px 30px rgba(0,0,0,.16);`;
    popoverEl.querySelector('[data-keel-open-usage]')?.addEventListener('click', () => {
      popoverEl?.remove();
      popoverEl = null;
      popoverOpen = false;
      api.openSidecarDrawer('/?tab=usage');
    });
    document.body.appendChild(popoverEl);
    popoverOpen = true;
  }

  function renderChip(state, boot) {
    const comp = boot?.config?.composer;
    if (!comp || (!comp.contextRing && !comp.speedStats && !comp.quotaRing)) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    const convId = findActiveConversationId();
    const session = convId ? (state?.spotlight?.sessions || []).find(s => s.id === convId) : null;
    const t = session?.telemetry;
    const quota = state?.quota;

    // 暂无真实会话遥测数据时绝不渲染假 0% 空壳
    if (!t || !(Number(t.totalTokens) > 0)) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    const anchor = findInlineToolbarAnchor();
    if (!anchor) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }

    api.injectStyle(STYLE_ID,
      `#${CHIP_ID}{display:inline-flex;align-items:center;gap:8px;height:24px;padding:0 6px;margin-left:4px;border-radius:6px;border:0;background:transparent;color:var(--muted-foreground,#64748b);font-size:12px;font-weight:500;font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background-color 120ms ease,color 120ms ease;}` +
      `#${CHIP_ID}:hover{color:var(--foreground,inherit);background:var(--secondary,rgba(128,128,128,.08));}`
    );

    let chip = document.getElementById(CHIP_ID);
    if (!chip) {
      chip = document.createElement('button');
      chip.id = CHIP_ID;
      chip.type = 'button';
      chip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const curState = api.getState();
        const cid = findActiveConversationId();
        const curSession = cid ? (curState?.spotlight?.sessions || []).find(s => s.id === cid) : null;
        if (curSession) togglePopover(chip.getBoundingClientRect(), curSession, curState?.quota);
      });
    }
    if (chip.parentElement !== anchor.parent) {
      anchor.after.insertAdjacentElement('afterend', chip);
    }

    const parts = [];
    if (comp.contextRing && typeof t.contextPercent === 'number') {
      const pct = t.contextPercent;
      const color = comp.indicatorTone === 'muted' ? 'currentColor' : pct >= 85 ? '#d92d20' : pct >= 65 ? '#d97706' : '#2f75c3';
      const dash = `${Math.round((pct / 100) * 38)} 38`;
      parts.push(`<span style="display:inline-flex;align-items:center;gap:4px;"><svg width="13" height="13" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="2"/><circle cx="8" cy="8" r="6" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="${dash}" transform="rotate(-90 8 8)"/></svg>${comp.compactIcons ? '' : `${pct}%`}</span>`);
    }
    if (comp.speedStats && typeof t.avgTps === 'number' && t.avgTps > 0) {
      const color = comp.indicatorTone === 'muted' ? 'currentColor' : (t.avgTps >= 80 ? '#1f883d' : 'currentColor');
      parts.push(`<span style="color:${color};">${t.avgTps} tok/s</span>`);
    }
    if (comp.quotaRing && quota?.available) {
      const lbl = comp.compactIcons ? '' : ` ${quota.fiveHourRemaining ?? quota.weeklyRemaining ?? '-'}%`;
      parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;">${renderDualQuotaRingSvg(quota.fiveHourRemaining, quota.weeklyRemaining)}${lbl}</span>`);
    }
    if (!parts.length) {
      chip.remove();
      return;
    }
    chip.innerHTML = parts.join('');
  }

  api.registerSlice('composer', {
    init(_api, boot, state) { renderChip(state, boot); },
    onState(state, boot) { renderChip(state, boot); },
    onTick(state, boot) { renderChip(state, boot); },
    dispose() {
      popoverEl?.remove();
      popoverEl = null;
      popoverOpen = false;
      document.getElementById(CHIP_ID)?.remove();
      api.injectStyle(STYLE_ID, '');
    }
  });
})();

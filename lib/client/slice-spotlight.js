(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const STYLE_ID = 'agy-keel-spotlight-css';
  const DOCK_ID = 'agy-keel-active-dock';
  const CARD_ID = 'agy-keel-hover-card';
  let dockCollapsed = false;
  let hoverCardEl = null;

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtTok(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return String(Math.round(v));
  }

  // 严格遵守 Satin 规范：默认采用纯净柔和底色胶囊与 6px 状态圆点，零左侧竖条！
  function buildSpotlightCss(styleMode) {
    const runningBg = styleMode === 'aurora'
      ? 'linear-gradient(90deg, rgba(47,117,195,.14), rgba(47,117,195,.04))'
      : styleMode === 'subtle'
        ? 'rgba(47,117,195,.07)'
        : 'rgba(47,117,195,.11)';
    const waitingBg = styleMode === 'aurora'
      ? 'linear-gradient(90deg, rgba(217,119,6,.16), rgba(217,119,6,.04))'
      : 'rgba(217,119,6,.11)';
    const doneBg = 'rgba(16,185,129,.10)';

    return `
      [data-keel-status="running"] { background: ${runningBg} !important; border-radius: 8px; transition: background-color .16s ease; }
      [data-keel-status="waiting"] { background: ${waitingBg} !important; border-radius: 8px; transition: background-color .16s ease; }
      [data-keel-status="completed"] { background: ${doneBg} !important; border-radius: 8px; transition: background-color .16s ease; }
      .keel-sp-pill { display:inline-flex; align-items:center; gap:5px; font-size:11px; font-variant-numeric:tabular-nums; padding:1px 6px; border-radius:99px; margin-left:auto; flex-shrink:0; font-weight:500; }
      .keel-sp-pill[data-s="running"] { color:#2F75C3; background:rgba(47,117,195,.12); }
      .keel-sp-pill[data-s="waiting"] { color:#D97706; background:rgba(217,119,6,.14); }
      .keel-sp-pill[data-s="completed"] { color:#059669; background:rgba(16,185,129,.12); }
      .keel-sp-dot { width:6px; height:6px; border-radius:99px; flex-shrink:0; }
      #${DOCK_ID} { margin:6px 8px 8px; border-radius:10px; border:1px solid var(--border,rgba(128,128,128,.18)); background:var(--sidebar,transparent); padding:6px 8px; }
      #${DOCK_ID} .keel-dock-head { display:flex; align-items:center; justify-content:space-between; cursor:pointer; font-size:11px; font-weight:600; color:var(--muted-foreground,#64748b); user-select:none; }
      #${DOCK_ID} .keel-dock-list { margin-top:6px; display:flex; flex-direction:column; gap:3px; }
      #${DOCK_ID} .keel-dock-row { display:flex; align-items:center; gap:7px; padding:5px 7px; border-radius:7px; cursor:pointer; font-size:12px; color:var(--foreground,inherit); }
      #${DOCK_ID} .keel-dock-row:hover { background:var(--accent,rgba(128,128,128,.1)); }
      #${CARD_ID} { position:fixed; z-index:9999; width:264px; border-radius:10px; padding:10px 12px; border:1px solid var(--border,rgba(128,128,128,.22)); background:var(--popover,var(--background,#fff)); color:var(--foreground,#0f172a); box-shadow:0 10px 28px rgba(0,0,0,.16); pointer-events:none; font-size:12px; }
      #${CARD_ID} .keel-hc-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:6px; }
      #${CARD_ID} .keel-hc-k { font-size:10px; color:var(--muted-foreground,#64748b); }
      #${CARD_ID} .keel-hc-v { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; margin-top:1px; }
      #${CARD_ID} .keel-hc-foot { margin-top:8px; padding-top:6px; border-top:1px solid var(--border,rgba(128,128,128,.16)); font-size:11px; color:var(--muted-foreground,#64748b); display:flex; justify-content:space-between; font-variant-numeric:tabular-nums; }
    `;
  }

  function showHoverCard(session, rect) {
    if (!api.getBoot()?.config?.spotlight?.showHoverCard) return;
    if (!hoverCardEl) {
      hoverCardEl = document.createElement('div');
      hoverCardEl.id = CARD_ID;
      hoverCardEl.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      document.body.appendChild(hoverCardEl);
    }
    const t = session.telemetry || {};
    const costStr = typeof t.costUsd === 'number' ? `$${t.costUsd.toFixed(t.costUsd < 0.01 ? 4 : 2)}` : '-';
    const cacheStr = typeof t.cacheHitPercent === 'number' ? `${t.cacheHitPercent}%` : '-';
    const speedStr = typeof t.avgTps === 'number' ? `${t.avgTps} tok/s` : '-';
    const statusText = session.status === 'waiting' ? '等待确认' : session.status === 'running' ? '执行中' : '刚完成';
    hoverCardEl.innerHTML = `
      <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${String(session.title || '').replace(/</g, '&lt;')}</div>
      <div class="keel-hc-grid">
        <div><div class="keel-hc-k">总 Token</div><div class="keel-hc-v">${fmtTok(t.totalTokens)}</div></div>
        <div><div class="keel-hc-k">缓存命中率</div><div class="keel-hc-v">${cacheStr}</div></div>
        <div><div class="keel-hc-k">预估费用</div><div class="keel-hc-v">${costStr}</div></div>
        <div><div class="keel-hc-k">平均速度</div><div class="keel-hc-v">${speedStr}</div></div>
      </div>
      <div class="keel-hc-foot"><span>${statusText}</span><span>${fmtClock(session.elapsedSec)}</span></div>
    `;
    const top = Math.min(window.innerHeight - 150, Math.max(12, rect.top));
    const left = Math.min(window.innerWidth - 276, rect.right + 10);
    hoverCardEl.style.top = `${top}px`;
    hoverCardEl.style.left = `${left}px`;
    hoverCardEl.style.display = 'block';
  }

  function hideHoverCard() {
    if (hoverCardEl) hoverCardEl.style.display = 'none';
  }

  function renderActiveDock(state, boot) {
    if (!boot?.config?.spotlight?.showActiveDock) {
      document.getElementById(DOCK_ID)?.remove();
      return;
    }
    const sessions = (state?.spotlight?.sessions || []).filter(s => s.status === 'waiting' || s.status === 'running' || s.status === 'completed');
    const existing = document.getElementById(DOCK_ID);
    if (sessions.length === 0) {
      existing?.remove();
      return;
    }
    const nav = document.querySelector('aside nav, aside [role="navigation"], aside');
    if (!nav) return;

    const dock = existing || document.createElement('div');
    if (!existing) {
      dock.id = DOCK_ID;
      dock.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      nav.prepend(dock);
    }

    const dotColor = s => (s === 'waiting' ? '#D97706' : s === 'running' ? '#2F75C3' : '#059669');
    dock.innerHTML = `
      <div class="keel-dock-head" data-keel-dock-toggle>
        <span>活跃会话 (${sessions.length})</span>
        <span>${dockCollapsed ? '展开' : '收起'}</span>
      </div>
      ${dockCollapsed ? '' : `<div class="keel-dock-list">${sessions.slice(0, 8).map(s => `
        <div class="keel-dock-row" data-keel-jump="${s.id}">
          <span class="keel-sp-dot" style="background:${dotColor(s.status)};"></span>
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${String(s.title || '').replace(/</g, '&lt;')}</span>
          <span style="font-size:11px;opacity:.72;font-variant-numeric:tabular-nums;">${s.status === 'completed' ? '✓ ' : ''}${fmtClock(s.elapsedSec)}</span>
        </div>
      `).join('')}</div>`}
    `;

    dock.querySelector('[data-keel-dock-toggle]')?.addEventListener('click', () => {
      dockCollapsed = !dockCollapsed;
      renderActiveDock(state, boot);
    });

    dock.querySelectorAll('[data-keel-jump]').forEach(row => {
      const id = row.getAttribute('data-keel-jump');
      const session = sessions.find(x => x.id === id);
      row.addEventListener('click', () => {
        const nativeLink = document.querySelector(`a[href*="${id}"], [data-conversation-id="${id}"]`);
        if (nativeLink) nativeLink.click();
      });
      row.addEventListener('mouseenter', () => session && showHoverCard(session, row.getBoundingClientRect()));
      row.addEventListener('mouseleave', hideHoverCard);
    });
  }

  function highlightNativeRows(state, boot) {
    const sessions = state?.spotlight?.sessions || [];
    const byId = new Map(sessions.map(s => [s.id, s]));
    const rows = document.querySelectorAll('aside a[href], aside [data-conversation-id]');
    for (const row of rows) {
      const href = row.getAttribute('href') || row.getAttribute('data-conversation-id') || '';
      let matched = null;
      for (const [id, s] of byId) {
        if (href.includes(id)) { matched = s; break; }
      }
      if (!matched || matched.status === 'idle') {
        row.removeAttribute('data-keel-status');
        row.querySelector('.keel-sp-pill')?.remove();
        continue;
      }
      row.setAttribute('data-keel-status', matched.status);
      if (boot?.config?.spotlight?.showElapsedClock) {
        let pill = row.querySelector('.keel-sp-pill');
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'keel-sp-pill';
          pill.setAttribute('data-agy-ext-root', api.EXT_ROOT);
          row.appendChild(pill);
        }
        pill.setAttribute('data-s', matched.status);
        const prefix = matched.status === 'completed' ? '✓ ' : matched.status === 'waiting' ? '⏸ ' : '';
        pill.textContent = `${prefix}${fmtClock(matched.elapsedSec)}`;
      }
    }
  }

  api.registerSlice('spotlight', {
    init(_api, boot, state) {
      api.injectStyle(STYLE_ID, buildSpotlightCss(boot?.config?.spotlight?.highlightStyle || 'pill'));
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
    },
    onState(state, boot) {
      api.injectStyle(STYLE_ID, buildSpotlightCss(boot?.config?.spotlight?.highlightStyle || 'pill'));
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
    },
    onTick(state, boot) {
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
    },
    dispose() {
      hideHoverCard();
      hoverCardEl?.remove();
      hoverCardEl = null;
      document.getElementById(DOCK_ID)?.remove();
      api.injectStyle(STYLE_ID, '');
    }
  });
})();

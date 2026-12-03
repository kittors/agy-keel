(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const STYLE_ID = 'agy-keel-spotlight-css';
  const DOCK_ID = 'agy-keel-active-dock';
  const DOCK_POPOVER_ID = 'agy-keel-dock-popover';
  const CARD_ID = 'agy-keel-hover-card';
  const EXT_ATTR = 'data-agy-ext-root';

  let dockCollapsed = false;
  let hoverCardEl = null;
  let dockPopoverEl = null;
  let hideTimer = null;
  let dockHideTimer = null;
  let opaqueBase = '';
  let lastBaseCheckMs = 0;
  let localTickTimer = null;
  const acknowledgedCompleted = new Set();

  function extractConvId(hrefOrStr) {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(String(hrefOrStr || ''));
    return m ? m[1] : '';
  }

  function currentConvId() {
    return extractConvId(location.pathname || '');
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtTok(n, unit) {
    const v = Number(n) || 0;
    if (unit === 'zh') {
      if (v >= 1e8) return `${(v / 1e8).toFixed(2)} 亿`;
      if (v >= 1e4) return `${(v / 1e4).toFixed(1)} 万`;
      return String(Math.round(v));
    }
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return String(Math.round(v));
  }

  function fmtCost(usd, currency) {
    if (typeof usd !== 'number' || !Number.isFinite(usd)) return '-';
    const isCny = currency === 'CNY';
    const val = isCny ? usd * 7.22 : usd;
    const sym = isCny ? '¥' : '$';
    if (val === 0) return `${sym}0.00`;
    if (val < 0.01) return `${sym}${val.toFixed(4)}`;
    return `${sym}${val.toFixed(2)}`;
  }

  function resolveOpaqueSidebarBase(sampleRow) {
    const now = Date.now();
    if (opaqueBase && now - lastBaseCheckMs < 6000) return opaqueBase;
    lastBaseCheckMs = now;
    let cur = sampleRow?.parentElement || document.querySelector('[data-testid="sidebar"], aside, nav') || document.body;
    while (cur && cur !== document) {
      try {
        const bg = getComputedStyle(cur).backgroundColor;
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (m && (m[4] === undefined || Number(m[4]) >= 0.92)) {
          opaqueBase = `rgb(${m[1]}, ${m[2]}, ${m[3]})`;
          return opaqueBase;
        }
      } catch {}
      cur = cur.parentElement;
    }
    opaqueBase = document.documentElement.classList.contains('dark') ? 'rgb(23, 25, 30)' : 'rgb(248, 249, 250)';
    return opaqueBase;
  }

  // 严格遵循 Satin 零左侧竖条规范 + 压制原生相对时间防双时间戳 + Hover 自动避让原生按钮 + 同步抑制竞品重叠浮卡
  function buildSpotlightCss(styleMode, baseRgb) {
    const base = baseRgb || 'var(--sidebar, #f8f9fa)';
    const runBg = styleMode === 'aurora'
      ? `linear-gradient(90deg, color-mix(in srgb, #2f75c3 15%, ${base}), color-mix(in srgb, #2f75c3 4%, ${base}))`
      : styleMode === 'subtle'
        ? `color-mix(in srgb, #2f75c3 7%, ${base})`
        : `color-mix(in srgb, #2f75c3 11%, ${base})`;
    const waitBg = styleMode === 'aurora'
      ? `linear-gradient(90deg, color-mix(in srgb, #d97706 16%, ${base}), color-mix(in srgb, #d97706 4%, ${base}))`
      : `color-mix(in srgb, #d97706 11%, ${base})`;
    const doneBg = `color-mix(in srgb, #10b981 10%, ${base})`;

    return `
      [data-keel-status="running"] { background: ${runBg} !important; --sidebar: ${base}; --sidebar-muted: ${base}; border-radius: 8px; transition: background-color 140ms cubic-bezier(0,0,.58,1); }
      [data-keel-status="waiting"] { background: ${waitBg} !important; --sidebar: ${base}; --sidebar-muted: ${base}; border-radius: 8px; transition: background-color 140ms cubic-bezier(0,0,.58,1); }
      [data-keel-status="completed"] { background: ${doneBg} !important; --sidebar: ${base}; --sidebar-muted: ${base}; border-radius: 8px; transition: background-color 140ms cubic-bezier(0,0,.58,1); }
      [data-keel-status] [data-keel-muted-age="1"] { opacity: 0 !important; width: 0 !important; overflow: hidden !important; margin: 0 !important; padding: 0 !important; }
      body[data-keel-card-open="1"] .pt-run-hover-card,
      body[data-keel-card-open="1"] [data-testid="agy-sidebar-hover-card"] { display: none !important; }
      .keel-sp-pill { display:inline-flex; align-items:center; gap:4px; font-size:11px; font-variant-numeric:tabular-nums; padding:1px 6px; border-radius:9999px; margin-left:auto; flex-shrink:0; white-space:nowrap; font-weight:500; transition:opacity 120ms cubic-bezier(0,0,.58,1); }
      .keel-sp-pill[data-s="running"] { color:#2f75c3; background:rgba(47,117,195,.12); }
      .keel-sp-pill[data-s="waiting"] { color:#b25000; background:rgba(217,119,6,.14); }
      .keel-sp-pill[data-s="completed"] { color:#1f883d; background:rgba(16,185,129,.12); }
      .dark .keel-sp-pill[data-s="running"] { color:#7ab4f5; background:rgba(88,155,230,.18); }
      .dark .keel-sp-pill[data-s="waiting"] { color:#fbbf24; background:rgba(251,191,36,.16); }
      .dark .keel-sp-pill[data-s="completed"] { color:#34d399; background:rgba(52,211,153,.16); }
      .agy-sidebar-row:hover .keel-sp-pill,
      .agy-sidebar-row:focus-within .keel-sp-pill,
      [data-keel-status]:hover .keel-sp-pill { opacity: 0 !important; pointer-events: none; }
      .keel-sp-dot { width:6px; height:6px; border-radius:9999px; flex-shrink:0; }
      #${DOCK_ID} { margin:6px 8px 8px; border-radius:10px; border:1px solid var(--border,rgba(128,128,128,.16)); background:var(--sidebar,transparent); padding:4px 6px; }
      #${DOCK_ID} .keel-dock-head { display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 6px; border-radius:7px; cursor:pointer; font-size:12px; font-weight:500; color:var(--muted-foreground,#64748b); user-select:none; }
      #${DOCK_ID} .keel-dock-head:hover { background:var(--sidebar-muted,rgba(128,128,128,.08)); color:var(--foreground,inherit); }
      #${DOCK_ID} .keel-dock-body { display:grid; grid-template-rows:1fr; transition:grid-template-rows 180ms cubic-bezier(.22,1,.36,1); }
      #${DOCK_ID}[data-collapsed="1"] .keel-dock-body { grid-template-rows:0fr; }
      #${DOCK_ID} .keel-dock-inner { overflow:hidden; }
      #${DOCK_ID} .keel-dock-list { margin:2px 0 2px 8px; padding-left:8px; display:flex; flex-direction:column; gap:2px; border-inline-start:1px solid var(--border,rgba(128,128,128,.16)); }
      #${DOCK_ID} .keel-dock-row, #${DOCK_POPOVER_ID} .keel-dock-row { display:flex; align-items:center; gap:6px; height:28px; padding:0 6px; border-radius:6px; cursor:pointer; font-size:12px; color:var(--foreground,inherit); }
      #${DOCK_ID} .keel-dock-row:hover, #${DOCK_POPOVER_ID} .keel-dock-row:hover { background:var(--sidebar-muted,rgba(128,128,128,.1)); }
      #${DOCK_POPOVER_ID} { position:fixed; z-index:9998; width:268px; border-radius:10px; padding:6px; border:1px solid var(--border,rgba(128,128,128,.22)); background:var(--popover,var(--background,#fff)); color:var(--foreground,#0a0a0c); box-shadow:0 12px 30px rgba(0,0,0,.18); }
      #${CARD_ID} { position:fixed; z-index:9999; width:276px; border-radius:10px; padding:10px 12px; border:1px solid var(--border,rgba(128,128,128,.22)); background:var(--popover,var(--background,#fff)); color:var(--foreground,#0a0a0c); box-shadow:0 12px 30px rgba(0,0,0,.18); pointer-events:none; font-size:12px; }
      #${CARD_ID} .keel-hc-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px; }
      #${CARD_ID} .keel-hc-k { font-size:10px; color:var(--muted-foreground,#64748b); }
      #${CARD_ID} .keel-hc-v { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; margin-top:1px; }
      #${CARD_ID} .keel-hc-sub { font-size:10px; color:var(--muted-foreground,#64748b); font-variant-numeric:tabular-nums; }
      #${CARD_ID} .keel-hc-foot { margin-top:8px; padding-top:6px; border-top:1px solid var(--border,rgba(128,128,128,.16)); font-size:11px; color:var(--muted-foreground,#64748b); display:flex; justify-content:space-between; font-variant-numeric:tabular-nums; }
    `;
  }

  function navigateToConversation(id) {
    if (!id) return;
    acknowledgedCompleted.add(id);
    api.apiFetch('/api/spotlight/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    hideDockPopover(true);
    hideHoverCard(true);
    for (const link of document.querySelectorAll('a[href^="/c/"]')) {
      if (link.closest(`[${EXT_ATTR}="${api.EXT_ROOT}"]`)) continue;
      if (extractConvId(link.getAttribute('href')) === id) {
        link.click();
        return;
      }
    }
    const { router } = api.getHostHandles?.() || {};
    if (router?.navigate) {
      try { router.navigate({ to: `/c/${encodeURIComponent(id)}` }); return; } catch {}
    }
    try {
      history.pushState({}, '', `/c/${encodeURIComponent(id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {}
  }

  api.navigateToConversation = navigateToConversation;

  function computeLiveElapsed(session, updatedAtMs) {
    const base = Number(session.elapsedSec) || 0;
    if (session.status !== 'running' || !updatedAtMs) return base;
    const delta = Math.max(0, Math.floor((Date.now() - updatedAtMs) / 1000));
    return base + Math.min(delta, 30);
  }

  function renderHoverCardContent(session) {
    const boot = api.getBoot();
    const t = session.telemetry || {};
    const unit = boot?.config?.tokenUnit || 'compact';
    const currency = boot?.config?.currency || 'USD';
    const cacheStr = typeof t.cacheHitPercent === 'number' ? `${t.cacheHitPercent}%` : '-';
    const speedStr = typeof t.avgTps === 'number' ? `${t.avgTps} tok/s` : '-';
    const ttftStr = typeof t.avgTtftMs === 'number' ? `首字 ${t.avgTtftMs < 1000 ? `${t.avgTtftMs}ms` : `${(t.avgTtftMs / 1000).toFixed(1)}s`}` : (session.stage || '');
    const statusText = session.status === 'waiting' ? '等待确认（计时暂停）' : session.status === 'running' ? '已执行' : session.status === 'completed' ? '刚完成' : '上轮耗时';
    const liveElapsed = computeLiveElapsed(session, api.getState()?.spotlight?.updatedAtMs);
    const showDur = boot?.config?.spotlight?.showHoverDuration !== false;

    return `
      <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${String(session.title || '').replace(/</g, '&lt;')}</div>
      <div class="keel-hc-grid">
        <div><div class="keel-hc-k">总 Token</div><div class="keel-hc-v">${fmtTok(t.totalTokens, unit)}</div><div class="keel-hc-sub">新 ${fmtTok(t.inputTokens, unit)} / 出 ${fmtTok(t.outputTokens, unit)}</div></div>
        <div><div class="keel-hc-k">缓存命中率</div><div class="keel-hc-v">${cacheStr}</div><div class="keel-hc-sub">命中 ${fmtTok(t.cacheReadTokens, unit)}</div></div>
        <div><div class="keel-hc-k">参考费用</div><div class="keel-hc-v">${fmtCost(t.costUsd, currency)}</div><div class="keel-hc-sub">${String(t.modelName || session.model || '').slice(0, 18)}</div></div>
        <div><div class="keel-hc-k">平均速度</div><div class="keel-hc-v">${speedStr}</div><div class="keel-hc-sub">${String(ttftStr).replace(/</g, '&lt;')}</div></div>
      </div>
      ${showDur ? `<div class="keel-hc-foot"><span>${statusText}</span><span>${fmtClock(liveElapsed)}</span></div>` : ''}
    `;
  }

  function showHoverCard(session, rect) {
    if (!api.getBoot()?.config?.spotlight?.showHoverCard) return;
    clearTimeout(hideTimer);
    if (!hoverCardEl) {
      hoverCardEl = document.createElement('div');
      hoverCardEl.id = CARD_ID;
      hoverCardEl.setAttribute(EXT_ATTR, api.EXT_ROOT);
      document.body.appendChild(hoverCardEl);
    }
    document.body.setAttribute('data-keel-card-open', '1');
    hoverCardEl.innerHTML = renderHoverCardContent(session);
    const top = Math.min(window.innerHeight - 178, Math.max(12, rect.top));
    const left = Math.min(window.innerWidth - 288, rect.right + 10);
    hoverCardEl.style.top = `${top}px`;
    hoverCardEl.style.left = `${left}px`;
    hoverCardEl.style.display = 'block';

    // 若历史会话尚未预热遥测数据，按需请求优先拉取并无缝更新卡片
    if (!session.telemetry || session.telemetry.source !== 'sqlite') {
      api.apiFetch('/api/spotlight/priority', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: session.id })
      }).then(res => {
        if (res?.telemetry && hoverCardEl && hoverCardEl.style.display === 'block') {
          hoverCardEl.innerHTML = renderHoverCardContent({ ...session, telemetry: res.telemetry });
        }
      });
    }
  }

  function hideHoverCard(immediate = false) {
    clearTimeout(hideTimer);
    const close = () => {
      if (hoverCardEl) hoverCardEl.style.display = 'none';
      document.body.removeAttribute('data-keel-card-open');
    };
    if (immediate) close();
    else hideTimer = setTimeout(close, 90);
  }

  function showDockPopover(sessions, rect, updatedAtMs) {
    if (!api.getBoot()?.config?.spotlight?.showDockPopover || !dockCollapsed) return;
    clearTimeout(dockHideTimer);
    if (!dockPopoverEl) {
      dockPopoverEl = document.createElement('div');
      dockPopoverEl.id = DOCK_POPOVER_ID;
      dockPopoverEl.setAttribute(EXT_ATTR, api.EXT_ROOT);
      dockPopoverEl.addEventListener('mouseenter', () => clearTimeout(dockHideTimer));
      dockPopoverEl.addEventListener('mouseleave', () => hideDockPopover(false));
      document.body.appendChild(dockPopoverEl);
    }
    const dotColor = s => (s === 'waiting' ? '#d97706' : s === 'running' ? '#2f75c3' : '#1f883d');
    dockPopoverEl.innerHTML = sessions.slice(0, 8).map(s => `
      <div class="keel-dock-row" data-keel-pop-jump="${s.id}">
        <span class="keel-sp-dot" style="background:${dotColor(s.status)};"></span>
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${String(s.title || '').replace(/</g, '&lt;')}</span>
        <span style="font-size:11px;opacity:.75;font-variant-numeric:tabular-nums;white-space:nowrap;">${s.status === 'completed' ? '✓ ' : ''}${fmtClock(computeLiveElapsed(s, updatedAtMs))}</span>
      </div>`).join('');
    dockPopoverEl.querySelectorAll('[data-keel-pop-jump]').forEach(row => {
      row.addEventListener('click', () => navigateToConversation(row.getAttribute('data-keel-pop-jump')));
    });
    dockPopoverEl.style.top = `${Math.min(window.innerHeight - 240, Math.max(12, rect.top))}px`;
    dockPopoverEl.style.left = `${Math.min(window.innerWidth - 280, rect.right + 8)}px`;
    dockPopoverEl.style.display = 'block';
  }

  function hideDockPopover(immediate = false) {
    clearTimeout(dockHideTimer);
    if (immediate) {
      if (dockPopoverEl) dockPopoverEl.style.display = 'none';
      return;
    }
    dockHideTimer = setTimeout(() => { if (dockPopoverEl) dockPopoverEl.style.display = 'none'; }, 140);
  }

  function findDockAnchor() {
    const customLink = document.querySelector('a[href="/customizations"]');
    if (customLink?.parentElement) return { mode: 'after', node: customLink };
    const sidebar = document.querySelector('[data-testid="sidebar"], aside nav, aside');
    return sidebar ? { mode: 'prepend', node: sidebar } : null;
  }

  function renderActiveDock(state, boot) {
    if (!boot?.config?.spotlight?.showActiveDock) {
      document.getElementById(DOCK_ID)?.remove();
      hideDockPopover(true);
      return;
    }
    const curId = currentConvId();
    if (curId && !acknowledgedCompleted.has(curId)) {
      acknowledgedCompleted.add(curId);
    }
    const showCompleted = boot?.config?.spotlight?.showCompletedBadge !== false;
    const sessions = (state?.spotlight?.sessions || []).filter(s => {
      if (s.status === 'waiting' || s.status === 'running') return true;
      return showCompleted && s.status === 'completed' && !acknowledgedCompleted.has(s.id);
    });

    const existing = document.getElementById(DOCK_ID);
    if (sessions.length === 0) {
      existing?.remove();
      hideDockPopover(true);
      return;
    }

    let dock = existing;
    if (!dock) {
      const anchor = findDockAnchor();
      if (!anchor) return;
      dock = document.createElement('div');
      dock.id = DOCK_ID;
      dock.setAttribute(EXT_ATTR, api.EXT_ROOT);
      if (anchor.mode === 'after') anchor.node.insertAdjacentElement('afterend', dock);
      else anchor.node.prepend(dock);
    }

    dock.setAttribute('data-collapsed', dockCollapsed ? '1' : '0');
    const updatedAtMs = state?.spotlight?.updatedAtMs || Date.now();
    const dotColor = s => (s === 'waiting' ? '#d97706' : s === 'running' ? '#2f75c3' : '#1f883d');
    dock.innerHTML = `
      <div class="keel-dock-head" data-keel-dock-toggle>
        <span style="display:inline-flex;align-items:center;gap:6px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12"/></svg>活跃会话 (${sessions.length})</span>
        <span style="font-size:11px;opacity:.75;">${dockCollapsed ? '展开' : '收起'}</span>
      </div>
      <div class="keel-dock-body"><div class="keel-dock-inner"><div class="keel-dock-list">${sessions.slice(0, 8).map(s => `
        <div class="keel-dock-row" data-keel-jump="${s.id}" data-keel-clock="${s.id}">
          <span class="keel-sp-dot" style="background:${dotColor(s.status)};"></span>
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${String(s.title || '').replace(/</g, '&lt;')}</span>
          <span class="keel-dock-time" style="font-size:11px;opacity:.76;font-variant-numeric:tabular-nums;white-space:nowrap;">${s.status === 'completed' ? '✓ ' : ''}${fmtClock(computeLiveElapsed(s, updatedAtMs))}</span>
        </div>`).join('')}</div></div></div>
    `;

    const head = dock.querySelector('[data-keel-dock-toggle]');
    head?.addEventListener('click', () => {
      dockCollapsed = !dockCollapsed;
      hideDockPopover(true);
      renderActiveDock(state, boot);
    });
    head?.addEventListener('mouseenter', () => {
      if (dockCollapsed) showDockPopover(sessions, head.getBoundingClientRect(), updatedAtMs);
    });
    head?.addEventListener('mouseleave', () => hideDockPopover(false));

    dock.querySelectorAll('[data-keel-jump]').forEach(row => {
      const id = row.getAttribute('data-keel-jump');
      const session = sessions.find(x => x.id === id);
      row.addEventListener('click', () => navigateToConversation(id));
      row.addEventListener('mouseenter', () => session && showHoverCard(session, row.getBoundingClientRect()));
      row.addEventListener('mouseleave', () => hideHoverCard(false));
    });
  }

  function muteNativeRelativeAge(row) {
    const spans = row.querySelectorAll('span, time');
    for (const el of spans) {
      if (el.closest(`[${EXT_ATTR}="${api.EXT_ROOT}"]`)) continue;
      const txt = (el.textContent || '').trim();
      if (/^(?:\d+[smhdw]|just now|刚刚|\d+分钟前|\d+小时前)$/i.test(txt)) {
        el.setAttribute('data-keel-muted-age', '1');
      }
    }
  }

  function findSidebarRows() {
    const rows = new Set();
    for (const el of document.querySelectorAll('.agy-sidebar-row')) {
      if (!el.closest(`[${EXT_ATTR}="${api.EXT_ROOT}"]`)) rows.add(el);
    }
    for (const link of document.querySelectorAll('a[href^="/c/"]')) {
      if (link.closest(`[${EXT_ATTR}="${api.EXT_ROOT}"]`)) continue;
      rows.add(link.closest('.agy-sidebar-row, li, [role="listitem"]') || link);
    }
    return [...rows];
  }

  function highlightNativeRows(state, boot) {
    const sessions = state?.spotlight?.sessions || [];
    const updatedAtMs = state?.spotlight?.updatedAtMs || Date.now();
    const byId = new Map(sessions.map(s => [s.id, s]));
    const showCompleted = boot?.config?.spotlight?.showCompletedBadge !== false;
    const rows = findSidebarRows();
    if (rows.length > 0) {
      api.injectStyle(STYLE_ID, buildSpotlightCss(boot?.config?.spotlight?.highlightStyle || 'pill', resolveOpaqueSidebarBase(rows[0])));
    }

    for (const row of rows) {
      const link = row.matches('a[href^="/c/"]') ? row : row.querySelector('a[href^="/c/"]');
      const id = extractConvId(link?.getAttribute('href') || row.getAttribute('data-conversation-id') || '');
      const matched = id ? byId.get(id) : null;

      if (id && !row.dataset.keelHoverBound) {
        row.dataset.keelHoverBound = '1';
        row.addEventListener('mouseenter', () => {
          const cur = (api.getState()?.spotlight?.sessions || []).find(s => s.id === id);
          if (cur) showHoverCard(cur, row.getBoundingClientRect());
        });
        row.addEventListener('mouseleave', () => hideHoverCard(false));
      }

      const activeStatus = matched && (
        matched.status === 'running'
        || matched.status === 'waiting'
        || (showCompleted && matched.status === 'completed' && !acknowledgedCompleted.has(id))
      );

      if (!activeStatus) {
        row.removeAttribute('data-keel-status');
        row.querySelector('.keel-sp-pill')?.remove();
        row.querySelectorAll('[data-keel-muted-age="1"]').forEach(el => el.removeAttribute('data-keel-muted-age'));
        continue;
      }

      row.setAttribute('data-keel-status', matched.status);
      if (boot?.config?.spotlight?.showElapsedClock) {
        muteNativeRelativeAge(row);
        let pill = row.querySelector('.keel-sp-pill');
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'keel-sp-pill';
          pill.setAttribute(EXT_ATTR, api.EXT_ROOT);
          row.appendChild(pill);
        }
        pill.setAttribute('data-s', matched.status);
        pill.setAttribute('data-keel-row-clock', id);
        const prefix = matched.status === 'completed' ? '✓ ' : matched.status === 'waiting' ? '⏸ ' : '';
        pill.textContent = `${prefix}${fmtClock(computeLiveElapsed(matched, updatedAtMs))}`;
      }
    }
  }

  function startLocalSecondClock() {
    if (localTickTimer) return;
    localTickTimer = setInterval(() => {
      if (document.hidden) return;
      const st = api.getState()?.spotlight;
      if (!st?.sessions?.length) return;
      const updatedAtMs = st.updatedAtMs || Date.now();
      for (const s of st.sessions) {
        if (s.status !== 'running') continue;
        const txt = fmtClock(computeLiveElapsed(s, updatedAtMs));
        document.querySelectorAll(`[data-keel-row-clock="${s.id}"]`).forEach(el => { el.textContent = txt; });
        document.querySelectorAll(`[data-keel-clock="${s.id}"] .keel-dock-time`).forEach(el => { el.textContent = txt; });
      }
    }, 1000);
  }

  api.registerSlice('spotlight', {
    init(_api, boot, state) {
      api.injectStyle(STYLE_ID, buildSpotlightCss(boot?.config?.spotlight?.highlightStyle || 'pill', resolveOpaqueSidebarBase()));
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
      startLocalSecondClock();
    },
    onState(state, boot) {
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
    },
    onTick(state, boot) {
      renderActiveDock(state, boot);
      highlightNativeRows(state, boot);
    },
    dispose() {
      if (localTickTimer) { clearInterval(localTickTimer); localTickTimer = null; }
      hideDockPopover(true);
      hideHoverCard(true);
      dockPopoverEl?.remove();
      hoverCardEl?.remove();
      dockPopoverEl = hoverCardEl = null;
      document.getElementById(DOCK_ID)?.remove();
      api.injectStyle(STYLE_ID, '');
    }
  });
})();

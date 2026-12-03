(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const EXT_ATTR = 'data-agy-ext-root';
  const EXT_ID = api.EXT_ROOT || 'agy-keel';
  const STYLE_ID = 'agy-keel-spotlight-css';
  const DOCK_TEST_ID = 'agy-keel-active-dock';
  const COMPLETED_STORAGE_KEY = 'agy-keel-spotlight:completed:v1';
  const DOCK_COLLAPSED_KEY = 'agy-keel-spotlight:dock-collapsed:v1';
  const IDLE_GRACE_MS = 3500;
  const COMPLETED_TTL_MS = 30 * 60 * 1000;
  const FOCUSED_COMPLETED_HOLD_MS = 6000;
  const REFOCUS_COMPLETED_HOLD_MS = 2500;

  const NATIVE_TIP_SELECTOR = '[role="tooltip"], .react-tooltip, [data-radix-popper-content-wrapper], [data-floating-ui-portal], [data-base-ui-portal]';
  const COMPETING_CARD_SELECTOR = '.pt-run-hover-card, [data-testid="agy-sidebar-hover-card"], .agy-sp-hover-card:not([data-agy-ext-root="agy-keel"])';
  const NATIVE_AGE_TEXT_RE = /^(?:刚刚|now|just now|\d+\s*[smhdwy]|\d+\s*mo|\d+分钟前|\d+小时前)$/i;
  const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const OPAQUE_HEX_ID_RE = /^[0-9a-f]{24,}$/i;

  const sessionMap = new Map();
  const priorityTelemetryCache = new Map();
  const localRunningSince = new Map();
  const localPausedElapsed = new Map();
  const lastActiveSeenMs = new Map();
  const domIdleObservedAt = new Map();
  const activeObserved = new Map();
  const completedSessions = new Map();
  const ackedCompletedAt = new Map();
  const recentClickAckMs = new Map();
  const requestedTelemetryIds = new Set();
  const suppressedTips = new Set();

  let dockEl = null;
  let dockPopover = null;
  let dockPopoverOpenTimer = null;
  let dockPopoverCloseTimer = null;
  let dockCollapsed = false;
  let lastDockItems = [];
  let hoverCard = null;
  let hoveredRow = null;
  let hoveredSessionId = '';
  let hoveredTitle = '';
  let hoverOpenTimer = null;
  let tickTimer = null;
  let colorProbeCtx = null;
  let lastOpaqueBaseSyncMs = 0;
  let lastThemeKey = '';
  let lastPruneMs = 0;
  let idleTickCounter = 0;
  let syncScheduled = false;
  let destroyed = false;

  function clampMs(ms) {
    const n = Number(ms);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function formatCompact(ms) {
    const totalSec = Math.floor(clampMs(ms) / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function formatHuman(ms, isEn) {
    const totalSec = Math.floor(clampMs(ms) / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return isEn ? `${h}h ${m}m ${s}s` : `${h} 小时 ${m} 分 ${s} 秒`;
    if (m > 0) return isEn ? `${m}m ${s}s` : `${m} 分 ${s} 秒`;
    return isEn ? `${s}s` : `${s} 秒`;
  }

  function formatClock(tsMs, nowMs) {
    const ts = Number(tsMs);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const d = new Date(ts);
    const now = new Date(nowMs);
    const pad = n => String(n).padStart(2, '0');
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatTokens(val, unit) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (unit === 'zh') {
      if (n >= 1e8) return `${(n / 1e8).toFixed(2).replace(/\.00$/, '')} 亿`;
      if (n >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, '')} 万`;
      return String(Math.round(n));
    }
    if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return String(Math.round(n));
  }

  function formatCost(usd, currency, hasTokens) {
    if (usd === null || usd === undefined || usd === '') return '—';
    const raw = Number(usd);
    if (!Number.isFinite(raw) || raw < 0) return '—';
    const isCny = currency === 'CNY';
    const n = isCny ? raw * 7.22 : raw;
    const sym = isCny ? '¥' : '$';
    if (n === 0) return hasTokens ? `${sym}0.00` : '—';
    if (n < 0.01) return `${sym}${n.toFixed(4)}`;
    if (n < 10) return `${sym}${n.toFixed(2)}`;
    return `${sym}${n.toFixed(1)}`;
  }

  function formatTtft(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '';
    return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}ms`;
  }

  function shortModelLabel(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    return raw.replace(/\s*\((?:XHigh|Extra High|High|Medium|Low|Thinking)\)\s*$/i, '').trim();
  }

  function formatReadableProject(session) {
    const candidate = String(session?.projectName || session?.projectId || '').trim();
    if (!candidate || UUID_LIKE_RE.test(candidate) || OPAQUE_HEX_ID_RE.test(candidate)) return '';
    return candidate;
  }

  function extractConversationId(href) {
    if (typeof href !== 'string') return '';
    const m = href.match(/\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})(?:[/?#]|$)/);
    return m ? m[1] : '';
  }

  function getCurrentConversationId() {
    try { return extractConversationId(location.pathname || ''); } catch { return ''; }
  }

  function isWindowFocused() {
    try { return typeof document.hasFocus === 'function' ? Boolean(document.hasFocus()) : true; } catch { return true; }
  }

  function isInteractiveEl(el, root) {
    for (let cur = el; cur && cur !== root; cur = cur.parentElement) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
      if (cur.getAttribute?.('role') === 'button') return true;
    }
    return false;
  }

  function getCfg() {
    const cfg = api.getBoot()?.config || {};
    const sp = cfg.spotlight || {};
    const isEn = cfg.language === 'en-US';
    return {
      enabled: cfg.modules?.spotlight !== false && sp.syncNativeSidebar !== false,
      highlightStyle: sp.highlightStyle || 'pill',
      showInlineTimer: sp.showElapsedClock !== false,
      showHoverCard: sp.showHoverCard !== false,
      showHoverDuration: sp.showHoverDuration !== false,
      highlightCompleted: sp.showCompletedBadge !== false,
      showActiveDock: sp.showActiveDock !== false,
      showDockPopover: sp.showDockPopover !== false,
      currency: cfg.currency || 'USD',
      tokenUnit: cfg.tokenUnit || 'compact',
      isEn
    };
  }

  function copyText(isEn) {
    return {
      running: isEn ? 'Running' : '执行中',
      background: isEn ? 'Background' : '后台任务',
      waiting: isEn ? 'Waiting' : '待询问',
      cancelling: isEn ? 'Stopping' : '停止中',
      completed: isEn ? 'Completed' : '已完成',
      idle: isEn ? 'Idle' : '已完成',
      dockTitle: isEn ? 'Active' : '活跃会话',
      dockPopoverTip: isEn ? 'Click to jump' : '点击跳转',
      activeLabel: isEn ? 'Elapsed' : '已执行',
      pausedLabel: isEn ? 'Paused' : '已暂停',
      lastLabel: isEn ? 'Last turn' : '上次耗时',
      totalTokensLabel: isEn ? 'Tokens' : '总 Token',
      cacheHitLabel: isEn ? 'Cache Hit' : '缓存命中',
      costLabel: isEn ? 'Est. Cost' : '估算费用',
      avgSpeedLabel: isEn ? 'Avg Speed' : '平均速度',
      inOutSub: (inp, out) => (isEn ? `In ${inp} · Out ${out}` : `入 ${inp} · 出 ${out}`),
      cacheReadSub: val => (isEn ? `Cached ${val}` : `缓存 ${val}`),
      reqSub: n => (isEn ? `${n} reqs` : `${n} 次请求`),
      ttftSub: val => `TTFT ${val}`,
      pendingTelemetry: isEn ? 'Waiting for first response telemetry…' : '等待首轮响应统计 Token 与吞吐速度…',
      startedAt: isEn ? 'Started' : '开始于',
      updatedAt: isEn ? 'Updated' : '更新于',
      bgFallbackStage: isEn ? 'Waiting for background task' : '等待后台任务完成',
      turnSummary: turn => (isEn ? `Turn ${turn || 1}` : `第 ${turn || 1} 轮`)
    };
  }

  function loadPersistedCompleted() {
    try {
      const raw = sessionStorage.getItem(COMPLETED_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const nowMs = Date.now();
      for (const [id, entry] of Object.entries(parsed)) {
        if (!id || !entry || !Number.isFinite(entry.completedAtMs)) continue;
        if (nowMs - entry.completedAtMs > COMPLETED_TTL_MS) continue;
        completedSessions.set(id, {
          completedAtMs: entry.completedAtMs,
          durationMs: Number.isFinite(entry.durationMs) ? entry.durationMs : null,
          autoClearAtMs: Number.isFinite(entry.autoClearAtMs) ? entry.autoClearAtMs : null,
          completedOnBlur: Boolean(entry.completedOnBlur)
        });
      }
    } catch {}
  }

  function persistCompleted() {
    try {
      const payload = {};
      for (const [id, entry] of completedSessions.entries()) payload[id] = entry;
      sessionStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify(payload));
    } catch {}
  }

  function acknowledgeCompleted(id, nowMs = Date.now()) {
    if (!id) return;
    const existing = completedSessions.get(id);
    const fromBackend = sessionMap.get(id);
    ackedCompletedAt.set(id, Math.max(existing?.completedAtMs || 0, fromBackend?.completedAtMs || 0, nowMs));
    if (completedSessions.delete(id)) persistCompleted();
    api.apiFetch('/api/spotlight/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
  }

  function markSessionCompleted(id, { completedAtMs, durationMs, nowMs }) {
    if (!id || !getCfg().highlightCompleted) return;
    const ts = Number.isFinite(completedAtMs) ? completedAtMs : nowMs;
    if ((ackedCompletedAt.get(id) || 0) >= ts) return;
    const recentClick = recentClickAckMs.get(id) || 0;
    if (recentClick > 0 && nowMs - recentClick <= 3000) {
      acknowledgeCompleted(id, nowMs);
      return;
    }
    if (nowMs - ts > COMPLETED_TTL_MS) return;
    const existing = completedSessions.get(id);
    if (existing && existing.completedAtMs >= ts) return;

    const currentId = getCurrentConversationId();
    const focused = isWindowFocused();
    const isCurrent = Boolean(currentId && currentId === id);
    completedSessions.set(id, {
      completedAtMs: ts,
      durationMs: Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : null,
      autoClearAtMs: isCurrent && focused ? nowMs + FOCUSED_COMPLETED_HOLD_MS : null,
      completedOnBlur: isCurrent && !focused
    });
    persistCompleted();
  }

  function setDockCollapsed(next) {
    dockCollapsed = Boolean(next);
    try { localStorage.setItem(DOCK_COLLAPSED_KEY, String(dockCollapsed)); } catch {}
    if (!dockCollapsed) hideDockPopover(true);
    scheduleSync();
  }

  // 解析侧边栏真实 100% 不透明底色（支持 rgb/rgba、CSS Color 4 与 Tailwind v4 oklch/lab 色域）
  function parseOpaqueRgb(bgStr) {
    if (typeof bgStr !== 'string') return '';
    const trimmed = bgStr.trim();
    if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return '';
    const m = trimmed.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) {
      let alpha = 1;
      if (m[4] !== undefined) alpha = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
      if (!Number.isFinite(alpha) || alpha < 0.92) return '';
      return `rgb(${Math.round(Number(m[1]))}, ${Math.round(Number(m[2]))}, ${Math.round(Number(m[3]))})`;
    }
    try {
      if (!colorProbeCtx) {
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        colorProbeCtx = canvas.getContext('2d', { willReadFrequently: true }) || null;
      }
      if (colorProbeCtx) {
        colorProbeCtx.clearRect(0, 0, 1, 1);
        colorProbeCtx.fillStyle = 'rgba(0, 0, 0, 0)';
        colorProbeCtx.fillStyle = trimmed;
        colorProbeCtx.fillRect(0, 0, 1, 1);
        const data = colorProbeCtx.getImageData(0, 0, 1, 1).data;
        if (data[3] >= 235) return `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
      }
    } catch {}
    return '';
  }

  function syncOpaqueSidebarBase(sampleRow, force = false) {
    const themeKey = `${document.documentElement.className}|${document.documentElement.dataset.theme || ''}`;
    const nowMs = Date.now();
    if (!force && themeKey === lastThemeKey && lastOpaqueBaseSyncMs > 0 && nowMs - lastOpaqueBaseSyncMs < 20_000) return;
    lastThemeKey = themeKey;
    lastOpaqueBaseSyncMs = nowMs;

    let cur = sampleRow?.parentElement || document.querySelector('[data-testid="sidebar"], aside, nav') || document.body;
    let resolved = '';
    while (cur && cur !== document) {
      const bg = getComputedStyle(cur)?.backgroundColor || '';
      const opaque = parseOpaqueRgb(bg);
      if (opaque) { resolved = opaque; break; }
      cur = cur.parentElement;
    }
    if (!resolved) {
      const isDark = document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark';
      resolved = isDark ? '#18191d' : '#f7f7f8';
    }
    if (document.documentElement.style.getPropertyValue('--agy-sp-opaque-base').trim() !== resolved) {
      document.documentElement.style.setProperty('--agy-sp-opaque-base', resolved);
    }
  }

  function buildStyles() {
    return `
      @keyframes agy-sp-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .42; transform: scale(.84); } }
      @keyframes agy-sp-aurora-sweep { 0% { transform: translate3d(-100%,0,0); opacity: 0; } 15% { opacity: .95; } 85% { opacity: .95; } 100% { transform: translate3d(220%,0,0); opacity: 0; } }

      [data-agy-sp-running="true"] {
        --agy-sp-row-bg: color-mix(in srgb, var(--primary, #2563eb) 8.5%, var(--agy-sp-opaque-base, #f7f7f8));
        --agy-sp-row-bg-hover: color-mix(in srgb, var(--primary, #2563eb) 13%, var(--agy-sp-opaque-base, #f7f7f8));
        position: relative !important;
        border-radius: 8px !important;
        transition: background-color 160ms ease, box-shadow 160ms ease;
      }

      /* 风格 1：纯净柔和胶囊（默认，全周轻描边无 AI 病左侧竖条） */
      html[data-agy-sp-style="pill"] [data-agy-sp-running="true"] {
        background: var(--agy-sp-row-bg) !important;
        outline: 1px solid color-mix(in srgb, var(--primary, #2563eb) 22%, transparent);
        outline-offset: -1px;
      }
      html[data-agy-sp-style="pill"] [data-agy-sp-running="true"]:hover,
      html[data-agy-sp-style="pill"] [data-agy-sp-running="true"]:focus-within {
        background: var(--agy-sp-row-bg-hover) !important;
        outline: 1px solid color-mix(in srgb, var(--primary, #2563eb) 32%, transparent);
        outline-offset: -1px;
      }

      /* 风格 2：柔光微扫边 */
      html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"] {
        --agy-sp-row-bg: color-mix(in srgb, var(--primary, #2563eb) 8%, var(--agy-sp-opaque-base, #f7f7f8));
        --agy-sp-row-bg-hover: color-mix(in srgb, var(--primary, #2563eb) 12.5%, var(--agy-sp-opaque-base, #f7f7f8));
        background: linear-gradient(90deg, color-mix(in srgb, var(--primary, #2563eb) 11%, var(--agy-sp-opaque-base, #f7f7f8)) 0%, var(--agy-sp-row-bg) 100%) !important;
        outline: 1px solid color-mix(in srgb, var(--primary, #2563eb) 26%, transparent);
        outline-offset: -1px;
        overflow: hidden;
      }
      html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]:hover,
      html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]:focus-within {
        background: var(--agy-sp-row-bg-hover) !important;
      }
      html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]::after {
        content: "";
        position: absolute;
        left: 0;
        bottom: 0;
        width: 48%;
        height: 2px;
        border-radius: 999px;
        background: linear-gradient(90deg, transparent 0%, var(--primary, #2563eb) 50%, transparent 100%);
        animation: agy-sp-aurora-sweep 2.6s linear infinite;
        pointer-events: none;
        z-index: 4;
      }

      /* 风格 3：极简轻描边 */
      html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"] {
        --agy-sp-row-bg: color-mix(in srgb, var(--foreground, #1f2328) 4.5%, var(--agy-sp-opaque-base, #f7f7f8));
        --agy-sp-row-bg-hover: color-mix(in srgb, var(--foreground, #1f2328) 7.5%, var(--agy-sp-opaque-base, #f7f7f8));
        background: var(--agy-sp-row-bg) !important;
        outline: 1px solid color-mix(in srgb, var(--border, rgba(0,0,0,.14)) 100%, transparent);
        outline-offset: -1px;
      }
      html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"]:hover,
      html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"]:focus-within {
        background: var(--agy-sp-row-bg-hover) !important;
      }

      /* 15 变量悬停防透底重映射：确保原生 .agy-row-actions 100% 不透明无缝融合 */
      [data-agy-sp-running="true"]:hover,
      [data-agy-sp-running="true"]:focus-within {
        --sidebar: var(--agy-sp-row-bg-hover);
        --sidebar-background: var(--agy-sp-row-bg-hover);
        --sidebar-muted: var(--agy-sp-row-bg-hover);
        --sidebar-accent: var(--agy-sp-row-bg-hover);
        --color-sidebar: var(--agy-sp-row-bg-hover);
        --color-sidebar-muted: var(--agy-sp-row-bg-hover);
        --color-sidebar-accent: var(--agy-sp-row-bg-hover);
        --accent: var(--agy-sp-row-bg-hover);
        --secondary: var(--agy-sp-row-bg-hover);
        --muted: var(--agy-sp-row-bg-hover);
        --color-accent: var(--agy-sp-row-bg-hover);
        --color-secondary: var(--agy-sp-row-bg-hover);
        --color-muted: var(--agy-sp-row-bg-hover);
        --card: var(--agy-sp-row-bg-hover);
        --background: var(--agy-sp-row-bg-hover);
      }
      [data-agy-sp-running="true"] .agy-row-actions button:hover,
      [data-agy-sp-running="true"] .agy-row-actions [role="button"]:hover {
        background: color-mix(in srgb, var(--primary, #2563eb) 16%, transparent) !important;
        color: var(--foreground, #1f2328) !important;
      }

      /* 待询问（waiting）：柔和琥珀橙 */
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"] {
        --agy-sp-row-bg: color-mix(in srgb, #f59e0b 10.5%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, #f59e0b 15.5%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        background: var(--agy-sp-row-bg) !important;
        outline: 1px solid color-mix(in srgb, #f59e0b 32%, transparent) !important;
        outline-offset: -1px;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"]:hover,
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"]:focus-within {
        background: var(--agy-sp-row-bg-hover) !important;
        outline: 1px solid color-mix(in srgb, #f59e0b 42%, transparent) !important;
        outline-offset: -1px;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"]::after {
        background: linear-gradient(90deg, transparent 0%, #f59e0b 50%, transparent 100%) !important;
        animation: none !important;
        opacity: .72 !important;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"] .agy-row-actions button:hover,
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"] .agy-row-actions [role="button"]:hover {
        background: rgba(245, 158, 11, .20) !important;
      }

      /* 刚完成（completed）：柔和翡翠绿 */
      [data-agy-sp-running="true"][data-agy-sp-status="completed"] {
        --agy-sp-row-bg: color-mix(in srgb, #10b981 10%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, #10b981 15%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        background: var(--agy-sp-row-bg) !important;
        outline: 1px solid color-mix(in srgb, #10b981 30%, transparent) !important;
        outline-offset: -1px;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"]:hover,
      [data-agy-sp-running="true"][data-agy-sp-status="completed"]:focus-within {
        background: var(--agy-sp-row-bg-hover) !important;
        outline: 1px solid color-mix(in srgb, #10b981 42%, transparent) !important;
        outline-offset: -1px;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"]::after {
        background: linear-gradient(90deg, transparent 0%, #10b981 50%, transparent 100%) !important;
        animation: none !important;
        opacity: .72 !important;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"] .agy-row-actions button:hover,
      [data-agy-sp-running="true"][data-agy-sp-status="completed"] .agy-row-actions [role="button"]:hover {
        background: rgba(16, 185, 129, .18) !important;
      }

      [data-agy-sp-running="true"] a[href^="/c/"] { font-weight: 560; }

      /* 当前激活选中会话（即使多会话同时运行也能 0.1 秒一眼锁定，左侧浮动圆角胶囊 + 深度选中底色与高亮描边） */
      [data-agy-sp-current="true"] {
        position: relative !important;
      }
      [data-agy-sp-current="true"]::before {
        content: "";
        position: absolute;
        left: 4px;
        top: 50%;
        width: 3px;
        height: 14px;
        border-radius: 999px;
        transform: translateY(-50%);
        background: color-mix(in srgb, var(--foreground, #1f2328) 54%, transparent);
        pointer-events: none;
        z-index: 6;
      }
      [data-agy-sp-running="true"][data-agy-sp-current="true"] {
        --agy-sp-row-bg: color-mix(in srgb, var(--primary, #2563eb) 18%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, var(--primary, #2563eb) 22%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        background: var(--agy-sp-row-bg) !important;
        outline: 1.5px solid color-mix(in srgb, var(--primary, #2563eb) 62%, transparent) !important;
        outline-offset: -1.5px;
        box-shadow: 0 1px 4px color-mix(in srgb, var(--primary, #2563eb) 18%, transparent), inset 0 1px 0 rgba(255, 255, 255, .10);
      }
      .dark [data-agy-sp-running="true"][data-agy-sp-current="true"],
      html.dark [data-agy-sp-running="true"][data-agy-sp-current="true"] {
        --agy-sp-row-bg: color-mix(in srgb, var(--primary, #3b82f6) 24%, var(--agy-sp-opaque-base, #18191d)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, var(--primary, #3b82f6) 29%, var(--agy-sp-opaque-base, #18191d)) !important;
        outline-color: color-mix(in srgb, var(--primary, #60a5fa) 72%, transparent) !important;
      }
      [data-agy-sp-running="true"][data-agy-sp-current="true"]::before {
        background: var(--primary, #2563eb);
        height: 16px;
        box-shadow: 0 0 8px color-mix(in srgb, var(--primary, #2563eb) 55%, transparent);
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"][data-agy-sp-current="true"] {
        --agy-sp-row-bg: color-mix(in srgb, #f59e0b 20%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, #f59e0b 25%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        outline-color: color-mix(in srgb, #f59e0b 72%, transparent) !important;
        box-shadow: 0 1px 4px rgba(245, 158, 11, .18), inset 0 1px 0 rgba(255, 255, 255, .10);
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"][data-agy-sp-current="true"]::before {
        background: #f59e0b;
        box-shadow: 0 0 8px rgba(245, 158, 11, .5);
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"][data-agy-sp-current="true"] {
        --agy-sp-row-bg: color-mix(in srgb, #10b981 19%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        --agy-sp-row-bg-hover: color-mix(in srgb, #10b981 24%, var(--agy-sp-opaque-base, #f7f7f8)) !important;
        outline-color: color-mix(in srgb, #10b981 68%, transparent) !important;
        box-shadow: 0 1px 4px rgba(16, 185, 129, .18), inset 0 1px 0 rgba(255, 255, 255, .10);
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"][data-agy-sp-current="true"]::before {
        background: #10b981;
        box-shadow: 0 0 8px rgba(16, 185, 129, .48);
      }
      [data-agy-sp-current="true"] a[href^="/c/"] {
        font-weight: 640 !important;
        color: var(--foreground, inherit) !important;
      }
      [data-agy-sp-running="true"][data-agy-sp-current="true"] .agy-sp-inline-timer {
        background: var(--primary, #2563eb);
        border-color: transparent;
        color: var(--primary-foreground, #ffffff);
        font-weight: 620;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="waiting"][data-agy-sp-current="true"] .agy-sp-inline-timer {
        background: #f59e0b;
        color: #111827;
      }
      [data-agy-sp-running="true"][data-agy-sp-status="completed"][data-agy-sp-current="true"] .agy-sp-inline-timer {
        background: #10b981;
        color: #ffffff;
      }

      /* 侧栏行尾紧凑实时计时胶囊（1:1 复刻原版） */
      .agy-sp-inline-timer {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-left: 6px;
        margin-right: 4px;
        padding: 1px 7px;
        border-radius: 999px;
        border: 1px solid color-mix(in srgb, var(--primary, #2563eb) 28%, transparent);
        background: color-mix(in srgb, var(--primary, #2563eb) 10%, var(--agy-sp-opaque-base, #ffffff));
        color: var(--primary, #2563eb);
        font-size: 10.5px;
        font-weight: 560;
        line-height: 1.3;
        letter-spacing: 0.01em;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        flex: none;
        position: relative;
        z-index: 3;
        pointer-events: none;
        user-select: none;
      }
      .agy-sp-inline-timer[data-placement="tail"] { margin-left: auto; margin-right: 2px; }
      .agy-sp-inline-timer[data-status="waiting"],
      .agy-sp-inline-timer[data-status="cancelling"] {
        border-color: rgba(245, 158, 11, .42);
        background: color-mix(in srgb, #f59e0b 14%, var(--agy-sp-opaque-base, #ffffff));
        color: #d97706;
      }
      .dark .agy-sp-inline-timer[data-status="waiting"],
      html.dark .agy-sp-inline-timer[data-status="waiting"] { color: #fbbf24; }
      .agy-sp-inline-timer[data-status="completed"] {
        border-color: rgba(16, 185, 129, .40);
        background: color-mix(in srgb, #10b981 13%, var(--agy-sp-opaque-base, #ffffff));
        color: #059669;
      }
      .dark .agy-sp-inline-timer[data-status="completed"],
      html.dark .agy-sp-inline-timer[data-status="completed"] { color: #34d399; }

      [data-agy-sp-muted-age="true"],
      [data-agy-sp-muted-dot="true"] { display: none !important; }

      .agy-sidebar-row:hover .agy-sp-inline-timer,
      .agy-sidebar-row:focus-within .agy-sp-inline-timer,
      [data-agy-sp-running="true"]:hover .agy-sp-inline-timer,
      [data-agy-sp-running="true"]:focus-within .agy-sp-inline-timer { display: none !important; }

      /* 悬停遥测浮卡（1:1 复刻原版毛玻璃 Popover + 一体化细分割线 2x2 指标盘） */
      .agy-sp-hover-card {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 10020;
        width: 274px;
        max-width: min(292px, calc(100vw - 24px));
        padding: 11px 12px 10px;
        border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--border, rgba(15, 23, 42, .1)) 95%, transparent);
        background: color-mix(in srgb, var(--popover, var(--card, #ffffff)) 96%, transparent);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        color: var(--popover-foreground, var(--foreground, #1f2328));
        box-shadow: 0 8px 24px rgba(15, 23, 42, .10), 0 1px 3px rgba(15, 23, 42, .06);
        font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif);
        pointer-events: none;
        overflow: hidden;
        visibility: hidden;
        opacity: 0;
        transform: translate3d(-3px, 0, 0);
        transition: opacity 130ms ease, transform 130ms ease;
        box-sizing: border-box;
      }
      .dark .agy-sp-hover-card, html.dark .agy-sp-hover-card { box-shadow: 0 14px 34px rgba(0,0,0,.46), 0 2px 6px rgba(0,0,0,.28); }
      .agy-sp-hover-card[data-open="true"] { visibility: visible; opacity: 1; transform: translate3d(0,0,0); }
      .agy-sp-hc-eyebrow { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; overflow: hidden; margin-bottom: 4px; }
      .agy-sp-hc-title { font-size: 12.5px; font-weight: 600; line-height: 1.38; color: var(--foreground, #1f2328); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
      .agy-sp-hc-badge { display: inline-flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; font-size: 10.5px; font-weight: 560; line-height: 1.2; color: var(--muted-foreground, #6b7280); }
      .agy-sp-hc-badge::before { content: ""; width: 5.5px; height: 5.5px; border-radius: 999px; flex: none; background: currentColor; opacity: .7; }
      .agy-sp-hc-badge-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .agy-sp-hc-badge[data-status="running"] { color: var(--primary, #2563eb); }
      .agy-sp-hc-badge[data-status="running"]::before { opacity: 1; }
      .agy-sp-hc-badge[data-status="waiting"], .agy-sp-hc-badge[data-status="cancelling"] { color: #d97706; }
      .dark .agy-sp-hc-badge[data-status="waiting"], html.dark .agy-sp-hc-badge[data-status="waiting"] { color: #fbbf24; }
      .agy-sp-hc-badge[data-status="completed"] { color: #059669; }
      .agy-sp-hc-badge[data-status="completed"]::before { opacity: 1; }
      .dark .agy-sp-hc-badge[data-status="completed"], html.dark .agy-sp-hc-badge[data-status="completed"] { color: #34d399; }
      .agy-sp-hc-model { flex: 0 1 auto; min-width: 0; max-width: 48%; font-size: 10.5px; color: var(--muted-foreground, #7a818c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: right; }
      .agy-sp-hc-grid { margin-top: 9px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; border-radius: 9px; overflow: hidden; border: 1px solid color-mix(in srgb, var(--border, rgba(15, 23, 42, .08)) 88%, transparent); background: color-mix(in srgb, var(--border, rgba(15, 23, 42, .08)) 82%, transparent); }
      .agy-sp-hc-cell { padding: 7px 9px; background: color-mix(in srgb, var(--secondary, #f7f7f8) 46%, var(--popover, var(--card, #ffffff))); min-width: 0; }
      .agy-sp-hc-cell-label { font-size: 10px; line-height: 1.2; color: var(--muted-foreground, #7a818c); }
      .agy-sp-hc-cell-value { margin-top: 2px; font-size: 13px; font-weight: 620; line-height: 1.25; letter-spacing: -0.01em; color: var(--foreground, #1f2328); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .agy-sp-hc-cell-value[data-tone="good"] { color: #059669; }
      .dark .agy-sp-hc-cell-value[data-tone="good"], html.dark .agy-sp-hc-cell-value[data-tone="good"] { color: #34d399; }
      .agy-sp-hc-cell-sub { margin-top: 2px; font-size: 10px; line-height: 1.2; color: color-mix(in srgb, var(--muted-foreground, #7a818c) 82%, transparent); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .agy-sp-hc-foot { margin-top: 8px; padding-top: 7px; border-top: 1px solid color-mix(in srgb, var(--border, rgba(15, 23, 42, .08)) 70%, transparent); display: flex; flex-direction: column; gap: 3px; font-size: 11px; line-height: 1.3; color: var(--muted-foreground, #7a818c); font-variant-numeric: tabular-nums; }
      .agy-sp-hc-meta-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
      .agy-sp-hc-meta-row > span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .agy-sp-hc-duration-inline { flex: 0 0 auto; max-width: 56%; color: var(--foreground, #1f2328); font-weight: 530; }
      .agy-sp-hc-duration-inline[data-active="true"] { color: var(--primary, #2563eb); }
      .agy-sp-hc-duration-inline[data-status="waiting"] { color: #d97706; }
      .dark .agy-sp-hc-duration-inline[data-status="waiting"], html.dark .agy-sp-hc-duration-inline[data-status="waiting"] { color: #fbbf24; }
      .agy-sp-hc-duration-inline[data-status="completed"] { color: #059669; }
      .dark .agy-sp-hc-duration-inline[data-status="completed"], html.dark .agy-sp-hc-duration-inline[data-status="completed"] { color: #34d399; }
      .agy-sp-hc-stage { font-size: 10.5px; color: var(--muted-foreground, #7a818c); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .agy-sp-hc-pending { margin-top: 9px; padding: 8px 10px; border-radius: 9px; border: 1px dashed color-mix(in srgb, var(--border, rgba(15, 23, 42, .12)) 95%, transparent); background: color-mix(in srgb, var(--secondary, #f7f7f8) 45%, transparent); font-size: 11px; color: var(--muted-foreground, #7a818c); }
      [data-agy-sp-suppressed-tip="true"] { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; }

      /* 侧栏顶部可折叠「活跃会话」：1:1 复刻原版无边框 32px 原生导航对齐 + 细树引导线 + 极简素行 */
      .agy-sp-dock { display: flex; flex-direction: column; gap: 2px; width: 100%; min-width: 0; margin: 2px 0 6px; padding: 0; box-sizing: border-box; font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif); }
      .agy-sp-dock-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; height: 32px; padding: 0 8px; border: 0; border-radius: 8px; background: transparent; color: var(--foreground, #1f2328); font: 500 13px/1.25 inherit; text-align: left; cursor: pointer; box-sizing: border-box; transition: background-color 140ms ease, color 140ms ease; }
      .agy-sp-dock-head:hover { background: var(--sidebar-muted, color-mix(in srgb, var(--foreground, #1f2328) 6%, transparent)); }
      .agy-sp-dock-head:active { transform: scale(.992); }
      .agy-sp-dock-head-left { display: inline-flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
      .agy-sp-dock-icon { width: 15px; height: 15px; flex: none; color: var(--muted-foreground, #6b7280); display: inline-flex; align-items: center; justify-content: center; transition: color 140ms ease; }
      .agy-sp-dock-head:hover .agy-sp-dock-icon { color: var(--foreground, #1f2328); }
      .agy-sp-dock-label { font-size: 13px; font-weight: 500; color: var(--foreground, #1f2328); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .agy-sp-dock-head-right { display: inline-flex; align-items: center; gap: 5px; flex: none; }
      .agy-sp-dock-chevron { width: 13px; height: 13px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--muted-foreground, #8a919c); transform: rotate(0deg); transition: transform 210ms cubic-bezier(.22,1,.36,1), color 140ms ease; }
      .agy-sp-dock-head:hover .agy-sp-dock-chevron { color: var(--foreground, #1f2328); }
      .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-chevron { transform: rotate(-90deg); }
      .agy-sp-dock-counts { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: 11px; font-variant-numeric: tabular-nums; }
      .agy-sp-dock-count { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 560; line-height: 1.35; }
      .agy-sp-dock-count::before { content: ""; width: 5px; height: 5px; border-radius: 999px; background: currentColor; flex: none; }
      .agy-sp-dock-count[data-kind="waiting"] { color: #d97706; background: rgba(245, 158, 11, .12); }
      .agy-sp-dock-count[data-kind="running"] { color: var(--primary, #2563eb); background: color-mix(in srgb, var(--primary, #2563eb) 11%, transparent); }
      .agy-sp-dock-count[data-kind="completed"] { color: #059669; background: rgba(16, 185, 129, .12); }
      .dark .agy-sp-dock-count[data-kind="waiting"], html.dark .agy-sp-dock-count[data-kind="waiting"] { color: #fbbf24; background: rgba(245, 158, 11, .16); }
      .dark .agy-sp-dock-count[data-kind="completed"], html.dark .agy-sp-dock-count[data-kind="completed"] { color: #34d399; background: rgba(16, 185, 129, .16); }

      .agy-sp-dock-collapse { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 220ms cubic-bezier(.22,1,.36,1), opacity 180ms ease; }
      .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-collapse { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .agy-sp-dock-collapse-inner { min-height: 0; overflow: hidden; }
      .agy-sp-dock-list {
        display: flex; flex-direction: column; gap: 1px;
        margin: 1px 0 3px 15px; padding: 2px 4px 2px 10px;
        border-inline-start: 1px solid color-mix(in srgb, var(--border, rgba(15, 23, 42, .12)) 78%, transparent);
        max-height: 176px; overflow-y: auto; overflow-x: hidden;
        scrollbar-width: thin; scrollbar-color: transparent transparent;
        transform: translate3d(0,0,0); transition: transform 210ms cubic-bezier(.22,1,.36,1);
      }
      .agy-sp-dock-list:hover { scrollbar-color: color-mix(in srgb, var(--muted-foreground, #7a818c) 34%, transparent) transparent; }
      .agy-sp-dock-list::-webkit-scrollbar, .agy-sp-dock-popover-list::-webkit-scrollbar { width: 4px; height: 4px; }
      .agy-sp-dock-list::-webkit-scrollbar-thumb, .agy-sp-dock-popover-list::-webkit-scrollbar-thumb { border-radius: 999px; background: transparent; }
      .agy-sp-dock-list:hover::-webkit-scrollbar-thumb, .agy-sp-dock-popover-list:hover::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-foreground, #7a818c) 30%, transparent); }
      .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-list { transform: translate3d(0,-4px,0); }

      .agy-sp-dock-item { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 7px; width: 100%; min-height: 29px; padding: 0 8px; border: 0; border-radius: 7px; text-decoration: none; color: var(--foreground, #1f2328); font: 450 12.5px/1.35 inherit; cursor: pointer; box-sizing: border-box; background: transparent; transition: background-color 120ms ease, color 120ms ease, transform 100ms ease; }
      .agy-sp-dock-item:hover { background: var(--sidebar-muted, color-mix(in srgb, var(--foreground, #1f2328) 6%, transparent)); }
      .agy-sp-dock-item:active { transform: scale(.992); }
      .agy-sp-dock-item[data-current="true"] {
        background: color-mix(in srgb, var(--primary, #2563eb) 14%, var(--sidebar-muted, rgba(128, 128, 128, .12)));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary, #2563eb) 36%, transparent);
        font-weight: 600;
      }
      .agy-sp-dock-item[data-current="true"]::before {
        content: "";
        position: absolute;
        left: 2px;
        top: 50%;
        width: 2.5px;
        height: 12px;
        border-radius: 999px;
        transform: translateY(-50%);
        background: var(--primary, #2563eb);
        pointer-events: none;
      }
      .agy-sp-dock-item[data-current="true"][data-status="waiting"] {
        background: color-mix(in srgb, #f59e0b 16%, var(--sidebar-muted, rgba(128, 128, 128, .10)));
        box-shadow: inset 0 0 0 1px rgba(245, 158, 11, .45);
      }
      .agy-sp-dock-item[data-current="true"][data-status="waiting"]::before { background: #f59e0b; }
      .agy-sp-dock-item[data-current="true"][data-status="completed"] {
        background: color-mix(in srgb, #10b981 15%, var(--sidebar-muted, rgba(128, 128, 128, .10)));
        box-shadow: inset 0 0 0 1px rgba(16, 185, 129, .42);
      }
      .agy-sp-dock-item[data-current="true"][data-status="completed"]::before { background: #10b981; }
      .agy-sp-dock-dot { width: 6px; height: 6px; border-radius: 999px; flex: none; background: var(--primary, #2563eb); animation: agy-sp-pulse 1.8s ease-in-out infinite; }
      .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-dot { background: #f59e0b; box-shadow: 0 0 0 2.5px rgba(245, 158, 11, .16); animation: none; }
      .agy-sp-dock-item[data-status="cancelling"] .agy-sp-dock-dot { background: #f59e0b; }
      .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-dot { background: #10b981; animation: none; }
      .dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-dot, html.dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-dot { background: #fbbf24; box-shadow: 0 0 0 2.5px rgba(251, 191, 36, .18); }
      .dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-dot, html.dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-dot { background: #34d399; }
      .agy-sp-dock-item-title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .agy-sp-dock-item-time { flex: none; color: var(--muted-foreground, #7a818c); font-size: 11.5px; font-weight: 480; line-height: 1.25; font-variant-numeric: tabular-nums; white-space: nowrap; transition: color 120ms ease; }
      .agy-sp-dock-item:hover .agy-sp-dock-item-time, .agy-sp-dock-item[data-current="true"] .agy-sp-dock-item-time { color: color-mix(in srgb, var(--foreground, #1f2328) 76%, transparent); }
      .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-item-time, .agy-sp-dock-item[data-status="cancelling"] .agy-sp-dock-item-time { color: #d97706; font-weight: 520; }
      .dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-item-time, html.dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-item-time { color: #fbbf24; }
      .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-item-time { color: #059669; font-weight: 520; }
      .dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-item-time, html.dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-item-time { color: #34d399; }

      .agy-sp-dock-popover {
        position: fixed; top: 0; left: 0; z-index: 10018; width: 268px; max-width: min(286px, calc(100vw - 24px));
        padding: 8px; border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--border, rgba(15, 23, 42, .1)) 95%, transparent);
        background: color-mix(in srgb, var(--popover, var(--card, #ffffff)) 96%, transparent);
        backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        color: var(--popover-foreground, var(--foreground, #1f2328));
        box-shadow: 0 8px 24px rgba(15, 23, 42, .12), 0 1px 3px rgba(15, 23, 42, .06);
        font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif);
        visibility: hidden; opacity: 0; pointer-events: none;
        transform: translate3d(-4px, 0, 0) scale(.985); transform-origin: left center;
        transition: opacity 150ms ease, transform 180ms cubic-bezier(.22,1,.36,1);
        overflow: hidden; box-sizing: border-box;
      }
      .dark .agy-sp-dock-popover, html.dark .agy-sp-dock-popover { box-shadow: 0 14px 34px rgba(0,0,0,.46), 0 2px 6px rgba(0,0,0,.28); }
      .agy-sp-dock-popover[data-open="true"] { visibility: visible; opacity: 1; pointer-events: auto; transform: translate3d(0,0,0) scale(1); }
      .agy-sp-dock-popover-head { display: flex; align-items: center; justify-content: space-between; padding: 2px 4px 6px; font-size: 11px; font-weight: 560; color: var(--muted-foreground, #7a818c); }
      .agy-sp-dock-popover-list { display: flex; flex-direction: column; gap: 3px; padding-right: 4px; max-height: 260px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: transparent transparent; }
      @media (prefers-reduced-motion: reduce) { html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]::after, .agy-sp-dock-dot { animation: none !important; } }
    `;
  }

  // 精准识别原生行尾相对时间节点
  function findNativeRelativeAgeEl(row) {
    if (!row || typeof row.querySelectorAll !== 'function') return null;
    const rowRect = row.getBoundingClientRect?.() || null;
    for (const el of row.querySelectorAll('span, time, div')) {
      if (el.closest?.(`[${EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
      if (el.children && el.children.length > 0) continue;
      const text = String(el.textContent || '').trim();
      if (!text || !NATIVE_AGE_TEXT_RE.test(text)) continue;
      if (rowRect && rowRect.width > 0) {
        const rect = el.getBoundingClientRect?.();
        if (rect && rect.width > 0 && rect.left >= rowRect.left + rowRect.width * 0.5) return el;
        if (el.getAttribute?.('data-agy-sp-muted-age') === 'true') return el;
      } else {
        return el;
      }
    }
    return null;
  }

  // 精准识别刚完成行中与绿胶囊紧挨冲突的原生未读小蓝点
  function findNativeUnreadDotEl(row) {
    if (!row || typeof row.querySelectorAll !== 'function') return null;
    const rowRect = row.getBoundingClientRect?.() || null;
    for (const el of row.querySelectorAll('span, div')) {
      if (el.closest?.(`[${EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
      if (el.children && el.children.length > 0) continue;
      if (String(el.textContent || '').trim()) continue;
      if (isInteractiveEl(el, row)) continue;
      if (el.getAttribute?.('data-agy-sp-muted-dot') === 'true') return el;
      const rect = el.getBoundingClientRect?.();
      if (!rect || rect.width < 4 || rect.width > 12 || rect.height < 4 || rect.height > 12) continue;
      if (Math.abs(rect.width - rect.height) > 2) continue;
      if (rowRect && rowRect.width > 0 && rect.left < rowRect.left + rowRect.width * 0.5) continue;
      const cs = getComputedStyle(el);
      const radius = parseFloat(cs.borderTopLeftRadius || '0');
      if (radius >= 3 && cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') {
        return el;
      }
    }
    return null;
  }

  function isTerminalStatusSvg(svg) {
    if (!svg || typeof svg.querySelectorAll !== 'function') return false;
    const rawCls = typeof svg.className === 'string' ? svg.className : String(svg.className?.baseVal || svg.getAttribute?.('class') || '');
    const parentCls = typeof svg.parentElement?.className === 'string' ? svg.parentElement.className : '';
    const meta = [rawCls, parentCls, svg.getAttribute?.('data-testid') || '', svg.getAttribute?.('aria-label') || '', svg.getAttribute?.('title') || '', svg.parentElement?.getAttribute?.('data-testid') || '', svg.parentElement?.getAttribute?.('aria-label') || '', svg.parentElement?.getAttribute?.('title') || ''].join(' ');
    if (/(?:unread|check|done|complete|pin|star|archive|bell|bookmark|dot|badge|alert|warn|error|chevron|arrow|folder|git|branch|lock|trash|more|menu|ellipsis)/i.test(meta)) return false;
    if (/(?:lucide-terminal|terminal|background[-_ ]?task|subagent[-_ ]?running|command[-_ ]?running|task[-_ ]?running)/i.test(meta)) return true;
    const polylines = svg.querySelectorAll('polyline');
    const lines = svg.querySelectorAll('line');
    if (polylines.length === 1 && lines.length === 1) return true;
    const paths = svg.querySelectorAll('path');
    if (paths.length === 2 && polylines.length === 0 && lines.length === 0) {
      const dAll = `${paths[0].getAttribute?.('d') || ''} ${paths[1].getAttribute?.('d') || ''}`;
      if (/[ML]\s*4\b[\s\S]*17/i.test(dAll) || /[ML]\s*12\b[\s\S]*19/i.test(dAll)) return true;
    }
    // 兼容 Antigravity 2.0 Material Symbols 单路径终端图标 `>_`（viewBox="0 -960 960 960"，位于行尾非按钮态）
    const vb = String(svg.getAttribute?.('viewBox') || '').trim();
    if (paths.length === 1 && vb === '0 -960 960 960') {
      const d = String(paths[0].getAttribute?.('d') || '');
      // 排除已知非状态图标（pin / archive / more / check / folder），精准放行 terminal (`>_`)
      if (d && !/M480-189\.23|M620-471\.54|M480-256\.16/.test(d)) return true;
    }
    return false;
  }

  // 0 毫秒精准感知 Antigravity 原生四圆点加载器与 `>_` 后台任务终端图标
  function findNativeActivityIndicator(row) {
    if (!row || typeof row.querySelectorAll !== 'function') return null;
    const marked = row.querySelector('[data-agy-sb-native-spinner="true"]');
    if (marked && !marked.closest(`[${EXT_ATTR}]`)) return { el: marked, kind: 'spinner' };

    const rowRect = row.getBoundingClientRect?.() || null;
    const candidates = [...row.querySelectorAll('*')];
    let trailingStatusSvg = null;
    for (let i = candidates.length - 1; i >= 0; i--) {
      const el = candidates[i];
      if (!el || el === row) continue;
      if (el.closest?.(`[${EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
      const nearestRow = el.closest?.('.agy-sidebar-row, [data-testid="subagent-node"]');
      if (nearestRow && nearestRow !== row) continue;
      if (isInteractiveEl(el, row)) continue;
      const tag = String(el.tagName || '').toUpperCase();
      if (['A', 'PATH', 'CIRCLE', 'RECT', 'ELLIPSE', 'POLYLINE', 'LINE', 'POLYGON', 'G', 'DEFS'].includes(tag)) continue;
      if (el.querySelector?.('button, [role="button"], a[href]')) continue;
      if (String(el.textContent || '').trim()) continue;

      if (tag === 'SVG') {
        const rect = el.getBoundingClientRect?.();
        if (rect && !(rect.width > 0 && rect.width <= 32 && rect.height > 0 && rect.height <= 32)) continue;
        if ((el.querySelectorAll?.('circle, rect, ellipse') || []).length >= 4) return { el, kind: 'spinner' };
        if (!trailingStatusSvg && isTerminalStatusSvg(el) && (!rowRect || rowRect.width <= 0 || !rect || rect.left >= rowRect.left + rowRect.width * 0.55)) {
          trailingStatusSvg = el;
        }
        continue;
      }

      const kids = el.children ? [...el.children] : [];
      if (kids.length === 4 && kids.every(k => !String(k.textContent || '').trim() && !isInteractiveEl(k, row))) {
        const rect = el.getBoundingClientRect?.();
        if (!rect || (rect.width > 0 && rect.width <= 32 && rect.height > 0 && rect.height <= 32)) return { el, kind: 'spinner' };
      }

      const cls = typeof el.className === 'string' ? el.className : String(el.className?.baseVal || el.getAttribute?.('class') || '');
      const marker = `${el.getAttribute?.('data-testid') || ''} ${el.getAttribute?.('aria-label') || ''} ${cls}`;
      if (/(?:dot[-_ ]?spinner|loading[-_ ]?dots|running[-_ ]?indicator|status[-_ ]?spinner|four[-_ ]?dots|animate-spin|sb-native-dots)/i.test(marker)) {
        const rect = el.getBoundingClientRect?.();
        if (!rect || (rect.width <= 32 && rect.height <= 32)) return { el, kind: 'spinner' };
      }
    }
    return trailingStatusSvg ? { el: trailingStatusSvg, kind: 'background' } : null;
  }

  // 三重捕获同步压制原生 Tooltip / Radix / Floating UI / Powertools 浮卡（彻底根治双层 Hover）
  function isNativePortalCandidate(el) {
    if (!el || typeof el.getAttribute !== 'function') return false;
    if (el.getAttribute('role') === 'tooltip') return true;
    if (el.hasAttribute?.('data-radix-popper-content-wrapper') || el.hasAttribute?.('data-floating-ui-portal') || el.hasAttribute?.('data-base-ui-portal')) return true;
    return typeof el.className === 'string' && /\breact-tooltip\b/.test(el.className);
  }

  function suppressCompetingHoverCards(anchor, titleText) {
    if (!anchor || !document.body) return;
    const mark = el => {
      if (!el || el === hoverCard || el === dockPopover) return;
      if (el.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) return;
      if (el.contains?.(anchor)) return;
      if (el.getAttribute?.('data-agy-sp-suppressed-tip') !== 'true') {
        el.setAttribute?.('data-agy-sp-suppressed-tip', 'true');
      }
      suppressedTips.add(el);
    };

    for (const el of document.querySelectorAll(COMPETING_CARD_SELECTOR)) mark(el);

    const refIds = new Set();
    const collectRefs = node => {
      if (!node || typeof node.getAttribute !== 'function') return;
      for (const attr of ['aria-describedby', 'data-tooltip-id']) {
        const val = node.getAttribute(attr);
        if (val) for (const id of String(val).split(/\s+/)) if (id) refIds.add(id);
      }
    };
    collectRefs(anchor);
    collectRefs(anchor.parentElement);
    collectRefs(anchor.querySelector?.('a[href^="/c/"]'));
    for (const id of refIds) {
      const tipEl = document.getElementById(id);
      if (tipEl) mark(tipEl);
    }

    const needle = String(titleText || '').trim();
    const shortNeedle = needle.slice(0, 12);
    const candidates = new Set();
    for (const el of document.querySelectorAll(NATIVE_TIP_SELECTOR)) candidates.add(el);
    for (const child of document.body.children || []) {
      if (isNativePortalCandidate(child)) candidates.add(child);
    }
    for (const el of candidates) {
      if (!el || el === hoverCard || el === dockPopover) continue;
      if (el.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) continue;
      if (el.contains?.(anchor)) continue;
      const txt = String(el.textContent || '').trim();
      if (!txt || txt.length > 600) continue;
      const looksLikeSessionTip = Boolean(
        (shortNeedle && txt.includes(shortNeedle)) ||
        /(?:Updated\s+\d|更新于\s+\d|Working|Unread|未读|进行中|task running)/i.test(txt)
      );
      if (looksLikeSessionTip) mark(el);
    }
  }

  function onFastDomMutate() {
    if (destroyed || !hoveredRow || !hoveredRow.isConnected) return;
    suppressCompetingHoverCards(hoveredRow, sessionMap.get(hoveredSessionId)?.title || hoveredTitle || '');
  }

  function startTipSuppression(anchor, titleText) {
    hoveredTitle = titleText || '';
    suppressCompetingHoverCards(anchor, hoveredTitle);
    api.registerFastMutate?.(onFastDomMutate);
  }

  function restoreSuppressedNativeTips() {
    api.unregisterFastMutate?.(onFastDomMutate);
    for (const el of suppressedTips) {
      try { el.removeAttribute('data-agy-sp-suppressed-tip'); } catch {}
    }
    suppressedTips.clear();
  }

  function findSidebarRows() {
    const rows = new Set();
    for (const el of document.querySelectorAll('.agy-sidebar-row')) {
      if (!el.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) rows.add(el);
    }
    for (const link of document.querySelectorAll('a[href^="/c/"]')) {
      if (link.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) continue;
      const container = link.closest('.agy-sidebar-row, [data-agy-spotlight-row], li, [role="listitem"]') || link;
      if (container && !container.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) rows.add(container);
    }
    return [...rows];
  }

  function getRowConversationId(row) {
    if (!row) return '';
    const attrId = row.getAttribute('data-conversation-id') || row.getAttribute('data-agy-conversation-id');
    if (attrId) return attrId.trim();
    const link = row.matches?.('a[href^="/c/"]') ? row : row.querySelector?.('a[href^="/c/"]');
    return extractConversationId(link?.getAttribute?.('href') || '');
  }

  function navigateToConversation(id) {
    if (!id) return;
    if (completedSessions.has(id)) acknowledgeCompleted(id, Date.now());
    hideDockPopover(true);
    hideHoverCard();
    for (const link of document.querySelectorAll('a[href^="/c/"]')) {
      if (link.closest?.(`[${EXT_ATTR}="${EXT_ID}"]`)) continue;
      if (extractConversationId(link.getAttribute('href') || '') === id) {
        link.click();
        scheduleSync();
        return;
      }
    }
    const { router } = api.getHostHandles?.() || {};
    if (router?.navigate) {
      try { router.navigate({ to: `/c/${encodeURIComponent(id)}` }); scheduleSync(); return; } catch {}
    }
    try {
      history.pushState({}, '', `/c/${encodeURIComponent(id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      scheduleSync();
    } catch {}
  }
  api.navigateToConversation = navigateToConversation;

  function findDockMountAnchor() {
    const customLink = document.querySelector('a[href="/customizations"]');
    if (customLink?.parentElement) {
      const parent = customLink.parentElement;
      let afterNode = customLink;
      let cur = customLink.nextElementSibling;
      while (cur) {
        if (cur === dockEl || cur.getAttribute?.(EXT_ATTR) === EXT_ID) {
          cur = cur.nextElementSibling;
          continue;
        }
        const href = cur.getAttribute?.('href') || cur.querySelector?.('a[href]')?.getAttribute?.('href') || '';
        const isTopNavLike = Boolean(href === '/powertools' || href === '/automations' || cur.getAttribute?.('data-agy-powertools-root') === 'management');
        if (isTopNavLike) { afterNode = cur; cur = cur.nextElementSibling; continue; }
        break;
      }
      return { parent, before: afterNode.nextSibling || null };
    }
    const navGroup = document.querySelector('[data-testid="sidebar-navigation-items"]');
    if (navGroup) return { parent: navGroup, before: null };
    const sidebar = document.querySelector('[data-testid="sidebar"], aside, nav');
    return sidebar ? { parent: sidebar, before: sidebar.firstChild || null } : null;
  }

  function createSvg(w, h, viewBox, shapes) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of shapes) {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      svg.appendChild(node);
    }
    return svg;
  }

  function ensureDockPopover() {
    if (dockPopover && dockPopover.isConnected) return dockPopover;
    dockPopover = document.createElement('div');
    dockPopover.className = 'agy-sp-dock-popover';
    dockPopover.setAttribute(EXT_ATTR, EXT_ID);
    dockPopover.setAttribute('aria-hidden', 'true');
    dockPopover.addEventListener('pointerenter', () => { if (dockPopoverCloseTimer) { clearTimeout(dockPopoverCloseTimer); dockPopoverCloseTimer = null; } });
    dockPopover.addEventListener('pointerleave', () => scheduleHideDockPopover());
    document.body?.appendChild(dockPopover);
    return dockPopover;
  }

  function hideDockPopover(immediate = false) {
    if (dockPopoverOpenTimer) { clearTimeout(dockPopoverOpenTimer); dockPopoverOpenTimer = null; }
    if (dockPopoverCloseTimer) { clearTimeout(dockPopoverCloseTimer); dockPopoverCloseTimer = null; }
    if (!dockPopover) return;
    dockPopover.setAttribute('data-open', 'false');
    dockPopover.setAttribute('aria-hidden', 'true');
    if (immediate) return;
  }

  function scheduleOpenDockPopover(anchor) {
    if (!getCfg().showDockPopover) return;
    if (dockPopoverCloseTimer) { clearTimeout(dockPopoverCloseTimer); dockPopoverCloseTimer = null; }
    if (dockPopoverOpenTimer) clearTimeout(dockPopoverOpenTimer);
    dockPopoverOpenTimer = setTimeout(() => {
      dockPopoverOpenTimer = null;
      if (dockCollapsed && anchor?.isConnected && lastDockItems.length > 0) openDockPopover(anchor, lastDockItems, Date.now());
    }, 120);
  }

  function scheduleHideDockPopover() {
    if (dockPopoverOpenTimer) { clearTimeout(dockPopoverOpenTimer); dockPopoverOpenTimer = null; }
    if (dockPopoverCloseTimer) clearTimeout(dockPopoverCloseTimer);
    dockPopoverCloseTimer = setTimeout(() => { dockPopoverCloseTimer = null; hideDockPopover(true); }, 180);
  }

  function updateDockItemEl(el, item, nowMs, currentId, showInlineTimer) {
    if (el.getAttribute('data-status') !== item.status) el.setAttribute('data-status', item.status);
    if (currentId && currentId === item.id) {
      if (el.getAttribute('data-current') !== 'true') el.setAttribute('data-current', 'true');
    } else if (el.hasAttribute('data-current')) {
      el.removeAttribute('data-current');
    }
    const titleEl = el.querySelector('.agy-sp-dock-item-title');
    const nextTitle = item.title || item.id;
    if (titleEl && titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;

    let timeText = '';
    if (item.status === 'completed') {
      timeText = Number.isFinite(item.lastTurnDurationMs) && item.lastTurnDurationMs >= 0 ? `✓ ${formatCompact(item.lastTurnDurationMs)}` : '✓';
    } else if (item.status === 'waiting') {
      timeText = formatCompact(Math.max(0, item.pausedElapsedMs || 0));
    } else if (item.activeTurnStartedAtMs) {
      timeText = formatCompact(Math.max(0, nowMs - item.activeTurnStartedAtMs));
    }

    let timeEl = el.querySelector('.agy-sp-dock-item-time');
    if (timeText && showInlineTimer) {
      if (!timeEl) {
        timeEl = document.createElement('span');
        timeEl.className = 'agy-sp-dock-item-time';
        el.appendChild(timeEl);
      }
      if (timeEl.textContent !== timeText) timeEl.textContent = timeText;
    } else if (timeEl) {
      timeEl.remove();
    }
  }

  function buildDockItemEl(item, nowMs, currentId, showInlineTimer) {
    const el = document.createElement('a');
    el.className = 'agy-sp-dock-item';
    el.setAttribute(EXT_ATTR, EXT_ID);
    el.setAttribute('href', `/c/${encodeURIComponent(item.id)}`);
    el.setAttribute('data-conversation-id', item.id);
    const dotEl = document.createElement('span');
    dotEl.className = 'agy-sp-dock-dot';
    dotEl.setAttribute('aria-hidden', 'true');
    el.appendChild(dotEl);
    const titleEl = document.createElement('span');
    titleEl.className = 'agy-sp-dock-item-title';
    el.appendChild(titleEl);
    updateDockItemEl(el, item, nowMs, currentId, showInlineTimer);
    el.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      navigateToConversation(item.id);
    });
    return el;
  }

  function reconcileDockList(listEl, items, nowMs, currentId, showInlineTimer) {
    const existingById = new Map();
    for (const child of [...(listEl.children || [])]) {
      const cid = child.getAttribute?.('data-conversation-id');
      if (cid) existingById.set(cid, child);
      else child.remove();
    }
    const nextIds = new Set(items.map(it => it.id));
    for (const [cid, node] of existingById.entries()) {
      if (!nextIds.has(cid)) { node.remove(); existingById.delete(cid); }
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      let node = existingById.get(item.id);
      if (node) updateDockItemEl(node, item, nowMs, currentId, showInlineTimer);
      else node = buildDockItemEl(item, nowMs, currentId, showInlineTimer);
      const curAtIdx = listEl.children?.[i] || null;
      if (curAtIdx !== node) listEl.insertBefore(node, curAtIdx);
    }
  }

  function openDockPopover(anchor, items, nowMs) {
    const cfg = getCfg();
    if (!dockCollapsed || !cfg.showDockPopover || !anchor || !items.length) { hideDockPopover(true); return; }
    if (dockPopoverCloseTimer) { clearTimeout(dockPopoverCloseTimer); dockPopoverCloseTimer = null; }
    const pop = ensureDockPopover();
    const t = copyText(cfg.isEn);
    const currentId = getCurrentConversationId();
    pop.textContent = '';

    const head = document.createElement('div');
    head.className = 'agy-sp-dock-popover-head';
    const headTitle = document.createElement('span');
    headTitle.textContent = `${t.dockTitle} (${items.length})`;
    const headTip = document.createElement('span');
    headTip.textContent = t.dockPopoverTip;
    head.appendChild(headTitle);
    head.appendChild(headTip);
    pop.appendChild(head);

    const list = document.createElement('div');
    list.className = 'agy-sp-dock-popover-list';
    for (const item of items) list.appendChild(buildDockItemEl(item, nowMs, currentId, cfg.showInlineTimer));
    pop.appendChild(list);

    const rect = anchor.getBoundingClientRect();
    const sidebarRect = anchor.closest('aside, nav, [data-testid="sidebar"]')?.getBoundingClientRect() || rect;
    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(240, window.innerHeight || 800);
    const pw = Math.max(220, pop.offsetWidth || 268);
    const ph = Math.max(64, pop.offsetHeight || 160);
    const left = Math.max(10, Math.min(vw - pw - 10, Math.max(rect.right, sidebarRect.right) + 10));
    const top = Math.max(10, Math.min(vh - ph - 10, rect.top - 4));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.setAttribute('data-open', 'true');
    pop.setAttribute('aria-hidden', 'false');
  }

  function removeDock() {
    hideDockPopover(true);
    if (dockEl) { dockEl.remove(); dockEl = null; }
    lastDockItems = [];
  }

  function collectDockSessions(resolvedById, nowMs, cfg) {
    const merged = new Map();
    for (const [id, session] of resolvedById.entries()) {
      if (['waiting', 'running', 'cancelling', 'completed'].includes(session.status)) merged.set(id, session);
    }
    for (const [id, item] of sessionMap.entries()) {
      if (resolvedById.has(id) || merged.has(id)) continue;
      const isBackendActive = ['waiting', 'running', 'cancelling'].includes(item.status);
      if (isBackendActive) {
        const backendTrusted = item.runStateSource === 'api' || item.status === 'waiting' || item.activityKind === 'subagent';
        const idleObservedUpdatedAt = domIdleObservedAt.get(id);
        if (!backendTrusted && idleObservedUpdatedAt !== undefined) {
          if ((item.updatedAtMs || 0) <= idleObservedUpdatedAt) continue;
          domIdleObservedAt.delete(id);
        }
        merged.set(id, item);
        continue;
      }
      if (cfg.highlightCompleted) {
        if (Number.isFinite(item.completedAtMs)) {
          markSessionCompleted(id, { completedAtMs: item.completedAtMs, durationMs: item.lastTurnDurationMs, nowMs });
        }
        const comp = completedSessions.get(id);
        if (comp) {
          const expired = (nowMs - comp.completedAtMs > COMPLETED_TTL_MS) || (Number.isFinite(comp.autoClearAtMs) && nowMs >= comp.autoClearAtMs);
          if (expired) acknowledgeCompleted(id, nowMs);
          else merged.set(id, { ...item, status: 'completed', completedAtMs: comp.completedAtMs, lastTurnDurationMs: item.lastTurnDurationMs ?? comp.durationMs ?? null });
        }
      }
    }
    const rank = s => (s === 'waiting' ? 0 : s === 'running' ? 1 : s === 'cancelling' ? 2 : 3);
    return [...merged.values()].sort((a, b) => {
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return (b.completedAtMs || b.activeTurnStartedAtMs || b.updatedAtMs || 0) - (a.completedAtMs || a.activeTurnStartedAtMs || a.updatedAtMs || 0);
    });
  }

  function syncDock(resolvedById, nowMs, cfg) {
    if (!cfg.enabled || !cfg.showActiveDock) { removeDock(); return; }
    const items = collectDockSessions(resolvedById, nowMs, cfg);
    lastDockItems = items;
    if (items.length === 0) { removeDock(); return; }
    const anchor = findDockMountAnchor();
    if (!anchor?.parent) { removeDock(); return; }

    if (!dockEl || !dockEl.isConnected) {
      dockEl = document.createElement('section');
      dockEl.className = 'agy-sp-dock';
      dockEl.setAttribute(EXT_ATTR, EXT_ID);
      dockEl.setAttribute('data-testid', DOCK_TEST_ID);
    }
    if (dockEl.parentElement !== anchor.parent) anchor.parent.insertBefore(dockEl, anchor.before || null);
    dockEl.setAttribute('data-collapsed', dockCollapsed ? 'true' : 'false');

    const waitingCount = items.filter(i => i.status === 'waiting').length;
    const runningCount = items.filter(i => i.status === 'running' || i.status === 'cancelling').length;
    const completedCount = items.filter(i => i.status === 'completed').length;
    const t = copyText(cfg.isEn);
    const currentId = getCurrentConversationId();

    let headBtn = dockEl.querySelector('.agy-sp-dock-head');
    let listEl = dockEl.querySelector('.agy-sp-dock-list');
    if (!headBtn || !listEl) {
      dockEl.textContent = '';
      headBtn = document.createElement('button');
      headBtn.type = 'button';
      headBtn.className = 'agy-sp-dock-head';
      headBtn.setAttribute('data-testid', 'agy-sp-dock-toggle');

      const headLeft = document.createElement('span');
      headLeft.className = 'agy-sp-dock-head-left';
      const iconWrap = document.createElement('span');
      iconWrap.className = 'agy-sp-dock-icon';
      iconWrap.appendChild(createSvg(15, 15, '0 0 24 24', [['polyline', { points: '22 12 18 12 15 20 9 4 6 12 2 12' }]]));
      const label = document.createElement('span');
      label.className = 'agy-sp-dock-label';
      headLeft.appendChild(iconWrap);
      headLeft.appendChild(label);
      headBtn.appendChild(headLeft);

      const headRight = document.createElement('span');
      headRight.className = 'agy-sp-dock-head-right';
      const countsWrap = document.createElement('span');
      countsWrap.className = 'agy-sp-dock-counts';
      const chevWrap = document.createElement('span');
      chevWrap.className = 'agy-sp-dock-chevron';
      chevWrap.appendChild(createSvg(13, 13, '0 0 24 24', [['polyline', { points: '6 9 12 15 18 9' }]]));
      headRight.appendChild(countsWrap);
      headRight.appendChild(chevWrap);
      headBtn.appendChild(headRight);

      headBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        hideDockPopover(true);
        setDockCollapsed(!dockCollapsed);
      });
      headBtn.addEventListener('pointerenter', () => {
        if (dockCollapsed && lastDockItems.length > 0) scheduleOpenDockPopover(headBtn);
      });
      headBtn.addEventListener('pointerleave', () => {
        if (dockCollapsed) scheduleHideDockPopover();
      });

      const collapseWrap = document.createElement('div');
      collapseWrap.className = 'agy-sp-dock-collapse';
      const collapseInner = document.createElement('div');
      collapseInner.className = 'agy-sp-dock-collapse-inner';
      listEl = document.createElement('div');
      listEl.className = 'agy-sp-dock-list';
      collapseInner.appendChild(listEl);
      collapseWrap.appendChild(collapseInner);
      dockEl.appendChild(headBtn);
      dockEl.appendChild(collapseWrap);
    }

    headBtn.setAttribute('aria-expanded', String(!dockCollapsed));
    const labelEl = headBtn.querySelector('.agy-sp-dock-label');
    if (labelEl && labelEl.textContent !== t.dockTitle) labelEl.textContent = t.dockTitle;

    const countsKey = `${waitingCount}|${runningCount}|${completedCount}`;
    const countsWrap = headBtn.querySelector('.agy-sp-dock-counts');
    if (countsWrap && countsWrap.getAttribute('data-counts-key') !== countsKey) {
      countsWrap.setAttribute('data-counts-key', countsKey);
      countsWrap.textContent = '';
      const pushCount = (kind, n) => {
        if (n <= 0) return;
        const span = document.createElement('span');
        span.className = 'agy-sp-dock-count';
        span.setAttribute('data-kind', kind);
        span.textContent = String(n);
        countsWrap.appendChild(span);
      };
      pushCount('waiting', waitingCount);
      pushCount('running', runningCount);
      pushCount('completed', completedCount);
    }

    reconcileDockList(listEl, items, nowMs, currentId, cfg.showInlineTimer);
    if (!dockCollapsed) hideDockPopover(true);
    else if (dockPopover?.getAttribute('data-open') === 'true') openDockPopover(headBtn, items, nowMs);
  }

  function resolveRowSession(row, id, nowMs, indicator, cfg) {
    const fromBackend = sessionMap.get(id) || null;
    const sbState = row?.getAttribute?.('data-agy-sb-state') || '';
    const sbIsUnreadOrRead = sbState === 'unread' || sbState === 'read';
    const domRunning = Boolean(indicator?.el || (row?.getAttribute?.('data-agy-sb-running') === 'true' && !sbIsUnreadOrRead) || row?.getAttribute?.('data-native-running') === 'true');
    const nativeAgeEl = !domRunning ? findNativeRelativeAgeEl(row) : null;
    const nativeShowsIdleAge = Boolean(nativeAgeEl);
    const domWaiting = sbState === 'waiting';
    const backendTrustedOverIdleAge = Boolean(fromBackend && (fromBackend.runStateSource === 'api' || fromBackend.status === 'waiting' || fromBackend.activityKind === 'subagent' || fromBackend.activityKind === 'background'));
    const backendActive = Boolean(fromBackend && ['running', 'waiting', 'cancelling'].includes(fromBackend.status) && (!nativeShowsIdleAge || backendTrustedOverIdleAge));

    let isRunning = domRunning || domWaiting || backendActive;
    if (isRunning) {
      lastActiveSeenMs.set(id, nowMs);
      domIdleObservedAt.delete(id);
    } else {
      const lastSeen = lastActiveSeenMs.get(id) || 0;
      if (!nativeShowsIdleAge && fromBackend?.runStateSource !== 'api' && lastSeen > 0 && nowMs - lastSeen <= IDLE_GRACE_MS) {
        isRunning = true;
        domIdleObservedAt.delete(id);
      } else {
        lastActiveSeenMs.delete(id);
        if (nativeShowsIdleAge) domIdleObservedAt.set(id, fromBackend?.updatedAtMs || 0);
      }
    }

    let status = 'idle';
    if (isRunning) {
      if (fromBackend?.status === 'waiting' || domWaiting) status = 'waiting';
      else if (fromBackend?.status === 'cancelling') status = 'cancelling';
      else status = 'running';
    }
    const activityKind = isRunning
      ? (status === 'waiting' ? 'waiting' : (fromBackend?.activityKind && fromBackend.activityKind !== 'idle' ? fromBackend.activityKind : (indicator?.kind === 'background' ? 'background' : 'main')))
      : 'idle';

    if (isRunning) {
      const started = fromBackend?.activeTurnStartedAtMs || fromBackend?.lastTurnStartedAtMs || localRunningSince.get(id) || nowMs;
      if (fromBackend?.activeTurnStartedAtMs) localRunningSince.set(id, fromBackend.activeTurnStartedAtMs);
      else if (fromBackend?.lastTurnStartedAtMs) localRunningSince.set(id, fromBackend.lastTurnStartedAtMs);
      else if (!localRunningSince.has(id)) localRunningSince.set(id, nowMs);
      activeObserved.set(id, { startedAtMs: started, lastStatus: status });
      if (completedSessions.delete(id)) persistCompleted();
    } else {
      const observed = activeObserved.get(id);
      const domUnread = sbState === 'unread' || row?.getAttribute?.('data-unread') === 'true';
      if (observed) {
        activeObserved.delete(id);
        const dur = Number.isFinite(fromBackend?.lastTurnDurationMs) ? fromBackend.lastTurnDurationMs : Math.max(0, nowMs - observed.startedAtMs);
        markSessionCompleted(id, { completedAtMs: fromBackend?.completedAtMs || nowMs, durationMs: dur, nowMs });
      } else if (Number.isFinite(fromBackend?.completedAtMs)) {
        markSessionCompleted(id, { completedAtMs: fromBackend.completedAtMs, durationMs: fromBackend.lastTurnDurationMs, nowMs });
      } else if (domUnread) {
        markSessionCompleted(id, { completedAtMs: fromBackend?.updatedAtMs || nowMs, durationMs: fromBackend?.lastTurnDurationMs, nowMs });
      }
      localRunningSince.delete(id);
      localPausedElapsed.delete(id);
    }

    let completedEntry = cfg.highlightCompleted ? (completedSessions.get(id) || null) : null;
    if (completedEntry) {
      const currentId = getCurrentConversationId();
      const focused = isWindowFocused();
      const expired = (nowMs - completedEntry.completedAtMs > COMPLETED_TTL_MS) || (Number.isFinite(completedEntry.autoClearAtMs) && nowMs >= completedEntry.autoClearAtMs);
      if (expired) {
        acknowledgeCompleted(id, nowMs);
        completedEntry = null;
      } else if (currentId && currentId === id && focused) {
        if (completedEntry.completedOnBlur) {
          completedEntry.completedOnBlur = false;
          completedEntry.autoClearAtMs = nowMs + REFOCUS_COMPLETED_HOLD_MS;
          persistCompleted();
        } else if (!Number.isFinite(completedEntry.autoClearAtMs)) {
          acknowledgeCompleted(id, nowMs);
          completedEntry = null;
        }
      }
    }
    if (!isRunning && completedEntry) status = 'completed';

    const activeTurnStartedAtMs = isRunning ? (fromBackend?.activeTurnStartedAtMs || fromBackend?.lastTurnStartedAtMs || localRunningSince.get(id) || nowMs) : null;
    let pausedElapsedMs = null;
    if (status === 'waiting') {
      if (Number.isFinite(fromBackend?.pausedElapsedMs)) {
        pausedElapsedMs = Math.max(0, fromBackend.pausedElapsedMs);
        localPausedElapsed.set(id, pausedElapsedMs);
      } else if (localPausedElapsed.has(id)) {
        pausedElapsedMs = localPausedElapsed.get(id);
      } else {
        pausedElapsedMs = activeTurnStartedAtMs ? Math.max(0, nowMs - activeTurnStartedAtMs) : 0;
        localPausedElapsed.set(id, pausedElapsedMs);
      }
    } else {
      localPausedElapsed.delete(id);
    }

    const link = row?.matches?.('a[href^="/c/"]') ? row : row?.querySelector?.('a[href^="/c/"]');
    const domTitle = String(link?.textContent || row?.textContent || '').replace(/\s+/g, ' ').trim();
    const cachedTel = priorityTelemetryCache.get(id);
    const telemetry = (fromBackend?.telemetry?.source === 'sqlite' ? fromBackend.telemetry : null) || cachedTel || fromBackend?.telemetry || null;
    const t = copyText(cfg.isEn);

    return {
      id,
      title: fromBackend?.title || domTitle || id,
      projectId: fromBackend?.projectId || '',
      projectName: fromBackend?.projectName || '',
      status,
      activityKind,
      turnCount: fromBackend?.turnCount || 0,
      currentTurnNumber: fromBackend?.currentTurnNumber || fromBackend?.turnCount || 0,
      currentStage: fromBackend?.currentStage || fromBackend?.stage || (activityKind === 'background' ? t.bgFallbackStage : ''),
      model: telemetry?.modelName || fromBackend?.model || '',
      activeTurnStartedAtMs,
      pausedElapsedMs,
      completedAtMs: completedEntry?.completedAtMs ?? null,
      lastTurnStartedAtMs: fromBackend?.lastTurnStartedAtMs ?? null,
      lastTurnDurationMs: fromBackend?.lastTurnDurationMs ?? completedEntry?.durationMs ?? null,
      updatedAtMs: fromBackend?.updatedAtMs ?? fromBackend?.lastActivityAtMs ?? null,
      telemetry,
      nativeAgeEl
    };
  }

  function restoreMutedNodes(row) {
    if (!row || typeof row.querySelectorAll !== 'function') return;
    for (const el of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) el.removeAttribute('data-agy-sp-muted-age');
    for (const el of row.querySelectorAll('[data-agy-sp-muted-dot="true"]')) el.removeAttribute('data-agy-sp-muted-dot');
  }

  function clearRow(row) {
    row.removeAttribute('data-agy-sp-running');
    row.removeAttribute('data-agy-sp-status');
    row.removeAttribute('data-agy-sp-current');
    restoreMutedNodes(row);
    for (const b of row.querySelectorAll(`[${EXT_ATTR}="${EXT_ID}"].agy-sp-inline-timer`)) b.remove();
  }

  function mountBadgeAtRowRight(row, badge, nativeSpinner) {
    if (nativeSpinner && nativeSpinner.parentElement && row.contains(nativeSpinner)) {
      const rowWidth = row.getBoundingClientRect?.()?.width || 0;
      let anchor = nativeSpinner;
      while (anchor.parentElement && anchor.parentElement !== row) {
        const parent = anchor.parentElement;
        const pRect = parent.getBoundingClientRect?.();
        const pStyle = getComputedStyle(parent);
        const isFlex = Boolean(pStyle && (pStyle.display === 'flex' || pStyle.display === 'inline-flex'));
        const clips = Boolean(pStyle && (pStyle.overflowX === 'hidden' || pStyle.overflowX === 'clip' || pStyle.overflow === 'hidden'));
        const wideEnough = !pRect || rowWidth <= 0 || pRect.width >= Math.max(120, rowWidth * 0.55);
        if (isFlex && wideEnough && !clips) break;
        anchor = parent;
      }
      badge.setAttribute('data-placement', 'before-spinner');
      if (badge.parentElement !== anchor.parentElement || badge.nextElementSibling !== anchor) {
        anchor.parentElement.insertBefore(badge, anchor);
      }
      return;
    }
    badge.setAttribute('data-placement', 'tail');
    if (badge.parentElement !== row || row.lastElementChild !== badge) row.appendChild(badge);
  }

  function upsertInlineTimer(row, session, nowMs, nativeSpinner, cfg) {
    const existing = [...row.querySelectorAll(`[${EXT_ATTR}="${EXT_ID}"].agy-sp-inline-timer`)];
    let badge = existing[0] || null;
    for (let i = 1; i < existing.length; i++) existing[i].remove();

    const isActiveStatus = ['running', 'waiting', 'cancelling'].includes(session.status);
    const isCompletedStatus = session.status === 'completed';
    const shouldShow = cfg.enabled && cfg.showInlineTimer && (
      (isActiveStatus && (session.status === 'waiting' ? Number.isFinite(session.pausedElapsedMs) : Boolean(session.activeTurnStartedAtMs))) ||
      isCompletedStatus
    );
    if (!shouldShow) {
      restoreMutedNodes(row);
      if (badge) badge.remove();
      return;
    }

    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'agy-sp-inline-timer';
      badge.setAttribute(EXT_ATTR, EXT_ID);
      badge.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.className = 'agy-sp-inline-text';
      badge.appendChild(text);
    }

    const ageEl = !nativeSpinner ? (session.nativeAgeEl || findNativeRelativeAgeEl(row)) : null;
    if (isCompletedStatus || ageEl) {
      mountBadgeAtRowRight(row, badge, ageEl || null);
      for (const old of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) {
        if (old !== ageEl) old.removeAttribute('data-agy-sp-muted-age');
      }
      if (ageEl && ageEl.getAttribute('data-agy-sp-muted-age') !== 'true') ageEl.setAttribute('data-agy-sp-muted-age', 'true');
    } else {
      for (const old of row.querySelectorAll('[data-agy-sp-muted-age="true"]')) old.removeAttribute('data-agy-sp-muted-age');
      mountBadgeAtRowRight(row, badge, nativeSpinner);
    }

    // 刚完成态已有绿色 ✓ 耗时胶囊，静默让位原生未读蓝点避免双状态冲突
    const unreadDot = isCompletedStatus ? findNativeUnreadDotEl(row) : null;
    for (const oldDot of row.querySelectorAll('[data-agy-sp-muted-dot="true"]')) {
      if (oldDot !== unreadDot) oldDot.removeAttribute('data-agy-sp-muted-dot');
    }
    if (unreadDot && unreadDot.getAttribute('data-agy-sp-muted-dot') !== 'true') {
      unreadDot.setAttribute('data-agy-sp-muted-dot', 'true');
    }

    badge.setAttribute('data-status', session.status);
    const textNode = badge.querySelector('.agy-sp-inline-text');
    let formatted = '';
    if (isCompletedStatus) {
      formatted = Number.isFinite(session.lastTurnDurationMs) && session.lastTurnDurationMs >= 0 ? `✓ ${formatCompact(session.lastTurnDurationMs)}` : '✓';
    } else {
      const elapsedMs = session.status === 'waiting' ? Math.max(0, session.pausedElapsedMs || 0) : Math.max(0, nowMs - session.activeTurnStartedAtMs);
      formatted = formatCompact(elapsedMs);
    }
    if (textNode && textNode.textContent !== formatted) textNode.textContent = formatted;
  }

  function ensureHoverCard() {
    if (hoverCard && hoverCard.isConnected) return hoverCard;
    hoverCard = document.createElement('div');
    hoverCard.className = 'agy-sp-hover-card';
    hoverCard.setAttribute(EXT_ATTR, EXT_ID);
    hoverCard.setAttribute('role', 'tooltip');
    hoverCard.setAttribute('aria-hidden', 'true');
    document.body?.appendChild(hoverCard);
    return hoverCard;
  }

  function positionHoverCard(anchor) {
    const card = ensureHoverCard();
    if (!card || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(240, window.innerHeight || 800);
    const cw = Math.max(220, card.offsetWidth || 274);
    const ch = Math.max(60, card.offsetHeight || 110);
    const gap = 10, pad = 10;
    const sidebarRect = anchor.closest('aside, nav, [data-testid="sidebar"]')?.getBoundingClientRect() || rect;
    let left = Math.max(rect.right, sidebarRect.right) + gap;
    if (left + cw > vw - pad && rect.left - cw - gap >= pad) left = rect.left - cw - gap;
    left = Math.max(pad, Math.min(vw - cw - pad, left));
    const top = Math.max(pad, Math.min(vh - ch - pad, rect.top - 4));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  function requestPriorityTelemetry(sessionId) {
    if (!sessionId || requestedTelemetryIds.has(sessionId)) return;
    requestedTelemetryIds.add(sessionId);
    api.apiFetch('/api/spotlight/priority', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sessionId })
    }).then(res => {
      if (res?.telemetry) {
        priorityTelemetryCache.set(sessionId, res.telemetry);
        if (hoveredRow && hoveredRow.isConnected && hoveredSessionId === sessionId) {
          renderHoverCard(hoveredRow, sessionId);
        }
      }
    });
  }

  function renderHoverCard(row, sessionId) {
    const cfg = getCfg();
    if (!cfg.enabled || !cfg.showHoverCard || !row || !sessionId) { hideHoverCard(); return; }
    const nowMs = Date.now();
    const isDockRow = Boolean(row.classList?.contains('agy-sp-dock-item'));
    const indicator = isDockRow ? null : findNativeActivityIndicator(row);
    const session = isDockRow
      ? (lastDockItems.find(it => it.id === sessionId) || resolveRowSession(row, sessionId, nowMs, null, cfg))
      : resolveRowSession(row, sessionId, nowMs, indicator, cfg);

    if (session?.telemetry?.source !== 'sqlite') requestPriorityTelemetry(sessionId);

    const card = ensureHoverCard();
    const t = copyText(cfg.isEn);
    const isActive = ['running', 'waiting', 'cancelling'].includes(session.status);

    card.textContent = '';

    const eyebrow = document.createElement('div');
    eyebrow.className = 'agy-sp-hc-eyebrow';
    const badge = document.createElement('span');
    badge.className = 'agy-sp-hc-badge';
    badge.setAttribute('data-status', session.status);
    const statusText = session.status === 'waiting' ? t.waiting
      : session.status === 'cancelling' ? t.cancelling
      : session.status === 'completed' ? t.completed
      : session.status === 'running' ? (session.activityKind === 'background' ? t.background : t.running)
      : t.idle;
    const readableProject = formatReadableProject(session);
    const badgeText = document.createElement('span');
    badgeText.className = 'agy-sp-hc-badge-text';
    badgeText.textContent = readableProject ? `${statusText} · ${readableProject}` : statusText;
    badge.appendChild(badgeText);
    eyebrow.appendChild(badge);

    const modelShort = shortModelLabel(session.telemetry?.modelName || session.model);
    if (modelShort) {
      const mEl = document.createElement('span');
      mEl.className = 'agy-sp-hc-model';
      mEl.textContent = modelShort;
      eyebrow.appendChild(mEl);
    }
    card.appendChild(eyebrow);

    const title = document.createElement('div');
    title.className = 'agy-sp-hc-title';
    title.textContent = session.title;
    card.appendChild(title);

    const tel = session.telemetry || {};
    const hasTokens = Number(tel.totalTokens) > 0;
    const hasAnyTelemetry = hasTokens || Number(tel.requestCount) > 0;
    if (hasAnyTelemetry) {
      const grid = document.createElement('div');
      grid.className = 'agy-sp-hc-grid';
      const appendCell = (label, value, sub, tone = '') => {
        const cell = document.createElement('div');
        cell.className = 'agy-sp-hc-cell';
        const lEl = document.createElement('div');
        lEl.className = 'agy-sp-hc-cell-label';
        lEl.textContent = label;
        const vEl = document.createElement('div');
        vEl.className = 'agy-sp-hc-cell-value';
        if (tone) vEl.setAttribute('data-tone', tone);
        vEl.textContent = value;
        cell.appendChild(lEl);
        cell.appendChild(vEl);
        if (sub) {
          const sEl = document.createElement('div');
          sEl.className = 'agy-sp-hc-cell-sub';
          sEl.textContent = sub;
          cell.appendChild(sEl);
        }
        grid.appendChild(cell);
      };

      appendCell(
        t.totalTokensLabel,
        hasTokens ? formatTokens(tel.totalTokens, cfg.tokenUnit) : '—',
        hasTokens ? t.inOutSub(formatTokens(tel.inputTokens, cfg.tokenUnit), formatTokens(tel.outputTokens, cfg.tokenUnit)) : ''
      );
      const hasCacheHit = Number.isFinite(tel.cacheHitPercent);
      appendCell(
        t.cacheHitLabel,
        hasCacheHit ? `${tel.cacheHitPercent.toFixed(1)}%` : '—',
        Number(tel.cacheReadTokens) > 0 ? t.cacheReadSub(formatTokens(tel.cacheReadTokens, cfg.tokenUnit)) : '',
        hasCacheHit && tel.cacheHitPercent >= 70 ? 'good' : ''
      );
      appendCell(
        t.costLabel,
        formatCost(tel.costUsd, cfg.currency, hasTokens),
        Number(tel.requestCount) > 0 ? t.reqSub(tel.requestCount) : ''
      );
      const hasTps = Number.isFinite(tel.avgTps) && tel.avgTps > 0;
      const ttftText = formatTtft(tel.avgTtftMs);
      appendCell(
        t.avgSpeedLabel,
        hasTps ? `${tel.avgTps.toFixed(1)} tok/s` : '—',
        ttftText ? t.ttftSub(ttftText) : '',
        hasTps && tel.avgTps >= 80 ? 'good' : ''
      );
      card.appendChild(grid);
    } else {
      const pending = document.createElement('div');
      pending.className = 'agy-sp-hc-pending';
      pending.textContent = t.pendingTelemetry;
      card.appendChild(pending);
    }

    if (cfg.showHoverDuration) {
      const foot = document.createElement('div');
      foot.className = 'agy-sp-hc-foot';
      const durationRow = document.createElement('div');
      durationRow.className = 'agy-sp-hc-meta-row';
      const durSpan = document.createElement('span');
      durSpan.className = 'agy-sp-hc-duration-inline';
      durSpan.setAttribute('data-active', isActive ? 'true' : 'false');
      durSpan.setAttribute('data-status', session.status);
      if (session.status === 'waiting' && Number.isFinite(session.pausedElapsedMs)) {
        durSpan.textContent = `${t.pausedLabel} ${formatHuman(session.pausedElapsedMs, cfg.isEn)}`;
      } else if (isActive && session.activeTurnStartedAtMs) {
        durSpan.textContent = `${t.activeLabel} ${formatHuman(nowMs - session.activeTurnStartedAtMs, cfg.isEn)}`;
      } else if (Number.isFinite(session.lastTurnDurationMs)) {
        durSpan.textContent = `${t.lastLabel} ${formatHuman(session.lastTurnDurationMs, cfg.isEn)}`;
      }

      const startClock = formatClock(isActive ? session.activeTurnStartedAtMs : (session.lastTurnStartedAtMs || session.updatedAtMs), nowMs);
      const rightMeta = document.createElement('span');
      const turnTag = session.turnCount > 0 ? t.turnSummary(session.currentTurnNumber || session.turnCount) : '';
      rightMeta.textContent = [turnTag, startClock ? `${isActive ? t.startedAt : t.updatedAt} ${startClock}` : ''].filter(Boolean).join(' · ');

      if (durSpan.textContent || rightMeta.textContent) {
        durationRow.appendChild(durSpan);
        durationRow.appendChild(rightMeta);
        foot.appendChild(durationRow);
      }
      if (isActive && session.currentStage) {
        const stageEl = document.createElement('div');
        stageEl.className = 'agy-sp-hc-stage';
        stageEl.textContent = session.currentStage;
        foot.appendChild(stageEl);
      }
      if (foot.children.length > 0) card.appendChild(foot);
    }

    card.setAttribute('data-open', 'true');
    card.setAttribute('aria-hidden', 'false');
    positionHoverCard(row);
    startTipSuppression(row, session.title);
  }

  function hideHoverCard() {
    if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
    hoveredRow = null;
    hoveredSessionId = '';
    hoveredTitle = '';
    restoreSuppressedNativeTips();
    if (hoverCard) {
      hoverCard.setAttribute('data-open', 'false');
      hoverCard.setAttribute('aria-hidden', 'true');
    }
  }

  function pruneMaps(nowMs, visibleIds) {
    if (nowMs - lastPruneMs < 60_000) return;
    lastPruneMs = nowMs;
    for (const [id, ts] of ackedCompletedAt.entries()) if (nowMs - ts > COMPLETED_TTL_MS * 2) ackedCompletedAt.delete(id);
    for (const [id, ts] of recentClickAckMs.entries()) if (nowMs - ts > 60_000) recentClickAckMs.delete(id);
    let dirty = false;
    for (const [id, entry] of completedSessions.entries()) {
      if (nowMs - entry.completedAtMs > COMPLETED_TTL_MS) { completedSessions.delete(id); dirty = true; }
    }
    if (dirty) persistCompleted();
    for (const map of [domIdleObservedAt, localRunningSince, localPausedElapsed, activeObserved]) {
      for (const id of map.keys()) if (!sessionMap.has(id) && !visibleIds.has(id)) map.delete(id);
    }
    if (requestedTelemetryIds.size > 120) requestedTelemetryIds.clear();
    if (priorityTelemetryCache.size > 120) priorityTelemetryCache.clear();
  }

  function syncAll() {
    if (destroyed) return;
    const cfg = getCfg();
    api.injectStyle(STYLE_ID, buildStyles());
    const styleName = ['pill', 'aurora', 'subtle'].includes(cfg.highlightStyle) ? cfg.highlightStyle : 'pill';
    if (document.documentElement.getAttribute('data-agy-sp-style') !== styleName) {
      document.documentElement.setAttribute('data-agy-sp-style', styleName);
    }

    const nowMs = Date.now();
    const currentId = getCurrentConversationId();
    const rows = findSidebarRows();
    if (rows.length > 0) syncOpaqueSidebarBase(rows[0], false);

    const resolvedById = new Map();
    const visibleIds = new Set();
    for (const row of rows) {
      if (!cfg.enabled) { clearRow(row); continue; }
      const id = getRowConversationId(row);
      if (!id) continue;
      visibleIds.add(id);
      const isCurrentRow = Boolean((currentId && id === currentId) || row.classList?.contains('bg-sidebar-secondary'));
      if (isCurrentRow) {
        if (row.getAttribute('data-agy-sp-current') !== 'true') row.setAttribute('data-agy-sp-current', 'true');
      } else {
        row.removeAttribute('data-agy-sp-current');
      }
      const indicator = findNativeActivityIndicator(row);
      const session = resolveRowSession(row, id, nowMs, indicator, cfg);
      resolvedById.set(id, session);
      const isHighlighted = ['running', 'waiting', 'cancelling', 'completed'].includes(session.status);
      if (isHighlighted) {
        if (row.getAttribute('data-agy-sp-running') !== 'true') row.setAttribute('data-agy-sp-running', 'true');
        if (row.getAttribute('data-agy-sp-status') !== session.status) row.setAttribute('data-agy-sp-status', session.status);
      } else {
        row.removeAttribute('data-agy-sp-running');
        row.removeAttribute('data-agy-sp-status');
      }
      upsertInlineTimer(row, session, nowMs, indicator?.el || null, cfg);
    }

    syncDock(resolvedById, nowMs, cfg);
    pruneMaps(nowMs, visibleIds);

    if (hoveredRow && hoveredRow.isConnected && hoveredSessionId) renderHoverCard(hoveredRow, hoveredSessionId);
    else if (hoveredRow && !hoveredRow.isConnected) hideHoverCard();
  }

  function scheduleSync() {
    if (syncScheduled || destroyed) return;
    syncScheduled = true;
    requestAnimationFrame(() => { syncScheduled = false; syncAll(); });
  }

  function onPointerOver(event) {
    const cfg = getCfg();
    if (!cfg.enabled || !cfg.showHoverCard) return;
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row], .agy-sp-dock-item');
    if (!row || row.closest?.('.agy-sp-dock-popover')) {
      if (hoveredRow) hideHoverCard();
      return;
    }
    if (isInteractiveEl(target, row)) {
      if (hoveredRow) hideHoverCard();
      return;
    }
    const id = getRowConversationId(row);
    if (!id) return;
    if (row === hoveredRow && id === hoveredSessionId) return;

    if (hoverOpenTimer) clearTimeout(hoverOpenTimer);
    hoveredRow = row;
    hoveredSessionId = id;
    const cachedSession = sessionMap.get(id);
    if (cachedSession?.telemetry?.source !== 'sqlite') requestPriorityTelemetry(id);
    startTipSuppression(row, cachedSession?.title || '');
    hoverOpenTimer = setTimeout(() => {
      hoverOpenTimer = null;
      if (hoveredRow === row && row.isConnected) renderHoverCard(row, id);
    }, 140);
  }

  function onPointerOut(event) {
    if (!hoveredRow) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (related && hoveredRow.contains(related) && !isInteractiveEl(related, hoveredRow)) return;
    const nextRow = related?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row], .agy-sp-dock-item');
    if (nextRow && nextRow === hoveredRow && !isInteractiveEl(related, hoveredRow)) return;
    hideHoverCard();
  }

  function onRowClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest?.('.agy-sidebar-row, [data-agy-spotlight-row]');
    if (!row || isInteractiveEl(target, row)) return;
    const id = getRowConversationId(row);
    if (!id) return;
    const nowMs = Date.now();
    recentClickAckMs.set(id, nowMs);
    if (completedSessions.has(id)) {
      acknowledgeCompleted(id, nowMs);
    }
    scheduleSync();
    setTimeout(scheduleSync, 90);
  }

  function onWindowFocus() { scheduleSync(); }
  function onScrollOrBlur() { if (hoveredRow) hideHoverCard(); hideDockPopover(true); }
  function onKeyDown(event) { if (event?.key === 'Escape') { if (hoveredRow) hideHoverCard(); hideDockPopover(true); } }

  function ingestState(state) {
    const list = state?.spotlight?.sessions;
    if (!Array.isArray(list)) return;
    sessionMap.clear();
    for (const item of list) {
      if (item?.id) sessionMap.set(item.id, item);
    }
  }

  api.registerSlice('spotlight', {
    init(_api, _boot, state) {
      destroyed = false;
      loadPersistedCompleted();
      try { dockCollapsed = localStorage.getItem(DOCK_COLLAPSED_KEY) === 'true'; } catch {}
      ingestState(state);

      document.addEventListener('pointerover', onPointerOver, true);
      document.addEventListener('pointerout', onPointerOut, true);
      document.addEventListener('pointerdown', onScrollOrBlur, true);
      document.addEventListener('click', onRowClick, true);
      document.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('scroll', onScrollOrBlur, true);
      window.addEventListener('blur', onScrollOrBlur);
      window.addEventListener('focus', onWindowFocus);
      window.addEventListener('popstate', onWindowFocus);

      tickTimer = setInterval(() => {
        if (destroyed || document.hidden) return;
        const hasLive = lastDockItems.length > 0 || completedSessions.size > 0 || Boolean(hoveredRow);
        if (!hasLive) {
          idleTickCounter++;
          if (idleTickCounter < 5) return;
        }
        idleTickCounter = 0;
        syncAll();
      }, 1000);

      syncAll();
    },
    onState(state) {
      ingestState(state);
      scheduleSync();
    },
    onTick() {
      scheduleSync();
    },
    dispose() {
      destroyed = true;
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
      if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onScrollOrBlur, true);
      document.removeEventListener('click', onRowClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrBlur, true);
      window.removeEventListener('blur', onScrollOrBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('popstate', onWindowFocus);
      hideHoverCard();
      removeDock();
      dockPopover?.remove();
      hoverCard?.remove();
      dockPopover = hoverCard = null;
      colorProbeCtx = null;
      document.documentElement.style.removeProperty('--agy-sp-opaque-base');
      document.documentElement.removeAttribute('data-agy-sp-style');
      for (const row of findSidebarRows()) clearRow(row);
      api.injectStyle(STYLE_ID, '');
    }
  });
})();

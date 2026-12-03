export const SOLAR_ICONS = Object.freeze({
  keel: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L20 12L12 21L4 12L12 3Z"/><path d="M12 3V21"/></svg>',
  refresh: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  settings: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
  cpu: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/></svg>',
  folder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
  activity: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  arrowLeft: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>'
});

export function renderLoader(kind = 'arc') {
  if (kind === 'matrix') {
    return '<span class="sn-ld-matrix" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  }
  return '<span class="sn-ld-arc" aria-hidden="true"></span>';
}

/**
 * Satin 严格规范基础样式表：
 * - Antigravity 原生纯白 / 深石墨色板 + 冰蓝 #2F75C3 唯一强调色
 * - 零左侧彩色竖条（no-left-accent-bar）、零浏览器原生丑陋控件、严格 4px 间距体系
 * - 60fps 动感加载器仅动画 transform / opacity
 */
export function renderFoundationCss() {
  return `
:root {
  color-scheme: light dark;
  --keel-bg: #ffffff;
  --keel-surface: #fafafa;
  --keel-surface-2: #f3f4f6;
  --keel-border: rgba(15, 23, 42, 0.09);
  --keel-border-strong: rgba(15, 23, 42, 0.16);
  --keel-text: #111827;
  --keel-text-2: #4b5563;
  --keel-text-3: #6b7280;
  --keel-accent: #2f75c3;
  --keel-accent-soft: rgba(47, 117, 195, 0.10);
  --keel-accent-hover: #2563a8;
  --keel-warn: #b45309;
  --keel-warn-bg: rgba(217, 119, 6, 0.09);
  --keel-crit: #b91c1c;
  --keel-crit-bg: rgba(220, 38, 38, 0.09);
  --keel-ok: #047857;
  --keel-ok-bg: rgba(16, 185, 129, 0.10);
  --keel-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --keel-radius: 12px;
  --keel-radius-sm: 8px;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --keel-bg: #14161a;
    --keel-surface: #1a1d23;
    --keel-surface-2: #22262e;
    --keel-border: rgba(255, 255, 255, 0.09);
    --keel-border-strong: rgba(255, 255, 255, 0.16);
    --keel-text: #f3f4f6;
    --keel-text-2: #a1a8b5;
    --keel-text-3: #7c8594;
    --keel-accent: #5394df;
    --keel-accent-soft: rgba(83, 148, 223, 0.15);
    --keel-accent-hover: #67a3e6;
    --keel-warn: #f59e0b;
    --keel-warn-bg: rgba(245, 158, 11, 0.12);
    --keel-crit: #f87171;
    --keel-crit-bg: rgba(248, 113, 113, 0.13);
    --keel-ok: #34d399;
    --keel-ok-bg: rgba(52, 211, 153, 0.12);
  }
}

:root[data-theme="dark"] {
  --keel-bg: #14161a;
  --keel-surface: #1a1d23;
  --keel-surface-2: #22262e;
  --keel-border: rgba(255, 255, 255, 0.09);
  --keel-border-strong: rgba(255, 255, 255, 0.16);
  --keel-text: #f3f4f6;
  --keel-text-2: #a1a8b5;
  --keel-text-3: #7c8594;
  --keel-accent: #5394df;
  --keel-accent-soft: rgba(83, 148, 223, 0.15);
  --keel-accent-hover: #67a3e6;
  --keel-warn: #f59e0b;
  --keel-warn-bg: rgba(245, 158, 11, 0.12);
  --keel-crit: #f87171;
  --keel-crit-bg: rgba(248, 113, 113, 0.13);
  --keel-ok: #34d399;
  --keel-ok-bg: rgba(52, 211, 153, 0.12);
}

* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--keel-bg);
  color: var(--keel-text);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", sans-serif;
  font-size: 13px;
  line-height: 1.48;
  -webkit-font-smoothing: antialiased;
}

.keel-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 12px 16px 16px;
  gap: 12px;
}

.keel-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.keel-seg {
  display: inline-flex;
  align-items: center;
  background: var(--keel-surface-2);
  border: 1px solid var(--keel-border);
  border-radius: 99px;
  padding: 2px;
  gap: 2px;
}

.keel-seg-btn {
  border: 0;
  background: transparent;
  color: var(--keel-text-2);
  padding: 4px 10px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms var(--keel-ease), color 140ms var(--keel-ease);
}

.keel-seg-btn.active {
  background: var(--keel-bg);
  color: var(--keel-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.keel-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--keel-text-2);
  cursor: pointer;
  transition: background-color 140ms var(--keel-ease), color 140ms var(--keel-ease);
}

.keel-icon-btn:hover {
  background: var(--keel-surface-2);
  color: var(--keel-text);
}

.keel-card {
  background: var(--keel-bg);
  border: 1px solid var(--keel-border);
  border-radius: var(--keel-radius);
  padding: 12px 14px;
}

.keel-alert {
  border-radius: var(--keel-radius-sm);
  padding: 10px 12px;
  font-size: 12px;
  border: 1px solid var(--keel-border);
  background: var(--keel-warn-bg);
  color: var(--keel-warn);
}

.keel-alert.crit {
  background: var(--keel-crit-bg);
  color: var(--keel-crit);
}

.keel-kpi-big {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.12;
  font-variant-numeric: tabular-nums;
}

.keel-muted { color: var(--keel-text-3); font-size: 12px; }
.keel-num { font-variant-numeric: tabular-nums; }

.keel-bar {
  display: flex;
  height: 7px;
  border-radius: 99px;
  overflow: hidden;
  background: var(--keel-surface-2);
  gap: 2px;
  margin: 10px 0 8px;
}

.keel-bar-seg {
  height: 100%;
  border-radius: 99px;
  transition: opacity 150ms var(--keel-ease);
}

.keel-legend {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
  font-size: 12px;
}

.keel-legend-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.keel-dot {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  flex-shrink: 0;
  display: inline-block;
}

.keel-row-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.keel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--keel-radius-sm);
  background: var(--keel-surface);
  border: 1px solid var(--keel-border);
}

.keel-row-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.keel-row-ico {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--keel-surface-2);
  color: var(--keel-text-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.keel-row-title {
  font-weight: 500;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.keel-row-sub {
  font-size: 11px;
  color: var(--keel-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.keel-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 99px;
  border: 1px solid var(--keel-border-strong);
  background: var(--keel-surface);
  color: var(--keel-text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms var(--keel-ease), opacity 140ms var(--keel-ease);
}

.keel-btn:hover { background: var(--keel-surface-2); }
.keel-btn:disabled { opacity: 0.55; cursor: default; }

.keel-btn-primary {
  background: var(--keel-accent);
  border-color: transparent;
  color: #ffffff;
}
.keel-btn-primary:hover { background: var(--keel-accent-hover); }

.keel-btn-danger {
  color: var(--keel-crit);
  border-color: rgba(220, 38, 38, 0.3);
  background: var(--keel-crit-bg);
}

.keel-btn-sm {
  padding: 4px 10px;
  font-size: 11px;
}

.keel-switch {
  position: relative;
  display: inline-flex;
  width: 34px;
  height: 20px;
  border-radius: 99px;
  border: 0;
  padding: 2px;
  cursor: pointer;
  background: var(--keel-border-strong);
  transition: background-color 160ms var(--keel-ease);
  flex-shrink: 0;
}

.keel-switch[aria-checked="true"] {
  background: var(--keel-accent);
}

.keel-switch-thumb {
  width: 16px;
  height: 16px;
  border-radius: 99px;
  background: #ffffff;
  transform: translateX(0);
  transition: transform 160ms var(--keel-ease);
}

.keel-switch[aria-checked="true"] .keel-switch-thumb {
  transform: translateX(14px);
}

.keel-input {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--keel-radius-sm);
  border: 1px solid var(--keel-border-strong);
  background: var(--keel-bg);
  color: var(--keel-text);
  font-size: 12px;
  outline: none;
}

.keel-input:focus {
  border-color: var(--keel-accent);
}

.keel-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.keel-stat-box {
  background: var(--keel-surface);
  border: 1px solid var(--keel-border);
  border-radius: var(--keel-radius-sm);
  padding: 10px 12px;
}

.keel-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 500;
  background: var(--keel-surface-2);
  color: var(--keel-text-2);
}

.keel-badge.ok { background: var(--keel-ok-bg); color: var(--keel-ok); }
.keel-badge.warn { background: var(--keel-warn-bg); color: var(--keel-warn); }
.keel-badge.crit { background: var(--keel-crit-bg); color: var(--keel-crit); }
.keel-badge.accent { background: var(--keel-accent-soft); color: var(--keel-accent); }

/* Satin 60fps 动感加载器：仅动画 transform 与 opacity */
.sn-ld-arc {
  width: 14px;
  height: 14px;
  border-radius: 99px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  display: inline-block;
  animation: keelSpin 700ms linear infinite;
}

.sn-ld-matrix {
  display: inline-grid;
  grid-template-columns: repeat(2, 5px);
  gap: 2px;
}
.sn-ld-matrix i {
  width: 5px;
  height: 5px;
  border-radius: 1.5px;
  background: var(--keel-accent);
  animation: keelPulse 900ms var(--keel-ease) infinite;
}
.sn-ld-matrix i:nth-child(2) { animation-delay: 140ms; }
.sn-ld-matrix i:nth-child(3) { animation-delay: 280ms; }
.sn-ld-matrix i:nth-child(4) { animation-delay: 420ms; }

@keyframes keelSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes keelPulse {
  0%, 100% { opacity: 0.28; transform: scale(0.84); }
  50% { opacity: 1; transform: scale(1); }
}
`;
}

export function renderHostThemeSyncScript() {
  return `
(function () {
  const params = new URLSearchParams(location.search);
  const forced = params.get('theme');
  if (forced === 'dark' || forced === 'light') {
    document.documentElement.setAttribute('data-theme', forced);
    return;
  }
  const apply = () => {
    try {
      const parentBg = window.parent && window.parent !== window
        ? getComputedStyle(window.parent.document.documentElement).backgroundColor
        : '';
      const m = parentBg.match(/\\d+/g);
      if (m && m.length >= 3) {
        const lum = (Number(m[0]) * 299 + Number(m[1]) * 587 + Number(m[2]) * 114) / 1000;
        document.documentElement.setAttribute('data-theme', lum < 128 ? 'dark' : 'light');
        return;
      }
    } catch {}
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  };
  apply();
  window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', apply);
})();
`;
}

export const SOLAR_ICONS = Object.freeze({
  keel: '<path d="M12 3L20 12L12 21L4 12L12 3Z"/><path d="M12 3V21" class="sn-ic-d"/>',
  refresh: '<path d="M3.7 13v-1.7C3.7 6.7 7.4 3 12 3c3 0 5.7 1.6 7.2 4M2 11.3 3.7 13l1.7-1.7"/><path d="M20.3 11v1.7A8.4 8.4 0 014.7 17M22 12.7 20.3 11l-1.7 1.7" class="sn-ic-d"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2q1.3 0 1.8.2.7.3 1 1l.2.9q0 .8.8 1.4.7.3 1.5 0l.9-.3q.8-.2 1.4.3t1 1.5q.8 1.1.8 1.6.1.7-.4 1.5-.1.3-.7.5-.6.5-.7 1.4t.7 1.4q.6.3.7.5.5.7.4 1.5 0 .5-.7 1.6l-1 1.5a2 2 0 01-1.5.3q-.4 0-.9-.3-.7-.3-1.5 0-.8.5-.8 1.4 0 .5-.2.9a2 2 0 01-1 1q-.5.3-1.8.2t-1.8-.2a2 2 0 01-1-1l-.2-.9q0-.9-.8-1.4-.7-.3-1.5 0l-.9.3q-.8.1-1.4-.3t-1-1.5l-.8-1.6q-.1-.7.4-1.5.1-.2.7-.5.7-.5.7-1.4t-.7-1.4q-.6-.2-.7-.5a2 2 0 01-.4-1.5q0-.5.7-1.6l1-1.5a2 2 0 011.5-.3q.4 0 .9.3.7.3 1.5 0Q9 5 9 4q0-.5.2-.9a2 2 0 011-1z" class="sn-ic-d"/>',
  cpu: '<path d="M10 17h4q2 .1 2.6-.4.5-.6.4-2.6v-4q.1-2-.4-2.6Q16 7 14 7h-4q-2-.1-2.6.4Q7 8 7 10v4q-.1 2 .4 2.6.6.5 2.6.4" class="sn-ic-d"/><path d="M12 20c-3.8 0-5.7 0-6.8-1.2C4 17.7 4 15.8 4 12s0-5.7 1.2-6.8C6.3 4 8.2 4 12 4s5.7 0 6.8 1.2C20 6.3 20 8.2 20 12s0 5.7-1.2 6.8C17.7 20 15.8 20 12 20"/><path d="M4 12H2M22 12h-2M4 9H2M22 9h-2M4 15H2M22 15h-2M12 20v2M12 2v2M9 20v2M9 2v2M15 20v2M15 2v2" class="sn-ic-d"/>',
  folder: '<path d="M18 10h-5" class="sn-ic-d"/><path d="m11 4-.6-.6L10 3a4 4 0 00-2.3-1H5.3A4 4 0 002 5.4V14c0 3.8 0 5.7 1.2 6.8C4.3 22 6.2 22 10 22h4c3.8 0 5.7 0 6.8-1.2 1.2-1.1 1.2-3 1.2-6.8v-2.2q.2-3.7-.8-4.8l-.2-.2q-1-1-4.8-.8h-.4q-1.5 0-2.2-.2l-.9-.3z"/>',
  activity: '<path d="M2 15h3l1.2.1 1 .8 1.1 1.2q.6.6.8.6.4 0 .7-.7l3.7-5q.4-.7.7-.7.4 0 .8.6l1.8 2 1 1 1.3.1H22"/><path d="M2 12c0-4.7 0-7 1.5-8.5C4.9 2 7.3 2 12 2s7 0 8.5 1.5C22 4.9 22 7.3 22 12s0 7-1.5 8.5C19.1 22 16.7 22 12 22s-7 0-8.5-1.5C2 19.1 2 16.7 2 12" class="sn-ic-d"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>'
});

export function renderIcon(name, size = 15) {
  return `<svg class="sn-ic" data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SOLAR_ICONS[name] || ''}</svg>`;
}

const LOADER_BODIES = {
  matrix: '<i></i>'.repeat(9),
  arc: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="sn-ld-tr" cx="12" cy="12" r="9"/><circle class="sn-ld-hd" cx="12" cy="12" r="9"/></svg>'
};

export function renderLoader(kind = 'arc', size = 'xs') {
  const variant = Object.hasOwn(LOADER_BODIES, kind) ? kind : 'arc';
  return `<span class="sn-ld sn-ld-${variant} sn-${size}" aria-hidden="true">${LOADER_BODIES[variant]}</span>`;
}

/**
 * 清洗 Electron 调试页标题：剥离 data:text/html、plugin://、?token= 等原始协议字符串，防止二次转义污染 UI。
 */
export function humanizePageTarget(target = {}) {
  const rawTitle = String(target.title || '').trim();
  const rawUrl = String(target.url || '').trim();
  const probe = rawTitle || rawUrl;

  if (/^data:text\/html/i.test(rawUrl) || /^<!doctype\s+html|^<html\b/i.test(rawTitle) || /^&lt;!doctype/i.test(rawTitle)) {
    return '内置动态视图';
  }
  const pluginMatch = /^plugin:\/\/([^/?#]+)/i.exec(rawUrl) || /^plugin:\/\/([^/?#]+)/i.exec(rawTitle);
  if (pluginMatch) {
    const slug = pluginMatch[1].replace(/-\d+$/, '').split('--')[0];
    if (slug.includes('keel')) return 'Keel 控制面板';
    if (slug.includes('memory-guard')) return 'Memory Guard 面板';
    if (slug.includes('spotlight')) return 'Session Spotlight 面板';
    if (slug.includes('powertools')) return 'Powertools 面板';
    return `${slug.replace(/^agy-/, '')} 插件面板`;
  }
  const localMatch = /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost):(\d+)/i.exec(rawUrl);
  if (localMatch && (!rawTitle || /^https?:\/\//i.test(rawTitle))) {
    return `本地页面 (${localMatch[1]} 端口)`;
  }
  if (/^about:(?:blank|srcdoc)$/i.test(probe)) return '空白内嵌页';
  if (/^devtools:\/\//i.test(rawUrl)) return '开发者工具';

  const cleaned = rawTitle
    .replace(/\s*-\s*Outside of Project\s*-\s*Antigravity$/i, '')
    .replace(/\s*-\s*Antigravity$/i, '')
    .replace(/\?token=[^&\s]+/gi, '')
    .trim();
  return cleaned ? cleaned.slice(0, 48) : 'Antigravity 主窗口';
}

/**
 * Satin 严格规范基础样式表：
 * - @layer reset, satin 分层
 * - 全部语义令牌归入 --sn-*（浅色纯白+冰蓝 #2F75C3；深色高对比石墨，弱字对比度 >= 4.5:1）
 * - 全部按钮使用 .sn-btn，输入框使用 .sn-input，严禁裸控件、严禁左侧竖条、严禁裸 ease
 */
export function renderFoundationCss() {
  return `
@layer reset, satin;
@layer reset {
  * { box-sizing: border-box; margin: 0; padding: 0; }
}
@layer satin {
  :root {
    --sn-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
    --sn-mono: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
    --sn-ease-out: cubic-bezier(0, 0, .58, 1);
    --sn-ease-out-strong: cubic-bezier(.22, 1, .36, 1);
    --sn-ease-in: cubic-bezier(.42, 0, 1, 1);
    --sn-ease-in-out: cubic-bezier(.42, 0, .58, 1);
    --sn-ease-overshoot: cubic-bezier(.34, 1.56, .64, 1);
    --sn-r-sm: 6px;
    --sn-r-md: 8px;
    --sn-r-lg: 12px;
    --sn-r-full: 9999px;
  }

  :root, [data-theme="light"] {
    color-scheme: light;
    --sn-canvas: var(--background, #ffffff);
    --sn-raised: var(--card, #ffffff);
    --sn-sunken: var(--sidebar, #f8f9fa);
    --sn-label: var(--foreground, #0a0a0c);
    --sn-label2: var(--secondary-foreground, #3f3f46);
    --sn-label3: var(--muted-foreground, #636770);
    --sn-accent: var(--primary, #2f75c3);
    --sn-accent-hover: #2564ab;
    --sn-on-primary: var(--primary-foreground, #ffffff);
    --sn-accent-tint: rgba(47, 117, 195, .10);
    --sn-line: rgba(10, 10, 12, .08);
    --sn-line-control: rgba(10, 10, 12, .14);
    --sn-focus: rgba(47, 117, 195, .42);
    --sn-pill-bg: rgba(10, 10, 12, .055);
    --sn-pill-hover: rgba(10, 10, 12, .095);
    --sn-seg-track: rgba(10, 10, 12, .055);
    --sn-seg-thumb: #ffffff;
    --sn-seg-shadow: 0 1px 2px rgba(10, 10, 12, .08), 0 0 0 .5px rgba(10, 10, 12, .06);
    --sn-success: #1f883d;
    --sn-success-bg: rgba(31, 136, 61, .10);
    --sn-warning: #b25000;
    --sn-warning-bg: rgba(178, 80, 0, .09);
    --sn-danger: #d92d20;
    --sn-danger-bg: rgba(217, 45, 32, .09);
    --sn-viz-1: #2f75c3;
    --sn-viz-2: #6d9cd2;
    --sn-viz-3: #9aa5b4;
    --sn-viz-4: #cbd5e1;
    --sn-viz-5: #c97a2b;
    --sn-hm-1: rgba(47, 117, 195, .24);
    --sn-hm-2: rgba(47, 117, 195, .48);
    --sn-hm-3: rgba(47, 117, 195, .74);
  }

  [data-theme="dark"] {
    color-scheme: dark;
    --sn-canvas: var(--background, #141519);
    --sn-raised: var(--card, #1b1d23);
    --sn-sunken: var(--sidebar, #20232b);
    --sn-label: var(--foreground, #f4f4f6);
    --sn-label2: var(--secondary-foreground, #c7ccd6);
    --sn-label3: var(--muted-foreground, #98a1b0);
    --sn-accent: var(--primary, #589be6);
    --sn-accent-hover: #6faae9;
    --sn-on-primary: var(--primary-foreground, #0b1220);
    --sn-accent-tint: rgba(88, 155, 230, .14);
    --sn-line: rgba(255, 255, 255, .09);
    --sn-line-control: rgba(255, 255, 255, .15);
    --sn-focus: rgba(88, 155, 230, .5);
    --sn-pill-bg: rgba(255, 255, 255, .08);
    --sn-pill-hover: rgba(255, 255, 255, .14);
    --sn-seg-track: rgba(0, 0, 0, .28);
    --sn-seg-thumb: #363c4a;
    --sn-seg-shadow: inset 0 1px 0 rgba(255, 255, 255, .12), 0 1px 3px rgba(0, 0, 0, .45);
    --sn-success: #30d158;
    --sn-success-bg: rgba(48, 209, 88, .14);
    --sn-warning: #fbbf24;
    --sn-warning-bg: rgba(251, 191, 36, .12);
    --sn-danger: #ff6961;
    --sn-danger-bg: rgba(255, 105, 97, .14);
    --sn-viz-1: #589be6;
    --sn-viz-2: #88b6ea;
    --sn-viz-3: #6c7483;
    --sn-viz-4: #474d59;
    --sn-viz-5: #e29d4b;
    --sn-hm-1: rgba(88, 155, 230, .24);
    --sn-hm-2: rgba(88, 155, 230, .48);
    --sn-hm-3: rgba(88, 155, 230, .74);
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme]) {
      color-scheme: dark;
      --sn-canvas: var(--background, #141519);
      --sn-raised: var(--card, #1b1d23);
      --sn-sunken: var(--sidebar, #20232b);
      --sn-label: var(--foreground, #f4f4f6);
      --sn-label2: var(--secondary-foreground, #c7ccd6);
      --sn-label3: var(--muted-foreground, #98a1b0);
      --sn-accent: var(--primary, #589be6);
      --sn-accent-hover: #6faae9;
      --sn-on-primary: var(--primary-foreground, #0b1220);
      --sn-accent-tint: rgba(88, 155, 230, .14);
      --sn-line: rgba(255, 255, 255, .09);
      --sn-line-control: rgba(255, 255, 255, .15);
      --sn-focus: rgba(88, 155, 230, .5);
      --sn-pill-bg: rgba(255, 255, 255, .08);
      --sn-pill-hover: rgba(255, 255, 255, .14);
      --sn-seg-track: rgba(0, 0, 0, .28);
      --sn-seg-thumb: #363c4a;
      --sn-seg-shadow: inset 0 1px 0 rgba(255, 255, 255, .12), 0 1px 3px rgba(0, 0, 0, .45);
      --sn-success: #30d158;
      --sn-success-bg: rgba(48, 209, 88, .14);
      --sn-warning: #fbbf24;
      --sn-warning-bg: rgba(251, 191, 36, .12);
      --sn-danger: #ff6961;
      --sn-danger-bg: rgba(255, 105, 97, .14);
      --sn-viz-1: #589be6;
      --sn-viz-2: #88b6ea;
      --sn-viz-3: #6c7483;
      --sn-viz-4: #474d59;
      --sn-viz-5: #e29d4b;
      --sn-hm-1: rgba(88, 155, 230, .24);
      --sn-hm-2: rgba(88, 155, 230, .48);
      --sn-hm-3: rgba(88, 155, 230, .74);
    }
  }

  html, body {
    background: var(--sn-canvas);
    color: var(--sn-label);
    font: 400 13px/1.48 var(--sn-sans);
    -webkit-font-smoothing: antialiased;
  }

  .sn-ic { flex: none; display: block; }
  .sn-ic .sn-ic-d { opacity: .72; }

  .sn-btn {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border-radius: var(--sn-r-full);
    font: 500 12px/1 var(--sn-sans);
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    user-select: none;
    color: var(--sn-label);
    background: var(--sn-pill-bg);
    transition: transform 110ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), opacity 140ms var(--sn-ease-out);
  }
  .sn-btn.sn-sm { height: 26px; padding: 0 10px; font-size: 12px; }
  .sn-btn.sn-primary { background: var(--sn-accent); color: var(--sn-on-primary); }
  .sn-btn.sn-primary:hover:not(:disabled) { background: var(--sn-accent-hover); }
  .sn-btn.sn-secondary { background: var(--sn-pill-bg); color: var(--sn-label); }
  .sn-btn.sn-secondary:hover:not(:disabled) { background: var(--sn-pill-hover); }
  .sn-btn.sn-ghost { background: transparent; color: var(--sn-label2); }
  .sn-btn.sn-ghost:hover:not(:disabled) { background: var(--sn-pill-bg); color: var(--sn-label); }
  .sn-btn.sn-danger-soft { background: var(--sn-danger-bg); color: var(--sn-danger); }
  .sn-btn.sn-ibtn { width: 28px; height: 28px; padding: 0; border-radius: var(--sn-r-md); }
  .sn-btn:active:not(:disabled) { transform: scale(.96); }
  .sn-btn:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
  .sn-btn:disabled { opacity: .45; cursor: not-allowed; transform: none; }

  .sn-seg {
    display: inline-flex;
    align-items: center;
    background: var(--sn-seg-track);
    border-radius: var(--sn-r-full);
    padding: 2px;
    gap: 2px;
    flex-shrink: 0;
  }
  .sn-seg .sn-btn {
    height: 24px;
    padding: 0 10px;
    background: transparent;
    color: var(--sn-label2);
    font-size: 12px;
  }
  .sn-seg .sn-btn.active {
    background: var(--sn-seg-thumb);
    color: var(--sn-label);
    box-shadow: var(--sn-seg-shadow);
  }

  .sn-switch {
    all: unset;
    box-sizing: border-box;
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 34px;
    height: 20px;
    padding: 2px;
    border-radius: var(--sn-r-full);
    background: var(--sn-line-control);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 160ms var(--sn-ease-in-out);
  }
  .sn-switch[aria-checked="true"] { background: var(--sn-accent); }
  .keel-switch-thumb {
    width: 16px;
    height: 16px;
    border-radius: var(--sn-r-full);
    background: var(--sn-on-primary);
    transform: translateX(0);
    transition: transform 180ms var(--sn-ease-overshoot);
  }
  .sn-switch[aria-checked="true"] .keel-switch-thumb { transform: translateX(14px); }

  .sn-input {
    width: 100%;
    min-width: 0;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--sn-r-md);
    border: 1px solid var(--sn-line-control);
    background: var(--sn-canvas);
    color: var(--sn-label);
    font: 400 12px/1 var(--sn-sans);
    outline: none;
    transition: border-color 140ms var(--sn-ease-out);
  }
  .sn-input:focus { border-color: var(--sn-accent); }

  .sn-ld {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 14px;
    height: 14px;
    color: currentColor;
    flex: none;
  }
  .sn-ld-matrix { grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 1px; }
  .sn-ld-matrix > i {
    display: block; width: 100%; height: 100%; border-radius: 50%; background: var(--sn-accent);
    animation: sn-ld-mat 1.1s var(--sn-ease-in-out) infinite;
  }
  .sn-ld-matrix > i:nth-child(2), .sn-ld-matrix > i:nth-child(4) { animation-delay: .11s; }
  .sn-ld-matrix > i:nth-child(3), .sn-ld-matrix > i:nth-child(5), .sn-ld-matrix > i:nth-child(7) { animation-delay: .22s; }
  .sn-ld-matrix > i:nth-child(6), .sn-ld-matrix > i:nth-child(8) { animation-delay: .33s; }
  .sn-ld-matrix > i:nth-child(9) { animation-delay: .44s; }
  @keyframes sn-ld-mat { 0%, 100% { transform: scale(.4); opacity: .24; } 38% { transform: scale(1); opacity: 1; } }

  .sn-ld-arc > svg { width: 100%; height: 100%; animation: sn-spin-ld 1.2s linear infinite; }
  .sn-ld-arc .sn-ld-tr { fill: none; stroke: currentColor; stroke-width: 2.2; opacity: .2; }
  .sn-ld-arc .sn-ld-hd { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-dasharray: 26 60; }
  @keyframes sn-spin-ld { to { transform: rotate(1turn); } }

  .keel-shell { min-height: 100vh; display: flex; flex-direction: column; padding: 12px 16px 16px; gap: 12px; }
  .keel-topbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .keel-card { background: var(--sn-raised); border: 1px solid var(--sn-line); border-radius: var(--sn-r-lg); padding: 12px 14px; }
  .keel-alert { border-radius: var(--sn-r-md); padding: 10px 12px; font-size: 12px; background: var(--sn-warning-bg); color: var(--sn-warning); }
  .keel-alert.crit { background: var(--sn-danger-bg); color: var(--sn-danger); }
  .keel-alert.ok { background: var(--sn-success-bg); color: var(--sn-success); }
  .keel-kpi-big { font-size: 28px; font-weight: 600; letter-spacing: -0.025em; line-height: 1.12; font-variant-numeric: tabular-nums; color: var(--sn-label); }
  .keel-muted { color: var(--sn-label3); font-size: 12px; }
  .keel-num { font-variant-numeric: tabular-nums; }
  .keel-nowrap { white-space: nowrap; flex-shrink: 0; }

  .keel-bar { display: flex; height: 8px; border-radius: var(--sn-r-full); overflow: hidden; background: var(--sn-sunken); gap: 2px; margin: 12px 0 8px; }
  .keel-bar-seg { height: 100%; border-radius: var(--sn-r-full); transition: opacity 150ms var(--sn-ease-out); }
  .keel-legend { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; font-size: 12px; color: var(--sn-label2); }
  .keel-legend-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .keel-dot { width: 7px; height: 7px; border-radius: var(--sn-r-full); flex-shrink: 0; display: inline-block; }

  .keel-row-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
  .keel-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: var(--sn-r-md); background: var(--sn-sunken); border: 1px solid var(--sn-line); }
  .keel-row-left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
  .keel-row-ico { width: 28px; height: 28px; border-radius: var(--sn-r-md); background: var(--sn-pill-bg); color: var(--sn-label2); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .keel-row-title { font-weight: 500; font-size: 13px; color: var(--sn-label); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .keel-row-sub { font-size: 11px; color: var(--sn-label3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .keel-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .keel-stat-box { background: var(--sn-sunken); border: 1px solid var(--sn-line); border-radius: var(--sn-r-md); padding: 10px 12px; }
  .keel-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: var(--sn-r-full); font-size: 11px; font-weight: 500; white-space: nowrap; flex-shrink: 0; background: var(--sn-pill-bg); color: var(--sn-label2); }
  .keel-badge.ok { background: var(--sn-success-bg); color: var(--sn-success); }
  .keel-badge.warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
  .keel-badge.crit { background: var(--sn-danger-bg); color: var(--sn-danger); }
  .keel-badge.accent { background: var(--sn-accent-tint); color: var(--sn-accent); }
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
  } else {
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', function (e) {
      document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light');
    });
  }
  window.addEventListener('message', function (ev) {
    const msg = ev && ev.data;
    if (!msg || msg.type !== 'theme-change' || !msg.payload || !msg.payload.cssVariables) return;
    const vars = msg.payload.cssVariables;
    for (const k in vars) {
      document.documentElement.style.setProperty(k, vars[k]);
    }
    const bg = vars['--background'] || '';
    const m = bg.match(/\\d+/g);
    if (m && m.length >= 3) {
      const lum = (Number(m[0]) * 299 + Number(m[1]) * 587 + Number(m[2]) * 114) / 1000;
      document.documentElement.setAttribute('data-theme', lum < 128 ? 'dark' : 'light');
    }
  });
})();
`;
}

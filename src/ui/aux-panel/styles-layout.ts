export function renderAuxLayoutCss(): string {
  return `
      html, body { height: 100%; overflow: hidden; overscroll-behavior-y: none; }
      .sn-seg .sn-thumb:not(.is-ready), .keel-pg-nav .keel-pg-thumb:not(.is-ready) { opacity: 0; }
      .mg-shell { position: relative; height: 100dvh; overflow: hidden; background: var(--sn-canvas); }

      /* 全宽悬浮高斯模糊毛玻璃顶栏：滚动内容平滑滑过顶栏下方 */
      .mg-head {
        position: absolute; top: 0; left: 0; right: 0; z-index: 20;
        background: var(--sn-glass-head);
        -webkit-backdrop-filter: blur(22px) saturate(180%);
        backdrop-filter: blur(22px) saturate(180%);
        border-bottom: 1px solid transparent;
        transition: border-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out);
      }
      .mg-head.is-scrolled {
        border-bottom-color: var(--sn-line);
        box-shadow: 0 4px 16px rgba(0, 0, 0, .035);
      }
      [data-theme="dark"] .mg-head.is-scrolled {
        border-bottom-color: rgba(255, 255, 255, .13);
        box-shadow: 0 4px 18px rgba(0, 0, 0, .34);
      }
      .mg-head-in {
        max-width: 1120px; margin: 0 auto; width: 100%; min-height: 52px;
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 16px 11px;
      }
      .mg-tab-dot { width: 5px; height: 5px; border-radius: var(--sn-r-full); background: var(--sn-warning); flex: none; }
      .mg-tab-dot[data-status="CRITICAL"] { background: var(--sn-danger); }
      .mg-upd-dot { position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--sn-accent); box-shadow: 0 0 0 1.5px var(--sn-canvas); pointer-events: none; }
      .mg-tools { display: flex; align-items: center; gap: 2px; flex: none; }
      .mg-tools-sep { width: 1px; height: 14px; background: var(--sn-line); margin: 0 3px; flex: none; }

      .mg-body { height: 100%; overflow-y: auto; padding: 60px 16px 28px; }
      .mg-body.is-table-view { overflow: hidden; display: flex; flex-direction: column; padding: 58px 16px 14px; }
      .mg-pane { max-width: 960px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; gap: 14px; }
      .mg-pane.is-narrow { max-width: 680px; }
      .mg-pane.is-table-pane { max-width: 1120px; flex: 1; min-height: 0; overflow: hidden; gap: 10px; }
      .mg-pane.is-entering, .keel-tab-stage.is-entering { animation: mg-pane-in 210ms var(--sn-ease-out-strong); }
      .keel-tab-stage { display: flex; flex-direction: column; gap: 14px; }

      /* 宿主调试端口未连接提示条 */
      .mg-cdp-banner {
        max-width: 960px; margin: 0 auto 12px; width: 100%;
        display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
        padding: 10px 14px; border-radius: var(--sn-r-lg);
        background: var(--sn-warning-bg); color: var(--sn-warning);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-warning) 24%, transparent);
      }
      .mg-cdp-banner[hidden] { display: none; }
      .mg-cdp-body { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
      .mg-cdp-ic { display: inline-grid; place-items: center; flex: none; color: var(--sn-warning); }
      .mg-cdp-copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .mg-cdp-title { font: 600 12.5px/17px var(--sn-sans); color: var(--sn-label); }
      .mg-cdp-sub { font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label2); }
      .mg-cdp-btn { flex: none; }

      /* 可展开白话提醒卡片 */
      .mg-alert-card {
        border-radius: var(--sn-r-lg);
        background: var(--sn-warning-bg); color: var(--sn-warning);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-warning) 22%, transparent);
        padding: 4px;
      }
      .mg-alert-card[data-level="CRITICAL"] {
        background: var(--sn-danger-bg); color: var(--sn-danger-ink);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 25%, transparent);
      }
      .mg-alert-card[data-level="SETTLED"] {
        background: var(--sn-success-bg); color: var(--sn-success);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-success) 24%, transparent);
      }
      .mg-alert-top { display: flex; align-items: center; gap: 4px; }
      .mg-alert-hd {
        all: unset; box-sizing: border-box; flex: 1; min-width: 0;
        display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 8px; cursor: pointer;
        font: 500 12px/17px var(--sn-sans); transition: background-color 130ms var(--sn-ease-out);
      }
      .mg-alert-quick { flex: none; margin-right: 4px; min-width: 74px; }
      @media (hover: hover) { .mg-alert-hd:hover { background: var(--sn-row-hover); } }
      .mg-alert-txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sn-label); font-weight: 500; }
      .mg-alert-more { font: 500 11px/1 var(--sn-sans); opacity: .88; flex: none; }
      .mg-alert-chev { display: inline-grid; place-items: center; opacity: .72; flex: none; transition: transform 180ms var(--sn-ease-out-strong), opacity 130ms var(--sn-ease-out); }
      .mg-alert-card.is-open .mg-alert-chev { transform: rotate(180deg); opacity: 1; }

      /* 告警详情 Satin 毛玻璃锚定浮窗：悬浮于告警条正下方，不推挤下方内容 */
      .mg-alert-pop {
        position: fixed; z-index: 9996;
        display: flex; flex-direction: column;
        border-radius: 14px;
        background: var(--sn-overlay);
        -webkit-backdrop-filter: blur(22px) saturate(180%);
        backdrop-filter: blur(22px) saturate(180%);
        box-shadow: var(--sn-menu-shadow);
        color: var(--sn-label);
        transform-origin: top center;
        opacity: 0; scale: .97; translate: 0 -6px;
        pointer-events: none; visibility: hidden;
        overflow: hidden;
        transition: opacity 150ms var(--sn-ease-out), scale 150ms var(--sn-ease-out), translate 150ms var(--sn-ease-out), visibility 0s linear 150ms;
      }
      .mg-alert-pop.is-open {
        opacity: 1; scale: 1; translate: 0 0;
        pointer-events: auto; visibility: visible;
        transition: opacity 160ms var(--sn-ease-out), scale 220ms var(--sn-ease-out-strong), translate 220ms var(--sn-ease-out-strong), visibility 0s;
      }
      .mg-alert-pop-hd {
        display: flex; align-items: center; gap: 7px; flex: none;
        padding: 9px 10px 8px 14px;
        border-bottom: 1px solid var(--sn-line);
      }
      .mg-alert-pop-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--sn-warning); }
      .mg-alert-pop[data-level="CRITICAL"] .mg-alert-pop-dot { background: var(--sn-danger); }
      .mg-alert-pop[data-level="SETTLED"] .mg-alert-pop-dot { background: var(--sn-success); }
      .mg-alert-pop-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 12.5px/18px var(--sn-sans); color: var(--sn-label); }
      .mg-alert-pop-badge {
        flex: none; padding: 2px 7px; border-radius: var(--sn-r-full);
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 500 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums;
      }
      .mg-alert-pop[data-level="CRITICAL"] .mg-alert-pop-badge { background: var(--sn-danger-bg); color: var(--sn-danger-ink); }
      .mg-alert-pop[data-level="WARN"] .mg-alert-pop-badge { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .mg-alert-pop[data-level="SETTLED"] .mg-alert-pop-badge { background: var(--sn-success-bg); color: var(--sn-success); }
      .mg-alert-pop-x { flex: none; --sn-h: 24px; width: 24px; height: 24px; padding: 0; border-radius: 7px; color: var(--sn-label3); }
      .mg-alert-list {
        display: flex; flex-direction: column; gap: 4px;
        padding: 8px 10px 12px;
        overflow-y: auto; overscroll-behavior: contain; min-height: 0;
      }
      .mg-alert-list::-webkit-scrollbar { width: 5px; }
      .mg-alert-list::-webkit-scrollbar-track { margin: 4px 0 8px; background: transparent; }
      .mg-alert-list::-webkit-scrollbar-thumb { border-radius: 99px; background: color-mix(in srgb, var(--sn-label) 18%, transparent); }
      .mg-alert-item { display: flex; flex-direction: column; gap: 8px; padding: 6px 4px; }
      .mg-alert-item + .mg-alert-item { border-top: 1px solid var(--sn-line); padding-top: 11px; margin-top: 2px; }
      .mg-alert-item-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .mg-alert-lvl-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--sn-warning); }
      .mg-alert-item[data-level="CRITICAL"] .mg-alert-lvl-dot { background: var(--sn-danger); }
      .mg-alert-item-t { font: 500 12px/17px var(--sn-sans); color: var(--sn-label); min-width: 0; }
      .mg-alert-item-d { font: 400 11.5px/17px var(--sn-sans); color: var(--sn-label2); }
      .mg-alert-metrics { display: flex; flex-wrap: wrap; gap: 5px; }
      .mg-alert-chip {
        display: inline-flex; align-items: baseline; gap: 5px; padding: 3px 8px; border-radius: 6px;
        background: var(--sn-pill-bg);
        box-shadow: inset 0 0 0 1px var(--sn-line);
        font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums;
      }
      .mg-alert-chip-k { color: var(--sn-label3); }
      .mg-alert-chip-v { font-weight: 500; color: var(--sn-label); }
      .mg-alert-chip.is-warn .mg-alert-chip-v { color: var(--sn-warning); }
      .mg-alert-chip.is-crit .mg-alert-chip-v { color: var(--sn-danger-ink); }
      .mg-alert-chip.is-ok .mg-alert-chip-v { color: var(--sn-success); }
      .mg-alert-sublist {
        display: flex; flex-direction: column; border-radius: 8px; overflow: hidden;
        background: color-mix(in srgb, var(--sn-raised) 74%, transparent);
        box-shadow: inset 0 0 0 1px var(--sn-line);
      }
      .mg-alert-subrow {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 6px 9px; min-width: 0;
      }
      .mg-alert-subrow + .mg-alert-subrow { border-top: 1px solid var(--sn-line); }
      .mg-alert-sub-l { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
      .mg-alert-sub-t { font: 500 11.5px/16px var(--sn-sans); color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-alert-sub-s { font: 400 10.5px/14px var(--sn-sans); color: var(--sn-label3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-alert-sub-m { flex: none; font: 500 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2); white-space: nowrap; }
      .mg-alert-subrow.is-warn .mg-alert-sub-m { color: var(--sn-warning); }
      .mg-alert-subrow.is-crit .mg-alert-sub-m { color: var(--sn-danger-ink); }
      .mg-alert-item-foot { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; padding-top: 2px; }
      .mg-alert-act { flex: none; min-width: 74px; }
      .mg-alert-sec { flex: none; }

      /* 纯白发丝描边单层卡片 */
      .mg-card {
        background: var(--sn-raised); border-radius: var(--sn-r-lg);
        box-shadow: var(--sn-card-shadow); padding: 14px 16px;
        display: flex; flex-direction: column; gap: 12px;
      }
      .keel-card-hd { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }

      /* 监控总览 */
      .mg-hero-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-kicker { font: 500 12px/16px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .mg-swap-note { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-hero-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: -4px; }
      .mg-hero-left { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; }
      .mg-hero-num { font: 600 30px/34px var(--sn-sans); letter-spacing: -.028em; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-hero-unit { font: 500 13px/20px var(--sn-sans); color: var(--sn-label3); }
      .mg-delta-badge { margin-left: 4px; padding: 2px 7px; border-radius: var(--sn-r-full); background: var(--sn-success-bg); color: var(--sn-success); font: 500 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; animation: mg-delta-pop 2.6s var(--sn-ease-out) forwards; }
      .mg-hero-sub { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }

      .mg-bar-wrap { display: flex; flex-direction: column; gap: 10px; }
      .mg-seg-bar { display: flex; align-items: stretch; gap: 3px; height: 7px; width: 100%; }
      .mg-seg-piece { min-width: 6px; border-radius: var(--sn-r-full); cursor: pointer; transition: flex-grow 420ms var(--sn-ease-out-strong), opacity 150ms var(--sn-ease-out), transform 160ms var(--sn-ease-out-strong); }
      .mg-seg-piece[data-part="ls"] { background: var(--sn-viz-1); }
      .mg-seg-piece[data-part="ren"] { background: var(--sn-viz-2); }
      .mg-seg-piece[data-part="gpu"] { background: var(--sn-viz-3); }
      .mg-seg-piece[data-part="sc"] { background: var(--sn-viz-4); }
      .mg-seg-piece[data-part="task"] { background: var(--sn-viz-5); }
      .mg-seg-bar[data-hover] .mg-seg-piece { opacity: .28; }
      .mg-seg-bar[data-hover="ls"] .mg-seg-piece[data-part="ls"],
      .mg-seg-bar[data-hover="ren"] .mg-seg-piece[data-part="ren"],
      .mg-seg-bar[data-hover="gpu"] .mg-seg-piece[data-part="gpu"],
      .mg-seg-bar[data-hover="sc"] .mg-seg-piece[data-part="sc"],
      .mg-seg-bar[data-hover="task"] .mg-seg-piece[data-part="task"] { opacity: 1; transform: scaleY(1.32); }

      .mg-legend-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; }
      .mg-legend-item {
        all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 8px; margin: 0 -8px; border-radius: 7px; font: 400 12px/18px var(--sn-sans); color: var(--sn-label2); cursor: pointer;
        transition: opacity 150ms var(--sn-ease-out), background-color 130ms var(--sn-ease-out), color 130ms var(--sn-ease-out);
      }
      @media (hover: hover) { .mg-legend-item:hover { background: var(--sn-row-hover); color: var(--sn-label); } }
      .mg-legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .mg-swatch { width: 7px; height: 7px; border-radius: var(--sn-r-full); flex: none; }
      .mg-swatch.ls { background: var(--sn-viz-1); } .mg-swatch.ren { background: var(--sn-viz-2); } .mg-swatch.gpu { background: var(--sn-viz-3); } .mg-swatch.sc { background: var(--sn-viz-4); } .mg-swatch.task { background: var(--sn-viz-5); }
      .mg-legend-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-legend-val { font-weight: 500; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; flex: none; }
      .mg-legend-grid[data-hover] .mg-legend-item { opacity: .4; }
      .mg-legend-grid[data-hover="ls"] .mg-legend-item[data-part="ls"],
      .mg-legend-grid[data-hover="ren"] .mg-legend-item[data-part="ren"],
      .mg-legend-grid[data-hover="gpu"] .mg-legend-item[data-part="gpu"],
      .mg-legend-grid[data-hover="sc"] .mg-legend-item[data-part="sc"],
      .mg-legend-grid[data-hover="task"] .mg-legend-item[data-part="task"] { opacity: 1; color: var(--sn-label); }

      /* 纯净裸图标 */
      .mg-ic-naked {
        width: 20px; height: 20px; display: grid; place-items: center; flex: none;
        color: var(--sn-label3); transition: color 140ms var(--sn-ease-out);
      }
      .mg-health-card { padding: 4px 16px; gap: 0; }
      .mg-metric-row { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: center; gap: 12px; padding: 11px 0; }
      .mg-metric-row + .mg-metric-row { border-top: 1px solid var(--sn-line); }
      @media (hover: hover) { .mg-metric-row:hover .mg-ic-naked, .mg-proc-row:hover .mg-ic-naked { color: var(--sn-label); } }
      .mg-metric-content { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .mg-metric-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-metric-name { font: 500 12.5px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-metric-val { font: 600 12.5px/18px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-metric-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .mg-metric-sub-left { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-metric-sub-right { flex: none; white-space: nowrap; }
      .mg-limit-link { all: unset; cursor: pointer; font: 500 11px/16px var(--sn-sans); white-space: nowrap; padding: 1px 6px; margin-right: -6px; border-radius: 5px; transition: background-color 120ms var(--sn-ease-out); }
      @media (hover: hover) { .mg-limit-link:hover { background: var(--sn-pill-bg); } }
      .mg-meter { height: 4px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; margin: 2px 0; }
      .mg-meter-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transform: scaleX(0); transition: transform 320ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out); }
      .mg-meter-fill[data-tone="warn"] { background: var(--sn-warning); }
      .mg-meter-fill[data-tone="crit"] { background: var(--sn-danger); }

      /* 平滑趋势图布局 */
      .mg-chart-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-sec-label { font: 600 13px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-chart-readout { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-chart-layout { display: grid; grid-template-columns: minmax(0, 1fr) 48px; gap: 8px; align-items: stretch; }
      .mg-chart-box { position: relative; height: 104px; width: 100%; }
      .mg-chart-box svg { display: block; width: 100%; height: 100%; overflow: visible; }
      .keel-chart-y { display: flex; flex-direction: column; justify-content: space-between; padding: 4px 0; text-align: right; font: 400 10.5px/12px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-chart-dot { position: absolute; width: 7px; height: 7px; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; opacity: 0; border: 1.5px solid var(--sn-raised); transition: opacity 120ms var(--sn-ease-out); }
      .keel-chart-dot.is-mem { background: var(--sn-viz-1); }
      .keel-chart-dot.is-fd { background: var(--sn-viz-3); width: 6px; height: 6px; }
      .keel-chart-dot.is-on { opacity: 1; }
      .keel-axis-x { display: flex; align-items: center; justify-content: space-between; padding-right: 56px; margin-top: -6px; font: 400 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .mg-chart-foot { display: flex; align-items: center; gap: 14px; font: 400 11px/16px var(--sn-sans); color: var(--sn-label3); }
      .mg-chart-key { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
      .mg-line-key { width: 12px; height: 2px; border-radius: var(--sn-r-full); background: var(--sn-viz-1); }
      .mg-line-key.fd { height: 0; border-top: 1.5px dashed var(--sn-viz-3); border-radius: 0; background: none; }

      .mg-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .mg-actions .sn-btn { width: 100%; height: 36px; border-radius: 9px; }

      /* 系统进程分组卡片 */
      .mg-group { display: flex; flex-direction: column; gap: 7px; }
      .mg-group-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 2px; }
      .mg-group-title { font: 600 12px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .mg-group-meta { display: inline-flex; align-items: center; gap: 6px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-list-card { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); padding: 6px; }
      .mg-proc-row { display: grid; grid-template-columns: 20px minmax(0, 1fr) 66px minmax(52px, auto); align-items: center; gap: 10px; padding: 9px 10px; border-radius: 6px; transition: background-color 140ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out), opacity 180ms var(--sn-ease-out); }
      .mg-proc-row.is-core { grid-template-columns: 20px minmax(0, 1fr) 74px; }
      .mg-proc-row + .mg-proc-row { position: relative; }
      .mg-proc-row + .mg-proc-row::before { content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px; background: var(--sn-line); pointer-events: none; transition: opacity 120ms var(--sn-ease-out); }
      @media (hover: hover) {
        .mg-proc-row:hover { background: var(--sn-row-hover); }
        .mg-proc-row:hover::before, .mg-proc-row:hover + .mg-proc-row::before { opacity: 0; }
      }
      .mg-proc-row.is-flash { animation: mg-row-flash 950ms var(--sn-ease-out); }
      .mg-row-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; text-align: left; }
      .mg-row-title-line { display: flex; align-items: center; gap: 5px; min-width: 0; }
      .mg-row-title { font: 500 12.5px/18px var(--sn-sans); color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-tag { flex: none; padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/14px var(--sn-sans); }
      .mg-row-tag.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .mg-row-sub { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-metric { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
      .mg-mem { font: 600 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-mini-bar { display: block; width: 52px; height: 3px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .mg-mini-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transition: transform 320ms var(--sn-ease-out-strong); }
      .mg-row-act { display: flex; align-items: center; justify-content: flex-end; }
      .mg-row-act .sn-btn { min-width: 48px; padding: 0 9px; }
      .mg-row-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 48px; height: 24px; padding: 0 6px; border-radius: 7px; background: transparent; color: var(--sn-label3); font: 400 11px/1 var(--sn-sans); white-space: nowrap; }
  `;
}

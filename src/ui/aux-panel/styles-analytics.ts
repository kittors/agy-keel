export function renderAuxAnalyticsCss(): string {
  return `
      /* 用量概览 KPI / 热力图 / 健康时间线 / 环形分布 */
      .keel-kpi-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
      .keel-kpi-card { background: var(--sn-kpi-bg); padding: 14px 16px 12px; gap: 6px; }
      .keel-kpi-hd { display: flex; align-items: center; justify-content: space-between; font: 500 12px/16px var(--sn-sans); color: var(--sn-label3); }
      .keel-kpi-ic { color: var(--sn-accent); opacity: .78; display: grid; place-items: center; }
      .keel-kpi-big { display: flex; align-items: baseline; font: 600 26px/30px var(--sn-sans); letter-spacing: -.025em; font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .keel-kpi-lines { display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; }
      .keel-kpi-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-kpi-line b { font-weight: 600; }
      .keel-dot-stat { display: inline-flex; align-items: center; gap: 4px; }
      .keel-dot-stat i { width: 5px; height: 5px; border-radius: 50%; flex: none; }
      .keel-dot-stat.is-ok { color: var(--sn-success); } .keel-dot-stat.is-ok i { background: var(--sn-success); }
      .keel-dot-stat.is-err { color: var(--sn-danger); } .keel-dot-stat.is-err i { background: var(--sn-danger); }
      .keel-spark-box { position: relative; margin-top: auto; cursor: crosshair; }
      .keel-spark { display: block; width: 100%; height: 34px; overflow: visible; }
      .keel-sp-dot {
        position: absolute; width: 6px; height: 6px; border-radius: 50%;
        background: var(--sn-viz-1); border: 1.5px solid var(--sn-raised);
        transform: translate(-50%, -50%); pointer-events: none; opacity: 0;
        transition: opacity 110ms var(--sn-ease-out);
      }
      .keel-sp-dot.is-on { opacity: 1; }

      /* 方案 B：使用趋势 / 分周期热力图一体卡 */
      .keel-viz-card { gap: 10px; }
      .keel-viz-hd { gap: 8px; }
      .keel-viz-body { display: flex; flex-direction: column; gap: 9px; }
      .keel-viz-sub {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }
      .keel-viz-stat { color: var(--sn-label2); font-weight: 500; }
      .keel-usage-trend-box { height: 132px; cursor: crosshair; }

      .keel-hm-legend { display: inline-flex; align-items: center; gap: 3px; font: 400 10.5px/1 var(--sn-sans); color: var(--sn-label3); }
      .keel-hm-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; background: var(--sn-hm-0); }
      .keel-hm-legend i[data-lv="1"] { background: var(--sn-hm-1); }
      .keel-hm-legend i[data-lv="2"] { background: var(--sn-hm-2); }
      .keel-hm-legend i[data-lv="3"] { background: var(--sn-hm-3); }
      .keel-hm-legend i[data-lv="4"] { background: var(--sn-hm-4); }

      /* 日视图（24 小时 2×12） */
      .keel-hm-day { display: flex; flex-direction: column; gap: 6px; }
      .keel-hm-day-row { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: center; gap: 8px; }
      .keel-hm-rlbl { font: 400 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-hm-day-cells { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 4px; }
      .keel-hm-sq.is-hour {
        aspect-ratio: auto; height: 28px; border-radius: 5px;
        display: grid; place-items: center;
        font: 500 10px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }

      /* 周视图（7 天 × 12 双小时段） */
      .keel-hm-wk { display: flex; flex-direction: column; gap: 4px; }
      .keel-hm-wk-row { display: grid; grid-template-columns: 48px minmax(0, 1fr); align-items: center; gap: 8px; }
      .keel-hm-rlbl.is-wk { text-align: right; }
      .keel-hm-wk-cells { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 3px; }
      .keel-hm-sq.is-slot { aspect-ratio: auto; height: 16px; border-radius: 3px; }
      .keel-hm-axis.is-wk { padding-left: 56px; margin-top: 2px; }

      /* 月视图（自然日历 7 列 × 5~6 行） */
      .keel-hm-cal-wk {
        display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px;
        text-align: center; font: 500 10.5px/14px var(--sn-sans); color: var(--sn-label3);
      }
      .keel-hm-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px; }
      .keel-hm-cal-pad { height: 28px; pointer-events: none; }
      .keel-hm-sq.is-cal {
        aspect-ratio: auto; height: 28px; border-radius: 6px;
        display: grid; place-items: center;
        font: 500 10.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2);
      }

      /* 多周视图（> 45 天 / 全部） */
      .keel-hm-wrap { position: relative; overflow-x: auto; scrollbar-width: none; }
      .keel-hm-wrap::-webkit-scrollbar { display: none; }
      .keel-hm-stage { display: flex; flex-direction: column; gap: 7px; width: 100%; }
      .keel-hm-grid { display: grid; grid-template-rows: repeat(7, minmax(0, 1fr)); grid-auto-flow: column; grid-auto-columns: minmax(9px, 1fr); gap: 3px; width: 100%; }
      .keel-hm-sq { aspect-ratio: 1 / 1; width: 100%; border-radius: 2.5px; background: var(--sn-hm-0); transition: background-color 220ms var(--sn-ease-out), transform 120ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out); cursor: pointer; }
      .keel-hm-sq.is-hour, .keel-hm-sq.is-cal { color: #5a6372; }
      .keel-hm-sq[data-lv="1"] { background: var(--sn-hm-1); color: #24344d; }
      .keel-hm-sq[data-lv="2"] { background: var(--sn-hm-2); color: #16263b; }
      .keel-hm-sq[data-lv="3"] { background: var(--sn-hm-3); color: #fff; }
      .keel-hm-sq[data-lv="4"] { background: var(--sn-hm-4); color: #fff; }
      [data-theme="dark"] .keel-hm-sq.is-hour, [data-theme="dark"] .keel-hm-sq.is-cal { color: #8b94a5; }
      [data-theme="dark"] .keel-hm-sq[data-lv="1"] { color: #cdd7e6; }
      [data-theme="dark"] .keel-hm-sq[data-lv="2"] { color: #ecf2fb; }
      [data-theme="dark"] .keel-hm-sq[data-lv="3"] { color: #fff; }
      [data-theme="dark"] .keel-hm-sq[data-lv="4"] { color: #0b1424; font-weight: 600; }
      .keel-hm-sq.is-future { opacity: .48; }
      .keel-hm-sq.is-today { box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
      @media (hover: hover) {
        .keel-hm-sq:hover { transform: scale(1.16); z-index: 2; }
        .keel-hm-sq.is-cal:hover, .keel-hm-sq.is-hour:hover { transform: scale(1.06); }
      }
      .keel-hm-axis { display: flex; align-items: center; justify-content: space-between; font: 400 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }

      .keel-hl-meta { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .keel-hl-legend { display: inline-flex; align-items: center; gap: 8px; font: 400 11px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-hl-legend span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .keel-hl-legend i { width: 7px; height: 7px; border-radius: 2px; display: inline-block; flex: none; }
      .keel-hl-legend i.is-ok { background: var(--sn-hl-ok); }
      .keel-hl-legend i.is-warn { background: var(--sn-hl-drop); }
      .keel-hl-legend i.is-err { background: var(--sn-hl-err); }
      .keel-hl-list { display: flex; flex-direction: column; gap: 10px; }
      .keel-hl-row { display: grid; grid-template-columns: minmax(118px, 158px) minmax(0, 1fr) 38px; align-items: center; gap: 10px; }
      .keel-hl-model { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; min-width: 0; font: 500 12px/18px var(--sn-sans); color: var(--sn-label); cursor: pointer; padding: 2px 4px; margin: -2px -4px; border-radius: 6px; transition: background-color 120ms var(--sn-ease-out); }
      .keel-hl-model span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      @media (hover: hover) { .keel-hl-model:hover { background: var(--sn-row-hover); } }
      .keel-hl-rail { display: grid; grid-template-columns: repeat(32, minmax(0, 1fr)); gap: 3px; align-items: center; }
      .keel-hl-sq { aspect-ratio: 1 / 1; width: 100%; max-height: 15px; border-radius: 3px; background: var(--sn-hl-0); transition: transform 110ms var(--sn-ease-out); cursor: pointer; }
      .keel-hl-sq[data-st="ok"] { background: var(--sn-hl-ok); }
      .keel-hl-sq[data-st="drop"] { background: var(--sn-hl-drop); }
      .keel-hl-sq[data-st="err"] { background: var(--sn-hl-err); }
      .keel-hl-sq[data-st="warn"] { background: var(--sn-hl-drop); }
      @media (hover: hover) { .keel-hl-sq:hover { transform: scale(1.18); } }
      .keel-hl-pct { text-align: right; font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2); }

      .keel-dist-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .keel-dist-body { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; gap: 14px; }
      .keel-ring-box { position: relative; width: 96px; height: 96px; flex: none; }
      @media (max-width: 820px) {
        .keel-dist-body { grid-template-columns: 1fr; justify-items: center; gap: 12px; }
        .keel-dist-list { width: 100%; }
      }
      @media (max-width: 520px) {
        .keel-dist-grid { grid-template-columns: 1fr; }
      }
      .keel-ring-box svg { display: block; width: 100%; height: 100%; }
      .keel-ring-seg { cursor: pointer; transition: stroke-dasharray 460ms var(--sn-ease-out-strong), stroke-dashoffset 460ms var(--sn-ease-out-strong), opacity 140ms var(--sn-ease-out); }
      @media (hover: hover) { .keel-ring-seg:hover { opacity: .82; } }
      .keel-ring-mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; text-align: center; padding: 12px; }
      .keel-ring-mid b { font: 600 15px/18px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); max-width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: auto; cursor: default; }
      .keel-rpm-pill {
        margin-left: auto; display: inline-flex; align-items: center; gap: 6px;
        height: 26px; padding: 0 10px; border-radius: var(--sn-r-full);
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 500 11.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; white-space: nowrap;
      }
      .keel-rpm-pill i { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--sn-label3); opacity: .5; }
      .keel-rpm-pill.is-live { background: var(--sn-accent-tint); color: var(--sn-accent); }
      .keel-rpm-pill.is-live i { background: var(--sn-accent); opacity: 1; animation: keel-live-breathe 2.2s ease-in-out infinite; }
      .keel-rpm-pill b { font-weight: 600; color: var(--sn-label); }
      .keel-rpm-pill.is-live b { color: var(--sn-accent); }
      .keel-exact-tip { cursor: default; }
      .keel-ring-mid b.is-tight { font-size: 12px; }
      .keel-ring-mid span { font: 400 10px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-dist-list { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .keel-dist-row { all: unset; box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr) auto 38px; align-items: center; gap: 8px; padding: 5px 8px; margin: 0 -8px; border-radius: 7px; cursor: pointer; font: 400 12px/18px var(--sn-sans); color: var(--sn-label); transition: background-color 120ms var(--sn-ease-out); }
      @media (hover: hover) { .keel-dist-row:hover { background: var(--sn-row-hover); } }
      .keel-dist-m { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .keel-dist-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
      .keel-dist-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
      .keel-dist-val { font-weight: 500; font-variant-numeric: tabular-nums; color: var(--sn-label); text-align: right; white-space: nowrap; }
      .keel-dist-pct { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--sn-label3); text-align: right; white-space: nowrap; }
      .keel-dist-empty { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      /* 高密度账号额度卡片 */
      .keel-q-sec-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 2px; }
      .keel-q-sec-title { font: 600 13px/18px var(--sn-sans); color: var(--sn-label); }
      .keel-q-sync { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-qa-card { padding: 16px 18px 12px; gap: 12px; }
      .keel-qa-card.is-primary { background: var(--sn-kpi-bg); }
      .keel-qa-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .keel-qa-id { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
      .keel-qa-email { font: 600 14.5px/20px var(--sn-sans); letter-spacing: -.012em; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-qa-now { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-success-bg); color: var(--sn-success); font: 500 11px/15px var(--sn-sans); flex: none; }
      .keel-qa-now i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
      .keel-qa-hist { padding: 2px 7px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10.5px/15px var(--sn-sans); flex: none; }
      .keel-qa-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .keel-qa-chip {
        display: inline-flex; align-items: center; gap: 5px;
        height: 24px; padding: 0 8px; border-radius: 6px;
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 400 11.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; white-space: nowrap;
      }
      .keel-qa-chip b { font-weight: 600; color: var(--sn-label); }
      .keel-qa-chip b.tone-ok { color: var(--sn-success); }
      .keel-qa-chip.is-tier { background: var(--sn-tier-bg); color: var(--sn-tier-fg); font-weight: 600; padding: 0 10px; border-radius: var(--sn-r-full); }
      .keel-qa-groups { display: flex; flex-direction: column; gap: 14px; padding-top: 2px; }
      .keel-qa-group { display: flex; flex-direction: column; gap: 9px; padding-top: 12px; border-top: 1px solid var(--sn-line); }
      .keel-qa-group:first-child { padding-top: 2px; border-top: none; }
      .keel-q-head { display: flex; align-items: center; gap: 7px; }
      .keel-q-logos { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--sn-label); }
      .keel-q-name { font: 600 12.5px/18px var(--sn-sans); color: var(--sn-label); }
      .keel-q-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
      .keel-q-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .keel-q-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .keel-q-lbl { font: 500 12px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-q-meta-r { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; min-width: 0; }
      .keel-q-cd { display: inline-flex; align-items: center; gap: 3px; font: 400 11px/15px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .keel-q-cost { font: 500 11.5px/15px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-q-pct { font: 600 13px/16px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .keel-q-pct.is-warn { color: var(--sn-warning); }
      .keel-q-pct.is-crit { color: var(--sn-danger); }
      .keel-q-track { height: 6px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .keel-q-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transition: transform 340ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out); }
      .keel-q-fill.is-ok { background: var(--sn-success); }
      .keel-q-fill.is-warn { background: var(--sn-warning); }
      .keel-q-fill.is-crit { background: var(--sn-danger); }
      .keel-q-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-q-reset { flex: none; white-space: nowrap; }
      .keel-qa-foot { display: flex; align-items: center; gap: 4px; padding-top: 8px; border-top: 1px solid var(--sn-line); margin: 0 -6px -2px; }
      .keel-qa-foot .sn-btn { height: 26px; padding: 0 8px; font-size: 11.5px; color: var(--sn-label3); }
      .keel-qa-other-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }

      /* 请求表格与分页器 */
      .keel-req-head { flex: none; display: flex; flex-direction: column; gap: 8px; }
      .keel-req-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 14px; font: 400 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); padding: 0 2px; }
      .keel-req-summary b { font-weight: 600; color: var(--sn-label); margin-left: 3px; }
      .keel-req-summary b.tone-ok { color: var(--sn-success); }
      .keel-req-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      #req-status-seg button.is-warn[aria-selected="true"] { color: var(--sn-warning); }
      #req-status-seg button.is-err[aria-selected="true"] { color: var(--sn-danger); }
      .keel-tbody-in { animation: keel-tbody-in 170ms var(--sn-ease-out-strong); }
      #req-tbody { transition: opacity 120ms var(--sn-ease-out); }
      #req-tbody.is-loading { opacity: .52; }
      .keel-pg-slots { display: inline-flex; align-items: center; gap: 3px; }
      .keel-search-wrap { position: relative; flex: 1; min-width: 140px; display: flex; align-items: center; }
      .keel-search-wrap .sn-ic { position: absolute; left: 9px; color: var(--sn-label3); pointer-events: none; }
      .keel-search-in { width: 100%; padding-left: 28px; border-radius: var(--sn-r-full); }

      .keel-tbl-board {
        flex: 1; min-height: 0; display: flex; flex-direction: column;
        border-radius: var(--sn-r-lg); background: var(--sn-raised);
        box-shadow: var(--sn-card-shadow); overflow: hidden;
      }
      .keel-tbl-sc { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
      .keel-tbl-board .sn-tbl thead th {
        position: sticky; top: 0; z-index: 4;
        background: var(--sn-raised);
        box-shadow: inset 0 -1px 0 var(--sn-line);
      }
      .keel-tbl-foot {
        flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        min-height: 44px; padding: 6px 14px; border-top: 1px solid var(--sn-line);
        background: var(--sn-raised);
        font: 400 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }
      .keel-foot-left { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
      .keel-foot-cnt { white-space: nowrap; }
      .keel-size-btn { height: 26px; padding: 0 8px 0 10px; font-size: 11.5px; }
      .keel-pg-nav { position: relative; display: inline-flex; align-items: center; gap: 3px; flex: none; }
      .keel-pg-thumb {
        pointer-events: none; position: absolute; top: 0; bottom: 0; left: 0; z-index: 0;
        border-radius: var(--sn-r-full); background: var(--sn-label);
        transition: transform 280ms var(--sn-ease-out-strong), width 260ms var(--sn-ease-out-strong);
      }
      .keel-pg-num, .keel-pg-arrow {
        all: unset; box-sizing: border-box; position: relative; z-index: 1;
        min-width: 28px; height: 28px; padding: 0 7px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center; cursor: pointer;
        font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2);
        transition: background-color 130ms var(--sn-ease-out), color 180ms var(--sn-ease-out), transform 110ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-pg-num:hover:not(.is-cur), .keel-pg-arrow:hover:not(:disabled) { background: var(--sn-pill-bg); color: var(--sn-label); } }
      .keel-pg-num:active, .keel-pg-arrow:active:not(:disabled) { transform: scale(.9); }
      .keel-pg-num.is-cur { color: var(--sn-canvas); font-weight: 600; }
      .keel-pg-arrow:disabled { opacity: .32; cursor: default; }
      .keel-pg-ellipsis { min-width: 20px; text-align: center; color: var(--sn-label3); font-size: 12px; user-select: none; }

      .keel-col-chev { width: 28px; padding-left: 10px; padding-right: 2px; }
      .keel-col-time { width: 88px; }
      .keel-col-acct { max-width: 132px; }
      .keel-col-st { width: 80px; }
      .keel-req-acct { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sn-label2); font-size: 12px; }
      .keel-req-mcell { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .keel-req-mtxt { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
      .keel-req-main { display: inline-flex; align-items: center; gap: 5px; font-weight: 500; color: var(--sn-label); max-width: 220px; }
      .keel-req-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-tier-chip { padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/13px var(--sn-sans); flex: none; }
      .keel-req-v { color: var(--sn-label); font-weight: 500; }
      .keel-req-sub { font: 400 11px/15px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .keel-req-metrics { display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px; white-space: nowrap; }
      .keel-req-metrics b { font-weight: 500; }
      .keel-req-metrics .keel-m-sep { color: var(--sn-label3); opacity: .45; }
      .keel-st-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: var(--sn-r-full); font: 500 11px/15px var(--sn-sans); white-space: nowrap; }
      .keel-st-badge i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
      .keel-st-badge.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-st-badge.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .keel-st-badge.is-err { background: var(--sn-danger-bg); color: var(--sn-danger-ink); }
      .keel-row-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .55; transition: transform 180ms var(--sn-ease-out-strong), opacity 140ms var(--sn-ease-out); }
      tr.sn-row-click:hover .keel-row-chev { opacity: 1; }
      tr.sn-detail-open .keel-row-chev { transform: rotate(90deg); opacity: 1; color: var(--sn-label); }
      .keel-req-detail-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 14px; }
      .keel-req-detail-grid > div { display: flex; flex-direction: column; gap: 1px; }
      .keel-req-detail-grid span { font: 400 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-req-detail-grid b { font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .keel-req-err { margin-top: 8px; padding: 6px 8px; border-radius: 6px; background: var(--sn-danger-bg); color: var(--sn-danger-ink); font: 400 11px/15px var(--sn-mono); word-break: break-word; }

      .keel-only-narrow { display: none; }
      .mg-metric-val.tone-ok, .mg-mem.tone-ok, .keel-kpi-line b.tone-ok, .keel-req-sub.tone-ok, .keel-req-sub .tone-ok, .keel-req-detail-grid b.tone-ok { color: var(--sn-success); }
      .keel-kpi-line b.tone-info, .keel-req-sub.tone-info, .keel-req-sub .tone-info, .keel-req-detail-grid b.tone-info { color: var(--sn-accent); }
      .mg-metric-val.tone-warn, .mg-mem.tone-warn, .mg-ic-naked.tone-warn, .keel-req-sub.tone-warn, .keel-req-sub .tone-warn, .keel-req-detail-grid b.tone-warn { color: var(--sn-warning); }
      .mg-metric-val.tone-crit, .mg-mem.tone-crit, .keel-req-sub.tone-crit, .keel-req-sub .tone-crit, .keel-req-detail-grid b.tone-crit { color: var(--sn-danger); }
      .mg-empty { padding: 20px 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--sn-label3); font: 400 12px/18px var(--sn-sans); }

      /* 1:1 几何同构骨架微调样式 */
      .keel-sk-ring {
        width: 96px; height: 96px; border-radius: 50%; flex: none;
        -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 9px), #000 calc(100% - 8.5px));
        mask: radial-gradient(farthest-side, transparent calc(100% - 9px), #000 calc(100% - 8.5px));
      }
      .keel-sk-spark { height: 28px; width: 100%; border-radius: 7px; margin-top: 6px; }
      .keel-sk-hm { display: grid; grid-template-rows: repeat(7, 10px); gap: 4px; width: 100%; }
      .keel-sk-hm > span { width: 100%; height: 10px; border-radius: 3px; }
      .keel-sk-stack { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .keel-sk-row-flex { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .keel-sk-tbl-row td { pointer-events: none; }
      .keel-sk-tbl-cell { display: flex; flex-direction: column; gap: 5px; }
      .keel-sk-tbl-cell.is-r { align-items: flex-end; }
  `;
}

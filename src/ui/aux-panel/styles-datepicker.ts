export function renderAuxDatePickerCss(): string {
  return `
      /* 顶部筛选栏与自定义日期按钮（宽屏单行，窄屏确定性双行，切换时间零跳动） */
      .keel-filter-row { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; min-width: 0; }
      .keel-filter-picks { display: inline-flex; align-items: center; gap: 8px; flex: none; min-width: 0; }
      .keel-filter-meta { display: inline-flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
      .keel-dd-lbl { max-width: 124px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      @media (max-width: 680px) {
        .keel-filter-row.has-meta { flex-direction: column; align-items: stretch; gap: 6px; }
        .keel-filter-row.has-meta .keel-filter-picks { width: 100%; }
        .keel-filter-row.has-meta .keel-filter-meta { width: 100%; justify-content: space-between; }
        .keel-filter-row.has-meta .keel-date-btn { height: 24px; padding: 0 6px 0 2px; }
      }
      .keel-date-btn {
        all: unset; box-sizing: border-box;
        display: inline-flex; align-items: center; height: 28px; padding: 0 9px; border-radius: var(--sn-r-full);
        font: 400 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
        cursor: pointer; user-select: none; white-space: nowrap;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out), transform 110ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-date-btn:hover { background: var(--sn-pill-bg); color: var(--sn-label); } }
      .keel-date-btn:active { transform: scale(.97); }
      .keel-date-btn.is-active, .keel-date-btn.is-custom { background: var(--sn-pill-bg); color: var(--sn-label); font-weight: 500; }
      .keel-date-btn.is-active { box-shadow: inset 0 0 0 1px var(--sn-line-control); }

      /* Satin 原生日期范围选择器 */
      .sn-pk-panel {
        position: fixed; z-index: 9998; padding: 12px; border-radius: 16px;
        background: var(--sn-overlay);
        -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
        box-shadow: var(--sn-menu-shadow); color: var(--sn-label);
        transform-origin: top left; opacity: 0; scale: .96; translate: 0 -6px;
        pointer-events: none; visibility: hidden;
        transition: opacity 150ms var(--sn-ease-out), scale 150ms var(--sn-ease-out), translate 150ms var(--sn-ease-out), visibility 0s linear 150ms;
      }
      .sn-pk-panel.is-up { transform-origin: bottom left; translate: 0 6px; }
      .sn-pk-panel.is-open {
        opacity: 1; scale: 1; translate: 0 0; pointer-events: auto; visibility: visible;
        transition: opacity 160ms var(--sn-ease-out), scale 220ms var(--sn-ease-out-strong), translate 220ms var(--sn-ease-out-strong), visibility 0s;
      }
      .sn-pk-range { display: flex; flex-direction: column; gap: 10px; }
      .sn-pk-panel.is-multi .sn-pk-range { flex-direction: row; gap: 12px; }
      .sn-pk-presets {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px;
        padding-bottom: 10px; border-bottom: 1px solid var(--sn-line);
      }
      .sn-pk-panel.is-multi .sn-pk-presets {
        grid-template-columns: 1fr; align-content: start; gap: 2px; width: 102px; flex: none;
        padding-bottom: 0; padding-right: 12px; border-bottom: 0; border-right: 1px solid var(--sn-line);
      }
      .sn-pk-presets button {
        all: unset; box-sizing: border-box; height: 28px; padding: 0 8px; border-radius: 8px;
        display: flex; align-items: center; justify-content: center;
        font: 400 12px/1 var(--sn-sans); color: var(--sn-label2); cursor: pointer; white-space: nowrap;
        transition: background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
      }
      .sn-pk-panel.is-multi .sn-pk-presets button { justify-content: flex-start; height: 30px; padding: 0 10px; font-size: 12.5px; }
      @media (hover: hover) { .sn-pk-presets button:hover { background: var(--sn-row-hover); color: var(--sn-label); } }
      .sn-pk-presets button:active { transform: scale(.96); }
      .sn-pk-presets button.sn-on { background: var(--sn-pill-bg); color: var(--sn-label); font-weight: 500; }

      .sn-cal { width: 252px; user-select: none; }
      .sn-cal.sn-multi { width: auto; }
      .sn-cal-body { display: flex; gap: 20px; }
      .sn-cal-pane { width: 252px; }
      .sn-cal-hd { display: flex; align-items: center; gap: 2px; height: 32px; margin-bottom: 4px; }
      .sn-cal-hd .sn-grow { flex: 1; }
      .sn-cal-ph { display: grid; grid-template-columns: 28px 1fr 28px; align-items: center; height: 32px; margin-bottom: 4px; }
      .sn-cal-ph .sn-cal-t { text-align: center; font: 600 13.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .sn-cal-title {
        all: unset; display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 6px 0 8px; border-radius: 8px;
        font: 600 13.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer; font-variant-numeric: tabular-nums;
        transition: background-color 120ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-cal-title:hover { background: var(--sn-row-hover); } }
      .sn-cal-title .sn-ic { width: 13px; height: 13px; color: var(--sn-label3); transition: transform 200ms var(--sn-ease-out-strong); }
      .sn-cal.sn-months .sn-cal-title .sn-ic { transform: rotate(180deg); }
      .sn-cal-wk {
        display: grid; grid-template-columns: repeat(7, 36px); height: 26px; align-items: center; text-align: center;
        font: 400 11.5px/1 var(--sn-sans); color: var(--sn-label3); transition: opacity 120ms var(--sn-ease-out);
      }
      .sn-cal.sn-months .sn-cal-wk { opacity: 0; }
      .sn-cal-vp { position: relative; height: 216px; overflow: hidden; }
      .sn-cal-grid { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(7, 36px); grid-auto-rows: 36px; }
      .sn-cal-grid .sn-d {
        all: unset; position: relative; isolation: isolate; display: grid; place-items: center;
        font: 400 12.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer; font-variant-numeric: tabular-nums;
      }
      .sn-cal-grid .sn-d::before {
        content: ""; position: absolute; inset: 2px; border-radius: 50%;
        transition: background-color 120ms var(--sn-ease-out), scale 180ms var(--sn-ease-out-strong);
      }
      .sn-cal-grid .sn-d > span { position: relative; }
      @media (hover: hover) { .sn-cal-grid .sn-d:hover:not(.sn-dis)::before { background: var(--sn-pill-bg); } }
      .sn-cal-grid .sn-d.sn-out { color: var(--sn-label3); opacity: .62; }
      .sn-cal.sn-multi .sn-cal-grid .sn-d.sn-out { visibility: hidden; pointer-events: none; }
      .sn-cal-grid .sn-d.sn-today > span::after {
        content: ""; position: absolute; left: 50%; bottom: -5px; width: 3px; height: 3px;
        margin-left: -1.5px; border-radius: 50%; background: currentColor;
      }
      .sn-cal-grid .sn-d.sn-dis { color: var(--sn-label3); opacity: .3; cursor: not-allowed; }
      .sn-cal-grid .sn-d::after {
        content: ""; position: absolute; z-index: -1; left: 0; right: 0; top: 2px; bottom: 2px;
        background: var(--sn-pill-bg); opacity: 0;
      }
      .sn-cal-grid .sn-d.sn-in::after { opacity: 1; }
      .sn-cal-grid .sn-d.sn-a::after { left: 50%; opacity: 1; }
      .sn-cal-grid .sn-d.sn-b::after { right: 50%; opacity: 1; }
      .sn-cal-grid .sn-d.sn-a.sn-b::after { opacity: 0; }
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-in::after,
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-a::after,
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-b::after { opacity: .52; }
      .sn-cal.sn-settle .sn-cal-grid .sn-d::after { transition: opacity 120ms var(--sn-ease-out); }
      .sn-cal-grid .sn-d.sn-sel { color: var(--sn-canvas); font-weight: 600; }
      .sn-cal-grid .sn-d.sn-sel::before { box-shadow: inset 0 0 0 20px var(--sn-label); }
      .sn-cal-grid .sn-d.sn-sel.sn-d-pop::before { animation: sn-d-pop 150ms var(--sn-ease-out); }
      .sn-cal-grid .sn-d.sn-hv::before { box-shadow: inset 0 0 0 1.5px var(--sn-label), inset 0 0 0 20px var(--sn-raised); }
      @keyframes sn-d-pop { from { scale: .9; } }
      .sn-cal-mv {
        position: absolute; inset: 0; display: grid; grid-template-columns: repeat(3, 1fr); grid-auto-rows: 1fr; gap: 6px; padding: 4px 0;
        background: var(--sn-raised); opacity: 0; scale: .96; pointer-events: none;
        transition: opacity 120ms var(--sn-ease-out), scale 0s linear 120ms;
      }
      .sn-cal.sn-months .sn-cal-mv {
        opacity: 1; scale: 1; pointer-events: auto;
        transition: opacity 160ms var(--sn-ease-out), scale 220ms var(--sn-ease-out-strong);
      }
      .sn-cal-mv button {
        all: unset; display: grid; place-items: center; border-radius: 8px;
        font: 400 12.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer;
        transition: background-color 120ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-cal-mv button:hover:not(:disabled) { background: var(--sn-pill-bg); } }
      .sn-cal-mv button.sn-cur { background: var(--sn-accent); color: var(--sn-on-primary); font-weight: 500; }
      .sn-cal-mv button.sn-now { box-shadow: inset 0 0 0 1px var(--sn-line-control); }
      .sn-cal-mv button:disabled { opacity: .32; cursor: not-allowed; }
      .sn-pk-foot {
        display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 10px;
        border-top: 1px solid var(--sn-line);
      }
      .sn-pk-foot .sn-grow { flex: 1; }
      .sn-pk-foot .sn-note {
        font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums;
        color: var(--sn-label2); white-space: nowrap; transition: color 120ms var(--sn-ease-out);
      }
      .sn-pk-foot .sn-note.sn-pv { color: var(--sn-label3); }
      .sn-pk-panel .sn-btn:disabled { opacity: .38; cursor: not-allowed; pointer-events: none; }
  `;
}

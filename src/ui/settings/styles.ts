export function renderSettingsCss(embedded: boolean): string {
  return `
    @layer satin {
      html, body { height: 100%; overflow: hidden; overscroll-behavior-y: none; }
      .st-shell { position: relative; height: 100dvh; overflow: hidden; background: var(--sn-canvas); }

      /* 全宽悬浮高斯模糊吸顶标题与分类导航栏 */
      .st-topbar {
        position: absolute; top: 0; left: 0; right: 0; z-index: 20;
        background: var(--sn-glass-head);
        -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
        border-bottom: 1px solid var(--sn-line);
        padding: ${embedded ? '14px 28px 12px' : '12px 20px 10px'};
        transition: box-shadow 180ms var(--sn-ease-out);
      }
      .st-topbar.is-scrolled { box-shadow: 0 4px 16px rgba(0, 0, 0, .035); }
      .st-topbar-in { max-width: 660px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
      .st-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .st-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .st-title { font: 600 19px/24px var(--sn-sans); letter-spacing: -.018em; color: var(--sn-label); margin: 0; }
      .st-ver-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out); }
      @media (hover: hover) { .st-ver-badge:hover { background: var(--sn-pill-hover); color: var(--sn-label2); } }
      .st-ver-badge.has-update { background: var(--sn-accent-tint); color: var(--sn-accent); box-shadow: inset 0 0 0 1px var(--sn-accent-line); }
      .st-ver-badge i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
      .st-gh-chip {
        all: unset; box-sizing: border-box; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        height: 22px; padding: 0 9px 0 7px; border-radius: var(--sn-r-full);
        background: var(--sn-sunken); color: var(--sn-label);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        font: 500 11.5px/1 var(--sn-mono); letter-spacing: -.01em;
        transition: background-color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
      }
      .st-gh-chip .st-gh-ic { width: 13px; height: 13px; flex: none; color: var(--sn-label); }
      .st-gh-chip .sn-ic:last-child { width: 12px; height: 12px; color: var(--sn-label3); transition: transform 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out); }
      @media (hover: hover) {
        .st-gh-chip:hover { background: var(--sn-fill-hover-solid); box-shadow: inset 0 0 0 1px var(--sn-accent-line); }
        .st-gh-chip:hover .sn-ic:last-child { color: var(--sn-accent); transform: translate(1px, -1px); }
      }
      .st-gh-chip:active { transform: scale(.97); }
      .st-repo-bar {
        display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
        padding: 11px 13px; border-radius: 10px;
        background: var(--sn-sunken); box-shadow: inset 0 0 0 1px var(--sn-line);
      }
      .st-repo-bar.is-standalone { background: transparent; box-shadow: none; padding: 11px 0; border-radius: 0; }
      .st-repo-left { display: flex; align-items: center; gap: 11px; min-width: 0; flex: 1; }
      .st-repo-mark {
        width: 34px; height: 34px; border-radius: 9px; flex: none;
        display: grid; place-items: center;
        background: var(--sn-raised); color: var(--sn-label);
        box-shadow: var(--sn-card-shadow);
      }
      .st-repo-mark .st-gh-ic { width: 19px; height: 19px; }
      .st-repo-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .st-repo-name { font: 600 13px/18px var(--sn-sans); color: var(--sn-label); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .st-repo-url { font: 400 11.5px/16px var(--sn-mono); color: var(--sn-accent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .st-repo-acts { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .st-gh-btn-ic .st-gh-ic { width: 13px; height: 13px; flex: none; }
      .st-lead { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      .st-scroll { height: 100%; overflow-y: auto; scrollbar-gutter: stable; padding: ${embedded ? '100px 28px 48px' : '96px 20px 44px'}; }
      .st-wrap { max-width: 660px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; animation: mg-pane-in 200ms var(--sn-ease-out-strong); }

      /* 分组标题与瓷白单层容器 */
      .st-sec { display: flex; flex-direction: column; gap: 8px; }
      .st-sec-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 2px; }
      .st-sec-title { font: 600 13px/18px var(--sn-sans); color: var(--sn-label2); margin: 0; }
      .st-sec-desc { font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }

      /* 双选强度卡片 */
      .st-preset-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .st-preset {
        all: unset; box-sizing: border-box;
        display: flex; flex-direction: column; gap: 6px; padding: 14px 16px;
        border-radius: var(--sn-r-lg); background: var(--sn-raised);
        box-shadow: var(--sn-card-shadow); cursor: pointer; text-align: left;
        transition: transform 110ms var(--sn-ease-out), background-color 150ms var(--sn-ease-out), box-shadow 150ms var(--sn-ease-out);
      }
      @media (hover: hover) { .st-preset:hover:not([aria-checked="true"]) { background: var(--sn-fill-hover-solid); } }
      .st-preset:active { transform: scale(.985); }
      .st-preset[aria-checked="true"] { background: var(--sn-accent-tint); box-shadow: inset 0 0 0 1.5px var(--sn-accent-line); }
      .st-preset-ic { color: var(--sn-label2); transition: color 150ms var(--sn-ease-out); }
      .st-preset[aria-checked="true"] .st-preset-ic { color: var(--sn-accent); }
      .st-preset-name { font: 600 13.5px/19px var(--sn-sans); color: var(--sn-label); }
      .st-preset-sub { font: 400 12px/17px var(--sn-sans); color: var(--sn-label3); }

      .st-group { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); padding: 4px 16px; }
      .st-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; min-height: 54px; transition: opacity 150ms var(--sn-ease-out); }
      .st-row.is-disabled { opacity: .52; }
      .st-row + .st-row { border-top: 1px solid var(--sn-line); }
      .st-row-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
      .st-row-title { font: 500 13px/19px var(--sn-sans); color: var(--sn-label); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .st-row-sub { font: 400 11.5px/17px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .st-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .st-row-right { flex: none; display: inline-flex; align-items: center; gap: 8px; }
      .st-pill { padding: 1px 7px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10.5px/16px var(--sn-sans); }
      .st-pill.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }
      .st-pill.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .st-pill.is-upd { background: var(--sn-accent-tint); color: var(--sn-accent); }

      /* 极简原生风软件更新卡片与折叠日志 */
      .st-upd-card { display: flex; flex-direction: column; }
      .st-upd-main { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 0; min-height: 58px; }
      .st-upd-left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
      .st-upd-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--sn-label3); opacity: .55; transition: background-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out); }
      .st-upd-dot.is-ok { background: var(--sn-success); opacity: 1; }
      .st-upd-dot.is-upd { background: var(--sn-accent); opacity: 1; box-shadow: 0 0 0 3px var(--sn-accent-tint); }
      .st-upd-dot.is-err { background: var(--sn-danger); opacity: 1; }
      .st-upd-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
      .st-upd-title { font: 500 13.5px/19px var(--sn-sans); color: var(--sn-label); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .st-upd-sub { font: 400 11.5px/17px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); word-break: break-word; }
      .st-upd-sub.is-err { color: var(--sn-danger-ink); }
      .st-upd-acts { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .st-upd-acts .sn-btn.is-busy:disabled { opacity: .82; cursor: default; }
      .st-upd-ic-btn { width: 26px; height: 26px; padding: 0; border-radius: 7px; color: var(--sn-label3); }
      .st-upd-prog { padding: 0 0 13px; display: flex; flex-direction: column; gap: 6px; }
      .st-upd-bar { height: 3px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .st-upd-bar > span { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-accent); transform-origin: 0 50%; transition: transform 280ms var(--sn-ease-out-strong); will-change: transform; }
      .st-upd-fold { border-top: 1px solid var(--sn-line); }
      .st-upd-fold-sum {
        list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 10px 0; cursor: pointer; user-select: none;
        font: 500 12px/17px var(--sn-sans); color: var(--sn-label2);
        transition: color 140ms var(--sn-ease-out);
      }
      .st-upd-fold-sum::-webkit-details-marker { display: none; }
      .st-upd-fold-sum:hover { color: var(--sn-label); }
      .st-upd-fold-l { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .st-upd-fold-l .sn-ic { color: var(--sn-label3); transition: transform 180ms var(--sn-ease-out); }
      .st-upd-fold[open] .st-upd-fold-l .sn-ic { transform: rotate(180deg); }
      .st-upd-ext {
        all: unset; box-sizing: border-box; cursor: pointer; flex: none;
        display: inline-flex; align-items: center; gap: 3px;
        padding: 2px 6px; margin-right: -6px; border-radius: 6px;
        font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3);
        transition: color 140ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out);
      }
      @media (hover: hover) { .st-upd-ext:hover { color: var(--sn-accent); background: var(--sn-pill-bg); } }
      .st-md-body { max-height: 228px; overflow-y: auto; padding: 2px 4px 16px 0; display: flex; flex-direction: column; gap: 6px; font: 400 12.5px/19px var(--sn-sans); color: var(--sn-label2); }
      .st-md-body[data-fade="bottom"] { -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 28px), transparent 100%); mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 28px), transparent 100%); }
      .st-md-body[data-fade="top"] { -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 22px, #000 100%); mask-image: linear-gradient(to bottom, transparent 0, #000 22px, #000 100%); }
      .st-md-body[data-fade="both"] { -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 22px, #000 calc(100% - 28px), transparent 100%); mask-image: linear-gradient(to bottom, transparent 0, #000 22px, #000 calc(100% - 28px), transparent 100%); }
      .st-md-h2 { font: 600 12.5px/18px var(--sn-sans); color: var(--sn-label); margin-top: 4px; }
      .st-md-h2:first-child { margin-top: 0; }
      .st-md-h3 { font: 600 12px/17px var(--sn-sans); color: var(--sn-label); margin-top: 2px; }
      .st-md-p { margin: 0; }
      .st-md-ul, .st-md-ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
      .st-md-ul li.is-sub { margin-left: 14px; list-style-type: circle; }
      .st-md-ul li strong, .st-md-ol li strong, .st-md-p strong { font-weight: 600; color: var(--sn-label); }
      .st-md-code { padding: 1px 5px; border-radius: 5px; background: var(--sn-pill-bg); color: var(--sn-label); font: 400 11.5px/16px var(--sn-mono); }
      .st-md-pre { margin: 2px 0; padding: 8px 10px; border-radius: 8px; background: var(--sn-sunken); box-shadow: inset 0 0 0 1px var(--sn-line); overflow-x: auto; font: 400 11.5px/17px var(--sn-mono); color: var(--sn-label); }
      .st-md-quote { margin: 2px 0; padding: 6px 10px; border-radius: 7px; background: var(--sn-accent-tint); color: var(--sn-label2); font-size: 12px; }
      .st-md-hr { border: 0; height: 1px; background: var(--sn-line); margin: 4px 0; }
      .st-md-link { color: var(--sn-accent); text-decoration: none; font-weight: 500; }
      .st-md-link:hover { text-decoration: underline; }

      /* 独立内嵌单位输入框组合（统一 94px 固定宽度，五行垂线笔直对齐） */
      .st-pair-fields { display: inline-flex; align-items: center; gap: 8px; }
      .st-unit-field {
        display: inline-flex; align-items: center; justify-content: space-between;
        width: 94px; height: 28px; padding: 0 8px; gap: 4px;
        border-radius: 7px; background: var(--sn-sunken);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        transition: box-shadow 140ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out);
      }
      .st-unit-field:focus-within { background: var(--sn-raised); box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
      .st-unit-field input.st-unit-inp {
        all: unset; flex: 1; min-width: 0; text-align: right; height: 26px; background: transparent; box-shadow: none;
        font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label);
        appearance: textfield; -moz-appearance: textfield;
      }
      .st-unit-field input::-webkit-outer-spin-button, .st-unit-field input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      .st-unit-field span { font: 400 11px/1 var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }

      /* 可折叠高级阈值卡片 */
      .st-fold { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); overflow: hidden; }
      .st-fold-sum {
        list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 13px 16px; cursor: pointer; user-select: none;
        font: 500 13px/18px var(--sn-sans); color: var(--sn-label);
      }
      .st-fold-sum::-webkit-details-marker { display: none; }
      .st-fold-right { display: inline-flex; align-items: center; gap: 6px; font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); }
      .st-fold-right .sn-ic { transition: transform 180ms var(--sn-ease-out); }
      .st-fold[open] .st-fold-right .sn-ic { transform: rotate(180deg); }
      .st-fold-body { padding: 0 16px 4px; border-top: 1px solid var(--sn-line); }

      /* 聚光灯风格实时迷你预览 */
      .st-preview-wrap { padding: 6px 0 12px; border-top: 1px solid var(--sn-line); }
      .st-sp-preview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .st-sp-sample {
        position: relative; display: flex; align-items: center; gap: 6px;
        height: 30px; padding: 0 9px; border-radius: 8px;
        font: 500 11px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
        color: var(--sn-label); overflow: hidden;
      }
      .st-sp-sample > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .st-sp-sample > b { font-weight: 500; font-size: 10.5px; flex: none; }
      .st-sp-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
      .st-sp-sample.is-run .st-sp-dot { background: var(--sn-viz-1); }
      .st-sp-sample.is-run > b { color: var(--sn-viz-1); }
      .st-sp-sample.is-wait .st-sp-dot { background: var(--sn-viz-5); }
      .st-sp-sample.is-wait > b { color: var(--sn-warning); }
      .st-sp-sample.is-done .st-sp-dot { background: var(--sn-viz-4); }
      .st-sp-sample.is-done > b { color: var(--sn-success); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-run { background: color-mix(in srgb, var(--sn-viz-1) 11%, transparent); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-wait { background: color-mix(in srgb, var(--sn-viz-5) 13%, transparent); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-done { background: color-mix(in srgb, var(--sn-viz-4) 11%, transparent); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample { background: var(--sn-canvas); box-shadow: inset 0 -2px 0 var(--sn-line); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-run { box-shadow: inset 0 -2px 0 var(--sn-viz-1); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-wait { box-shadow: inset 0 -2px 0 var(--sn-viz-5); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-done { box-shadow: inset 0 -2px 0 var(--sn-viz-4); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample { background: transparent; box-shadow: inset 0 0 0 1px var(--sn-line); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-run { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-1) 42%, transparent); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-wait { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-5) 45%, transparent); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-done { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-4) 42%, transparent); }

      /* 热点与归档子标题及裸图标列表行 */
      .st-sub-hd { display: flex; align-items: center; justify-content: space-between; padding: 10px 0 4px; font: 600 11.5px/16px var(--sn-sans); color: var(--sn-label3); }
      .st-item-row { display: flex; align-items: center; gap: 10px; padding: 9px 0; }
      .st-item-row + .st-item-row { border-top: 1px solid var(--sn-line); }
      .st-item-ic { width: 20px; height: 20px; color: var(--sn-label3); display: grid; place-items: center; flex: none; }
      .st-empty { padding: 10px 0 12px; font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      /* 本地时间彩色分级日志与底部渐隐 */
      .st-log-wrap { position: relative; padding: 8px 0; }
      .st-log-box { display: flex; flex-direction: column; gap: 6px; max-height: 176px; overflow-y: auto; padding-bottom: 18px; }
      .st-log-fade { position: absolute; left: 0; right: 0; bottom: 0; height: 28px; pointer-events: none; background: linear-gradient(to bottom, transparent, var(--sn-raised)); }
      .st-log-row { display: grid; grid-template-columns: 96px 52px minmax(0, 1fr); align-items: baseline; gap: 8px; font: 400 11.5px/17px var(--sn-sans); }
      .st-log-tm { font: 400 11px/16px var(--sn-mono); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .st-log-lv { display: inline-flex; justify-content: center; padding: 1px 5px; border-radius: 4px; font: 600 10px/14px var(--sn-mono); background: var(--sn-pill-bg); color: var(--sn-label2); }
      .st-log-lv.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .st-log-lv.is-crit { background: var(--sn-danger-bg); color: var(--sn-danger-ink); }
      .st-log-lv.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }
      .st-log-msg { color: var(--sn-label2); min-width: 0; word-break: break-word; }

      /* 维护区安全隔离布局 */
      .st-maint-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 0 6px; flex-wrap: wrap; }
      .st-maint-left { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .st-maint-sub { padding-bottom: 12px; font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); }

      /* 增强与外观控件 */
      .st-text-inp, .st-hex-inp {
        height: 28px; padding: 0 9px; border: 0; border-radius: 7px;
        background: var(--sn-sunken); color: var(--sn-label);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        font: 500 12px/1 var(--sn-sans); outline: none;
        transition: box-shadow 140ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out);
      }
      .st-text-inp:focus, .st-hex-inp:focus { background: var(--sn-raised); box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
      .st-text-inp { width: 176px; }
      .st-hex-inp { width: 88px; font-family: var(--sn-mono); font-variant-numeric: tabular-nums; }
      .st-color-row { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .st-swatch-wrap { padding: 0 0 12px; }
      .st-swatch-bar { display: flex; flex-wrap: wrap; gap: 6px; }
      .st-swatch-btn {
        display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 9px;
        border: 0; border-radius: var(--sn-r-full); background: var(--sn-sunken); color: var(--sn-label2);
        box-shadow: inset 0 0 0 1px var(--sn-line-control); cursor: pointer;
        font: 500 11.5px/1 var(--sn-sans);
        transition: transform 100ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out);
      }
      .st-swatch-btn:active { transform: scale(.96); }
      .st-swatch-btn[aria-checked="true"] { background: var(--sn-accent-tint); color: var(--sn-label); box-shadow: inset 0 0 0 1.5px var(--sn-accent-line); }
      .st-swatch-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
      .st-swatch-dot.is-custom { background: conic-gradient(#2F75C3, #2E7D5B, #B45309, #2F75C3); }
      .st-css-wrap { padding: 10px 0 12px; border-top: 1px solid var(--sn-line); display: flex; flex-direction: column; gap: 8px; }
      .st-css-box {
        width: 100%; min-height: 96px; resize: vertical; padding: 10px 12px; border: 0; border-radius: 9px;
        background: var(--sn-sunken); color: var(--sn-label);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        font: 400 12px/18px var(--sn-mono); outline: none; box-sizing: border-box;
      }
      .st-css-box:focus { background: var(--sn-raised); box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
      .st-css-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .st-rule-preview { padding: 8px 0 10px; border-top: 1px solid var(--sn-line); }
      .st-rule-preview summary { cursor: pointer; font: 500 11.5px/16px var(--sn-sans); color: var(--sn-label2); list-style: none; display: inline-flex; align-items: center; gap: 6px; user-select: none; }
      .st-rule-preview summary::-webkit-details-marker { display: none; }
      .st-rule-preview summary:hover { color: var(--sn-label); }
      .st-rule-pre { margin: 8px 0 0; padding: 10px 12px; border-radius: 9px; background: var(--sn-sunken); box-shadow: inset 0 0 0 1px var(--sn-line-control); font: 400 11px/16px var(--sn-mono); color: var(--sn-label2); white-space: pre-wrap; word-break: break-word; max-height: 190px; overflow: auto; }

      @keyframes st-stage-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }
      #settings-root.is-entering { animation: st-stage-in 210ms var(--sn-ease-out-strong); }
      @media (prefers-reduced-motion: reduce) { #settings-root.is-entering { animation: none; } }

      #save-toast {
        position: fixed; right: 20px; bottom: 20px; z-index: 40;
        padding: 7px 14px; border-radius: var(--sn-r-full);
        background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow);
        -webkit-backdrop-filter: blur(18px) saturate(1.6); backdrop-filter: blur(18px) saturate(1.6);
        font: 500 12px/16px var(--sn-sans); opacity: 0; transform: translateY(8px); pointer-events: none;
        transition: opacity 160ms var(--sn-ease-out), transform 180ms var(--sn-ease-out-strong);
      }
      #save-toast.show { opacity: 1; transform: none; }

      @media (max-width: 560px) {
        .st-topbar { padding: 12px 14px 10px; }
        .st-scroll { padding: 108px 14px 36px; }
        .st-preset-grid, .st-sp-preview { grid-template-columns: 1fr; }
        .st-row { flex-wrap: wrap; gap: 10px; }
        .st-repo-bar { flex-direction: column; align-items: stretch; }
        .st-repo-acts { justify-content: flex-end; }
        .st-log-row { grid-template-columns: 86px 48px minmax(0, 1fr); }
      }
    }
  `;
}

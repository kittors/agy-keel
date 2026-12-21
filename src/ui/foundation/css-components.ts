export function renderFoundationComponentsCss(): string {
  return `
  .sn-btn {
    --sn-h: 34px; --sn-px: 14px; --sn-fs: 12.5px;
    --sn-bg: var(--sn-raised); --sn-fg: var(--sn-label); --sn-ring-c: var(--sn-line-control);
    all: unset; box-sizing: border-box; position: relative;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: var(--sn-h); padding: 0 var(--sn-px); border-radius: var(--sn-r-md);
    font: 500 var(--sn-fs)/1 var(--sn-sans); white-space: nowrap; flex-shrink: 0;
    cursor: pointer; user-select: none; color: var(--sn-fg); background: var(--sn-bg);
    box-shadow: inset 0 0 0 1px var(--sn-ring-c);
    transition: transform 110ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out), opacity 140ms var(--sn-ease-out);
  }
  .sn-btn.sn-sm { --sn-h: 26px; --sn-px: 10px; --sn-fs: 11.5px; border-radius: 7px; }
  .sn-btn.sn-primary { --sn-bg: var(--sn-accent); --sn-fg: var(--sn-on-primary); --sn-ring-c: transparent; }
  .sn-btn.sn-secondary { --sn-bg: var(--sn-raised); --sn-fg: var(--sn-label); --sn-ring-c: var(--sn-line-control); }
  .sn-btn.sn-soft { --sn-bg: var(--sn-pill-bg); --sn-fg: var(--sn-label2); --sn-ring-c: transparent; }
  .sn-btn.sn-ghost { --sn-bg: transparent; --sn-fg: var(--sn-label3); --sn-ring-c: transparent; }
  .sn-btn.sn-danger-soft { --sn-bg: var(--sn-danger-bg); --sn-fg: var(--sn-danger-ink); --sn-ring-c: color-mix(in srgb, var(--sn-danger) 28%, transparent); }
  @media (hover: hover) {
    .sn-btn.sn-primary:hover:not(:disabled) { --sn-bg: var(--sn-accent-hover); }
    .sn-btn.sn-secondary:hover:not(:disabled) { --sn-bg: var(--sn-fill-hover-solid); --sn-ring-c: var(--sn-line-control-hover); }
    .sn-btn.sn-soft:hover:not(:disabled) { --sn-bg: var(--sn-pill-hover); --sn-fg: var(--sn-label); }
    .sn-btn.sn-ghost:hover:not(:disabled) { --sn-bg: var(--sn-pill-bg); --sn-fg: var(--sn-label); }
    .sn-btn.sn-danger-soft:hover:not(:disabled) { --sn-bg: var(--sn-danger-bg); --sn-ring-c: var(--sn-danger); }
  }
  .sn-btn.sn-primary:active:not(:disabled) { --sn-bg: var(--sn-accent-active); }
  .sn-btn:active:not(:disabled) { transform: scale(var(--sn-press)); }
  .sn-btn:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
  .sn-btn:disabled { opacity: .36; cursor: not-allowed; transform: none; }

  .sn-ibtn { --sn-h: 28px; width: var(--sn-h); padding: 0; border-radius: 7px; }
  .sn-ibtn::after { content: ""; position: absolute; left: 50%; top: 50%; width: 32px; height: 32px; transform: translate(-50%, -50%); }
  .sn-ibtn:active:not(:disabled) { transform: scale(var(--sn-press-icon)); }

  .sn-btn .sn-txt {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    transition: opacity 95ms var(--sn-ease-out) 35ms, transform 140ms var(--sn-ease-out-strong) 35ms;
  }
  .sn-btn .mg-busy-layer, .sn-btn .mg-ok-layer {
    position: absolute; inset: 0; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    padding: 0 6px; pointer-events: none; white-space: nowrap; overflow: hidden; opacity: 0; transform: translateY(3px) scale(.96);
    transition: opacity 40ms var(--sn-ease-out) 0ms, transform 60ms var(--sn-ease-out) 0ms;
  }
  .sn-btn .mg-ok-layer .sn-ic { transform: scale(.65); transition: transform 200ms var(--sn-ease-overshoot) 35ms; }
  .sn-btn.sn-secondary.sn-ok .mg-ok-layer, .sn-btn.sn-soft.sn-ok .mg-ok-layer { color: var(--sn-success); }
  .sn-btn.sn-busy .sn-txt, .sn-btn.sn-ok .sn-txt {
    opacity: 0; transform: translateY(-3px) scale(.96);
    transition: opacity 40ms var(--sn-ease-out) 0ms, transform 60ms var(--sn-ease-out) 0ms;
  }
  .sn-btn.sn-busy .mg-busy-layer, .sn-btn.sn-ok .mg-ok-layer {
    opacity: 1; transform: translate3d(0, 0, 0); will-change: opacity, transform;
    transition: opacity 95ms var(--sn-ease-out) 35ms, transform 140ms var(--sn-ease-out-strong) 35ms;
  }
  .sn-btn.sn-ok .mg-ok-layer .sn-ic { transform: scale(1); }
  .sn-btn.sn-busy, .sn-btn.sn-ok { pointer-events: none; }
  .sn-btn.mg-shake { animation: mg-shake 360ms var(--sn-ease-out); }
  @keyframes mg-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-4px); } 45% { transform: translateX(4px); } 70% { transform: translateX(-2px); } 88% { transform: translateX(2px); } }
  @keyframes sn-spin-ic { to { transform: rotate(1turn); } }
  .is-spinning .sn-ic { animation: sn-spin-ic 760ms var(--sn-ease-in-out) infinite; }

  .sn-ld { --sn-ld-size: 16px; position: relative; display: inline-grid; place-items: center; width: var(--sn-ld-size); height: var(--sn-ld-size); color: currentColor; flex: none; vertical-align: middle; contain: layout style paint; }
  .sn-ld.sn-xs { --sn-ld-size: 14px; }
  .sn-ld.sn-sm { --sn-ld-size: 16px; }
  .sn-ld-matrix { grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 1px; }
  .sn-ld-matrix > i { display: block; width: 100%; height: 100%; border-radius: 50%; background: currentColor; will-change: transform, opacity; animation: sn-ld-mat 1.1s var(--sn-ease-in-out) infinite; }
  .sn-ld-matrix > i:nth-child(1) { animation-delay: 0s; }
  .sn-ld-matrix > i:nth-child(2), .sn-ld-matrix > i:nth-child(4) { animation-delay: .11s; }
  .sn-ld-matrix > i:nth-child(3), .sn-ld-matrix > i:nth-child(5), .sn-ld-matrix > i:nth-child(7) { animation-delay: .22s; }
  .sn-ld-matrix > i:nth-child(6), .sn-ld-matrix > i:nth-child(8) { animation-delay: .33s; }
  .sn-ld-matrix > i:nth-child(9) { animation-delay: .44s; }
  @keyframes sn-ld-mat { 0%, 100% { transform: scale(.4); opacity: .24; } 38% { transform: scale(1); opacity: 1; } }
  .sn-ld-arc > svg { width: 100%; height: 100%; transform-origin: center; will-change: transform; transform: translateZ(0); animation: sn-spin-ld 760ms linear infinite; }
  .sn-ld-arc .sn-ld-tr { fill: none; stroke: currentColor; stroke-width: 2.2; opacity: .2; }
  .sn-ld-arc .sn-ld-hd { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-dasharray: 20 40; }
  @keyframes sn-spin-ld { from { transform: rotate(0deg) translateZ(0); } to { transform: rotate(360deg) translateZ(0); } }
  .sn-btn:not(.sn-busy) .mg-busy-layer .sn-ld > svg, .sn-btn:not(.sn-busy) .mg-busy-layer .sn-ld > i { animation-play-state: paused; }

  .sn-seg {
    position: relative; display: inline-flex; align-items: center;
    height: 30px; padding: 2px; border-radius: var(--sn-r-full); background: var(--sn-seg-track);
    box-shadow: inset 0 0 0 1px var(--sn-line); user-select: none; flex-shrink: 0;
  }
  .sn-seg.keel-seg-sm { height: 26px; }
  .sn-seg .sn-thumb {
    pointer-events: none; position: absolute; top: 2px; bottom: 2px; left: 0;
    border-radius: var(--sn-r-full); background: var(--sn-seg-thumb); box-shadow: var(--sn-seg-shadow);
    transition: transform 260ms var(--sn-ease-out-strong), width 260ms var(--sn-ease-out-strong);
  }
  .sn-seg button {
    all: unset; box-sizing: border-box; position: relative; z-index: 1; display: inline-flex;
    align-items: center; justify-content: center; gap: 5px; height: 100%;
    padding: 0 12px; font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
    color: var(--sn-label3); white-space: nowrap; cursor: pointer; border-radius: var(--sn-r-full);
    transition: color 150ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
  }
  .sn-seg.keel-seg-sm button { padding: 0 9px; font-size: 11.5px; }
  @media (hover: hover) { .sn-seg button:hover { color: var(--sn-label); } }
  .sn-seg button[aria-selected="true"] { color: var(--sn-label); }
  .sn-seg button:active { transform: scale(.97); }
  .sn-seg button:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: -2px; }

  .keel-dd { position: relative; display: inline-block; }
  .keel-dd-btn {
    all: unset; box-sizing: border-box;
    display: inline-flex; align-items: center; gap: 6px;
    height: 28px; padding: 0 9px 0 11px; border-radius: var(--sn-r-full);
    background: var(--sn-raised); color: var(--sn-label);
    box-shadow: inset 0 0 0 1px var(--sn-line-control);
    font: 500 12px/1 var(--sn-sans); white-space: nowrap; cursor: pointer;
    transition: background-color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
  }
  .keel-dd-btn .keel-dd-lbl { max-width: 148px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keel-dd-btn .sn-ic[data-icon="chevronDown"] { color: var(--sn-label3); transition: transform 240ms var(--sn-ease-overshoot), color 140ms var(--sn-ease-out); }
  .keel-dd.is-open .keel-dd-btn { background: var(--sn-raised); box-shadow: inset 0 0 0 1px var(--sn-accent-line), 0 0 0 3px var(--sn-accent-tint); }
  .keel-dd.is-open .keel-dd-btn .sn-ic[data-icon="chevronDown"] { transform: rotate(180deg); color: var(--sn-accent); }
  @media (hover: hover) { .keel-dd-btn:hover { background: var(--sn-fill-hover-solid); box-shadow: inset 0 0 0 1px var(--sn-line-control-hover); } }
  .keel-dd-btn:active { transform: scale(.96); }
  .keel-dd-menu {
    position: absolute; left: 0; top: calc(100% + 6px); z-index: 60;
    min-width: 156px; max-width: 260px; max-height: 260px; overflow-y: auto;
    padding: 4px; border-radius: 11px;
    background: var(--sn-overlay);
    -webkit-backdrop-filter: blur(20px) saturate(1.6); backdrop-filter: blur(20px) saturate(1.6);
    box-shadow: var(--sn-menu-shadow);
    transform-origin: top left;
    opacity: 0; transform: translateY(-6px) scale(.95); pointer-events: none;
    transition: opacity 160ms var(--sn-ease-out), transform 230ms var(--sn-ease-overshoot);
  }
  .keel-dd-menu.is-up { top: auto; bottom: calc(100% + 6px); transform-origin: bottom left; transform: translateY(6px) scale(.95); }
  .keel-dd.is-open .keel-dd-menu { opacity: 1; transform: none; pointer-events: auto; }
  .keel-dd-opt {
    all: unset; box-sizing: border-box; width: 100%;
    display: flex; align-items: center; gap: 8px;
    min-height: 30px; padding: 0 9px; border-radius: 7px;
    font: 400 12px/18px var(--sn-sans); color: var(--sn-label); cursor: pointer;
    transition: background-color 120ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
  }
  .keel-dd-opt:active { transform: scale(.98); }
  .keel-dd-opt-txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keel-dd-opt-cnt { font: 400 11px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); flex: none; }
  .keel-dd-opt-chk { width: 14px; display: grid; place-items: center; color: var(--sn-accent); flex: none; opacity: 0; transform: scale(.55); transition: opacity 160ms var(--sn-ease-out), transform 220ms var(--sn-ease-overshoot); }
  .keel-dd-opt[aria-selected="true"] { font-weight: 500; background: var(--sn-accent-tint); }
  .keel-dd-opt[aria-selected="true"] .keel-dd-opt-chk { opacity: 1; transform: scale(1); }
  .keel-dd-sep { height: 1px; margin: 4px 6px; background: var(--sn-line); }
  @media (hover: hover) { .keel-dd-opt:hover { background: var(--sn-pill-bg); } }

  .sn-switch { position: relative; display: inline-flex; align-items: center; cursor: pointer; user-select: none; flex: none; }
  .sn-switch input { position: absolute; opacity: 0; pointer-events: none; }
  .sn-switch .sn-track {
    position: relative; width: 38px; height: 22px; border-radius: var(--sn-r-full);
    background: var(--sn-pill-hover); box-shadow: inset 0 0 0 1px var(--sn-line-control);
    transition: background-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out);
  }
  .sn-switch .sn-knob {
    position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: var(--sn-r-full);
    background: var(--sn-knob); box-shadow: 0 1px 3px rgba(0, 0, 0, .2);
    transform-origin: 0 50%; transition: transform 240ms var(--sn-ease-overshoot);
  }
  .sn-switch:active .sn-knob { transform: scaleX(1.16); }
  .sn-switch input:checked + .sn-track { background: var(--sn-accent); box-shadow: none; }
  .sn-switch input:checked + .sn-track .sn-knob { transform: translateX(16px); transform-origin: 100% 50%; background: var(--sn-knob-on); }
  .sn-switch:active input:checked + .sn-track .sn-knob { transform: translateX(16px) scaleX(1.16); }
  .sn-switch input:focus-visible + .sn-track { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
  .sn-switch input:disabled + .sn-track { opacity: .62; cursor: not-allowed; box-shadow: inset 0 0 0 1px var(--sn-line-control-hover); }

  .sn-input {
    height: 28px; padding: 0 10px; border: 0; border-radius: 8px;
    background: var(--sn-sunken); color: var(--sn-label);
    box-shadow: inset 0 0 0 1px var(--sn-line-control);
    font: 400 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
    appearance: textfield; -moz-appearance: textfield;
    transition: box-shadow 150ms var(--sn-ease-out), background-color 150ms var(--sn-ease-out);
  }
  .sn-input::-webkit-outer-spin-button, .sn-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  .sn-input:focus:not(:focus-visible) { outline: none; background: var(--sn-raised); box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
  .sn-input:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; background: var(--sn-raised); }

  .sn-tbl-wrap { position: relative; border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); background: var(--sn-raised); overflow: hidden; --sn-rh: 44px; }
  .sn-tbl-wrap.sn-compact { --sn-rh: 40px; }
  .sn-tbl-sc { overflow-x: auto; overscroll-behavior-x: none; scrollbar-width: none; }
  .sn-tbl-sc::-webkit-scrollbar { display: none; }
  .sn-tbl { width: 100%; border-collapse: separate; border-spacing: 0; font: 400 12px/17px var(--sn-sans); color: var(--sn-label); }
  .sn-tbl th {
    height: 34px; padding: 0 12px; text-align: left; font: 500 11px/16px var(--sn-sans);
    color: var(--sn-label3); white-space: nowrap; box-shadow: inset 0 -1px 0 var(--sn-line);
    background: color-mix(in srgb, var(--sn-label) 1.5%, var(--sn-raised));
  }
  .sn-tbl th.sn-r, .sn-tbl td.sn-r { text-align: right; }
  .sn-tbl th.sn-r .sn-sort { flex-direction: row-reverse; }
  .sn-tbl th .sn-sort {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 3px;
    height: 22px; margin: 0 -4px; padding: 0 4px; border-radius: var(--sn-r-sm); cursor: pointer;
    transition: background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out);
  }
  @media (hover: hover) { .sn-tbl th .sn-sort:hover { background: var(--sn-pill-bg); color: var(--sn-label2); } }
  .sn-tbl th .sn-sort .sn-ic { width: 11px; height: 11px; opacity: 0; transition: opacity 150ms var(--sn-ease-out), transform 220ms var(--sn-ease-out-strong); }
  .sn-tbl th .sn-sort.sn-on { color: var(--sn-label); }
  .sn-tbl th .sn-sort.sn-on .sn-ic { opacity: 1; }
  .sn-tbl th .sn-sort.sn-desc .sn-ic { transform: rotate(180deg); }
  .sn-tbl td {
    height: var(--sn-rh); padding: 7px 12px; background: var(--sn-raised); color: var(--sn-label); vertical-align: middle;
    box-shadow: inset 0 -1px 0 var(--sn-line); white-space: nowrap;
    transition: background-color 110ms var(--sn-ease-out);
  }
  .sn-tbl tbody tr:last-child td { box-shadow: none; }
  .sn-tbl tbody tr.sn-row-click { cursor: pointer; }
  @media (hover: hover) { .sn-tbl tbody tr:not(.sn-tbl-empty):not(.sn-tbl-detail):hover td { background: var(--sn-fill-hover-solid); } }
  .sn-tbl tbody tr.sn-row-drop td { background: color-mix(in srgb, var(--sn-danger) 5.5%, var(--sn-raised)); }
  @media (hover: hover) { .sn-tbl tbody tr.sn-row-drop:hover td { background: color-mix(in srgb, var(--sn-danger) 9.5%, var(--sn-raised)); } }
  .sn-tbl tbody tr.sn-detail-open > td { box-shadow: none; background: var(--sn-fill-hover-solid); }
  .sn-tbl tbody tr.sn-tbl-detail > td { height: auto; padding: 0; white-space: normal; background: var(--sn-detail-bg); color: var(--sn-label); box-shadow: inset 0 -1px 0 var(--sn-line); }
  .sn-tbl tbody tr.sn-tbl-detail:last-child > td { box-shadow: none; }
  .sn-tbl-detail-bd {
    display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: 0fr; opacity: 0;
    transition: grid-template-rows 220ms var(--sn-ease-open), opacity 160ms var(--sn-ease-out);
  }
  .sn-tbl tbody tr.sn-tbl-detail.sn-open .sn-tbl-detail-bd { grid-template-rows: 1fr; opacity: 1; }
  .sn-tbl-detail-in { min-width: 0; min-height: 0; overflow: hidden; padding: 0 12px; }
  .sn-tbl tbody tr.sn-tbl-detail.sn-open .sn-tbl-detail-in { padding: 9px 12px 11px; }
  .sn-tbl .sn-num { font-variant-numeric: tabular-nums; color: var(--sn-label); }
  .sn-tbl .sn-muted { color: var(--sn-label3); }
  .sn-tbl-foot {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    min-height: 42px; padding: 6px 12px; border-top: 1px solid var(--sn-line);
    background: var(--sn-raised);
    font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums;
  }
  .keel-tbl-pager { display: inline-flex; align-items: center; gap: 4px; }
  .sn-tbl-none { display: grid; justify-items: center; gap: 8px; padding: 28px 16px; white-space: normal; text-align: center; color: var(--sn-label3); }
  .sn-tbl-none b { font: 500 13px/18px var(--sn-sans); color: var(--sn-label); }

  .sn-ch-tip {
    position: fixed; left: 0; top: 0; z-index: 9999; pointer-events: none;
    min-width: 136px; padding: 8px 10px; border-radius: 10px;
    background: var(--sn-overlay); color: var(--sn-label);
    -webkit-backdrop-filter: blur(18px) saturate(1.6); backdrop-filter: blur(18px) saturate(1.6);
    box-shadow: var(--sn-e1);
    font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums;
    opacity: 0; transform: translate3d(-9999px, -9999px, 0) scale(.97);
    transition: opacity 130ms var(--sn-ease-out);
  }
  .sn-ch-tip.is-on { opacity: 1; }
  .sn-ch-tip-hd { font-weight: 600; color: var(--sn-label); margin-bottom: 4px; white-space: nowrap; }
  .sn-ch-tip-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; white-space: nowrap; }
  .sn-ch-tip-name { display: inline-flex; align-items: center; gap: 5px; color: var(--sn-label2); }
  .sn-ch-tip-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
  .sn-ch-tip-val { font-weight: 600; color: var(--sn-label); }

  .sn-tip {
    position: fixed; left: 0; top: 0; z-index: 9999; pointer-events: none;
    max-width: min(300px, calc(100vw - 20px)); padding: 6px 10px; border-radius: 9px;
    background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow);
    -webkit-backdrop-filter: blur(18px) saturate(1.6); backdrop-filter: blur(18px) saturate(1.6);
    font: 500 11.5px/17px var(--sn-sans); font-variant-numeric: tabular-nums;
    white-space: normal; word-break: break-word;
    opacity: 0; transform: translateY(-4px) scale(.96);
    transition: opacity 130ms var(--sn-ease-out), transform 180ms var(--sn-ease-out-strong);
  }
  .sn-tip.sn-on { opacity: 1; transform: none; }

  /* Satin 视口同步统一扫光骨架：1.2s 掠过 + 0.4s 呼吸停顿，整页所有占位共享同一道光 */
  @keyframes sn-sk { 0% { background-position: 100vw 0; } 75%, 100% { background-position: -100vw 0; } }
  @keyframes sn-sk-in { from { opacity: .42; } to { opacity: 1; } }
  .sn-sk {
    display: block; border-radius: var(--sn-r-xs);
    background-color: var(--sn-sk-base);
    background-image: linear-gradient(100deg, transparent 40%, var(--sn-sk-shine) 50%, transparent 60%);
    background-size: 200vw 100%; background-repeat: no-repeat; background-attachment: fixed;
    animation: sn-sk 1.6s linear infinite;
  }
  .sn-sk-pill { border-radius: var(--sn-r-full); }
  .sn-sk-circle { border-radius: 50%; flex: none; }
  .sn-sk-in { animation: sn-sk-in 170ms var(--sn-ease-out) both; }

  /* Satin NumberFlow 数值变化微动效：只动变化位，上下边缘渐隐，不撑高行盒 */
  .sn-nf {
    position: relative; display: inline-flex; align-items: center;
    white-space: nowrap; font-variant-numeric: tabular-nums; vertical-align: baseline;
  }
  .sn-nf-d, .sn-nf-c {
    position: relative; display: inline-block; height: 1.4em; line-height: 1.4em;
    margin-block: -.1em; overflow: hidden;
  }
  .sn-nf-d { width: 1ch; text-align: center; }
  .sn-nf-d::before { content: "\\200b"; display: inline; }
  .sn-nf-col {
    position: absolute; left: 0; top: 0; width: 100%; white-space: pre;
    line-height: 1.4em; text-align: center; will-change: transform;
  }
  .sn-nf-g { position: absolute; inset: 0; text-align: center; }
  .sn-nf[data-nf-style="roll"] .sn-nf-d,
  .sn-nf[data-nf-style="blur"] .sn-nf-d {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 20%, #000 80%, transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, #000 20%, #000 80%, transparent 100%);
  }
  .sn-nf-sr {
    position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip-path: inset(50%); white-space: nowrap;
  }

  .tone-ok, [class*="mg-"].tone-ok, [class*="keel-"].tone-ok, td.tone-ok { color: var(--sn-success); }
  .tone-warn, [class*="mg-"].tone-warn, [class*="keel-"].tone-warn, td.tone-warn { color: var(--sn-warning); }
  .tone-crit, [class*="mg-"].tone-crit, [class*="keel-"].tone-crit, td.tone-crit { color: var(--sn-danger); }

  @keyframes mg-pane-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  @keyframes keel-tbody-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
  @keyframes mg-delta-pop { 0% { opacity: 0; transform: translateY(4px) scale(.9); } 18% { opacity: 1; transform: none; } 82% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-4px); } }
  @keyframes mg-row-flash { 0% { background-color: var(--sn-accent-tint); } 100% { background-color: transparent; } }
  @media (prefers-reduced-motion: reduce) {
    .sn-ld *, .sn-ld > i, .sn-sk, .sn-sk-in { animation: none; }
    .sn-tbl-detail-bd { transition: none; }
  }
`;
}

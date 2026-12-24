export function renderAuxProcessesCss(): string {
  return `
      /* 进程页四级会话归属与服务全景工作台（项目 -> 会话 -> 分类 -> 服务） */
      @keyframes keel-live-breathe {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: .48; transform: scale(.86); }
      }
      @keyframes keel-arm-pop {
        0% { transform: scale(.93); }
        55% { transform: scale(1.045); }
        100% { transform: scale(1); }
      }
      @keyframes keel-arm-countdown {
        from { transform: scaleX(1); }
        to { transform: scaleX(0); }
      }

      /* 四阶段停止微交互：预备确认微弹 + 底部 3.2s 倒计时光条 + 范围高亮 + 执行态 + 退场动画 */
      .sn-btn[data-armed="1"] {
        overflow: hidden;
        animation: keel-arm-pop 220ms var(--sn-ease-overshoot);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 42%, transparent), 0 0 0 2.5px color-mix(in srgb, var(--sn-danger) 12%, transparent);
      }
      .sn-btn[data-armed="1"]::after {
        content: "";
        position: absolute; left: 0; right: 0; bottom: 0; height: 2px;
        background: var(--sn-danger); opacity: .78;
        transform-origin: left center; pointer-events: none;
        animation: keel-arm-countdown 3200ms linear forwards;
      }

      .keel-pt-item.is-stop-armed,
      .mg-proc-row.is-stop-armed {
        background: color-mix(in srgb, var(--sn-danger) 7.5%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 30%, transparent);
      }
      .keel-pt-item.is-stop-armed::before,
      .keel-pt-item.is-stop-armed + .keel-pt-item::before,
      .mg-proc-row.is-stop-armed::before,
      .mg-proc-row.is-stop-armed + .mg-proc-row::before { opacity: 0; }

      .keel-cat-sec.is-stop-armed {
        border-radius: 8px;
        background: color-mix(in srgb, var(--sn-danger) 5.5%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 28%, transparent);
      }
      .keel-sg-card.is-stop-armed {
        background: color-mix(in srgb, var(--sn-danger) 3.5%, var(--sn-raised));
        box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--sn-danger) 44%, transparent), var(--sn-card-shadow);
      }
      .keel-proj-sec.is-stop-armed > .keel-proj-hd {
        background: color-mix(in srgb, var(--sn-danger) 7.5%, transparent);
      }
      .keel-proj-sec.is-stop-armed .keel-sg-card {
        background: color-mix(in srgb, var(--sn-danger) 3%, var(--sn-raised));
        box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--sn-danger) 38%, transparent), var(--sn-card-shadow);
      }

      .is-stopping {
        opacity: .56;
        transition: opacity 180ms var(--sn-ease-out);
      }
      .is-exiting {
        overflow: hidden !important;
        pointer-events: none !important;
        opacity: 0 !important;
        height: 0 !important;
        min-height: 0 !important;
        margin-top: 0 !important;
        margin-bottom: 0 !important;
        padding-top: 0 !important;
        padding-bottom: 0 !important;
        border-top-width: 0 !important;
        border-bottom-width: 0 !important;
        transform: translateX(10px) scale(.985);
        transition: height 280ms var(--sn-ease-out-strong), opacity 220ms var(--sn-ease-out), transform 260ms var(--sn-ease-out-strong), margin 260ms var(--sn-ease-out-strong), padding 260ms var(--sn-ease-out-strong) !important;
      }

      /* 底部 Satin 毛玻璃轻提示 Toast */
      .keel-toast {
        position: fixed; left: 50%; bottom: 18px; z-index: 9999;
        display: inline-flex; align-items: center; gap: 7px;
        max-width: min(520px, calc(100vw - 40px));
        padding: 8px 14px; border-radius: 14px;
        background: var(--sn-overlay);
        -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
        box-shadow: var(--sn-menu-shadow), inset 0 0 0 1px var(--sn-line);
        color: var(--sn-label);
        font: 500 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums;
        pointer-events: none; opacity: 0;
        transform: translate(-50%, 14px) scale(.96);
        transition: opacity 180ms var(--sn-ease-out), transform 240ms var(--sn-ease-overshoot);
      }
      .keel-toast.is-show {
        opacity: 1;
        transform: translate(-50%, 0) scale(1);
      }
      .keel-toast-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--sn-accent); }
      .keel-toast[data-tone="ok"] .keel-toast-dot { background: var(--sn-success); }
      .keel-toast[data-tone="err"] .keel-toast-dot { background: var(--sn-danger); }
      .keel-toast[data-tone="warn"] .keel-toast-dot { background: var(--sn-warning); }
      .keel-toast-msg { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; word-break: break-word; line-height: 1.4; }

      .keel-proc-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      .keel-sg-stack { display: flex; flex-direction: column; gap: 18px; }
      .keel-proj-sec { display: flex; flex-direction: column; gap: 8px; }
      .keel-proj-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 2px 4px; min-height: 26px; cursor: pointer; user-select: none; border-radius: 7px;
        transition: background-color 140ms var(--sn-ease-out);
      }
      .keel-proj-left { min-width: 0; flex: 1; display: inline-flex; align-items: center; gap: 7px; }
      .keel-proj-ic {
        width: 22px; height: 22px; border-radius: 6px; flex: none;
        display: inline-grid; place-items: center;
        background: var(--sn-pill-bg); color: var(--sn-label2);
      }
      .keel-proj-name { font: 600 13.5px/18px var(--sn-sans); letter-spacing: -.01em; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-proj-live {
        display: inline-flex; align-items: center; gap: 4px; flex: none;
        padding: 1.5px 7px; border-radius: var(--sn-r-full);
        background: var(--sn-accent-tint); color: var(--sn-accent);
        font: 500 10.5px/14px var(--sn-sans);
      }
      .keel-proj-live i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; animation: keel-live-breathe 2.4s ease-in-out infinite; }
      .keel-proj-dir {
        all: unset; box-sizing: border-box; width: 20px; height: 20px; border-radius: 5px;
        display: inline-grid; place-items: center; cursor: pointer; flex: none;
        color: var(--sn-label3); opacity: .45; transition: background-color 130ms, color 130ms, opacity 130ms, transform 120ms;
      }
      @media (hover: hover) {
        .keel-proj-hd:hover .keel-proj-dir { opacity: .82; }
        .keel-proj-dir:hover { background: var(--sn-pill-bg); color: var(--sn-label); opacity: 1; transform: translate(.5px, -.5px); }
      }
      .keel-proj-dir:active { transform: scale(.9); }
      .keel-proj-right { display: inline-flex; align-items: center; gap: 5px; flex: none; }
      .keel-proj-meta { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-proj-stop { color: var(--sn-label3); }
      @media (hover: hover) { .keel-proj-stop:hover { color: var(--sn-danger-ink); background: var(--sn-danger-bg); } }
      .keel-proj-fold .sn-ic { transition: transform 220ms var(--sn-ease-out-strong); }
      .keel-proj-sec.is-collapsed .keel-proj-fold .sn-ic { transform: rotate(-90deg); }
      .keel-proj-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 240ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-proj-sec.is-collapsed .keel-proj-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-proj-drawer-in { min-height: 0; overflow: hidden; }
      .keel-proj-sessions { display: flex; flex-direction: column; gap: 8px; }
      .keel-proc-empty { padding: 30px 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--sn-label3); }
      .keel-proc-empty-title { font: 600 13.5px/19px var(--sn-sans); color: var(--sn-label); margin-top: 2px; }
      .keel-proc-empty-sub { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); max-width: 310px; }
      .keel-proc-empty .sn-btn { margin-top: 6px; }

      .keel-sg-card {
        background: var(--sn-raised); border-radius: var(--sn-r-lg);
        box-shadow: var(--sn-card-shadow); overflow: hidden;
        transition: box-shadow 200ms var(--sn-ease-out), opacity 180ms var(--sn-ease-out);
      }
      .keel-sg-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 10px 10px 14px; border-bottom: 1px solid var(--sn-line);
        cursor: pointer; transition: border-color 180ms var(--sn-ease-out);
      }
      .keel-sg-card.is-collapsed .keel-sg-hd { border-bottom-color: transparent; }
      .keel-sg-left { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
      .keel-sg-title-btn, .keel-sg-title-static {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; max-width: 100%;
        font: 600 13px/18px var(--sn-sans); color: var(--sn-label);
      }
      .keel-sg-title-btn {
        padding: 3px 8px 3px 6px; margin: -3px 0 -3px -6px; border-radius: 7px; cursor: pointer;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-sg-title-btn:hover { background: var(--sn-pill-bg); color: var(--sn-accent); } }
      .keel-sg-title-btn:active { transform: scale(.98); }
      .keel-sg-title-btn .sn-ic { color: var(--sn-label3); opacity: .65; transition: transform 160ms var(--sn-ease-out-strong), opacity 140ms, color 140ms; }
      @media (hover: hover) { .keel-sg-title-btn:hover .sn-ic { opacity: 1; color: var(--sn-accent); transform: translate(1.5px, -1.5px); } }
      .keel-sg-catbar {
        display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        padding-left: 13px; max-width: 100%;
        font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }
      .keel-sg-catsum { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .keel-sg-sep { opacity: .42; }
      .keel-sg-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-sg-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--sn-label3); opacity: .5; }
      .keel-sg-dot.is-run { background: var(--sn-accent); opacity: 1; box-shadow: 0 0 0 3px var(--sn-accent-tint); }
      .keel-sg-dot.is-wait { background: var(--sn-warning); opacity: 1; box-shadow: 0 0 0 3px var(--sn-warning-bg); }
      .keel-sg-dot.is-done { background: var(--sn-success); opacity: 1; }
      .keel-sg-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .keel-sg-meta { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-sg-fold .sn-ic { transition: transform 220ms var(--sn-ease-out-strong); }
      .keel-sg-card.is-collapsed .keel-sg-fold .sn-ic { transform: rotate(-90deg); }
      .keel-sg-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 240ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-sg-card.is-collapsed .keel-sg-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-sg-drawer-in { min-height: 0; overflow: hidden; }
      .keel-sg-list { padding: 6px; display: flex; flex-direction: column; }
      .keel-sg-list.has-cats { padding: 4px 6px 6px; gap: 2px; }

      /* 会话内服务分类小节 */
      .keel-cat-sec { position: relative; display: flex; flex-direction: column; transition: background-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out), opacity 180ms var(--sn-ease-out); }
      .keel-cat-sec + .keel-cat-sec { padding-top: 4px; margin-top: 2px; }
      .keel-cat-sec + .keel-cat-sec::before {
        content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px;
        background: var(--sn-line); pointer-events: none;
      }
      .keel-cat-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 6px 2px 4px; min-height: 28px; }
      .keel-cat-toggle {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px;
        padding: 3px 7px 3px 5px; border-radius: 6px; cursor: pointer; min-width: 0;
        transition: background-color 130ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-cat-toggle:hover { background: var(--sn-row-hover); } }
      .keel-cat-toggle:active { transform: scale(.97); }
      .keel-cat-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .72; transition: transform 200ms var(--sn-ease-out-strong), opacity 130ms; }
      .keel-cat-sec.is-collapsed .keel-cat-chev { transform: rotate(-90deg); }
      .keel-cat-toggle:hover .keel-cat-chev { opacity: 1; color: var(--sn-label); }
      .keel-cat-dot { width: 5.5px; height: 5.5px; border-radius: 50%; flex: none; background: var(--sn-label3); }
      .keel-cat-dot.tone-web { background: var(--sn-accent); }
      .keel-cat-dot.tone-data { background: var(--sn-viz-3); }
      .keel-cat-dot.tone-build { background: var(--sn-viz-2); }
      .keel-cat-dot.tone-ai { background: var(--sn-viz-4); }
      .keel-cat-dot.tone-bg { background: var(--sn-label3); }
      .keel-cat-name { font: 600 11.5px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-cat-cnt {
        padding: 0 5px; min-width: 16px; height: 16px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center;
        background: var(--sn-pill-bg); color: var(--sn-label3);
        font: 500 10.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
      }
      .keel-cat-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .keel-cat-meta { font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-cat-stop { height: 22px; padding: 0 7px; font-size: 11px; color: var(--sn-label3); }
      @media (hover: hover) { .keel-cat-stop:hover { color: var(--sn-danger-ink); background: var(--sn-danger-bg); } }
      .keel-cat-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 220ms var(--sn-ease-out-strong), opacity 170ms var(--sn-ease-out); }
      .keel-cat-sec.is-collapsed .keel-cat-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-cat-drawer-in { min-height: 0; overflow: hidden; }
      .keel-cat-items { display: flex; flex-direction: column; }

      .keel-pt-item { position: relative; border-radius: 8px; transition: background-color 150ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out), opacity 180ms var(--sn-ease-out); }
      .keel-pt-item + .keel-pt-item::before { content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px; background: var(--sn-line); pointer-events: none; transition: opacity 120ms; }
      @media (hover: hover) {
        .keel-pt-item:hover { background: var(--sn-row-hover); }
        .keel-pt-item:hover::before, .keel-pt-item:hover + .keel-pt-item::before { opacity: 0; }
      }
      .keel-pt-item.is-open { background: var(--sn-row-hover); }
      .keel-pt-item.is-open::before, .keel-pt-item.is-open + .keel-pt-item::before { opacity: 0; }
      .keel-pt-main { display: grid; grid-template-columns: 20px minmax(0, 1fr) 64px minmax(52px, auto); align-items: start; gap: 10px; padding: 9px 10px; cursor: pointer; }
      .keel-pt-main .mg-row-act { justify-self: end; }
      .keel-pt-logo { width: 20px; height: 20px; display: grid; place-items: center; margin-top: 1px; flex: none; }
      .keel-pt-body { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .keel-rt-tag { flex: none; padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/14px var(--sn-sans); }
      .keel-pt-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .5; margin-left: 2px; transition: transform 180ms var(--sn-ease-out-strong), opacity 140ms; }
      .keel-pt-item:hover .keel-pt-chev { opacity: .95; }
      .keel-pt-item.is-open .keel-pt-chev { transform: rotate(90deg); opacity: 1; color: var(--sn-label); }

      /* HTTP 链接胶囊与端口一键复制徽章 */
      .keel-port-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 3px; }
      .keel-port-chip {
        display: inline-flex; align-items: center; height: 22px; border-radius: var(--sn-r-full);
        font: 500 11px/1 var(--sn-mono); font-variant-numeric: tabular-nums;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), transform 100ms var(--sn-ease-out), box-shadow 140ms;
      }
      .keel-port-chip.is-http {
        background: var(--sn-accent-tint); box-shadow: inset 0 0 0 1px var(--sn-accent-line);
        color: var(--sn-accent); overflow: hidden; padding: 0 2px 0 0;
      }
      .keel-port-open {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 4px;
        height: 22px; padding: 0 7px 0 8px; cursor: pointer; color: inherit;
        transition: background-color 120ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-port-open:hover { background: color-mix(in srgb, var(--sn-accent) 12%, transparent); } }
      .keel-port-open:active { transform: scale(.97); }
      .keel-port-ic {
        all: unset; box-sizing: border-box; width: 20px; height: 18px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center; cursor: pointer; color: var(--sn-label2);
        transition: background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-port-ic:hover { background: color-mix(in srgb, var(--sn-accent) 15%, transparent); color: var(--sn-label); } }
      .keel-port-ic:active { transform: scale(.88); }
      .keel-port-ic.is-copied { color: var(--sn-success); background: var(--sn-success-bg); }
      .keel-port-chip.is-tcp {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px;
        height: 22px; padding: 0 8px; border-radius: var(--sn-r-full); cursor: pointer;
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 500 11px/1 var(--sn-mono); font-variant-numeric: tabular-nums;
        transition: background-color 140ms var(--sn-ease-out), color 140ms, transform 100ms;
      }
      @media (hover: hover) { .keel-port-chip.is-tcp:hover { background: var(--sn-pill-hover); color: var(--sn-label); } }
      .keel-port-chip.is-tcp:active { transform: scale(.96); }
      .keel-port-chip.is-tcp.is-copied { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-port-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--sn-success); flex: none; }

      /* 进程详情抽屉 */
      .keel-pt-detail { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-pt-item.is-open .keel-pt-detail { grid-template-rows: 1fr; opacity: 1; }
      .keel-pt-detail-in { min-height: 0; overflow: hidden; padding: 0 10px; display: flex; flex-direction: column; gap: 8px; }
      .keel-pt-item.is-open .keel-pt-detail-in { padding: 2px 10px 10px 40px; }
      .keel-pt-cmd-box { background: var(--sn-detail-bg); border-radius: 8px; box-shadow: inset 0 0 0 1px var(--sn-line); padding: 7px 9px; display: flex; flex-direction: column; gap: 5px; }
      .keel-pt-cmd-hd { display: flex; align-items: center; justify-content: space-between; font: 500 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-pt-cmd { font: 400 11px/16px var(--sn-mono); color: var(--sn-label2); word-break: break-all; white-space: pre-wrap; max-height: 72px; overflow-y: auto; }
      .keel-pt-cwd-row { display: flex; align-items: center; gap: 8px; font: 400 11px/16px var(--sn-sans); min-width: 0; }
      .keel-pt-k { color: var(--sn-label3); flex: none; }
      .keel-pt-cwd { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--sn-mono); color: var(--sn-label2); }
      .keel-pt-cwd-acts { display: inline-flex; align-items: center; gap: 4px; flex: none; }
      .keel-mini-act {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 3px;
        height: 20px; padding: 0 6px; border-radius: 5px; cursor: pointer;
        font: 500 10.5px/1 var(--sn-sans); color: var(--sn-label3); background: var(--sn-pill-bg);
        transition: background-color 120ms, color 120ms, transform 100ms;
      }
      @media (hover: hover) { .keel-mini-act:hover { background: var(--sn-pill-hover); color: var(--sn-label); } }
      .keel-mini-act:active { transform: scale(.94); }
      .keel-mini-act.is-copied { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-pt-meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; }
      .keel-pt-meta-grid > div { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .keel-pt-meta-grid span { font: 400 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-pt-meta-grid b { font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      /* 响应式断点 */
      @media (max-width: 640px) {
        .keel-kpi-3 { grid-template-columns: 1fr; gap: 10px; }
        .keel-dist-grid { grid-template-columns: 1fr; gap: 10px; }
        .keel-dist-body { grid-template-columns: 102px minmax(0, 1fr); gap: 12px; }
        .keel-ring-box { width: 102px; height: 102px; }
        .keel-q-grid { grid-template-columns: 1fr; gap: 14px; }
        .keel-hl-row { grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto; gap: 6px 8px; }
        .keel-hl-model { grid-column: 1; grid-row: 1; }
        .keel-hl-pct { grid-column: 2; grid-row: 1; }
        .keel-hl-rail { grid-column: 1 / -1; grid-row: 2; gap: 2px; }
        .keel-hl-sq { border-radius: 2px; }
        .keel-col-wide { display: none; }
        .keel-tbl-board .sn-tbl { table-layout: fixed; width: 100%; }
        .keel-tbl-board .sn-tbl th, .keel-tbl-board .sn-tbl td { padding-left: 5px; padding-right: 5px; }
        .keel-col-chev { width: 22px; padding-left: 6px !important; padding-right: 2px !important; }
        .keel-col-time { width: 62px; }
        .keel-col-tok { width: 70px; }
        .keel-col-cost { width: 88px; padding-right: 8px !important; }
        .keel-only-narrow { display: block; font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .keel-req-detail-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px 10px; }
        .keel-req-detail-grid > div { grid-column: span 2; }
        .keel-req-detail-grid > div:nth-child(4), .keel-req-detail-grid > div:nth-child(5) { grid-column: span 3; }
        .keel-req-detail-grid > div.keel-req-detail-acct { grid-column: 1 / -1; }
        .keel-req-detail-grid > div.keel-req-detail-acct b { white-space: normal; overflow-wrap: anywhere; }
        .keel-req-main { max-width: 100%; }
        .keel-tier-chip { display: none; }
        .keel-size-dd { display: none; }
        .keel-tbl-foot { padding: 6px 10px; gap: 6px; }
        .keel-proj-hd { gap: 6px; }
        .keel-proj-meta { font-size: 11px; }
        .keel-sg-hd { padding: 9px 8px 9px 12px; }
        .keel-sg-meta { display: none; }
        .keel-cat-hd { padding: 4px 4px 2px 2px; gap: 6px; }
        .keel-cat-meta { font-size: 10.5px; }
        .keel-pt-main { grid-template-columns: 20px minmax(0, 1fr) 56px minmax(46px, auto); gap: 8px; padding: 8px; }
        .keel-pt-item.is-open .keel-pt-detail-in { padding: 2px 8px 10px 10px; }
        .keel-pt-meta-grid { grid-template-columns: 1fr; }
        .mg-tools { gap: 1px; }
        .mg-tools .sn-ibtn { width: 28px; height: 28px; }
        .sn-seg button { padding: 0 8px; font-size: 11.5px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .keel-proj-live i, .sn-btn[data-armed="1"], .sn-btn[data-armed="1"]::after { animation: none; }
      }
      @media (min-width: 640px) {
        .mg-head-in { padding: 12px 24px 12px; }
        .mg-body { padding: 62px 24px 32px; }
        .mg-body.is-table-view { padding: 60px 24px 16px; }
      }
  `;
}

export function buildSpotlightStyles(): string {
  return `
    @keyframes agy-sp-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.42;transform:scale(.84)}}
    @keyframes agy-sp-aurora-sweep{0%{transform:translate3d(-100%,0,0);opacity:0}15%{opacity:.95}85%{opacity:.95}100%{transform:translate3d(220%,0,0);opacity:0}}
    [data-agy-sp-running="true"]{
      --agy-sp-row-bg:color-mix(in srgb,var(--primary,#2563eb) 8.5%,var(--agy-sp-opaque-base,#f7f7f8));
      --agy-sp-row-bg-hover:color-mix(in srgb,var(--primary,#2563eb) 13%,var(--agy-sp-opaque-base,#f7f7f8));
      position:relative!important;border-radius:8px!important;
      transition:background-color 160ms ease,box-shadow 160ms ease;
    }
    html[data-agy-sp-style="pill"] [data-agy-sp-running="true"]{
      background:var(--agy-sp-row-bg)!important;
      outline:1px solid color-mix(in srgb,var(--primary,#2563eb) 22%,transparent);outline-offset:-1px;
    }
    html[data-agy-sp-style="pill"] [data-agy-sp-running="true"]:hover,
    html[data-agy-sp-style="pill"] [data-agy-sp-running="true"]:focus-within{
      background:var(--agy-sp-row-bg-hover)!important;
      outline:1px solid color-mix(in srgb,var(--primary,#2563eb) 32%,transparent);outline-offset:-1px;
    }
    html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]{
      --agy-sp-row-bg:color-mix(in srgb,var(--primary,#2563eb) 8%,var(--agy-sp-opaque-base,#f7f7f8));
      --agy-sp-row-bg-hover:color-mix(in srgb,var(--primary,#2563eb) 12.5%,var(--agy-sp-opaque-base,#f7f7f8));
      background:linear-gradient(90deg,color-mix(in srgb,var(--primary,#2563eb) 11%,var(--agy-sp-opaque-base,#f7f7f8)) 0%,var(--agy-sp-row-bg) 100%)!important;
      outline:1px solid color-mix(in srgb,var(--primary,#2563eb) 26%,transparent);outline-offset:-1px;overflow:hidden;
    }
    html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]:hover,
    html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]:focus-within{background:var(--agy-sp-row-bg-hover)!important;}
    html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]::after{
      content:"";position:absolute;left:0;bottom:0;width:48%;height:2px;border-radius:999px;
      background:linear-gradient(90deg,transparent 0%,var(--primary,#2563eb) 50%,transparent 100%);
      animation:agy-sp-aurora-sweep 2.6s linear infinite;pointer-events:none;z-index:4;
    }
    html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"]{
      --agy-sp-row-bg:color-mix(in srgb,var(--foreground,#1f2328) 4.5%,var(--agy-sp-opaque-base,#f7f7f8));
      --agy-sp-row-bg-hover:color-mix(in srgb,var(--foreground,#1f2328) 7.5%,var(--agy-sp-opaque-base,#f7f7f8));
      background:var(--agy-sp-row-bg)!important;
      outline:1px solid color-mix(in srgb,var(--border,rgba(0,0,0,.14)) 100%,transparent);outline-offset:-1px;
    }
    html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"]:hover,
    html[data-agy-sp-style="subtle"] [data-agy-sp-running="true"]:focus-within{background:var(--agy-sp-row-bg-hover)!important;}
    [data-agy-sp-running="true"]:hover,[data-agy-sp-running="true"]:focus-within{
      --sidebar:var(--agy-sp-row-bg-hover);--sidebar-background:var(--agy-sp-row-bg-hover);--sidebar-muted:var(--agy-sp-row-bg-hover);--sidebar-accent:var(--agy-sp-row-bg-hover);
      --color-sidebar:var(--agy-sp-row-bg-hover);--color-sidebar-muted:var(--agy-sp-row-bg-hover);--color-sidebar-accent:var(--agy-sp-row-bg-hover);
      --accent:var(--agy-sp-row-bg-hover);--secondary:var(--agy-sp-row-bg-hover);--muted:var(--agy-sp-row-bg-hover);
      --color-accent:var(--agy-sp-row-bg-hover);--color-secondary:var(--agy-sp-row-bg-hover);--color-muted:var(--agy-sp-row-bg-hover);
      --card:var(--agy-sp-row-bg-hover);--background:var(--agy-sp-row-bg-hover);
    }
    [data-agy-sp-running="true"] .agy-row-actions button:hover,
    [data-agy-sp-running="true"] .agy-row-actions [role="button"]:hover{
      background:color-mix(in srgb,var(--primary,#2563eb) 16%,transparent)!important;color:var(--foreground,#1f2328)!important;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"]{
      --agy-sp-row-bg:color-mix(in srgb,#f59e0b 10.5%,var(--agy-sp-opaque-base,#f7f7f8))!important;
      --agy-sp-row-bg-hover:color-mix(in srgb,#f59e0b 15.5%,var(--agy-sp-opaque-base,#f7f7f8))!important;
      background:var(--agy-sp-row-bg)!important;
      outline:1px solid color-mix(in srgb,#f59e0b 32%,transparent)!important;outline-offset:-1px;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"]:hover,
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"]:focus-within{
      background:var(--agy-sp-row-bg-hover)!important;
      outline:1px solid color-mix(in srgb,#f59e0b 42%,transparent)!important;outline-offset:-1px;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"]::after{
      background:linear-gradient(90deg,transparent 0%,#f59e0b 50%,transparent 100%)!important;animation:none!important;opacity:.72!important;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"] .agy-row-actions button:hover,
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"] .agy-row-actions [role="button"]:hover{background:rgba(245,158,11,.20)!important;}
    [data-agy-sp-running="true"][data-agy-sp-status="completed"]{
      --agy-sp-row-bg:color-mix(in srgb,#10b981 10%,var(--agy-sp-opaque-base,#f7f7f8))!important;
      --agy-sp-row-bg-hover:color-mix(in srgb,#10b981 15%,var(--agy-sp-opaque-base,#f7f7f8))!important;
      background:var(--agy-sp-row-bg)!important;
      outline:1px solid color-mix(in srgb,#10b981 30%,transparent)!important;outline-offset:-1px;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="completed"]:hover,
    [data-agy-sp-running="true"][data-agy-sp-status="completed"]:focus-within{
      background:var(--agy-sp-row-bg-hover)!important;
      outline:1px solid color-mix(in srgb,#10b981 42%,transparent)!important;outline-offset:-1px;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="completed"]::after{
      background:linear-gradient(90deg,transparent 0%,#10b981 50%,transparent 100%)!important;animation:none!important;opacity:.72!important;
    }
    [data-agy-sp-running="true"][data-agy-sp-status="completed"] .agy-row-actions button:hover,
    [data-agy-sp-running="true"][data-agy-sp-status="completed"] .agy-row-actions [role="button"]:hover{background:rgba(16,185,129,.18)!important;}
    [data-agy-sp-running="true"] a[href^="/c/"]{font-weight:560;}
    [data-agy-sp-running="true"][data-agy-sp-current="true"]{position:relative!important;}
    [data-agy-sp-running="true"][data-agy-sp-current="true"]::before{
      content:"";position:absolute;left:3px;top:50%;width:2.5px;height:14px;border-radius:999px;
      transform:translateY(-50%);background:var(--primary,#2f75c3);pointer-events:none;z-index:4;
    }
    .dark [data-agy-sp-running="true"][data-agy-sp-current="true"]::before{background:#4da3ff;}
    [data-agy-sp-running="true"][data-agy-sp-status="waiting"][data-agy-sp-current="true"]::before{background:#f59e0b;}
    [data-agy-sp-running="true"][data-agy-sp-status="completed"][data-agy-sp-current="true"]::before{background:#10b981;}
    .agy-sp-inline-timer{
      display:inline-flex;align-items:center;justify-content:center;margin-left:6px;margin-right:4px;padding:1px 7px;border-radius:999px;
      border:1px solid color-mix(in srgb,var(--primary,#2563eb) 28%,transparent);
      background:color-mix(in srgb,var(--primary,#2563eb) 10%,var(--agy-sp-opaque-base,#ffffff));
      color:var(--primary,#2563eb);font-size:10.5px;font-weight:560;line-height:1.3;letter-spacing:.01em;
      font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;position:relative;z-index:3;pointer-events:none;user-select:none;
    }
    .agy-sp-inline-timer[data-placement="tail"]{margin-left:auto;margin-right:2px;}
    .agy-sp-inline-timer[data-status="waiting"],.agy-sp-inline-timer[data-status="cancelling"]{
      border-color:rgba(245,158,11,.42);background:color-mix(in srgb,#f59e0b 14%,var(--agy-sp-opaque-base,#ffffff));color:#d97706;
    }
    .dark .agy-sp-inline-timer[data-status="waiting"]{color:#fbbf24;}
    .agy-sp-inline-timer[data-status="completed"]{
      border-color:rgba(16,185,129,.40);background:color-mix(in srgb,#10b981 13%,var(--agy-sp-opaque-base,#ffffff));color:#059669;
    }
    .dark .agy-sp-inline-timer[data-status="completed"]{color:#34d399;}
    [data-agy-sp-muted-age="true"],[data-agy-sp-muted-dot="true"]{display:none!important;}
    .agy-sidebar-row:hover .agy-sp-inline-timer,.agy-sidebar-row:focus-within .agy-sp-inline-timer,
    [data-agy-sp-running="true"]:hover .agy-sp-inline-timer,[data-agy-sp-running="true"]:focus-within .agy-sp-inline-timer{display:none!important;}
    .agy-sp-hover-card{font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif);box-sizing:border-box;position:fixed;top:0;left:0;border-radius:12px;overflow:hidden;visibility:hidden;opacity:0;pointer-events:none;border:1px solid color-mix(in srgb,var(--border,rgba(15,23,42,.1)) 95%,transparent);background:color-mix(in srgb,var(--popover,var(--card,#ffffff)) 96%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:var(--popover-foreground,var(--foreground,#1f2328));box-shadow:0 8px 24px rgba(15,23,42,.11),0 1px 3px rgba(15,23,42,.06);z-index:10020;width:274px;max-width:min(292px,calc(100vw - 24px));padding:11px 12px 10px;transform:translate3d(-3px,0,0);transition:opacity 130ms ease,transform 130ms ease;}
    .dark .agy-sp-hover-card{box-shadow:0 14px 34px rgba(0,0,0,.46),0 2px 6px rgba(0,0,0,.28);}
    .agy-sp-hover-card[data-open="true"]{visibility:visible;opacity:1;transform:translate3d(0,0,0);}
    .agy-sp-hc-eyebrow{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;overflow:hidden;margin-bottom:4px;}
    .agy-sp-hc-title{font-size:12.5px;font-weight:600;line-height:1.38;color:var(--foreground,#1f2328);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;}
    .agy-sp-hc-badge{display:inline-flex;align-items:center;gap:4px;flex:0 1 auto;min-width:0;max-width:100%;overflow:hidden;font-size:10.5px;font-weight:560;line-height:1.2;color:var(--muted-foreground,#6b7280);}
    .agy-sp-hc-badge::before{content:"";width:5.5px;height:5.5px;border-radius:999px;flex:none;background:currentColor;opacity:.7;}
    .agy-sp-hc-badge-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .agy-sp-hc-badge[data-status="running"]{color:var(--primary,#2563eb);}
    .agy-sp-hc-badge[data-status="running"]::before{opacity:1;}
    .agy-sp-hc-badge[data-status="waiting"],.agy-sp-hc-badge[data-status="cancelling"]{color:#d97706;}
    .dark .agy-sp-hc-badge[data-status="waiting"]{color:#fbbf24;}
    .agy-sp-hc-badge[data-status="completed"]{color:#059669;}
    .agy-sp-hc-badge[data-status="completed"]::before{opacity:1;}
    .dark .agy-sp-hc-badge[data-status="completed"]{color:#34d399;}
    .agy-sp-hc-model{flex:0 1 auto;min-width:0;max-width:48%;font-size:10.5px;color:var(--muted-foreground,#7a818c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right;}
    .agy-sp-hc-grid{margin-top:9px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;border-radius:9px;overflow:hidden;border:1px solid color-mix(in srgb,var(--border,rgba(15,23,42,.08)) 88%,transparent);background:color-mix(in srgb,var(--border,rgba(15,23,42,.08)) 82%,transparent);}
    .agy-sp-hc-cell{padding:7px 9px;background:color-mix(in srgb,var(--secondary,#f7f7f8) 46%,var(--popover,var(--card,#ffffff)));min-width:0;}
    .agy-sp-hc-cell-label{font-size:10px;line-height:1.2;color:var(--muted-foreground,#7a818c);}
    .agy-sp-hc-cell-value{margin-top:2px;font-size:13px;font-weight:620;line-height:1.25;letter-spacing:-.01em;color:var(--foreground,#1f2328);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-hc-cell-value[data-tone="good"]{color:#059669;}
    .dark .agy-sp-hc-cell-value[data-tone="good"]{color:#34d399;}
    .agy-sp-hc-cell-sub{margin-top:2px;font-size:10px;line-height:1.2;color:color-mix(in srgb,var(--muted-foreground,#7a818c) 82%,transparent);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-hc-foot{margin-top:8px;padding-top:7px;border-top:1px solid color-mix(in srgb,var(--border,rgba(15,23,42,.08)) 70%,transparent);display:flex;flex-direction:column;gap:3px;font-size:11px;line-height:1.3;color:var(--muted-foreground,#7a818c);font-variant-numeric:tabular-nums;}
    .agy-sp-hc-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;}
    .agy-sp-hc-meta-row>span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-hc-duration-inline{flex:0 0 auto;max-width:56%;color:var(--foreground,#1f2328);font-weight:530;}
    .agy-sp-hc-duration-inline[data-active="true"]{color:var(--primary,#2563eb);}
    .agy-sp-hc-duration-inline[data-status="waiting"]{color:#d97706;}
    .dark .agy-sp-hc-duration-inline[data-status="waiting"]{color:#fbbf24;}
    .agy-sp-hc-duration-inline[data-status="completed"]{color:#059669;}
    .dark .agy-sp-hc-duration-inline[data-status="completed"]{color:#34d399;}
    .agy-sp-hc-stage{font-size:10.5px;color:var(--muted-foreground,#7a818c);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .agy-sp-hc-pending{margin-top:9px;padding:8px 10px;border-radius:9px;border:1px dashed color-mix(in srgb,var(--border,rgba(15,23,42,.12)) 95%,transparent);background:color-mix(in srgb,var(--secondary,#f7f7f8) 45%,transparent);font-size:11px;color:var(--muted-foreground,#7a818c);}
    [data-keel-fade="top"]{-webkit-mask-image:linear-gradient(to bottom,transparent 0,rgba(0,0,0,.45) 12px,#000 28px,#000 100%);mask-image:linear-gradient(to bottom,transparent 0,rgba(0,0,0,.45) 12px,#000 28px,#000 100%);}
    [data-keel-fade="bottom"]{-webkit-mask-image:linear-gradient(to bottom,#000 0,#000 calc(100% - 28px),rgba(0,0,0,.45) calc(100% - 12px),transparent 100%);mask-image:linear-gradient(to bottom,#000 0,#000 calc(100% - 28px),rgba(0,0,0,.45) calc(100% - 12px),transparent 100%);}
    [data-keel-fade="both"]{-webkit-mask-image:linear-gradient(to bottom,transparent 0,rgba(0,0,0,.45) 12px,#000 28px,#000 calc(100% - 28px),rgba(0,0,0,.45) calc(100% - 12px),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,rgba(0,0,0,.45) 12px,#000 28px,#000 calc(100% - 28px),rgba(0,0,0,.45) calc(100% - 12px),transparent 100%);}
    [data-agy-sp-suppressed-tip="true"]{opacity:0!important;visibility:hidden!important;pointer-events:none!important;}
    @media (prefers-reduced-motion:reduce){html[data-agy-sp-style="aurora"] [data-agy-sp-running="true"]::after{animation:none!important;}}
  `;
}

export const SP_DOCK_STYLE_ID = 'agy-keel-spotlight-dock-css';

export function buildSpotlightDockStyles(): string {
  return `
    .agy-sp-dock,.agy-sp-dock-popover{font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif);box-sizing:border-box;}
    .agy-sp-dock{display:flex;flex-direction:column;gap:4px;width:100%;min-width:0;margin:2px 0;padding:0;}
    .agy-sp-dock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;height:32px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--foreground,#1f2328);font-family:inherit;font-size:13px;font-weight:500;line-height:1.25;text-align:left;cursor:pointer;box-sizing:border-box;transition:background-color 140ms ease,color 140ms ease;}
    .agy-sp-dock-head:hover{background:var(--sidebar-muted,color-mix(in srgb,var(--foreground,#1f2328) 6%,transparent));}
    .agy-sp-dock-head:active{transform:scale(.992);}
    .agy-sp-dock-head-left{display:inline-flex;align-items:center;gap:8px;min-width:0;flex:1;}
    .agy-sp-dock-icon{width:15px;height:15px;flex:none;color:var(--muted-foreground,#6b7280);display:inline-flex;align-items:center;justify-content:center;transition:color 140ms ease;}
    .agy-sp-dock-head:hover .agy-sp-dock-icon{color:var(--foreground,#1f2328);}
    .agy-sp-dock-label{font-size:13px;font-weight:500;color:var(--foreground,#1f2328);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-dock-head-right{display:inline-flex;align-items:center;gap:7px;flex:none;}
    .agy-sp-dock-chevron{width:13px;height:13px;flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--muted-foreground,#8a919c);transform:rotate(0deg);transition:transform 210ms cubic-bezier(.22,1,.36,1),color 140ms ease;}
    .agy-sp-dock-head:hover .agy-sp-dock-chevron{color:var(--foreground,#1f2328);}
    .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-chevron{transform:rotate(-90deg);}
    .agy-sp-dock-counts{display:inline-flex;align-items:center;gap:4px;flex:none;font-size:11px;font-variant-numeric:tabular-nums;}
    .agy-sp-dock-count{display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:560;line-height:1.35;}
    .agy-sp-dock-count::before{content:"";width:5px;height:5px;border-radius:999px;background:currentColor;flex:none;}
    .agy-sp-dock-count[data-kind="waiting"]{color:#b45309;background:rgba(245,158,11,.12);}
    .agy-sp-dock-count[data-kind="running"]{color:var(--primary,#2563eb);background:color-mix(in srgb,var(--primary,#2563eb) 11%,transparent);}
    .agy-sp-dock-count[data-kind="completed"]{color:#059669;background:rgba(16,185,129,.12);}
    .dark .agy-sp-dock-count[data-kind="waiting"]{color:#fbbf24;background:rgba(245,158,11,.16);}
    .dark .agy-sp-dock-count[data-kind="completed"]{color:#34d399;background:rgba(16,185,129,.16);}
    .agy-sp-dock-collapse{display:grid;grid-template-rows:1fr;opacity:1;transition:grid-template-rows 220ms cubic-bezier(.22,1,.36,1),opacity 180ms ease;}
    .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-collapse{grid-template-rows:0fr;opacity:0;pointer-events:none;}
    .agy-sp-dock-collapse-inner{min-height:0;overflow:hidden;}
    .agy-sp-dock-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:1px 0 2px;max-height:166px;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted-foreground,#7a818c) 24%,transparent) transparent;transform:translate3d(0,0,0);transition:transform 210ms cubic-bezier(.22,1,.36,1);}
    .agy-sp-dock-list:hover{scrollbar-color:color-mix(in srgb,var(--muted-foreground,#7a818c) 42%,transparent) transparent;}
    .agy-sp-dock-list::-webkit-scrollbar,.agy-sp-dock-popover-list::-webkit-scrollbar{width:4px;height:4px;}
    .agy-sp-dock-list::-webkit-scrollbar-thumb,.agy-sp-dock-popover-list::-webkit-scrollbar-thumb{border-radius:999px;background:color-mix(in srgb,var(--muted-foreground,#7a818c) 24%,transparent);}
    .agy-sp-dock-list:hover::-webkit-scrollbar-thumb,.agy-sp-dock-popover-list:hover::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--muted-foreground,#7a818c) 42%,transparent);}
    .agy-sp-dock[data-collapsed="true"] .agy-sp-dock-list{transform:translate3d(0,-4px,0);}
    .agy-sp-dock-item{position:relative;flex:0 0 auto;display:flex;flex-direction:column;justify-content:center;gap:1px;width:100%;min-height:30px;padding:4px 8px;border:0;border-radius:8px;text-decoration:none;color:var(--foreground,#1f2328);font-family:inherit;font-size:12.5px;font-weight:500;line-height:1.32;cursor:pointer;box-sizing:border-box;background:transparent;transition:background-color 140ms ease,box-shadow 140ms ease,color 120ms ease,transform 100ms ease;}
    .agy-sp-dock-main{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;width:100%;}
    .agy-sp-dock-meta{padding-left:12px;font-size:10.5px;font-weight:450;line-height:1.3;color:var(--muted-foreground,#7a818c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-meta{color:#b45309;}
    .dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-meta{color:#fbbf24;}
    .agy-sp-dock-tail{display:inline-flex;align-items:center;gap:4px;flex:none;}
    .agy-sp-dock-ack{display:none;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:5px;background:rgba(16,185,129,.14);color:#059669;font-family:inherit;font-size:10.5px;font-weight:600;line-height:1;cursor:pointer;}
    .dark .agy-sp-dock-ack{background:rgba(16,185,129,.22);color:#34d399;}
    .agy-sp-dock-ack:hover{background:rgba(16,185,129,.28);}
    .agy-sp-dock-item[data-status="completed"]:hover .agy-sp-dock-item-time{display:none;}
    .agy-sp-dock-item[data-status="completed"]:hover .agy-sp-dock-ack:not([hidden]){display:inline-flex;}
    .agy-sp-dock-item:hover{background:var(--sidebar-muted,color-mix(in srgb,var(--foreground,#1f2328) 6%,transparent));}
    .agy-sp-dock-item:active{transform:scale(.992);}
    .agy-sp-dock-item[data-current="true"]{background:color-mix(in srgb,var(--primary,#2f75c3) 9%,var(--agy-sp-opaque-base,#ffffff));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--primary,#2f75c3) 20%,transparent);font-weight:560;}
    .dark .agy-sp-dock-item[data-current="true"]{background:color-mix(in srgb,var(--primary,#3b82f6) 15%,var(--agy-sp-opaque-base,#18191d));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--primary,#60a5fa) 24%,transparent);}
    .agy-sp-dock-item[data-status="waiting"][data-current="true"]{background:color-mix(in srgb,#f59e0b 11%,var(--agy-sp-opaque-base,#ffffff));box-shadow:inset 0 0 0 1px rgba(245,158,11,.28);}
    .agy-sp-dock-item[data-status="completed"][data-current="true"]{background:color-mix(in srgb,#10b981 10%,var(--agy-sp-opaque-base,#ffffff));box-shadow:inset 0 0 0 1px rgba(16,185,129,.26);}
    .agy-sp-dock-dot{width:6px;height:6px;border-radius:999px;flex:none;background:var(--primary,#2563eb);animation:agy-sp-pulse 1.8s ease-in-out infinite;}
    .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-dot{background:#f59e0b;box-shadow:0 0 0 2.5px rgba(245,158,11,.16);animation:none;}
    .agy-sp-dock-item[data-status="cancelling"] .agy-sp-dock-dot{background:#f59e0b;}
    .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-dot{background:#10b981;animation:none;}
    .dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-dot{background:#fbbf24;box-shadow:0 0 0 2.5px rgba(251,191,36,.18);}
    .dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-dot{background:#34d399;}
    .agy-sp-dock-item-title{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .agy-sp-dock-item-time{flex:none;color:var(--muted-foreground,#7a818c);font-size:11px;font-weight:480;line-height:1.25;font-variant-numeric:tabular-nums;white-space:nowrap;}
    .agy-sp-dock-item[data-status="running"] .agy-sp-dock-item-time{color:var(--primary,#2563eb);font-weight:520;}
    .dark .agy-sp-dock-item[data-status="running"] .agy-sp-dock-item-time{color:#60a5fa;}
    .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-item-time,.agy-sp-dock-item[data-status="cancelling"] .agy-sp-dock-item-time{color:#b45309;font-weight:520;}
    .dark .agy-sp-dock-item[data-status="waiting"] .agy-sp-dock-item-time{color:#fbbf24;}
    .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-item-time{color:#059669;font-weight:520;}
    .dark .agy-sp-dock-item[data-status="completed"] .agy-sp-dock-item-time{color:#34d399;}
    .agy-sp-dock-popover{position:fixed;top:0;left:0;z-index:10018;width:274px;max-width:min(292px,calc(100vw - 24px));padding:8px;border-radius:12px;overflow:hidden;visibility:hidden;opacity:0;pointer-events:none;border:1px solid color-mix(in srgb,var(--border,rgba(15,23,42,.1)) 95%,transparent);background:color-mix(in srgb,var(--popover,var(--card,#ffffff)) 96%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:var(--popover-foreground,var(--foreground,#1f2328));box-shadow:0 10px 28px rgba(15,23,42,.14),0 1px 3px rgba(15,23,42,.08);transform:translate3d(-4px,0,0) scale(.985);transform-origin:left center;transition:opacity 150ms ease,transform 180ms cubic-bezier(.22,1,.36,1);}
    .dark .agy-sp-dock-popover{box-shadow:0 16px 38px rgba(0,0,0,.58),0 0 0 1px rgba(255,255,255,.10);}
    .agy-sp-dock-popover[data-open="true"]{visibility:visible;opacity:1;pointer-events:auto;transform:translate3d(0,0,0) scale(1);}
    .agy-sp-dock-popover-head{display:flex;align-items:center;justify-content:space-between;padding:2px 4px 6px;font-size:11px;font-weight:560;color:#64748b;}
    .dark .agy-sp-dock-popover-head{color:#9ca3af;}
    .agy-sp-dock-popover-list{display:flex;flex-direction:column;gap:3px;padding-right:4px;max-height:260px;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:transparent transparent;}
    @media (prefers-reduced-motion:reduce){.agy-sp-dock-dot{animation:none!important;}}
  `;
}

export const SB_QUOTA_STYLE_ID = 'agy-keel-sidebar-quota-css';

export function buildSidebarQuotaCss(): string {
  const E = 'cubic-bezier(.22,1,.36,1)';
  const F = 'display:flex;align-items:center;justify-content:space-between;';
  const N = 'rgba(15,23,42,';
  const W = 'rgba(255,255,255,';
  const C = 'color-mix(in srgb,';
  const s = 'rgba(0,0,0,.45)';
  const gt = `linear-gradient(to bottom,transparent 0,${s} 12px,#000 28px,#000 100%)`;
  const gb = `linear-gradient(to bottom,#000 0,#000 calc(100% - 28px),${s} calc(100% - 12px),transparent 100%)`;
  const g2 = `linear-gradient(to bottom,transparent 0,${s} 12px,#000 28px,#000 calc(100% - 28px),${s} calc(100% - 12px),transparent 100%)`;
  return `
    @keyframes keel-gq-spin{to{transform:rotate(360deg)}}
    [data-keel-fade="top"]{-webkit-mask-image:${gt};mask-image:${gt}}
    [data-keel-fade="bottom"]{-webkit-mask-image:${gb};mask-image:${gb}}
    [data-keel-fade="both"]{-webkit-mask-image:${g2};mask-image:${g2}}
    [data-keel-settings-row="1"]{flex-direction:row!important;align-items:center!important;gap:4px!important}
    [data-keel-settings-row="1"]>[data-testid="settings-button"]{flex:1 1 0%!important;min-width:0!important;width:auto!important}
    [data-testid="conversation-list-sidebar"] [data-testid="section-header"][data-keel-pinned="1"]{position:relative}
    [data-testid="conversation-list-sidebar"] [data-testid="section-header"][data-keel-pinned="1"]::after{content:"";position:absolute;left:-8px;right:-8px;top:100%;height:18px;pointer-events:none;z-index:5;background:linear-gradient(to bottom,var(--agy-sp-opaque-base,var(--sidebar,#f7f7f8)) 0%,transparent 100%);transition:opacity .18s ease}
    .keel-gq-btn{position:relative;flex:none;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background-color .15s,transform .12s ${E}}
    .keel-gq-btn:hover,.keel-gq-btn[data-open="true"]{background:var(--sidebar-muted,${C}var(--foreground,#1f2328) 6%,transparent))}
    .keel-gq-btn:active{transform:scale(.94)}
    .keel-gq-svg{width:26px;height:26px;display:block;overflow:visible}
    .keel-gq-track{fill:none;stroke:${N}.11);stroke-width:2.2}
    .dark .keel-gq-track{stroke:${W}.13)}
    .keel-gq-arc{fill:none;stroke-width:2.2;stroke-linecap:round;transition:stroke-dashoffset .55s ${E},stroke .25s ease}
    .keel-gq-star{transform-origin:13px 13px;transition:transform .24s ${E}}
    .keel-gq-btn:hover .keel-gq-star,.keel-gq-btn[data-open="true"] .keel-gq-star{transform:scale(1.1) rotate(12deg)}
    .keel-gq-pop{--fg:var(--foreground,#1f2328);--mu:var(--muted-foreground,#7a818c);--bd:var(--border,${N}.1));--p:var(--primary,#2563eb);position:fixed;inset:0 auto auto 0;z-index:10025;width:246px;padding:12px;border-radius:14px;border:1px solid ${C}var(--bd) 95%,transparent);background:${C}var(--popover,var(--card,#fff)) 96%,transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);color:var(--fg);font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif);box-shadow:0 12px 32px ${N}.14),0 2px 6px ${N}.06);box-sizing:border-box;overflow:hidden;visibility:hidden;opacity:0;pointer-events:none;transform:translate3d(0,6px,0) scale(.975);transform-origin:bottom right;transition:opacity .16s ease,transform .2s ${E},visibility .16s}
    .keel-gq-pop *{box-sizing:border-box}
    .dark .keel-gq-pop{box-shadow:0 18px 42px rgba(0,0,0,.56),0 0 0 1px ${W}.08)}
    .keel-gq-pop[data-open="true"]{visibility:visible;opacity:1;pointer-events:auto;transform:translate3d(0,0,0) scale(1)}
    .keel-gq-tier,.keel-gq-lbl,.keel-gq-sk,.keel-gq-sv,.keel-gq-sub,.keel-gq-extra>span:first-child,.keel-gq-email{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .keel-gq-hl>svg,.keel-gq-title,.keel-gq-ringtag,.keel-gq-pct,.keel-gq-req,.keel-gq-extra b,.keel-gq-foot>span:last-child{flex:none;white-space:nowrap}
    .keel-gq-hd{${F}gap:6px;margin-bottom:10px;min-width:0}
    .keel-gq-hl{display:inline-flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;overflow:hidden}
    .keel-gq-title{font-size:12.5px;font-weight:600;line-height:1.2}
    .keel-gq-tier{padding:1.5px 6px;border-radius:999px;font-size:10px;font-weight:560;line-height:1.3;color:var(--p);background:${C}var(--p) 11%,transparent)}
    .dark .keel-gq-tier{color:#93c5fd;background:rgba(59,130,246,.18)}
    .keel-gq-ref{width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--mu);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;transition:background-color .13s,color .13s}
    .keel-gq-ref:hover{background:${C}var(--fg) 7%,transparent);color:var(--fg)}
    .keel-gq-ref[data-spin="1"] svg{animation:keel-gq-spin .75s linear infinite}
    .keel-gq-rows{display:flex;flex-direction:column;gap:11px}
    .keel-gq-row{display:flex;flex-direction:column;gap:5px}
    .keel-gq-rtop{${F}gap:8px;font-size:11.5px;line-height:1.25}
    .keel-gq-rl{display:inline-flex;align-items:center;gap:5px;min-width:0}
    .keel-gq-dot{width:6px;height:6px;border-radius:999px;flex:none}
    .keel-gq-lbl{font-weight:540;color:var(--fg)}
    .keel-gq-ringtag{display:inline-flex;align-items:center;height:16px;margin-left:2px;font-size:10px;font-weight:500;color:var(--mu);padding:0 5px;border-radius:4px;background:${N}.055)}
    .dark .keel-gq-ringtag{background:${W}.08)}
    .keel-gq-pct{font-size:12px;font-weight:620;font-variant-numeric:tabular-nums}
    .keel-gq-bar{height:4.5px;width:100%;border-radius:999px;background:${N}.08);overflow:hidden}
    .dark .keel-gq-bar{background:${W}.1)}
    .keel-gq-fill{display:block;height:100%;border-radius:999px;transition:width .45s ${E}}
    .keel-gq-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;padding:5px 4px;border-radius:8px;background:${N}.036)}
    .dark .keel-gq-stats{background:${W}.048)}
    .keel-gq-stat{position:relative;display:flex;flex-direction:column;align-items:center;gap:1.5px;min-width:0;padding:0 2px}
    .keel-gq-stat+.keel-gq-stat::before{content:"";position:absolute;left:0;top:50%;transform:translateY(-50%);width:1px;height:16px;background:${N}.08)}
    .dark .keel-gq-stat+.keel-gq-stat::before{background:${W}.09)}
    .keel-gq-sk{font-size:9.5px;line-height:1.2;color:var(--mu)}
    .keel-gq-sv{font-size:11px;font-weight:600;line-height:1.25;color:var(--fg);font-variant-numeric:tabular-nums}
    .keel-gq-sv.is-ref{color:${C}var(--fg) 84%,var(--mu))}
    .keel-gq-sv.is-dim{font-size:10px;font-weight:500;color:var(--mu)}
    .keel-gq-subrow{${F}gap:6px;font-size:10px;line-height:1.25;color:var(--mu);font-variant-numeric:tabular-nums}
    .keel-gq-req{color:${C}var(--mu) 88%,transparent)}
    .keel-gq-summary{margin-top:9px;padding-top:8px;border-top:1px solid ${C}var(--bd) 85%,transparent);display:flex;flex-direction:column;gap:5px}
    .keel-gq-extra{${F}gap:6px;font-size:10.5px;color:var(--mu);font-variant-numeric:tabular-nums;min-width:0}
    .keel-gq-extra b{color:var(--fg);font-weight:560}
    .keel-gq-foot{margin-top:8px;padding-top:7px;border-top:1px solid ${C}var(--bd) 70%,transparent);${F}gap:8px;font-size:10px;color:var(--mu);min-width:0}
    .keel-gq-empty{font-size:11.5px;color:var(--mu);padding:4px 0}
    @media (prefers-reduced-motion:reduce){.keel-gq-arc,.keel-gq-fill,.keel-gq-star,.keel-gq-pop{transition:none!important}.keel-gq-ref[data-spin="1"] svg{animation:none!important}}
  `;
}

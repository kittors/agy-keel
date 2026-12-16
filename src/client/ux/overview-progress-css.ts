export const OVP_STYLE_ID = 'agy-keel-overview-progress-css';

export function buildOverviewProgressCss(): string {
  return `
    @keyframes kov-spin{to{transform:rotate(360deg)}}
    @keyframes kov-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.38;transform:scale(.82)}}
    .keel-ovp{--p:var(--primary,#2563eb);--fg:var(--foreground,#1f2328);--mu:var(--muted-foreground,#7a818c);--bd:var(--border,rgba(15,23,42,.09));--f4:color-mix(in srgb,var(--fg) 3.5%,transparent);--f6:color-mix(in srgb,var(--fg) 6%,transparent);--p10:color-mix(in srgb,var(--p) 10%,transparent);--e:cubic-bezier(.22,1,.36,1);flex-shrink:0;width:100%;font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif);color:var(--fg)}
    .keel-ovp,.keel-ovp *{box-sizing:border-box}
    .keel-ovp,.kov-bi,.kov-fc,.kov-pl,.kov-pl-l,.kov-rs,.kov-r,.kov-its{display:flex;flex-direction:column}
    .kov-hl,.kov-ch,.kov-pch,.kov-pill,.kov-fi,.kov-tag,.kov-rhl,.kov-sl,.kov-si,.kov-more,.kov-mi,.kov-st{display:inline-flex;align-items:center}
    .kov-ch,.kov-pch,.kov-pill,.kov-pd,.kov-fi,.kov-pc,.kov-ps,.kov-r,.kov-rd,.kov-rdur,.kov-si,.kov-sv,.kov-sd{flex:none}
    .kov-cnt,.kov-pill,.kov-tag,.kov-pc,.kov-rdur,.kov-sd,.kov-sts{font-variant-numeric:tabular-nums}
    .kov-cnt,.kov-stgt{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .keel-ovp[data-layout="cards"]{border-radius:16px;border:1px solid var(--bd);background:var(--card,#fff);padding:6px}
    .keel-ovp[data-layout="cards"][data-elevated="true"]{box-shadow:0 4px 12px rgba(15,23,42,.08)}
    .dark .keel-ovp[data-layout="cards"][data-elevated="true"]{box-shadow:0 6px 18px rgba(0,0,0,.32)}
    .keel-ovp[data-layout="single"]{padding:8px 4px 10px}
    :where(.keel-ovp) button{font-family:inherit;border:0;cursor:pointer;background:transparent}
    .kov-hd,.kov-rh,.kov-s{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .kov-hd,.kov-ph,.kov-s,.kov-more{width:100%}
    .kov-hd{gap:8px;padding:6px 8px;border-radius:10px;color:inherit;text-align:left;transition:background-color .14s}
    .kov-hd:hover,.kov-s:hover{background:var(--f6)}
    .kov-hl,.kov-rhl,.kov-sl{gap:6px;min-width:0}
    .kov-hl,.kov-fc,.kov-sl{flex:1}
    .kov-ch,.kov-pch,.kov-si{width:13px;height:13px;justify-content:center;color:var(--mu)}
    .kov-ch,.kov-pch{transition:transform .22s var(--e)}
    .keel-ovp[data-collapsed="true"] .kov-ch,.kov-pl[data-open="false"] .kov-pch{transform:rotate(-90deg)}
    .kov-t{font-size:13px;font-weight:580;line-height:1.25;white-space:nowrap}
    .kov-cnt{font-size:11px;font-weight:450;color:var(--mu);opacity:.88;margin-left:2px}
    .kov-pill{gap:5px;height:22px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:550;line-height:1;white-space:nowrap;background:var(--f6);color:var(--mu);box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 14%,transparent)}
    .kov-pd{width:5.5px;height:5.5px;border-radius:999px;background:currentColor}
    .kov-pill[data-tone="running"]{color:var(--p);background:var(--p10)}
    .kov-pill[data-tone="running"] .kov-pd{animation:kov-pulse 1.6s ease-in-out infinite}
    .kov-pill[data-tone="waiting"],.kov-rb[data-kind="waiting"]{color:#b45309;background:rgba(245,158,11,.13)}
    .kov-pill[data-tone="done"]{color:#059669;background:rgba(16,185,129,.1)}
    .dark .kov-pill[data-tone="waiting"],.dark .kov-fi[data-tone="waiting"],.dark .kov-rb[data-kind="waiting"],.dark .kov-s[data-st="waiting"] .kov-sd{color:#fbbf24}
    .dark .kov-pill[data-tone="done"],.dark .kov-fi[data-tone="done"],.dark .kov-pr[data-st="done"] .kov-ps,.dark .kov-st[data-tone="good"] b{color:#34d399}
    .kov-b,.kov-pw{display:grid;grid-template-rows:1fr;opacity:1;transition:grid-template-rows .22s var(--e),opacity .18s}
    .keel-ovp[data-collapsed="true"] .kov-b,.kov-pl[data-open="false"] .kov-pw{grid-template-rows:0fr;opacity:0;pointer-events:none}
    .kov-bi,.kov-pi{min-height:0;overflow:hidden}
    .kov-bi{gap:10px;padding:4px 8px}
    .kov-f{display:flex;align-items:center;gap:8px;min-height:34px;padding:8px 10px;border-radius:10px;background:var(--f4);border:1px solid var(--bd)}
    .kov-f[data-tone="running"]{background:color-mix(in srgb,var(--p) 6%,transparent);border-color:color-mix(in srgb,var(--p) 18%,transparent)}
    .kov-f[data-tone="waiting"]{background:rgba(245,158,11,.08);border-color:rgba(245,158,11,.2)}
    .kov-f[data-tone="done"]{background:rgba(16,185,129,.06);border-color:rgba(16,185,129,.16)}
    .dark .kov-f[data-tone="done"]{background:rgba(16,185,129,.09)}
    .kov-fi{width:14px;height:14px;justify-content:center;color:var(--mu)}
    .kov-sp{width:12px;height:12px;border-radius:999px;border:1.8px solid color-mix(in srgb,var(--p) 26%,transparent);border-top-color:var(--p);animation:kov-spin .85s linear infinite}
    .dark .kov-sp{border-top-color:#60a5fa}
    .kov-fi[data-tone="waiting"],.kov-s[data-st="waiting"] .kov-sd{color:#b45309}
    .kov-fi[data-tone="done"],.kov-pr[data-st="done"] .kov-ps,.kov-st[data-tone="good"] b{color:#059669}
    .kov-fc{gap:4px;min-width:0}
    .kov-ft{font-size:12px;font-weight:500;line-height:1.4;color:var(--fg);opacity:.92;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
    .kov-bs{display:flex;flex-wrap:wrap;gap:5px}
    .kov-tag{gap:4px;padding:1.5px 6px;border-radius:6px;font-size:10.5px;font-weight:520;background:var(--f6);color:var(--mu)}
    .kov-tag[data-tone="run"],.kov-rb[data-kind="parallel"],.kov-rb[data-kind="thinking"]{color:var(--p);background:var(--p10)}
    .kov-pl{border-radius:10px;background:var(--f4);overflow:hidden}
    .kov-ph{display:flex;align-items:center;gap:8px;min-height:34px;padding:8px 10px;border-radius:10px;color:var(--mu);font-size:11.5px;font-weight:500;line-height:1;text-align:left;transition:background-color .14s,color .14s}
    .kov-ph:hover{background:var(--f4);color:var(--fg)}
    .kov-pb{display:block;flex:1;height:4.5px;border-radius:999px;background:rgba(15,23,42,.08);overflow:hidden}
    .dark .kov-pb{background:rgba(255,255,255,.1)}
    .kov-pf{display:block;height:100%;border-radius:999px;background:var(--p);transition:width .42s var(--e)}
    .dark .kov-pf{background:#3b82f6}
    .kov-pf[data-all-done="true"]{background:#10b981}
    .kov-pc{font-weight:550;font-size:11px;line-height:1}
    .kov-pl-l{gap:3px;padding:0 10px 8px}
    .kov-pr{display:flex;align-items:flex-start;gap:6px;padding:2px 4px;border-radius:6px;font-size:11.5px;line-height:1.38;color:var(--mu)}
    .kov-pr[data-st="in_progress"]{color:var(--fg);font-weight:540;background:color-mix(in srgb,var(--p) 8%,transparent)}
    .kov-pr[data-st="done"]{opacity:.78}
    .kov-ps{width:12px;text-align:center;font-size:10.5px;line-height:1.45}
    .kov-pr[data-st="in_progress"] .kov-ps,.kov-s[data-cat="edit"] .kov-si,.kov-s[data-st="running"] .kov-si,.kov-rdur[data-live="true"],.kov-s[data-st="running"] .kov-sd{color:var(--p)}
    .kov-pr[data-st="failed"] .kov-ps,.kov-s[data-st="error"] .kov-si,.kov-s[data-st="error"] .kov-stgt{color:#dc2626}
    .kov-rs{gap:8px}
    .kov-rs[data-expanded="true"]{max-height:520px;overflow-y:auto;padding:2px 4px 4px 0;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.28) transparent}
    .kov-rs[data-expanded="true"]::-webkit-scrollbar{width:4px}
    .kov-rs[data-expanded="true"]::-webkit-scrollbar-thumb{border-radius:999px;background:rgba(128,128,128,.28)}
    .kov-r{gap:3px}
    .kov-rh{font-size:11px;line-height:1.3;color:var(--mu)}
    .kov-rd{width:5px;height:5px;border-radius:999px;background:rgba(128,128,128,.45);margin-inline-start:2.5px}
    .kov-r[data-live="true"] .kov-rd{background:var(--p);box-shadow:0 0 0 2.5px color-mix(in srgb,var(--p) 20%,transparent)}
    .kov-rn{font-weight:540;color:var(--mu);white-space:nowrap}
    .kov-r[data-live="true"] .kov-rn{color:var(--fg);font-weight:580}
    .kov-rb{padding:0 5px;border-radius:5px;font-size:10px;font-weight:530;line-height:1.55;white-space:nowrap;background:var(--f6);color:var(--mu)}
    .kov-rdur,.kov-sd{white-space:nowrap;font-size:10.5px;color:var(--mu);opacity:.82}
    .kov-rdur[data-live="true"],.kov-s[data-st="running"] .kov-sd{font-weight:550;opacity:1}
    .kov-its{gap:1px;margin-inline-start:4.5px;padding-inline-start:10px;border-inline-start:1px solid var(--bd)}
    .kov-r[data-live="true"] .kov-its{border-inline-start-color:var(--p)}
    .kov-s{min-height:24px;padding:3px 6px;border-radius:7px;color:inherit;font-size:11.5px;font-weight:450;line-height:1.32;text-align:left;transition:background-color .13s,transform .1s}
    .kov-s:active{transform:scale(.988)}
    .kov-si{opacity:.85}
    .kov-s[data-cat="subagent"] .kov-si{color:#6366f1}
    .kov-s[data-cat="search"] .kov-si{color:#0d9488}
    .kov-s[data-st="running"] .kov-si,.kov-s[data-st="waiting"] .kov-sd,.kov-st[data-tone="good"] b{opacity:1}
    .kov-s[data-st="waiting"] .kov-si{color:#d97706}
    .kov-sv{color:var(--mu);font-size:11px}
    .kov-stgt{color:var(--fg);opacity:.9}
    .dark .kov-s[data-st="error"] .kov-stgt{color:#f87171}
    .kov-s[data-st="error"] .kov-sd{padding:1px 6px;border-radius:5px;background:rgba(220,38,38,.11);color:#dc2626;font-weight:540;opacity:1}
    .dark .kov-s[data-st="error"] .kov-sd{background:rgba(239,68,68,.18);color:#f87171}
    .kov-more{justify-content:center;gap:5px;height:26px;padding:0 10px;border-radius:8px;border:1px solid var(--bd);color:var(--mu);font-size:11px;font-weight:500;line-height:1;transition:background-color .14s,color .14s,transform .1s}
    .kov-more:hover{background:var(--f4);color:var(--fg)}
    .kov-more:active{transform:scale(.99)}
    .kov-mi{width:11px;height:11px;justify-content:center;transition:transform .2s var(--e)}
    .kov-more[data-exp="true"] .kov-mi{transform:rotate(180deg)}
    .kov-sts{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 6px;padding-top:8px;border-top:1px solid var(--bd);font-size:10.5px;line-height:1.25;color:var(--mu)}
    .kov-st{gap:3px;white-space:nowrap}
    .kov-st b{font-weight:560;color:var(--fg);opacity:.88;font-size:11px}
    .kov-emp{padding:8px 6px;font-size:11.5px;color:var(--mu);text-align:center}
    @media (prefers-reduced-motion:reduce){.kov-sp,.kov-pd{animation:none!important}.kov-b,.kov-pw,.kov-pf,.kov-ch,.kov-pch{transition:none!important}}
  `;
}

export const SP_FILTER_STYLE_ID = 'agy-keel-spotlight-filter-css';

export function buildSpotlightFilterStyles(): string {
  const cm = (v: string, p: number, b = 'transparent') => `color-mix(in srgb,var(--${v}) ${p}%,${b})`;
  const tr = 'transition:background-color .13s,color .13s';
  const r8 = 'border-radius:8px';
  const r7 = 'border-radius:7px';
  const r6 = 'border-radius:6px';
  const pf = (s: string) => s.replaceAll('!p', '.keel-pf-');
  return pf(`[data-keel-filter-hidden="1"]{display:none!important}
[data-keel-pf-host="1"]{gap:6px!important;padding-top:8px!important;padding-bottom:4px!important}
@keyframes keel-pf-in{from{opacity:0;transform:translate3d(0,4px,0)}to{opacity:1;transform:none}}
!pbar,!plist{--fg:var(--foreground,#1f2328);--mu:var(--muted-foreground,#7a818c);--bd:var(--border,rgba(15,23,42,.1));--p:var(--primary,#2563eb);--bg:var(--background,#fff);--ob:var(--agy-sp-opaque-base,#18191d);--sb:var(--agy-sp-opaque-base,var(--sidebar,#f7f7f8));--f6:${cm('fg', 6)};--e:cubic-bezier(.22,1,.36,1);font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif)}
!pbar,!pbar *,!plist,!plist *{box-sizing:border-box}
!pbar,!plist,!pgrp,!pgrp-items,!pitem,!pempty{display:flex;flex-direction:column}
!ptabs,!ptab,!psearch-ic,!pclear,!pgrp-l,!pgrp-chev,!pgrp-ic,!ptail{display:inline-flex;align-items:center}
!pbar,!pgrp,!pitem,!pempty,!preadall,!psearch-ic,!pclear,!pgrp-chev,!pgrp-ic,!pgrp-cnt,!pdot,!ptail{flex:none}
!pbar{gap:8px;padding:0 8px;width:100%}
!prow,!pmain,!pgrp-hd{display:flex;align-items:center;justify-content:space-between;min-width:0}
!prow,!ptail{gap:4px}
!pmain,!pgrp-hd,!pgrp-l{gap:6px}
!pmain,!pgrp-hd,!pitem,!psearch-wrap{width:100%}
!ptabs{position:relative;gap:2px;padding:2px;${r8};background:${cm('fg', 5)};min-width:0}
.dark !ptabs{background:var(--f6)}
!pthumb,!ptabs:not([data-ready="1"]) !ptab[aria-selected="true"]{background:var(--bg);box-shadow:0 1px 2px rgba(15,23,42,.08),0 0 0 1px var(--bd)}
.dark !pthumb,.dark !ptabs:not([data-ready="1"]) !ptab[aria-selected="true"]{background:${cm('fg', 11, 'var(--ob)')};box-shadow:0 1px 2px rgba(0,0,0,.35),0 0 0 1px rgba(255,255,255,.08)}
!pthumb{position:absolute;top:2px;left:0;height:22px;${r6};pointer-events:none;z-index:0;opacity:0;transform:translate3d(0,0,0)}
!ptabs[data-ready="1"] !pthumb{opacity:1}
!ptabs[data-anim="1"] !pthumb{transition:transform .22s var(--e),width .22s var(--e)}
:where(!pbar,!plist) button{font-family:inherit;border:0;cursor:pointer;line-height:1;background:transparent}
!ptab,!preadall{height:22px;${r6};font-size:11px;font-weight:500;white-space:nowrap}
!ptab{position:relative;z-index:1;gap:3px;padding:0 8px;color:var(--mu);transition:color .15s,transform .11s}
!ptab:hover,!preadall:hover,!pclear:hover,!pgrp-hd:hover,!pgrp-hd:hover !pgrp-chev{color:var(--fg)}
!ptab:active{transform:scale(.97)}
!ptab[aria-selected="true"]{color:var(--fg);font-weight:580}
!pnum,!pgrp-cnt,!ptime{font-variant-numeric:tabular-nums}
!pnum{font-size:10px;font-weight:600}
!pnum[data-tone="warn"],[data-status="waiting"] !ptime,[data-status="cancelling"] !ptime,[data-status="waiting"] !psub{color:#b45309}
!pnum[data-tone="run"],[data-status="running"] !ptime{color:var(--p)}
!pnum[data-tone="done"],[data-status="completed"] !ptime{color:#059669}
.dark !pnum[data-tone="warn"],.dark [data-status="waiting"] !ptime,.dark [data-status="waiting"] !psub{color:#fbbf24}
.dark !pnum[data-tone="done"],.dark [data-status="completed"] !ptime{color:#34d399}
.dark [data-status="running"] !ptime{color:#60a5fa}
!preadall{padding:0 6px;color:#64748b;${tr},transform .1s}
.dark !preadall{color:#9ca3af}
!preadall:hover,!pclear:hover,!pempty-btn:hover{background:var(--f6)}
!preadall:active{transform:scale(.96)}
!psearch-wrap{position:relative;display:flex;align-items:center;height:30px;${r8};border:1px solid var(--bd);background:${cm('bg', 72)};transition:border-color .16s,background-color .16s,box-shadow .18s}
.dark !psearch-wrap{background:${cm('fg', 4)}}
!psearch-wrap:hover{border-color:${cm('fg', 18)}}
!psearch-wrap[data-has-query="1"]{border-color:${cm('p', 46)}}
!psearch-wrap:focus-within{border-color:${cm('p', 58)};background:var(--bg);box-shadow:0 0 0 2px ${cm('p', 14)}}
.dark !psearch-wrap:focus-within{background:${cm('fg', 6, 'var(--ob)')}}
!psearch-ic{width:13px;height:13px;margin-left:8px;color:var(--mu);justify-content:center;pointer-events:none;transition:color .16s,transform .16s var(--e)}
!psearch-wrap:focus-within !psearch-ic{color:var(--p);transform:scale(1.04)}
!psearch,body !psearch-wrap input.keel-pf-search:focus,body !psearch-wrap input.keel-pf-search:focus-visible{outline:0!important;box-shadow:none!important;border:0!important}
!psearch{flex:1;min-width:0;height:100%;padding:0 6px;background:transparent!important;color:var(--fg);font:450 12px/1.2 inherit;appearance:none}
!psearch::placeholder{color:var(--mu);opacity:.78}
!pclear{width:20px;height:20px;margin-right:4px;padding:0;border-radius:5px;color:var(--mu);justify-content:center;font-size:13px;${tr},transform .11s}
!pclear[hidden]{display:none!important}
!pclear:active{transform:scale(.9)}
!plist{flex:1 1 0%;min-height:0;overflow:hidden auto;padding:0 8px 14px;gap:8px;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.28) transparent}
!plist[data-enter="1"]{animation:keel-pf-in .17s var(--e)}
!plist::-webkit-scrollbar{width:4px}
!plist::-webkit-scrollbar-thumb{border-radius:999px;background:rgba(128,128,128,.28)}
!pgrp,!pgrp-items,!pitem{gap:2px}
!pgrp-hd{position:sticky;top:0;z-index:6;height:28px;padding:0 6px 0 4px;${r7};background:var(--sb);color:var(--mu);font-size:12px;font-weight:560;line-height:1.25;text-align:left;${tr}}
!plist[data-sc="1"] !pgrp-hd[data-keel-pinned="1"]::after{content:"";position:absolute;inset:100% 0 auto;height:14px;pointer-events:none;background:linear-gradient(to bottom,var(--sb),transparent)}
!pgrp-hd:hover{background:${cm('fg', 6, 'var(--sb)')}}
!pitem:hover{background:var(--sidebar-muted,var(--f6))}
!pgrp-l,!ptitle{flex:1;min-width:0}
!pgrp-chev{width:12px;height:12px;justify-content:center;color:rgba(15,23,42,.48);transition:transform .2s var(--e),color .12s}
.dark !pgrp-chev{color:rgba(255,255,255,.52)}
!pgrp[data-collapsed="true"] !pgrp-chev{transform:rotate(-90deg)}
!pgrp-ic{width:13px;height:13px;justify-content:center;opacity:.82}
!pgrp-name,!ptitle,!psub{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
!pgrp-name{color:var(--fg);opacity:.9}
!pgrp-cnt{padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:560;background:var(--f6);color:var(--mu)}
!pgrp-wrap{display:grid;grid-template-rows:1fr;opacity:1;transition:grid-template-rows .2s var(--e),opacity .16s}
!pgrp[data-collapsed="true"] !pgrp-wrap{grid-template-rows:0fr;opacity:0;pointer-events:none}
!pgrp-in{min-height:0;overflow:hidden}
!pgrp-items{margin-inline-start:8px;padding:1px 0 0 8px;border-inline-start:1px solid var(--bd)}
!pitem{position:relative;justify-content:center;min-height:28px;padding:5px 7px;${r7};text-decoration:none;color:var(--fg);font-size:12.5px;font-weight:500;line-height:1.32;cursor:pointer;transition:background-color .13s,box-shadow .13s,transform .1s}
!pitem[data-status="idle"]{font-weight:450}
!pitem:active{transform:scale(.992)}
!pitem[data-current="true"]{background:${cm('p', 9, 'var(--sb)')};box-shadow:inset 0 0 0 1px ${cm('p', 22)};font-weight:560}
.dark !pitem[data-current="true"]{background:color-mix(in srgb,#3b82f6 15%,var(--ob));box-shadow:inset 0 0 0 1px rgba(96,165,250,.26)}
!pdot{width:6px;height:6px;border-radius:999px;background:rgba(128,128,128,.45)}
[data-status="running"] !pdot{background:var(--p);animation:agy-sp-pulse 1.8s ease-in-out infinite}
[data-status="waiting"] !pdot{background:#f59e0b;box-shadow:0 0 0 2.5px rgba(245,158,11,.16)}
[data-status="cancelling"] !pdot{background:#f59e0b}
[data-status="completed"] !pdot{background:#10b981}
.dark [data-status="waiting"] !pdot{background:#fbbf24}
.dark [data-status="completed"] !pdot{background:#34d399}
.keel-pf-list mark{background:rgba(59,130,246,.14)!important;color:#1d4ed8!important;border-radius:3px;padding:0 2px;font-weight:560}
.dark !plist mark{background:rgba(96,165,250,.26)!important;color:#dbeafe!important}
!ptime{font-size:11px;font-weight:480;color:var(--mu);white-space:nowrap}
!pitem:not([data-status="idle"]) !ptime{font-weight:520}
!pack{display:none;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border-radius:5px;background:rgba(16,185,129,.14);color:#059669;font-size:10.5px;font-weight:600}
.dark !pack{background:rgba(16,185,129,.22);color:#34d399}
!pack:hover{background:rgba(16,185,129,.28)}
[data-status="completed"]:hover !ptime{display:none}
[data-status="completed"]:hover !pack:not([hidden]){display:inline-flex}
!psub{padding-left:12px;font-size:11px;font-weight:450;line-height:1.3;color:var(--mu)}
!pempty{align-items:center;justify-content:center;gap:8px;padding:28px 12px;text-align:center;font-size:12px;color:var(--mu)}
!pempty-btn{height:24px;padding:0 10px;border:1px solid var(--bd);${r6};color:var(--fg);font-size:11px;font-weight:500;transition:background-color .12s}
@media (prefers-reduced-motion:reduce){[data-status="running"] !pdot,!plist[data-enter="1"]{animation:none!important}!pthumb,!pgrp-wrap,!pgrp-chev{transition:none!important}}`);
}

import type { KeelClientApi } from '../types.d.ts';

export const CP_CHIP_ID = 'agy-keel-composer-chip';
export const CP_POPOVER_ID = 'agy-keel-composer-popover';
export const CP_STYLE_ID = 'agy-keel-composer-css';

export interface ComposerTelemetry {
  totalTokens?: number;
  inputTokens?: number;
  cacheReadTokens?: number;
  outputTokens?: number;
  requestCount?: number;
  turnCount?: number | null;
  stepCount?: number | null;
  costUsd?: number | null;
  avgTps?: number | null;
  peakTps?: number | null;
  latestTps?: number | null;
  recentAvgTps?: number | null;
  recentTps?: number[];
  latestOutputTokens?: number;
  latestTtftMs?: number | null;
  avgTtftMs?: number | null;
  latestIsStreaming?: boolean;
  cacheHitPercent?: number | null;
  modelDurationMs?: number;
  toolDurationMs?: number;
  contextUsed?: number;
  contextWindow?: number | null;
  contextPercent?: number | null;
  contextBreakdown?: {
    usedTokens?: number;
    maxTokens?: number | null;
    usedPercent?: number | null;
    cacheReadTokens?: number;
    inputTokens?: number;
    compactions?: number;
    categories?: Array<{ key: string; label: string; tokens: number; percent?: number | null; tone?: string }>;
  };
  subagents?: {
    count: number;
    totalTokens: number;
    combinedTotalTokens: number;
    requestCount: number;
    toolCallCount: number;
    cacheHitPercent: number | null;
    costUsd: number;
    combinedCostUsd: number;
  } | null;
}

export interface ComposerRuntime {
  api: KeelClientApi | undefined;
  popoverEl: HTMLElement | null;
  popoverMode: string;
  moreExpanded: boolean;
  activeDetailedCache: { id: string; ts: number; data: ComposerTelemetry | null };
  activeFetchInFlight: string;
  fastMutateTimer: ReturnType<typeof setTimeout> | null;
  lastConvId: string;
  fetchSessionDetailed: (convId: string, detailed: boolean) => void;
}

export const cpRt: ComposerRuntime = {
  api: window.__AGY_KEEL__,
  popoverEl: null,
  popoverMode: '',
  moreExpanded: true,
  activeDetailedCache: { id: '', ts: 0, data: null },
  activeFetchInFlight: '',
  fastMutateTimer: null,
  lastConvId: '',
  fetchSessionDetailed: () => {}
};

const CTX_LABELS: Record<string, string> = {
  'system prompt': '系统提示',
  'system tools': '系统工具',
  tools: '系统工具',
  'mcp tools': 'MCP 工具',
  rules: '规则',
  skills: '技能',
  plugins: '插件',
  subagents: '子智能体',
  'chat messages': '对话消息',
  messages: '对话消息',
  files: '引用文件',
  'input context': '输入上下文',
  'free space': '剩余空间'
};

const CTX_COLORS: Record<string, string> = {
  'chat messages': '#3b82f6',
  messages: '#3b82f6',
  tools: '#8b5cf6',
  'system tools': '#8b5cf6',
  rules: '#f59e0b',
  skills: '#10b981',
  subagents: '#06b6d4',
  'system prompt': '#6366f1',
  plugins: '#ec4899',
  'mcp tools': '#14b8a6',
  files: '#f97316',
  'input context': '#3b82f6'
};

const CTX_FALLBACK = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#06b6d4', '#ec4899', '#6366f1', '#14b8a6'];

export function cpEsc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function cpFmtTok(n: unknown): string {
  const v = Number(n) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

export function cpFmtCost(usd: unknown, currency: string): string {
  if (usd == null || !Number.isFinite(Number(usd))) return '--';
  const v = Number(usd);
  return currency === 'CNY' ? `¥${(v * 7.25).toFixed(2)}` : `$${v.toFixed(2)}`;
}

export function cpFmtTps(v: unknown): string {
  return (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) ? '--' : `${Number(v).toFixed(1)} tok/s`;
}

export function cpFmtDurationMs(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n < 1000) return `${Math.round(n)}毫秒`;
  const s = Math.round(n / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}小时${m}分${r}秒` : (m > 0 ? `${m}分${r}秒` : `${r}秒`);
}

export function cpFmtTtft(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n < 1000) return `${Math.round(n)}ms`;
  const sec = n / 1000;
  return sec >= 10 ? `${Math.round(sec)}秒` : `${sec.toFixed(1)}秒`;
}

export function cpCtxLabel(raw: unknown): string {
  const k = String(raw || '').trim().toLowerCase();
  return CTX_LABELS[k] || String(raw || '其他');
}

export function cpCtxColor(cat: { key?: string; tone?: string; label?: string }, idx: number): string {
  if (cat.key === 'free' || cat.tone === 'free') return 'var(--secondary, rgba(128,128,128,.2))';
  const k = String(cat.label || '').trim().toLowerCase();
  return CTX_COLORS[k] || CTX_FALLBACK[idx % CTX_FALLBACK.length];
}

export function ensureComposerStyles(): void {
  cpRt.api?.injectStyle(CP_STYLE_ID, `
    .agy-composer-footer:has(#${CP_CHIP_ID}) > :first-child{overflow:hidden}
    #${CP_CHIP_ID}{display:inline-flex;align-items:center;gap:4px;margin-left:2px;flex-shrink:0;white-space:nowrap;font-variant-numeric:tabular-nums}
    .keel-ci-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 7px;border-radius:999px;cursor:pointer;font-size:12.5px;font-weight:500;line-height:1;color:var(--muted-foreground,#64748b);transition:background-color 140ms ease,color 140ms ease,transform 100ms ease}
    .keel-ci-btn:hover,.keel-ci-btn[data-open="true"]{background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:var(--foreground,#0f172a)}
    .keel-ci-btn:active{transform:scale(.96)}
    .keel-ci-speed{color:#16a34a}
    .keel-ci-speed:hover,.keel-ci-speed[data-open="true"]{background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:#15803d}
    .keel-ci-speed.is-mid{color:var(--muted-foreground,#64748b)}
    .dark .keel-ci-speed,html.dark .keel-ci-speed{color:#34d399}
    .dark .keel-ci-speed:hover,.dark .keel-ci-speed[data-open="true"],html.dark .keel-ci-speed:hover,html.dark .keel-ci-speed[data-open="true"]{color:#4ade80}
    @container input-footer (max-width: 480px){
      #${CP_CHIP_ID} [data-keel-trigger="stats"]{width:26px;padding:0;justify-content:center}
      #${CP_CHIP_ID} [data-keel-trigger="stats"] .keel-ci-lbl{display:none}
    }
    @container input-footer (max-width: 390px){
      #${CP_CHIP_ID} [data-keel-trigger="context"]{width:26px;padding:0;justify-content:center}
      #${CP_CHIP_ID} [data-keel-trigger="context"] .keel-ci-lbl{display:none}
    }
    @keyframes keel-cp-in{from{opacity:0;transform:translate3d(0,6px,0) scale(.985)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
    #${CP_POPOVER_ID}{position:fixed;z-index:10040;width:304px;max-height:min(84vh,740px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:12px 14px 13px;border-radius:14px;border:1px solid var(--border,rgba(15,23,42,.12));background:color-mix(in srgb,var(--popover,var(--background,#fff)) 96%,transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);color:var(--popover-foreground,var(--foreground,#111827));box-shadow:0 14px 38px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.06);font-family:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif);font-variant-numeric:tabular-nums;box-sizing:border-box;animation:keel-cp-in 170ms cubic-bezier(.16,1,.3,1)}
    #${CP_POPOVER_ID}::-webkit-scrollbar{width:0;height:0}
    .dark #${CP_POPOVER_ID},html.dark #${CP_POPOVER_ID}{box-shadow:0 18px 46px rgba(0,0,0,.5),0 2px 8px rgba(0,0,0,.3)}
    .keel-cp-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
    .keel-cp-title{font-size:12.5px;font-weight:560;color:var(--muted-foreground,#6b7280)}
    .keel-cp-badge{font-size:11px;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--foreground,#0f172a) 6%,transparent);color:var(--muted-foreground,#6b7280)}
    .keel-cp-link{all:unset;cursor:pointer;font-size:11.5px;font-weight:500;color:var(--primary,#2f75c3);opacity:.88}
    .keel-cp-link:hover{opacity:1;text-decoration:underline}
    .keel-cp-hero{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:9px}
    .keel-cp-hero-val{font-size:15px;font-weight:650;color:var(--foreground,#111827)}
    .keel-cp-hero-cap{font-size:12px;color:var(--muted-foreground,#6b7280)}
    .keel-ctx-bar{display:flex;height:7px;gap:1.5px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);margin-bottom:10px}
    .keel-ctx-seg{height:100%;cursor:pointer;transition:opacity 140ms ease,filter 140ms ease}
    .keel-ctx-seg.is-hi{filter:brightness(1.14)}
    .keel-ctx-seg.is-dim{opacity:.28}
    .keel-ctx-list{display:flex;flex-direction:column;gap:2px}
    .keel-ctx-row{display:flex;align-items:center;gap:8px;padding:4px 6px;margin-inline:-6px;border-radius:7px;font-size:12.5px;transition:background-color 120ms ease,opacity 140ms ease}
    .keel-ctx-row:hover,.keel-ctx-row.is-hi{background:color-mix(in srgb,var(--foreground,#0f172a) 5.5%,transparent)}
    .keel-ctx-row.is-dim{opacity:.42}
    .keel-ctx-sw{width:10px;height:10px;border-radius:2.5px;flex:none}
    .keel-ctx-sw.is-free{box-shadow:inset 0 0 0 1px var(--border,rgba(15,23,42,.18))}
    .keel-ctx-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--foreground,#111827)}
    .keel-ctx-tok{color:var(--muted-foreground,#6b7280);font-size:12px;white-space:nowrap}
    .keel-ctx-pct{min-width:3.4em;text-align:right;font-weight:560;color:var(--foreground,#111827);white-space:nowrap}
    .keel-cache-bar{display:flex;height:6px;gap:2px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);margin-bottom:7px}
    .keel-cache-dot{width:8px;height:8px;border-radius:999px;flex:none}
    .keel-cp-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:23px;font-size:12.5px}
    .keel-cp-k{color:var(--muted-foreground,#6b7280);font-weight:450}
    .keel-cp-v{color:var(--foreground,#111827);font-weight:560;text-align:right}
    .keel-cp-chart-card{margin:7px 0 7px;padding:8px 10px 7px;border-radius:10px;background:color-mix(in srgb,var(--foreground,#0f172a) 3.8%,transparent);border:1px solid color-mix(in srgb,var(--foreground,#0f172a) 6%,transparent)}
    .keel-cp-chart-hd{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--muted-foreground,#6b7280);margin-bottom:5px}
    .keel-cp-spark{display:block;width:100%;height:54px;overflow:visible}
    .keel-cp-empty-chart{height:42px;display:grid;place-items:center;font-size:11.5px;color:var(--muted-foreground,#6b7280)}
    .keel-cp-chart-ft{display:flex;align-items:center;justify-content:space-between;margin-top:5px;font-size:11.5px;color:var(--muted-foreground,#6b7280)}
    .keel-cp-tag{padding:1px 6px;border-radius:5px;font-size:11px;border:1px solid color-mix(in srgb,var(--foreground,#0f172a) 12%,transparent)}
    .keel-cp-more-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:3px 0;cursor:pointer;font-size:13px;font-weight:560;color:var(--foreground,#111827)}
    .keel-cp-more-btn svg{transition:transform 200ms cubic-bezier(.16,1,.3,1);opacity:.65}
    .keel-cp-more-btn[aria-expanded="true"] svg{transform:rotate(90deg)}
    .keel-cp-more-wrap{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows 220ms cubic-bezier(.16,1,.3,1),opacity 180ms ease}
    .keel-cp-more-wrap.is-open{grid-template-rows:1fr;opacity:1}
    .keel-cp-more-in{min-height:0;overflow:hidden}
    .keel-cp-sep{height:1px;background:var(--border,rgba(15,23,42,.08));margin:9px 0 8px}
    .keel-cp-sub-hd{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:560;color:var(--muted-foreground,#6b7280);margin-bottom:5px}
    .keel-cp-sub-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;padding:0 6px;border-radius:999px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--foreground,#0f172a) 7%,transparent);color:var(--foreground,#111827)}
  `);
}

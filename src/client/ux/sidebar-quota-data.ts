export interface RawQuotaWin {
  remainingPct?: number | null;
  remainingPercent?: number | null;
  remainingFraction?: number | null;
  resetTimeMs?: number | null;
  window?: string;
  observedTokens?: number | null;
  observedCostUsd?: number | null;
  observedRequests?: number | null;
  estCapTokens?: number | null;
  estCapCostUsd?: number | null;
  estRemainingTokens?: number | null;
  estRemainingCostUsd?: number | null;
  refCapTokens?: number | null;
  refCapCostUsd?: number | null;
  refCapSource?: string | null;
  externalGapTokens?: number | null;
  estStatus?: string;
  estConfidence?: string;
}

export interface RawCycleStats {
  requests?: number;
  tokens?: number;
  costUsd?: number;
  successRate?: number;
  cacheHitPercent?: number | null;
}

export interface RawQuotaGroup {
  key?: string;
  displayName?: string;
  rawName?: string;
  weekly?: RawQuotaWin | null;
  fiveH?: RawQuotaWin | null;
  buckets?: RawQuotaWin[];
}

export interface RawQuotaResp {
  available?: boolean;
  email?: string;
  name?: string;
  fetchedAt?: number;
  subscription?: { tierId?: string; tierName?: string; label?: string; shortLabel?: string } | null;
  userTier?: { id?: string; name?: string } | null;
  cycleStats?: RawCycleStats | null;
  groups?: RawQuotaGroup[];
  accounts?: Array<{
    isCurrent?: boolean;
    email?: string;
    subscription?: { label?: string; shortLabel?: string; tierName?: string } | null;
    cycleStats?: RawCycleStats | null;
    groups?: RawQuotaGroup[];
    fetchedAt?: number;
  }>;
}

export interface ParsedQuotaWin {
  pct: number | null;
  resetMs: number | null;
  usedTokens: number;
  usedCostUsd: number;
  usedRequests: number;
  capTokens: number | null;
  capCostUsd: number | null;
  remTokens: number | null;
  remCostUsd: number | null;
  isRefEst: boolean;
  refSource: string;
  externalGapTokens: number;
  estStatus: string;
}

export interface ParsedCycleStats {
  requests: number;
  tokens: number;
  costUsd: number;
  cacheHitPct: number | null;
}

export interface ParsedSidebarQuota {
  available: boolean;
  email: string;
  tier: string;
  tierFull: string;
  fetchedAt: number;
  gemini5h: ParsedQuotaWin;
  geminiWeekly: ParsedQuotaWin;
  cycleStats: ParsedCycleStats | null;
  otherLabel: string;
  otherWeeklyPct: number | null;
  other5hPct: number | null;
  otherWeekly: ParsedQuotaWin | null;
}

export function quotaToneColor(pct: number | null, dark: boolean): string {
  if (pct === null) return dark ? 'rgba(255,255,255,.26)' : 'rgba(15,23,42,.24)';
  if (pct >= 50) return dark ? '#34d399' : '#10b981';
  if (pct >= 20) return dark ? '#fb923c' : '#f59e0b';
  return dark ? '#f87171' : '#ef4444';
}

function readWinPct(w: RawQuotaWin | null | undefined): number | null {
  if (!w) return null;
  if (typeof w.remainingPct === 'number' && Number.isFinite(w.remainingPct)) return Math.max(0, Math.min(100, w.remainingPct));
  if (typeof w.remainingPercent === 'number' && Number.isFinite(w.remainingPercent)) return Math.max(0, Math.min(100, w.remainingPercent));
  if (typeof w.remainingFraction === 'number' && Number.isFinite(w.remainingFraction)) {
    return Math.max(0, Math.min(100, Number((w.remainingFraction * 100).toFixed(1))));
  }
  return null;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function emptyWin(): ParsedQuotaWin {
  return {
    pct: null, resetMs: null, usedTokens: 0, usedCostUsd: 0, usedRequests: 0,
    capTokens: null, capCostUsd: null, remTokens: null, remCostUsd: null,
    isRefEst: false, refSource: 'none', externalGapTokens: 0, estStatus: ''
  };
}

function pickGroupWindow(g: RawQuotaGroup | undefined, kind: '5h' | 'weekly'): ParsedQuotaWin {
  if (!g) return emptyWin();
  const direct = kind === 'weekly' ? g.weekly : g.fiveH;
  const hit = direct || (Array.isArray(g.buckets) ? g.buckets.find(b => (b?.window === 'weekly' ? 'weekly' : '5h') === kind) : undefined);
  if (!hit) return emptyWin();
  const pct = readWinPct(hit);
  const frac = numOrNull(hit.remainingFraction) ?? (pct !== null ? pct / 100 : null);
  const estStatus = String(hit.estStatus || '');
  const exactCap = numOrNull(hit.estCapTokens);
  const refCap = numOrNull(hit.refCapTokens);
  const hasExact = exactCap !== null && exactCap > 0 && (!estStatus || estStatus === 'ready');
  const hasRef = !hasExact && refCap !== null && refCap > 0;
  const capTokens = hasExact ? Math.round(exactCap!) : (hasRef ? Math.round(refCap!) : null);
  const capCostUsd = hasExact ? numOrNull(hit.estCapCostUsd) : (hasRef ? numOrNull(hit.refCapCostUsd) : null);
  const rawRem = numOrNull(hit.estRemainingTokens);
  const remTokens = rawRem !== null && rawRem >= 0
    ? Math.round(rawRem)
    : (capTokens !== null && frac !== null ? Math.max(0, Math.round(capTokens * frac)) : null);
  const rawRemCost = numOrNull(hit.estRemainingCostUsd);
  const remCostUsd = rawRemCost !== null && rawRemCost >= 0
    ? rawRemCost
    : (capCostUsd !== null && frac !== null ? Number(Math.max(0, capCostUsd * frac).toFixed(2)) : null);
  return {
    pct,
    resetMs: numOrNull(hit.resetTimeMs),
    usedTokens: Math.max(0, Math.round(Number(hit.observedTokens || 0))),
    usedCostUsd: Math.max(0, Number(hit.observedCostUsd || 0)),
    usedRequests: Math.max(0, Math.round(Number(hit.observedRequests || 0))),
    capTokens,
    capCostUsd,
    remTokens,
    remCostUsd,
    isRefEst: hasRef,
    refSource: hasRef ? String(hit.refCapSource || 'ref') : 'none',
    externalGapTokens: Math.max(0, Math.round(Number(hit.externalGapTokens || 0))),
    estStatus
  };
}

export function parseSidebarQuotaResponse(raw: RawQuotaResp | null): ParsedSidebarQuota | null {
  if (!raw) return null;
  const curAcct = Array.isArray(raw.accounts) ? (raw.accounts.find(a => a?.isCurrent) || raw.accounts[0]) : null;
  const groups = (Array.isArray(raw.groups) && raw.groups.length > 0 ? raw.groups : curAcct?.groups) || [];
  const gem = groups.find(g => g.key === 'gemini' || /gemini/i.test(`${g.displayName || ''} ${g.rawName || ''}`)) || groups[0];
  const other = groups.find(g => g !== gem);
  const g5 = pickGroupWindow(gem, '5h');
  const gw = pickGroupWindow(gem, 'weekly');
  const rawTier = curAcct?.subscription?.label
    || curAcct?.subscription?.tierName
    || raw.subscription?.label
    || raw.subscription?.tierName
    || raw.userTier?.name
    || curAcct?.subscription?.shortLabel
    || raw.subscription?.shortLabel
    || '';
  const tierFull = rawTier.trim();
  const tier = tierFull.replace(/^(?:Google|Antigravity)\s+/i, '').replace(/\s+Quota$/i, '').trim() || tierFull;
  const oWinW = other ? pickGroupWindow(other, 'weekly') : null;
  const o5 = pickGroupWindow(other, '5h').pct;
  const rawCs = curAcct?.cycleStats || raw.cycleStats || null;
  const cycleStats: ParsedCycleStats | null = rawCs && Number(rawCs.requests || 0) > 0
    ? {
        requests: Math.max(0, Math.round(Number(rawCs.requests || 0))),
        tokens: Math.max(0, Math.round(Number(rawCs.tokens || 0))),
        costUsd: Math.max(0, Number(rawCs.costUsd || 0)),
        cacheHitPct: numOrNull(rawCs.cacheHitPercent)
      }
    : null;
  return {
    available: Boolean(raw.available || g5.pct !== null || gw.pct !== null),
    email: String(curAcct?.email || raw.email || '').trim(),
    tier,
    tierFull,
    fetchedAt: Number(curAcct?.fetchedAt || raw.fetchedAt || Date.now()),
    gemini5h: g5,
    geminiWeekly: gw,
    cycleStats,
    otherLabel: other ? (/claude|gpt/i.test(`${other.displayName || ''} ${other.rawName || ''}`) ? 'Claude / GPT' : String(other.displayName || '').slice(0, 14)) : '',
    otherWeeklyPct: oWinW?.pct ?? null,
    other5hPct: o5,
    otherWeekly: oWinW
  };
}

export function formatQuotaTokens(n: number | null, opts?: { approx?: boolean; unit?: string; en?: boolean }): string {
  if (n === null || !Number.isFinite(n)) return '—';
  const v = Math.max(0, n);
  const pre = opts?.approx ? '~' : '';
  if (v <= 0) return '0';
  if (opts?.unit === 'wan' && !opts?.en) {
    if (v >= 1e8) return `${pre}${(v / 1e8).toFixed(v >= 10e8 ? 1 : 2).replace(/\.?0+$/, '')}亿`;
    if (v >= 1e4) return `${pre}${(v / 1e4).toFixed(v >= 100e4 ? 1 : 2).replace(/\.?0+$/, '')}万`;
    return `${pre}${Math.round(v)}`;
  }
  if (v >= 1e9) return `${pre}${(v / 1e9).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (v >= 1e6) return `${pre}${(v / 1e6).toFixed(v >= 100e6 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (v >= 1e3) return `${pre}${(v / 1e3).toFixed(v >= 100e3 ? 0 : 1).replace(/\.0$/, '')}K`;
  return `${pre}${Math.round(v)}`;
}

export function formatQuotaInt(n: number): string {
  return Math.max(0, Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function buildQuotaWinTooltip(win: ParsedQuotaWin, en: boolean, unit?: string): string {
  const o = { unit, en };
  const p: string[] = [];
  const used = formatQuotaTokens(win.usedTokens, o);
  const ex = [
    win.usedRequests > 0 ? `${formatQuotaInt(win.usedRequests)}${en ? ' reqs' : ' 次'}` : '',
    win.usedCostUsd > 0 ? `$${win.usedCostUsd.toFixed(2)}` : ''
  ].filter(Boolean).join(' · ');
  const uPre = win.externalGapTokens > 0 ? (en ? 'Local used' : '本机已采集') : (en ? 'Used' : '本周期已消耗');
  p.push(`${uPre} ${used}${ex ? (en ? ` (${ex})` : `（${ex}）`) : ''}`);
  if (win.externalGapTokens > 0) {
    const gap = formatQuotaTokens(win.externalGapTokens, { ...o, approx: true });
    const up = win.pct !== null ? `${Math.max(0, 100 - win.pct).toFixed(1).replace(/\.0$/, '')}%` : '';
    p.push(en ? `Official deducted ${up} (includes ${gap} from other devices or isolated tools)` : `官方已扣 ${up}（含 ${gap} 跨端或外部隔离工具消耗）`);
  }
  if (win.capTokens !== null) {
    const ao = { ...o, approx: win.isRefEst };
    const rem = formatQuotaTokens(win.remTokens, ao);
    const cap = formatQuotaTokens(win.capTokens, ao);
    const cc = win.capCostUsd != null && win.capCostUsd > 0 ? ` · ~$${win.capCostUsd >= 100 ? Math.round(win.capCostUsd) : win.capCostUsd.toFixed(1)}` : '';
    p.push(en ? `Est. left ${rem} · Est. cap ${cap}${cc}` : `预计剩余 ${rem} · 预估满额 ${cap}${cc}`);
    if (win.isRefEst) {
      p.push(win.refSource === 'prev_cycle'
        ? (en ? 'Ref from previous cycle baseline' : '基于上一周期实测基线估算')
        : (en ? 'Derived from paired weekly rate; refines after 6% usage' : '按周限额联动估算，耗达 6% 后独立校准'));
    }
  } else {
    p.push(win.estStatus === 'reset_resampling'
      ? (en ? 'Recalibrating after quota rebound' : '额度重置后重新采样校准中')
      : (en ? 'Collecting samples for full cap estimate' : '采样中，累积足够消耗后自动推算满额'));
  }
  p.push(en ? 'Quota scales with token cost (higher cache hits stretch available tokens)' : '官方按 Token 成本比例扣减，缓存命中越高可用 Token 越多');
  return p.join('\n');
}

export function formatQuotaResetText(resetMs: number | null, pct: number | null, en: boolean, nowMs = Date.now()): string {
  if (pct !== null && pct >= 99.9 && !resetMs) return en ? 'Full quota ready' : '满额可用';
  if (!resetMs) return en ? 'Reset schedule pending' : '等待同步重置时间';
  const diff = Math.max(0, resetMs - nowMs);
  if (diff < 60_000) return en ? 'Resets in <1m' : '即将重置';
  const mins = Math.floor(diff / 60_000);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (days >= 1) {
    const remH = hrs % 24;
    const d = new Date(resetMs);
    const clock = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return en ? `Resets in ${days}d ${remH}h · ${clock}` : `${days} 天 ${remH} 小时后重置 · ${clock}`;
  }
  if (hrs >= 1) return en ? `Resets in ${hrs}h ${mins % 60}m` : `${hrs} 小时 ${mins % 60} 分后重置`;
  return en ? `Resets in ${mins}m` : `${mins} 分钟后重置`;
}

export function formatQuotaUpdatedAgo(ts: number, en: boolean, nowMs = Date.now()): string {
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (sec < 45) return en ? 'Just now' : '刚刚更新';
  const m = Math.floor(sec / 60);
  return en ? `${m}m ago` : `${m} 分钟前`;
}

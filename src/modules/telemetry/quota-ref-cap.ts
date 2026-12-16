import type { LocalQuotaSample } from './accounts.ts';

export type QuotaRefCapSource = 'prev_cycle' | 'paired_weekly' | 'paired_5h' | 'none';

export interface QuotaRefCapResult {
  refCapTokens: number | null;
  refCapCostUsd: number | null;
  refCapSource: QuotaRefCapSource;
}

export interface EnrichableQuotaWin {
  bucketId: string;
  window: 'weekly' | '5h';
  remainingFraction: number | null;
  observedTokens: number;
  estCapTokens: number | null;
  estCapCostUsd: number | null;
  estRemainingTokens: number | null;
  estRemainingCostUsd: number | null;
  refCapTokens: number | null;
  refCapCostUsd: number | null;
  refCapSource: QuotaRefCapSource;
  externalGapTokens: number;
}

interface EpochFracPoint {
  tsMs: number;
  fraction: number;
}

function getLatestEpochFracPoints(entry: LocalQuotaSample | null | undefined): EpochFracPoint[] {
  const raw = Array.isArray(entry?.checkpoints) ? entry!.checkpoints! : [];
  if (!raw.length) return [];
  const pts: Array<EpochFracPoint & { epochId: number }> = [];
  for (const cp of raw) {
    if (!cp || typeof cp.fraction !== 'number' || !Number.isFinite(cp.fraction)) continue;
    const tsMs = Number.isFinite(cp.tsMs) ? Number(cp.tsMs) : 0;
    if (tsMs <= 0) continue;
    pts.push({
      tsMs,
      epochId: Number.isInteger(cp.epochId) ? Number(cp.epochId) : 0,
      fraction: Math.max(0, Math.min(1, cp.fraction))
    });
  }
  if (!pts.length) return [];
  const ep = Number.isInteger(entry?.epochId) ? Number(entry!.epochId) : pts[pts.length - 1].epochId;
  return pts.filter(p => p.epochId === ep).map(p => ({ tsMs: p.tsMs, fraction: p.fraction }));
}

/**
 * 为尚未达到独立满额估算门槛的窗口（如刚开局的 5h 窗口）推导透明参考满额：
 * 1) 优先复用同一账号同一 bucket 上一周期实测就绪的历史满额基线；
 * 2) 否则利用同模型组周/5h 对偶窗口在同一时间段内的同步下降斜率比反推，绝不硬编码倍数。
 */
export function resolveWindowReferenceCap(opts: {
  windowKind: 'weekly' | '5h';
  curEstCapTokens: number | null;
  curFraction?: number | null;
  peerFraction?: number | null;
  sampleEntry: LocalQuotaSample | null | undefined;
  peerSampleEntry: LocalQuotaSample | null | undefined;
  peerEstCapTokens: number | null;
  peerEstCapCostUsd: number | null;
}): QuotaRefCapResult {
  const none: QuotaRefCapResult = { refCapTokens: null, refCapCostUsd: null, refCapSource: 'none' };
  if (opts.curEstCapTokens != null && opts.curEstCapTokens > 0) return none;

  const savedTok = Number(opts.sampleEntry?.lastReadyCapTokens || 0);
  if (Number.isFinite(savedTok) && savedTok > 0) {
    const savedCost = opts.sampleEntry?.lastReadyCapCostUsd;
    return {
      refCapTokens: Math.round(savedTok),
      refCapCostUsd: typeof savedCost === 'number' && Number.isFinite(savedCost) && savedCost > 0 ? Number(savedCost.toFixed(2)) : null,
      refCapSource: 'prev_cycle'
    };
  }

  if (opts.peerEstCapTokens == null || opts.peerEstCapTokens <= 0) return none;
  const selfPts = getLatestEpochFracPoints(opts.sampleEntry);
  const peerPts = getLatestEpochFracPoints(opts.peerSampleEntry);
  if (selfPts.length < 1 || peerPts.length < 1) return none;

  // 严格配对同一批次快照（<= 5s），彻底避免把新 5h 检查点错配到 1 分钟前的旧周检查点导致阶梯跳动
  const matched: Array<{ tsMs: number; selfFrac: number; peerFrac: number }> = [];
  for (const sp of selfPts) {
    let best: EpochFracPoint | null = null;
    let bestDiff = 5_001;
    for (const pp of peerPts) {
      const diff = Math.abs(pp.tsMs - sp.tsMs);
      if (diff < bestDiff) { bestDiff = diff; best = pp; }
    }
    if (!best) continue;
    const prev = matched[matched.length - 1];
    if (prev && (sp.fraction > prev.selfFrac + 0.002 || best.fraction > prev.peerFrac + 0.002)) continue;
    matched.push({ tsMs: sp.tsMs, selfFrac: sp.fraction, peerFrac: best.fraction });
  }
  // 纳入当前同源实时快照（5h 与周限额来自同一帧 GetUserStatus，零时间错位）
  if (
    typeof opts.curFraction === 'number' && Number.isFinite(opts.curFraction)
    && typeof opts.peerFraction === 'number' && Number.isFinite(opts.peerFraction)
    && matched.length >= 1
  ) {
    const prev = matched[matched.length - 1];
    const cf = Math.max(0, Math.min(1, opts.curFraction));
    const pf = Math.max(0, Math.min(1, opts.peerFraction));
    if (cf <= prev.selfFrac + 0.002 && pf <= prev.peerFrac + 0.002 && (prev.selfFrac - cf > 0.0002 || prev.peerFrac - pf > 0.0002)) {
      matched.push({ tsMs: prev.tsMs + 1, selfFrac: cf, peerFrac: pf });
    }
  }
  if (matched.length < 2) return none;

  const first = matched[0];
  const last = matched[matched.length - 1];
  const dSelf = first.selfFrac - last.selfFrac;
  const dPeer = first.peerFrac - last.peerFrac;
  const minSelf = opts.windowKind === '5h' ? 0.004 : 0.001;
  const minPeer = opts.windowKind === '5h' ? 0.001 : 0.004;
  if (dSelf < minSelf || dPeer < minPeer) return none;

  if (opts.windowKind === '5h') {
    const ratio = dSelf / dPeer;
    if (!Number.isFinite(ratio) || ratio < 1.2 || ratio > 40) return none;
    return {
      refCapTokens: Math.round(opts.peerEstCapTokens / ratio),
      refCapCostUsd: opts.peerEstCapCostUsd != null ? Number((opts.peerEstCapCostUsd / ratio).toFixed(2)) : null,
      refCapSource: 'paired_weekly'
    };
  }
  const ratio = dPeer / dSelf;
  if (!Number.isFinite(ratio) || ratio < 1.2 || ratio > 40) return none;
  return {
    refCapTokens: Math.round(opts.peerEstCapTokens * ratio),
    refCapCostUsd: opts.peerEstCapCostUsd != null ? Number((opts.peerEstCapCostUsd * ratio).toFixed(2)) : null,
    refCapSource: 'paired_5h'
  };
}

export function applyPairWindowRefCaps(
  acctEmail: string,
  sampleById: ReadonlyMap<string, LocalQuotaSample>,
  weekly: EnrichableQuotaWin | null,
  fiveH: EnrichableQuotaWin | null
): void {
  const applyOne = (cur: EnrichableQuotaWin | null, peer: EnrichableQuotaWin | null) => {
    if (!cur || cur.estCapTokens != null) return;
    const curS = acctEmail ? sampleById.get(`${acctEmail}::${cur.bucketId}`) : null;
    const peerS = acctEmail && peer ? sampleById.get(`${acctEmail}::${peer.bucketId}`) : null;
    const ref = resolveWindowReferenceCap({
      windowKind: cur.window, curEstCapTokens: cur.estCapTokens,
      curFraction: cur.remainingFraction, peerFraction: peer?.remainingFraction ?? null,
      sampleEntry: curS, peerSampleEntry: peerS,
      peerEstCapTokens: peer?.estCapTokens ?? null, peerEstCapCostUsd: peer?.estCapCostUsd ?? null
    });
    if (ref.refCapTokens == null) return;
    cur.refCapTokens = ref.refCapTokens;
    cur.refCapCostUsd = ref.refCapCostUsd;
    cur.refCapSource = ref.refCapSource;
    if (cur.remainingFraction != null) {
      cur.estRemainingTokens = Math.max(0, Math.round(ref.refCapTokens * cur.remainingFraction));
      cur.estRemainingCostUsd = ref.refCapCostUsd != null ? Number(Math.max(0, ref.refCapCostUsd * cur.remainingFraction).toFixed(2)) : null;
    }
  };
  const markExternalGap = (w: EnrichableQuotaWin | null) => {
    if (!w || w.remainingFraction == null) return;
    const effCap = w.estCapTokens ?? w.refCapTokens;
    const usedFrac = Math.max(0, 1 - w.remainingFraction);
    if (!effCap || effCap <= 0 || usedFrac < 0.005) { w.externalGapTokens = 0; return; }
    const implied = Math.round(effCap * usedFrac);
    const gap = implied - Math.max(0, w.observedTokens || 0);
    w.externalGapTokens = gap >= 1_000_000 && implied >= Math.max(1, w.observedTokens || 0) * 1.35 ? gap : 0;
  };
  applyOne(fiveH, weekly);
  applyOne(weekly, fiveH);
  markExternalGap(fiveH);
  markExternalGap(weekly);
}

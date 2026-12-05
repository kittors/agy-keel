import type { LocalQuotaSample, QuotaCheckpoint } from './accounts.ts';

export type QuotaEstStatus = 'ready' | 'collecting' | 'reset_resampling' | 'full';
export type QuotaEstConfidence = 'high' | 'medium' | 'low' | 'none';
export type QuotaEstMethod = 'segment_median' | 'depleted_exact' | 'linear_clean' | 'none';

export interface QuotaEstimateInput {
  windowKind: 'weekly' | '5h';
  sampleEntry: LocalQuotaSample | null | undefined;
  curFrac: number | null;
  curTok: number;
  curCost: number;
  curReqs: number;
  hasMidCycleReset?: boolean;
  hasAccountSwitchInWindow?: boolean;
}

export interface QuotaEstimateResult {
  estCapTokens: number | null;
  estCapCostUsd: number | null;
  estMethod: QuotaEstMethod;
  estStatus: QuotaEstStatus;
  estConfidence: QuotaEstConfidence;
  cleanSegments: number;
  resetDetected: boolean;
}

interface CleanPoint {
  tsMs: number;
  epochId: number;
  fraction: number;
  tokens: number;
  cost: number;
  requests: number;
}

interface CleanSegment {
  dFrac: number;
  dTok: number;
  dCost: number;
  dReqs: number;
  capTok: number;
  capCost: number;
}

function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  if (items.length === 0) return 0;
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const totalW = sorted.reduce((s, x) => s + x.weight, 0);
  if (totalW <= 0) return sorted[Math.floor(sorted.length / 2)].value;
  let acc = 0;
  for (const it of sorted) {
    acc += it.weight;
    if (acc >= totalW * 0.5) return it.value;
  }
  return sorted[sorted.length - 1].value;
}

function normalizeCheckpoints(rawCps: readonly QuotaCheckpoint[]): CleanPoint[] {
  const out: CleanPoint[] = [];
  for (const cp of rawCps) {
    if (!cp || typeof cp.fraction !== 'number' || !Number.isFinite(cp.fraction)) continue;
    if (typeof cp.observedTokens !== 'number' || !Number.isFinite(cp.observedTokens)) continue;
    out.push({
      tsMs: Number.isFinite(cp.tsMs) ? Number(cp.tsMs) : 0,
      epochId: Number.isInteger(cp.epochId) ? Number(cp.epochId) : 0,
      fraction: Math.max(0, Math.min(1, cp.fraction)),
      tokens: Math.max(0, Number(cp.observedTokens || 0)),
      cost: Math.max(0, Number(cp.observedCost || 0)),
      requests: Math.max(0, Number(cp.observedRequests || 0))
    });
  }
  return out;
}

function extractCleanSegments(points: readonly CleanPoint[], windowKind: 'weekly' | '5h'): CleanSegment[] {
  const segs: CleanSegment[] = [];
  if (points.length < 2) return segs;
  // 避开服务端 3-5 分钟量化阶梯刷新脉冲：单段需跨过刷新周期且跌幅足够大
  const minSegFrac = windowKind === '5h' ? 0.012 : 0.006;
  const minSpanMs = 5 * 60_000;

  let anchor = points[0];
  for (let i = 1; i < points.length; i++) {
    const cur = points[i];
    // 跨越重置/切号/非单调退化纪元，立刻重置锚点，绝不跨段连线
    if (
      cur.epochId !== anchor.epochId
      || cur.fraction > anchor.fraction + 0.002
      || cur.tokens < anchor.tokens
      || cur.requests < anchor.requests
    ) {
      anchor = cur;
      continue;
    }

    const dFrac = anchor.fraction - cur.fraction;
    const dTok = cur.tokens - anchor.tokens;
    const dCost = Math.max(0, cur.cost - anchor.cost);
    const dReqs = cur.requests - anchor.requests;
    const hasTimestamps = anchor.tsMs > 0 && cur.tsMs > 0;
    const spanOk = !hasTimestamps || (cur.tsMs - anchor.tsMs) >= minSpanMs;

    if (dFrac >= minSegFrac && dTok > 0 && dReqs >= 3 && spanOk) {
      segs.push({
        dFrac,
        dTok,
        dCost,
        dReqs,
        capTok: dTok / dFrac,
        capCost: dCost / dFrac
      });
      anchor = cur;
    }
  }
  return segs;
}

export function estimateQuotaCapacity({
  windowKind,
  sampleEntry,
  curFrac,
  curTok,
  curCost,
  curReqs,
  hasMidCycleReset = false,
  hasAccountSwitchInWindow = false
}: QuotaEstimateInput): QuotaEstimateResult {
  const resetDetected = Boolean(
    hasMidCycleReset
    || (Number.isFinite(sampleEntry?.reboundAtMs) && Number(sampleEntry?.reboundAtMs) > 0)
    || (Array.isArray(sampleEntry?.checkpoints) && sampleEntry!.checkpoints!.some(c => c?.event === 'quota_rebound'))
  );

  if (curFrac == null) {
    return {
      estCapTokens: null,
      estCapCostUsd: null,
      estMethod: 'none',
      estStatus: 'collecting',
      estConfidence: 'none',
      cleanSegments: 0,
      resetDetected
    };
  }

  if (curFrac >= 0.999 && curTok <= 0) {
    return {
      estCapTokens: null,
      estCapCostUsd: null,
      estMethod: 'none',
      estStatus: 'full',
      estConfidence: 'none',
      cleanSegments: 0,
      resetDetected
    };
  }

  // 1) 优先用同纪元干净单调下降段做抗离群加权中位数估算
  const rawCps = Array.isArray(sampleEntry?.checkpoints) ? sampleEntry.checkpoints : [];
  const points = normalizeCheckpoints(rawCps);
  const activeEpoch = Number.isInteger(sampleEntry?.epochId)
    ? Number(sampleEntry?.epochId)
    : (points.length ? points[points.length - 1].epochId : 0);

  if (curTok > 0) {
    const last = points[points.length - 1];
    if (!last || curTok > last.tokens || curFrac < last.fraction - 0.0005) {
      const nextEpoch = last && curFrac > last.fraction + 0.002 ? activeEpoch + 1 : activeEpoch;
      const syntheticTs = last?.tsMs ? Math.max(last.tsMs, Number(sampleEntry?.lastAt) || last.tsMs) : 0;
      points.push({ tsMs: syntheticTs, epochId: nextEpoch, fraction: curFrac, tokens: curTok, cost: curCost, requests: curReqs });
    }
  }

  const evalPoints = resetDetected
    ? points.filter(p => p.epochId === activeEpoch)
    : points;
  const allSegs = extractCleanSegments(evalPoints, windowKind);
  const sumFracAll = allSegs.reduce((s, x) => s + x.dFrac, 0);
  const sumReqsAll = allSegs.reduce((s, x) => s + x.dReqs, 0);

  let segEst: QuotaEstimateResult | null = null;
  if (allSegs.length >= 2 && sumFracAll >= 0.025 && sumReqsAll >= 6) {
    const medTok = weightedMedian(allSegs.map(s => ({ value: s.capTok, weight: s.dFrac })));
    const inliers = medTok > 0
      ? allSegs.filter(s => s.capTok >= medTok * 0.45 && s.capTok <= medTok * 2.2)
      : allSegs;
    const valid = inliers.length >= 1 ? inliers : allSegs;
    const wFrac = valid.reduce((s, x) => s + x.dFrac, 0);
    const wTok = valid.reduce((s, x) => s + x.dTok, 0);
    const wCost = valid.reduce((s, x) => s + x.dCost, 0);
    if (wFrac > 0 && wTok > 0) {
      const confidence: QuotaEstConfidence = valid.length >= 3 && wFrac >= 0.08 ? 'high' : 'medium';
      segEst = {
        estCapTokens: Math.round(wTok / wFrac),
        estCapCostUsd: wCost > 0 ? Number((wCost / wFrac).toFixed(2)) : null,
        estMethod: 'segment_median',
        estStatus: 'ready',
        estConfidence: confidence,
        cleanSegments: valid.length,
        resetDetected
      };
    }
  }

  // 1) 周期中途发生额度回充/重置时，仅允许采用重置后新纪元干净分段估算，严禁拿全周期历史硬除
  if (resetDetected) {
    if (segEst) return segEst;
    return {
      estCapTokens: null,
      estCapCostUsd: null,
      estMethod: 'none',
      estStatus: 'reset_resampling',
      estConfidence: 'none',
      cleanSegments: allSegs.length,
      resetDetected: true
    };
  }

  const usedFrac = Math.max(0, 1 - curFrac);
  const globalCapTok = usedFrac > 0 && curTok > 0 ? curTok / usedFrac : 0;
  const globalCapCost = usedFrac > 0 && curCost > 0 ? curCost / usedFrac : null;

  // 判断是否存在前段跨设备漏记（如起测点已耗 >=4% 但本地起测已耗几乎为 0，或全局均摊显著低于实测局部速率）
  const firstEpochPoint = evalPoints.find(p => p.epochId === activeEpoch) || evalPoints[0] || null;
  const prefixUsed = firstEpochPoint ? Math.max(0, 1 - firstEpochPoint.fraction) : 0;
  const hasMissingPrefix = Boolean(
    segEst?.estCapTokens
    && (
      (prefixUsed >= 0.04 && firstEpochPoint && firstEpochPoint.tokens < prefixUsed * segEst.estCapTokens * 0.45)
      || (globalCapTok > 0 && globalCapTok < segEst.estCapTokens * 0.62)
    )
  );

  // 2) 已耗尽特例：除非检测到跨设备前段漏记，否则本周期真实消耗即为精准满额
  if (curFrac <= 0.001 && curTok > 0) {
    if (hasMissingPrefix && segEst) return segEst;
    if (!hasAccountSwitchInWindow || curReqs >= 15) {
      return {
        estCapTokens: Math.round(curTok),
        estCapCostUsd: curCost > 0 ? Number(curCost.toFixed(2)) : null,
        estMethod: 'depleted_exact',
        estStatus: 'ready',
        estConfidence: 'high',
        cleanSegments: allSegs.length,
        resetDetected: false
      };
    }
  }

  // 3) 若检测到前段跨设备漏记且有高质量干净分段，优先采用抗离群分段中位数
  if (hasMissingPrefix && segEst) return segEst;

  // 4) 本机记录完整的常规周期：直接以本周期全量真实累计消耗推算，与面板「已耗 / 剩余%」严格算术自洽，不被末尾短期高缓存尾巴拉偏
  const minFrac = windowKind === '5h' ? 0.06 : 0.05;
  const minReqs = windowKind === '5h' ? 12 : 15;
  if (usedFrac >= minFrac && curReqs >= minReqs && curTok > 0) {
    const conf: QuotaEstConfidence = usedFrac >= 0.2 ? 'high' : (usedFrac >= 0.1 ? 'medium' : 'low');
    return {
      estCapTokens: Math.round(globalCapTok),
      estCapCostUsd: globalCapCost != null ? Number(globalCapCost.toFixed(2)) : null,
      estMethod: 'linear_clean',
      estStatus: 'ready',
      estConfidence: conf,
      cleanSegments: allSegs.length,
      resetDetected: false
    };
  }

  // 5) 尚未达到全局样本门槛但已有干净分段时兜底返回分段估算
  if (segEst) return segEst;

  return {
    estCapTokens: null,
    estCapCostUsd: null,
    estMethod: 'none',
    estStatus: 'collecting',
    estConfidence: 'none',
    cleanSegments: allSegs.length,
    resetDetected: false
  };
}

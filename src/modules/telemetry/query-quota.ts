import type { AccountTimelineEntry, LiveQuotaBucketInput, LiveQuotaGroupInput, LocalQuotaSample, TierInput } from './accounts.ts';
import {
  buildGroupsFromSamplesForAccount,
  loadAccountDirectory,
  normalizeEmail,
  persistReadyQuotaCaps,
  quotaGroupDisplayTitle,
  quotaPoolKeyOf,
  readLocalQuotaSamples,
  SEVEN_DAYS_MS,
  subscriptionIdentity
} from './accounts.ts';
import { estimateQuotaCapacity } from './quota-estimator.ts';
import { applyPairWindowRefCaps, type QuotaRefCapSource } from './quota-ref-cap.ts';
import { readLocalCodexQuota } from './codex-quota.ts';
import {
  computeAccountActiveIntervals,
  recordQuotaSampleBatch,
  resolveEffectiveWindowStart,
  syncAccountIdentityAndBackfill
} from './quota-recorder.ts';
import type { SqlParam } from './sqlite.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export type { LiveQuotaBucketInput, LiveQuotaGroupInput };

export interface LiveQuotaInput {
  available?: boolean;
  source?: string;
  reason?: string;
  email?: string;
  name?: string;
  userTier?: TierInput | null;
  groups?: LiveQuotaGroupInput[];
  fetchedAt?: number;
}

interface PoolWindowUsage {
  tokens: number;
  costUsd: number;
  requests: number;
}

interface AccountCycleStats {
  requests: number;
  tokens: number;
  costUsd: number;
  successRate: number;
  cacheHitPercent: number | null;
}

function buildIntervalAccountClause(
  timeline: readonly AccountTimelineEntry[],
  accountEmail: string,
  startMs: number,
  endMs: number
): { sql: string; params: SqlParam[]; switchedInWindow: boolean } {
  const email = normalizeEmail(accountEmail);
  const { intervals, switchedInWindow } = computeAccountActiveIntervals(timeline, email, startMs, endMs);
  const params: SqlParam[] = [];
  const timeConds: string[] = [];
  for (const seg of intervals) {
    timeConds.push('(ts_ms >= ? AND ts_ms <= ?)');
    params.push(seg.startMs, seg.endMs);
  }
  const timeSql = timeConds.length === 1 ? timeConds[0] : `(${timeConds.join(' OR ')})`;
  if (!email) return { sql: timeSql, params, switchedInWindow };
  if (timeline.length > 0) {
    // 严格限制在该账号在线区间内，仅允许命中本账号或该在线区间内未归属请求，彻底杜绝跨账号串账
    return {
      sql: `${timeSql} AND (account_email = ? OR account_email = '')`,
      params: [...params, email],
      switchedInWindow
    };
  }
  return {
    sql: `${timeSql} AND (account_email = ? OR account_email = '')`,
    params: [...params, email],
    switchedInWindow
  };
}

function queryPoolWindowUsage(
  ctx: TelemetryRuntimeContext,
  poolKey: string,
  startMs: number,
  endMs: number,
  accountEmail = '',
  timeline: readonly AccountTimelineEntry[] = []
): PoolWindowUsage & { switchedInWindow: boolean } {
  const store = ctx.ensureOpen();
  if (!store) return { tokens: 0, costUsd: 0, requests: 0, switchedInWindow: false };
  const scoped = buildIntervalAccountClause(timeline, accountEmail, startMs, endMs);
  const where = ['is_duplicate = 0', "error_msg = ''", scoped.sql];
  const params: SqlParam[] = [...scoped.params];
  if (poolKey === 'gemini') {
    where.push("(LOWER(model) LIKE '%gemini%' OR LOWER(model) LIKE '%neon%' OR LOWER(model) LIKE '%hydrogen%' OR LOWER(model) LIKE '%carbon%' OR LOWER(model) LIKE '%orchestrator%')");
  } else if (poolKey === 'claude') {
    where.push("(LOWER(model) LIKE '%claude%' OR LOWER(model) LIKE '%gpt%' OR LOWER(model) LIKE '%opus%' OR LOWER(model) LIKE '%sonnet%' OR LOWER(model) LIKE '%haiku%')");
  } else if (poolKey === 'argon') {
    where.push("LOWER(model) LIKE '%argon%'");
  }
  const row = store.prepare(`
    SELECT
      COUNT(*) AS requests,
      COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS tokens,
      COALESCE(SUM(COALESCE(cost_usd, 0)), 0) AS costUsd
    FROM requests
    WHERE ${where.join(' AND ')}
  `).get(...params);
  return {
    requests: Number(row?.requests || 0),
    tokens: Number(row?.tokens || 0),
    costUsd: Number(row?.costUsd || 0),
    switchedInWindow: scoped.switchedInWindow
  };
}

function queryAccountCycleStats(
  ctx: TelemetryRuntimeContext,
  accountEmail = '',
  startMs = 0,
  endMs = Date.now(),
  timeline: readonly AccountTimelineEntry[] = []
): AccountCycleStats {
  const store = ctx.ensureOpen();
  if (!store) return { requests: 0, tokens: 0, costUsd: 0, successRate: 100, cacheHitPercent: null };
  const scoped = buildIntervalAccountClause(timeline, accountEmail, startMs, endMs);
  const row = store.prepare(`
    SELECT
      COUNT(*) AS requests,
      SUM(CASE WHEN error_msg = '' THEN 1 ELSE 0 END) AS okCount,
      COALESCE(SUM(CASE WHEN error_msg = '' THEN input_tokens ELSE 0 END), 0) AS inTok,
      COALESCE(SUM(CASE WHEN error_msg = '' THEN cache_read_tokens ELSE 0 END), 0) AS cacheTok,
      COALESCE(SUM(CASE WHEN error_msg = '' THEN output_tokens ELSE 0 END), 0) AS outTok,
      COALESCE(SUM(CASE WHEN error_msg = '' THEN COALESCE(cost_usd, 0) ELSE 0 END), 0) AS costUsd
    FROM requests
    WHERE is_duplicate = 0 AND ${scoped.sql}
  `).get(...scoped.params);
  const req = Number(row?.requests || 0);
  const ok = Number(row?.okCount || 0);
  const inAll = Number(row?.inTok || 0) + Number(row?.cacheTok || 0);
  const tokens = inAll + Number(row?.outTok || 0);
  return {
    requests: req,
    tokens,
    costUsd: Number(Number(row?.costUsd || 0).toFixed(2)),
    successRate: req > 0 ? Number(((ok / req) * 100).toFixed(1)) : 100,
    cacheHitPercent: inAll > 0 ? Number(((Number(row?.cacheTok || 0) / inAll) * 100).toFixed(1)) : null
  };
}

export function getQuotaDashboard(
  ctx: TelemetryRuntimeContext,
  liveQuota: LiveQuotaInput | null = null
): Record<string, unknown> {
  const now = Date.now();
  const prevDir = loadAccountDirectory(ctx.appDataDir);
  const prevTailEmail = prevDir.timeline[prevDir.timeline.length - 1]?.email || '';
  const liveEmail = normalizeEmail(liveQuota?.email);
  const switchedSinceLastCheck = Boolean(prevTailEmail && liveEmail && prevTailEmail !== liveEmail);

  const activeTimeline = liveQuota?.available && liveEmail
    ? syncAccountIdentityAndBackfill(ctx.ensureOpen(), ctx.appDataDir, liveQuota, now)
    : prevDir.timeline;

  const { timeline: dirTimeline, metaMap } = loadAccountDirectory(ctx.appDataDir);
  const timeline = activeTimeline.length ? activeTimeline : dirTimeline;
  const samples = readLocalQuotaSamples(ctx.appDataDir);

  let source = 'unavailable';
  let email = liveEmail;
  let userTier: TierInput | null = liveQuota?.userTier || null;
  let rawGroups: LiveQuotaGroupInput[] = Array.isArray(liveQuota?.groups) ? liveQuota.groups : [];
  let fetchedAt = Number(liveQuota?.fetchedAt || now);

  if (liveQuota?.available && rawGroups.length > 0) {
    source = liveQuota.source === 'live-ls' ? 'live-ls' : 'live-cdp';
  } else if (samples.length > 0) {
    source = 'local-cache';
    if (!email) {
      const latestTimeline = timeline[timeline.length - 1]?.email || '';
      const latestSample = [...samples].sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0))[0];
      const sampleEmail = latestSample?.id?.includes('::')
        ? normalizeEmail(latestSample.id.slice(0, latestSample.id.indexOf('::')))
        : '';
      email = latestTimeline || sampleEmail;
    }
    const acctSamples = samples.filter(s => {
      if (!s || typeof s.id !== 'string') return false;
      if (!email) return true;
      return normalizeEmail(s.id.slice(0, s.id.indexOf('::'))) === email;
    });
    const built = buildGroupsFromSamplesForAccount(acctSamples, now);
    rawGroups = built.rawGroups;
    if (built.lastAt > 0) fetchedAt = Math.max(fetchedAt, built.lastAt);
  }

  const sampleById = new Map<string, LocalQuotaSample>();
  const samplesByEmail = new Map<string, LocalQuotaSample[]>();
  for (const s of samples) {
    if (!s || typeof s.id !== 'string') continue;
    sampleById.set(s.id, s);
    const sep = s.id.indexOf('::');
    const sEmail = sep > 0 ? normalizeEmail(s.id.slice(0, sep)) : '';
    if (sEmail) {
      const list = samplesByEmail.get(sEmail);
      if (list) list.push(s);
      else samplesByEmail.set(sEmail, [s]);
    }
  }

  // 实时同步时自动记录本周期各窗口干净采样点并持久化到 keel/quota-samples.json
  if ((source === 'live-cdp' || source === 'live-ls') && email && rawGroups.length > 0) {
    const batchToRecord: Array<{
      bucketId: string;
      groupName: string;
      window: 'weekly' | '5h';
      fraction: number | null;
      resetTimeMs: number | null;
      observedTokens: number;
      observedCost: number;
      observedRequests: number;
    }> = [];
    for (const g of rawGroups) {
      const buckets = Array.isArray(g?.buckets) ? g.buckets : [];
      const firstId = buckets[0]?.bucketId || '';
      const poolKey = quotaPoolKeyOf(g?.displayName || '', firstId);
      for (const b of buckets) {
        if (!b || !b.bucketId) continue;
        const winKind: 'weekly' | '5h' = b.window === 'weekly' || /weekly/i.test(b.bucketId) ? 'weekly' : '5h';
        const frac = typeof b.remainingFraction === 'number' && Number.isFinite(b.remainingFraction)
          ? Math.max(0, Math.min(1, b.remainingFraction))
          : null;
        const resetTimeMs = Number.isFinite(b.resetTimeMs) ? Number(b.resetTimeMs) : null;
        const prevSample = sampleById.get(`${email}::${b.bucketId}`);
        const { effectiveStartMs } = resolveEffectiveWindowStart(winKind, resetTimeMs, prevSample, now);
        const local = queryPoolWindowUsage(ctx, poolKey, effectiveStartMs, now, email, timeline);
        batchToRecord.push({
          bucketId: b.bucketId,
          groupName: g?.displayName || quotaGroupDisplayTitle('', poolKey),
          window: winKind,
          fraction: frac,
          resetTimeMs,
          observedTokens: local.tokens,
          observedCost: local.costUsd,
          observedRequests: local.requests
        });
      }
    }
    const updatedMap = recordQuotaSampleBatch(ctx.appDataDir, email, batchToRecord, switchedSinceLastCheck, now);
    for (const [k, v] of updatedMap.entries()) sampleById.set(k, v);
  }

  const readyCapUpdates: Array<{ id: string; capTokens: number; capCostUsd: number | null }> = [];
  const hydrateGroups = (acctEmail: string, groupsInput: readonly LiveQuotaGroupInput[]) => groupsInput.map((g, idx) => {
    const buckets = Array.isArray(g?.buckets) ? g.buckets : [];
    const firstId = buckets[0]?.bucketId || '';
    const poolKey = quotaPoolKeyOf(g?.displayName || '', firstId);
    const title = quotaGroupDisplayTitle(g?.displayName || '', poolKey);

    const buildWindow = (winKind: 'weekly' | '5h') => {
      const b = buckets.find(item => item && item.window === winKind);
      if (!b) return null;
      const frac = typeof b.remainingFraction === 'number' && Number.isFinite(b.remainingFraction)
        ? Math.max(0, Math.min(1, b.remainingFraction))
        : null;
      const resetTimeMs = Number.isFinite(b.resetTimeMs) ? Number(b.resetTimeMs) : null;
      const bucketKey = acctEmail && b.bucketId ? `${acctEmail}::${b.bucketId}` : '';
      const sampleEntry = bucketKey ? sampleById.get(bucketKey) : null;
      const { effectiveStartMs, resetDetected, reboundAtMs } = resolveEffectiveWindowStart(winKind, resetTimeMs, sampleEntry, now);
      const local = queryPoolWindowUsage(ctx, poolKey, effectiveStartMs, now, acctEmail, timeline);

      const observedTokens = local.tokens;
      const observedCostUsd = local.costUsd;
      const observedRequests = local.requests;

      const est = estimateQuotaCapacity({
        windowKind: winKind,
        sampleEntry,
        curFrac: frac,
        curTok: observedTokens,
        curCost: observedCostUsd,
        curReqs: observedRequests,
        hasMidCycleReset: resetDetected,
        hasAccountSwitchInWindow: local.switchedInWindow
      });
      const remainingPct = frac == null ? null : Number((frac * 100).toFixed(1));
      const state = frac == null
        ? 'unknown'
        : (frac <= 0.001 ? 'depleted' : (frac >= 0.999 && !resetTimeMs ? 'full' : 'active'));

      return {
        bucketId: b.bucketId || `${poolKey}-${winKind}`,
        window: winKind,
        remainingFraction: frac,
        remainingPct,
        resetTimeMs,
        observedTokens,
        observedCostUsd: Number(observedCostUsd.toFixed(2)),
        observedRequests,
        estCapTokens: est.estCapTokens,
        estCapCostUsd: est.estCapCostUsd,
        estRemainingTokens: est.estCapTokens != null && frac != null ? Math.max(0, Math.round(est.estCapTokens * frac)) : null,
        estRemainingCostUsd: est.estCapCostUsd != null && frac != null ? Number(Math.max(0, est.estCapCostUsd * frac).toFixed(2)) : null,
        refCapTokens: null as number | null, refCapCostUsd: null as number | null, refCapSource: 'none' as QuotaRefCapSource, externalGapTokens: 0,
        estMethod: est.estMethod, estStatus: est.estStatus, estConfidence: est.estConfidence,
        cleanSegments: est.cleanSegments, resetDetected: est.resetDetected, reboundAtMs, state
      };
    };
    const weekly = buildWindow('weekly');
    const fiveH = buildWindow('5h');
    applyPairWindowRefCaps(acctEmail, sampleById, weekly, fiveH);
    for (const w of [weekly, fiveH]) {
      if (acctEmail && w?.estStatus === 'ready' && w.estCapTokens != null) {
        readyCapUpdates.push({ id: `${acctEmail}::${w.bucketId}`, capTokens: w.estCapTokens, capCostUsd: w.estCapCostUsd });
      }
    }
    return { key: poolKey || `group-${idx}`, displayName: title, rawName: g?.displayName || title, weekly, fiveH };
  }).filter(g => g.weekly || g.fiveH);

  const metaForEmail = email ? metaMap.get(email) : undefined;
  if (!userTier && metaForEmail?.tier) {
    userTier = { name: metaForEmail.tier, id: metaForEmail.tier };
  }
  const subscription = subscriptionIdentity(userTier);
  const groups = hydrateGroups(email, rawGroups);
  if (readyCapUpdates.length) persistReadyQuotaCaps(ctx.appDataDir, readyCapUpdates);
  const primaryResetMs = groups.find(g => g.weekly?.resetTimeMs)?.weekly?.resetTimeMs || null;
  const primaryCycleStart = primaryResetMs ? (primaryResetMs - SEVEN_DAYS_MS) : (now - SEVEN_DAYS_MS);
  const cycleStats = queryAccountCycleStats(ctx, email, primaryCycleStart, now, timeline);

  const accounts: Array<Record<string, unknown>> = [];
  if (email || groups.length > 0) {
    accounts.push({
      email: email || '当前账号',
      name: liveQuota?.name || metaForEmail?.name || '',
      isCurrent: true,
      source,
      subscription,
      cycleStats,
      groups,
      fetchedAt
    });
  }
  const seen = new Set(email ? [email] : []);
  const otherEmails = new Set([...samplesByEmail.keys(), ...metaMap.keys()]);
  for (const oe of otherEmails) {
    if (!oe || seen.has(oe)) continue;
    seen.add(oe);
    const oSamples = samplesByEmail.get(oe) || [];
    if (!oSamples.length) continue;
    const built = buildGroupsFromSamplesForAccount(oSamples, now);
    const oGroups = hydrateGroups(oe, built.rawGroups);
    if (!oGroups.length) continue;
    const oReset = oGroups.find(g => g.weekly?.resetTimeMs)?.weekly?.resetTimeMs || null;
    const oStart = oReset ? (oReset - SEVEN_DAYS_MS) : (now - SEVEN_DAYS_MS);
    const oMeta = metaMap.get(oe);
    const oTierRaw = oMeta?.tier ? { name: oMeta.tier, id: oMeta.tier } : null;
    accounts.push({
      email: oe,
      name: oMeta?.name || '',
      isCurrent: false,
      source: 'local-cache',
      subscription: subscriptionIdentity(oTierRaw),
      cycleStats: queryAccountCycleStats(ctx, oe, oStart, now, timeline),
      groups: oGroups,
      fetchedAt: built.lastAt || fetchedAt
    });
  }
  accounts.sort((a, b) => (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) || (Number(b.fetchedAt) || 0) - (Number(a.fetchedAt) || 0));

  return {
    available: groups.length > 0 || accounts.length > 0,
    source,
    reason: liveQuota?.reason || '',
    email,
    name: liveQuota?.name || metaForEmail?.name || '',
    subscription,
    cycleStats,
    groups,
    accounts,
    codex: readLocalCodexQuota(undefined, now),
    fetchedAt
  };
}

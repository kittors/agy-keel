import type { LocalQuotaSample, TierInput } from './accounts.ts';
import {
  FIVE_HOURS_MS,
  loadAccountDirectory,
  normalizeEmail,
  quotaGroupDisplayTitle,
  quotaPoolKeyOf,
  readLocalQuotaSamples,
  SEVEN_DAYS_MS,
  subscriptionIdentity
} from './accounts.ts';
import type { SqlParam } from './sqlite.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export interface LiveQuotaBucketInput {
  bucketId?: string;
  window?: string;
  remainingFraction?: number | null;
  resetTimeMs?: number | null;
}

export interface LiveQuotaGroupInput {
  displayName?: string;
  buckets?: LiveQuotaBucketInput[];
}

export interface LiveQuotaInput {
  available?: boolean;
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

function queryPoolWindowUsage(
  ctx: TelemetryRuntimeContext,
  poolKey: string,
  startMs: number,
  endMs: number,
  accountEmail = ''
): PoolWindowUsage {
  const store = ctx.ensureOpen();
  if (!store) return { tokens: 0, costUsd: 0, requests: 0 };
  const where = ['ts_ms >= ?', 'ts_ms <= ?'];
  const params: SqlParam[] = [startMs, endMs];
  if (accountEmail) {
    where.push("(account_email = ? OR account_email = '')");
    params.push(accountEmail);
  }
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
    costUsd: Number(row?.costUsd || 0)
  };
}

function queryAccountCycleStats(
  ctx: TelemetryRuntimeContext,
  accountEmail = '',
  startMs = 0
): AccountCycleStats {
  const store = ctx.ensureOpen();
  if (!store) return { requests: 0, tokens: 0, costUsd: 0, successRate: 100, cacheHitPercent: null };
  const where = ['ts_ms >= ?'];
  const params: SqlParam[] = [startMs];
  if (accountEmail) {
    where.push("(account_email = ? OR account_email = '')");
    params.push(accountEmail);
  }
  const row = store.prepare(`
    SELECT
      COUNT(*) AS requests,
      SUM(CASE WHEN error_msg = '' THEN 1 ELSE 0 END) AS okCount,
      COALESCE(SUM(input_tokens), 0) AS inTok,
      COALESCE(SUM(cache_read_tokens), 0) AS cacheTok,
      COALESCE(SUM(output_tokens), 0) AS outTok,
      COALESCE(SUM(COALESCE(cost_usd, 0)), 0) AS costUsd
    FROM requests
    WHERE ${where.join(' AND ')}
  `).get(...params);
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

function buildGroupsFromSamplesForAccount(
  acctSamples: readonly LocalQuotaSample[],
  now: number
): { rawGroups: LiveQuotaGroupInput[]; lastAt: number } {
  const latestByBucket = new Map<string, LocalQuotaSample>();
  let lastAt = 0;
  for (const s of acctSamples) {
    const bId = s.id.includes('::') ? s.id.slice(s.id.indexOf('::') + 2) : s.id;
    const prev = latestByBucket.get(bId);
    if (!prev || (Number(s.lastAt) || 0) > (Number(prev.lastAt) || 0)) latestByBucket.set(bId, s);
    if (Number(s.lastAt) > lastAt) lastAt = Number(s.lastAt);
  }
  const byPool = new Map<string, { displayName: string; buckets: LiveQuotaBucketInput[] }>();
  for (const [bId, s] of latestByBucket.entries()) {
    const pool = quotaPoolKeyOf('', bId);
    if (!byPool.has(pool)) byPool.set(pool, { displayName: quotaGroupDisplayTitle('', pool), buckets: [] });
    const lastCp = Array.isArray(s.checkpoints) && s.checkpoints.length ? s.checkpoints[s.checkpoints.length - 1] : null;
    const resetMs = Number.isFinite(s.resetTimeMs) ? Number(s.resetTimeMs) : null;
    const isExpired = resetMs != null && resetMs <= now;
    const frac = isExpired ? 1 : (typeof lastCp?.fraction === 'number' ? lastCp.fraction : null);
    byPool.get(pool)!.buckets.push({
      bucketId: bId,
      window: /weekly/i.test(bId) ? 'weekly' : '5h',
      remainingFraction: frac,
      resetTimeMs: isExpired ? null : resetMs
    });
  }
  if (!byPool.has('claude')) {
    byPool.set('claude', {
      displayName: 'Claude 和 GPT 模型',
      buckets: [
        { bucketId: 'claude-weekly', window: 'weekly', remainingFraction: 1, resetTimeMs: null },
        { bucketId: 'claude-5h', window: '5h', remainingFraction: 1, resetTimeMs: null }
      ]
    });
  }
  return {
    rawGroups: ['gemini', 'claude', 'argon', 'other'].filter(k => byPool.has(k)).map(k => byPool.get(k)!),
    lastAt
  };
}

function extrapolateFromCheckpoints(
  sampleEntry: LocalQuotaSample | null | undefined,
  curFrac: number | null,
  curTok: number,
  curCost: number,
  curReqs: number
): { estCapTokens: number | null; estCapCostUsd: number | null; method: string } {
  const rawCps = Array.isArray(sampleEntry?.checkpoints) ? sampleEntry.checkpoints : [];
  const points = rawCps
    .filter(cp => cp && typeof cp.fraction === 'number' && Number.isFinite(cp.observedTokens))
    .map(cp => ({
      fraction: cp.fraction as number,
      tokens: Number(cp.observedTokens || 0),
      cost: Number(cp.observedCost || 0),
      requests: Number(cp.observedRequests || 0)
    }));
  if (curFrac != null && curTok > 0) {
    const last = points[points.length - 1];
    if (!last || curTok > last.tokens || curFrac < last.fraction) {
      points.push({ fraction: curFrac, tokens: curTok, cost: curCost, requests: curReqs });
    }
  }
  if (points.length >= 2) {
    let segFrac = 0;
    let segTok = 0;
    let segCost = 0;
    let segReqs = 0;
    let runStart = points[0];
    for (let i = 1; i <= points.length; i++) {
      const runEnd = points[i - 1];
      const next = points[i];
      if (next && next.requests >= runEnd.requests && next.tokens >= runEnd.tokens
        && (next.requests > runEnd.requests || next.fraction >= runEnd.fraction)) continue;
      const dFrac = runStart.fraction - runEnd.fraction;
      const dTok = runEnd.tokens - runStart.tokens;
      const dCost = runEnd.cost - runStart.cost;
      const dReqs = runEnd.requests - runStart.requests;
      if (dFrac > 0 && dTok > 0 && dReqs > 0) {
        segFrac += dFrac;
        segTok += dTok;
        segCost += Math.max(0, dCost);
        segReqs += dReqs;
      }
      runStart = next;
    }
    if (segFrac >= 0.01 && segReqs >= 3 && segTok > 0) {
      return {
        estCapTokens: Math.round(segTok / segFrac),
        estCapCostUsd: segCost > 0 ? Number((segCost / segFrac).toFixed(2)) : null,
        method: 'incremental'
      };
    }
  }
  const usedFrac = curFrac == null ? 0 : Math.max(0, 1 - curFrac);
  if (usedFrac >= 0.015 && curTok > 0) {
    return {
      estCapTokens: Math.round(curTok / usedFrac),
      estCapCostUsd: curCost > 0 ? Number((curCost / usedFrac).toFixed(2)) : null,
      method: 'linear'
    };
  }
  return { estCapTokens: null, estCapCostUsd: null, method: 'none' };
}

export function getQuotaDashboard(
  ctx: TelemetryRuntimeContext,
  liveQuota: LiveQuotaInput | null = null
): Record<string, unknown> {
  const now = Date.now();
  const { timeline, metaMap } = loadAccountDirectory(ctx.appDataDir);
  const samples = readLocalQuotaSamples(ctx.appDataDir);

  let source = 'unavailable';
  let email = normalizeEmail(liveQuota?.email);
  let userTier: TierInput | null = liveQuota?.userTier || null;
  let rawGroups: LiveQuotaGroupInput[] = Array.isArray(liveQuota?.groups) ? liveQuota.groups : [];
  let fetchedAt = Number(liveQuota?.fetchedAt || now);

  if (liveQuota?.available && rawGroups.length > 0) {
    source = 'live-cdp';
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

  const sampleEntryByKey = new Map<string, LocalQuotaSample>();
  const samplesByEmail = new Map<string, LocalQuotaSample[]>();
  for (const s of samples) {
    if (!s || typeof s.id !== 'string') continue;
    const sep = s.id.indexOf('::');
    const sEmail = sep > 0 ? normalizeEmail(s.id.slice(0, sep)) : '';
    if (sEmail) {
      const list = samplesByEmail.get(sEmail);
      if (list) list.push(s);
      else samplesByEmail.set(sEmail, [s]);
    }
    if (Array.isArray(s.checkpoints) && s.checkpoints.length) {
      sampleEntryByKey.set(`${s.id}::${s.resetTimeMs || 0}`, s);
    }
  }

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
      const windowMs = winKind === 'weekly' ? SEVEN_DAYS_MS : FIVE_HOURS_MS;
      const cycleStartMs = resetTimeMs ? (resetTimeMs - windowMs) : (now - windowMs);
      const local = queryPoolWindowUsage(ctx, poolKey, cycleStartMs, now, acctEmail);

      const exactSample = resetTimeMs && acctEmail ? sampleEntryByKey.get(`${acctEmail}::${b.bucketId}::${resetTimeMs}`) : null;
      const exactCp = exactSample?.checkpoints?.[exactSample.checkpoints.length - 1] || null;
      const observedTokens = Math.max(local.tokens, Number(exactCp?.observedTokens || 0));
      const observedCostUsd = Math.max(local.costUsd, Number(exactCp?.observedCost || 0));
      const observedRequests = Math.max(local.requests, Number(exactCp?.observedRequests || 0));

      const est = extrapolateFromCheckpoints(exactSample, frac, observedTokens, observedCostUsd, observedRequests);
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
        estMethod: est.method,
        state
      };
    };

    return {
      key: poolKey || `group-${idx}`,
      displayName: title,
      rawName: g?.displayName || title,
      weekly: buildWindow('weekly'),
      fiveH: buildWindow('5h')
    };
  }).filter(g => g.weekly || g.fiveH);

  const metaForEmail = email ? metaMap.get(email) : undefined;
  if (!userTier && metaForEmail?.tier) {
    userTier = { name: metaForEmail.tier, id: metaForEmail.tier };
  }
  const subscription = subscriptionIdentity(userTier);
  const groups = hydrateGroups(email, rawGroups);
  const primaryResetMs = groups.find(g => g.weekly?.resetTimeMs)?.weekly?.resetTimeMs || null;
  const primaryCycleStart = primaryResetMs ? (primaryResetMs - SEVEN_DAYS_MS) : (now - SEVEN_DAYS_MS);
  const cycleStats = queryAccountCycleStats(ctx, email, primaryCycleStart);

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
      cycleStats: queryAccountCycleStats(ctx, oe, oStart),
      groups: oGroups,
      fetchedAt: built.lastAt || fetchedAt
    });
  }
  accounts.sort((a, b) => (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) || (Number(b.fetchedAt) || 0) - (Number(a.fetchedAt) || 0));

  return {
    available: groups.length > 0 || accounts.length > 0,
    source,
    email,
    name: liveQuota?.name || metaForEmail?.name || '',
    subscription,
    cycleStats,
    groups,
    accounts,
    fetchedAt
  };
}

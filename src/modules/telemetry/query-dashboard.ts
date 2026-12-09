import { normalizeEmail } from './accounts.ts';
import { computeConcurrencyMetrics } from './concurrency.ts';
import { buildAdaptiveDashboardViews, type DashboardEventPoint } from './dashboard-views.ts';
import { aggregateCanonicalModelRows, canonicalModelDisplayName, classifyHealthCellState } from './pricing.ts';
import type { SqlParam, TimeBounds } from './sqlite.ts';
import {
  buildAccountFilterSql,
  buildTimeFilterSql,
  fmtBucketRange,
  fmtSlashDate,
  resolveTimeBounds
} from './sqlite.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export interface AccountOption {
  key: string;
  email: string;
  label: string;
  shortLabel: string;
  requests: number;
}

export interface DashboardQueryOptions {
  range?: string;
  fromMs?: number | string | null;
  toMs?: number | string | null;
  account?: string;
  nowMs?: number;
  liveRunningCount?: number;
}

export { queryRequests } from './query-requests.ts';
export type { RequestsQueryOptions } from './query-requests.ts';

export function listAccounts(ctx: TelemetryRuntimeContext, bounds: TimeBounds | number): AccountOption[] {
  const store = ctx.ensureOpen();
  const { metaMap } = ctx.refreshAccountDirIfNeeded();
  const tf = typeof bounds === 'object' && bounds !== null
    ? buildTimeFilterSql(bounds)
    : { sql: 'ts_ms >= ?', params: [Number(bounds) || 0] as SqlParam[] };
      const rows = store
    ? store.prepare(`
        SELECT COALESCE(account_email, '') AS email, COUNT(*) AS requests
        FROM requests
        WHERE is_duplicate = 0 AND ${tf.sql}
        GROUP BY COALESCE(account_email, '')
        ORDER BY requests DESC
      `).all(...tf.params)
    : [];

  const accounts: AccountOption[] = [];
  const seen = new Set<string>();
  let hasUnattributed = false;
  let unattributedCount = 0;

  for (const r of rows) {
    const email = normalizeEmail(r.email);
    if (!email) {
      hasUnattributed = true;
      unattributedCount += Number(r.requests || 0);
      continue;
    }
    seen.add(email);
    const meta = metaMap.get(email);
    accounts.push({
      key: email,
      email,
      label: meta?.name ? `${meta.name} (${email.split('@')[0]})` : email,
      shortLabel: meta?.name || email.split('@')[0],
      requests: Number(r.requests || 0)
    });
  }
  for (const [email, meta] of metaMap.entries()) {
    if (seen.has(email)) continue;
    accounts.push({
      key: email,
      email,
      label: meta?.name ? `${meta.name} (${email.split('@')[0]})` : email,
      shortLabel: meta?.name || email.split('@')[0],
      requests: 0
    });
  }
  if (hasUnattributed && accounts.length > 0) {
    accounts.push({
      key: '__unattributed__',
      email: '',
      label: '历史未归属',
      shortLabel: '历史未归属',
      requests: unattributedCount
    });
  }
  return accounts;
}

export function getDashboard(
  ctx: TelemetryRuntimeContext,
  { range = 'month', fromMs = null, toMs = null, account = 'all', nowMs = Date.now(), liveRunningCount = 0 }: DashboardQueryOptions = {}
): Record<string, unknown> {
  const store = ctx.ensureOpen();
  if (!store) {
    return {
      available: false,
      range,
      account,
      totals: null,
      accounts: [],
      byModel: [],
      bySource: [],
      heatmap: [],
      gridHeatmap: null,
      modelHealth: [],
      sparkline: [],
      timeline: [],
      timelineMode: 'hourly'
    };
  }
  const bounds = resolveTimeBounds(range, fromMs, toMs, nowMs);
  const tf = buildTimeFilterSql(bounds);
  const acctFilter = buildAccountFilterSql(account);
  const accounts = listAccounts(ctx, bounds);

  const totals = store.prepare(`
    SELECT
      COUNT(*) AS requests,
      COUNT(DISTINCT conversation_id) AS conversations,
      SUM(CASE WHEN error_msg = '' THEN 1 ELSE 0 END) AS successCount,
      SUM(CASE WHEN error_msg != '' THEN 1 ELSE 0 END) AS errorCount,
      COALESCE(SUM(retries), 0) AS retryCount,
      SUM(CASE WHEN cost_usd IS NOT NULL THEN 1 ELSE 0 END) AS pricedCount,
      COALESCE(SUM(input_tokens), 0) AS inputTokens,
      COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
      COALESCE(SUM(output_tokens), 0) AS outputTokens,
      COALESCE(SUM(thinking_tokens), 0) AS thinkingTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd,
      SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
      SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs,
      SUM(cache_drop) AS cacheDrops,
      MIN(ts_ms) AS minTs,
      MAX(ts_ms) AS maxTs
    FROM requests
    WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql}
  `).get(...tf.params, ...acctFilter.params) || {};

  const ttftCntRow = store.prepare(
    `SELECT COUNT(*) AS n FROM requests WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql} AND ttft_ms IS NOT NULL`
  ).get(...tf.params, ...acctFilter.params);
  const ttftTotal = Number(ttftCntRow?.n || 0);
  const queryTtftAt = (p: number): number | null => {
    if (ttftTotal <= 0) return null;
    const offset = Math.min(ttftTotal - 1, Math.max(0, Math.floor(ttftTotal * p)));
    const row = store.prepare(
      `SELECT ttft_ms FROM requests WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql} AND ttft_ms IS NOT NULL ORDER BY ttft_ms ASC LIMIT 1 OFFSET ?`
    ).get(...tf.params, ...acctFilter.params, offset);
    const val = Number(row?.ttft_ms);
    return Number.isFinite(val) ? val : null;
  };
  const ttftP50Ms = queryTtftAt(0.5);
  const ttftP90Ms = queryTtftAt(0.9);

  const rawByModel = store.prepare(`
    SELECT
      model,
      COUNT(*) AS requests,
      SUM(CASE WHEN error_msg = '' THEN 1 ELSE 0 END) AS successCount,
      SUM(CASE WHEN error_msg != '' THEN 1 ELSE 0 END) AS errorCount,
      COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
      COALESCE(SUM(input_tokens), 0) AS inputTokens,
      COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
      COALESCE(SUM(output_tokens), 0) AS outputTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd,
      SUM(CASE WHEN ttft_ms IS NOT NULL THEN ttft_ms ELSE 0 END) AS ttftSum,
      SUM(CASE WHEN ttft_ms IS NOT NULL THEN 1 ELSE 0 END) AS ttftCnt,
      SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
      SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs
    FROM requests
    WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql}
    GROUP BY model
    ORDER BY totalTokens DESC
  `).all(...tf.params, ...acctFilter.params);
  const byModel = aggregateCanonicalModelRows(rawByModel, 12);

  const bySource = store.prepare(`
    SELECT source, COUNT(*) AS requests,
      COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd
    FROM requests
    WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql}
    GROUP BY source
  `).all(...tf.params, ...acctFilter.params).map(r => ({
    source: String(r.source || ''),
    requests: Number(r.requests),
    totalTokens: Number(r.totalTokens),
    costUsd: Number(Number(r.costUsd).toFixed(4))
  }));

  const heatmapCutoff = nowMs - 371 * 86400_000;
  const heatmap = store.prepare(`
    SELECT day, COUNT(*) AS requests,
      COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
      COALESCE(SUM(cost_usd), 0) AS costUsd
    FROM requests
    WHERE is_duplicate = 0 AND ts_ms >= ?${acctFilter.sql}
    GROUP BY day
    ORDER BY day ASC
  `).all(heatmapCutoff, ...acctFilter.params).map(r => ({
    day: String(r.day || ''),
    requests: Number(r.requests),
    totalTokens: Number(r.totalTokens),
    costUsd: Number(Number(r.costUsd).toFixed(4))
  }));

  const minDataTs = Number(totals.minTs) || 0;
  const maxDataTs = Number(totals.maxTs) || nowMs;
  let winStart: number;
  let winEnd: number;
  if (bounds.hasUpperBound) {
    winStart = bounds.startMs;
    winEnd = Math.max(bounds.startMs + 3600_000, bounds.endMs);
  } else if (bounds.range === 'all') {
    winStart = minDataTs > 0 ? minDataTs : nowMs - 7 * 86400_000;
    winEnd = Math.max(winStart + 3600_000, nowMs, maxDataTs);
  } else {
    winStart = bounds.startMs > 0 ? bounds.startMs : (minDataTs > 0 ? minDataTs : nowMs - 7 * 86400_000);
    winEnd = Math.max(winStart + 3600_000, nowMs, maxDataTs);
  }
  const winSpan = Math.max(3600_000, winEnd - winStart);

  const HEALTH_N = 32;
  const topModels = byModel.slice(0, 6).map(m => m.model);
  const healthMap = new Map(topModels.map(m => [
    m,
    {
      model: m,
      requests: 0,
      success: 0,
      cells: Array.from({ length: HEALTH_N }, (_, i) => {
        const sMs = winStart + (i / HEALTH_N) * winSpan;
        const eMs = winStart + ((i + 1) / HEALTH_N) * winSpan;
        return { label: fmtBucketRange(sMs, eMs), requests: 0, errors: 0, drops: 0 };
      })
    }
  ]));

  const events: DashboardEventPoint[] = [];
  const scanStmt = store.prepare(`
    SELECT ts_ms, model, input_tokens, cache_read_tokens, output_tokens, cost_usd, error_msg, cache_drop
    FROM requests
    WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql}
  `);
  for (const r of scanStmt.iterate(...tf.params, ...acctFilter.params)) {
    const ts = Number(r.ts_ms) || winEnd;
    const inTok = Number(r.input_tokens) || 0;
    const cacheTok = Number(r.cache_read_tokens) || 0;
    const outTok = Number(r.output_tokens) || 0;
    const tok = inTok + cacheTok + outTok;
    const cost = Number(r.cost_usd) || 0;
    const isErr = Boolean(r.error_msg);
    events.push({ tsMs: ts, tokens: tok, inputTokens: inTok, cacheReadTokens: cacheTok, outputTokens: outTok, costUsd: cost, isError: isErr });

    const frac = Math.max(0, Math.min(0.999999, (ts - winStart) / winSpan));
    const hm = healthMap.get(canonicalModelDisplayName(String(r.model || '')));
    if (hm) {
      const hi = Math.floor(frac * HEALTH_N);
      hm.requests += 1;
      if (!isErr) hm.success += 1;
      hm.cells[hi].requests += 1;
      if (isErr) hm.cells[hi].errors += 1;
      if (r.cache_drop) hm.cells[hi].drops += 1;
    }
  }

  const views = buildAdaptiveDashboardViews({ bounds, winStart, winEnd, nowMs, events });
  const modelHealth = topModels.map(m => {
    const item = healthMap.get(m)!;
    return {
      model: m,
      requests: item.requests,
      healthPercent: item.requests > 0 ? Number(((item.success / item.requests) * 100).toFixed(1)) : 100,
      cells: item.cells.map(c => ({
        label: c.label,
        requests: c.requests,
        errors: c.errors,
        drops: c.drops,
        state: classifyHealthCellState(c.requests, c.errors, c.drops)
      }))
    };
  });

  const totalIn = Number(totals.inputTokens) + Number(totals.cacheReadTokens);
  const totalTokens = totalIn + Number(totals.outputTokens);
  const reqCount = Number(totals.requests) || 0;
  const totalCost = Number(Number(totals.costUsd).toFixed(4));

  const activeAcct = ctx.refreshAccountDirIfNeeded(nowMs).timeline.slice(-1)[0]?.email || '';
  const scopedLiveRunning = account === 'all' || !activeAcct || normalizeEmail(account) === activeAcct
    ? Math.max(0, Math.floor(Number(liveRunningCount) || 0))
    : 0;
  const realtime = computeConcurrencyMetrics(store, nowMs, tf, acctFilter, scopedLiveRunning);

  return {
    available: true,
    range: bounds.range,
    account,
    windowStartMs: Math.round(winStart),
    windowEndMs: Math.round(winEnd),
    dateStart: fmtSlashDate(winStart),
    dateEnd: fmtSlashDate(winEnd),
    lastSyncMs: ctx.getLastSyncMs(),
    realtime,
    accounts,
    totals: {
      requests: reqCount,
      successCount: Number(totals.successCount) || 0,
      errorCount: Number(totals.errorCount) || 0,
      retryCount: Number(totals.retryCount) || 0,
      pricedCount: Number(totals.pricedCount) || 0,
      conversations: Number(totals.conversations) || 0,
      inputTokens: Number(totals.inputTokens),
      cacheReadTokens: Number(totals.cacheReadTokens),
      outputTokens: Number(totals.outputTokens),
      thinkingTokens: Number(totals.thinkingTokens),
      totalTokens,
      cacheHitPercent: totalIn > 0 ? Number(((Number(totals.cacheReadTokens) / totalIn) * 100).toFixed(1)) : null,
      costUsd: totalCost,
      avgCostUsd: reqCount > 0 ? Number((totalCost / reqCount).toFixed(4)) : 0,
      avgTps: Number(totals.timedMs) > 0 ? Number(((Number(totals.timedOut) * 1000) / Number(totals.timedMs)).toFixed(1)) : null,
      ttftP50Ms,
      ttftP90Ms,
      cacheDrops: Number(totals.cacheDrops) || 0
    },
    sparkline: views.sparkline,
    gridHeatmap: views.gridHeatmap,
    modelHealth,
    byModel,
    bySource,
    timelineMode: views.timelineMode,
    timelineSubtitle: views.timelineSubtitle,
    timeline: views.timeline,
    heatmap
  };
}

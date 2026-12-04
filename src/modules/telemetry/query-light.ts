import { estimateUsageCostUsd } from './decoder.ts';
import type { SessionFallbackUsage } from './query-session.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export interface LightSessionSummary {
  source: 'sqlite' | 'fallback';
  conversationId: string;
  modelName: string;
  requestCount: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitPercent: number | null;
  avgTps: number | null;
  avgTtftMs: number | null;
  costUsd: number | null;
}

export function getBatchLightSummaries(
  ctx: TelemetryRuntimeContext,
  conversationIds: readonly string[]
): Map<string, LightSessionSummary> {
  const out = new Map<string, LightSessionSummary>();
  const store = ctx.ensureOpen();
  const ids = [...new Set(conversationIds.filter(Boolean))];
  if (!store || ids.length === 0) return out;

  for (let off = 0; off < ids.length; off += 60) {
    const batch = ids.slice(off, off + 60);
    const ph = batch.map(() => '?').join(',');
    const aggRows = store.prepare(`
      SELECT
        conversation_id AS cid,
        COUNT(*) AS requestCount,
        COALESCE(SUM(input_tokens), 0) AS inputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
        COALESCE(SUM(output_tokens), 0) AS outputTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd,
        SUM(CASE WHEN cost_usd IS NOT NULL THEN 1 ELSE 0 END) AS pricedCount,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms >= 400 THEN output_tokens ELSE 0 END) AS timedOut,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms >= 400 THEN streaming_ms ELSE 0 END) AS timedMs,
        AVG(ttft_ms) AS avgTtftMs
      FROM requests
      WHERE conversation_id IN (${ph})
      GROUP BY conversation_id
    `).all(...batch);
    if (!aggRows.length) continue;

    const modelByCid = new Map<string, string>();
    const modelRows = store.prepare(`
      SELECT r.conversation_id AS cid, r.model AS model
      FROM requests r
      INNER JOIN (
        SELECT conversation_id, MAX(idx) AS maxIdx
        FROM requests
        WHERE conversation_id IN (${ph})
        GROUP BY conversation_id
      ) m ON r.conversation_id = m.conversation_id AND r.idx = m.maxIdx
    `).all(...batch);
    for (const mr of modelRows) {
      const cid = String(mr.cid || '');
      if (cid) modelByCid.set(cid, String(mr.model || ''));
    }

    for (const agg of aggRows) {
      const cid = String(agg.cid || '');
      const reqCount = Number(agg.requestCount) || 0;
      if (!cid || reqCount <= 0) continue;
      const inputTokens = Number(agg.inputTokens) || 0;
      const cacheReadTokens = Number(agg.cacheReadTokens) || 0;
      const outputTokens = Number(agg.outputTokens) || 0;
      const totalIn = inputTokens + cacheReadTokens;
      const timedMs = Number(agg.timedMs) || 0;
      out.set(cid, {
        source: 'sqlite',
        conversationId: cid,
        modelName: modelByCid.get(cid) || '',
        requestCount: reqCount,
        inputTokens,
        cacheReadTokens,
        outputTokens,
        totalTokens: totalIn + outputTokens,
        cacheHitPercent: totalIn > 0 ? Number(((cacheReadTokens / totalIn) * 100).toFixed(1)) : null,
        avgTps: timedMs > 0 ? Number((((Number(agg.timedOut) || 0) * 1000) / timedMs).toFixed(1)) : null,
        avgTtftMs: agg.avgTtftMs !== null && agg.avgTtftMs !== undefined ? Math.round(Number(agg.avgTtftMs)) : null,
        costUsd: Number(agg.pricedCount) > 0 ? Number(Number(agg.costUsd).toFixed(4)) : null
      });
    }
  }
  return out;
}

export function buildFallbackLightSummary(
  ctx: TelemetryRuntimeContext,
  conversationId: string,
  fallback: SessionFallbackUsage | null | undefined
): LightSessionSummary | null {
  if (!fallback || !(fallback.inputTokens || fallback.cacheReadTokens || fallback.outputTokens)) return null;
  const activeRates = ctx.refreshRatesIfNeeded();
  const inputTokens = fallback.inputTokens || 0;
  const cacheReadTokens = fallback.cacheReadTokens || 0;
  const outputTokens = fallback.outputTokens || 0;
  const totalIn = inputTokens + cacheReadTokens;
  const costUsd = estimateUsageCostUsd({
    model: fallback.model || '',
    inputTokens,
    cacheReadTokens,
    outputTokens
  }, activeRates);
  return {
    source: 'fallback',
    conversationId,
    modelName: fallback.model || '',
    requestCount: fallback.requestCount || 0,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    totalTokens: totalIn + outputTokens,
    cacheHitPercent: totalIn > 0 ? Number(((cacheReadTokens / totalIn) * 100).toFixed(1)) : null,
    avgTps: null,
    avgTtftMs: null,
    costUsd: costUsd !== null ? Number(costUsd.toFixed(4)) : null
  };
}

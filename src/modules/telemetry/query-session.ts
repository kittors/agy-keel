import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DecodedContextWindow } from './decoder.ts';
import { estimateUsageCostUsd, getModelContextWindow } from './decoder.ts';
import type { TelemetryRuntimeContext } from './sync.ts';
import { collectDescendantConvIds, readConversationStepStats, syncSingleDbFile } from './sync.ts';

export interface SessionFallbackUsage {
  model?: string;
  requestCount?: number;
  inputTokens?: number;
  cacheReadTokens?: number;
  outputTokens?: number;
}

export interface SessionSummaryOptions {
  detailed?: boolean;
}

export interface SessionSubagentSummary {
  count: number;
  totalTokens: number;
  combinedTotalTokens: number;
  requestCount: number;
  toolCallCount: number;
  cacheHitPercent: number | null;
  costUsd: number;
  combinedCostUsd: number;
}

export interface SessionSpeedSample {
  tps: number;
  outputTokens: number;
  ttftMs: number | null;
  streamingMs: number | null;
  isStreaming: boolean;
}

export interface SessionSummary {
  conversationId: string;
  modelName: string;
  requestCount: number;
  turnCount?: number | null;
  stepCount?: number | null;
  toolCallCount?: number | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  cacheHitPercent: number | null;
  avgTps: number | null;
  peakTps?: number | null;
  latestTps: number | null;
  recentAvgTps?: number | null;
  latestOutputTokens?: number;
  latestTtftMs?: number | null;
  latestIsStreaming?: boolean;
  avgTtftMs: number | null;
  modelDurationMs?: number;
  toolDurationMs?: number;
  costUsd: number | null;
  cacheDrops: number;
  contextUsed: number;
  contextWindow: number;
  contextPercent: number;
  contextBreakdown?: DecodedContextWindow;
  recentTps: number[];
  recentSamples?: SessionSpeedSample[];
  subagents?: SessionSubagentSummary | null;
}

export function getSessionSummary(
  ctx: TelemetryRuntimeContext,
  conversationId: string,
  fallback: SessionFallbackUsage | null = null,
  opts: SessionSummaryOptions = {}
): SessionSummary | null {
  const store = ctx.ensureOpen();
  const activeRates = ctx.refreshRatesIfNeeded();
  const nowMs = Date.now();
  const detailed = Boolean(opts?.detailed);

  if (store && conversationId) {
    const desktopDb = join(ctx.conversationsDir, `${conversationId}.db`);
    if (existsSync(desktopDb)) syncSingleDbFile(ctx, desktopDb, 'desktop', nowMs);

    const agg = store.prepare(`
      SELECT
        COUNT(*) AS requestCount,
        COALESCE(SUM(input_tokens), 0) AS inputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
        COALESCE(SUM(output_tokens), 0) AS outputTokens,
        COALESCE(SUM(thinking_tokens), 0) AS thinkingTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd,
        SUM(CASE WHEN cost_usd IS NOT NULL THEN 1 ELSE 0 END) AS pricedCount,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms >= 400 THEN output_tokens ELSE 0 END) AS timedOut,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms >= 400 THEN streaming_ms ELSE 0 END) AS timedMs,
        MAX(CASE WHEN tps IS NOT NULL AND tps > 0 AND tps <= 600 AND streaming_ms >= 400 AND output_tokens >= 20 THEN tps ELSE NULL END) AS peakTps,
        COALESCE(SUM(CASE WHEN ttft_ms IS NOT NULL AND ttft_ms > 0 THEN ttft_ms ELSE 0 END), 0) AS sumTtftMs,
        COALESCE(SUM(CASE WHEN streaming_ms IS NOT NULL AND streaming_ms > 0 THEN streaming_ms ELSE 0 END), 0) AS sumStreamingMs,
        AVG(ttft_ms) AS avgTtftMs,
        SUM(cache_drop) AS cacheDrops
      FROM requests
      WHERE conversation_id = ?
    `).get(conversationId);

    if (agg && Number(agg.requestCount) > 0) {
      const latest = store.prepare(`
        SELECT model, role, input_tokens, cache_read_tokens, output_tokens, ttft_ms, streaming_ms, tps
        FROM requests
        WHERE conversation_id = ?
        ORDER BY idx DESC
        LIMIT 1
      `).get(conversationId);
      const recentRows = store.prepare(`
        SELECT tps, output_tokens, ttft_ms, streaming_ms FROM requests
        WHERE conversation_id = ? AND tps IS NOT NULL AND tps > 0 AND tps <= 600 AND streaming_ms >= 400 AND output_tokens >= 20
        ORDER BY idx DESC
        LIMIT 14
      `).all(conversationId).reverse();

      const recentTps = recentRows.map(r => Number(Number(r.tps).toFixed(1)));
      const recentSamples: SessionSpeedSample[] = recentRows.map(r => ({
        tps: Number(Number(r.tps).toFixed(1)),
        outputTokens: Number(r.output_tokens || 0),
        ttftMs: r.ttft_ms != null ? Math.round(Number(r.ttft_ms)) : null,
        streamingMs: r.streaming_ms != null ? Math.round(Number(r.streaming_ms)) : null,
        isStreaming: Number(r.streaming_ms || 0) > 0
      }));
      const recentAvgTps = recentTps.length > 0
        ? Number((recentTps.reduce((a, b) => a + b, 0) / recentTps.length).toFixed(1))
        : null;

      const totalIn = Number(agg.inputTokens) + Number(agg.cacheReadTokens);
      const totalTokens = totalIn + Number(agg.outputTokens);
      const latestContext = Number(latest?.input_tokens || 0) + Number(latest?.cache_read_tokens || 0);
      const contextWindow = getModelContextWindow(String(latest?.model || ''), String(latest?.role || ''), activeRates);
      const costUsd = Number(agg.pricedCount) > 0 ? Number(Number(agg.costUsd).toFixed(4)) : null;

      const stepStats = existsSync(desktopDb) ? readConversationStepStats(ctx, desktopDb, nowMs, contextWindow) : null;
      const reqModelDur = Number(agg.sumTtftMs || 0) + Number(agg.sumStreamingMs || 0);
      const modelDurationMs = reqModelDur > 0 ? reqModelDur : (stepStats?.modelStepDurationMs || 0);
      const toolDurationMs = stepStats?.toolDurationMs || 0;

      let compactions = 0;
      if (detailed) {
        try {
          const seq = store.prepare('SELECT (input_tokens + cache_read_tokens) AS tot FROM requests WHERE conversation_id = ? ORDER BY idx ASC').all(conversationId);
          let prevTot = 0;
          for (const r of seq) {
            const curTot = Number(r.tot) || 0;
            if (prevTot > 0 && curTot > 0 && curTot < prevTot * 0.72 && (prevTot - curTot) > 30_000) compactions += 1;
            if (curTot > 0) prevTot = curTot;
          }
        } catch {}
      }

      const ctxBreakdown: DecodedContextWindow = stepStats?.contextWindow
        ? { ...stepStats.contextWindow, compactions }
        : {
            usedTokens: latestContext,
            maxTokens: contextWindow || null,
            usedPercent: contextWindow > 0 ? Math.min(100, Number(((latestContext / contextWindow) * 100).toFixed(1))) : null,
            freeTokens: contextWindow > 0 ? Math.max(0, contextWindow - latestContext) : null,
            freePercent: contextWindow > 0 ? Number((Math.max(0, contextWindow - latestContext) / contextWindow * 100).toFixed(1)) : null,
            cacheReadTokens: Number(latest?.cache_read_tokens || 0),
            inputTokens: Number(latest?.input_tokens || 0),
            compactions,
            categories: [
              ...(latestContext > 0 ? [{ key: 'input', label: 'Input Context', tokens: latestContext, percent: contextWindow > 0 ? Number(((latestContext / contextWindow) * 100).toFixed(1)) : null, tone: 'active' as const }] : []),
              ...(contextWindow > 0 ? [{ key: 'free', label: 'Free Space', tokens: Math.max(0, contextWindow - latestContext), percent: Number((Math.max(0, contextWindow - latestContext) / contextWindow * 100).toFixed(1)), tone: 'free' as const }] : [])
            ]
          };

      let subagents: SessionSubagentSummary | null = null;
      if (detailed) {
        const descIds = collectDescendantConvIds(ctx.appDataDir, conversationId, nowMs);
        if (descIds.length > 0) {
          let syncedSub = 0;
          for (const subId of descIds) {
            if (syncedSub >= 12) break;
            const subDb = join(ctx.conversationsDir, `${subId}.db`);
            if (existsSync(subDb)) {
              syncSingleDbFile(ctx, subDb, 'desktop', nowMs);
              syncedSub += 1;
            }
          }
          const placeholders = descIds.map(() => '?').join(',');
          const subAgg = store.prepare(`
            SELECT
              COUNT(*) AS requestCount,
              COALESCE(SUM(input_tokens), 0) AS inputTokens,
              COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
              COALESCE(SUM(output_tokens), 0) AS outputTokens,
              COALESCE(SUM(cost_usd), 0) AS costUsd,
              SUM(CASE WHEN cost_usd IS NOT NULL THEN 1 ELSE 0 END) AS pricedCount
            FROM requests
            WHERE conversation_id IN (${placeholders})
          `).get(...descIds);

          let subToolCalls = 0;
          for (const subId of descIds.slice(0, 48)) {
            const subDb = join(ctx.conversationsDir, `${subId}.db`);
            if (existsSync(subDb)) {
              const st = readConversationStepStats(ctx, subDb, nowMs);
              if (st) subToolCalls += st.toolCallCount || 0;
            }
          }
          const subIn = Number(subAgg?.inputTokens || 0) + Number(subAgg?.cacheReadTokens || 0);
          const subTotalTokens = subIn + Number(subAgg?.outputTokens || 0);
          const subCostUsd = Number(subAgg?.pricedCount || 0) > 0 ? Number(Number(subAgg?.costUsd).toFixed(4)) : 0;
          subagents = {
            count: descIds.length,
            totalTokens: subTotalTokens,
            combinedTotalTokens: totalTokens + subTotalTokens,
            requestCount: Number(subAgg?.requestCount || 0),
            toolCallCount: subToolCalls,
            cacheHitPercent: subIn > 0 ? Number(((Number(subAgg?.cacheReadTokens) / subIn) * 100).toFixed(1)) : null,
            costUsd: subCostUsd,
            combinedCostUsd: Number(((costUsd || 0) + subCostUsd).toFixed(4))
          };
        }
      }

      const rawLatestTps = latest?.tps !== null && latest?.tps !== undefined ? Number(latest.tps) : null;
      const latestIsClean = rawLatestTps !== null && rawLatestTps > 0 && rawLatestTps <= 600
        && Number(latest?.streaming_ms || 0) >= 400 && Number(latest?.output_tokens || 0) >= 20;
      const latestTpsVal = latestIsClean
        ? Number(rawLatestTps.toFixed(1))
        : (recentTps.length ? recentTps[recentTps.length - 1] : (rawLatestTps && rawLatestTps <= 600 ? Number(rawLatestTps.toFixed(1)) : null));

      return {
        conversationId,
        modelName: String(latest?.model || fallback?.model || ''),
        requestCount: Number(agg.requestCount),
        turnCount: stepStats?.turnCount ?? null,
        stepCount: stepStats?.stepCount ?? null,
        toolCallCount: stepStats?.toolCallCount ?? null,
        inputTokens: Number(agg.inputTokens),
        cacheReadTokens: Number(agg.cacheReadTokens),
        outputTokens: Number(agg.outputTokens),
        thinkingTokens: Number(agg.thinkingTokens),
        totalTokens,
        cacheHitPercent: totalIn > 0 ? Number(((Number(agg.cacheReadTokens) / totalIn) * 100).toFixed(1)) : null,
        avgTps: Number(agg.timedMs) > 0 ? Number(((Number(agg.timedOut) * 1000) / Number(agg.timedMs)).toFixed(1)) : null,
        peakTps: agg.peakTps !== null && agg.peakTps !== undefined ? Number(Number(agg.peakTps).toFixed(1)) : null,
        latestTps: latestTpsVal,
        recentAvgTps,
        latestOutputTokens: Number(latest?.output_tokens || 0),
        latestTtftMs: latest?.ttft_ms != null ? Math.round(Number(latest.ttft_ms)) : null,
        latestIsStreaming: Number(latest?.streaming_ms || 0) > 0,
        avgTtftMs: agg.avgTtftMs !== null && agg.avgTtftMs !== undefined ? Math.round(Number(agg.avgTtftMs)) : null,
        modelDurationMs,
        toolDurationMs,
        costUsd,
        cacheDrops: Number(agg.cacheDrops) || 0,
        contextUsed: ctxBreakdown.usedTokens ?? latestContext,
        contextWindow: ctxBreakdown.maxTokens || contextWindow,
        contextPercent: ctxBreakdown.usedPercent ?? (contextWindow > 0 ? Math.min(100, Number(((latestContext / contextWindow) * 100).toFixed(1))) : 0),
        contextBreakdown: ctxBreakdown,
        recentTps,
        recentSamples,
        subagents
      };
    }
  }

  if (fallback && (fallback.inputTokens || fallback.cacheReadTokens || fallback.outputTokens)) {
    const totalIn = (fallback.inputTokens || 0) + (fallback.cacheReadTokens || 0);
    const totalTokens = totalIn + (fallback.outputTokens || 0);
    const costUsd = estimateUsageCostUsd({
      model: fallback.model || '',
      inputTokens: fallback.inputTokens || 0,
      cacheReadTokens: fallback.cacheReadTokens || 0,
      outputTokens: fallback.outputTokens || 0
    }, activeRates);
    return {
      conversationId,
      modelName: fallback.model || '',
      requestCount: fallback.requestCount || 0,
      inputTokens: fallback.inputTokens || 0,
      cacheReadTokens: fallback.cacheReadTokens || 0,
      outputTokens: fallback.outputTokens || 0,
      thinkingTokens: 0,
      totalTokens,
      cacheHitPercent: totalIn > 0 ? Number((((fallback.cacheReadTokens || 0) / totalIn) * 100).toFixed(1)) : null,
      avgTps: null,
      latestTps: null,
      avgTtftMs: null,
      costUsd: costUsd !== null ? Number(costUsd.toFixed(4)) : null,
      cacheDrops: 0,
      contextUsed: 0,
      contextWindow: getModelContextWindow(fallback.model || '', '', activeRates),
      contextPercent: 0,
      recentTps: []
    };
  }

  return null;
}

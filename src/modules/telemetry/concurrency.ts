import type { SqlFilter, SqliteDb } from './sqlite.ts';

export interface RealtimeConcurrencyMetrics {
  rpm1m: number;
  rpm5mAvg: number;
  activeNow: number;
  peakConcurrency1m: number;
  peakRpm: number;
  peakConcurrency: number;
}

interface IntervalRow {
  ts_ms?: unknown;
  ttft_ms?: unknown;
  streaming_ms?: unknown;
}

function toSpan(r: IntervalRow): [number, number] {
  const start = Number(r.ts_ms) || 0;
  const ttft = Math.max(0, Number(r.ttft_ms) || 0);
  const stream = Math.max(0, Number(r.streaming_ms) || 0);
  const dur = Math.max(1500, Math.min(300_000, ttft + stream || 2500));
  return [start, start + dur];
}

export function sweepMaxConcurrency(intervals: Array<[number, number]>, winStart = 0, winEnd = Number.MAX_SAFE_INTEGER): number {
  const events: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    if (e < winStart || s > winEnd) continue;
    events.push([Math.max(s, winStart), 1]);
    events.push([Math.min(e, winEnd), -1]);
  }
  events.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  let cur = 0;
  let peak = 0;
  for (const [, delta] of events) {
    cur += delta;
    if (cur > peak) peak = cur;
  }
  return peak;
}

export function computeConcurrencyMetrics(
  store: SqliteDb,
  nowMs: number,
  tf: SqlFilter,
  acctFilter: SqlFilter,
  liveRunningCount = 0
): RealtimeConcurrencyMetrics {
  const cut1m = nowMs - 60_000;
  const cut5m = nowMs - 300_000;
  const recentRows = store.prepare(`
    SELECT ts_ms, ttft_ms, streaming_ms
    FROM requests
    WHERE is_duplicate = 0 AND ts_ms >= ?${acctFilter.sql}
  `).all(cut5m, ...acctFilter.params) as IntervalRow[];

  let rpm1m = 0;
  let sqlActiveNow = 0;
  const recentSpans: Array<[number, number]> = [];
  for (const r of recentRows) {
    const [s, e] = toSpan(r);
    if (s >= cut1m) rpm1m += 1;
    if (s <= nowMs && e >= nowMs - 3000) sqlActiveNow += 1;
    if (e >= cut1m && s <= nowMs) recentSpans.push([s, e]);
  }
  const activeNow = Math.max(sqlActiveNow, Math.max(0, Math.round(Number(liveRunningCount) || 0)));
  const peakConcurrency1m = Math.max(
    rpm1m > 0 ? 1 : 0,
    activeNow,
    sweepMaxConcurrency(recentSpans, cut1m, nowMs)
  );
  const rpm5mAvg = Number((recentRows.length / 5).toFixed(1));

  const topMins = store.prepare(`
    SELECT CAST(ts_ms / 60000 AS INTEGER) AS m, COUNT(*) AS cnt
    FROM requests
    WHERE is_duplicate = 0 AND ${tf.sql}${acctFilter.sql}
    GROUP BY m
    ORDER BY cnt DESC
    LIMIT 3
  `).all(...tf.params, ...acctFilter.params);

  const peakRpm = topMins.length > 0 ? Number(topMins[0].cnt || 0) : 0;
  let peakConcurrency = peakConcurrency1m;
  for (const row of topMins) {
    const minStart = Number(row.m || 0) * 60_000;
    const minEnd = minStart + 60_000;
    const rows = store.prepare(`
      SELECT ts_ms, ttft_ms, streaming_ms
      FROM requests
      WHERE is_duplicate = 0 AND ts_ms >= ? AND ts_ms <= ?${acctFilter.sql}
    `).all(minStart - 60_000, minEnd, ...acctFilter.params) as IntervalRow[];
    const p = sweepMaxConcurrency(rows.map(toSpan), minStart, minEnd);
    if (p > peakConcurrency) peakConcurrency = p;
  }

  return {
    rpm1m,
    rpm5mAvg,
    activeNow,
    peakConcurrency1m,
    peakRpm: Math.max(peakRpm, rpm1m),
    peakConcurrency: Math.max(peakConcurrency, peakRpm > 0 ? 1 : 0)
  };
}

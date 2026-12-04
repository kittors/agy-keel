import { existsSync } from 'node:fs';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.ts';
import type { DecodedContextWindow } from './decoder.ts';
import { decodeContextWindowFromGenRow, decodeStepTimings } from './decoder.ts';
import type { SqliteDb } from './sqlite.ts';
import { DatabaseSync, fileStamp } from './sqlite.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export interface ConversationStepStats {
  turnCount: number;
  stepCount: number;
  toolCallCount: number;
  toolDurationMs: number;
  modelStepDurationMs: number;
  contextWindow: DecodedContextWindow | null;
}

export interface StepStatsCacheEntry {
  stamp: string;
  ts: number;
  stats: ConversationStepStats;
}

export function readConversationStepStats(
  ctx: TelemetryRuntimeContext,
  filePath: string,
  nowMs = Date.now(),
  fallbackWindow = 0
): ConversationStepStats | null {
  if (!DatabaseSync || !filePath || !existsSync(filePath)) return null;
  const stamp = fileStamp(filePath);
  const cached = ctx.stepStatsCache.get(filePath);
  if (cached && (cached.stamp === stamp || nowMs - cached.ts < 5000)) {
    ctx.stepStatsCache.delete(filePath);
    ctx.stepStatsCache.set(filePath, cached);
    return cached.stats;
  }
  let srcDb: SqliteDb | null = null;
  try {
    srcDb = new DatabaseSync(filePath, { readOnly: true });
    srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=150; PRAGMA cache_size=-256; PRAGMA mmap_size=0;');
    const cntRows = srcDb.prepare('SELECT step_type, COUNT(*) AS n FROM steps GROUP BY step_type').all();
    let stepCount = 0;
    let turnCount = 0;
    let toolCallCount = 0;
    for (const r of cntRows) {
      const n = Number(r.n) || 0;
      const st = Number(r.step_type) || 0;
      stepCount += n;
      if (st === 14) turnCount += n;
      else if (st === 132) toolCallCount += n;
    }
    let toolDurationMs = 0;
    let modelStepDurationMs = 0;
    try {
      const metaStmt = srcDb.prepare('SELECT step_type, metadata FROM steps WHERE step_type IN (15, 132) AND metadata IS NOT NULL');
      for (const r of metaStmt.iterate()) {
        const tm = decodeStepTimings(r.metadata as Uint8Array | null);
        if (!tm) continue;
        const start = tm.startedMs || tm.createdMs || 0;
        const end = tm.completedMs || tm.finishedMs || 0;
        if (start > 0 && end >= start) {
          const dur = Math.min(30 * 60_000, end - start);
          if (Number(r.step_type) === 132) toolDurationMs += dur;
          else if (Number(r.step_type) === 15) modelStepDurationMs += dur;
        }
      }
    } catch {}
    let contextWindow: DecodedContextWindow | null = null;
    try {
      const latestRows = srcDb.prepare('SELECT data FROM gen_metadata ORDER BY idx DESC LIMIT 3').all();
      for (const lr of latestRows) {
        const cw = decodeContextWindowFromGenRow(lr.data as Uint8Array | null, fallbackWindow);
        if (cw && cw.usedTokens > 0) {
          contextWindow = cw;
          if (cw.categories.some(c => c.key !== 'input' && c.key !== 'free')) break;
        }
      }
    } catch {}
    const stats: ConversationStepStats = {
      turnCount: Math.max(turnCount, stepCount > 0 ? 1 : 0),
      stepCount,
      toolCallCount,
      toolDurationMs,
      modelStepDurationMs,
      contextWindow
    };
    ctx.stepStatsCache.delete(filePath);
    ctx.stepStatsCache.set(filePath, { stamp, ts: nowMs, stats });
    while (ctx.stepStatsCache.size > 24) {
      const firstKey = ctx.stepStatsCache.keys().next().value;
      if (firstKey !== undefined) ctx.stepStatsCache.delete(firstKey);
    }
    return stats;
  } catch {
    return cached?.stats || null;
  } finally {
    try { srcDb?.exec('PRAGMA shrink_memory;'); } catch {}
    try { srcDb?.close(); } catch {}
  }
}

export function readConversationToolCallCount(filePath: string): number {
  if (!DatabaseSync || !filePath || !existsSync(filePath)) return 0;
  let srcDb: SqliteDb | null = null;
  try {
    srcDb = new DatabaseSync(filePath, { readOnly: true });
    srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=100; PRAGMA cache_size=-64; PRAGMA mmap_size=0;');
    const row = srcDb.prepare('SELECT COUNT(*) AS n FROM steps WHERE step_type = 132').get();
    return Number(row?.n) || 0;
  } catch {
    return 0;
  } finally {
    try { srcDb?.exec('PRAGMA shrink_memory;'); } catch {}
    try { srcDb?.close(); } catch {}
  }
}

export function collectDescendantConvIds(appDataDir: string, rootId: string, nowMs = Date.now()): string[] {
  const idx = readConversationSummaryIndex(appDataDir, nowMs, 500);
  if (!idx || !idx.size) return [];
  const byParent = new Map<string, string[]>();
  for (const rec of idx.values()) {
    if (!rec.parentId) continue;
    const list = byParent.get(rec.parentId);
    if (list) list.push(rec.id);
    else byParent.set(rec.parentId, [rec.id]);
  }
  const out: string[] = [];
  const seen = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  while (queue.length > 0 && out.length < 160) {
    const cur = queue.shift()!;
    for (const ch of byParent.get(cur) || []) {
      if (seen.has(ch)) continue;
      seen.add(ch);
      out.push(ch);
      queue.push(ch);
    }
  }
  return out;
}

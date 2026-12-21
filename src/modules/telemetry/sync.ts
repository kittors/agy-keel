import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ExternalConversationDir } from '../../core/paths.ts';
import type { AccountDirectory } from './accounts.ts';
import { resolveAccountAt } from './accounts.ts';
import type { DecodedGenerationRow, ModelPricingRate } from './decoder.ts';
import {
  decodeGenerationRow,
  decodeStepMetaStartedMs,
  decodeStepTimings,
  estimateUsageCostUsd
} from './decoder.ts';
import type { SqliteDb, SqlParam } from './sqlite.ts';
import { buildRequestSig, DatabaseSync, fileStamp, reconcileRequestDuplicates, toDayKey } from './sqlite.ts';
import type { StepStatsCacheEntry } from './step-stats.ts';

export type { ConversationStepStats, StepStatsCacheEntry } from './step-stats.ts';
export { collectDescendantConvIds, readConversationStepStats, readConversationToolCallCount } from './step-stats.ts';

export interface TelemetryRuntimeContext {
  ensureOpen(): SqliteDb | null;
  refreshRatesIfNeeded(nowMs?: number): ModelPricingRate[];
  refreshAccountDirIfNeeded(nowMs?: number): AccountDirectory;
  conversationsDir: string;
  cliConversationsDir: string;
  getExtraConversationDirs?: () => ExternalConversationDir[];
  appDataDir: string;
  stepStatsCache: Map<string, StepStatsCacheEntry>;
  getLastSyncMs(): number;
  setLastSyncMs(ms: number): void;
}

export interface SyncAllResult {
  scanned: number;
  inserted: number;
  total: number;
  remaining: number;
  available: boolean;
}

export interface WaitingStepInfo {
  idx: number;
  startedAtMs: number | null;
}

function readStepEdgeTimestamps(srcDb: SqliteDb): { minMs: number; maxMs: number } | null {
  let minMs = 0;
  let maxMs = 0;
  const pickBest = (blob: unknown): number => {
    const tm = decodeStepTimings(blob as Uint8Array | null);
    if (!tm) return 0;
    const best = tm.createdMs || tm.startedMs || tm.completedMs || tm.finishedMs || tm.viewableMs || 0;
    return best > 1e12 ? best : 0;
  };
  try {
    for (const r of srcDb.prepare('SELECT metadata FROM steps WHERE metadata IS NOT NULL ORDER BY idx ASC LIMIT 4').all()) {
      const t = pickBest(r.metadata);
      if (t > 0 && (!minMs || t < minMs)) minMs = t;
    }
    for (const r of srcDb.prepare('SELECT metadata FROM steps WHERE metadata IS NOT NULL ORDER BY idx DESC LIMIT 4').all()) {
      const t = pickBest(r.metadata);
      if (t > 0 && t > maxMs) maxMs = t;
    }
  } catch {}
  if (minMs > 0 || maxMs > 0) {
    const lo = minMs || maxMs;
    const hi = maxMs >= lo ? maxMs : lo;
    return { minMs: lo, maxMs: hi };
  }
  return null;
}

export function syncSingleDbFile(
  ctx: TelemetryRuntimeContext,
  filePath: string,
  source: string,
  nowMs = Date.now(),
  touchedSigs?: Set<string>
): number {
  const store = ctx.ensureOpen();
  if (!store || !DatabaseSync || !existsSync(filePath)) return 0;

  const convId = basename(filePath, '.db');
  const stamp = fileStamp(filePath);
  const cursor = store.prepare('SELECT stamp, last_idx FROM file_cursors WHERE file_path = ?').get(filePath);
  if (cursor && cursor.stamp === stamp) return 0;

  let lastIdx = Number.isInteger(cursor?.last_idx) ? Number(cursor?.last_idx) : -1;
  let srcDb: SqliteDb | null = null;
  let inserted = 0;

  try {
    srcDb = new DatabaseSync(filePath, { readOnly: true });
    srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=50; PRAGMA cache_size=-256; PRAGMA mmap_size=0;');

    if (lastIdx >= 0) {
      const meta = srcDb.prepare('SELECT MAX(idx) AS maxIdx FROM gen_metadata').get();
      const maxIdx = meta?.maxIdx === null || meta?.maxIdx === undefined ? -1 : Number(meta.maxIdx);
      if (maxIdx < lastIdx) lastIdx = -1;
    }

    const decodedList: Array<{ rowIdx: number; g: DecodedGenerationRow; tsMs: number | null }> = [];
    const neededStepIds = new Set<number>();
    const srcStmt = srcDb.prepare('SELECT idx, data FROM gen_metadata WHERE idx > ? ORDER BY idx');
    for (const row of srcStmt.iterate(lastIdx)) {
      const rowIdx = Number(row.idx);
      if (Number.isFinite(rowIdx) && rowIdx > lastIdx) lastIdx = rowIdx;
      let g: DecodedGenerationRow;
      try {
        g = decodeGenerationRow(row.data as Uint8Array);
      } catch {
        continue;
      }
      if (!g.createdMs && Array.isArray(g.stepIndices) && g.stepIndices.length) {
        for (const si of g.stepIndices) {
          if (Number.isInteger(si)) neededStepIds.add(si);
        }
      }
      decodedList.push({ rowIdx, g, tsMs: g.createdMs });
    }

    if (decodedList.length === 0) {
      store.prepare(`
        INSERT OR REPLACE INTO file_cursors (file_path, source, conversation_id, stamp, last_idx, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(filePath, source, convId, stamp, lastIdx, nowMs);
      return 0;
    }

    if (neededStepIds.size > 0) {
      const stepTimeMap = new Map<number, number>();
      const idList = [...neededStepIds];
      try {
        for (let off = 0; off < idList.length; off += 180) {
          const batch = idList.slice(off, off + 180);
          const ph = batch.map(() => '?').join(',');
          const stStmt = srcDb.prepare(`SELECT idx, metadata FROM steps WHERE idx IN (${ph})`);
          for (const sRow of stStmt.iterate(...batch)) {
            const tm = decodeStepTimings(sRow.metadata as Uint8Array | null);
            if (!tm) continue;
            const best = tm.createdMs || tm.startedMs || tm.completedMs || tm.finishedMs || tm.viewableMs;
            if (best && best > 1e12) stepTimeMap.set(Number(sRow.idx), best);
          }
        }
      } catch {}
      if (stepTimeMap.size > 0) {
        for (const item of decodedList) {
          if (item.tsMs || !Array.isArray(item.g.stepIndices)) continue;
          for (const si of item.g.stepIndices) {
            const stMs = stepTimeMap.get(si);
            if (stMs) { item.tsMs = stMs; break; }
          }
        }
      }
    }

    const prevRow = store.prepare(
      'SELECT ts_ms, cache_read_tokens FROM requests WHERE conversation_id = ? ORDER BY idx DESC LIMIT 1'
    ).get(convId);
    let prevTs = Number(prevRow?.ts_ms) || 0;
    let prevCache = Number(prevRow?.cache_read_tokens) || 0;

    const fStat = statSync(filePath);
    const stepEdges = readStepEdgeTimestamps(srcDb);
    const fileMtimeMs = stepEdges ? stepEdges.maxMs : (fStat.mtimeMs || nowMs);
    const fileBirthMs = stepEdges
      ? stepEdges.minMs
      : ((fStat.birthtimeMs && fStat.birthtimeMs > 1e12 && fStat.birthtimeMs <= fileMtimeMs)
        ? fStat.birthtimeMs
        : Math.max(0, fileMtimeMs - 600_000));

    const activeRates = ctx.refreshRatesIfNeeded(nowMs);
    const { timeline: acctTimeline } = ctx.refreshAccountDirIfNeeded(nowMs);

    if (decodedList.length > 0) {
      const knownAnchors: Array<{ i: number; ts: number }> = [];
      for (let i = 0; i < decodedList.length; i++) {
        const ts = decodedList[i].tsMs;
        if (ts) knownAnchors.push({ i, ts });
      }
      for (let i = 0; i < decodedList.length; i++) {
        if (decodedList[i].tsMs) continue;
        if (knownAnchors.length > 0) {
          let prevA: { i: number; ts: number } | null = null;
          let nextA: { i: number; ts: number } | null = null;
          for (const a of knownAnchors) {
            if (a.i < i) prevA = a;
            else if (a.i > i && !nextA) { nextA = a; break; }
          }
          if (prevA && nextA) {
            const frac = (i - prevA.i) / Math.max(1, nextA.i - prevA.i);
            decodedList[i].tsMs = Math.round(prevA.ts + (nextA.ts - prevA.ts) * frac);
          } else if (prevA) {
            decodedList[i].tsMs = prevA.ts + (i - prevA.i) * 15_000;
          } else if (nextA) {
            decodedList[i].tsMs = Math.max(1e12, nextA.ts - (nextA.i - i) * 15_000);
          }
        } else {
          const frac = decodedList.length === 1 ? 1 : (i / (decodedList.length - 1));
          decodedList[i].tsMs = Math.round(fileBirthMs + (fileMtimeMs - fileBirthMs) * frac);
        }
      }
    }

    const insertStmt = store.prepare(`
      INSERT OR REPLACE INTO requests (
        id, conversation_id, source, idx, ts_ms, day, model, role,
        account_email, error_msg, retries,
        input_tokens, cache_read_tokens, output_tokens, thinking_tokens,
        ttft_ms, streaming_ms, tps, cost_usd, cache_drop, sig, is_duplicate
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        COALESCE(NULLIF(?, ''), COALESCE((SELECT account_email FROM requests WHERE id = ?), '')),
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `);

    const existingDupSigs = new Set<string>();
    const newSigs = [...new Set(decodedList.map(it => buildRequestSig(
      it.g.modelName || 'Unknown',
      it.rowIdx,
      Math.round(it.tsMs || fileMtimeMs),
      it.g.inputTokens,
      it.g.cacheReadTokens,
      it.g.outputTokens,
      it.g.ttftMs,
      it.g.streamingMs
    )).filter(Boolean))];
    for (let off = 0; off < newSigs.length; off += 120) {
      const batch = newSigs.slice(off, off + 120);
      const ph = batch.map(() => '?').join(',');
      const hits = store.prepare(
        `SELECT DISTINCT sig FROM requests WHERE sig IN (${ph}) AND conversation_id != ? AND is_duplicate = 0`
      ).all(...batch, convId);
      for (const h of hits) {
        if (typeof h.sig === 'string' && h.sig) existingDupSigs.add(h.sig);
      }
    }

    const rowsToWrite: SqlParam[][] = [];
    for (const item of decodedList) {
      const { rowIdx, g } = item;
      const tsMs = Math.round(item.tsMs || fileMtimeMs);
      const totalIn = g.inputTokens + g.cacheReadTokens;
      const hitRate = totalIn > 0 ? g.cacheReadTokens / totalIn : 1;
      const isShortGap = prevTs > 0 && tsMs >= prevTs && (tsMs - prevTs) <= 5 * 60_000;
      const cacheDrop = isShortGap && prevCache >= 10_000 && totalIn >= 10_000 && hitRate < 0.15 ? 1 : 0;

      const ci = { role: g.role, inputTokens: g.inputTokens, cacheReadTokens: g.cacheReadTokens, outputTokens: g.outputTokens };
      const costUsd = estimateUsageCostUsd({ ...ci, model: g.modelName }, activeRates) ?? (g.rawModelSlug ? estimateUsageCostUsd({ ...ci, model: g.rawModelSlug }, activeRates) : null);

      const accountEmail = resolveAccountAt(acctTimeline, tsMs);
      const rowId = `${source}:${convId}:${rowIdx}`;
      const modelName = g.modelName || 'Unknown';
      const sig = buildRequestSig(modelName, rowIdx, tsMs, g.inputTokens, g.cacheReadTokens, g.outputTokens, g.ttftMs, g.streamingMs);
      if (sig && touchedSigs) touchedSigs.add(sig);
      const isDup = sig && existingDupSigs.has(sig) ? 1 : 0;
      rowsToWrite.push([
        rowId,
        convId,
        source,
        rowIdx,
        tsMs,
        toDayKey(tsMs),
        modelName,
        g.role || '',
        accountEmail,
        rowId,
        g.error || '',
        g.retries || 0,
        g.inputTokens,
        g.cacheReadTokens,
        g.outputTokens,
        g.thinkingTokens,
        g.ttftMs,
        g.streamingMs,
        g.tps,
        costUsd,
        cacheDrop,
        sig,
        isDup
      ]);

      prevTs = tsMs;
      prevCache = g.cacheReadTokens;
    }

    store.exec('BEGIN');
    try {
      for (const args of rowsToWrite) {
        insertStmt.run(...args);
        inserted++;
      }
      store.prepare(`
        INSERT OR REPLACE INTO file_cursors (file_path, source, conversation_id, stamp, last_idx, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(filePath, source, convId, stamp, lastIdx, nowMs);
      store.exec('COMMIT');
    } catch (err) {
      try { store.exec('ROLLBACK'); } catch {}
      throw err;
    }
  } catch {
    return 0;
  } finally {
    try { srcDb?.exec('PRAGMA shrink_memory;'); } catch {}
    try { srcDb?.close(); } catch {}
  }

  return inserted;
}

export function listCandidateDbFiles(
  conversationsDir: string,
  cliConversationsDir: string,
  extraDirs: readonly ExternalConversationDir[] = []
): Array<{ full: string; source: string; mtimeMs: number }> {
  const candidates: Array<{ full: string; source: string; mtimeMs: number }> = [];
  const collectDir = (dir: string, source: string): void => {
    if (!dir || !existsSync(dir)) return;
    try {
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.db')) continue;
        const full = join(dir, name);
        try {
          const st = statSync(full);
          if (!st.isFile()) continue;
          let latestMtime = st.mtimeMs;
          try {
            const walSt = statSync(`${full}-wal`);
            if (walSt.isFile() && walSt.mtimeMs > latestMtime) latestMtime = walSt.mtimeMs;
          } catch {}
          candidates.push({ full, source, mtimeMs: latestMtime });
        } catch {}
      }
    } catch {}
  };
  collectDir(conversationsDir, 'desktop');
  collectDir(cliConversationsDir, 'cli');
  for (const ext of extraDirs) collectDir(ext.dir, ext.source);
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return candidates;
}

let lastWalCheckpointAtMs = 0;

export function syncAll(
  ctx: TelemetryRuntimeContext,
  { maxFilesPerScan = 300, offset = 0, nowMs = Date.now() } = {}
): SyncAllResult {
  const store = ctx.ensureOpen();
  if (!store) return { scanned: 0, inserted: 0, total: 0, remaining: 0, available: false };
  const extraDirs = ctx.getExtraConversationDirs ? ctx.getExtraConversationDirs() : [];
  const candidates = listCandidateDbFiles(ctx.conversationsDir, ctx.cliConversationsDir, extraDirs);
  const slice = candidates.slice(offset, offset + maxFilesPerScan);
  let scanned = 0;
  let inserted = 0;
  const touchedSigs = new Set<string>();
  for (const c of slice) {
    scanned++;
    inserted += syncSingleDbFile(ctx, c.full, c.source, nowMs, touchedSigs);
  }
  if (touchedSigs.size > 0) reconcileRequestDuplicates(store, touchedSigs);
  if (inserted >= 200 || (inserted > 0 && nowMs - lastWalCheckpointAtMs >= 5 * 60_000)) {
    lastWalCheckpointAtMs = nowMs;
    try { store.exec('PRAGMA wal_checkpoint(PASSIVE);'); } catch {}
  }
  try { store.exec('PRAGMA shrink_memory;'); } catch {}
  ctx.setLastSyncMs(nowMs);
  const remaining = Math.max(0, candidates.length - (offset + slice.length));
  return { scanned, inserted, total: candidates.length, remaining, available: true };
}

export function getWaitingStep(conversationsDir: string, conversationId: string): WaitingStepInfo | null {
  if (!DatabaseSync || !conversationId || !conversationsDir) return null;
  const dbPath = join(conversationsDir, `${conversationId}.db`);
  if (!existsSync(dbPath)) return null;
  let srcDb: SqliteDb | null = null;
  try {
    srcDb = new DatabaseSync(dbPath, { readOnly: true });
    srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=150; PRAGMA cache_size=-128; PRAGMA mmap_size=0;');
    const recent = srcDb.prepare('SELECT idx, status, metadata FROM steps ORDER BY idx DESC LIMIT 4').all();
    const wRow = recent.find(r => Number(r.status) === 9);
    if (!wRow) return null;
    return { idx: Number(wRow.idx), startedAtMs: decodeStepMetaStartedMs(wRow.metadata as Uint8Array | null) };
  } catch {
    return null;
  } finally {
    try { srcDb?.exec('PRAGMA shrink_memory;'); } catch {}
    try { srcDb?.close(); } catch {}
  }
}

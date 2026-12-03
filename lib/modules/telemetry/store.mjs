import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { ANTIGRAVITY_DIR, CLI_CONVERSATIONS_DIR, CONVERSATIONS_DIR, USAGE_DB_PATH } from '../../core/paths.mjs';
import {
  decodeGenerationRow,
  decodeStepMetaStartedMs,
  estimateUsageCostUsd,
  getModelContextWindow,
  loadPricingRates
} from './decoder.mjs';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = process.getBuiltinModule?.('node:sqlite')
    || createRequire(import.meta.url)('node:sqlite'));
} catch {
  DatabaseSync = null;
}

function toDayKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fileStamp(dbPath) {
  return [dbPath, `${dbPath}-wal`]
    .map(p => {
      try {
        const st = statSync(p);
        return `${st.mtimeMs}:${st.size}`;
      } catch {
        return '';
      }
    })
    .join('|');
}

function percentile(sortedNums, p) {
  if (!sortedNums.length) return null;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.floor(sortedNums.length * p)));
  return sortedNums[idx];
}

function rangeCutoffMs(range, nowMs = Date.now()) {
  if (range === '24h') return nowMs - 24 * 3600_000;
  if (range === 'today') {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === '30d') return nowMs - 30 * 86400_000;
  if (range === 'all') return 0;
  return nowMs - 7 * 86400_000;
}

/**
 * 基于 Node 22+ 原生 node:sqlite 的单文件增量游标聚合库（常驻堆内存 < 8 MB）。
 * 彻底替代全量 JSON 驻留内存 + 同步整块落盘的旧模式。
 */
export function createTelemetryStore({
  usageDbPath = USAGE_DB_PATH,
  conversationsDir = CONVERSATIONS_DIR,
  cliConversationsDir = CLI_CONVERSATIONS_DIR,
  appDataDir = ANTIGRAVITY_DIR
} = {}) {
  let db = null;
  let rates = loadPricingRates(appDataDir);
  let ratesLoadedAt = Date.now();
  let syncTimer = null;
  let lastSyncMs = 0;

  function ensureOpen() {
    if (db) return db;
    if (!DatabaseSync) return null;
    mkdirSync(dirname(usageDbPath), { recursive: true, mode: 0o700 });
    db = new DatabaseSync(usageDbPath);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA cache_size = -1024;
      PRAGMA temp_store = MEMORY;
      CREATE TABLE IF NOT EXISTS file_cursors (
        file_path TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        stamp TEXT NOT NULL,
        last_idx INTEGER NOT NULL DEFAULT -1,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        source TEXT NOT NULL,
        idx INTEGER NOT NULL,
        ts_ms INTEGER NOT NULL,
        day TEXT NOT NULL,
        model TEXT NOT NULL,
        role TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        thinking_tokens INTEGER NOT NULL DEFAULT 0,
        ttft_ms INTEGER,
        streaming_ms INTEGER,
        tps REAL,
        cost_usd REAL,
        cache_drop INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_requests_ts ON requests(ts_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_requests_conv ON requests(conversation_id, idx);
      CREATE INDEX IF NOT EXISTS idx_requests_day ON requests(day);
      CREATE INDEX IF NOT EXISTS idx_requests_model ON requests(model);
    `);
    // v2 迁移：修复早期 decoder 对 gen_metadata 未知字段 4 误解导致大部分 DB 游标跳过的问题
    const verRow = db.prepare('PRAGMA user_version').get();
    const curVer = Number(verRow?.user_version) || 0;
    if (curVer < 2) {
      db.exec('DELETE FROM file_cursors; DELETE FROM requests; PRAGMA user_version = 2;');
    }
    return db;
  }

  function refreshRatesIfNeeded(nowMs = Date.now()) {
    if (nowMs - ratesLoadedAt > 60_000) {
      rates = loadPricingRates(appDataDir);
      ratesLoadedAt = nowMs;
    }
    return rates;
  }

  function syncSingleDbFile(filePath, source, nowMs = Date.now()) {
    const store = ensureOpen();
    if (!store || !existsSync(filePath)) return 0;

    const convId = basename(filePath, '.db');
    const stamp = fileStamp(filePath);
    const cursor = store.prepare('SELECT stamp, last_idx FROM file_cursors WHERE file_path = ?').get(filePath);
    if (cursor && cursor.stamp === stamp) return 0;

    let lastIdx = Number.isInteger(cursor?.last_idx) ? cursor.last_idx : -1;
    let srcDb = null;
    let inserted = 0;

    try {
      srcDb = new DatabaseSync(filePath, { readOnly: true });
      srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=250; PRAGMA cache_size=-256; PRAGMA mmap_size=0;');

      if (lastIdx >= 0) {
        const meta = srcDb.prepare('SELECT MAX(idx) AS maxIdx FROM gen_metadata').get();
        const maxIdx = meta?.maxIdx === null || meta?.maxIdx === undefined ? -1 : Number(meta.maxIdx);
        if (maxIdx < lastIdx) lastIdx = -1;
      }

      // 读取本会话上一条缓存记录，用于检测短间隔异常掉缓存
      const prevRow = store.prepare(
        'SELECT ts_ms, cache_read_tokens FROM requests WHERE conversation_id = ? ORDER BY idx DESC LIMIT 1'
      ).get(convId);
      let prevTs = Number(prevRow?.ts_ms) || 0;
      let prevCache = Number(prevRow?.cache_read_tokens) || 0;

      const fileMtimeMs = statSync(filePath).mtimeMs || nowMs;
      const activeRates = refreshRatesIfNeeded(nowMs);
      const insertStmt = store.prepare(`
        INSERT OR REPLACE INTO requests (
          id, conversation_id, source, idx, ts_ms, day, model, role,
          input_tokens, cache_read_tokens, output_tokens, thinking_tokens,
          ttft_ms, streaming_ms, tps, cost_usd, cache_drop
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const rowsToWrite = [];
      const srcStmt = srcDb.prepare('SELECT idx, data FROM gen_metadata WHERE idx > ? ORDER BY idx');
      for (const row of srcStmt.iterate(lastIdx)) {
        const rowIdx = Number(row.idx);
        if (Number.isFinite(rowIdx) && rowIdx > lastIdx) lastIdx = rowIdx;
        let g;
        try {
          g = decodeGenerationRow(row.data);
        } catch {
          continue;
        }
        const tsMs = g.createdMs || fileMtimeMs;
        const totalIn = g.inputTokens + g.cacheReadTokens;
        const hitRate = totalIn > 0 ? g.cacheReadTokens / totalIn : 1;
        const isShortGap = prevTs > 0 && tsMs >= prevTs && (tsMs - prevTs) <= 5 * 60_000;
        const cacheDrop = isShortGap && prevCache >= 10_000 && totalIn >= 10_000 && hitRate < 0.15 ? 1 : 0;

        const costUsd = estimateUsageCostUsd({
          model: g.modelName,
          role: g.role,
          inputTokens: g.inputTokens,
          cacheReadTokens: g.cacheReadTokens,
          outputTokens: g.outputTokens
        }, activeRates);

        rowsToWrite.push([
          `${source}:${convId}:${rowIdx}`,
          convId,
          source,
          rowIdx,
          tsMs,
          toDayKey(tsMs),
          g.modelName || 'Unknown',
          g.role || '',
          g.inputTokens,
          g.cacheReadTokens,
          g.outputTokens,
          g.thinkingTokens,
          g.ttftMs,
          g.streamingMs,
          g.tps,
          costUsd,
          cacheDrop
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

  function syncAll({ maxFilesPerScan = 160, nowMs = Date.now() } = {}) {
    if (!ensureOpen()) return { scanned: 0, inserted: 0, available: false };
    const candidates = [];
    const collectDir = (dir, source) => {
      if (!dir || !existsSync(dir)) return;
      try {
        for (const name of readdirSync(dir)) {
          if (!name.endsWith('.db')) continue;
          const full = join(dir, name);
          try {
            const st = statSync(full);
            if (st.isFile()) candidates.push({ full, source, mtimeMs: st.mtimeMs });
          } catch {}
        }
      } catch {}
    };

    collectDir(conversationsDir, 'desktop');
    collectDir(cliConversationsDir, 'cli');
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

    let scanned = 0;
    let inserted = 0;
    for (const c of candidates.slice(0, maxFilesPerScan)) {
      scanned++;
      inserted += syncSingleDbFile(c.full, c.source, nowMs);
    }
    try { db?.exec('PRAGMA shrink_memory;'); } catch {}
    lastSyncMs = nowMs;
    return { scanned, inserted, available: true };
  }

  function getWaitingStep(conversationId) {
    if (!DatabaseSync || !conversationId || !conversationsDir) return null;
    const dbPath = join(conversationsDir, `${conversationId}.db`);
    if (!existsSync(dbPath)) return null;
    let srcDb = null;
    try {
      srcDb = new DatabaseSync(dbPath, { readOnly: true });
      srcDb.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=150; PRAGMA cache_size=-128; PRAGMA mmap_size=0;');
      const wRow = srcDb.prepare('SELECT idx, metadata FROM steps WHERE status = 9 ORDER BY idx DESC LIMIT 1').get();
      if (!wRow) return null;
      return { idx: wRow.idx, startedAtMs: decodeStepMetaStartedMs(wRow.metadata) };
    } catch {
      return null;
    } finally {
      try { srcDb?.exec('PRAGMA shrink_memory;'); } catch {}
      try { srcDb?.close(); } catch {}
    }
  }

  function getSessionSummary(conversationId, fallback = null) {
    const store = ensureOpen();
    const activeRates = refreshRatesIfNeeded();
    if (store && conversationId) {
      // 优先增量刷新当前单会话 DB，确保毫秒级准确
      const desktopDb = join(conversationsDir, `${conversationId}.db`);
      if (existsSync(desktopDb)) syncSingleDbFile(desktopDb, 'desktop');

      const agg = store.prepare(`
        SELECT
          COUNT(*) AS requestCount,
          COALESCE(SUM(input_tokens), 0) AS inputTokens,
          COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
          COALESCE(SUM(output_tokens), 0) AS outputTokens,
          COALESCE(SUM(thinking_tokens), 0) AS thinkingTokens,
          COALESCE(SUM(cost_usd), 0) AS costUsd,
          SUM(CASE WHEN cost_usd IS NOT NULL THEN 1 ELSE 0 END) AS pricedCount,
          SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
          SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs,
          AVG(ttft_ms) AS avgTtftMs,
          SUM(cache_drop) AS cacheDrops
        FROM requests
        WHERE conversation_id = ?
      `).get(conversationId);

      if (agg && Number(agg.requestCount) > 0) {
        const latest = store.prepare(
          'SELECT model, role, input_tokens, cache_read_tokens, tps, ttft_ms FROM requests WHERE conversation_id = ? ORDER BY idx DESC LIMIT 1'
        ).get(conversationId);
        const recentSpeed = store.prepare(
          'SELECT tps, ttft_ms FROM requests WHERE conversation_id = ? AND tps IS NOT NULL ORDER BY idx DESC LIMIT 12'
        ).all(conversationId).reverse();

        const totalIn = Number(agg.inputTokens) + Number(agg.cacheReadTokens);
        const totalTokens = totalIn + Number(agg.outputTokens);
        const latestContextUsed = (Number(latest?.input_tokens) || 0) + (Number(latest?.cache_read_tokens) || 0);
        const contextWindow = getModelContextWindow(latest?.model || '', latest?.role || '', activeRates);

        return {
          source: 'sqlite',
          modelName: latest?.model || '',
          requestCount: Number(agg.requestCount),
          inputTokens: Number(agg.inputTokens),
          cacheReadTokens: Number(agg.cacheReadTokens),
          outputTokens: Number(agg.outputTokens),
          thinkingTokens: Number(agg.thinkingTokens),
          totalTokens,
          cacheHitPercent: totalIn > 0 ? Number(((Number(agg.cacheReadTokens) / totalIn) * 100).toFixed(1)) : null,
          avgTps: Number(agg.timedMs) > 0 ? Number(((Number(agg.timedOut) * 1000) / Number(agg.timedMs)).toFixed(1)) : null,
          latestTps: latest?.tps ?? null,
          avgTtftMs: agg.avgTtftMs !== null && agg.avgTtftMs !== undefined ? Math.round(Number(agg.avgTtftMs)) : null,
          costUsd: Number(agg.pricedCount) > 0 ? Number(Number(agg.costUsd).toFixed(4)) : null,
          cacheDrops: Number(agg.cacheDrops) || 0,
          contextUsed: latestContextUsed,
          contextWindow,
          contextPercent: contextWindow > 0 ? Number(Math.min(100, (latestContextUsed / contextWindow) * 100).toFixed(1)) : 0,
          recentTps: recentSpeed.map(r => Number(r.tps) || 0)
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
        source: 'transcript',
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

  function getDashboard({ range = '7d', nowMs = Date.now() } = {}) {
    const store = ensureOpen();
    if (!store) {
      return { available: false, range, totals: null, byModel: [], bySource: [], heatmap: [] };
    }
    const cutoff = rangeCutoffMs(range, nowMs);

    const totals = store.prepare(`
      SELECT
        COUNT(*) AS requests,
        COUNT(DISTINCT conversation_id) AS conversations,
        COALESCE(SUM(input_tokens), 0) AS inputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
        COALESCE(SUM(output_tokens), 0) AS outputTokens,
        COALESCE(SUM(thinking_tokens), 0) AS thinkingTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs,
        SUM(cache_drop) AS cacheDrops
      FROM requests
      WHERE ts_ms >= ?
    `).get(cutoff);

    const ttftRows = store.prepare(
      'SELECT ttft_ms FROM requests WHERE ts_ms >= ? AND ttft_ms IS NOT NULL ORDER BY ttft_ms ASC'
    ).all(cutoff).map(r => Number(r.ttft_ms)).filter(Number.isFinite);

    const byModel = store.prepare(`
      SELECT
        model,
        COUNT(*) AS requests,
        COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
        COALESCE(SUM(input_tokens), 0) AS inputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
        COALESCE(SUM(output_tokens), 0) AS outputTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd,
        AVG(ttft_ms) AS avgTtftMs,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs
      FROM requests
      WHERE ts_ms >= ?
      GROUP BY model
      ORDER BY totalTokens DESC
      LIMIT 12
    `).all(cutoff).map(r => {
      const tIn = Number(r.inputTokens) + Number(r.cacheReadTokens);
      return {
        model: r.model,
        requests: Number(r.requests),
        totalTokens: Number(r.totalTokens),
        cacheHitPercent: tIn > 0 ? Number(((Number(r.cacheReadTokens) / tIn) * 100).toFixed(1)) : null,
        costUsd: Number(Number(r.costUsd).toFixed(4)),
        avgTps: Number(r.timedMs) > 0 ? Number(((Number(r.timedOut) * 1000) / Number(r.timedMs)).toFixed(1)) : null,
        avgTtftMs: r.avgTtftMs !== null && r.avgTtftMs !== undefined ? Math.round(Number(r.avgTtftMs)) : null
      };
    });

    const bySource = store.prepare(`
      SELECT source, COUNT(*) AS requests,
        COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd
      FROM requests
      WHERE ts_ms >= ?
      GROUP BY source
    `).all(cutoff).map(r => ({
      source: r.source,
      requests: Number(r.requests),
      totalTokens: Number(r.totalTokens),
      costUsd: Number(Number(r.costUsd).toFixed(4))
    }));

    // 53 周热力图（最多 371 天，1 条 SQL 极速聚合）
    const heatmapCutoff = nowMs - 371 * 86400_000;
    const heatmap = store.prepare(`
      SELECT day, COUNT(*) AS requests,
        COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS totalTokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd
      FROM requests
      WHERE ts_ms >= ?
      GROUP BY day
      ORDER BY day ASC
    `).all(heatmapCutoff).map(r => ({
      day: r.day,
      requests: Number(r.requests),
      totalTokens: Number(r.totalTokens),
      costUsd: Number(Number(r.costUsd).toFixed(4))
    }));

    const totalIn = Number(totals.inputTokens) + Number(totals.cacheReadTokens);
    const totalTokens = totalIn + Number(totals.outputTokens);

    return {
      available: true,
      range,
      lastSyncMs,
      totals: {
        requests: Number(totals.requests),
        conversations: Number(totals.conversations),
        inputTokens: Number(totals.inputTokens),
        cacheReadTokens: Number(totals.cacheReadTokens),
        outputTokens: Number(totals.outputTokens),
        thinkingTokens: Number(totals.thinkingTokens),
        totalTokens,
        cacheHitPercent: totalIn > 0 ? Number(((Number(totals.cacheReadTokens) / totalIn) * 100).toFixed(1)) : null,
        costUsd: Number(Number(totals.costUsd).toFixed(4)),
        avgTps: Number(totals.timedMs) > 0 ? Number(((Number(totals.timedOut) * 1000) / Number(totals.timedMs)).toFixed(1)) : null,
        ttftP50Ms: percentile(ttftRows, 0.5),
        ttftP90Ms: percentile(ttftRows, 0.9),
        cacheDrops: Number(totals.cacheDrops) || 0
      },
      byModel,
      bySource,
      heatmap
    };
  }

  function queryRequests({ page = 1, pageSize = 25, model = '', onlyCacheDrop = false, conversationId = '' } = {}) {
    const store = ensureOpen();
    if (!store) return { total: 0, page: 1, pageSize, items: [] };
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeSize = Math.min(100, Math.max(5, Number.parseInt(pageSize, 10) || 25));
    const where = [];
    const params = [];
    if (model) {
      where.push('model = ?');
      params.push(model);
    }
    if (onlyCacheDrop) where.push('cache_drop = 1');
    if (conversationId) {
      where.push('conversation_id = ?');
      params.push(conversationId);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number(store.prepare(`SELECT COUNT(*) AS cnt FROM requests ${clause}`).get(...params)?.cnt || 0);
    const items = store.prepare(`
      SELECT id, conversation_id, source, idx, ts_ms, model, input_tokens, cache_read_tokens,
             output_tokens, ttft_ms, tps, cost_usd, cache_drop
      FROM requests
      ${clause}
      ORDER BY ts_ms DESC
      LIMIT ? OFFSET ?
    `).all(...params, safeSize, (safePage - 1) * safeSize);

    return { total, page: safePage, pageSize: safeSize, items };
  }

  async function start() {
    ensureOpen();
    // 启动先快速增量同步最近 12 个活跃库，剩余历史库延后分批入库，避免冷启动堆内存峰值
    syncAll({ maxFilesPerScan: 12 });
    stopTimer();
    syncTimer = setInterval(() => {
      syncAll({ maxFilesPerScan: 20 });
    }, 30_000);
    syncTimer.unref?.();
  }

  function stopTimer() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
  }

  async function dispose() {
    stopTimer();
    if (db) {
      try { db.exec('PRAGMA shrink_memory;'); } catch {}
      try { db.close(); } catch {}
      db = null;
    }
  }

  return {
    start,
    dispose,
    syncAll,
    syncSingleDbFile,
    getWaitingStep,
    getSessionSummary,
    getDashboard,
    queryRequests
  };
}

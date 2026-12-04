import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.mjs';
import { ANTIGRAVITY_DIR, CLI_CONVERSATIONS_DIR, CONVERSATIONS_DIR, USAGE_DB_PATH } from '../../core/paths.mjs';
import {
  decodeContextWindowFromGenRow,
  decodeGenerationRow,
  decodeStepMetaStartedMs,
  decodeStepTimings,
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

function fmtSlashDate(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function fmtShortAxis(ms, spanMs) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  if (spanMs <= 36 * 3600_000) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

function fmtBucketRange(startMs, endMs) {
  const s = new Date(startMs);
  const e = new Date(endMs);
  const pad = n => String(n).padStart(2, '0');
  const d1 = `${s.getMonth() + 1}/${s.getDate()}`;
  const d2 = `${e.getMonth() + 1}/${e.getDate()}`;
  const t1 = `${pad(s.getHours())}:${pad(s.getMinutes())}`;
  const t2 = `${pad(e.getHours())}:${pad(e.getMinutes())}`;
  if (d1 === d2) return `${d1} ${t1} - ${t2}`;
  return `${d1} ${t1} - ${d2} ${t2}`;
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
  if (range === 'month') {
    const d = new Date(nowMs);
    d.setDate(1);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === '30d') return nowMs - 30 * 86400_000;
  if (range === 'all') return 0;
  return nowMs - 7 * 86400_000;
}

function resolveTimeBounds(range, fromMs, toMs, nowMs = Date.now()) {
  const f = Number(fromMs);
  const t = Number(toMs);
  if (range === 'custom' && Number.isFinite(f) && Number.isFinite(t) && f > 0 && t > 0) {
    const startMs = Math.min(f, t);
    const endMs = Math.max(f, t);
    return { range: 'custom', startMs, endMs, hasUpperBound: true };
  }
  const safeRange = range === 'custom' ? 'month' : (range || 'month');
  return { range: safeRange, startMs: rangeCutoffMs(safeRange, nowMs), endMs: nowMs, hasUpperBound: false };
}

function buildTimeFilterSql(bounds) {
  if (bounds.hasUpperBound) {
    return { sql: 'ts_ms >= ? AND ts_ms <= ?', params: [bounds.startMs, bounds.endMs] };
  }
  return { sql: 'ts_ms >= ?', params: [bounds.startMs] };
}

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function loadAccountDirectory(appDataDir) {
  const timeline = [];
  const metaMap = new Map();
  const ptDir = join(appDataDir, 'plugin_data', 'agy-powertools');
  const keelDir = join(appDataDir, 'keel');

  // 1. 只读账号元数据（姓名/别名/邮箱）
  for (const p of [join(keelDir, 'accounts.json'), join(ptDir, 'accounts.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      const list = Array.isArray(parsed?.accounts) ? parsed.accounts : (Array.isArray(parsed) ? parsed : []);
      for (const a of list) {
        const email = normalizeEmail(a?.email);
        if (!email) continue;
        if (!metaMap.has(email)) {
          metaMap.set(email, {
            email,
            name: String(a?.alias || a?.name || '').trim(),
            tier: String(a?.tier?.name || a?.tier?.id || '').trim()
          });
        }
      }
    } catch {}
  }

  // 2. 只读账号切换时间线（按时间段把请求归因至对应账号）
  for (const p of [join(keelDir, 'account-timeline.json'), join(ptDir, 'account-timeline.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      if (!Array.isArray(parsed) || !parsed.length) continue;
      for (const entry of parsed) {
        const email = normalizeEmail(entry?.email);
        const sinceMs = Number(entry?.sinceMs);
        if (email && Number.isFinite(sinceMs) && sinceMs >= 0) {
          timeline.push({ email, sinceMs });
          if (!metaMap.has(email)) metaMap.set(email, { email, name: '', tier: '' });
        }
      }
      if (timeline.length) break;
    } catch {}
  }

  // 3. 从 quota-samples.json 补充出现过的账号邮箱（只读）
  try {
    const qPath = join(ptDir, 'quota-samples.json');
    if (existsSync(qPath)) {
      const parsed = JSON.parse(readFileSync(qPath, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (typeof s?.id === 'string' && s.id.includes('::')) {
            const email = normalizeEmail(s.id.slice(0, s.id.indexOf('::')));
            if (email && !metaMap.has(email)) metaMap.set(email, { email, name: '', tier: '' });
          }
        }
      }
    }
  } catch {}

  timeline.sort((a, b) => a.sinceMs - b.sinceMs);
  return { timeline, metaMap };
}

function resolveAccountAt(timeline, tsMs) {
  if (!timeline.length || !Number.isFinite(tsMs)) return '';
  let matched = '';
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].sinceMs <= tsMs) matched = timeline[i].email;
    else break;
  }
  return matched;
}

const FIVE_HOURS_MS = 5 * 3600_000;
const SEVEN_DAYS_MS = 7 * 86400_000;

function subscriptionIdentity(tier = null) {
  const name = String(tier?.name || '').trim();
  const id = String(tier?.id || '').trim();
  const values = [name, id, String(tier?.description || '')].join(' ');
  const family = /ultra/i.test(values)
    ? 'ultra'
    : (/\bpro\b/i.test(values)
      ? 'pro'
      : (/plus/i.test(values)
        ? 'plus'
        : (/team|business|enterprise/i.test(values)
          ? 'team'
          : (/free|standard|default/i.test(values) ? 'free' : 'unknown'))));
  const multMatch = family === 'ultra' ? values.match(/(?:\bultra[\s_-]*|\b)(20|5)\s*[x×](?=$|[\W_])/i) : null;
  const multiplier = multMatch ? Number(multMatch[1]) : null;
  const label = family === 'ultra'
    ? (multiplier ? `Google AI Ultra ${multiplier}x` : (name || 'Google AI Ultra'))
    : (name || (family === 'pro' ? 'Google AI Pro' : (family === 'free' ? 'Free' : '未识别方案')));
  return { family, multiplier, style: family === 'ultra' && multiplier ? `ultra${multiplier}` : family, label, id };
}

function quotaPoolKeyOf(groupName = '', bucketId = '') {
  const s = `${groupName} ${bucketId}`.toLowerCase();
  if (/argon/.test(s)) return 'argon';
  if (/claude|gpt|\b3p\b/.test(s)) return 'claude';
  if (/gemini/.test(s)) return 'gemini';
  return 'other';
}

function quotaGroupDisplayTitle(rawName = '', poolKey = '') {
  if (poolKey === 'gemini') return 'Gemini 模型';
  if (poolKey === 'claude') return 'Claude 和 GPT 模型';
  if (poolKey === 'argon') return 'Argon 模型';
  return rawName || '其他模型';
}

function readLocalQuotaSamples(appDataDir) {
  const ptDir = join(appDataDir, 'plugin_data', 'agy-powertools');
  const keelDir = join(appDataDir, 'keel');
  for (const p of [join(keelDir, 'quota-samples.json'), join(ptDir, 'quota-samples.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
  }
  return [];
}

/**
 * 基于 Node 22+ 原生 node:sqlite 的单文件增量游标聚合库（常驻堆内存 < 8 MB）。
 * 支持全量对话库无阻塞分批增量同步、真实步骤毫秒级时间戳解析与多账号时间线归因。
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
  let acctDir = loadAccountDirectory(appDataDir);
  let acctLoadedAt = Date.now();
  let syncTimer = null;
  let backfillTimer = null;
  let lastSyncMs = 0;
  const stepStatsCache = new Map();

  function readConversationStepStats(filePath, nowMs = Date.now(), fallbackWindow = 0) {
    if (!DatabaseSync || !filePath || !existsSync(filePath)) return null;
    const stamp = fileStamp(filePath);
    const cached = stepStatsCache.get(filePath);
    if (cached && (cached.stamp === stamp || nowMs - cached.ts < 5000)) {
      return cached.stats;
    }
    let srcDb = null;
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
          const tm = decodeStepTimings(r.metadata);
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
      // 解码最近一条有效上下文窗口组成拆解（从最后 6 条 gen_metadata 逆序找带 breakdown 的记录）
      let contextWindow = null;
      try {
        const latestRows = srcDb.prepare('SELECT data FROM gen_metadata ORDER BY idx DESC LIMIT 6').all();
        for (const lr of latestRows) {
          const cw = decodeContextWindowFromGenRow(lr.data, fallbackWindow);
          if (cw && cw.usedTokens > 0) {
            contextWindow = cw;
            if (cw.categories.some(c => c.key !== 'input' && c.key !== 'free')) break;
          }
        }
      } catch {}
      // 估算本会话上下文压缩次数（由 requests 中上下文骤降推断，零额外解析开销）
      const stats = {
        turnCount: Math.max(turnCount, stepCount > 0 ? 1 : 0),
        stepCount,
        toolCallCount,
        toolDurationMs,
        modelStepDurationMs,
        contextWindow
      };
      stepStatsCache.set(filePath, { stamp, ts: nowMs, stats });
      if (stepStatsCache.size > 48) stepStatsCache.delete(stepStatsCache.keys().next().value);
      return stats;
    } catch {
      return cached?.stats || null;
    } finally {
      try { srcDb?.close(); } catch {}
    }
  }

  function collectDescendantConvIds(rootId, nowMs = Date.now()) {
    const idx = readConversationSummaryIndex(appDataDir, nowMs, 500);
    if (!idx || !idx.size) return [];
    const byParent = new Map();
    for (const rec of idx.values()) {
      if (!rec.parentId) continue;
      if (!byParent.has(rec.parentId)) byParent.set(rec.parentId, []);
      byParent.get(rec.parentId).push(rec.id);
    }
    const out = [];
    const seen = new Set([rootId]);
    const queue = [rootId];
    while (queue.length > 0 && out.length < 160) {
      const cur = queue.shift();
      for (const ch of byParent.get(cur) || []) {
        if (seen.has(ch)) continue;
        seen.add(ch);
        out.push(ch);
        queue.push(ch);
      }
    }
    return out;
  }

  function refreshAccountDirIfNeeded(nowMs = Date.now()) {
    if (nowMs - acctLoadedAt > 30_000) {
      acctDir = loadAccountDirectory(appDataDir);
      acctLoadedAt = nowMs;
    }
    return acctDir;
  }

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
        account_email TEXT NOT NULL DEFAULT '',
        error_msg TEXT NOT NULL DEFAULT '',
        retries INTEGER NOT NULL DEFAULT 0,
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

    const verRow = db.prepare('PRAGMA user_version').get();
    const curVer = Number(verRow?.user_version) || 0;
    if (curVer < 3) {
      const cols = new Set(db.prepare('PRAGMA table_info(requests)').all().map(c => c.name));
      if (!cols.has('account_email')) db.exec("ALTER TABLE requests ADD COLUMN account_email TEXT NOT NULL DEFAULT '';");
      if (!cols.has('error_msg')) db.exec("ALTER TABLE requests ADD COLUMN error_msg TEXT NOT NULL DEFAULT '';");
      if (!cols.has('retries')) db.exec('ALTER TABLE requests ADD COLUMN retries INTEGER NOT NULL DEFAULT 0;');
      // v3 重建游标：修复此前缺失 stepIndices 时间戳映射、补齐多账号与错误/重试字段
      db.exec('DELETE FROM file_cursors; DELETE FROM requests; PRAGMA user_version = 3;');
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_requests_account_ts ON requests(account_email, ts_ms DESC);');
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

      // 读取本库 steps.metadata 毫秒时间戳，精准映射 gen_metadata.stepIndices
      const stepTimeMap = new Map();
      try {
        const stStmt = srcDb.prepare('SELECT idx, metadata FROM steps ORDER BY idx');
        for (const sRow of stStmt.iterate()) {
          const tm = decodeStepTimings(sRow.metadata);
          if (!tm) continue;
          const best = tm.createdMs || tm.startedMs || tm.completedMs || tm.finishedMs || tm.viewableMs;
          if (best && best > 1e12) stepTimeMap.set(Number(sRow.idx), best);
        }
      } catch {}

      const prevRow = store.prepare(
        'SELECT ts_ms, cache_read_tokens FROM requests WHERE conversation_id = ? ORDER BY idx DESC LIMIT 1'
      ).get(convId);
      let prevTs = Number(prevRow?.ts_ms) || 0;
      let prevCache = Number(prevRow?.cache_read_tokens) || 0;

      const fStat = statSync(filePath);
      const fileMtimeMs = fStat.mtimeMs || nowMs;
      const fileBirthMs = (fStat.birthtimeMs && fStat.birthtimeMs > 1e12 && fStat.birthtimeMs <= fileMtimeMs)
        ? fStat.birthtimeMs
        : Math.max(0, fileMtimeMs - 600_000);

      const activeRates = refreshRatesIfNeeded(nowMs);
      const { timeline: acctTimeline } = refreshAccountDirIfNeeded(nowMs);

      const decodedList = [];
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
        let resolvedTs = g.createdMs;
        if (!resolvedTs && Array.isArray(g.stepIndices) && g.stepIndices.length) {
          for (const si of g.stepIndices) {
            const stMs = stepTimeMap.get(si);
            if (stMs) { resolvedTs = stMs; break; }
          }
        }
        decodedList.push({ rowIdx, g, tsMs: resolvedTs });
      }

      // 若个别行无直接步骤时间戳，按相邻已知时间戳插值，绝不整包堆进 fileMtimeMs
      if (decodedList.length > 0) {
        const knownAnchors = [];
        for (let i = 0; i < decodedList.length; i++) {
          if (decodedList[i].tsMs) knownAnchors.push({ i, ts: decodedList[i].tsMs });
        }
        for (let i = 0; i < decodedList.length; i++) {
          if (decodedList[i].tsMs) continue;
          if (knownAnchors.length > 0) {
            let prevA = null;
            let nextA = null;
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
          ttft_ms, streaming_ms, tps, cost_usd, cache_drop
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const rowsToWrite = [];
      for (const item of decodedList) {
        const { rowIdx, g } = item;
        const tsMs = Math.round(item.tsMs || fileMtimeMs);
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

        const accountEmail = resolveAccountAt(acctTimeline, tsMs);
        rowsToWrite.push([
          `${source}:${convId}:${rowIdx}`,
          convId,
          source,
          rowIdx,
          tsMs,
          toDayKey(tsMs),
          g.modelName || 'Unknown',
          g.role || '',
          accountEmail,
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

  function listCandidateDbFiles() {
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
    return candidates;
  }

  function syncAll({ maxFilesPerScan = 300, offset = 0, nowMs = Date.now() } = {}) {
    if (!ensureOpen()) return { scanned: 0, inserted: 0, total: 0, remaining: 0, available: false };
    const candidates = listCandidateDbFiles();
    const slice = candidates.slice(offset, offset + maxFilesPerScan);
    let scanned = 0;
    let inserted = 0;
    for (const c of slice) {
      scanned++;
      inserted += syncSingleDbFile(c.full, c.source, nowMs);
    }
    try { db?.exec('PRAGMA shrink_memory;'); } catch {}
    lastSyncMs = nowMs;
    const remaining = Math.max(0, candidates.length - (offset + slice.length));
    return { scanned, inserted, total: candidates.length, remaining, available: true };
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

  function getSessionSummary(conversationId, fallback = null, opts = {}) {
    const store = ensureOpen();
    const activeRates = refreshRatesIfNeeded();
    const nowMs = Date.now();
    const detailed = Boolean(opts?.detailed);
    if (store && conversationId) {
      const desktopDb = join(conversationsDir, `${conversationId}.db`);
      if (existsSync(desktopDb)) syncSingleDbFile(desktopDb, 'desktop', nowMs);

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
        const recentSamples = recentRows.map(r => ({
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
        const contextWindow = getModelContextWindow(latest?.model || '', latest?.role || '', activeRates);
        const costUsd = Number(agg.pricedCount) > 0 ? Number(Number(agg.costUsd).toFixed(4)) : null;

        const stepStats = existsSync(desktopDb) ? readConversationStepStats(desktopDb, nowMs, contextWindow) : null;
        const reqModelDur = Number(agg.sumTtftMs || 0) + Number(agg.sumStreamingMs || 0);
        const modelDurationMs = reqModelDur > 0 ? reqModelDur : (stepStats?.modelStepDurationMs || 0);
        const toolDurationMs = stepStats?.toolDurationMs || 0;

        // 统计本会话上下文压缩次数（由历史输入总 Token 骤降检测）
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
        const ctxBreakdown = stepStats?.contextWindow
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
                ...(latestContext > 0 ? [{ key: 'input', label: 'Input Context', tokens: latestContext, percent: contextWindow > 0 ? Number(((latestContext / contextWindow) * 100).toFixed(1)) : null, tone: 'active' }] : []),
                ...(contextWindow > 0 ? [{ key: 'free', label: 'Free Space', tokens: Math.max(0, contextWindow - latestContext), percent: Number((Math.max(0, contextWindow - latestContext) / contextWindow * 100).toFixed(1)), tone: 'free' }] : [])
              ]
            };

        // 子智能体汇总（仅在 detailed 或已同步有子会话数据时聚合，零额外开销）
        let subagents = null;
        if (detailed) {
          const descIds = collectDescendantConvIds(conversationId, nowMs);
          if (descIds.length > 0) {
            // 仅同步最近 12 个有变更的子会话库
            let syncedSub = 0;
            for (const subId of descIds) {
              if (syncedSub >= 12) break;
              const subDb = join(conversationsDir, `${subId}.db`);
              if (existsSync(subDb)) {
                syncSingleDbFile(subDb, 'desktop', nowMs);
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
              const subDb = join(conversationsDir, `${subId}.db`);
              if (existsSync(subDb)) {
                const st = readConversationStepStats(subDb, nowMs);
                if (st) subToolCalls += st.toolCallCount || 0;
              }
            }
            const subIn = Number(subAgg?.inputTokens || 0) + Number(subAgg?.cacheReadTokens || 0);
            const subTotalTokens = subIn + Number(subAgg?.outputTokens || 0);
            const subCostUsd = Number(subAgg?.pricedCount || 0) > 0 ? Number(Number(subAgg.costUsd).toFixed(4)) : 0;
            subagents = {
              count: descIds.length,
              totalTokens: subTotalTokens,
              combinedTotalTokens: totalTokens + subTotalTokens,
              requestCount: Number(subAgg?.requestCount || 0),
              toolCallCount: subToolCalls,
              cacheHitPercent: subIn > 0 ? Number(((Number(subAgg.cacheReadTokens) / subIn) * 100).toFixed(1)) : null,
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
          modelName: latest?.model || fallback?.model || '',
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

  function buildAccountFilterSql(account) {
    const raw = String(account || 'all').trim().toLowerCase();
    if (!raw || raw === 'all') return { sql: '', params: [] };
    if (raw === '__unattributed__') return { sql: " AND (account_email IS NULL OR account_email = '')", params: [] };
    return { sql: ' AND account_email = ?', params: [raw] };
  }

  function listAccounts(bounds) {
    const store = ensureOpen();
    const { metaMap } = refreshAccountDirIfNeeded();
    const tf = typeof bounds === 'object' && bounds !== null ? buildTimeFilterSql(bounds) : { sql: 'ts_ms >= ?', params: [Number(bounds) || 0] };
    const rows = store
      ? store.prepare(`
          SELECT COALESCE(account_email, '') AS email, COUNT(*) AS requests
          FROM requests
          WHERE ${tf.sql}
          GROUP BY COALESCE(account_email, '')
          ORDER BY requests DESC
        `).all(...tf.params)
      : [];

    const accounts = [];
    const seen = new Set();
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

  function getDashboard({ range = 'month', fromMs = null, toMs = null, account = 'all', nowMs = Date.now() } = {}) {
    const store = ensureOpen();
    if (!store) {
      return { available: false, range, account, totals: null, accounts: [], byModel: [], bySource: [], heatmap: [], gridHeatmap: null, modelHealth: [], sparkline: [], timeline: [], timelineMode: 'hourly' };
    }
    const bounds = resolveTimeBounds(range, fromMs, toMs, nowMs);
    const tf = buildTimeFilterSql(bounds);
    const acctFilter = buildAccountFilterSql(account);
    const accounts = listAccounts(bounds);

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
      WHERE ${tf.sql}${acctFilter.sql}
    `).get(...tf.params, ...acctFilter.params);

    const ttftRows = store.prepare(
      `SELECT ttft_ms FROM requests WHERE ${tf.sql}${acctFilter.sql} AND ttft_ms IS NOT NULL ORDER BY ttft_ms ASC`
    ).all(...tf.params, ...acctFilter.params).map(r => Number(r.ttft_ms)).filter(Number.isFinite);

    const byModel = store.prepare(`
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
        AVG(ttft_ms) AS avgTtftMs,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN output_tokens ELSE 0 END) AS timedOut,
        SUM(CASE WHEN output_tokens > 0 AND streaming_ms > 0 THEN streaming_ms ELSE 0 END) AS timedMs
      FROM requests
      WHERE ${tf.sql}${acctFilter.sql}
      GROUP BY model
      ORDER BY totalTokens DESC
      LIMIT 12
    `).all(...tf.params, ...acctFilter.params).map(r => {
      const tIn = Number(r.inputTokens) + Number(r.cacheReadTokens);
      const reqs = Number(r.requests) || 0;
      return {
        model: r.model,
        requests: reqs,
        successPercent: reqs > 0 ? Math.round((Number(r.successCount || 0) / reqs) * 100) : 100,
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
      WHERE ${tf.sql}${acctFilter.sql}
      GROUP BY source
    `).all(...tf.params, ...acctFilter.params).map(r => ({
      source: r.source,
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
      WHERE ts_ms >= ?${acctFilter.sql}
      GROUP BY day
      ORDER BY day ASC
    `).all(heatmapCutoff, ...acctFilter.params).map(r => ({
      day: r.day,
      requests: Number(r.requests),
      totalTokens: Number(r.totalTokens),
      costUsd: Number(Number(r.costUsd).toFixed(4))
    }));

    // 确定窗口有效起止时间，用于 Sparkline(28桶)、高密满铺热力图(53×7=371格)、模型健康时间线(32格)
    const minDataTs = Number(totals.minTs) || 0;
    const maxDataTs = Number(totals.maxTs) || nowMs;
    let winStart;
    let winEnd;
    if (bounds.hasUpperBound) {
      winStart = bounds.startMs;
      winEnd = Math.max(bounds.startMs + 3600_000, bounds.endMs);
    } else if (bounds.range === '24h') {
      winStart = bounds.startMs;
      winEnd = nowMs;
    } else {
      const cutoff = bounds.startMs;
      winStart = minDataTs > 0
        ? (cutoff > 0 ? Math.max(cutoff, minDataTs) : minDataTs)
        : (cutoff > 0 ? cutoff : nowMs - 7 * 86400_000);
      winEnd = Math.max(winStart + 3600_000, nowMs, maxDataTs);
    }
    const winSpan = Math.max(3600_000, winEnd - winStart);

    // 单次轻量流式遍历生成 3 个高密视图桶（不驻留原始请求数组，内存 O(1)）
    const SPARK_N = 28;
    const GRID_N = 53 * 7; // 371 格铺满 53 列 × 7 行
    const HEALTH_N = 32;

    const sparkline = Array.from({ length: SPARK_N }, () => ({ requests: 0, tokens: 0, costUsd: 0 }));
    const gridCells = Array.from({ length: GRID_N }, (_, i) => {
      const sMs = winStart + (i / GRID_N) * winSpan;
      const eMs = winStart + ((i + 1) / GRID_N) * winSpan;
      return { startMs: Math.round(sMs), endMs: Math.round(eMs), label: fmtBucketRange(sMs, eMs), tokens: 0, requests: 0, costUsd: 0 };
    });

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

    const scanStmt = store.prepare(`
      SELECT ts_ms, model, (input_tokens + cache_read_tokens + output_tokens) AS tok, cost_usd, error_msg, cache_drop
      FROM requests
      WHERE ${tf.sql}${acctFilter.sql}
    `);
    for (const r of scanStmt.iterate(...tf.params, ...acctFilter.params)) {
      const ts = Number(r.ts_ms) || winEnd;
      const frac = Math.max(0, Math.min(0.999999, (ts - winStart) / winSpan));
      const tok = Number(r.tok) || 0;
      const cost = Number(r.cost_usd) || 0;

      const si = Math.floor(frac * SPARK_N);
      sparkline[si].requests += 1;
      sparkline[si].tokens += tok;
      sparkline[si].costUsd += cost;

      const gi = Math.floor(frac * GRID_N);
      gridCells[gi].requests += 1;
      gridCells[gi].tokens += tok;
      gridCells[gi].costUsd += cost;

      const hm = healthMap.get(r.model);
      if (hm) {
        const hi = Math.floor(frac * HEALTH_N);
        hm.requests += 1;
        if (!r.error_msg) hm.success += 1;
        hm.cells[hi].requests += 1;
        if (r.error_msg) hm.cells[hi].errors += 1;
        if (r.cache_drop) hm.cells[hi].drops += 1;
      }
    }

    const rawAxis = [0, 0.25, 0.5, 0.75, 1].map(f => winStart + f * winSpan);
    let axisLabels = rawAxis.map(ts => fmtShortAxis(ts, winSpan));
    if (new Set(axisLabels).size < axisLabels.length) {
      axisLabels = rawAxis.map(ts => {
        const d = new Date(ts);
        const pad = n => String(n).padStart(2, '0');
        return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:00`;
      });
    }
    const modelHealth = topModels.map(m => {
      const item = healthMap.get(m);
      return {
        model: m,
        requests: item.requests,
        healthPercent: item.requests > 0 ? Number(((item.success / item.requests) * 100).toFixed(1)) : 100,
        cells: item.cells.map(c => ({
          label: c.label,
          requests: c.requests,
          errors: c.errors,
          drops: c.drops,
          state: c.requests === 0 ? 'empty' : (c.errors > 0 ? 'err' : (c.drops > 0 ? 'drop' : 'ok'))
        }))
      };
    });

    const totalIn = Number(totals.inputTokens) + Number(totals.cacheReadTokens);
    const totalTokens = totalIn + Number(totals.outputTokens);
    const reqCount = Number(totals.requests) || 0;
    const totalCost = Number(Number(totals.costUsd).toFixed(4));

    // 向后兼容保留 timeline / timelineMode
    const timeline = sparkline.map((b, i) => {
      const tMs = winStart + ((i + 0.5) / SPARK_N) * winSpan;
      return {
        key: fmtBucketRange(winStart + (i / SPARK_N) * winSpan, winStart + ((i + 1) / SPARK_N) * winSpan),
        label: fmtShortAxis(tMs, winSpan),
        tsMs: Math.round(tMs),
        requests: b.requests,
        totalTokens: b.tokens,
        costUsd: Number(b.costUsd.toFixed(4))
      };
    });

    return {
      available: true,
      range: bounds.range,
      account,
      windowStartMs: Math.round(winStart),
      windowEndMs: Math.round(winEnd),
      dateStart: fmtSlashDate(winStart),
      dateEnd: fmtSlashDate(winEnd),
      lastSyncMs,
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
        ttftP50Ms: percentile(ttftRows, 0.5),
        ttftP90Ms: percentile(ttftRows, 0.9),
        cacheDrops: Number(totals.cacheDrops) || 0
      },
      sparkline: sparkline.map(s => ({ requests: s.requests, tokens: s.tokens, costUsd: Number(s.costUsd.toFixed(4)) })),
      gridHeatmap: { cols: 53, rows: 7, axisLabels, cells: gridCells },
      modelHealth,
      byModel,
      bySource,
      timelineMode: winSpan <= 72 * 3600_000 ? 'hourly' : 'daily',
      timeline,
      heatmap
    };
  }

  function queryRequests({
    page = 1,
    pageSize = 20,
    range = 'all',
    fromMs = null,
    toMs = null,
    account = 'all',
    model = '',
    status = 'all',
    onlyCacheDrop = false,
    search = '',
    conversationId = ''
  } = {}) {
    const store = ensureOpen();
    if (!store) return { total: 0, page: 1, pageSize, items: [], models: [] };
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeSize = Math.min(100, Math.max(5, Number.parseInt(pageSize, 10) || 20));
    const where = [];
    const params = [];

    if (range && range !== 'all') {
      const bounds = resolveTimeBounds(range, fromMs, toMs);
      const tf = buildTimeFilterSql(bounds);
      where.push(tf.sql);
      params.push(...tf.params);
    }
    const acctFilter = buildAccountFilterSql(account);
    if (acctFilter.sql) {
      where.push(acctFilter.sql.replace(/^\s*AND\s+/i, ''));
      params.push(...acctFilter.params);
    }
    if (model) {
      where.push('model = ?');
      params.push(model);
    }
    if (onlyCacheDrop || status === 'drop') where.push('cache_drop = 1');
    else if (status === 'error') where.push("error_msg != ''");
    else if (status === 'ok') where.push("error_msg = '' AND cache_drop = 0");
    if (conversationId) {
      where.push('conversation_id = ?');
      params.push(conversationId);
    }
    const q = String(search || '').trim();
    if (q) {
      where.push('(model LIKE ? OR conversation_id LIKE ? OR account_email LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number(store.prepare(`SELECT COUNT(*) AS cnt FROM requests ${clause}`).get(...params)?.cnt || 0);
    const items = store.prepare(`
      SELECT id, conversation_id, source, idx, ts_ms, model, account_email, error_msg, retries,
             input_tokens, cache_read_tokens, output_tokens, ttft_ms, tps, cost_usd, cache_drop
      FROM requests
      ${clause}
      ORDER BY ts_ms DESC
      LIMIT ? OFFSET ?
    `).all(...params, safeSize, (safePage - 1) * safeSize);

    const models = store.prepare('SELECT DISTINCT model FROM requests ORDER BY model ASC').all().map(r => r.model);
    return { total, page: safePage, pageSize: safeSize, items, models };
  }

  function queryPoolWindowUsage(poolKey, startMs, endMs, accountEmail = '') {
    const store = ensureOpen();
    if (!store) return { tokens: 0, costUsd: 0, requests: 0 };
    const where = ['ts_ms >= ?', 'ts_ms <= ?'];
    const params = [startMs, endMs];
    if (accountEmail) {
      where.push('(account_email = ? OR account_email = \'\')');
      params.push(accountEmail);
    }
    if (poolKey === 'gemini') {
      where.push(`(LOWER(model) LIKE '%gemini%' OR LOWER(model) LIKE '%neon%' OR LOWER(model) LIKE '%hydrogen%' OR LOWER(model) LIKE '%carbon%' OR LOWER(model) LIKE '%orchestrator%')`);
    } else if (poolKey === 'claude') {
      where.push(`(LOWER(model) LIKE '%claude%' OR LOWER(model) LIKE '%gpt%' OR LOWER(model) LIKE '%opus%' OR LOWER(model) LIKE '%sonnet%' OR LOWER(model) LIKE '%haiku%')`);
    } else if (poolKey === 'argon') {
      where.push(`LOWER(model) LIKE '%argon%'`);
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

  function queryAccountCycleStats(accountEmail = '', startMs = 0) {
    const store = ensureOpen();
    if (!store) return { requests: 0, tokens: 0, costUsd: 0, successRate: 100, cacheHitPercent: null };
    const where = ['ts_ms >= ?'];
    const params = [startMs];
    if (accountEmail) {
      where.push('(account_email = ? OR account_email = \'\')');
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

  function buildGroupsFromSamplesForAccount(acctSamples, now) {
    const latestByBucket = new Map();
    let lastAt = 0;
    for (const s of acctSamples) {
      const bId = s.id.includes('::') ? s.id.slice(s.id.indexOf('::') + 2) : s.id;
      const prev = latestByBucket.get(bId);
      if (!prev || (Number(s.lastAt) || 0) > (Number(prev.lastAt) || 0)) latestByBucket.set(bId, s);
      if (Number(s.lastAt) > lastAt) lastAt = Number(s.lastAt);
    }
    const byPool = new Map();
    for (const [bId, s] of latestByBucket.entries()) {
      const pool = quotaPoolKeyOf('', bId);
      if (!byPool.has(pool)) byPool.set(pool, { displayName: quotaGroupDisplayTitle('', pool), buckets: [] });
      const lastCp = Array.isArray(s.checkpoints) && s.checkpoints.length ? s.checkpoints[s.checkpoints.length - 1] : null;
      const resetMs = Number.isFinite(s.resetTimeMs) ? s.resetTimeMs : null;
      const isExpired = resetMs != null && resetMs <= now;
      const frac = isExpired ? 1 : (typeof lastCp?.fraction === 'number' ? lastCp.fraction : null);
      byPool.get(pool).buckets.push({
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
      rawGroups: ['gemini', 'claude', 'argon', 'other'].filter(k => byPool.has(k)).map(k => byPool.get(k)),
      lastAt
    };
  }

  function getQuotaDashboard(liveQuota = null) {
    const now = Date.now();
    const { timeline, metaMap } = loadAccountDirectory(appDataDir);
    const samples = readLocalQuotaSamples(appDataDir);

    let source = 'unavailable';
    let email = normalizeEmail(liveQuota?.email);
    let userTier = liveQuota?.userTier || null;
    let rawGroups = Array.isArray(liveQuota?.groups) ? liveQuota.groups : [];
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

    const sampleEntryByKey = new Map();
    const samplesByEmail = new Map();
    for (const s of samples) {
      if (!s || typeof s.id !== 'string') continue;
      const sep = s.id.indexOf('::');
      const sEmail = sep > 0 ? normalizeEmail(s.id.slice(0, sep)) : '';
      if (sEmail) {
        if (!samplesByEmail.has(sEmail)) samplesByEmail.set(sEmail, []);
        samplesByEmail.get(sEmail).push(s);
      }
      if (Array.isArray(s.checkpoints) && s.checkpoints.length) {
        sampleEntryByKey.set(`${s.id}::${s.resetTimeMs || 0}`, s);
      }
    }

    // 单调下行分段增量推算：只汇总本机实际产出请求对应的有效掉额段，自动剔除远端跨设备掉额与中间抖动
    const extrapolateFromCheckpoints = (sampleEntry, curFrac, curTok, curCost, curReqs) => {
      const rawCps = Array.isArray(sampleEntry?.checkpoints) ? sampleEntry.checkpoints : [];
      const points = rawCps
        .filter(cp => cp && typeof cp.fraction === 'number' && Number.isFinite(cp.observedTokens))
        .map(cp => ({
          fraction: cp.fraction,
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
        let segFrac = 0, segTok = 0, segCost = 0, segReqs = 0;
        let runStart = points[0];
        for (let i = 1; i <= points.length; i++) {
          const runEnd = points[i - 1], next = points[i];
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
    };

    const hydrateGroups = (acctEmail, groupsInput) => groupsInput.map((g, idx) => {
      const buckets = Array.isArray(g?.buckets) ? g.buckets : [];
      const firstId = buckets[0]?.bucketId || '';
      const poolKey = quotaPoolKeyOf(g?.displayName || '', firstId);
      const title = quotaGroupDisplayTitle(g?.displayName || '', poolKey);

      const buildWindow = winKind => {
        const b = buckets.find(item => item && item.window === winKind);
        if (!b) return null;
        const frac = typeof b.remainingFraction === 'number' && Number.isFinite(b.remainingFraction)
          ? Math.max(0, Math.min(1, b.remainingFraction))
          : null;
        const resetTimeMs = Number.isFinite(b.resetTimeMs) ? b.resetTimeMs : null;
        const windowMs = winKind === 'weekly' ? SEVEN_DAYS_MS : FIVE_HOURS_MS;
        const cycleStartMs = resetTimeMs ? (resetTimeMs - windowMs) : (now - windowMs);
        const local = queryPoolWindowUsage(poolKey, cycleStartMs, now, acctEmail);

        const exactSample = resetTimeMs && acctEmail ? sampleEntryByKey.get(`${acctEmail}::${b.bucketId}::${resetTimeMs}`) : null;
        const exactCp = exactSample?.checkpoints?.[exactSample.checkpoints.length - 1] || null;
        const observedTokens = Math.max(local.tokens, Number(exactCp?.observedTokens || 0));
        const observedCostUsd = Math.max(local.costUsd, Number(exactCp?.observedCost || 0));
        const observedRequests = Math.max(local.requests, Number(exactCp?.observedRequests || 0));

        const est = extrapolateFromCheckpoints(exactSample, frac, observedTokens, observedCostUsd, observedRequests);
        const estCapTokens = est.estCapTokens;
        const estCapCostUsd = est.estCapCostUsd;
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
          estCapTokens,
          estCapCostUsd,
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

    if (!userTier && email && metaMap.get(email)?.tier) {
      userTier = { name: metaMap.get(email).tier, id: metaMap.get(email).tier };
    }
    const subscription = subscriptionIdentity(userTier);
    const groups = hydrateGroups(email, rawGroups);
    const primaryResetMs = groups.find(g => g.weekly?.resetTimeMs)?.weekly?.resetTimeMs || null;
    const primaryCycleStart = primaryResetMs ? (primaryResetMs - SEVEN_DAYS_MS) : (now - SEVEN_DAYS_MS);
    const cycleStats = queryAccountCycleStats(email, primaryCycleStart);

    // 汇总全部账号卡片（当前登录账号置顶，其余本机记录过的历史账号按最近活跃降序排列）
    const accounts = [];
    if (email || groups.length > 0) {
      accounts.push({
        email: email || '当前账号',
        name: liveQuota?.name || metaMap.get(email)?.name || '',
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
      const oTierRaw = metaMap.get(oe)?.tier ? { name: metaMap.get(oe).tier, id: metaMap.get(oe).tier } : null;
      accounts.push({
        email: oe,
        name: metaMap.get(oe)?.name || '',
        isCurrent: false,
        source: 'local-cache',
        subscription: subscriptionIdentity(oTierRaw),
        cycleStats: queryAccountCycleStats(oe, oStart),
        groups: oGroups,
        fetchedAt: built.lastAt || fetchedAt
      });
    }
    accounts.sort((a, b) => (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) || (b.fetchedAt || 0) - (a.fetchedAt || 0));

    return {
      available: groups.length > 0 || accounts.length > 0,
      source,
      email,
      name: liveQuota?.name || metaMap.get(email)?.name || '',
      subscription,
      cycleStats,
      groups,
      accounts,
      fetchedAt
    };
  }

  function scheduleBackfill(offset) {
    if (backfillTimer) { clearTimeout(backfillTimer); backfillTimer = null; }
    backfillTimer = setTimeout(() => {
      backfillTimer = null;
      const res = syncAll({ maxFilesPerScan: 32, offset });
      if (res.remaining > 0) scheduleBackfill(offset + 32);
    }, 60);
    backfillTimer.unref?.();
  }

  async function start() {
    ensureOpen();
    // 首帧同步最近 28 个活跃库，剩余全部历史库 60ms 分批异步无阻塞补齐，完整覆蓋全部 220+ 会话
    const first = syncAll({ maxFilesPerScan: 28, offset: 0 });
    if (first.remaining > 0) scheduleBackfill(28);
    stopTimer();
    syncTimer = setInterval(() => {
      syncAll({ maxFilesPerScan: 30, offset: 0 });
    }, 30_000);
    syncTimer.unref?.();
  }

  function stopTimer() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
    if (backfillTimer) {
      clearTimeout(backfillTimer);
      backfillTimer = null;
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
    getQuotaDashboard,
    queryRequests
  };
}

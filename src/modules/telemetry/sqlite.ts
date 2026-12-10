import { mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

export type SqlParam = string | number | bigint | Uint8Array | null;

export interface SqliteStatement {
  get(...params: SqlParam[]): Record<string, unknown> | undefined;
  all(...params: SqlParam[]): Array<Record<string, unknown>>;
  run(...params: SqlParam[]): unknown;
  iterate(...params: SqlParam[]): IterableIterator<Record<string, unknown>>;
}

export interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export type DatabaseSyncCtor = new (path: string, opts?: { readOnly?: boolean }) => SqliteDb;

export interface TimeBounds {
  range: string;
  startMs: number;
  endMs: number;
  hasUpperBound: boolean;
}

export interface SqlFilter {
  sql: string;
  params: SqlParam[];
}

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    const getBuiltin = (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const mod = (getBuiltin?.('node:sqlite') || createRequire(import.meta.url)('node:sqlite')) as {
      DatabaseSync?: DatabaseSyncCtor;
    };
    return mod?.DatabaseSync || null;
  } catch {
    return null;
  }
}

export const DatabaseSync: DatabaseSyncCtor | null = loadDatabaseSync();

export function openTelemetryDb(usageDbPath: string): SqliteDb | null {
  if (!DatabaseSync) return null;
  mkdirSync(dirname(usageDbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(usageDbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA cache_size = -512;
    PRAGMA mmap_size = 0;
    PRAGMA temp_store = DEFAULT;
    PRAGMA wal_autocheckpoint = 200;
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
      cache_drop INTEGER NOT NULL DEFAULT 0,
      sig TEXT NOT NULL DEFAULT '',
      is_duplicate INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_requests_ts ON requests(ts_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_requests_conv ON requests(conversation_id, idx);
    CREATE INDEX IF NOT EXISTS idx_requests_day ON requests(day);
    CREATE INDEX IF NOT EXISTS idx_requests_model ON requests(model);
  `);

  const verRow = db.prepare('PRAGMA user_version').get();
  const curVer = Number(verRow?.user_version) || 0;
  if (curVer < 3) {
    const cols = new Set(db.prepare('PRAGMA table_info(requests)').all().map(c => String(c.name || '')));
    if (!cols.has('account_email')) db.exec("ALTER TABLE requests ADD COLUMN account_email TEXT NOT NULL DEFAULT '';");
    if (!cols.has('error_msg')) db.exec("ALTER TABLE requests ADD COLUMN error_msg TEXT NOT NULL DEFAULT '';");
    if (!cols.has('retries')) db.exec('ALTER TABLE requests ADD COLUMN retries INTEGER NOT NULL DEFAULT 0;');
    db.exec('DELETE FROM file_cursors; DELETE FROM requests; PRAGMA user_version = 3;');
  }
  if (curVer < 5) {
    const cols = new Set(db.prepare('PRAGMA table_info(requests)').all().map(c => String(c.name || '')));
    if (!cols.has('sig')) db.exec("ALTER TABLE requests ADD COLUMN sig TEXT NOT NULL DEFAULT '';");
    if (!cols.has('is_duplicate')) db.exec('ALTER TABLE requests ADD COLUMN is_duplicate INTEGER NOT NULL DEFAULT 0;');
    db.exec(`
      UPDATE requests
      SET sig = CASE
        WHEN (input_tokens + cache_read_tokens + output_tokens) > 0
        THEN model || '|' || idx || '|' || CAST(ROUND(ts_ms / 10000.0) AS INTEGER) || '|' || input_tokens || '|' || cache_read_tokens || '|' || output_tokens || '|' || COALESCE(ttft_ms, -1) || '|' || COALESCE(streaming_ms, -1)
        ELSE ''
      END;
      CREATE INDEX IF NOT EXISTS idx_requests_sig ON requests(sig);
      CREATE INDEX IF NOT EXISTS idx_requests_dedup_ts ON requests(is_duplicate, ts_ms DESC);
      UPDATE requests SET is_duplicate = 0;
      UPDATE requests SET is_duplicate = 1
      WHERE sig != '' AND rowid NOT IN (
        SELECT MIN(rowid) FROM requests WHERE sig != '' GROUP BY sig
      );
      DELETE FROM file_cursors;
      PRAGMA user_version = 5;
    `);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_requests_account_ts ON requests(account_email, ts_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_requests_sig ON requests(sig);
    CREATE INDEX IF NOT EXISTS idx_requests_dedup_ts ON requests(is_duplicate, ts_ms DESC);
  `);
  return db;
}

export function buildRequestSig(
  model: string,
  idx: number,
  tsMs: number,
  inputTokens: number,
  cacheReadTokens: number,
  outputTokens: number,
  ttftMs: number | null,
  streamingMs: number | null
): string {
  if ((inputTokens + cacheReadTokens + outputTokens) <= 0) return '';
  const tsBucket = Math.round(tsMs / 10_000);
  return `${model}|${idx}|${tsBucket}|${inputTokens}|${cacheReadTokens}|${outputTokens}|${ttftMs ?? -1}|${streamingMs ?? -1}`;
}

export function reconcileRequestDuplicates(
  db: SqliteDb,
  touchedSigs?: ReadonlySet<string> | readonly string[]
): void {
  try {
    if (touchedSigs) {
      const list = Array.isArray(touchedSigs) ? touchedSigs : [...touchedSigs];
      if (!list.length) return;
      const keepStmt = db.prepare('SELECT MIN(rowid) AS keepId FROM requests WHERE sig = ?');
      const updStmt = db.prepare(
        'UPDATE requests SET is_duplicate = CASE WHEN rowid = ? THEN 0 ELSE 1 END WHERE sig = ? AND is_duplicate != (CASE WHEN rowid = ? THEN 0 ELSE 1 END)'
      );
      db.exec('BEGIN');
      try {
        for (const sig of list) {
          if (!sig) continue;
          const row = keepStmt.get(sig);
          const keepId = row?.keepId;
          if (keepId !== null && keepId !== undefined) updStmt.run(keepId as SqlParam, sig, keepId as SqlParam);
        }
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch {}
        throw err;
      }
      return;
    }
    db.exec(`
      UPDATE requests SET is_duplicate = 0
      WHERE is_duplicate != 0 AND (sig = '' OR rowid IN (SELECT MIN(rowid) FROM requests WHERE sig != '' GROUP BY sig));
      UPDATE requests SET is_duplicate = 1
      WHERE is_duplicate = 0 AND sig != '' AND rowid NOT IN (SELECT MIN(rowid) FROM requests WHERE sig != '' GROUP BY sig);
    `);
  } catch {}
}

export function toDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtSlashDate(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function fmtShortAxis(ms: number, spanMs: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  if (spanMs <= 36 * 3600_000) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

export function fmtBucketRange(startMs: number, endMs: number): string {
  const s = new Date(startMs);
  const e = new Date(endMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const d1 = `${s.getMonth() + 1}/${s.getDate()}`;
  const d2 = `${e.getMonth() + 1}/${e.getDate()}`;
  const t1 = `${pad(s.getHours())}:${pad(s.getMinutes())}`;
  const t2 = `${pad(e.getHours())}:${pad(e.getMinutes())}`;
  if (d1 === d2) return `${d1} ${t1} - ${t2}`;
  return `${d1} ${t1} - ${d2} ${t2}`;
}

export function fileStamp(dbPath: string): string {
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

export function percentile(sortedNums: readonly number[], p: number): number | null {
  if (!sortedNums.length) return null;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.floor(sortedNums.length * p)));
  return sortedNums[idx];
}

export function rangeCutoffMs(range: string, nowMs = Date.now()): number {
  if (range === '24h') return nowMs - 24 * 3600_000;
  if (range === 'today') {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === 'week') {
    const d = new Date(nowMs);
    const diff = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diff);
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

export function resolveTimeBounds(
  range: string | undefined,
  fromMs: number | string | null | undefined,
  toMs: number | string | null | undefined,
  nowMs = Date.now()
): TimeBounds {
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

export function buildTimeFilterSql(bounds: TimeBounds): SqlFilter {
  if (bounds.hasUpperBound) {
    return { sql: 'ts_ms >= ? AND ts_ms <= ?', params: [bounds.startMs, bounds.endMs] };
  }
  return { sql: 'ts_ms >= ?', params: [bounds.startMs] };
}

export function buildAccountFilterSql(account?: string): SqlFilter {
  const raw = String(account || 'all').trim().toLowerCase();
  if (!raw || raw === 'all') return { sql: '', params: [] };
  if (raw === '__unattributed__') return { sql: " AND (account_email IS NULL OR account_email = '')", params: [] };
  return { sql: ' AND account_email = ?', params: [raw] };
}

import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import type { ConversationSummaryRecord } from '../types/memory.ts';

interface SqliteStatementLike {
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

type DatabaseSyncCtor = new (path: string, opts?: Record<string, unknown>) => SqliteDbLike;

let cachedCtor: DatabaseSyncCtor | null = null;
function loadDatabaseSync(): DatabaseSyncCtor | null {
  if (cachedCtor) return cachedCtor;
  try {
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => { DatabaseSync?: DatabaseSyncCtor } | undefined }).getBuiltinModule;
    const mod = getBuiltin?.('node:sqlite') || (createRequire(import.meta.url)('node:sqlite') as { DatabaseSync?: DatabaseSyncCtor });
    cachedCtor = mod?.DatabaseSync ?? null;
  } catch {
    cachedCtor = null;
  }
  return cachedCtor;
}

const EMPTY_PATHS: string[] = [];
const cacheByDir = new Map<string, { ts: number; sig: string; map: Map<string, ConversationSummaryRecord> }>();

function decodeWorkspaceUri(uri = ''): string {
  const s = String(uri || '').trim();
  if (!s) return '';
  let raw = s;
  if (/^file:\/\//i.test(raw)) {
    raw = raw.slice('file://'.length);
    try { raw = decodeURIComponent(raw); } catch {}
    if (/^localhost\//i.test(raw)) raw = raw.slice('localhost'.length);
  }
  return raw.replace(/^[\\/]([A-Za-z]:[\\/])/, '$1').replace(/[\\/]+$/, '');
}

function parseWorkspaceUris(raw = ''): string[] {
  const s = String(raw || '').trim();
  if (!s) return [];
  try {
    const arr = JSON.parse(s);
    if (Array.isArray(arr)) return [...new Set(arr.map(x => decodeWorkspaceUri(String(x || ''))).filter(Boolean))];
  } catch {}
  const one = decodeWorkspaceUri(s);
  return one ? [one] : [];
}

function parseSqlDateMs(raw = ''): number {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function readConversationSummaryIndex(
  appDataDir: string,
  nowMs = Date.now(),
  limit = 320
): Map<string, ConversationSummaryRecord> {
  if (!appDataDir) return new Map();
  const dbPath = join(appDataDir, 'conversation_summaries.db');
  if (!existsSync(dbPath)) return new Map();

  let sig = '';
  try {
    const stMain = statSync(dbPath);
    const walPath = `${dbPath}-wal`;
    const walMtime = existsSync(walPath) ? statSync(walPath).mtimeMs : 0;
    sig = `${stMain.mtimeMs}:${stMain.size}:${walMtime}`;
  } catch {
    return new Map();
  }

  const cached = cacheByDir.get(appDataDir);
  if (cached && cached.sig === sig) return cached.map;

  const map = new Map<string, ConversationSummaryRecord>();
  const projectNameById = new Map<string, string>();
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) return map;

  let db: SqliteDbLike | null = null;
  try {
    db = new DatabaseSync(dbPath, { open: true, readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 120;'); } catch {}

    const rows = db.prepare(`
      SELECT conversation_id, title, preview, workspace_uris, project_id, parent_conversation_id, status, last_modified_time
      FROM conversation_summaries
      WHERE parent_conversation_id IS NULL OR parent_conversation_id = ''
      ORDER BY last_modified_time DESC
      LIMIT ?
    `).all(limit);

    const seenRowIds = new Set(rows.map(r => String(r.conversation_id || '')).filter(Boolean));
    try {
      const subRows = db.prepare(`
        SELECT conversation_id, parent_conversation_id, status, last_modified_time
        FROM conversation_summaries
        WHERE parent_conversation_id IS NOT NULL AND parent_conversation_id != ''
        ORDER BY last_modified_time DESC
        LIMIT 1200
      `).all();
      for (const sr of subRows) {
        const cid = String(sr?.conversation_id || '').trim();
        const pid = String(sr?.parent_conversation_id || '').trim();
        if (!cid || !pid || seenRowIds.has(cid)) continue;
        seenRowIds.add(cid);
        map.set(cid, {
          id: cid,
          title: '',
          projectId: '',
          projectName: '',
          workspacePaths: EMPTY_PATHS,
          parentId: pid,
          status: String(sr.status || '').trim(),
          updatedAtMs: parseSqlDateMs(String(sr.last_modified_time || ''))
        });
      }
    } catch {}
    try {
      const projRows = db.prepare(`
        SELECT conversation_id, title, preview, workspace_uris, project_id, parent_conversation_id, status, last_modified_time
        FROM conversation_summaries
        WHERE (parent_conversation_id IS NULL OR parent_conversation_id = '')
          AND project_id IS NOT NULL AND project_id != '' AND project_id != 'outside-of-project'
          AND workspace_uris IS NOT NULL AND workspace_uris != '' AND workspace_uris != '[]'
        GROUP BY project_id
        HAVING MAX(last_modified_time)
        LIMIT 80
      `).all();
      for (const pr of projRows) {
        const cid = String(pr?.conversation_id || '');
        if (cid && !seenRowIds.has(cid)) {
          seenRowIds.add(cid);
          rows.push(pr);
        }
      }
    } catch {}

    const ftsProjectByConv = new Map<string, string>();
    const ids = rows.map(r => String(r.conversation_id || '')).filter(Boolean);
    if (ids.length > 0) {
      try {
        const placeholders = ids.map(() => '?').join(',');
        const ftsRows = db.prepare(`
          SELECT DISTINCT conversation_id, project, workspace
          FROM conversations_fts
          WHERE conversation_id IN (${placeholders}) AND (project != '' OR workspace != '')
        `).all(...ids);
        for (const fr of ftsRows) {
          const cid = String(fr.conversation_id || '');
          const pName = String(fr.project || fr.workspace || '').trim();
          if (cid && pName && !ftsProjectByConv.has(cid)) ftsProjectByConv.set(cid, pName);
        }
      } catch {}
    }

    for (const r of rows) {
      const id = String(r.conversation_id || '').trim();
      if (!id) continue;
      const rawProjectId = String(r.project_id || '').trim();
      const isOutside = !rawProjectId || rawProjectId === 'outside-of-project';
      const projectId = isOutside ? '' : rawProjectId;
      const workspacePaths = parseWorkspaceUris(String(r.workspace_uris || ''));
      const ftsProj = ftsProjectByConv.get(id) || '';
      const wsBase = workspacePaths[0] ? basename(workspacePaths[0]) : '';
      const projectName = isOutside ? '' : (ftsProj || wsBase || '');
      if (projectId && projectName && !projectNameById.has(projectId)) projectNameById.set(projectId, projectName);
      const title = String(r.title || '').trim() || String(r.preview || '').trim();
      map.set(id, {
        id,
        title,
        projectId,
        projectName,
        workspacePaths,
        parentId: String(r.parent_conversation_id || '').trim(),
        status: String(r.status || '').trim(),
        updatedAtMs: parseSqlDateMs(String(r.last_modified_time || ''))
      });
    }

    for (const rec of map.values()) {
      if (rec.projectId && !rec.projectName && projectNameById.has(rec.projectId)) {
        rec.projectName = projectNameById.get(rec.projectId) || '';
      }
    }
  } catch {
    if (cached?.map) return cached.map;
    return map;
  } finally {
    try { db?.exec('PRAGMA shrink_memory;'); } catch {}
    try { db?.close(); } catch {}
  }

  if (cacheByDir.size >= 2 && !cacheByDir.has(appDataDir)) cacheByDir.clear();
  cacheByDir.set(appDataDir, { ts: nowMs, sig, map });
  return map;
}

export function resolveRootSummary(
  indexMap: Map<string, ConversationSummaryRecord> | null | undefined,
  convId: string
): ConversationSummaryRecord | null {
  if (!indexMap || !convId) return null;
  let cur = indexMap.get(convId) || null;
  let guard = 0;
  while (cur && cur.parentId && indexMap.has(cur.parentId) && guard < 8) {
    cur = indexMap.get(cur.parentId) || null;
    guard += 1;
  }
  return cur;
}

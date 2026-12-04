import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

let DatabaseSyncCtor = null;
function loadDatabaseSync() {
  if (DatabaseSyncCtor) return DatabaseSyncCtor;
  try {
    const mod = process.getBuiltinModule?.('node:sqlite') || createRequire(import.meta.url)('node:sqlite');
    DatabaseSyncCtor = mod?.DatabaseSync || null;
  } catch {
    DatabaseSyncCtor = null;
  }
  return DatabaseSyncCtor;
}

const INDEX_TTL_MS = 4000;
const cacheByDir = new Map();

function decodeWorkspaceUri(uri = '') {
  const s = String(uri || '').trim();
  if (!s) return '';
  let raw = s;
  if (raw.startsWith('file://')) {
    raw = raw.slice('file://'.length);
    try { raw = decodeURIComponent(raw); } catch {}
  }
  return raw.replace(/\/+$/, '');
}

function parseWorkspaceUris(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return [];
  try {
    const arr = JSON.parse(s);
    if (Array.isArray(arr)) {
      return [...new Set(arr.map(decodeWorkspaceUri).filter(Boolean))];
    }
  } catch {}
  const one = decodeWorkspaceUri(s);
  return one ? [one] : [];
}

function parseSqlDateMs(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * 短生命周期只读查询 Antigravity 原生 conversation_summaries.db，
 * 读完立即 close() 杜绝 SQLite FD 泄漏，并按 mtime + TTL 缓存。
 */
export function readConversationSummaryIndex(appDataDir, nowMs = Date.now(), limit = 320) {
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
  if (cached && (cached.sig === sig || nowMs - cached.ts < INDEX_TTL_MS)) {
    return cached.map;
  }

  const map = new Map();
  const projectNameById = new Map();
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) return map;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { open: true, readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 120;'); } catch {}

    const rows = db.prepare(`
      SELECT conversation_id, title, preview, workspace_uris, project_id, parent_conversation_id, status, last_modified_time
      FROM conversation_summaries
      ORDER BY last_modified_time DESC
      LIMIT ?
    `).all(limit);

    // 补充查出全部正式项目各自最新的一条顶层会话，防止高频子代理记录把老项目挤出索引
    const seenRowIds = new Set(rows.map(r => r.conversation_id).filter(Boolean));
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
        if (pr?.conversation_id && !seenRowIds.has(pr.conversation_id)) {
          seenRowIds.add(pr.conversation_id);
          rows.push(pr);
        }
      }
    } catch {}

    // 轻量读取 FTS 里的真实项目显示名（仅取最近命中行中非空 project）
    const ftsProjectByConv = new Map();
    const ids = rows.map(r => r.conversation_id).filter(Boolean);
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
          if (cid && pName && !ftsProjectByConv.has(cid)) {
            ftsProjectByConv.set(cid, pName);
          }
        }
      } catch {}
    }

    for (const r of rows) {
      const id = String(r.conversation_id || '').trim();
      if (!id) continue;
      const rawProjectId = String(r.project_id || '').trim();
      const isOutside = !rawProjectId || rawProjectId === 'outside-of-project';
      const projectId = isOutside ? '' : rawProjectId;
      const workspacePaths = parseWorkspaceUris(r.workspace_uris);
      const ftsProj = ftsProjectByConv.get(id) || '';
      const wsBase = workspacePaths[0] ? basename(workspacePaths[0]) : '';
      const projectName = isOutside ? '' : (ftsProj || wsBase || '');
      if (projectId && projectName && !projectNameById.has(projectId)) {
        projectNameById.set(projectId, projectName);
      }
      const title = String(r.title || '').trim() || String(r.preview || '').trim();
      map.set(id, {
        id,
        title,
        projectId,
        projectName,
        workspacePaths,
        parentId: String(r.parent_conversation_id || '').trim(),
        status: String(r.status || '').trim(),
        updatedAtMs: parseSqlDateMs(r.last_modified_time)
      });
    }

    // 用同 projectId 下已解析的项目名反哺未写 FTS 的新会话
    for (const rec of map.values()) {
      if (rec.projectId && !rec.projectName && projectNameById.has(rec.projectId)) {
        rec.projectName = projectNameById.get(rec.projectId);
      }
    }
  } catch {
    if (cached?.map) return cached.map;
    return map;
  } finally {
    try { db?.close(); } catch {}
  }

  cacheByDir.set(appDataDir, { ts: nowMs, sig, map });
  return map;
}

/**
 * 若命中子代理会话 ID，沿 parentId 上溯至顶层主会话，
 * 确保子代理启动的构建/服务进程自动归属到用户可见的主会话与项目下。
 */
export function resolveRootSummary(indexMap, convId) {
  if (!indexMap || !convId) return null;
  let cur = indexMap.get(convId) || null;
  let guard = 0;
  while (cur && cur.parentId && indexMap.has(cur.parentId) && guard < 8) {
    cur = indexMap.get(cur.parentId);
    guard += 1;
  }
  return cur;
}

import { canonicalModelDisplayName } from './pricing.ts';
import type { SqlParam } from './sqlite.ts';
import { buildAccountFilterSql, buildTimeFilterSql, resolveTimeBounds } from './sqlite.ts';
import type { TelemetryRuntimeContext } from './sync.ts';

export interface RequestsQueryOptions {
  page?: number | string;
  pageSize?: number | string;
  range?: string;
  fromMs?: number | string | null;
  toMs?: number | string | null;
  account?: string;
  model?: string;
  status?: string;
  onlyCacheDrop?: boolean;
  search?: string;
  conversationId?: string;
}

export function queryRequests(
  ctx: TelemetryRuntimeContext,
  {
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
  }: RequestsQueryOptions = {}
): { total: number; page: number; pageSize: number; items: Array<Record<string, unknown>>; models: string[] } {
  const store = ctx.ensureOpen();
  const safeSize = Math.min(100, Math.max(5, Number.parseInt(String(pageSize), 10) || 20));
  if (!store) return { total: 0, page: 1, pageSize: safeSize, items: [], models: [] };
  const safePage = Math.max(1, Number.parseInt(String(page), 10) || 1);
  const where: string[] = [];
  const params: SqlParam[] = [];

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
  const allDistinctModels = store
    .prepare('SELECT DISTINCT model FROM requests WHERE is_duplicate = 0 ORDER BY model ASC')
    .all()
    .map(r => String(r.model || ''))
    .filter(Boolean);
  if (model) {
    const targetCanon = canonicalModelDisplayName(model);
    const matched = allDistinctModels.filter(m => m === model || canonicalModelDisplayName(m) === model || canonicalModelDisplayName(m) === targetCanon);
    if (matched.length > 1) {
      where.push(`model IN (${matched.map(() => '?').join(', ')})`);
      params.push(...matched);
    } else {
      where.push('model = ?');
      params.push(matched[0] || model);
    }
  }
  if (onlyCacheDrop || status === 'drop') where.push('cache_drop = 1');
  else if (status === 'error') where.push("error_msg != ''");
  else if (status === 'ok') where.push("error_msg = '' AND cache_drop = 0");
  if (conversationId) {
    where.push('conversation_id = ?');
    params.push(conversationId);
  } else {
    where.push('is_duplicate = 0');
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

  const canonSet = new Set<string>();
  for (const m of allDistinctModels) {
    const canon = canonicalModelDisplayName(m);
    if (canon && canon !== 'Unknown Model') canonSet.add(canon);
  }
  const models = [...canonSet].sort((a, b) => a.localeCompare(b));
  return { total, page: safePage, pageSize: safeSize, items, models };
}

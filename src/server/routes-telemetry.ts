import { fetchLiveQuotaFromLanguageServer } from '../modules/telemetry/ls-quota.ts';
import { searchConversations } from '../modules/telemetry/search.ts';
import { sendJson } from './http-utils.ts';
import type { RouteContext } from './types.ts';

export async function handleTelemetryRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, url, configStore, cdpHub } = ctx;
  if ((req.method || 'GET') !== 'GET') return false;

  if (url.pathname === '/api/usage') {
    const store = ctx.getTelemetry();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    store?.syncActiveIfStale({ force: forceRefresh, minIntervalMs: 5000, maxFiles: 12 });
    const range = url.searchParams.get('range') || configStore.get().overviewRange || 'today';
    const fromMs = url.searchParams.get('from');
    const toMs = url.searchParams.get('to');
    const account = url.searchParams.get('account') || 'all';
    const spMod = ctx.getSpotlight();
    if (forceRefresh && spMod) await spMod.refresh(true).catch(() => null);
    const spSnap = spMod?.getSnapshot?.();
    const runningFromList = Array.isArray(spSnap?.sessions)
      ? spSnap.sessions.filter(s => s?.status === 'running').length
      : -1;
    const liveRunningCount = runningFromList >= 0
      ? runningFromList
      : Math.max(0, Number(spSnap?.counts?.active || 0) - Number(spSnap?.counts?.waiting || 0));
    sendJson(res, 200, store ? store.getDashboard({ range, fromMs, toMs, account, liveRunningCount }) : { available: false, range, account });
    return true;
  }

  if (url.pathname === '/api/quota') {
    const store = ctx.getTelemetry();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    store?.syncActiveIfStale({ force: forceRefresh, minIntervalMs: 5000, maxFiles: 12 });
    const lsLive = await fetchLiveQuotaFromLanguageServer({ forceRefresh }).catch(() => null);
    const live = lsLive?.available
      ? lsLive
      : (await cdpHub.inspectUserQuota({ forceRefresh }).catch(() => null)) || lsLive;
    if (store) {
      sendJson(res, 200, store.getQuotaDashboard(live));
      return true;
    }
    const groups = (live?.groups || []).map((g, idx) => {
      const name = String(g.displayName || '');
      const key = /gemini/i.test(name) ? 'gemini' : (/claude|gpt/i.test(name) ? 'claude' : `group-${idx}`);
      const pick = (win: '5h' | 'weekly') => {
        const b = (g.buckets || []).find(item => (item?.window === 'weekly' ? 'weekly' : '5h') === win);
        if (!b || b.remainingFraction == null) return null;
        const frac = Math.max(0, Math.min(1, Number(b.remainingFraction)));
        return {
          bucketId: b.bucketId || `${key}-${win}`,
          window: win,
          remainingFraction: frac,
          remainingPct: Number((frac * 100).toFixed(1)),
          resetTimeMs: Number.isFinite(b.resetTimeMs) ? Number(b.resetTimeMs) : null
        };
      };
      return { key, displayName: name, rawName: name, weekly: pick('weekly'), fiveH: pick('5h') };
    }).filter(g => g.weekly || g.fiveH);
    const tierName = String(live?.userTier?.name || '').trim();
    sendJson(res, 200, {
      available: Boolean(live?.available && groups.length > 0),
      source: live?.source || 'disabled',
      email: String(live?.email || ''),
      name: String(live?.name || ''),
      subscription: tierName ? { tierId: String(live?.userTier?.id || ''), tierName, label: tierName, shortLabel: tierName.replace(/^Google\s+/i, '') } : null,
      groups,
      fetchedAt: live?.fetchedAt || Date.now()
    });
    return true;
  }

  if (url.pathname === '/api/usage/requests') {
    const store = ctx.getTelemetry();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    store?.syncActiveIfStale({ force: forceRefresh, minIntervalMs: 5000, maxFiles: 12 });
    const out = store
      ? store.queryRequests({
          page: url.searchParams.get('page') ?? undefined,
          pageSize: url.searchParams.get('pageSize') ?? undefined,
          range: url.searchParams.get('range') || 'all',
          fromMs: url.searchParams.get('from'),
          toMs: url.searchParams.get('to'),
          account: url.searchParams.get('account') || 'all',
          model: url.searchParams.get('model') || '',
          status: url.searchParams.get('status') || 'all',
          onlyCacheDrop: url.searchParams.get('onlyCacheDrop') === '1',
          search: url.searchParams.get('search') || '',
          conversationId: url.searchParams.get('conversationId') || ''
        })
      : { total: 0, page: 1, pageSize: 25, items: [] };
    sendJson(res, 200, out);
    return true;
  }

  if (url.pathname === '/api/usage/session') {
    const store = ctx.getTelemetry();
    const cid = String(url.searchParams.get('id') || '').trim();
    const detailed = url.searchParams.get('detailed') !== '0';
    const data = store && cid ? store.getSessionSummary(cid, null, { detailed }) : null;
    sendJson(res, 200, { ok: Boolean(data), session: data });
    return true;
  }

  if (url.pathname === '/api/search') {
    const q = url.searchParams.get('q') || '';
    sendJson(res, 200, searchConversations(q));
    return true;
  }

  return false;
}

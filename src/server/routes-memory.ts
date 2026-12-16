import { applyMemoryPreset } from '../core/config.ts';
import { getLaunchAgentStatus, runLaunchAgentOnce, setLaunchAgentEnabled } from '../modules/memory-guard/launchd.ts';
import { readJsonBody, sendJson } from './http-utils.ts';
import type { RouteContext } from './types.ts';

export async function handleMemoryAndSpotlightRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, url, configStore, cdpHub } = ctx;
  const method = req.method || 'GET';

  if (method === 'POST' && url.pathname === '/api/memory/preset') {
    const body = await readJsonBody(req);
    const presetPatch = applyMemoryPreset(typeof body.preset === 'string' ? body.preset : '');
    const config = configStore.update({ memory: presetPatch });
    ctx.getMemoryGuard()?.applyLauncherGuard();
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/memory/heaps') {
    const memMod = ctx.getMemoryGuard();
    sendJson(res, 200, memMod ? await memMod.inspectHeaps() : { available: false, pages: [], totalUsedMb: 0 });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/gc') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const targetId = typeof body.targetId === 'string' && body.targetId ? body.targetId : null;
    const resGc = memMod ? await memMod.triggerGc(targetId) : { ok: false, reason: 'module_disabled' };
    sendJson(res, 200, resGc);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/close-page') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.closeWebviewPage(String(body.targetId || '')) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/close-idle-pages') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.closeIdleWebviewPages({ includeLocalPreviews: Boolean(body.includeLocalPreviews) }) : { ok: false, closedCount: 0, closedTitles: [], error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/purge-silent') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.purgeMemorySilently({ includeLocalPreviews: body.includeLocalPreviews !== false }) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/reload-hub') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.reloadInterfaceToFreeMemory({ includeLocalPreviews: body.includeLocalPreviews !== false }) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/restart-app') {
    const body = await readJsonBody(req);
    const out = await ctx.cdpBootstrap.triggerManualRelaunch({ allowBusy: Boolean(body.allowBusy) });
    sendJson(res, out.ok ? 200 : (out.busy ? 409 : 400), out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/maintain') {
    const memMod = ctx.getMemoryGuard();
    sendJson(res, 200, memMod ? await memMod.runMaintenance({ manual: true }) : { ok: false });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/relieve') {
    const memMod = ctx.getMemoryGuard();
    sendJson(res, 200, memMod ? await memMod.relievePressure() : { ok: false, error: '模块未启用' });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/memory/hotspots') {
    const memMod = ctx.getMemoryGuard();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    sendJson(res, 200, memMod ? await memMod.getHotspots({ refresh: forceRefresh }) : { brainHotspots: [], eligibleBrainCount: 0, cliDbCount: 0, staleCliDbsCount: 0 });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/archive-conv') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.archiveConversation(String(body.conversationId || '')) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/heal-launcher') {
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.applyLauncherGuard() : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/memory/archives') {
    const memMod = ctx.getMemoryGuard();
    sendJson(res, 200, memMod ? memMod.getArchives() : { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/restore-archive') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? await memMod.restoreArchive(String(body.archiveId || '')) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/terminate-task') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? memMod.terminateSessionTask(body.pid) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/terminate-tasks') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const pids = Array.isArray(body.pids) ? body.pids : [];
    const out = memMod ? memMod.terminateSessionTasks(pids) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/restart-sidecar') {
    const body = await readJsonBody(req);
    const memMod = ctx.getMemoryGuard();
    const out = memMod ? memMod.restartSidecar(body.pid) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/memory/launchd') {
    sendJson(res, 200, await getLaunchAgentStatus());
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/launchd') {
    const body = await readJsonBody(req);
    const out = await setLaunchAgentEnabled(Boolean(body.enabled));
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/memory/launchd/run') {
    const out = await runLaunchAgentOnce();
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/spotlight/focus') {
    const body = await readJsonBody(req);
    const spMod = ctx.getSpotlight();
    const out = spMod ? await spMod.focusConversation(String(body.id || '')) : { ok: false, error: '模块未启用' };
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/spotlight/priority') {
    const body = await readJsonBody(req);
    const spMod = ctx.getSpotlight();
    const telemetry = spMod ? spMod.requestPriorityTelemetry(String(body.id || '')) : null;
    sendJson(res, 200, { ok: Boolean(telemetry), telemetry });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/spotlight/ack') {
    const body = await readJsonBody(req);
    ctx.getSpotlight()?.acknowledgeCompleted(String(body.id || ''));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/spotlight/ack-all') {
    const cleared = ctx.getSpotlight()?.acknowledgeAllCompleted() || 0;
    sendJson(res, 200, { ok: true, cleared });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/spotlight/progress') {
    const id = (url.searchParams.get('id') || '').trim();
    const spMod = ctx.getSpotlight();
    const progress = spMod && id ? spMod.getTaskProgress(id) : null;
    if (!progress) {
      sendJson(res, 404, { ok: false, error: 'Conversation progress unavailable' });
      return true;
    }
    sendJson(res, 200, progress);
    return true;
  }

  return false;
}

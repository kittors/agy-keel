import { execFile } from 'node:child_process';
import { exportConfigBundle, parseImportedConfigBundle } from '../core/config.ts';
import {
  inspectDockLauncherStatus,
  restoreDockToOriginal,
  switchDockToKeelLauncher
} from '../core/dock-launcher.ts';
import {
  createDirectCdpLauncher,
  inspectDirectCdpLauncher,
  removeDirectCdpLauncher
} from '../core/launcher.ts';
import { CONFIG_PATH } from '../core/paths.ts';
import { buildRemoteClientSlice } from '../modules/workspace/enhancer-manifest.ts';
import { syncManagedSessionRules } from '../modules/workspace/rules-manager.ts';
import { readJsonBody, readRawBody, sendHtml, sendJson } from './http-utils.ts';
import type { RouteContext } from './types.ts';

export async function handleConfigAndSystemRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, url, version, authToken, configStore, registry, cdpHub, cdpBootstrap, updateChecker } = ctx;
  const method = req.method || 'GET';

  if (method === 'GET' && url.pathname === '/') {
    if (url.searchParams.get('view') === 'settings') {
      const { renderSettingsViewHtml } = await import('../ui/settings/index.ts');
      sendHtml(res, renderSettingsViewHtml({ authToken, version, embedded: true }));
      return true;
    }
    const tab = url.searchParams.get('tab') || 'usage';
    const { renderAuxPanelHtml } = await import('../ui/aux-panel/index.ts');
    sendHtml(res, renderAuxPanelHtml({ authToken, version, initialTab: tab }));
    return true;
  }

  if (method === 'GET' && url.pathname === '/settings') {
    const embedded = url.searchParams.get('embedded') === '1';
    const { renderSettingsViewHtml } = await import('../ui/settings/index.ts');
    sendHtml(res, renderSettingsViewHtml({ authToken, version, embedded }));
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/client/slice') {
    const name = String(url.searchParams.get('name') || '').trim();
    const slice = name ? buildRemoteClientSlice(name) : null;
    if (!slice) {
      sendJson(res, 404, { ok: false, error: 'Unknown slice' });
      return true;
    }
    sendJson(res, 200, { ok: true, name: slice.name, hash: slice.hash, bytes: slice.bytes, code: slice.code });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/state') {
    const memMod = ctx.getMemoryGuard();
    const spMod = ctx.getSpotlight();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const memorySnap = memMod
      ? (forceRefresh ? await memMod.refresh().catch(() => memMod.getSnapshot()) : memMod.getSnapshot())
      : null;
    sendJson(res, 200, {
      version,
      config: configStore.get(),
      modules: registry.stats(),
      cdp: { ...cdpHub.getStatus(), bootstrap: cdpBootstrap.getStatus() },
      memory: memorySnap,
      history: memMod?.getHistory() || [],
      spotlight: spMod?.getSnapshot() || null
    });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config') {
    const patch = await readJsonBody(req);
    const config = configStore.update(patch);
    await registry.reconcile(config);
    if (configStore.configPath === CONFIG_PATH) syncManagedSessionRules(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/config/export') {
    sendJson(res, 200, exportConfigBundle(configStore.get(), version));
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config/import') {
    const raw = await readRawBody(req, 131072);
    const imported = parseImportedConfigBundle(raw);
    const config = configStore.save(imported);
    await registry.reconcile(config);
    if (configStore.configPath === CONFIG_PATH) syncManagedSessionRules(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config/reset') {
    const config = configStore.reset();
    await registry.reconcile(config);
    if (configStore.configPath === CONFIG_PATH) syncManagedSessionRules(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/launcher') {
    const dock = await inspectDockLauncherStatus();
    sendJson(res, 200, { ...inspectDirectCdpLauncher(), dock });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/launcher') {
    const body = await readJsonBody(req);
    const cfg = configStore.get();
    let opRes: { ok: boolean; error?: string } = { ok: true };
    if (body.action === 'dock-enable') {
      opRes = await switchDockToKeelLauncher({ gomemlimit: cfg.memory.gomemlimit, gogc: cfg.memory.gogc });
    } else if (body.action === 'dock-restore') {
      opRes = await restoreDockToOriginal();
    } else if (body.action === 'remove') {
      await restoreDockToOriginal().catch(() => {});
      removeDirectCdpLauncher();
    } else {
      createDirectCdpLauncher({ gomemlimit: cfg.memory.gomemlimit, gogc: cfg.memory.gogc });
    }
    const dock = await inspectDockLauncherStatus();
    sendJson(res, 200, { ok: opRes.ok, error: opRes.error, launcher: { ...inspectDirectCdpLauncher(), dock } });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/cdp/relaunch') {
    const body = await readJsonBody(req);
    const result = await cdpBootstrap.triggerManualRelaunch({ allowBusy: Boolean(body.allowBusy) });
    sendJson(res, 200, result);
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/updates/check') {
    const force = url.searchParams.get('force') === '1';
    sendJson(res, 200, await updateChecker.check({ force }));
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/updates/status') {
    sendJson(res, 200, updateChecker.getStatus());
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/updates/apply') {
    const body = await readJsonBody(req);
    const out = await updateChecker.apply({ force: Boolean(body.force) });
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/open-url') {
    const body = await readJsonBody(req);
    const rawUrl = String(body.url || '').trim();
    if (!/^https?:\/\/[^\s"'<>]{3,512}$/i.test(rawUrl)) {
      sendJson(res, 400, { ok: false, error: '无效的 HTTP/HTTPS 地址' });
      return true;
    }
    const opener = process.platform === 'darwin' ? 'open' : (process.platform === 'win32' ? 'cmd' : 'xdg-open');
    const args = process.platform === 'win32' ? ['/c', 'start', '', rawUrl] : [rawUrl];
    execFile(opener, args, { timeout: 4000 }, () => {});
    sendJson(res, 200, { ok: true, url: rawUrl });
    return true;
  }

  return false;
}

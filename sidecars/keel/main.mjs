import { execFile } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMemoryPreset,
  createConfigStore,
  exportConfigBundle,
  parseImportedConfigBundle
} from '../../lib/core/config.mjs';
import { buildPluginSidecarBaseUrl, createSharedCdpHub } from '../../lib/core/cdp-hub.mjs';
import { destroyHttpAgents } from '../../lib/core/http-client.mjs';
import {
  createDirectCdpLauncher,
  inspectDirectCdpLauncher,
  removeDirectCdpLauncher
} from '../../lib/core/launcher.mjs';
import { PASTE_ATTACHMENT_DIR, PLUGIN_ROOT } from '../../lib/core/paths.mjs';
import { createModuleRegistry } from '../../lib/core/registry.mjs';
import { createUpdateChecker } from '../../lib/core/updater.mjs';
import { getLaunchAgentStatus, runLaunchAgentOnce, setLaunchAgentEnabled } from '../../lib/modules/memory-guard/launchd.mjs';
import { createQuotaReader } from '../../lib/modules/telemetry/quota.mjs';
import { searchConversations } from '../../lib/modules/telemetry/search.mjs';
import { buildClientInjectionBundle } from '../../lib/modules/workspace/enhancer-manifest.mjs';
import { renderAuxPanelHtml } from '../../lib/ui/aux-panel.mjs';
import { renderSettingsViewHtml } from '../../lib/ui/settings-view.mjs';

const PKG_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();
const VERSION = process.env.AGY_KEEL_VERSION || PKG_VERSION;

function findSidecarPreloadJs(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) {
      try { return readFileSync(file, 'utf8'); } catch {}
    }
  }
  return '';
}

function safeTokenEquals(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function readRawBody(req, maxBytes = 256 * 1024) {
  return new Promise((res, rej) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
        rej(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => res(raw));
    req.on('error', rej);
  });
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const raw = await readRawBody(req, maxBytes);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Private-Network': 'true'
  });
  res.end(body);
}

function sendHtml(res, html) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

export function watchParentExit({
  onParentExit,
  initialParentPid = process.ppid,
  intervalMs = 2000,
  platform = process.platform,
  getPpid = () => process.ppid,
  kill = process.kill
} = {}) {
  if (typeof onParentExit !== 'function' || !Number.isInteger(initialParentPid) || initialParentPid <= 1) {
    return () => {};
  }
  let stopped = false;
  const check = () => {
    if (stopped) return;
    let gone = false;
    if (platform !== 'win32') {
      const cur = getPpid();
      if (!Number.isInteger(cur) || cur <= 1 || cur !== initialParentPid) gone = true;
    }
    if (!gone) {
      try { kill(initialParentPid, 0); }
      catch (err) { if (err?.code === 'ESRCH') gone = true; }
    }
    if (gone) {
      stop();
      onParentExit();
    }
  };
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
  return stop;
}

export async function startKeelMicrokernel({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.ANTIGRAVITY_SIDECAR_PORT || process.env.PORT || 0),
  authToken = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || randomBytes(16).toString('hex'),
  enableCdpLoop = true,
  configStore = createConfigStore()
} = {}) {
  const cdpHub = createSharedCdpHub();
  const registry = createModuleRegistry();
  const quotaReader = createQuotaReader();
  const updateChecker = createUpdateChecker({ currentVersion: VERSION });

  // 按需动态注册 3 大后端引擎：关闭模块时 0 import、0 定时器、0 内存驻留
  registry.register('telemetry', {
    isEnabled: cfg => Boolean(cfg.modules.telemetry || cfg.modules.spotlight || cfg.modules.composerIndicators),
    loader: async () => {
      const mod = await import('../../lib/modules/telemetry/store.mjs');
      return () => mod.createTelemetryStore();
    }
  });

  registry.register('memoryGuard', {
    isEnabled: cfg => Boolean(cfg.modules.memoryGuard),
    loader: async () => {
      const mod = await import('../../lib/modules/memory-guard/service.mjs');
      return () => mod.createMemoryGuardModule({
        configStore,
        cdpHub,
        getSpotlightSnapshot: () => registry.get('spotlight')?.getSnapshot() || null
      });
    }
  });

  registry.register('spotlight', {
    isEnabled: cfg => Boolean(cfg.modules.spotlight),
    loader: async () => {
      const mod = await import('../../lib/modules/spotlight/service.mjs');
      return () => mod.createSpotlightModule({
        configStore,
        cdpHub,
        getTelemetryStore: () => registry.get('telemetry')
      });
    }
  });

  const preloadJs = findSidecarPreloadJs();

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, x-keel-token, x-sidecar-token',
          'Access-Control-Allow-Private-Network': 'true'
        });
        res.end();
        return;
      }

      if (url.pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          name: 'agy-keel',
          version: VERSION,
          rssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
          modules: registry.stats(),
          cdp: cdpHub.getStatus()
        });
        return;
      }

      if (url.pathname === '/preload.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(preloadJs);
        return;
      }

      const providedToken = req.headers['x-sidecar-token'] || req.headers['x-keel-token'] || url.searchParams.get('token') || '';
      const isUiPage = url.pathname === '/' || url.pathname === '/settings';
      if (!isUiPage && authToken && !safeTokenEquals(providedToken, authToken)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/') {
        if (url.searchParams.get('view') === 'settings') {
          sendHtml(res, renderSettingsViewHtml({ authToken, version: VERSION, embedded: true }));
          return;
        }
        const tab = url.searchParams.get('tab') || 'usage';
        sendHtml(res, renderAuxPanelHtml({ authToken, version: VERSION, initialTab: tab }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/settings') {
        const embedded = url.searchParams.get('embedded') === '1';
        sendHtml(res, renderSettingsViewHtml({ authToken, version: VERSION, embedded }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        const memMod = registry.get('memoryGuard');
        const spMod = registry.get('spotlight');
        const forceRefresh = url.searchParams.get('refresh') === '1';
        const memorySnap = memMod
          ? (forceRefresh ? await memMod.refresh().catch(() => memMod.getSnapshot()) : memMod.getSnapshot())
          : null;
        sendJson(res, 200, {
          version: VERSION,
          config: configStore.get(),
          modules: registry.stats(),
          cdp: cdpHub.getStatus(),
          memory: memorySnap,
          history: memMod?.getHistory() || [],
          spotlight: spMod?.getSnapshot() || null
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/config') {
        const patch = await readJsonBody(req);
        const config = configStore.update(patch);
        await registry.reconcile(config);
        cdpHub.syncClientBundle(false).catch(() => {});
        sendJson(res, 200, { ok: true, config, modules: registry.stats() });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/config/export') {
        sendJson(res, 200, exportConfigBundle(configStore.get(), VERSION));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/config/import') {
        const raw = await readRawBody(req, 131072);
        const imported = parseImportedConfigBundle(raw);
        const config = configStore.save(imported);
        await registry.reconcile(config);
        cdpHub.syncClientBundle(false).catch(() => {});
        sendJson(res, 200, { ok: true, config, modules: registry.stats() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/config/reset') {
        const config = configStore.reset();
        await registry.reconcile(config);
        cdpHub.syncClientBundle(false).catch(() => {});
        sendJson(res, 200, { ok: true, config, modules: registry.stats() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/preset') {
        const body = await readJsonBody(req);
        const presetPatch = applyMemoryPreset(body?.preset);
        const config = configStore.update({ memory: presetPatch });
        registry.get('memoryGuard')?.applyLauncherGuard();
        cdpHub.syncClientBundle(false).catch(() => {});
        sendJson(res, 200, { ok: true, config });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/memory/heaps') {
        const memMod = registry.get('memoryGuard');
        sendJson(res, 200, memMod ? await memMod.inspectHeaps() : { available: false, pages: [], totalUsedMb: 0 });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/gc') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const resGc = memMod ? await memMod.triggerGc(body?.targetId || null) : { ok: false, reason: 'module_disabled' };
        sendJson(res, 200, resGc);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/maintain') {
        const memMod = registry.get('memoryGuard');
        sendJson(res, 200, memMod ? await memMod.runMaintenance({ manual: true }) : { ok: false });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/memory/hotspots') {
        const memMod = registry.get('memoryGuard');
        sendJson(res, 200, memMod ? memMod.getHotspots() : { brainHotspots: [], eligibleBrainCount: 0, cliDbCount: 0, staleCliDbsCount: 0 });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/archive-conv') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const out = memMod ? await memMod.archiveConversation(String(body?.conversationId || '')) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/heal-launcher') {
        const memMod = registry.get('memoryGuard');
        const out = memMod ? await memMod.applyLauncherGuard() : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/spotlight/focus') {
        const body = await readJsonBody(req);
        const spMod = registry.get('spotlight');
        const out = spMod ? await spMod.focusConversation(String(body?.id || '')) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/spotlight/priority') {
        const body = await readJsonBody(req);
        const spMod = registry.get('spotlight');
        const telemetry = spMod ? spMod.requestPriorityTelemetry(String(body?.id || '')) : null;
        sendJson(res, 200, { ok: Boolean(telemetry), telemetry });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/spotlight/ack') {
        const body = await readJsonBody(req);
        const spMod = registry.get('spotlight');
        spMod?.acknowledgeCompleted(String(body?.id || ''));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/memory/archives') {
        const memMod = registry.get('memoryGuard');
        sendJson(res, 200, memMod ? memMod.getArchives() : { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/restore-archive') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const out = memMod ? await memMod.restoreArchive(body?.archiveId) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/terminate-task') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const out = memMod ? memMod.terminateSessionTask(body?.pid) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/terminate-tasks') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const out = memMod ? memMod.terminateSessionTasks(body?.pids) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/open-url') {
        const body = await readJsonBody(req);
        const rawUrl = String(body?.url || '').trim();
        if (!/^https?:\/\/[^\s"'<>]{3,512}$/i.test(rawUrl)) {
          sendJson(res, 400, { ok: false, error: '无效的 HTTP/HTTPS 地址' });
          return;
        }
        const opener = process.platform === 'darwin' ? 'open' : (process.platform === 'win32' ? 'cmd' : 'xdg-open');
        const args = process.platform === 'win32' ? ['/c', 'start', '', rawUrl] : [rawUrl];
        execFile(opener, args, { timeout: 4000 }, () => {});
        sendJson(res, 200, { ok: true, url: rawUrl });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/restart-sidecar') {
        const body = await readJsonBody(req);
        const memMod = registry.get('memoryGuard');
        const out = memMod ? memMod.restartSidecar(body?.pid) : { ok: false, error: '模块未启用' };
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/usage') {
        const store = registry.get('telemetry');
        const range = url.searchParams.get('range') || configStore.get().overviewRange || 'month';
        const fromMs = url.searchParams.get('from');
        const toMs = url.searchParams.get('to');
        const account = url.searchParams.get('account') || 'all';
        sendJson(res, 200, store ? store.getDashboard({ range, fromMs, toMs, account }) : { available: false, range, account });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/quota') {
        const store = registry.get('telemetry');
        const forceRefresh = url.searchParams.get('refresh') === '1';
        const live = await cdpHub.inspectUserQuota({ forceRefresh }).catch(() => null);
        const out = store
          ? store.getQuotaDashboard(live)
          : { available: false, source: 'disabled', email: '', subscription: null, groups: [], fetchedAt: Date.now() };
        sendJson(res, 200, out);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/usage/requests') {
        const store = registry.get('telemetry');
        const out = store
          ? store.queryRequests({
              page: url.searchParams.get('page'),
              pageSize: url.searchParams.get('pageSize'),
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
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/usage/session') {
        const store = registry.get('telemetry');
        const cid = String(url.searchParams.get('id') || '').trim();
        const detailed = url.searchParams.get('detailed') !== '0';
        const data = store && cid ? store.getSessionSummary(cid, null, { detailed }) : null;
        sendJson(res, 200, { ok: Boolean(data), session: data });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/search') {
        const q = url.searchParams.get('q') || '';
        sendJson(res, 200, searchConversations(q));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/launcher') {
        sendJson(res, 200, inspectDirectCdpLauncher());
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/launcher') {
        const body = await readJsonBody(req);
        const cfg = configStore.get();
        if (body?.action === 'remove') removeDirectCdpLauncher();
        else createDirectCdpLauncher({ gomemlimit: cfg.memory.gomemlimit, gogc: cfg.memory.gogc });
        sendJson(res, 200, { ok: true, launcher: inspectDirectCdpLauncher() });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/memory/launchd') {
        sendJson(res, 200, await getLaunchAgentStatus());
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/launchd') {
        const body = await readJsonBody(req);
        const out = await setLaunchAgentEnabled(Boolean(body?.enabled));
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/memory/launchd/run') {
        const out = await runLaunchAgentOnce();
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/quota') {
        const force = url.searchParams.get('force') === '1';
        sendJson(res, 200, await quotaReader.read({ force }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/updates/check') {
        const force = url.searchParams.get('force') === '1';
        sendJson(res, 200, await updateChecker.check({ force }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/open-file') {
        const body = await readJsonBody(req);
        const targetPath = String(body?.path || '').trim();
        const line = Number.isInteger(Number(body?.line)) && Number(body.line) > 0 ? Number(body.line) : null;
        const editor = String(body?.editor || 'default');
        if (!targetPath || !existsSync(targetPath)) {
          sendJson(res, 404, { ok: false, error: '文件不存在' });
          return;
        }
        const safeTarget = line ? `${targetPath}:${line}` : targetPath;
        const spawnArgs = editor === 'code'
          ? ['code', ['-g', safeTarget]]
          : editor === 'cursor'
            ? ['cursor', ['-g', safeTarget]]
            : editor === 'finder'
              ? ['open', ['-R', targetPath]]
              : ['open', [targetPath]];
        execFile(spawnArgs[0], spawnArgs[1], { timeout: 4000 }, () => {});
        sendJson(res, 200, { ok: true, path: targetPath, editor });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/paste-attachment') {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const content = String(body?.content || '');
        if (!content) {
          sendJson(res, 400, { ok: false, error: 'Empty content' });
          return;
        }
        mkdirSync(PASTE_ATTACHMENT_DIR, { recursive: true, mode: 0o700 });
        const filePath = join(PASTE_ATTACHMENT_DIR, `paste-${Date.now()}-${randomUUID().slice(0, 8)}.txt`);
        writeFileSync(filePath, content, { mode: 0o600 });
        sendJson(res, 200, { ok: true, path: filePath, bytes: Buffer.byteLength(content, 'utf8') });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || 'Internal error' });
    }
  });

  const listenPort = await new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      res(typeof addr === 'object' && addr ? addr.port : port);
    });
  });

  const baseUrl = `http://127.0.0.1:${listenPort}`;
  const pluginBaseUrl = buildPluginSidecarBaseUrl(listenPort);

  // 先毫秒就绪 HTTP 端口再按需加载模块；测试模式（enableCdpLoop=false）等待 reconcile 完成以保证确定性
  const reconcilePromise = registry.reconcile(configStore.get()).catch(() => {});
  if (!enableCdpLoop) {
    await reconcilePromise;
  } else {
    reconcilePromise.finally(() => {
      cdpHub.startSyncLoop(async () => {
        const cfg = configStore.get();
        const quotaSnap = cfg.modules.composerIndicators && cfg.composer.quotaRing
          ? await quotaReader.read().catch(() => null)
          : null;
        return buildClientInjectionBundle({
          config: cfg,
          sidecarBaseUrl: baseUrl,
          pluginBaseUrl,
          authToken,
          pluginVersion: VERSION,
          spotlightSnapshot: registry.get('spotlight')?.getSnapshot() || null,
          memorySnapshot: registry.get('memoryGuard')?.getSnapshot() || null,
          quotaSnapshot: quotaSnap
        });
      }, 6000);
    });
  }

  return {
    port: listenPort,
    baseUrl,
    authToken,
    registry,
    cdpHub,
    configStore,
    async close() {
      cdpHub.stopSyncLoop();
      await registry.disposeAll();
      destroyHttpAgents();
      await new Promise(done => {
        server.closeAllConnections?.();
        server.close(() => done());
      });
    }
  };
}

const isEntrypoint = (() => {
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1] || ''));
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  let instance = null;
  let closing = false;
  let stopWatch = () => {};

  const shutdown = async () => {
    if (closing) return;
    closing = true;
    stopWatch();
    const force = setTimeout(() => process.exit(0), 1500);
    force.unref?.();
    try { await instance?.close(); } catch {}
    process.exit(0);
  };

  startKeelMicrokernel()
    .then(inst => {
      instance = inst;
      stopWatch = watchParentExit({ onParentExit: () => void shutdown() });
      process.on('SIGINT', () => void shutdown());
      process.on('SIGTERM', () => void shutdown());
    })
    .catch(err => {
      console.error('[agy-keel] startup failed:', err?.message || err);
      process.exit(1);
    });
}

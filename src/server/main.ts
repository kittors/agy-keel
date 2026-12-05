import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createCdpBootstrap } from '../core/cdp-bootstrap.ts';
import type { CdpBootstrapController } from '../core/cdp-bootstrap.ts';
import { buildPluginSidecarBaseUrl, createSharedCdpHub } from '../core/cdp-hub.ts';
import type { SharedCdpHub } from '../core/cdp-hub.ts';
import { createConfigStore } from '../core/config.ts';
import { destroyHttpAgents } from '../core/http-client.ts';
import { maybeTrimHeap } from '../core/heap-trim.ts';
import { PLUGIN_ROOT } from '../core/paths.ts';
import { createModuleRegistry } from '../core/registry.ts';
import type { ModuleRegistry } from '../core/registry.ts';
import { createUpdateChecker } from '../core/updater.ts';
import type { MemoryGuardModule } from '../modules/memory-guard/service.ts';
import type { SpotlightModule } from '../modules/spotlight/service.ts';
import { fetchLiveQuotaFromLanguageServer } from '../modules/telemetry/ls-quota.ts';
import { createQuotaReader } from '../modules/telemetry/quota.ts';
import type { TelemetryStore } from '../modules/telemetry/store.ts';
import { buildClientInjectionBundle } from '../modules/workspace/enhancer-manifest.ts';
import { syncManagedSessionRules } from '../modules/workspace/rules-manager.ts';
import type { ConfigStore } from '../types/config.ts';
import { findSidecarPreloadJs, safeTokenEquals, sendJson, watchParentExit } from './http-utils.ts';
import { handleConfigAndSystemRoutes } from './routes-config.ts';
import { handleMemoryAndSpotlightRoutes } from './routes-memory.ts';
import { handleTelemetryRoutes } from './routes-telemetry.ts';
import { handleUxRoutes } from './routes-ux.ts';
import type { RouteContext, RouteHandler } from './types.ts';

export { watchParentExit };

const PKG_VERSION = (() => {
  try {
    const raw = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')) as { version?: string };
    return raw.version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();
const VERSION = process.env.AGY_KEEL_VERSION || PKG_VERSION;

export interface StartKeelOptions {
  port?: number;
  authToken?: string;
  enableCdpLoop?: boolean;
  configStore?: ConfigStore;
}

export interface KeelMicrokernelInstance {
  port: number;
  baseUrl: string;
  authToken: string;
  registry: ModuleRegistry;
  cdpHub: SharedCdpHub;
  cdpBootstrap: CdpBootstrapController;
  configStore: ConfigStore;
  close: () => Promise<void>;
}

const ROUTE_HANDLERS: RouteHandler[] = [
  handleUxRoutes,
  handleConfigAndSystemRoutes,
  handleMemoryAndSpotlightRoutes,
  handleTelemetryRoutes
];

export async function startKeelMicrokernel({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.ANTIGRAVITY_SIDECAR_PORT || process.env.PORT || 0),
  authToken = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || randomBytes(16).toString('hex'),
  enableCdpLoop = true,
  configStore = createConfigStore()
}: StartKeelOptions = {}): Promise<KeelMicrokernelInstance> {
  let cdpBootstrapRef: CdpBootstrapController | null = null;
  const cdpHub = createSharedCdpHub({
    onReachableChange: reachable => {
      if (reachable) cdpBootstrapRef?.markCdpReady();
    }
  });
  const registry = createModuleRegistry();
  const quotaReader = createQuotaReader();
  const updateChecker = createUpdateChecker({ currentVersion: VERSION });

  const getMemoryGuard = () => registry.get<MemoryGuardModule>('memoryGuard');
  const getSpotlight = () => registry.get<SpotlightModule>('spotlight');
  const getTelemetry = () => registry.get<TelemetryStore>('telemetry');
  const cdpBootstrap = createCdpBootstrap({
    cdpHub,
    configStore,
    getActiveRunningCount: () => {
      const counts = getSpotlight()?.getSnapshot()?.counts;
      return counts ? (Number(counts.active || 0) + Number(counts.waiting || 0)) : 0;
    }
  });
  cdpBootstrapRef = cdpBootstrap;

  // 按需动态注册 3 大后端引擎：关闭模块时零导入、零定时器、零内存驻留
  registry.register('telemetry', {
    isEnabled: cfg => Boolean(cfg.modules.telemetry || cfg.modules.spotlight || cfg.modules.composerIndicators),
    loader: async () => {
      const mod = await import('../modules/telemetry/store.ts');
      return () => mod.createTelemetryStore();
    }
  });

  registry.register('memoryGuard', {
    isEnabled: cfg => Boolean(cfg.modules.memoryGuard),
    loader: async () => {
      const mod = await import('../modules/memory-guard/service.ts');
      return () => mod.createMemoryGuardModule({
        configStore,
        cdpHub,
        getSpotlightSnapshot: () => getSpotlight()?.getSnapshot() || null
      });
    }
  });

  registry.register('spotlight', {
    isEnabled: cfg => Boolean(cfg.modules.spotlight),
    loader: async () => {
      const mod = await import('../modules/spotlight/service.ts');
      return () => mod.createSpotlightModule({
        configStore,
        cdpHub,
        getTelemetryStore: () => getTelemetry()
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
        const mu = process.memoryUsage();
        sendJson(res, 200, {
          ok: true,
          name: 'agy-keel',
          version: VERSION,
          rssMb: Number((mu.rss / (1024 * 1024)).toFixed(1)),
          heapUsedMb: Number((mu.heapUsed / (1024 * 1024)).toFixed(1)),
          heapTotalMb: Number((mu.heapTotal / (1024 * 1024)).toFixed(1)),
          modules: registry.stats(),
          cdp: { ...cdpHub.getStatus(), bootstrap: cdpBootstrap.getStatus() }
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

      const ctx: RouteContext = {
        req,
        res,
        url,
        version: VERSION,
        authToken,
        configStore,
        registry,
        cdpHub,
        cdpBootstrap,
        quotaReader,
        updateChecker,
        getMemoryGuard,
        getSpotlight,
        getTelemetry
      };

      for (const handler of ROUTE_HANDLERS) {
        if (await handler(ctx)) return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  const listenPort = await new Promise<number>((res, rej) => {
    server.once('error', rej);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      res(typeof addr === 'object' && addr ? addr.port : port);
    });
  });

  const baseUrl = `http://127.0.0.1:${listenPort}`;
  const pluginBaseUrl = buildPluginSidecarBaseUrl(listenPort);
  const uiWarmupTimer = setTimeout(() => { void import('../ui/aux-panel/index.ts').catch(() => {}); }, 150);
  uiWarmupTimer.unref?.();

  const reconcilePromise = registry.reconcile(configStore.get()).catch(() => {});
  if (!enableCdpLoop) {
    await reconcilePromise;
  } else {
    syncManagedSessionRules(configStore.get());
    reconcilePromise.finally(() => {
      cdpHub.startSyncLoop(async () => {
        const cfg = configStore.get();
        const quotaSnap = cfg.modules.composerIndicators && (cfg.composer.quotaRing || cfg.composer.codexQuotaRing)
          ? await quotaReader.read().catch(() => null)
          : null;
        return buildClientInjectionBundle({
          config: cfg,
          sidecarBaseUrl: baseUrl,
          pluginBaseUrl,
          authToken,
          pluginVersion: VERSION,
          spotlightSnapshot: getSpotlight()?.getSnapshot() || null,
          memorySnapshot: getMemoryGuard()?.getSnapshot() || null,
          quotaSnapshot: quotaSnap,
          lazyCode: true
        });
      }, 6000);
      const bootTrim = setTimeout(() => maybeTrimHeap(16, 0), 12_000);
      bootTrim.unref?.();
      cdpBootstrap.scheduleStartupCheck();
    });
  }

  let quotaSampleTimer: ReturnType<typeof setInterval> | null = null;
  if (enableCdpLoop) {
    const sampleQuotaOnce = async (): Promise<void> => {
      const store = getTelemetry();
      if (!store) return;
      const lsLive = await fetchLiveQuotaFromLanguageServer({ forceRefresh: false }).catch(() => null);
      const live = lsLive?.available
        ? lsLive
        : await cdpHub.inspectUserQuota({ forceRefresh: false }).catch(() => null);
      if (live?.available) store.getQuotaDashboard(live);
    };
    const initQuotaTimer = setTimeout(() => { void sampleQuotaOnce(); }, 18_000);
    initQuotaTimer.unref?.();
    quotaSampleTimer = setInterval(() => { void sampleQuotaOnce(); }, 180_000);
    quotaSampleTimer.unref?.();
  }

  return {
    port: listenPort,
    baseUrl,
    authToken,
    registry,
    cdpHub,
    cdpBootstrap,
    configStore,
    async close() {
      clearTimeout(uiWarmupTimer);
      if (quotaSampleTimer) { clearInterval(quotaSampleTimer); quotaSampleTimer = null; }
      cdpBootstrap.stop();
      cdpHub.stopSyncLoop();
      await registry.disposeAll();
      destroyHttpAgents();
      await new Promise<void>(done => {
        server.closeAllConnections?.();
        server.close(() => done());
      });
    }
  };
}

export function runCliMain(): void {
  let instance: KeelMicrokernelInstance | null = null;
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
      console.error('[agy-keel] startup failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}

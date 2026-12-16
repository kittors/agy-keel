import {
  dedupeZombieWebviewsOnCdp,
  runSilentMemoryPurgeOnCdp,
  summarizeClosableWebviews
} from './cdp-memory-purge.ts';
import {
  applyCdpProbeResult, buildPluginSidecarBaseUrl, classifyPageTarget, closeIdleExternalFromList, closeWebviewFromList,
  humanizePageTarget, isClosableWebviewTarget, isHubPageTarget, isLocalPreviewTarget,
  listCdpTargets, probeCdpTargets, readDevToolsPort, reloadHubPagesFromList, withCdpSession,
  type CdpProbeResult, type CdpReachabilityState
} from './cdp-protocol.ts';
import type { LiveQuotaInput } from '../modules/telemetry/query-quota.ts';
import { buildQuotaEvalExpr } from './cdp-quota-eval.ts';
import { resolveDevToolsPortFile } from './paths.ts';

export {
  buildPluginSidecarBaseUrl, classifyPageTarget, humanizePageTarget,
  isHubPageTarget, listCdpTargets, readDevToolsPort, withCdpSession
};

function toMb(bytes: unknown): number {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number((n / (1024 * 1024)).toFixed(1));
}

export interface RemoteSlicePayload {
  name: string;
  hash: string;
  getCode: () => string;
}

export interface BundlePayload {
  hash?: string;
  code?: string;
  getCode?: () => string;
  statePatch?: Record<string, unknown> | null;
  remoteSlices?: RemoteSlicePayload[];
}

export type BundleProvider = () => BundlePayload | Promise<BundlePayload>;

export function createSharedCdpHub({
  portFile,
  onReachableChange,
  probeTargets = probeCdpTargets,
  transientFailThreshold = 3
}: {
  portFile?: string;
  onReachableChange?: (reachable: boolean, port: number | null) => void;
  probeTargets?: (port: number | null) => Promise<CdpProbeResult>;
  transientFailThreshold?: number;
} = {}) {
  const explicitPortFile = portFile;
  let lastPort: number | null = null;
  const reachState: CdpReachabilityState = { lastReachable: null, lastGoodPort: null, consecutiveTransientFails: 0 };
  let lastSyncAtMs = 0;
  let lastInjectedHash = '';
  let lastTargetCount = 0;
  const lastPatchByTarget = new Map<string, string>();
  let syncTimer: ReturnType<typeof setInterval> | null = null;
  let bundleProvider: BundleProvider | null = null;
  let cachedQuota: (LiveQuotaInput & { source?: string; port?: number | null; reason?: string; forceRefreshed?: boolean }) | null = null;
  let lastQuotaAtMs = 0;
  let lastForceQuotaAtMs = 0;

  function getPort(): number | null {
    const targetFile = explicitPortFile || resolveDevToolsPortFile();
    lastPort = readDevToolsPort(targetFile);
    if (!lastPort) {
      reachState.lastReachable = false;
      reachState.consecutiveTransientFails = 0;
    }
    return lastPort;
  }

  async function listPages() {
    const port = getPort();
    if (!port) {
      const tr = applyCdpProbeResult(reachState, null, { reachable: false, targets: [], reason: 'no_port' }, transientFailThreshold);
      if (tr.changed) onReachableChange?.(false, null);
      return { available: false, port: null as number | null, targets: [] };
    }
    let probed = await probeTargets(port);
    if (!probed.reachable && probed.reason === 'refused' && reachState.lastReachable === true && reachState.lastGoodPort === port) {
      await new Promise(r => setTimeout(r, 120));
      probed = await probeTargets(port);
    }
    const tr = applyCdpProbeResult(reachState, port, probed, transientFailThreshold);
    if (tr.changed) onReachableChange?.(tr.reachable, tr.reachable ? port : null);
    if (!probed.reachable) return { available: false, port: null as number | null, targets: [] };
    const pages = probed.targets.filter(t => t && (t.type === 'page' || t.type === 'webview') && t.webSocketDebuggerUrl);
    lastTargetCount = pages.length;
    return { available: true, port, targets: pages };
  }

  async function inspectRendererHeaps() {
    const { available, port, targets } = await listPages();
    if (!available) return { available: false, port: null, pages: [], totalUsedMb: 0 };

    const pages: Array<Record<string, unknown>> = [];
    for (const target of targets.slice(0, 12)) {
      if (!target.webSocketDebuggerUrl) continue;
      try {
        const metrics = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          await send('Performance.enable');
          const res = await send<{ metrics?: Array<{ name: string; value: number }> }>('Performance.getMetrics');
          return res?.metrics || [];
        }, 2500);
        const map = new Map(metrics.map(m => [m.name, m.value]));
        const usedMb = toMb(map.get('JSHeapUsedSize'));
        const totalMb = toMb(map.get('JSHeapTotalSize'));
        const domNodes = Math.round(Number(map.get('Nodes')) || 0);
        pages.push({
          id: target.id,
          title: String(target.title || 'Antigravity Page'),
          displayTitle: humanizePageTarget(target),
          url: String(target.url || ''),
          kind: classifyPageTarget(target),
          closable: isClosableWebviewTarget(target),
          isLocalPreview: isLocalPreviewTarget(target),
          jsHeapUsedMb: usedMb,
          jsHeapTotalMb: totalMb,
          domNodes,
          usedMb,
          totalMb,
          nodes: domNodes
        });
      } catch {}
    }

    pages.sort((a, b) => (Number(b.jsHeapUsedMb) - Number(a.jsHeapUsedMb)) || (Number(b.domNodes) - Number(a.domNodes)));
    const totalUsedMb = Number(pages.reduce((sum, p) => sum + Number(p.jsHeapUsedMb || 0), 0).toFixed(1));
    const totalHeapMb = Number(pages.reduce((sum, p) => sum + Number(p.jsHeapTotalMb || 0), 0).toFixed(1));
    return { available: true, port, pages, totalUsedMb, totalHeapMb };
  }

  async function triggerGentleGc({ targetId = null }: { targetId?: string | null } = {}) {
    const { available, port, targets } = await listPages();
    if (!available) return { ok: false, reason: 'cdp_unavailable', port: null, reclaimedMb: 0, results: [] };
    const chosen = (targetId
      ? targets.filter(t => t.id === targetId)
      : targets.filter(t => t.webSocketDebuggerUrl && t.type === 'page' && classifyPageTarget(t) !== 'keel-panel' && !String(t.url || '').startsWith('data:'))
    ).slice(0, 6);

    const results: Array<Record<string, unknown>> = [];
    for (let i = 0; i < chosen.length; i++) {
      const target = chosen[i];
      if (!target.webSocketDebuggerUrl) { results.push({ id: target.id, title: String(target.title || ''), reclaimedMb: 0 }); continue; }
      if (i > 0) await new Promise(r => setTimeout(r, 140));
      try {
        const one = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          try {
            await send('Performance.enable');
            const beforeList = (await send<{ metrics?: Array<{ name: string; value: number }> }>('Performance.getMetrics'))?.metrics || [];
            const beforeMb = toMb(beforeList.find(m => m.name === 'JSHeapUsedSize')?.value);
            await send('HeapProfiler.enable');
            await send('HeapProfiler.collectGarbage');
            await send('HeapProfiler.disable').catch(() => {});
            const afterList = (await send<{ metrics?: Array<{ name: string; value: number }> }>('Performance.getMetrics'))?.metrics || [];
            const afterMb = toMb(afterList.find(m => m.name === 'JSHeapUsedSize')?.value);
            return {
              id: target.id,
              title: String(target.title || ''),
              kind: classifyPageTarget(target),
              beforeMb,
              afterMb,
              reclaimedMb: Number(Math.max(0, beforeMb - afterMb).toFixed(1))
            };
          } finally {
            await send('Performance.disable').catch(() => {});
          }
        }, 1800);
        results.push(one);
      } catch (err) {
        results.push({ id: target.id, title: String(target.title || ''), error: err instanceof Error ? err.message : String(err) });
      }
    }

    const reclaimedMb = Number(results.reduce((sum, r) => sum + (Number(r.reclaimedMb) || 0), 0).toFixed(1));
    return { ok: true, port, reclaimedMb, pagesProcessed: results.length, results };
  }

  async function syncClientBundle(force = false) {
    if (typeof bundleProvider !== 'function') return { synced: 0, available: false };
    const { available, port, targets } = await listPages();
    if (!available) return { synced: 0, available: false, port: null };
    const hubTargets = targets.filter(isHubPageTarget);
    if (hubTargets.length === 0) return { synced: 0, available: true, port };

    const bundle = await bundleProvider();
    if (!bundle || (!bundle.code && typeof bundle.getCode !== 'function')) return { synced: 0, available: true, port };

    const activeIds = new Set(hubTargets.map(t => t.id));
    for (const tid of lastPatchByTarget.keys()) if (!activeIds.has(tid)) lastPatchByTarget.delete(tid);
    const patchJson = bundle.statePatch ? JSON.stringify(bundle.statePatch) : '';
    let lazyCode: string | null = null;
    const resolveCode = (): string => {
      if (lazyCode !== null) return lazyCode;
      lazyCode = bundle.code || bundle.getCode?.() || '';
      return lazyCode;
    };

    const remoteList = Array.isArray(bundle.remoteSlices) ? bundle.remoteSlices : [];
    const syncRemoteOnSession = async (
      send: <T = Record<string, unknown>>(method: string, params?: Record<string, unknown>) => Promise<T>
    ): Promise<number> => {
      const curRes = await send<{ result?: { value?: Record<string, string> } }>('Runtime.evaluate', {
        expression: 'window.__AGY_KEEL__?.getRemoteSliceMap?.() || {}',
        returnByValue: true
      });
      const loaded = curRes?.result?.value && typeof curRes.result.value === 'object' ? curRes.result.value : {};
      const wanted = new Map(remoteList.map(r => [r.name, r]));
      let changed = 0;
      for (const oldName of Object.keys(loaded)) {
        if (!wanted.has(oldName)) {
          await send('Runtime.evaluate', {
            expression: `window.__AGY_KEEL__?.unregisterSlice?.(${JSON.stringify(oldName)})`,
            returnByValue: true
          });
          changed++;
        }
      }
      for (const slice of remoteList) {
        if (!force && loaded[slice.name] === slice.hash) continue;
        const sliceCode = slice.getCode();
        if (!sliceCode) continue;
        await send('Runtime.evaluate', {
          expression: `${sliceCode}\nwindow.__AGY_KEEL__?.markRemoteSlice?.(${JSON.stringify(slice.name)},${JSON.stringify(slice.hash)});`,
          awaitPromise: false,
          returnByValue: true
        });
        changed++;
      }
      return changed;
    };

    let synced = 0;
    for (const target of hubTargets) {
      if (!target.webSocketDebuggerUrl) continue;
      try {
        await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          const check = await send<{ result?: { value?: unknown } }>('Runtime.evaluate', {
            expression: `Boolean(window.__AGY_KEEL__ && window.__AGY_KEEL__.hash === ${JSON.stringify(bundle.hash)})`,
            returnByValue: true
          });
          if (!force && check?.result?.value === true) {
            if (patchJson && lastPatchByTarget.get(target.id) !== patchJson) {
              await send('Runtime.evaluate', {
                expression: `window.__AGY_KEEL__?.applyState?.(${patchJson})`,
                returnByValue: true
              });
              lastPatchByTarget.set(target.id, patchJson);
            }
            if (await syncRemoteOnSession(send) > 0) synced++;
            return;
          }
          const code = resolveCode();
          if (!code) return;
          await send('Runtime.evaluate', { expression: code, awaitPromise: false, returnByValue: true });
          if (patchJson) lastPatchByTarget.set(target.id, patchJson);
          await syncRemoteOnSession(send);
          synced++;
        }, 4000);
      } catch {}
    }

    lastInjectedHash = bundle.hash || '';
    lastSyncAtMs = Date.now();
    return { synced, available: true, port, hash: lastInjectedHash, hubCount: hubTargets.length };
  }

  function startSyncLoop(provider: BundleProvider, intervalMs = 8000): void {
    bundleProvider = provider;
    stopSyncLoop();
    syncClientBundle(false).catch(() => {});
    syncTimer = setInterval(() => { syncClientBundle(false).catch(() => {}); }, intervalMs);
    syncTimer.unref?.();
  }

  function stopSyncLoop(): void {
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  }

  async function inspectUserQuota({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && cachedQuota && now - lastQuotaAtMs < 15_000) return cachedQuota;
    const allowForce = Boolean(forceRefresh) && (now - lastForceQuotaAtMs >= 5_000);
    const { available, port, targets } = await listPages();
    if (!available) return { available: false, reason: 'cdp_unavailable', port: null };
    const hubTargets = targets.filter(isHubPageTarget);
    if (!hubTargets.length) return { available: false, reason: 'hub_not_found', port };

    const expr = buildQuotaEvalExpr(allowForce);
    for (const target of hubTargets) {
      if (!target.webSocketDebuggerUrl) continue;
      try {
        const res = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          const ev = await send<{ result?: { value?: Record<string, unknown> } }>('Runtime.evaluate', {
            expression: expr,
            awaitPromise: true,
            returnByValue: true
          });
          return ev?.result?.value || null;
        }, 4500);
        if (res && res.ok) {
          if (allowForce) lastForceQuotaAtMs = Date.now();
          const fetchedAt = Date.now();
          const out: LiveQuotaInput & { source: string; port: number | null; forceRefreshed: boolean; fetchedAt: number } = {
            available: true,
            source: 'live-cdp',
            port,
            email: typeof res.email === 'string' ? res.email : '',
            name: typeof res.name === 'string' ? res.name : '',
            userTier: (res.userTier && typeof res.userTier === 'object' ? res.userTier : null) as LiveQuotaInput['userTier'],
            groups: Array.isArray(res.groups) ? (res.groups as LiveQuotaInput['groups']) : [],
            fetchedAt,
            forceRefreshed: allowForce
          };
          cachedQuota = out;
          lastQuotaAtMs = fetchedAt;
          return out;
        }
      } catch {}
    }
    return cachedQuota || { available: false, reason: 'eval_failed', port };
  }

  function getStatus() {
    const port = getPort();
    const available = Boolean(port) && reachState.lastReachable !== false;
    return { available, port: available ? port : null, lastSyncAtMs, lastInjectedHash, lastTargetCount };
  }

  return {
    getPort,
    listPages,
    inspectRendererHeaps,
    inspectUserQuota,
    triggerGentleGc,
    closeWebviewTarget: async ({ targetId }: { targetId?: string | null } = {}) => { const p = await listPages(); return p.available ? closeWebviewFromList(p.port, p.targets, targetId) : { ok: false, error: '未连接调试通道' }; },
    closeIdleExternalWebviews: async (opts: { includeLocalPreviews?: boolean } = {}) => { const p = await listPages(); return p.available ? closeIdleExternalFromList(p.port, p.targets, opts) : { ok: false, closedCount: 0, closedTitles: [] as string[], error: '未连接调试通道' }; },
    reloadHubPages: async () => { const p = await listPages(); return p.available ? reloadHubPagesFromList(p.port, p.targets) : { ok: false, reloadedCount: 0, titles: [] as string[], error: '未连接调试通道' }; },
    runSilentMemoryPurge: async (opts: { includeLocalPreviews?: boolean; swapUsedMb?: number } = {}) => { const p = await listPages(); return p.available ? runSilentMemoryPurgeOnCdp(p.port, p.targets, opts) : { ok: false, purgedWebviews: 0, purgedTitles: [] as string[], sweptTargets: 0, jsReclaimedMb: 0, nodesReclaimed: 0, skippedFullGcForSwap: false, error: '未连接调试通道' }; },
    dedupeZombieWebviews: async () => { const p = await listPages(); return p.available ? dedupeZombieWebviewsOnCdp(p.port, p.targets) : { ok: false, closedCount: 0, closedTitles: [] as string[] }; },
    inspectClosableWebviews: async () => { const p = await listPages(); return p.available ? summarizeClosableWebviews(p.targets) : { count: 0, duplicate_count: 0, external_count: 0, local_count: 0, titles: [] as string[] }; },
    syncClientBundle,
    startSyncLoop,
    stopSyncLoop,
    getStatus
  };
}

export type SharedCdpHub = ReturnType<typeof createSharedCdpHub>;

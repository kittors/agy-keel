import { existsSync, readFileSync } from 'node:fs';
import { humanizePageTarget } from '../ui/foundation.mjs';
import { resolveDevToolsPortFile } from './paths.mjs';

export function readDevToolsPort(portFile = resolveDevToolsPortFile()) {
  try {
    if (!existsSync(portFile)) return null;
    const raw = readFileSync(portFile, 'utf8').trim();
    const firstLine = raw.split(/\r?\n/)[0]?.trim();
    const port = Number.parseInt(firstLine, 10);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    return port;
  } catch {
    return null;
  }
}

const NON_HUB_PATH_RE = /^\/(?:devtools|panel|preload\.js|health|api\/)/i;

export function buildPluginSidecarBaseUrl(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
  return `plugin://agy-keel--keel-${port}`;
}

export function isHubPageTarget(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  try {
    const url = new URL(target.url || '');
    const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!isLoopback) return false;
    if (NON_HUB_PATH_RE.test(url.pathname)) return false;
    if (url.protocol === 'https:') return true;
    return /(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?$/.test(target.title || '');
  } catch {
    return false;
  }
}

export function classifyPageTarget(target) {
  const url = String(target?.url || '');
  const title = String(target?.title || '');
  if (/keel/i.test(title) || url.includes('agy-keel')) return 'keel-panel';
  if (/sidecar|plugin:\/\//i.test(url)) return 'plugin-view';
  if (/devtools:\/\//i.test(url)) return 'devtools';
  if (isHubPageTarget(target)) return 'antigravity-hub';
  return 'webview';
}

export async function listCdpTargets(port, timeoutMs = 2000) {
  if (!port) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal });
    if (!res.ok) return [];
    const items = await res.json();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 轻量短生命周期 CDP RPC 会话（使用 Node 22+ 原生全局 WebSocket，零第三方 ws 依赖）
 */
export async function withCdpSession(wsUrl, handler, timeoutMs = 4500) {
  if (typeof WebSocket !== 'function') {
    throw new Error('Global WebSocket unavailable in current Node runtime');
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let nextId = 1;
    const pending = new Map();
    const ws = new WebSocket(wsUrl);

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const [, p] of pending) p.reject(err || new Error('CDP session closed'));
      pending.clear();
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(value);
    };

    const timer = setTimeout(() => finish(new Error(`CDP timeout after ${timeoutMs}ms`)), timeoutMs);

    const send = (method, params = {}) => new Promise((res, rej) => {
      if (settled || ws.readyState !== WebSocket.OPEN) {
        rej(new Error('CDP socket not open'));
        return;
      }
      const id = nextId++;
      pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data || '{}'));
        if (msg.id && pending.has(msg.id)) {
          const item = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) item.reject(new Error(msg.error.message || 'CDP protocol error'));
          else item.resolve(msg.result);
        }
      } catch {}
    });

    ws.addEventListener('error', () => finish(new Error('CDP websocket error')));
    ws.addEventListener('close', () => {
      if (!settled) finish(new Error('CDP closed before completion'));
    });

    ws.addEventListener('open', async () => {
      try {
        const out = await handler({ send });
        finish(null, out);
      } catch (err) {
        finish(err);
      }
    });
  });
}

function toMb(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number((n / (1024 * 1024)).toFixed(1));
}

/**
 * 单一共享 CDP Hub：
 * - 所有模块共享同一套目标列表、页面堆巡检、温和 V8 GC 与客户端切片同步
 * - 避免多个独立 Sidecar 各自反复连接 DevToolsActivePort 造成轮询与内存开销
 */
export function createSharedCdpHub({ portFile = resolveDevToolsPortFile() } = {}) {
  let lastPort = null;
  let lastSyncAtMs = 0;
  let lastInjectedHash = '';
  let lastTargetCount = 0;
  let syncTimer = null;
  let bundleProvider = null;
  let cachedQuota = null;
  let lastQuotaAtMs = 0;
  let lastForceQuotaAtMs = 0;

  function getPort() {
    lastPort = readDevToolsPort(portFile);
    return lastPort;
  }

  async function listPages() {
    const port = getPort();
    if (!port) return { available: false, port: null, targets: [] };
    const all = await listCdpTargets(port);
    const pages = all.filter(t => t && (t.type === 'page' || t.type === 'webview') && t.webSocketDebuggerUrl);
    lastTargetCount = pages.length;
    return { available: true, port, targets: pages };
  }

  async function inspectRendererHeaps() {
    const { available, port, targets } = await listPages();
    if (!available) return { available: false, port: null, pages: [], totalUsedMb: 0 };

    const pages = [];
    for (const target of targets.slice(0, 12)) {
      try {
        const metrics = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          await send('Performance.enable');
          const res = await send('Performance.getMetrics');
          return res?.metrics || [];
        }, 2500);
        const map = new Map(metrics.map(m => [m.name, m.value]));
        const usedMb = toMb(map.get('JSHeapUsedSize'));
        const totalMb = toMb(map.get('JSHeapTotalSize'));
        const domNodes = Math.round(Number(map.get('Nodes')) || 0);
        const displayTitle = humanizePageTarget(target);
        pages.push({
          id: target.id,
          title: String(target.title || 'Antigravity Page'),
          displayTitle,
          url: String(target.url || ''),
          kind: classifyPageTarget(target),
          jsHeapUsedMb: usedMb,
          jsHeapTotalMb: totalMb,
          domNodes,
          usedMb,
          totalMb,
          nodes: domNodes
        });
      } catch {}
    }

    pages.sort((a, b) => b.jsHeapUsedMb - a.jsHeapUsedMb || b.domNodes - a.domNodes);
    const totalUsedMb = Number(pages.reduce((sum, p) => sum + p.jsHeapUsedMb, 0).toFixed(1));
    const totalHeapMb = Number(pages.reduce((sum, p) => sum + p.jsHeapTotalMb, 0).toFixed(1));
    return { available: true, port, pages, totalUsedMb, totalHeapMb };
  }

  async function triggerGentleGc({ targetId = null } = {}) {
    const { available, port, targets } = await listPages();
    if (!available) {
      return { ok: false, reason: 'cdp_unavailable', port: null, reclaimedMb: 0, results: [] };
    }
    const chosen = targetId ? targets.filter(t => t.id === targetId) : targets.slice(0, 12);
    const results = [];

    for (const target of chosen) {
      try {
        const res = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          await send('Performance.enable');
          const beforeList = (await send('Performance.getMetrics'))?.metrics || [];
          const beforeMb = toMb(beforeList.find(m => m.name === 'JSHeapUsedSize')?.value);
          await send('HeapProfiler.enable');
          await send('HeapProfiler.collectGarbage');
          const afterList = (await send('Performance.getMetrics'))?.metrics || [];
          const afterMb = toMb(afterList.find(m => m.name === 'JSHeapUsedSize')?.value);
          return {
            id: target.id,
            title: String(target.title || ''),
            kind: classifyPageTarget(target),
            beforeMb,
            afterMb,
            reclaimedMb: Number(Math.max(0, beforeMb - afterMb).toFixed(1))
          };
        }, 4000);
        results.push(res);
      } catch (err) {
        results.push({ id: target.id, title: String(target.title || ''), error: err.message });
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
    if (!bundle?.code) return { synced: 0, available: true, port };

    let synced = 0;
    for (const target of hubTargets) {
      try {
        await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          const check = await send('Runtime.evaluate', {
            expression: `Boolean(window.__AGY_KEEL__ && window.__AGY_KEEL__.hash === ${JSON.stringify(bundle.hash)})`,
            returnByValue: true
          });
          if (!force && check?.result?.value === true) {
            if (bundle.statePatch) {
              await send('Runtime.evaluate', {
                expression: `window.__AGY_KEEL__?.applyState?.(${JSON.stringify(bundle.statePatch)})`,
                returnByValue: true
              });
            }
            return;
          }
          await send('Runtime.evaluate', {
            expression: bundle.code,
            awaitPromise: false,
            returnByValue: true
          });
          synced++;
        }, 4000);
      } catch {}
    }

    lastInjectedHash = bundle.hash || '';
    lastSyncAtMs = Date.now();
    return { synced, available: true, port, hash: lastInjectedHash, hubCount: hubTargets.length };
  }

  function startSyncLoop(provider, intervalMs = 8000) {
    bundleProvider = provider;
    stopSyncLoop();
    syncClientBundle(false).catch(() => {});
    syncTimer = setInterval(() => {
      syncClientBundle(false).catch(() => {});
    }, intervalMs);
    syncTimer.unref?.();
  }

  function stopSyncLoop() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
  }

  async function inspectUserQuota({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && cachedQuota && now - lastQuotaAtMs < 15_000) {
      return cachedQuota;
    }
    const allowForce = Boolean(forceRefresh) && (now - lastForceQuotaAtMs >= 30_000);
    const { available, port, targets } = await listPages();
    if (!available) return { available: false, reason: 'cdp_unavailable', port: null };

    const hubTargets = targets.filter(isHubPageTarget);
    if (!hubTargets.length) return { available: false, reason: 'hub_not_found', port };

    const expr = `(async () => {
      try {
        const src = document.querySelector('[aria-label="Message input"],[data-agy-original-aria-label="Message input"]')
          || document.querySelector('a[href="/customizations"]')
          || document.querySelector('#root')?.firstElementChild
          || document.body?.firstElementChild;
        if (!src) return { ok: false, reason: 'no_source' };
        const fk = Object.keys(src).find(k => k.startsWith('__reactFiber$'));
        if (!fk) return { ok: false, reason: 'no_fiber' };
        const vals = [];
        for (let n = src[fk]; n; n = n.return) {
          if (n.tag === 10 && n.memoizedProps && n.memoizedProps.value !== undefined) vals.push(n.memoizedProps.value);
        }
        const st = vals.map(v => v && v.store).find(s => s && typeof s.getState === 'function');
        const us = st ? (st.getState() || {}).userStatus : null;
        const email = typeof us?.email === 'string' ? us.email : '';
        const name = typeof us?.name === 'string' ? us.name : '';
        const tier = us?.userTier ? {
          id: String(us.userTier.id || ''),
          name: String(us.userTier.name || ''),
          description: String(us.userTier.description || '')
        } : null;
        const svc = vals.find(v => v && typeof v.retrieveUserQuotaSummary === 'function');
        let rawGroups = [];
        if (svc) {
          const reply = await svc.retrieveUserQuotaSummary(${allowForce ? '{ forceRefresh: true }' : '{}'}).catch(() => null);
          rawGroups = reply?.response?.groups || reply?.groups || reply?.quotaGroups || reply?.userQuotaSummary?.groups || reply?.modelQuotaGroups || [];
        }
        const readFrac = b => {
          const raw = b?.remaining?.case === 'remainingFraction' ? b.remaining.value : b?.remainingFraction;
          return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : null;
        };
        const readResetMs = (b, frac) => {
          if (frac != null && frac >= 1 && b?.description === '') return null;
          if (Number.isFinite(b?.resetTimeMs)) return b.resetTimeMs;
          const rt = b?.resetTime;
          if (rt && typeof rt === 'object' && rt.seconds != null) {
            return Number(rt.seconds) * 1000 + Math.floor((Number(rt.nanos) || 0) / 1e6);
          }
          if (typeof rt === 'string') {
            const p = Date.parse(rt);
            if (Number.isFinite(p)) return p;
          }
          return null;
        };
        const groups = (Array.isArray(rawGroups) ? rawGroups : []).filter(g => g && typeof g === 'object').map(g => ({
          displayName: String(g.displayName || ''),
          buckets: (Array.isArray(g.buckets) ? g.buckets : []).filter(b => b && b.disabled !== true).map(b => {
            const remainingFraction = readFrac(b);
            const bucketId = String(b.bucketId || '');
            return {
              bucketId,
              window: (b.window === 'weekly' || /weekly/i.test(bucketId)) ? 'weekly' : '5h',
              remainingFraction,
              resetTimeMs: readResetMs(b, remainingFraction)
            };
          })
        }));
        return { ok: true, email, name, userTier: tier, groups };
      } catch (e) {
        return { ok: false, reason: String(e && e.message || e) };
      }
    })()`;

    for (const target of hubTargets) {
      try {
        const res = await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
          const ev = await send('Runtime.evaluate', {
            expression: expr,
            awaitPromise: true,
            returnByValue: true
          });
          return ev?.result?.value || null;
        }, 4500);
        if (res && res.ok) {
          if (allowForce) lastForceQuotaAtMs = Date.now();
          const out = {
            available: true,
            source: 'live-cdp',
            port,
            email: res.email || '',
            name: res.name || '',
            userTier: res.userTier || null,
            groups: Array.isArray(res.groups) ? res.groups : [],
            fetchedAt: Date.now(),
            forceRefreshed: allowForce
          };
          cachedQuota = out;
          lastQuotaAtMs = out.fetchedAt;
          return out;
        }
      } catch {}
    }
    return cachedQuota || { available: false, reason: 'eval_failed', port };
  }

  function getStatus() {
    const port = getPort();
    return {
      available: Boolean(port),
      port,
      lastSyncAtMs,
      lastInjectedHash,
      lastTargetCount
    };
  }

  return {
    getPort,
    listPages,
    inspectRendererHeaps,
    inspectUserQuota,
    triggerGentleGc,
    syncClientBundle,
    startSyncLoop,
    stopSyncLoop,
    getStatus
  };
}

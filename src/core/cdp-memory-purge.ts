import {
  closeCdpTarget,
  humanizePageTarget,
  isClosableWebviewTarget,
  isHubPageTarget,
  isLocalPreviewTarget,
  listCdpTargets,
  withCdpSession,
  type CdpTarget
} from './cdp-protocol.ts';

export interface ClosableWebviewSummary {
  count: number;
  duplicate_count: number;
  external_count: number;
  local_count: number;
  titles: string[];
}

export function normalizeWebviewDedupKey(rawUrl = ''): string {
  try {
    const u = new URL(String(rawUrl || ''));
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.origin}${path}`;
  } catch {
    return String(rawUrl || '').trim();
  }
}

export function summarizeClosableWebviews(targets: CdpTarget[]): ClosableWebviewSummary {
  const closable = targets.filter(isClosableWebviewTarget);
  const seen = new Map<string, number>();
  let duplicateCount = 0;
  let localCount = 0;
  let externalCount = 0;
  const titles: string[] = [];

  for (const t of closable) {
    if (isLocalPreviewTarget(t)) localCount++;
    else externalCount++;
    const key = normalizeWebviewDedupKey(t.url);
    const prev = seen.get(key) || 0;
    if (prev >= 1) duplicateCount++;
    seen.set(key, prev + 1);
    const title = humanizePageTarget(t);
    if (title && titles.length < 8) titles.push(title);
  }
  return {
    count: closable.length,
    duplicate_count: duplicateCount,
    external_count: externalCount,
    local_count: localCount,
    titles
  };
}

/**
 * 彻底销毁后台僵尸网页：先释放 WebGL/Canvas 显存与 DOM，再发 CDP 关闭；
 * 若宿主拦截关闭导致靶标存活，则强制跳转 about:blank + 内存压力清扫打成空壳。
 */
export async function purgeSingleWebviewTarget(port: number | null, target: CdpTarget): Promise<boolean> {
  if (!port || !target?.id || !isClosableWebviewTarget(target)) return false;

  if (target.webSocketDebuggerUrl) {
    await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
      await send('Runtime.evaluate', {
        expression: `(() => {
          try {
            document.querySelectorAll('canvas').forEach(c => {
              try { const gl = c.getContext('webgl2') || c.getContext('webgl'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
              c.width = 0; c.height = 0;
            });
            document.querySelectorAll('img,video,iframe').forEach(n => { try { n.removeAttribute('src'); n.removeAttribute('srcset'); } catch {} });
            if (document.body) document.body.innerHTML = '';
          } catch {}
        })()`,
        returnByValue: true
      }).catch(() => {});
      await send('Memory.setPressureNotificationsSuppressed', { suppressed: false }).catch(() => {});
      await send('Memory.simulatePressureNotification', { level: 'critical' }).catch(() => {});
      await send('Memory.forciblyPurgeMemory').catch(() => {});
    }, 1500).catch(() => {});
  }

  const closed = await closeCdpTarget(port, target);
  await new Promise(r => setTimeout(r, 120));

  // 复查目标是否真的销毁；若宿主保留了 webview 壳，导航至 about:blank 彻底卸空
  const afterTargets = await listCdpTargets(port).catch(() => [] as CdpTarget[]);
  const stillAlive = afterTargets.find(t => t.id === target.id && isClosableWebviewTarget(t));
  if (stillAlive && stillAlive.webSocketDebuggerUrl) {
    await withCdpSession(stillAlive.webSocketDebuggerUrl, async ({ send }) => {
      await send('Page.navigate', { url: 'about:blank' }).catch(() => {});
      await send('HeapProfiler.enable').catch(() => {});
      await send('HeapProfiler.collectGarbage').catch(() => {});
      await send('Memory.forciblyPurgeMemory').catch(() => {});
      await send('HeapProfiler.disable').catch(() => {});
    }, 1500).catch(() => {});
    return true;
  }
  return closed || !stillAlive;
}

/**
 * 零刷新主界面、零中断任务的 Chromium 原生临界内存压力清扫 + 双轮 V8/Oilpan GC。
 */
async function sweepTargetMemoryNonDestructive(target: CdpTarget): Promise<{ beforeJsMb: number; afterJsMb: number; beforeNodes: number; afterNodes: number }> {
  const zero = { beforeJsMb: 0, afterJsMb: 0, beforeNodes: 0, afterNodes: 0 };
  if (!target.webSocketDebuggerUrl) return zero;
  try {
    return await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
      await send('Performance.enable');
      const readMetrics = async () => {
        const list = (await send<{ metrics?: Array<{ name: string; value: number }> }>('Performance.getMetrics'))?.metrics || [];
        const map = new Map(list.map(m => [m.name, m.value]));
        return {
          jsMb: Number(((Number(map.get('JSHeapUsedSize')) || 0) / 1048576).toFixed(1)),
          nodes: Math.round(Number(map.get('Nodes')) || 0)
        };
      };
      const before = await readMetrics();
      await send('Memory.setPressureNotificationsSuppressed', { suppressed: false }).catch(() => {});
      await send('Memory.simulatePressureNotification', { level: 'critical' }).catch(() => {});
      await send('HeapProfiler.enable').catch(() => {});
      await send('HeapProfiler.collectGarbage').catch(() => {});
      await send('Memory.forciblyPurgeMemory').catch(() => {});
      await new Promise(r => setTimeout(r, 220));
      await send('HeapProfiler.collectGarbage').catch(() => {});
      await send('Memory.simulatePressureNotification', { level: 'moderate' }).catch(() => {});
      await send('HeapProfiler.disable').catch(() => {});
      const after = await readMetrics();
      return { beforeJsMb: before.jsMb, afterJsMb: after.jsMb, beforeNodes: before.nodes, afterNodes: after.nodes };
    }, 3200);
  } catch {
    return zero;
  }
}

export async function runSilentMemoryPurgeOnCdp(
  port: number | null,
  targets: CdpTarget[],
  { includeLocalPreviews = true } = {}
): Promise<{
  ok: boolean;
  purgedWebviews: number;
  purgedTitles: string[];
  sweptTargets: number;
  jsReclaimedMb: number;
  nodesReclaimed: number;
  error?: string;
}> {
  if (!port) {
    return { ok: false, purgedWebviews: 0, purgedTitles: [], sweptTargets: 0, jsReclaimedMb: 0, nodesReclaimed: 0, error: '未连接调试通道' };
  }
  const closable = targets.filter(t => isClosableWebviewTarget(t) && (includeLocalPreviews || !isLocalPreviewTarget(t)));
  const purgedTitles: string[] = [];
  for (const t of closable) {
    if (await purgeSingleWebviewTarget(port, t)) purgedTitles.push(humanizePageTarget(t));
  }

  // 对主窗口与剩余存活页面执行零刷新临界压力清扫 + 双轮 GC（绝不刷新、绝不断任务）
  const latestTargets = await listCdpTargets(port).catch(() => targets);
  const sweepList = latestTargets
    .filter(t => t.webSocketDebuggerUrl && (isHubPageTarget(t) || t.type === 'iframe' || t.type === 'page') && !String(t.url || '').startsWith('data:'))
    .slice(0, 12);

  const sweepResults = await Promise.all(sweepList.map(sweepTargetMemoryNonDestructive));
  const jsReclaimedMb = Number(sweepResults.reduce((s, r) => s + Math.max(0, r.beforeJsMb - r.afterJsMb), 0).toFixed(1));
  const nodesReclaimed = sweepResults.reduce((s, r) => s + Math.max(0, r.beforeNodes - r.afterNodes), 0);

  return {
    ok: true,
    purgedWebviews: purgedTitles.length,
    purgedTitles,
    sweptTargets: sweepList.length,
    jsReclaimedMb,
    nodesReclaimed
  };
}

/**
 * 自动去重后台重复打开的僵尸预览页（例如同时堆积 3 个同路径大屏或 2 个同文档页），
 * 每组仅保留最新 1 份，静默销毁其余重复副本，0 闪烁、0 中断。
 */
export async function dedupeZombieWebviewsOnCdp(
  port: number | null,
  targets: CdpTarget[]
): Promise<{ ok: boolean; closedCount: number; closedTitles: string[] }> {
  if (!port) return { ok: false, closedCount: 0, closedTitles: [] };
  const groups = new Map<string, CdpTarget[]>();
  for (const t of targets) {
    if (!isClosableWebviewTarget(t)) continue;
    const key = normalizeWebviewDedupKey(t.url);
    const arr = groups.get(key) || [];
    arr.push(t);
    groups.set(key, arr);
  }
  const closedTitles: string[] = [];
  for (const arr of groups.values()) {
    if (arr.length < 2) continue;
    // 保留最后 1 个，销毁前面的旧重复副本
    for (const stale of arr.slice(0, -1)) {
      if (await purgeSingleWebviewTarget(port, stale)) closedTitles.push(humanizePageTarget(stale));
    }
  }
  return { ok: true, closedCount: closedTitles.length, closedTitles };
}

import {
  classifyPageTarget,
  closeCdpTarget,
  humanizePageTarget,
  isClosableWebviewTarget,
  isHubPageTarget,
  isLocalPreviewTarget,
  listCdpTargets,
  withCdpSession,
  type CdpTarget
} from './cdp-protocol.ts';

/** 系统虚拟内存（Swap）达到该阈值时，跳过主窗口全堆 STW GC，避免触发 SSD 冷页大量换入导致界面卡死。 */
export const HIGH_SWAP_SKIP_FULL_GC_MB = 4096;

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

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

const IGNORED_SWEEP_URL_RE = /^(?:data:|about:|chrome:|devtools:|chrome-extension:)/i;

/**
 * 筛选可安全执行温和清扫的页面靶标：
 * - 仅选顶层 `page`，避免对同进程子 iframe（如 about:srcdoc）重复触发 GC；
 * - 严格排除 `keel-panel` 自身（防止释放时冻住正在旋转的 loading 面板）与 `devtools`；
 * - 后台页面优先、Antigravity 主窗口排最后，按 URL 去重并限制上限 6 个。
 */
export function selectSweepTargets(targets: CdpTarget[]): CdpTarget[] {
  const seen = new Set<string>();
  const bg: CdpTarget[] = [];
  const hubs: CdpTarget[] = [];
  for (const t of targets) {
    if (!t?.webSocketDebuggerUrl || t.type !== 'page') continue;
    const url = String(t.url || '');
    if (IGNORED_SWEEP_URL_RE.test(url)) continue;
    const kind = classifyPageTarget(t);
    if (kind === 'keel-panel' || kind === 'devtools') continue;
    const key = t.id || normalizeWebviewDedupKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isHubPageTarget(t)) hubs.push(t);
    else bg.push(t);
  }
  return bg.concat(hubs).slice(0, 6);
}

/**
 * 卸空被宿主拦截无法直接关闭的顽固 webview 壳：仅导航 about:blank + 温和压力提示，
 * 不广播 critical/forciblyPurgeMemory 以免连坐共享 GPU 进程。
 */
async function blankStubbornWebview(target: CdpTarget): Promise<void> {
  if (!target.webSocketDebuggerUrl) return;
  await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
    await send('Page.navigate', { url: 'about:blank' }).catch(() => {});
    await send('Memory.simulatePressureNotification', { level: 'moderate' }).catch(() => {});
  }, 1200).catch(() => {});
}

/**
 * 销毁后台僵尸网页：直接关闭 target 由操作系统整块回收进程与显存，避免关闭前砸 critical 压力
 * 连坐共享 GPU 进程；若宿主拦截关闭导致靶标存活，则轻量导航至 about:blank 卸空。
 */
export async function purgeSingleWebviewTarget(port: number | null, target: CdpTarget): Promise<boolean> {
  if (!port || !target?.id || !isClosableWebviewTarget(target)) return false;
  const closed = await closeCdpTarget(port, target);
  await sleep(80);
  const afterTargets = await listCdpTargets(port).catch(() => [] as CdpTarget[]);
  const stillAlive = afterTargets.find(t => t.id === target.id && isClosableWebviewTarget(t));
  if (stillAlive) {
    await blankStubbornWebview(stillAlive);
    return true;
  }
  return closed || !stillAlive;
}

/**
 * 零刷新、低抖动的单页温和内存清扫：
 * - 用 `moderate` 压力通知清理过期解码图、Blink 缓存与闲置资源（不丢弃当前在屏纹理、不冻结 GPU）；
 * - 彻底移除 `forciblyPurgeMemory` 与双轮重复 `collectGarbage`；
 * - 仅在 Swap 压力较低且 JS 堆确实偏高时，错峰让出主线程后最多补 1 次 `collectGarbage`；
 * - 结束时关闭 `Performance` / `HeapProfiler` 域防止持续采样泄漏。
 */
async function sweepTargetMemoryGentle(
  target: CdpTarget,
  opts: { isHub: boolean; skipFullGc: boolean }
): Promise<{ beforeJsMb: number; afterJsMb: number; beforeNodes: number; afterNodes: number; skippedGc: boolean }> {
  const zero = { beforeJsMb: 0, afterJsMb: 0, beforeNodes: 0, afterNodes: 0, skippedGc: false };
  if (!target.webSocketDebuggerUrl) return zero;
  try {
    return await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
      let heapEnabled = false;
      try {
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
        await send('Memory.simulatePressureNotification', { level: 'moderate' }).catch(() => {});
        const gcThresholdMb = opts.isHub ? 180 : 64;
        const shouldGc = before.jsMb >= gcThresholdMb;
        let skippedGc = false;
        if (shouldGc && !opts.skipFullGc) {
          await sleep(140);
          await send('HeapProfiler.enable').then(() => { heapEnabled = true; }).catch(() => {});
          await send('HeapProfiler.collectGarbage').catch(() => {});
        } else if (shouldGc && opts.skipFullGc) {
          skippedGc = true;
        }
        await sleep(80);
        const after = await readMetrics();
        return { beforeJsMb: before.jsMb, afterJsMb: after.jsMb, beforeNodes: before.nodes, afterNodes: after.nodes, skippedGc };
      } finally {
        if (heapEnabled) await send('HeapProfiler.disable').catch(() => {});
        await send('Performance.disable').catch(() => {});
      }
    }, 2200);
  } catch {
    return zero;
  }
}

export async function runSilentMemoryPurgeOnCdp(
  port: number | null,
  targets: CdpTarget[],
  { includeLocalPreviews = true, swapUsedMb = 0 }: { includeLocalPreviews?: boolean; swapUsedMb?: number } = {}
): Promise<{
  ok: boolean;
  purgedWebviews: number;
  purgedTitles: string[];
  sweptTargets: number;
  jsReclaimedMb: number;
  nodesReclaimed: number;
  skippedFullGcForSwap?: boolean;
  error?: string;
}> {
  if (!port) {
    return { ok: false, purgedWebviews: 0, purgedTitles: [], sweptTargets: 0, jsReclaimedMb: 0, nodesReclaimed: 0, error: '未连接调试通道' };
  }
  const closable = targets.filter(t => isClosableWebviewTarget(t) && (includeLocalPreviews || !isLocalPreviewTarget(t)));
  const purgedTitles: string[] = [];
  if (closable.length > 0) {
    const closeResults = await Promise.all(closable.map(async t => ({ t, closed: await closeCdpTarget(port, t) })));
    await sleep(100);
    const afterClose = await listCdpTargets(port).catch(() => [] as CdpTarget[]);
    const aliveIds = new Set(afterClose.filter(isClosableWebviewTarget).map(t => t.id));
    for (const { t, closed } of closeResults) {
      if (aliveIds.has(t.id)) {
        const live = afterClose.find(x => x.id === t.id) || t;
        await blankStubbornWebview(live);
        purgedTitles.push(humanizePageTarget(t));
      } else if (closed || !aliveIds.has(t.id)) {
        purgedTitles.push(humanizePageTarget(t));
      }
    }
  }

  // 对剩余存活顶层页面（已排除 Keel 面板自身）逐个错峰温和清扫，避免并发打爆 GPU 与渲染主线程
  const latestTargets = await listCdpTargets(port).catch(() => targets);
  const sweepList = selectSweepTargets(latestTargets);
  const skipFullGc = Number(swapUsedMb || 0) >= HIGH_SWAP_SKIP_FULL_GC_MB;
  let jsReclaimedMb = 0;
  let nodesReclaimed = 0;
  let skippedFullGcForSwap = false;

  for (let i = 0; i < sweepList.length; i++) {
    if (i > 0) await sleep(160);
    const target = sweepList[i];
    const res = await sweepTargetMemoryGentle(target, { isHub: isHubPageTarget(target), skipFullGc });
    jsReclaimedMb += Math.max(0, res.beforeJsMb - res.afterJsMb);
    nodesReclaimed += Math.max(0, res.beforeNodes - res.afterNodes);
    if (res.skippedGc) skippedFullGcForSwap = true;
  }

  return {
    ok: true,
    purgedWebviews: purgedTitles.length,
    purgedTitles,
    sweptTargets: sweepList.length,
    jsReclaimedMb: Number(jsReclaimedMb.toFixed(1)),
    nodesReclaimed,
    skippedFullGcForSwap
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

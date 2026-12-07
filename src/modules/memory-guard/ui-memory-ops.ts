import type { SharedCdpHub } from '../../core/cdp-hub.ts';
import { maybeTrimHeap } from '../../core/heap-trim.ts';
import type { MemorySnapshot } from '../../types/memory.ts';

export interface UiMemoryOpsDeps {
  cdpHub?: SharedCdpHub | null;
  getLatestSnapshot: () => MemorySnapshot | null;
  refresh: (opts?: { includePages?: boolean; includeHotspots?: boolean }) => Promise<MemorySnapshot>;
  appendAlert: (level: string, message: string) => void;
}

const fmtSz = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`);

export async function reloadInterfaceToFreeMemoryOp(
  deps: UiMemoryOpsDeps,
  { includeLocalPreviews = true } = {}
) {
  if (!deps.cdpHub) return { ok: false, error: '未连接调试通道' };
  const before = deps.getLatestSnapshot() || await deps.refresh({ includeHotspots: false });
  const beforeRenGpuMb = Number(before?.renderers?.total_mb || 0) + Number(before?.gpu_mb || 0);
  const closedRes = await deps.cdpHub.closeIdleExternalWebviews({ includeLocalPreviews }).catch(() => ({ ok: false, closedCount: 0, closedTitles: [] as string[] }));
  const reloadRes = await deps.cdpHub.reloadHubPages();
  if (!reloadRes.ok && (closedRes.closedCount || 0) === 0) {
    return { ok: false, error: reloadRes.error || '界面重载失败' };
  }
  await new Promise(resolve => setTimeout(resolve, 2200));
  const after = await deps.refresh({ includeHotspots: false });
  const afterRenGpuMb = Number(after?.renderers?.total_mb || 0) + Number(after?.gpu_mb || 0);
  const freedMb = Math.max(0, Number((beforeRenGpuMb - afterRenGpuMb).toFixed(1)));
  const parts: string[] = [];
  if (closedRes.closedCount > 0) parts.push(`关闭 ${closedRes.closedCount} 个后台预览页`);
  if (reloadRes.reloadedCount > 0) parts.push('已重载主界面清空渲染缓存');
  if (freedMb >= 10) parts.push(`界面与图形内存下降 ${fmtSz(freedMb)}`);
  const summary = `${parts.join(' · ') || '界面缓存已重置'}（后台任务与核心引擎零中断）`;
  deps.appendAlert('ACTION', summary);
  return {
    ok: true,
    closedCount: closedRes.closedCount || 0,
    closedTitles: closedRes.closedTitles || [],
    reloadedCount: reloadRes.reloadedCount || 0,
    beforeRenGpuMb: Number(beforeRenGpuMb.toFixed(1)),
    afterRenGpuMb: Number(afterRenGpuMb.toFixed(1)),
    freedMb,
    snapshot: after,
    summary
  };
}

export async function purgeMemorySilentlyOp(
  deps: UiMemoryOpsDeps,
  { includeLocalPreviews = true } = {}
) {
  if (!deps.cdpHub) return { ok: false, error: '未连接调试通道' };
  const before = deps.getLatestSnapshot() || await deps.refresh({ includeHotspots: false });
  const beforeTotalMb = Number(before?.ag_total_mb || 0);
  const beforeRenGpuMb = Number(before?.renderers?.total_mb || 0) + Number(before?.gpu_mb || 0);
  const purgeRes = await deps.cdpHub.runSilentMemoryPurge({ includeLocalPreviews });
  if (!purgeRes.ok) return { ok: false, error: purgeRes.error || '无感释放失败' };
  maybeTrimHeap(0, 0);
  await new Promise(resolve => setTimeout(resolve, purgeRes.purgedWebviews > 0 ? 1500 : 500));
  const after = await deps.refresh({ includeHotspots: false });
  const afterTotalMb = Number(after?.ag_total_mb || beforeTotalMb);
  const afterRenGpuMb = Number(after?.renderers?.total_mb || 0) + Number(after?.gpu_mb || 0);
  const realDropMb = Math.max(0, Number((beforeRenGpuMb - afterRenGpuMb).toFixed(1)));
  const effectiveDropMb = Number(Math.max(realDropMb, purgeRes.jsReclaimedMb).toFixed(1));
  const parts: string[] = [];
  if (purgeRes.purgedWebviews > 0) parts.push(`清理 ${purgeRes.purgedWebviews} 个后台网页`);
  if (effectiveDropMb >= 10) parts.push(`释放 ${fmtSz(effectiveDropMb)}`);
  if (purgeRes.nodesReclaimed >= 500) parts.push(`扫除 ${purgeRes.nodesReclaimed.toLocaleString('en-US')} 孤立节点`);
  const summary = parts.length > 0
    ? `无感释放完成：${parts.join(' · ')}（未刷新主界面 · 任务零中断）`
    : '后台网页已清空且完成压力清扫（未刷新主界面 · 任务零中断）';
  deps.appendAlert('ACTION', summary);
  return {
    ...purgeRes,
    ok: true,
    beforeTotalMb: Number(beforeTotalMb.toFixed(1)),
    afterTotalMb: Number(afterTotalMb.toFixed(1)),
    beforeRenGpuMb: Number(beforeRenGpuMb.toFixed(1)),
    afterRenGpuMb: Number(afterRenGpuMb.toFixed(1)),
    realDropMb,
    effectiveDropMb,
    snapshot: after,
    summary
  };
}

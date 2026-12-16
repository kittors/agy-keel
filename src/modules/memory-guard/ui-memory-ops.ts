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
  const sameMetric = (!before?.mem_source || before.mem_source === 'footprint') && (!after?.mem_source || after.mem_source === 'footprint');
  const afterRenGpuMb = Number(after?.renderers?.total_mb || 0) + Number(after?.gpu_mb || 0);
  const freedMb = sameMetric ? Math.max(0, Number((beforeRenGpuMb - afterRenGpuMb).toFixed(1))) : 0;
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
  if (!deps.cdpHub) return { ok: false as const, error: '未连接调试通道' };
  const before = deps.getLatestSnapshot() || await deps.refresh({ includeHotspots: false });
  const beforeTotalMb = Number(before?.ag_total_mb || 0);
  const beforeRenGpuMb = Number(before?.renderers?.total_mb || 0) + Number(before?.gpu_mb || 0);
  const swapUsedMb = Number(before?.swap?.used_mb || 0);
  const purgeRes = await deps.cdpHub.runSilentMemoryPurge({ includeLocalPreviews, swapUsedMb });
  if (!purgeRes.ok) return { ok: false as const, error: purgeRes.error || '无感释放失败' };
  await new Promise(resolve => setTimeout(resolve, purgeRes.purgedWebviews > 0 ? 900 : 250));
  const after = await deps.refresh({ includeHotspots: false });
  const sameMetric = (!before?.mem_source || before.mem_source === 'footprint') && (!after?.mem_source || after.mem_source === 'footprint');
  const afterTotalMb = Number(after?.ag_total_mb || beforeTotalMb);
  const afterRenGpuMb = Number(after?.renderers?.total_mb || 0) + Number(after?.gpu_mb || 0);
  const realDropMb = sameMetric ? Math.max(0, Number((beforeRenGpuMb - afterRenGpuMb).toFixed(1))) : 0;
  const effectiveDropMb = realDropMb;
  const parts: string[] = [];
  if (purgeRes.purgedWebviews > 0) parts.push(`清理 ${purgeRes.purgedWebviews} 个后台网页`);
  if (realDropMb >= 10) parts.push(`实降 ${fmtSz(realDropMb)}`);
  else if (purgeRes.jsReclaimedMb >= 15) parts.push(`回收 V8 堆 ${fmtSz(purgeRes.jsReclaimedMb)}`);
  if (purgeRes.nodesReclaimed >= 500) parts.push(`扫除 ${purgeRes.nodesReclaimed.toLocaleString('en-US')} 孤立节点`);
  let summary: string;
  if (!sameMetric) {
    summary = purgeRes.purgedWebviews > 0
      ? `已清理 ${purgeRes.purgedWebviews} 个后台网页，系统内存采样暂忙，稍后同步真实占用`
      : '已执行压力清扫，系统内存采样暂忙，稍后同步真实占用';
  } else if (parts.length > 0) {
    summary = `释放完成：${parts.join(' · ')}（任务零中断）`;
  } else {
    const lsMb = Number(after?.language_server?.mem_mb || 0);
    const taskMb = Number(after?.session_tasks?.tree_total_mb ?? after?.session_tasks?.total_mb ?? 0);
    const hint = lsMb >= 2500
      ? `主力占用在核心引擎 ${fmtSz(lsMb)}（需空闲时重启应用）`
      : (taskMb >= 800 ? `主力占用在派生任务 ${fmtSz(taskMb)}（可在进程页按需清理）` : '主力占用在主窗口渲染缓存（可点重载界面重置）');
    summary = purgeRes.skippedFullGcForSwap
      ? `后台已无僵尸网页，本次物理内存未明显下降（高虚拟内存下已跳过主窗口全堆扫描防卡顿）：${hint}`
      : `后台已无僵尸网页，本次物理内存未明显下降：${hint}`;
  }
  deps.appendAlert('ACTION', summary);
  setImmediate(() => { maybeTrimHeap(0, 0); });
  return {
    ...purgeRes,
    ok: true as const,
    sameMetric,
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

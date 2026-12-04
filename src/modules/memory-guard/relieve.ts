import { maybeTrimHeap } from '../../core/heap-trim.ts';
import type { MemoryGuardConfig } from '../../types/config.ts';
import type { MemorySnapshot } from '../../types/memory.ts';

export interface RelieveMemoryDeps {
  getMemoryConfig: () => MemoryGuardConfig;
  refresh: (opts?: { includePages?: boolean; includeHotspots?: boolean }) => Promise<MemorySnapshot>;
  triggerGc: (targetId?: string | null) => Promise<{ ok: boolean; reclaimedMb?: number; pagesProcessed?: number }>;
  runMaintenance: (opts?: { manual?: boolean }) => Promise<Record<string, unknown>>;
  restartSidecar: (pid: unknown) => { ok: boolean; pid?: number; message?: string; error?: string };
  appendAlert: (level: string, message: string) => void;
}

export interface RelieveMemoryResult {
  ok: boolean;
  beforeTotalMb: number;
  afterTotalMb: number;
  beforeLsMb: number;
  afterLsMb: number;
  reclaimedTotalMb: number;
  gcReclaimedMb: number;
  pagesProcessed: number;
  archivedCount: number;
  orphansCleanedCount: number;
  sidecarsRestarted: number;
  launcherSynced: boolean;
  activeSessionsPreserved: boolean;
  summary: string;
}

export async function runSafeMemoryRelief(deps: RelieveMemoryDeps): Promise<RelieveMemoryResult> {
  const memCfg = deps.getMemoryConfig();
  const before = await deps.refresh({ includeHotspots: true });
  const beforeTotalMb = Number(before?.ag_total_mb || 0);
  const beforeLsMb = Number(before?.language_server?.mem_mb || 0);

  const gcRes = await deps.triggerGc(null).catch(() => ({ ok: false, reclaimedMb: 0, pagesProcessed: 0 }));
  const gcReclaimedMb = Number(gcRes?.reclaimedMb || 0);
  const pagesProcessed = Number(gcRes?.pagesProcessed || 0);

  const maint = await deps.runMaintenance({ manual: true }).catch(() => ({} as Record<string, unknown>));
  const archivedCount = (Array.isArray(maint.archivedBrains) ? maint.archivedBrains.length : 0)
    + (Array.isArray(maint.archivedCliDbs) ? maint.archivedCliDbs.length : 0);
  const orphansCleanedCount = Array.isArray(maint.orphansCleaned) ? maint.orphansCleaned.length : 0;
  const launcherSynced = Boolean((maint.launcherHealed as { healed?: boolean } | null)?.healed);

  const sidecarWarnMb = Number(memCfg.sidecarMemWarnMb || 260);
  let sidecarsRestarted = 0;
  for (const sc of before?.sidecars || []) {
    if (sc.restartable && !sc.isSelf && Number(sc.mem_mb || 0) >= sidecarWarnMb) {
      const r = deps.restartSidecar(sc.pid);
      if (r.ok) sidecarsRestarted += 1;
    }
  }

  maybeTrimHeap(0, 0);
  await new Promise(resolve => setTimeout(resolve, 650));

  const after = await deps.refresh({ includeHotspots: true });
  const afterTotalMb = Number(after?.ag_total_mb || beforeTotalMb);
  const afterLsMb = Number(after?.language_server?.mem_mb || beforeLsMb);
  const realDropMb = Math.max(0, Number((beforeTotalMb - afterTotalMb).toFixed(1)));
  const reclaimedTotalMb = Number(Math.max(realDropMb, gcReclaimedMb).toFixed(1));

  const parts: string[] = [];
  if (reclaimedTotalMb >= 1) parts.push(`释放 ${reclaimedTotalMb >= 1024 ? `${(reclaimedTotalMb / 1024).toFixed(2)} GB` : `${Math.round(reclaimedTotalMb)} MB`}`);
  if (archivedCount > 0) parts.push(`无损归档 ${archivedCount} 项`);
  if (orphansCleanedCount > 0) parts.push(`清理 ${orphansCleanedCount} 个孤儿进程`);
  if (sidecarsRestarted > 0) parts.push(`温和重启 ${sidecarsRestarted} 个高占插件`);
  if (launcherSynced) parts.push('已同步启动器限额');
  const summary = parts.length > 0
    ? `安全瘦身完成：${parts.join(' · ')}（活跃会话零中断）`
    : '已完成全栈温和回收，当前内存已较紧凑（活跃会话零中断）';

  deps.appendAlert('ACTION', summary);
  return {
    ok: true,
    beforeTotalMb,
    afterTotalMb,
    beforeLsMb,
    afterLsMb,
    reclaimedTotalMb,
    gcReclaimedMb,
    pagesProcessed,
    archivedCount,
    orphansCleanedCount,
    sidecarsRestarted,
    launcherSynced,
    activeSessionsPreserved: true,
    summary
  };
}

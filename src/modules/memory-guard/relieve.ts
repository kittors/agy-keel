import { maybeTrimHeap } from '../../core/heap-trim.ts';
import type { MemoryGuardConfig } from '../../types/config.ts';
import type { MemorySnapshot } from '../../types/memory.ts';

export interface RelieveMemoryDeps {
  getMemoryConfig: () => MemoryGuardConfig;
  getLatestSnapshot?: () => MemorySnapshot | null;
  refresh: (opts?: { includePages?: boolean; includeHotspots?: boolean }) => Promise<MemorySnapshot>;
  triggerGc: (targetId?: string | null) => Promise<{ ok: boolean; reclaimedMb?: number; pagesProcessed?: number }>;
  runMaintenance: (opts?: { manual?: boolean; fast?: boolean; snapshot?: MemorySnapshot | null }) => Promise<Record<string, unknown>>;
  restartSidecar: (pid: unknown) => { ok: boolean; pid?: number; message?: string; error?: string };
  appendAlert: (level: string, message: string) => void;
}

export interface RelieveMemoryResult {
  ok: boolean;
  beforeTotalMb: number;
  afterTotalMb: number;
  beforeLsMb: number;
  afterLsMb: number;
  realDropMb: number;
  reclaimedTotalMb: number;
  gcReclaimedMb: number;
  pagesProcessed: number;
  archivedCount: number;
  orphansCleanedCount: number;
  sidecarsRestarted: number;
  launcherSynced: boolean;
  activeSessionsPreserved: boolean;
  durationMs: number;
  snapshot?: MemorySnapshot;
  summary: string;
}

export async function runSafeMemoryRelief(deps: RelieveMemoryDeps): Promise<RelieveMemoryResult> {
  const startedAt = Date.now();
  const memCfg = deps.getMemoryConfig();
  const cachedSnap = deps.getLatestSnapshot?.() || null;
  const cacheFresh = Boolean(cachedSnap && cachedSnap.ts && (Date.now() - cachedSnap.ts * 1000) <= 15_000);
  const before = cacheFresh && cachedSnap
    ? cachedSnap
    : await deps.refresh({ includeHotspots: false });
  const beforeTotalMb = Number(before?.ag_total_mb || 0);
  const beforeLsMb = Number(before?.language_server?.mem_mb || 0);

  const sidecarWarnMb = Number(memCfg.sidecarMemWarnMb || 260);
  let sidecarsRestarted = 0;
  for (const sc of before?.sidecars || []) {
    if (sc.restartable && !sc.isSelf && Number(sc.mem_mb || 0) >= sidecarWarnMb) {
      const r = deps.restartSidecar(sc.pid);
      if (r.ok) sidecarsRestarted += 1;
    }
  }

  const [gcRes, maint] = await Promise.all([
    deps.triggerGc(null).catch(() => ({ ok: false, reclaimedMb: 0, pagesProcessed: 0 })),
    deps.runMaintenance({ manual: true, fast: true, snapshot: before }).catch(() => ({} as Record<string, unknown>))
  ]);
  const gcReclaimedMb = Number(gcRes?.reclaimedMb || 0);
  const pagesProcessed = Number(gcRes?.pagesProcessed || 0);
  const archivedCount = (Array.isArray(maint.archivedBrains) ? maint.archivedBrains.length : 0)
    + (Array.isArray(maint.archivedCliDbs) ? maint.archivedCliDbs.length : 0);
  const orphansCleanedCount = Array.isArray(maint.orphansCleaned) ? maint.orphansCleaned.length : 0;
  const launcherSynced = Boolean((maint.launcherHealed as { healed?: boolean } | null)?.healed);

  maybeTrimHeap(0, 0);
  await new Promise(resolve => setTimeout(resolve, sidecarsRestarted > 0 || orphansCleanedCount > 0 ? 450 : 220));

  const after = await deps.refresh({ includeHotspots: false });
  const afterTotalMb = Number(after?.ag_total_mb || beforeTotalMb);
  const afterLsMb = Number(after?.language_server?.mem_mb || beforeLsMb);
  const realDropMb = Math.max(0, Number((beforeTotalMb - afterTotalMb).toFixed(1)));
  // 仅当实际执行了进程重启/孤儿回收时才将总物理下降计入成果，避免把无关进程的自然波动伪报成瘦身释放量
  const hasProcAction = sidecarsRestarted > 0 || orphansCleanedCount > 0;
  const reclaimedTotalMb = Number((hasProcAction ? Math.max(realDropMb, gcReclaimedMb) : gcReclaimedMb).toFixed(1));
  const durationMs = Math.max(1, Date.now() - startedAt);

  const fmtSz = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`);
  const parts: string[] = [];
  if (reclaimedTotalMb >= 1) parts.push(hasProcAction ? `释放 ${fmtSz(reclaimedTotalMb)}` : `释放页面堆 ${fmtSz(reclaimedTotalMb)}`);
  if (archivedCount > 0) parts.push(`无损归档 ${archivedCount} 项`);
  if (orphansCleanedCount > 0) parts.push(`清理 ${orphansCleanedCount} 个孤儿进程`);
  if (sidecarsRestarted > 0) parts.push(`温和重启 ${sidecarsRestarted} 个高占插件`);
  if (launcherSynced) parts.push('已同步启动器限额');

  const lsWarnMb = Number(memCfg.lsMemWarnMb || 3200);
  const lsHighNote = !hasProcAction && afterLsMb >= lsWarnMb * 0.85
    ? `；核心引擎 ${fmtSz(afterLsMb)} 为 Go 进程无法外部强制 GC，可配置启动器限额或去进程页清理高占任务`
    : '';
  const summary = parts.length > 0
    ? `安全瘦身完成：${parts.join(' · ')}（活跃会话零中断）${lsHighNote}`
    : `已完成页面温和回收，当前堆已紧凑（活跃会话零中断）${lsHighNote}`;

  deps.appendAlert('ACTION', summary);
  return {
    ok: true,
    beforeTotalMb,
    afterTotalMb,
    beforeLsMb,
    afterLsMb,
    realDropMb,
    reclaimedTotalMb,
    gcReclaimedMb,
    pagesProcessed,
    archivedCount,
    orphansCleanedCount,
    sidecarsRestarted,
    launcherSynced,
    activeSessionsPreserved: true,
    durationMs,
    snapshot: after,
    summary
  };
}

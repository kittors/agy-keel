import type { MemoryGuardConfig } from '../../types/config.ts';
import type {
  MemoryPartTone,
  MemoryPressureInfo,
  MemoryPressureLevel,
  MemorySnapshot,
  QuickReclaimSummary
} from '../../types/memory.ts';
import { fmtAlertMb, type FdHotspotsSummary } from './health-alert-format.ts';

export interface AdaptiveMemoryThresholds {
  sysTotalMb: number;
  sysTotalGb: number;
  warnMb: number;
  critMb: number;
  swapWarnMb: number;
  swapCritMb: number;
  ramScale: number;
}

/**
 * 按本机物理总内存（GB）定义的平滑自适应阈值锚点：[总内存GB, 偏高WarnGB, 吃紧CritGB]
 * - 小内存机（8~16 GB）早提醒、守底线
 * - 中高内存机（24~64 GB）宽松从容，日常 6~10 GB 不误报
 * - 超大内存机（96~128+ GB）不打扰日常，同时保留异常泄漏封顶护栏（16 / 26 GB）
 */
const MEMORY_ANCHORS_GB: ReadonlyArray<readonly [number, number, number]> = [
  [8, 2.0, 3.0],
  [16, 4.0, 6.0],
  [24, 5.5, 8.5],
  [32, 7.0, 11.0],
  [48, 9.8, 15.5],
  [64, 12.0, 20.0],
  [96, 14.5, 23.5],
  [128, 16.0, 26.0]
];

function interpolateAnchorsGb(sysTotalGb: number): { warnGb: number; critGb: number } {
  if (sysTotalGb <= MEMORY_ANCHORS_GB[0][0]) {
    const warnGb = Math.max(1.2, sysTotalGb * 0.25);
    const critGb = Math.max(1.8, sysTotalGb * 0.375);
    return { warnGb, critGb };
  }
  const last = MEMORY_ANCHORS_GB[MEMORY_ANCHORS_GB.length - 1];
  if (sysTotalGb >= last[0]) {
    return { warnGb: last[1], critGb: last[2] };
  }
  for (let i = 0; i < MEMORY_ANCHORS_GB.length - 1; i++) {
    const [t0, w0, c0] = MEMORY_ANCHORS_GB[i];
    const [t1, w1, c1] = MEMORY_ANCHORS_GB[i + 1];
    if (sysTotalGb >= t0 && sysTotalGb <= t1) {
      const ratio = (sysTotalGb - t0) / (t1 - t0);
      return {
        warnGb: w0 + (w1 - w0) * ratio,
        critGb: c0 + (c1 - c0) * ratio
      };
    }
  }
  return { warnGb: 4.0, critGb: 6.0 };
}

export function computeAdaptiveMemoryThresholds(
  sysTotalMbInput?: number | null,
  memCfg: Partial<MemoryGuardConfig> = {}
): AdaptiveMemoryThresholds {
  const validTotalMb = Number.isFinite(Number(sysTotalMbInput)) && Number(sysTotalMbInput) >= 2048
    ? Math.round(Number(sysTotalMbInput))
    : 16384;
  const sysTotalGb = Math.max(2, Math.round((validTotalMb / 1024) * 10) / 10);
  const { warnGb, critGb } = interpolateAnchorsGb(sysTotalGb);
  const presetFactor = memCfg.preset === 'compact' ? 0.82 : 1.0;

  const warnMb = Math.round(warnGb * 1024 * presetFactor);
  const critMb = Math.round(critGb * 1024 * presetFactor);
  const swapWarnMb = Math.max(6144, Math.round(validTotalMb * 0.25));
  const swapCritMb = Math.round(swapWarnMb * 1.5);
  // 相对 16 GB 基准设备的温和弹性系数（16 GB = 1.0, 32 GB = 1.75, 64 GB = 3.0, 128 GB = 4.0）
  const ramScale = Math.max(0.65, Math.min(4.0, warnMb / 4096));

  return {
    sysTotalMb: validTotalMb,
    sysTotalGb,
    warnMb,
    critMb,
    swapWarnMb,
    swapCritMb,
    ramScale
  };
}

function elevateLevel(level: MemoryPressureLevel): MemoryPressureLevel {
  if (level === 'normal') return 'elevated';
  if (level === 'elevated') return 'high';
  return 'high';
}

export function evaluateMemoryPressure(
  snap: Partial<MemorySnapshot>,
  memCfg: Partial<MemoryGuardConfig> = {},
  selfMemWarnMb = 120
): MemoryPressureInfo {
  const sysTotalMbRaw = snap.sys_mem?.total_mb;
  const hasSysMem = Number.isFinite(Number(sysTotalMbRaw)) && Number(sysTotalMbRaw) >= 2048;
  const th = computeAdaptiveMemoryThresholds(hasSysMem ? Number(sysTotalMbRaw) : 16384, memCfg);

  const agTotalMb = Math.max(0, Number(snap.ag_total_mb) || 0);
  const lsMb = Math.max(0, Number(snap.language_server?.mem_mb) || 0);
  const renMb = Math.max(0, Number(snap.renderers?.total_mb) || 0);
  const gpuPlusMainMb = Math.max(0, Number(snap.gpu_mb) || 0) + Math.max(0, Number(snap.ag_main_mb) || 0);
  const scList = Array.isArray(snap.sidecars) ? snap.sidecars : [];
  const scWarnMb = Number(memCfg.sidecarMemWarnMb || 260);
  const taskMb = Math.max(0, Number(snap.session_tasks?.tree_total_mb ?? snap.session_tasks?.total_mb) || 0);
  const swapUsedMb = Math.max(0, Number(snap.swap?.used_mb) || 0);
  const growth = Number(snap.growth_mb_per_hour);
  const closableCount = Math.max(0, Number(snap.closable_webviews?.count) || 0);

  const appRatio = th.sysTotalMb > 0 ? Math.min(1, agTotalMb / th.sysTotalMb) : 0;
  const appPct = Math.round(appRatio * 100);

  let level: MemoryPressureLevel = 'normal';
  if (agTotalMb >= th.critMb) level = 'high';
  else if (agTotalMb >= th.warnMb) level = 'elevated';

  let swapBoosted = false;
  const swapElevated = swapUsedMb >= th.swapWarnMb;
  const swapCritical = swapUsedMb >= th.swapCritMb;
  if (agTotalMb >= 2048 && ((swapElevated && level === 'normal') || (swapCritical && level === 'elevated'))) {
    level = elevateLevel(level);
    swapBoosted = true;
  }

  // 分项就地着色：仅高亮真正偏高或拖后腿的单一项，避免满屏警告色
  const lsWarnLine = Math.max(3600, Math.round(th.warnMb * 0.56));
  const lsCritLine = Math.max(5200, Math.round(th.critMb * 0.62));
  let lsTone: MemoryPartTone = 'normal';
  if (lsMb >= lsCritLine) lsTone = 'crit';
  else if (lsMb >= lsWarnLine && (level !== 'normal' || (Number.isFinite(growth) && growth >= 180))) lsTone = 'warn';

  const renWarnLine = Math.max(1800, Math.round(th.warnMb * 0.34));
  const renCritLine = Math.max(3000, Math.round(th.critMb * 0.44));
  let renTone: MemoryPartTone = 'normal';
  if (renMb >= renCritLine) renTone = 'crit';
  else if (renMb >= renWarnLine || (closableCount >= 3 && renMb >= 1000)) renTone = 'warn';

  const gpuWarnLine = Math.max(1400, Math.round(th.warnMb * 0.28));
  const gpuCritLine = Math.max(2400, Math.round(th.critMb * 0.36));
  const gpuTone: MemoryPartTone = gpuPlusMainMb >= gpuCritLine ? 'crit' : (gpuPlusMainMb >= gpuWarnLine ? 'warn' : 'normal');

  const hasHotSidecar = scList.some(s => (s.isSelf ? s.mem_mb >= selfMemWarnMb : s.mem_mb >= scWarnMb));
  const scTone: MemoryPartTone = hasHotSidecar ? 'warn' : 'normal';

  const taskWarnLine = Math.max(2000, Math.round(th.warnMb * 0.38));
  const taskCritLine = Math.max(4500, Math.round(th.critMb * 0.55));
  const taskTone: MemoryPartTone = taskMb >= taskCritLine ? 'crit' : (taskMb >= taskWarnLine ? 'warn' : 'normal');

  const label = level === 'high' ? '吃紧' : (level === 'elevated' ? '偏高' : '正常');
  const totalGbLabel = `${Math.round(th.sysTotalGb)} GB`;
  const reasonParts: string[] = [
    `当前占本机 ${appPct}%（${fmtAlertMb(agTotalMb)} / ${totalGbLabel}）`,
    `本机偏高线 ${fmtAlertMb(th.warnMb)} · 吃紧线 ${fmtAlertMb(th.critMb)}`
  ];
  if (swapBoosted) {
    reasonParts.push(`受系统虚拟内存吃紧（${fmtAlertMb(swapUsedMb)}）影响自动上调一档`);
  }

  return {
    level,
    label,
    app_ratio: Number(appRatio.toFixed(4)),
    app_pct: appPct,
    sys_total_mb: th.sysTotalMb,
    sys_total_gb: Math.round(th.sysTotalGb),
    warn_mb: th.warnMb,
    crit_mb: th.critMb,
    swap_warn_mb: th.swapWarnMb,
    swap_elevated: swapElevated,
    swap_boosted: swapBoosted,
    reason: reasonParts.join('，'),
    part_tones: {
      ls: lsTone,
      ren: renTone,
      gpu: gpuTone,
      sc: scTone,
      task: taskTone
    }
  };
}

export function buildQuickReclaimSummary(
  snap: Partial<MemorySnapshot>,
  hotspots: FdHotspotsSummary | null = null,
  memCfg: Partial<MemoryGuardConfig> = {}
): QuickReclaimSummary {
  const closableCount = Math.max(0, Number(snap.closable_webviews?.count) || 0);
  const duplicateCount = Math.max(0, Number(snap.closable_webviews?.duplicate_count) || 0);
  const renderCacheMb = Math.round(
    Math.max(0, Number(snap.renderers?.total_mb) || 0) + Math.max(0, Number(snap.gpu_mb) || 0)
  );

  const scWarnMb = Number(memCfg.sidecarMemWarnMb || 260);
  const hotSidecars = (snap.sidecars || [])
    .filter(s => s.restartable && !s.isSelf && Number(s.mem_mb || 0) >= scWarnMb)
    .sort((a, b) => Number(b.mem_mb || 0) - Number(a.mem_mb || 0));
  const topSc = hotSidecars[0];

  const taskItems = Array.isArray(snap.session_tasks?.items) ? snap.session_tasks.items : [];
  const taskTotalMb = Math.round(Math.max(0, Number(snap.session_tasks?.tree_total_mb ?? snap.session_tasks?.total_mb) || 0));
  const stoppableTasks = taskItems.filter(t => t.stoppable);

  const brainCount = Math.max(0, Number(hotspots?.eligibleBrainCount) || 0);
  const cliDbCount = Math.max(0, Number(hotspots?.staleCliDbsCount) || 0);
  const brainMb = hotspots
    ? (hotspots.eligibleBrainMb ?? hotspots.brainHotspots.filter(h => h.eligible).reduce((sum, h) => sum + h.sizeMb, 0))
    : 0;
  const diskMb = Math.round((Number(brainMb) || 0) + (Number(hotspots?.staleCliDbsMb) || 0));

  return {
    closable_webviews: closableCount,
    duplicate_webviews: duplicateCount,
    render_cache_mb: renderCacheMb,
    hot_sidecar: topSc
      ? { pid: topSc.pid, name: topSc.name, label: topSc.label || topSc.name, mem_mb: Math.round(topSc.mem_mb) }
      : null,
    high_tasks: taskTotalMb >= 800 && stoppableTasks.length > 0
      ? { count: stoppableTasks.length, total_mb: taskTotalMb }
      : null,
    archivable_disk: (brainCount > 0 || cliDbCount > 0) && diskMb >= 5
      ? { brain_count: brainCount, cli_db_count: cliDbCount, total_mb: diskMb }
      : null
  };
}

import { join } from 'node:path';
import type { SharedCdpHub } from '../../core/cdp-hub.ts';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.ts';
import { maybeTrimHeap } from '../../core/heap-trim.ts';
import {
  ANTIGRAVITY_DIR,
  ARCHIVE_BRAIN_DIR,
  ARCHIVE_CLI_DB_DIR,
  ARCHIVE_DIR,
  BRAIN_DIR,
  CLI_CONVERSATIONS_DIR,
  CONVERSATIONS_DIR,
  HOOKS_PATH,
  KEEL_DIRECT_APP_PATH,
  LAUNCHER_APP_PATH,
  LEGACY_AUTO_BRAIN_ARCHIVE_DIR,
  LOGS_DIR,
  PLUGINS_DIR,
  POWERTOOLS_LAUNCH_SCRIPT_PATH,
  SPILLS_DIR
} from '../../core/paths.ts';
import type { ConfigStore } from '../../types/config.ts';
import type { MemorySnapshot, ProcessInfo } from '../../types/memory.ts';
import { collectSystemSnapshot, computeGrowthSlopeMbPerHour } from './collector.ts';
import { evaluateHealth, type EvaluateHealthExtras } from './health-eval.ts';
import {
  appendMemoryAlert,
  appendMetricHistoryPoint,
  getRecentMemoryAlerts,
  loadMetricHistory,
  maybeNotifyMemoryAlert,
  type MetricHistoryPoint
} from './history-log.ts';
import { runSafeMemoryRelief } from './relieve.ts';
import {
  archiveIdleBrainPngs,
  archiveStaleCliDbs,
  cleanIdleTempMedia,
  cleanOldSpills,
  cleanOrphanSidecars,
  ensureLauncherMemLimit,
  inspectHooksHealth,
  inspectLauncherGuard,
  invalidateHotspotCache,
  listArchives,
  restartSidecarProcess,
  restoreBrainArchive,
  scanFdHotspotsAsync,
  terminateSessionTaskBatch,
  terminateSessionTaskProcess
} from './healer.ts';
import type { SessionCandidateInput } from './workspace-index.ts';

export function createMemoryGuardModule({
  configStore,
  cdpHub,
  getSpotlightSnapshot = null
}: {
  configStore: ConfigStore;
  cdpHub?: SharedCdpHub | null;
  getSpotlightSnapshot?: (() => { sessions?: SessionCandidateInput[] } | null) | null;
}) {
  let latestSnapshot: MemorySnapshot | null = null;
  let latestProcs: ProcessInfo[] = [];
  let latestProjectServicePids = new Set<number>();
  let latestHotspots: Awaited<ReturnType<typeof scanFdHotspotsAsync>> | null = null;
  let latestHotspotsAt = 0;
  let hotspotScanPromise: Promise<Awaited<ReturnType<typeof scanFdHotspotsAsync>>> | null = null;
  let history: MetricHistoryPoint[] = [];
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let healTimer: ReturnType<typeof setTimeout> | null = null;
  let bootHotspotTimer: ReturnType<typeof setTimeout> | null = null;
  let collecting: Promise<MemorySnapshot> | null = null;
  let running = false;

  const lsLogPath = join(LOGS_DIR, 'language_server.log');
  const archivePaths = {
    brainDir: BRAIN_DIR,
    conversationsDir: CONVERSATIONS_DIR,
    cliConversationsDir: CLI_CONVERSATIONS_DIR,
    archiveDir: ARCHIVE_DIR,
    archiveBrainDir: ARCHIVE_BRAIN_DIR,
    legacyAutoBrainArchiveDir: LEGACY_AUTO_BRAIN_ARCHIVE_DIR,
    archiveCliDbDir: ARCHIVE_CLI_DB_DIR
  };
  const launcherPaths = {
    keelAppPath: KEEL_DIRECT_APP_PATH,
    launcherAppPath: LAUNCHER_APP_PATH,
    powertoolsLaunchScriptPath: POWERTOOLS_LAUNCH_SCRIPT_PATH
  };

  const appendAlert = appendMemoryAlert;
  const getRecentAlerts = getRecentMemoryAlerts;
  const maybeNotify = maybeNotifyMemoryAlert;
  const loadHistory = loadMetricHistory;
  const appendMetricPoint = (snap: MemorySnapshot, memCfg: ReturnType<ConfigStore['get']>['memory']): void => {
    history = appendMetricHistoryPoint(history, snap, memCfg);
  };

  function applyHealth(snap: MemorySnapshot, cfg: ReturnType<ConfigStore['get']>): void {
    const health = evaluateHealth(snap, cfg.memory, cfg.selfMemWarnMb, {
      hotspots: latestHotspots,
      convSummaryMap: readConversationSummaryIndex(ANTIGRAVITY_DIR, Date.now(), 320),
      rendererPages: (snap.renderer_pages || null) as EvaluateHealthExtras['rendererPages']
    });
    snap.status = health.status;
    snap.warnings = health.warnings;
    snap.criticals = health.criticals;
    snap.alert_details = health.alert_details;
  }

  async function refreshHotspots({ forceRescan = false } = {}): Promise<Awaited<ReturnType<typeof scanFdHotspotsAsync>>> {
    if (hotspotScanPromise && !forceRescan) return hotspotScanPromise;
    const task = (async () => {
      const cfg = configStore.get();
      const res = await scanFdHotspotsAsync(archivePaths, cfg.memory, { forceRescan, shouldAbort: () => !running });
      if (!running) return res;
      latestHotspots = res;
      latestHotspotsAt = Date.now();
      if (latestSnapshot) applyHealth(latestSnapshot, cfg);
      return res;
    })();
    hotspotScanPromise = task;
    try { return await task; } finally { if (hotspotScanPromise === task) hotspotScanPromise = null; }
  }

  async function refresh({ includePages = false, includeHotspots = false } = {}): Promise<MemorySnapshot> {
    if (collecting) return collecting;
    collecting = (async () => {
      const cfg = configStore.get();
      const snap = await collectSystemSnapshot({
        brainDir: BRAIN_DIR, lsLogPath, memCfg: cfg.memory, selfMemWarnMb: cfg.selfMemWarnMb,
        inspectHooksHealth: () => inspectHooksHealth({ hooksPath: HOOKS_PATH, pluginsDir: PLUGINS_DIR }),
        inspectLauncherGuard: () => inspectLauncherGuard(launcherPaths, cfg.memory),
        getSpotlightSnapshot
      });
      latestProcs = snap._rawProcs || [];
      latestProjectServicePids = new Set(snap._projectServicePids || []);
      const cleanSnap: MemorySnapshot = { ...snap };
      delete cleanSnap._rawProcs;
      delete cleanSnap._projectServicePids;
      appendMetricPoint(cleanSnap, cfg.memory);
      cleanSnap.growth_mb_per_hour = computeGrowthSlopeMbPerHour(history);
      if (includeHotspots) await refreshHotspots();
      else if (running && latestHotspotsAt > 0 && Date.now() - latestHotspotsAt >= 180_000) void refreshHotspots().catch(() => {});
      if (includePages && cdpHub) cleanSnap.renderer_pages = await cdpHub.inspectRendererHeaps();
      applyHealth(cleanSnap, cfg);
      latestSnapshot = cleanSnap;
      maybeTrimHeap(20, 45_000);
      return cleanSnap;
    })();
    try { return await collecting; } finally { collecting = null; }
  }

  async function runMaintenance({ manual = true, fast = false, snapshot = null }: { manual?: boolean; fast?: boolean; snapshot?: MemorySnapshot | null } = {}) {
    const cfg = configStore.get();
    const mem = cfg.memory;
    const snap = fast && snapshot ? snapshot : await refresh({ includeHotspots: !fast });
    const result: Record<string, unknown> = {
      archivedBrains: [],
      archivedCliDbs: [],
      orphansCleaned: [],
      spillsRemoved: 0,
      launcherHealed: null
    };

    if (manual || mem.autoCleanupOrphanSidecars) {
      const cleaned = await cleanOrphanSidecars(latestProcs, { minAgeSec: mem.orphanMinAgeSec });
      result.orphansCleaned = cleaned;
      if (cleaned.length > 0) appendAlert('HEAL', `回收 ${cleaned.length} 个孤儿进程`);
    }
    const shouldArchiveBrains = !fast || Boolean(latestHotspots && latestHotspots.eligibleBrainCount > 0);
    if (shouldArchiveBrains && (manual || mem.autoArchiveIdleBrainPngs)) {
      const archived = await archiveIdleBrainPngs(archivePaths, mem, { preScannedHotspots: latestHotspots?.brainHotspots || null });
      result.archivedBrains = archived;
      for (const b of archived) appendAlert('HEAL', `无损归档会话 ${b.conversationId.slice(0, 12)} 的 ${b.pngCount} 张截图 (${b.sizeMb} MB)`);
    }
    if (manual || mem.autoArchiveStaleCliDbs) {
      const moved = archiveStaleCliDbs(archivePaths, mem);
      result.archivedCliDbs = moved;
      if (moved.length > 0) appendAlert('HEAL', `无损归档 ${moved.length} 个陈旧 CLI 数据库`);
    }
    if (!fast && (manual || mem.autoArchiveIdleBrainPngs)) {
      const cleanedMedia = cleanIdleTempMedia(archivePaths, mem);
      result.tempMediaCleaned = cleanedMedia;
      if (cleanedMedia.filesRemoved > 0) appendAlert('HEAL', `清理闲置临时媒体 ${cleanedMedia.filesRemoved} 项 (${cleanedMedia.freedMb} MB)`);
    }
    if (manual || mem.autoCleanupOldSpills) result.spillsRemoved = cleanOldSpills(SPILLS_DIR, mem);
    if (manual || mem.autoHealLauncherMemLimit) {
      const g = inspectLauncherGuard(launcherPaths, mem);
      if (g.kind !== 'none' && (!g.present || !g.synced)) {
        const lh = await ensureLauncherMemLimit(launcherPaths, mem);
        result.launcherHealed = lh;
        if (lh?.healed) appendAlert('HEAL', `已守护启动器限额 GOMEMLIMIT=${mem.gomemlimit} GOGC=${mem.gogc}`);
      }
    }

    if (!fast) {
      if (snap?.criticals?.length) {
        const msg = snap.criticals.join('；');
        appendAlert('CRITICAL', msg);
        maybeNotify(mem, 'critical', 'Keel 内存守护', '检测到高内存/句柄风险（未中断会话）', msg);
      } else if (snap?.warnings?.length) {
        const msg = snap.warnings.join('；');
        appendAlert('WARN', msg);
        maybeNotify(mem, 'warn', 'Keel 内存守护', '资源占用提醒', msg);
      }
      await refreshHotspots();
      await refresh();
    }
    return result;
  }

  function scheduleAutoHeal(): void {
    if (!running) return;
    const intervalMs = Math.max(60, Number(configStore.get().memory.sidecarPollIntervalSec || 300)) * 1000;
    healTimer = setTimeout(async () => {
      healTimer = null;
      if (!running) return;
      try { await runMaintenance({ manual: false }); } catch {}
      scheduleAutoHeal();
    }, intervalMs);
    healTimer.unref?.();
  }

  function stopTimers(): void {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (healTimer) { clearTimeout(healTimer); healTimer = null; }
    if (bootHotspotTimer) { clearTimeout(bootHotspotTimer); bootHotspotTimer = null; }
  }

  async function start(): Promise<void> {
    running = true;
    history = loadHistory();
    await refresh({ includeHotspots: false }).catch(() => {});
    stopTimers();
    bootHotspotTimer = setTimeout(() => { bootHotspotTimer = null; if (running) void refreshHotspots().catch(() => {}); }, 2500);
    bootHotspotTimer.unref?.();
    pollTimer = setInterval(() => { refresh().catch(() => {}); }, 30_000);
    pollTimer.unref?.();
    healTimer = setTimeout(() => { healTimer = null; scheduleAutoHeal(); }, 15_000);
    healTimer.unref?.();
  }

  async function dispose(): Promise<void> {
    running = false;
    stopTimers();
    latestProcs = [];
    latestProjectServicePids.clear();
  }

  return {
    start,
    dispose,
    refresh,
    getSnapshot: () => latestSnapshot,
    getHistory: () => history,
    getRecentAlerts,
    async inspectHeaps() {
      return cdpHub ? cdpHub.inspectRendererHeaps() : { available: false, pages: [], totalUsedMb: 0 };
    },
    async triggerGc(targetId: string | null = null) {
      const res = cdpHub ? await cdpHub.triggerGentleGc({ targetId }) : { ok: false, reason: 'cdp_unavailable' };
      if (res.ok && 'reclaimedMb' in res) appendAlert('ACTION', `温和释放渲染器 V8 堆内存 ${res.reclaimedMb} MB (${res.pagesProcessed} 页)`);
      return res;
    },
    async closeWebviewPage(targetId: string) {
      const res = cdpHub ? await cdpHub.closeWebviewTarget({ targetId }) : { ok: false, error: '未连接调试通道' };
      if (res.ok && 'title' in res) appendAlert('ACTION', `关闭闲置预览页：${res.title}`);
      return res;
    },
    async closeIdleWebviewPages(opts: { includeLocalPreviews?: boolean } = {}) {
      const res = cdpHub ? await cdpHub.closeIdleExternalWebviews(opts) : { ok: false, closedCount: 0, closedTitles: [] as string[], error: '未连接调试通道' };
      if (res.ok && res.closedCount > 0) appendAlert('ACTION', `清理 ${res.closedCount} 个后台闲置预览页`);
      return res;
    },
    async reloadInterfaceToFreeMemory({ includeLocalPreviews = true } = {}) {
      if (!cdpHub) return { ok: false, error: '未连接调试通道' };
      const before = latestSnapshot || await refresh({ includeHotspots: false });
      const beforeRenGpuMb = Number(before?.renderers?.total_mb || 0) + Number(before?.gpu_mb || 0);
      const closedRes = await cdpHub.closeIdleExternalWebviews({ includeLocalPreviews }).catch(() => ({ ok: false, closedCount: 0, closedTitles: [] as string[] }));
      const reloadRes = await cdpHub.reloadHubPages();
      if (!reloadRes.ok && (closedRes.closedCount || 0) === 0) {
        return { ok: false, error: reloadRes.error || '界面重载失败' };
      }
      await new Promise(resolve => setTimeout(resolve, 2200));
      const after = await refresh({ includeHotspots: false });
      const afterRenGpuMb = Number(after?.renderers?.total_mb || 0) + Number(after?.gpu_mb || 0);
      const freedMb = Math.max(0, Number((beforeRenGpuMb - afterRenGpuMb).toFixed(1)));
      const parts: string[] = [];
      if (closedRes.closedCount > 0) parts.push(`关闭 ${closedRes.closedCount} 个后台预览页`);
      if (reloadRes.reloadedCount > 0) parts.push('已重载主界面清空渲染缓存');
      if (freedMb >= 10) parts.push(`界面与图形内存下降 ${freedMb >= 1024 ? `${(freedMb / 1024).toFixed(2)} GB` : `${Math.round(freedMb)} MB`}`);
      const summary = `${parts.join(' · ') || '界面缓存已重置'}（后台任务与核心引擎零中断）`;
      appendAlert('ACTION', summary);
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
    },
    async getHotspots({ refresh: forceRefresh = false } = {}) {
      if (!forceRefresh && latestHotspots) {
        if (Date.now() - latestHotspotsAt >= 60_000) void refreshHotspots().catch(() => {});
        return latestHotspots;
      }
      return refreshHotspots({ forceRescan: forceRefresh });
    },
    getArchives: () => listArchives(archivePaths),
    async archiveConversation(conversationId: string) {
      const res = await archiveIdleBrainPngs(archivePaths, configStore.get().memory, { conversationId, forceThreshold: true });
      invalidateHotspotCache(BRAIN_DIR, conversationId);
      await refreshHotspots();
      if (res.length > 0) appendAlert('ACTION', `手动归档会话 ${conversationId.slice(0, 12)} 的 ${res[0].pngCount} 张截图 (${res[0].sizeMb} MB)`);
      return { ok: res.length > 0, archived: res };
    },
    async restoreArchive(archiveId: string) {
      const res = await restoreBrainArchive(archivePaths, archiveId);
      if (res.ok) {
        appendAlert('ACTION', `还原归档 ${archiveId} (${res.restoredCount} 文件)`);
        invalidateHotspotCache(BRAIN_DIR);
        await refreshHotspots();
      }
      return res;
    },
    runMaintenance,
    async relievePressure() {
      return runSafeMemoryRelief({
        getMemoryConfig: () => configStore.get().memory,
        getLatestSnapshot: () => latestSnapshot,
        refresh,
        triggerGc: (targetId = null) => (cdpHub ? cdpHub.triggerGentleGc({ targetId }) : Promise.resolve({ ok: false, reclaimedMb: 0, pagesProcessed: 0 })),
        runMaintenance,
        restartSidecar: (pid: unknown) => restartSidecarProcess({ pid, rawProcs: latestProcs }),
        appendAlert
      });
    },
    async applyLauncherGuard() {
      const cfg = configStore.get();
      const res = await ensureLauncherMemLimit(launcherPaths, cfg.memory);
      if (res.healed) appendAlert('ACTION', `更新启动器限额 GOMEMLIMIT=${cfg.memory.gomemlimit} GOGC=${cfg.memory.gogc}`);
      return res;
    },
    restartSidecar(pid: unknown) {
      const res = restartSidecarProcess({ pid, rawProcs: latestProcs });
      if (res.ok && res.message) appendAlert('ACTION', res.message);
      return res;
    },
    terminateSessionTask(pid: unknown) {
      const res = terminateSessionTaskProcess({ pid, rawProcs: latestProcs, allowedProjectServicePids: latestProjectServicePids });
      if (res.ok && res.message) appendAlert('ACTION', res.message);
      return res;
    },
    terminateSessionTasks(pids: unknown[]) {
      const res = terminateSessionTaskBatch({ pids, rawProcs: latestProcs, allowedProjectServicePids: latestProjectServicePids });
      if (res.ok && res.message) appendAlert('ACTION', res.message);
      return res;
    }
  };
}

export type MemoryGuardModule = ReturnType<typeof createMemoryGuardModule>;

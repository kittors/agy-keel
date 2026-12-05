import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SharedCdpHub } from '../../core/cdp-hub.ts';
import { atomicWriteJson } from '../../core/config.ts';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.ts';
import { maybeTrimHeap } from '../../core/heap-trim.ts';
import {
  ALERTS_LOG_PATH,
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
  METRICS_LOG_PATH,
  NOTIFY_STATE_PATH,
  PLUGINS_DIR,
  POWERTOOLS_LAUNCH_SCRIPT_PATH,
  SPILLS_DIR,
  ensureKeelDirs
} from '../../core/paths.ts';
import type { ConfigStore, MemoryGuardConfig } from '../../types/config.ts';
import type { MemorySnapshot, ProcessInfo } from '../../types/memory.ts';
import { collectSystemSnapshot, computeGrowthSlopeMbPerHour } from './collector.ts';
import { evaluateHealth, type EvaluateHealthExtras } from './health-eval.ts';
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
  listArchives,
  restartSidecarProcess,
  restoreBrainArchive,
  scanFdHotspots,
  terminateSessionTaskBatch,
  terminateSessionTaskProcess
} from './healer.ts';
import type { SessionCandidateInput } from './workspace-index.ts';

interface MetricHistoryPoint {
  ts: number;
  timestamp: string;
  ag_total_mb: number;
  ls_mem_mb: number;
  ls_fds: number;
  self_mem_mb: number;
}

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
  let latestHotspots: ReturnType<typeof scanFdHotspots> | null = null;
  let latestHotspotsAt = 0;
  let history: MetricHistoryPoint[] = [];
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let healTimer: ReturnType<typeof setTimeout> | null = null;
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

  function appendAlert(level: string, message: string): void {
    try {
      ensureKeelDirs();
      appendFileSync(ALERTS_LOG_PATH, `[${new Date().toISOString()}] [${level}] ${message}\n`, { mode: 0o600 });
    } catch {}
  }

  function getRecentAlerts(limit = 15): string[] {
    if (!existsSync(ALERTS_LOG_PATH)) return [];
    try {
      return readFileSync(ALERTS_LOG_PATH, 'utf8').split(/\r?\n/).filter(Boolean).slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  function maybeNotify(memCfg: MemoryGuardConfig, key: string, title: string, subtitle: string, body: string): void {
    if (process.platform !== 'darwin' || !memCfg?.enableNotifications) return;
    let state: { last_notify_ts?: Record<string, number> } = { last_notify_ts: {} };
    try {
      if (existsSync(NOTIFY_STATE_PATH)) state = JSON.parse(readFileSync(NOTIFY_STATE_PATH, 'utf8')) || state;
    } catch {}
    const nowSec = Date.now() / 1000;
    const lastTs = Number(state.last_notify_ts?.[key] || 0);
    if (nowSec - lastTs < Number(memCfg.notifyCooldownSec || 3600)) return;
    state.last_notify_ts = { ...(state.last_notify_ts || {}), [key]: nowSec };
    try { atomicWriteJson(NOTIFY_STATE_PATH, state); } catch {}
    const sTitle = String(title).replace(/"/g, "'");
    const sSub = String(subtitle).replace(/"/g, "'");
    const sBody = String(body).replace(/"/g, "'").slice(0, 180);
    execFile('osascript', ['-e', `display notification "${sBody}" with title "${sTitle}" subtitle "${sSub}"`], { timeout: 5000 }, () => {});
  }

  function loadHistory(): MetricHistoryPoint[] {
    if (!existsSync(METRICS_LOG_PATH)) return [];
    try {
      return readFileSync(METRICS_LOG_PATH, 'utf8')
        .trim()
        .split(/\r?\n/)
        .slice(-60)
        .map(l => { try { return JSON.parse(l) as MetricHistoryPoint; } catch { return null; } })
        .filter((x): x is MetricHistoryPoint => Boolean(x));
    } catch {
      return [];
    }
  }

  function appendMetricPoint(snap: MemorySnapshot, memCfg: MemoryGuardConfig): void {
    const point: MetricHistoryPoint = {
      ts: snap.ts,
      timestamp: snap.timestamp,
      ag_total_mb: snap.ag_total_mb,
      ls_mem_mb: snap.language_server?.mem_mb || 0,
      ls_fds: snap.language_server?.total_fds || 0,
      self_mem_mb: snap.self_mem_mb || 0
    };
    history.push(point);
    if (history.length > 60) history = history.slice(-60);
    try {
      ensureKeelDirs();
      appendFileSync(METRICS_LOG_PATH, `${JSON.stringify(point)}\n`, { mode: 0o600 });
      if (statSync(METRICS_LOG_PATH).size > 384 * 1024) {
        const cutoff = Math.floor(Date.now() / 1000) - Number(memCfg?.metricsRetentionDays || 7) * 86400;
        const kept = readFileSync(METRICS_LOG_PATH, 'utf8')
          .split(/\r?\n/)
          .filter(Boolean)
          .filter(ln => { try { return ((JSON.parse(ln) as { ts?: number }).ts || 0) >= cutoff; } catch { return false; } });
        writeFileSync(METRICS_LOG_PATH, kept.length ? `${kept.join('\n')}\n` : '', { mode: 0o600 });
      }
    } catch {}
  }

  async function refresh({ includePages = false, includeHotspots = false } = {}): Promise<MemorySnapshot> {
    if (collecting) return collecting;
    collecting = (async () => {
      const cfg = configStore.get();
      const snap = await collectSystemSnapshot({
        brainDir: BRAIN_DIR,
        lsLogPath,
        memCfg: cfg.memory,
        selfMemWarnMb: cfg.selfMemWarnMb,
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
      const fdWarnLine = Number(cfg.memory.lsFdsWarn || 3000);
      const needsFreshHotspots = includeHotspots || !latestHotspots
        || (Date.now() - latestHotspotsAt >= 60_000 && Boolean(cleanSnap.language_server && cleanSnap.language_server.total_fds >= fdWarnLine * 0.85));
      if (needsFreshHotspots) {
        latestHotspots = scanFdHotspots(archivePaths, cfg.memory);
        latestHotspotsAt = Date.now();
      }
      if (includePages && cdpHub) cleanSnap.renderer_pages = await cdpHub.inspectRendererHeaps();
      const health = evaluateHealth(cleanSnap, cfg.memory, cfg.selfMemWarnMb, {
        hotspots: latestHotspots,
        convSummaryMap: readConversationSummaryIndex(ANTIGRAVITY_DIR, Date.now(), 320),
        rendererPages: (cleanSnap.renderer_pages || null) as EvaluateHealthExtras['rendererPages']
      });
      cleanSnap.status = health.status;
      cleanSnap.warnings = health.warnings;
      cleanSnap.criticals = health.criticals;
      cleanSnap.alert_details = health.alert_details;
      latestSnapshot = cleanSnap;
      maybeTrimHeap(20, 45_000);
      return cleanSnap;
    })();
    try {
      return await collecting;
    } finally {
      collecting = null;
    }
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
      const archived = await archiveIdleBrainPngs(archivePaths, mem);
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
      latestHotspots = scanFdHotspots(archivePaths, mem);
      latestHotspotsAt = Date.now();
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
  }

  async function start(): Promise<void> {
    running = true;
    history = loadHistory();
    await refresh({ includeHotspots: true }).catch(() => {});
    stopTimers();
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
    async closeIdleWebviewPages() {
      const res = cdpHub ? await cdpHub.closeIdleExternalWebviews() : { ok: false, closedCount: 0, closedTitles: [] as string[], error: '未连接调试通道' };
      if (res.ok && res.closedCount > 0) appendAlert('ACTION', `清理 ${res.closedCount} 个闲置外部预览页`);
      return res;
    },
    getHotspots() {
      latestHotspots = scanFdHotspots(archivePaths, configStore.get().memory);
      latestHotspotsAt = Date.now();
      return latestHotspots;
    },
    getArchives: () => listArchives(archivePaths),
    async archiveConversation(conversationId: string) {
      const res = await archiveIdleBrainPngs(archivePaths, configStore.get().memory, { conversationId, forceThreshold: true });
      latestHotspots = scanFdHotspots(archivePaths, configStore.get().memory);
      latestHotspotsAt = Date.now();
      if (res.length > 0) appendAlert('ACTION', `手动归档会话 ${conversationId.slice(0, 12)} 的 ${res[0].pngCount} 张截图 (${res[0].sizeMb} MB)`);
      return { ok: res.length > 0, archived: res };
    },
    async restoreArchive(archiveId: string) {
      const res = await restoreBrainArchive(archivePaths, archiveId);
      if (res.ok) {
        appendAlert('ACTION', `还原归档 ${archiveId} (${res.restoredCount} 文件)`);
        latestHotspots = scanFdHotspots(archivePaths, configStore.get().memory);
        latestHotspotsAt = Date.now();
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

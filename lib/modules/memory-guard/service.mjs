import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ARCHIVE_BRAIN_DIR,
  ARCHIVE_CLI_DB_DIR,
  BRAIN_DIR,
  CLI_CONVERSATIONS_DIR,
  LAUNCHER_APP_PATH,
  LOGS_DIR,
  METRICS_LOG_PATH,
  ensureKeelDirs
} from '../../core/paths.mjs';
import { collectSystemSnapshot, computeGrowthSlopeMbPerHour } from './collector.mjs';
import {
  archiveIdleBrainPngs,
  archiveStaleCliDbs,
  cleanOrphanSidecars,
  ensureLauncherMemLimit,
  inspectLauncherGuard,
  listArchives,
  restartSidecarProcess,
  restoreBrainArchive,
  scanFdHotspots,
  terminateSessionTaskProcess
} from './healer.mjs';

export function createMemoryGuardModule({ configStore, cdpHub }) {
  let latestSnapshot = null;
  let latestProcs = [];
  let history = [];
  let timer = null;
  let collecting = null;

  const lsLogPath = join(LOGS_DIR, 'language_server.log');
  const archivePaths = {
    brainDir: BRAIN_DIR,
    cliConversationsDir: CLI_CONVERSATIONS_DIR,
    archiveBrainDir: ARCHIVE_BRAIN_DIR,
    archiveCliDbDir: ARCHIVE_CLI_DB_DIR
  };

  function loadHistory() {
    if (!existsSync(METRICS_LOG_PATH)) return [];
    try {
      const lines = readFileSync(METRICS_LOG_PATH, 'utf8').trim().split(/\r?\n/).slice(-60);
      return lines.map(l => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
    } catch {
      return [];
    }
  }

  function appendMetricPoint(snap) {
    const point = {
      ts: snap.ts,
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
    } catch {}
  }

  async function refresh({ includePages = false } = {}) {
    if (collecting) return collecting;
    collecting = (async () => {
      const cfg = configStore.get();
      const snap = await collectSystemSnapshot({
        brainDir: BRAIN_DIR,
        lsLogPath,
        memCfg: cfg.memory,
        selfMemWarnMb: cfg.selfMemWarnMb,
        inspectLauncherGuard: () => inspectLauncherGuard(LAUNCHER_APP_PATH)
      });
      latestProcs = snap._rawProcs || [];
      const cleanSnap = { ...snap };
      delete cleanSnap._rawProcs;
      appendMetricPoint(cleanSnap);
      cleanSnap.growth_mb_per_hour = computeGrowthSlopeMbPerHour(history);
      if (includePages && cdpHub) {
        cleanSnap.renderer_pages = await cdpHub.inspectRendererHeaps();
      }
      latestSnapshot = cleanSnap;
      return cleanSnap;
    })();
    try {
      return await collecting;
    } finally {
      collecting = null;
    }
  }

  async function runMaintenance() {
    const cfg = configStore.get();
    const result = { archivedBrains: [], archivedCliDbs: [], orphansCleaned: [], launcherHealed: null };
    if (cfg.memory.autoArchiveIdleBrainPngs) {
      result.archivedBrains = await archiveIdleBrainPngs(archivePaths, cfg.memory);
    }
    if (cfg.memory.autoArchiveStaleCliDbs) {
      result.archivedCliDbs = archiveStaleCliDbs(archivePaths, cfg.memory);
    }
    if (cfg.memory.autoCleanupOrphanSidecars && latestProcs.length > 0) {
      result.orphansCleaned = await cleanOrphanSidecars(latestProcs);
    }
    if (cfg.memory.autoHealLauncherMemLimit) {
      result.launcherHealed = ensureLauncherMemLimit(LAUNCHER_APP_PATH, {
        gomemlimit: cfg.memory.gomemlimit,
        gogc: cfg.memory.gogc
      });
    }
    await refresh();
    return result;
  }

  async function start() {
    history = loadHistory();
    await refresh().catch(() => {});
    stopTimer();
    timer = setInterval(() => {
      refresh().catch(() => {});
    }, 30_000);
    timer.unref?.();
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  async function dispose() {
    stopTimer();
    latestProcs = [];
  }

  return {
    start,
    dispose,
    refresh,
    getSnapshot() {
      return latestSnapshot;
    },
    getHistory() {
      return history;
    },
    async inspectHeaps() {
      return cdpHub ? cdpHub.inspectRendererHeaps() : { available: false, pages: [], totalUsedMb: 0 };
    },
    async triggerGc(targetId = null) {
      return cdpHub ? cdpHub.triggerGentleGc({ targetId }) : { ok: false, reason: 'cdp_unavailable' };
    },
    getHotspots() {
      return scanFdHotspots(archivePaths, configStore.get().memory);
    },
    getArchives() {
      return listArchives(archivePaths);
    },
    async restoreArchive(archiveId) {
      return restoreBrainArchive(archivePaths, archiveId);
    },
    runMaintenance,
    applyLauncherGuard() {
      const cfg = configStore.get();
      return ensureLauncherMemLimit(LAUNCHER_APP_PATH, {
        gomemlimit: cfg.memory.gomemlimit,
        gogc: cfg.memory.gogc
      });
    },
    restartSidecar(pid) {
      return restartSidecarProcess({ pid, rawProcs: latestProcs });
    },
    terminateSessionTask(pid) {
      return terminateSessionTaskProcess({ pid, rawProcs: latestProcs });
    }
  };
}

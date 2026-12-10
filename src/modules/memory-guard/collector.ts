import { freemem, totalmem } from 'node:os';
import { dirname } from 'node:path';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.ts';
import type { MemoryGuardConfig } from '../../types/config.ts';
import type { ListeningPort, MemorySnapshot, ProcessInfo, SidecarProcessInfo } from '../../types/memory.ts';
import { evaluateHealth } from './health-eval.ts';
import {
  collectProcDetailsBatch,
  computeGrowthSlopeMbPerHour,
  countRecentListConvRpmFromTail,
  execSafe,
  getProcCwd,
  listActiveConversations,
  parseEtimeSec,
  parseListeningLsofOutput,
  parseLsLsofOutput,
  parsePsOutput,
  parseSizeMb,
  parseSwapUsageOutput,
  parseTopMemOutput,
  readTailUtf8
} from './parsers.ts';
import { probeListeningPorts } from './port-probe.ts';
import { extractSessionTasks } from './session-tasks.ts';
import {
  classifySessionTask,
  classifySidecarName,
  extractProjectHint,
  groupItemsByServiceCategory,
  humanizeSidecarName,
  resolveServiceGroupMeta
} from './task-classifier.ts';
import {
  collectWindowsSystemData,
  isAntigravityGpuArgs,
  isAntigravityMainArgs,
  isAntigravityRendererArgs,
  isKnownMcpArgs,
  isLanguageServerArgs,
  isSidecarLoaderArgs
} from './win-collector.ts';
import {
  collectProjectWorkspaces,
  isSystemOrDesktopAppProc,
  isValidProjectWorkspacePath,
  matchWorkspaceForProc,
  type SessionCandidateInput
} from './workspace-index.ts';

export {
  classifySessionTask,
  classifySidecarName,
  collectProjectWorkspaces,
  computeGrowthSlopeMbPerHour,
  countRecentListConvRpmFromTail,
  evaluateHealth,
  extractProjectHint,
  extractSessionTasks,
  groupItemsByServiceCategory,
  humanizeSidecarName,
  isSystemOrDesktopAppProc,
  isValidProjectWorkspacePath,
  listActiveConversations,
  parseEtimeSec,
  parseListeningLsofOutput,
  parseLsLsofOutput,
  parsePsOutput,
  parseSizeMb,
  parseSwapUsageOutput,
  parseTopMemOutput,
  probeListeningPorts,
  readTailUtf8,
  resolveServiceGroupMeta
};

export interface CollectSnapshotOptions {
  brainDir?: string;
  lsLogPath?: string;
  memCfg?: Partial<MemoryGuardConfig>;
  selfMemWarnMb?: number;
  inspectHooksHealth?: () => { ok: boolean; issue: string; issues: string[] };
  inspectLauncherGuard?: () => Record<string, unknown>;
  getSpotlightSnapshot?: (() => { sessions?: SessionCandidateInput[] } | null) | null;
  currentPid?: number;
}

const FOOTPRINT_CACHE_TTL_MS = 180_000;
const lastMacFootprintCache = new Map<number, { mem_mb: number; cmprs_mb: number; tsMs: number }>();

export function clearLastFootprintCache(): void {
  lastMacFootprintCache.clear();
}

export async function collectSystemSnapshot({
  brainDir = '',
  lsLogPath = '',
  memCfg = {},
  selfMemWarnMb = 120,
  inspectHooksHealth,
  inspectLauncherGuard,
  getSpotlightSnapshot = null,
  currentPid = process.pid
}: CollectSnapshotOptions = {}): Promise<MemorySnapshot> {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const topArgs = ['-l', '1', '-F', '-R', '-s', '0', '-stats', 'pid,mem,cmprs'];
  let procs: ProcessInfo[] = [];
  let topMap = new Map<number, { mem_mb: number; cmprs_mb: number }>();
  let swap = { total_mb: 0, used_mb: 0, free_mb: 0 };
  let listeningMap = new Map<number, ListeningPort[]>();
  const nowMs = Date.now();
  let memSource: 'footprint' | 'cached_footprint' | 'rss' = isMac ? 'rss' : 'footprint';

  if (isWin) {
    const winData = await collectWindowsSystemData();
    procs = winData.procs;
    swap = winData.swap;
    listeningMap = winData.listeningMap;
  } else {
    const [psOut, firstTopOut, swapOut, listenOut] = await Promise.all([
      execSafe('ps', ['-axo', 'pid=,ppid=,rss=,pcpu=,etime=,args='], 8000),
      isMac ? execSafe('top', topArgs, 15000) : Promise.resolve(''),
      isMac ? execSafe('sysctl', ['-n', 'vm.swapusage'], 5000) : Promise.resolve(''),
      execSafe('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], 4000, true)
    ]);

    procs = parsePsOutput(psOut);
    topMap = parseTopMemOutput(firstTopOut);
    if (isMac && topMap.size === 0) {
      const retryTopOut = await execSafe('top', topArgs, 12000);
      topMap = parseTopMemOutput(retryTopOut);
    }
    if (isMac && topMap.size > 0) {
      memSource = 'footprint';
      for (const [pid, val] of topMap.entries()) {
        lastMacFootprintCache.set(pid, { mem_mb: val.mem_mb, cmprs_mb: val.cmprs_mb, tsMs: nowMs });
      }
      if (lastMacFootprintCache.size > 1200) {
        for (const [pid, rec] of lastMacFootprintCache.entries()) {
          if (nowMs - rec.tsMs > FOOTPRINT_CACHE_TTL_MS) lastMacFootprintCache.delete(pid);
        }
      }
    } else if (isMac) {
      let usedCache = false;
      for (const p of procs) {
        const rec = lastMacFootprintCache.get(p.pid);
        if (rec && nowMs - rec.tsMs <= FOOTPRINT_CACHE_TTL_MS) {
          topMap.set(p.pid, { mem_mb: Math.max(rec.mem_mb, p.rss_mb), cmprs_mb: rec.cmprs_mb });
          usedCache = true;
        }
      }
      if (usedCache) memSource = 'cached_footprint';
    }
    swap = parseSwapUsageOutput(swapOut);
    listeningMap = parseListeningLsofOutput(listenOut);
  }

  let lsProc: ProcessInfo | null = null;
  let agMain: ProcessInfo | null = null;
  const renderers: ProcessInfo[] = [];
  const gpuProcs: ProcessInfo[] = [];
  const rawSidecars: ProcessInfo[] = [];
  const mcps: Array<{ pid: number; ppid: number; mem_mb: number; rss_mb: number; etime: string; cmd: string }> = [];

  for (const p of procs) {
    const t = topMap.get(p.pid);
    p.mem_mb = t ? t.mem_mb : p.rss_mb;
    p.cmprs_mb = t ? t.cmprs_mb : 0;

    if (isLanguageServerArgs(p.args)) {
      lsProc = p;
    } else if (isAntigravityMainArgs(p.args, p.ppid)) {
      agMain = p;
    } else if (isAntigravityRendererArgs(p.args)) {
      renderers.push(p);
    } else if (isAntigravityGpuArgs(p.args)) {
      gpuProcs.push(p);
    } else if (isSidecarLoaderArgs(p.args) || p.pid === currentPid) {
      rawSidecars.push(p);
    } else if (isKnownMcpArgs(p.args)) {
      mcps.push({ pid: p.pid, ppid: p.ppid, mem_mb: p.mem_mb, rss_mb: p.rss_mb, etime: p.etime || '', cmd: p.args.slice(0, 90) });
    }
  }

  const sidecars: SidecarProcessInfo[] = await Promise.all(
    rawSidecars.map(async p => {
      const cwd = p.pid === currentPid ? process.cwd() : await getProcCwd(p.pid);
      const name = p.pid === currentPid ? 'agy-keel' : classifySidecarName(cwd, p.pid);
      const isSelf = p.pid === currentPid || name === 'agy-keel';
      const isOrphan = p.ppid === 1 && !isSelf;
      const restartable = !isSelf && !isOrphan && lsProc !== null && p.ppid === lsProc.pid;
      return {
        pid: p.pid,
        ppid: p.ppid,
        name,
        label: humanizeSidecarName(name),
        cwd,
        ports: listeningMap.get(p.pid) || [],
        cpu_pct: p.cpu_pct || 0,
        mem_mb: p.mem_mb,
        rss_mb: p.rss_mb,
        cmprs_mb: p.cmprs_mb,
        etime: p.etime || '',
        age_sec: p.age_sec || 0,
        isSelf,
        isOrphan,
        restartable
      };
    })
  );
  sidecars.sort((a, b) => b.mem_mb - a.mem_mb);

  let lsFds = { total_fds: 0, closed_sockets: 0, brain_fds: 0, conv_db_fds: 0, cli_conv_fds: 0, max_dup_db: 0, max_dup_db_name: '' };
  let lsHasGomemlimit = false;
  let lsGomemlimitVal = '';
  if (lsProc && !isWin) {
    const [lsofOut, envOut] = await Promise.all([
      execSafe('lsof', ['-nP', '-p', String(lsProc.pid)], 12000),
      execSafe('ps', ['eww', '-p', String(lsProc.pid)], 4000)
    ]);
    lsFds = parseLsLsofOutput(lsofOut);
    const gm = envOut.match(/\bGOMEMLIMIT=([^\s]+)/);
    if (gm) { lsHasGomemlimit = true; lsGomemlimitVal = gm[1]; }
  }

  const rpcRpm = countRecentListConvRpmFromTail(readTailUtf8(lsLogPath, 65536));
  const activeConvs = listActiveConversations(brainDir, 900);
  const hooksHealth = typeof inspectHooksHealth === 'function' ? inspectHooksHealth() : { ok: true, issue: '', issues: [] };
  const launcherGuard = typeof inspectLauncherGuard === 'function' ? inspectLauncherGuard() : { present: false, status: 'unknown' };

  const knownPids = new Set<number>([
    ...(lsProc ? [lsProc.pid] : []),
    ...(agMain ? [agMain.pid] : []),
    ...renderers.map(p => p.pid),
    ...gpuProcs.map(p => p.pid),
    ...rawSidecars.map(p => p.pid),
    ...mcps.map(p => p.pid)
  ]);

  const procByPid = new Map(procs.map(p => [p.pid, p]));
  const appDataDir = brainDir ? dirname(brainDir) : '';
  const summaryIndex = appDataDir ? readConversationSummaryIndex(appDataDir, Date.now(), 320) : null;
  const spotSnap = typeof getSpotlightSnapshot === 'function' ? getSpotlightSnapshot() : null;
  const spotlightSessions = Array.isArray(spotSnap?.sessions) ? spotSnap.sessions : [];
  const projectWorkspaces = collectProjectWorkspaces(summaryIndex, spotlightSessions);

  const preTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid,
    minDisplayMb: 4,
    listeningMap,
    includeDetachedProjectServices: false
  });
  const candidatePidSet = new Set<number>();
  for (const it of preTasks.items) {
    let cur: ProcessInfo | null = procByPid.get(it.pid) || null;
    for (let depth = 0; depth < 7 && cur; depth++) {
      if (cur.pid === lsProc?.pid || cur.pid === agMain?.pid || cur.pid <= 1) break;
      candidatePidSet.add(cur.pid);
      cur = procByPid.get(cur.ppid) || null;
    }
  }
  const preTaskPidSet = new Set(preTasks.items.map(it => it.pid));
  const externalListenerCandidates: ProcessInfo[] = [];
  if (projectWorkspaces.length > 0) {
    for (const [pid, ports] of listeningMap.entries()) {
      if (!Array.isArray(ports) || !ports.length) continue;
      if (knownPids.has(pid) || preTaskPidSet.has(pid) || pid === currentPid) continue;
      const p = procByPid.get(pid);
      if (!p || isSystemOrDesktopAppProc(p.args)) continue;
      externalListenerCandidates.push(p);
      candidatePidSet.add(pid);
      if (externalListenerCandidates.length >= 40) break;
    }
  }

  const procDetailsMap = await collectProcDetailsBatch([...candidatePidSet]);
  const allCandidatePorts: ListeningPort[] = [];
  for (const it of preTasks.items) {
    for (const pt of (it.ports || [])) allCandidatePorts.push(pt);
  }
  for (const p of externalListenerCandidates) {
    const cwd = procDetailsMap.get(p.pid)?.cwd || '';
    if (!matchWorkspaceForProc(cwd, p.args, projectWorkspaces)) continue;
    for (const pt of (listeningMap.get(p.pid) || [])) allCandidatePorts.push(pt);
  }
  await probeListeningPorts(allCandidatePorts);

  const sessionTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid,
    minDisplayMb: 4,
    listeningMap,
    procDetailsMap,
    sessions: spotlightSessions,
    summaryIndex,
    projectWorkspaces,
    includeDetachedProjectServices: true,
    brainDir
  });

  const rendererTotalMb = Number(renderers.reduce((sum, r) => sum + r.mem_mb, 0).toFixed(1));
  const rendererMaxMb = Number(renderers.reduce((max, r) => Math.max(max, r.mem_mb), 0).toFixed(1));
  const gpuTotalMb = Number(gpuProcs.reduce((sum, g) => sum + g.mem_mb, 0).toFixed(1));
  const sidecarTotalMb = Number(sidecars.reduce((sum, s) => sum + s.mem_mb, 0).toFixed(1));
  const mcpTotalMb = Number(mcps.reduce((sum, m) => sum + m.mem_mb, 0).toFixed(1));
  const agMainWithHelpersMb = Number(((agMain ? agMain.mem_mb : 0) + (sessionTasks.extra_helper_mb || 0)).toFixed(1));
  const agCoreMb = Number(((lsProc ? lsProc.mem_mb : 0) + agMainWithHelpersMb + rendererTotalMb + gpuTotalMb + sidecarTotalMb + mcpTotalMb).toFixed(1));
  const agTotalMb = Number((agCoreMb + Number(sessionTasks.tree_total_mb ?? sessionTasks.total_mb ?? 0)).toFixed(1));
  const selfProc = sidecars.find(s => s.isSelf);
  const selfMemMb = selfProc ? selfProc.mem_mb : Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));

  const sysTotalMb = Math.max(1024, Math.round(totalmem() / (1024 * 1024)));
  const sysFreeMb = Math.max(0, Math.round(freemem() / (1024 * 1024)));

  const baseSnap: Omit<MemorySnapshot, 'status' | 'warnings' | 'criticals' | 'alert_details' | 'mem_pressure' | 'quick_reclaim'> = {
    timestamp: new Date().toISOString(),
    ts: Math.floor(Date.now() / 1000),
    ag_total_mb: agTotalMb,
    ag_core_mb: agCoreMb,
    self_mem_mb: selfMemMb,
    mem_source: memSource,
    sys_mem: { total_mb: sysTotalMb, free_mb: sysFreeMb },
    swap,
    language_server: lsProc ? {
      pid: lsProc.pid,
      etime: lsProc.etime || '',
      age_sec: lsProc.age_sec || 0,
      mem_mb: lsProc.mem_mb,
      cmprs_mb: lsProc.cmprs_mb,
      rss_mb: lsProc.rss_mb,
      has_gomemlimit: lsHasGomemlimit,
      gomemlimit_value: lsGomemlimitVal,
      ...lsFds
    } : null,
    ag_main_mb: agMainWithHelpersMb,
    gpu_mb: gpuTotalMb,
    renderers: { count: renderers.length, total_mb: rendererTotalMb, max_mb: rendererMaxMb },
    sidecars,
    mcps,
    session_tasks: {
      count: sessionTasks.count,
      total_count: sessionTasks.total_count,
      listening_count: sessionTasks.listening_count,
      total_mb: sessionTasks.total_mb,
      tree_total_mb: sessionTasks.tree_total_mb,
      max_mb: sessionTasks.max_mb,
      items: sessionTasks.items,
      groups: sessionTasks.groups,
      project_groups: sessionTasks.project_groups
    },
    rpc_listconv_rpm: rpcRpm,
    active_conversations_15m: activeConvs.length,
    hooks_health: hooksHealth,
    launcher_guard: launcherGuard
  };

  const relevantPids = new Set<number>([...knownPids, ...candidatePidSet, ...(sessionTasks.project_service_pids || [])]);
  for (const it of sessionTasks.items) relevantPids.add(it.pid);
  const retainedProcs = procs.filter(p => relevantPids.has(p.pid) || (lsProc && p.ppid === lsProc.pid) || (agMain && p.ppid === agMain.pid));
  const health = evaluateHealth(baseSnap, memCfg, selfMemWarnMb);
  return { ...baseSnap, ...health, _rawProcs: retainedProcs, _projectServicePids: sessionTasks.project_service_pids || [] };
}

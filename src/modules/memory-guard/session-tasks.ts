import type {
  ConversationSummaryRecord,
  ListeningPort,
  ProcDetailRecord,
  ProcessInfo,
  ProjectTaskGroup,
  ProjectWorkspaceEntry,
  SessionTaskGroup,
  SessionTaskItem,
  SessionTasksResult
} from '../../types/memory.ts';
import {
  classifySessionTask,
  groupItemsByServiceCategory,
  isPureShellWrapper,
  resolveServiceGroupMeta
} from './task-classifier.ts';
import {
  buildCandidateSessions,
  buildProcLineageContext,
  collectProjectWorkspaces,
  isSystemOrDesktopAppProc,
  matchWorkspaceForProc,
  resolveTaskConversation,
  type SessionCandidateInput
} from './workspace-index.ts';

export interface ExtractSessionTasksOptions {
  lsPid?: number | null;
  agMainPid?: number | null;
  knownPids?: Set<number>;
  selfPid?: number;
  minDisplayMb?: number;
  listeningMap?: Map<number, ListeningPort[]> | null;
  procDetailsMap?: Map<number, ProcDetailRecord> | null;
  sessions?: SessionCandidateInput[];
  summaryIndex?: Map<string, ConversationSummaryRecord> | null;
  projectWorkspaces?: ProjectWorkspaceEntry[] | null;
  includeDetachedProjectServices?: boolean;
  brainDir?: string;
  nowMs?: number;
}

export function extractSessionTasks(
  procs: ProcessInfo[] = [],
  {
    lsPid = null,
    agMainPid = null,
    knownPids = new Set<number>(),
    selfPid = process.pid,
    minDisplayMb = 15,
    listeningMap = null,
    procDetailsMap = null,
    sessions = [],
    summaryIndex = null,
    projectWorkspaces = null,
    includeDetachedProjectServices = true,
    brainDir = '',
    nowMs = Date.now()
  }: ExtractSessionTasksOptions = {}
): SessionTasksResult {
  const procByPid = new Map<number, ProcessInfo>();
  const childrenMap = new Map<number, ProcessInfo[]>();
  for (const p of procs) {
    procByPid.set(p.pid, p);
    if (!childrenMap.has(p.ppid)) childrenMap.set(p.ppid, []);
    childrenMap.get(p.ppid)!.push(p);
  }
  const stopPids = new Set([lsPid, agMainPid, 1].filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0));
  const candidates = buildCandidateSessions(sessions, summaryIndex);
  const workspaces = Array.isArray(projectWorkspaces) ? projectWorkspaces : collectProjectWorkspaces(summaryIndex, sessions);

  const selfSubtree = new Set<number>();
  if (selfPid) {
    const q = [selfPid];
    while (q.length > 0) {
      const id = q.shift()!;
      if (selfSubtree.has(id)) continue;
      selfSubtree.add(id);
      for (const ch of childrenMap.get(id) || []) q.push(ch.pid);
    }
  }

  const visited = new Set<number>();
  const rawTasks: Array<{ proc: ProcessInfo; underLs: boolean; source: 'session-tree' | 'project-service'; matchedWorkspace: ProjectWorkspaceEntry | null }> = [];
  const extraHelpers: ProcessInfo[] = [];
  const roots = [lsPid, agMainPid].filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 1);
  const queue: Array<{ proc: ProcessInfo; underLs: boolean }> = [];

  for (const rootId of roots) {
    visited.add(rootId);
    for (const ch of childrenMap.get(rootId) || []) queue.push({ proc: ch, underLs: rootId === lsPid });
  }

  while (queue.length > 0) {
    const { proc, underLs } = queue.shift()!;
    if (!proc || visited.has(proc.pid) || selfSubtree.has(proc.pid)) continue;
    visited.add(proc.pid);

    const args = String(proc.args || '').trim();
    if (!args || args === '<defunct>' || /^\(<defunct>\)$/.test(args)) continue;
    const isKnown = knownPids.has(proc.pid);
    const isAntigravityHelper = args.includes('Antigravity Helper') || args.includes('Antigravity.app/Contents/');
    const isMcpOrSidecar = args.includes('sidecar_sdk/register_loader.js')
      || args.includes('agy-fast/dist/mcp-server.mjs')
      || args.includes('external-agent-mcp.mjs')
      || args.includes('magpie mcp artifacts');
    if (isKnown || isMcpOrSidecar) continue;

    if (isAntigravityHelper) extraHelpers.push(proc);
    else rawTasks.push({ proc, underLs, source: 'session-tree', matchedWorkspace: null });

    for (const ch of childrenMap.get(proc.pid) || []) {
      queue.push({ proc: ch, underLs: underLs || proc.pid === lsPid });
    }
  }

  const detachedTasks: typeof rawTasks = [];
  if (includeDetachedProjectServices && listeningMap && listeningMap.size > 0 && workspaces.length > 0) {
    for (const [pid, ports] of listeningMap.entries()) {
      if (!Array.isArray(ports) || !ports.length) continue;
      if (visited.has(pid) || knownPids.has(pid) || selfSubtree.has(pid)) continue;
      const proc = procByPid.get(pid);
      if (!proc || isSystemOrDesktopAppProc(proc.args)) continue;
      const ownCwd = procDetailsMap?.get?.(pid)?.cwd || '';
      const matchedWs = matchWorkspaceForProc(ownCwd, proc.args, workspaces);
      if (!matchedWs) continue;
      detachedTasks.push({ proc, underLs: false, source: 'project-service', matchedWorkspace: matchedWs });
    }
  }

  const rawPidSet = new Set(rawTasks.map(x => x.proc.pid));
  const parentHasLiveChild = new Set<number>();
  for (const x of rawTasks) {
    if (rawPidSet.has(x.proc.ppid)) parentHasLiveChild.add(x.proc.ppid);
  }

  const treeTotalMb = Number(rawTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const detachedTotalMb = Number(detachedTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const totalMb = Number((treeTotalMb + detachedTotalMb).toFixed(1));
  const extraHelperMb = Number(extraHelpers.reduce((sum, p) => sum + Number(p.mem_mb || 0), 0).toFixed(1));

  const filteredTree = rawTasks.filter(({ proc }) => {
    const ports = listeningMap?.get?.(proc.pid) || [];
    if (ports.length > 0) return true;
    if (isPureShellWrapper(proc.args) && parentHasLiveChild.has(proc.pid)) return false;
    return Number(proc.mem_mb || 0) >= minDisplayMb;
  });

  const projectServicePids: number[] = [];
  const items: SessionTaskItem[] = [...filteredTree, ...detachedTasks]
    .map(({ proc, underLs, source, matchedWorkspace }) => {
      const ports = listeningMap?.get?.(proc.pid) || [];
      const lineage = source === 'project-service'
        ? {
            effectiveCwd: (procDetailsMap?.get?.(proc.pid)?.cwd || matchedWorkspace?.path || '').replace(/\/+$/, ''),
            directConvId: procDetailsMap?.get?.(proc.pid)?.convId || '',
            chainArgs: String(proc.args || '').trim()
          }
        : buildProcLineageContext(proc, procByPid, procDetailsMap, stopPids);
      const meta = classifySessionTask(proc.args, lineage.effectiveCwd, ports);
      const svcGrp = resolveServiceGroupMeta(meta.category, ports);
      const conv = resolveTaskConversation({
        rawArgs: proc.args,
        chainArgs: lineage.chainArgs,
        effectiveCwd: lineage.effectiveCwd,
        directConvId: lineage.directConvId,
        candidates,
        summaryIndex,
        brainDir,
        nowMs
      });
      const resolvedProjectName = conv.project_name || matchedWorkspace?.projectName || '';
      if (source === 'project-service') projectServicePids.push(proc.pid);
      return {
        pid: proc.pid,
        ppid: proc.ppid,
        source,
        name: meta.name,
        summary: meta.summary,
        category: meta.category,
        service_group: svcGrp.key,
        service_group_label: svcGrp.label,
        service_group_short: svcGrp.short_label,
        icon: meta.icon,
        runtime: meta.runtime,
        runtime_label: meta.runtime_label,
        cmd: String(proc.args || '').slice(0, 480),
        cwd: lineage.effectiveCwd || '',
        matched_workspace: matchedWorkspace?.path || '',
        ports,
        cpu_pct: proc.cpu_pct || 0,
        mem_mb: proc.mem_mb,
        cmprs_mb: proc.cmprs_mb || 0,
        rss_mb: proc.rss_mb || 0,
        etime: proc.etime || '',
        age_sec: proc.age_sec || 0,
        stoppable: Boolean(underLs || source === 'project-service'),
        ...conv,
        project_name: resolvedProjectName
      };
    });

  // 聚合同一父进程树下的同质无端口并发 Worker（如 Vitest/Jest/构建 worker 池），避免重复卡片刷屏
  const byPid = new Map<number, SessionTaskItem>();
  for (const it of items) {
    if (!byPid.has(it.pid)) byPid.set(it.pid, it);
  }
  const uniqueItems = [...byPid.values()];
  const normalizeWorkerCmd = (raw: string): string => String(raw || '')
    .trim()
    .replace(/(--?(?:worker|shard|thread|child|process|rank|index|id)[=\s]+)\d+/gi, '$1#')
    .replace(/\s+/g, ' ');
  const sameWorkerSig = (a: SessionTaskItem, b: SessionTaskItem): boolean => (
    a.ports.length === 0
    && b.ports.length === 0
    && a.conversation_id === b.conversation_id
    && a.project_name === b.project_name
    && a.service_group === b.service_group
    && a.name === b.name
    && a.cwd === b.cwd
    && a.runtime === b.runtime
    && normalizeWorkerCmd(a.cmd) === normalizeWorkerCmd(b.cmd)
  );
  const findClusterRootKey = (it: SessionTaskItem): string => {
    let cur = it;
    const seen = new Set<number>([cur.pid]);
    for (let depth = 0; depth < 8; depth++) {
      const parent = byPid.get(cur.ppid);
      if (!parent || seen.has(parent.pid) || !sameWorkerSig(cur, parent)) break;
      seen.add(parent.pid);
      cur = parent;
    }
    const anchorPpid = cur.ppid > 1 ? cur.ppid : cur.pid;
    return [
      it.conversation_id,
      it.project_name,
      it.service_group,
      it.name,
      it.cwd,
      it.runtime,
      normalizeWorkerCmd(it.cmd),
      String(anchorPpid)
    ].join('\u0000');
  };

  const mergedItems: SessionTaskItem[] = [];
  const workerBuckets = new Map<string, SessionTaskItem[]>();
  for (const it of uniqueItems) {
    if (it.ports.length > 0) {
      mergedItems.push(it);
      continue;
    }
    const key = findClusterRootKey(it);
    let list = workerBuckets.get(key);
    if (!list) { list = []; workerBuckets.set(key, list); }
    list.push(it);
  }
  for (const list of workerBuckets.values()) {
    if (list.length === 1) {
      mergedItems.push(list[0]);
      continue;
    }
    const pidSet = new Set(list.map(x => x.pid));
    // 优先选组内父节点作为代表（停止时先杀父节点避免重建 worker），否则选内存最高者
    list.sort((a, b) => {
      const aIsParent = pidSet.has(a.ppid) ? 0 : 1;
      const bIsParent = pidSet.has(b.ppid) ? 0 : 1;
      if (aIsParent !== bIsParent) return bIsParent - aIsParent;
      return (b.mem_mb - a.mem_mb) || (a.pid - b.pid);
    });
    const lead = list[0];
    const totalMem = Number(list.reduce((s, x) => s + Number(x.mem_mb || 0), 0).toFixed(1));
    const totalCmprs = Number(list.reduce((s, x) => s + Number(x.cmprs_mb || 0), 0).toFixed(1));
    const totalRss = Number(list.reduce((s, x) => s + Number(x.rss_mb || 0), 0).toFixed(1));
    const totalCpu = Number(list.reduce((s, x) => s + Number(x.cpu_pct || 0), 0).toFixed(1));
    const oldest = list.reduce((best, x) => (x.age_sec > best.age_sec ? x : best), lead);
    const workerPids = list.map(x => x.pid);
    mergedItems.push({
      ...lead,
      cpu_pct: totalCpu,
      mem_mb: totalMem,
      cmprs_mb: totalCmprs,
      rss_mb: totalRss,
      age_sec: oldest.age_sec,
      etime: oldest.etime || lead.etime,
      stoppable: list.some(x => x.stoppable),
      worker_count: list.length,
      worker_pids: workerPids
    });
  }
  mergedItems.sort((a, b) => (b.ports.length - a.ports.length) || (b.mem_mb - a.mem_mb));

  const limitedItems = mergedItems.slice(0, 36);
  const groupMap = new Map<string, Omit<SessionTaskGroup, 'categories'>>();
  for (const item of limitedItems) {
    const key = item.conversation_id
      ? `conv:${item.conversation_id}`
      : (item.project_name ? `proj:${item.project_name}` : '__other__');
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        conversation_id: item.conversation_id || '',
        title: item.conversation_id
          ? item.conversation_title
          : (item.project_name ? `${item.project_name} 本地服务` : '其他会话派生任务'),
        status: item.conversation_status || '',
        project_name: item.project_name || '',
        count: 0,
        port_count: 0,
        total_mb: 0,
        items: []
      });
    }
    const g = groupMap.get(key)!;
    g.items.push(item);
    g.count += 1;
    g.port_count += item.ports.length;
    g.total_mb = Number((g.total_mb + Number(item.mem_mb || 0)).toFixed(1));
  }

  const groups: SessionTaskGroup[] = [...groupMap.values()].map(g => ({
    ...g,
    categories: groupItemsByServiceCategory(g.items)
  })).sort((a, b) => {
    if (Boolean(a.conversation_id) !== Boolean(b.conversation_id)) return a.conversation_id ? -1 : 1;
    const aAct = a.status === 'running' || a.status === 'waiting' ? 1 : 0;
    const bAct = b.status === 'running' || b.status === 'waiting' ? 1 : 0;
    if (aAct !== bAct) return bAct - aAct;
    if (a.port_count !== b.port_count) return b.port_count - a.port_count;
    return b.total_mb - a.total_mb;
  });

  const projectMap = new Map<string, ProjectTaskGroup>();
  for (const g of groups) {
    const isProj = Boolean(g.project_name);
    const isStandalone = !isProj && Boolean(g.conversation_id);
    const pKey = isProj ? `proj:${g.project_name}` : (isStandalone ? '__standalone__' : '__other__');
    if (!projectMap.has(pKey)) {
      const sampleWs = g.items.find(it => it.matched_workspace)?.matched_workspace || g.items.find(it => it.cwd)?.cwd || '';
      projectMap.set(pKey, {
        key: pKey,
        project_name: isProj ? g.project_name : (isStandalone ? '独立会话' : '其他派生任务'),
        is_project: isProj,
        workspace_path: isProj ? sampleWs : '',
        active_sessions: 0,
        session_count: 0,
        count: 0,
        port_count: 0,
        stoppable_count: 0,
        total_mb: 0,
        sessions: []
      });
    }
    const pg = projectMap.get(pKey)!;
    pg.sessions.push(g);
    pg.session_count += 1;
    if (g.status === 'running' || g.status === 'waiting') pg.active_sessions += 1;
    pg.count += g.count;
    pg.port_count += g.port_count;
    pg.stoppable_count += g.items.filter(it => it.stoppable !== false).length;
    pg.total_mb = Number((pg.total_mb + Number(g.total_mb || 0)).toFixed(1));
  }

  const projectGroups = [...projectMap.values()].sort((a, b) => {
    if (a.is_project !== b.is_project) return a.is_project ? -1 : 1;
    if ((a.active_sessions > 0) !== (b.active_sessions > 0)) return a.active_sessions > 0 ? -1 : 1;
    if (a.port_count !== b.port_count) return b.port_count - a.port_count;
    return b.total_mb - a.total_mb;
  });

  const listeningCount = limitedItems.reduce((sum, it) => sum + it.ports.length, 0);
  const maxMb = Number(limitedItems.reduce((m, it) => Math.max(m, Number(it.mem_mb || 0)), 0).toFixed(1));
  return {
    total_count: rawTasks.length + detachedTasks.length,
    count: limitedItems.length,
    listening_count: listeningCount,
    total_mb: totalMb,
    tree_total_mb: treeTotalMb,
    max_mb: maxMb,
    items: limitedItems,
    groups,
    project_groups: projectGroups,
    project_service_pids: projectServicePids,
    extra_helper_mb: extraHelperMb
  };
}

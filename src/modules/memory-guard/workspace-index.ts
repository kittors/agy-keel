import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { resolveRootSummary } from '../../core/conv-summary-index.ts';
import type {
  ConversationSummaryRecord,
  ProcDetailRecord,
  ProcessInfo,
  ProjectWorkspaceEntry
} from '../../types/memory.ts';
import { readTailUtf8 } from './parsers.ts';

const CONV_META_CACHE = new Map<string, { ts: number; workspaces: string[]; taskSnippets: string[] }>();
const CONV_META_TTL_MS = 20_000;

const EXCLUDED_APP_OR_SYSTEM_RE = /(?:^\/(?:System|usr\/libexec|usr\/sbin|sbin)\/|^\/Applications\/|\/Applications\/[^/\s]+\.app\/Contents\/|Antigravity\.app\/Contents\/|Antigravity Helper|Antigravity\.exe|sidecar_sdk[\\/]register_loader\.js|agy-fast[\\/]dist[\\/]mcp-server\.mjs|external-agent-mcp\.mjs|magpie mcp|\/Library\/(?:PrivilegedHelperTools|Application Support|Frameworks|Containers)\/|^["']?[A-Za-z]:[\\/]Windows[\\/]|\b(?:com\.apple\.|ControlCenter|rapportd|sharingd|mDNSResponder|WindowServer|launchd|CloudDocs|Dropbox|WeChat|QQ|Feishu|Lark|Clash|mihomo|Tailscale|OrbStack|Raycast|Magpie|iShot|svchost\.exe|explorer\.exe|dwm\.exe|csrss\.exe|lsass\.exe|services\.exe|SearchHost\.exe|RuntimeBroker\.exe)\b)/i;

function normalizeSlashPath(p = ''): string {
  return String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
}

export function isMeaningfulCwd(p = ''): boolean {
  const s = normalizeSlashPath(p);
  if (!s || s === '/' || s === '/tmp' || s === '/private/tmp' || s.startsWith('/var/folders/')) return false;
  if (/^[A-Za-z]:$/i.test(s) || /^[A-Za-z]:\/(?:Windows|Program Files(?: \(x86\))?)(?:\/|$)/i.test(s)) return false;
  if (/\/AppData\/Local\/Temp(?:\/|$)/i.test(s)) return false;
  return true;
}

export function isValidProjectWorkspacePath(raw = ''): boolean {
  const clean = normalizeSlashPath(raw).replace(/^\/([A-Za-z]:\/)/, '$1');
  const isWinAbs = /^[A-Za-z]:\//.test(clean);
  if (!clean || (!clean.startsWith('/') && !isWinAbs)) return false;
  if (clean === '/' || clean === '/tmp' || clean === '/private/tmp') return false;
  if (/^\/(?:System|Library|Applications|usr|bin|sbin|var|private\/var|etc|opt\/homebrew)\b/i.test(clean)) return false;
  if (/^[A-Za-z]:\/(?:Windows|Program Files|Program Files \(x86\)|ProgramData|PerfLogs|\$Recycle\.Bin)\b/i.test(clean)) return false;
  if (/\/(?:\.orca|orca\/workspaces|\.gemini|\.Trash|Library\/Containers|Library\/Application Support|AppData\/(?:Local|Roaming)|node_modules)\b/i.test(clean)) return false;
  const segs = (isWinAbs ? clean.slice(3) : clean.slice(1)).split('/').filter(Boolean);
  if (!segs.length) return false;
  if (/^(?:Users|home)$/i.test(segs[0]) && segs.length < 3) return false;
  return isWinAbs ? segs.length >= 1 : segs.length >= 2;
}

export function isSystemOrDesktopAppProc(args = ''): boolean {
  const s = String(args || '').trim();
  if (!s) return true;
  return EXCLUDED_APP_OR_SYSTEM_RE.test(s);
}

export interface SessionCandidateInput {
  id: string;
  title?: string;
  status?: string;
  projectName?: string;
  workspace?: string;
  workspacePaths?: string[];
  updatedAtMs?: number;
}

export interface SessionCandidate {
  id: string;
  title: string;
  status: string;
  projectName: string;
  workspacePaths: string[];
  updatedAtMs: number;
}

export function collectProjectWorkspaces(
  summaryIndex: Map<string, ConversationSummaryRecord> | null = null,
  sessions: SessionCandidateInput[] = []
): ProjectWorkspaceEntry[] {
  const byPath = new Map<string, ProjectWorkspaceEntry>();
  const addWorkspace = (rawPath: string, projectName = '', updatedAtMs = 0) => {
    if (!isValidProjectWorkspacePath(rawPath)) return;
    const path = String(rawPath).trim().replace(/[\\/]+$/, '');
    const key = normalizeSlashPath(path).replace(/^\/([A-Za-z]:\/)/, '$1').toLowerCase();
    const resolvedName = String(projectName || '').trim() || path.split(/[\\/]/).pop() || basename(path);
    const existing = byPath.get(key);
    if (!existing) {
      byPath.set(key, { path, pathLow: key, projectName: resolvedName, updatedAtMs: Number(updatedAtMs || 0) });
    } else {
      if (!existing.projectName && resolvedName) existing.projectName = resolvedName;
      if (Number(updatedAtMs || 0) > existing.updatedAtMs) {
        existing.updatedAtMs = Number(updatedAtMs || 0);
        if (projectName) existing.projectName = String(projectName).trim();
      }
    }
  };

  for (const s of sessions || []) {
    if (!s) continue;
    const paths = [
      ...(Array.isArray(s.workspacePaths) ? s.workspacePaths : []),
      ...(s.workspace ? [s.workspace] : [])
    ];
    for (const wp of paths) addWorkspace(wp, s.projectName || '', s.updatedAtMs || 0);
  }
  if (summaryIndex && summaryIndex.size > 0) {
    for (const rec of summaryIndex.values()) {
      if (!rec) continue;
      for (const wp of rec.workspacePaths || []) {
        addWorkspace(wp, rec.projectName || '', rec.updatedAtMs || 0);
      }
    }
  }
  return [...byPath.values()].sort((a, b) => (b.path.length - a.path.length) || (b.updatedAtMs - a.updatedAtMs));
}

export function matchWorkspaceForProc(
  cwd = '',
  args = '',
  projectWorkspaces: ProjectWorkspaceEntry[] = []
): ProjectWorkspaceEntry | null {
  if (!Array.isArray(projectWorkspaces) || !projectWorkspaces.length) return null;
  const cleanCwd = isMeaningfulCwd(cwd) ? normalizeSlashPath(cwd).replace(/^\/([A-Za-z]:\/)/, '$1') : '';
  const cwdLow = cleanCwd.toLowerCase();
  const argsLow = String(args || '').replace(/\\/g, '/').toLowerCase();
  if (cwdLow) {
    for (const ws of projectWorkspaces) {
      if (cwdLow === ws.pathLow || cwdLow.startsWith(`${ws.pathLow}/`)) return ws;
    }
  }
  if (argsLow) {
    for (const ws of projectWorkspaces) {
      if (ws.pathLow.length >= 10 && (argsLow.includes(`${ws.pathLow}/`) || argsLow.includes(`${ws.pathLow} `) || argsLow.endsWith(ws.pathLow))) {
        return ws;
      }
    }
  }
  return null;
}

export function buildProcLineageContext(
  proc: ProcessInfo,
  procByPid: Map<number, ProcessInfo>,
  procDetailsMap: Map<number, ProcDetailRecord> | null | undefined,
  stopPids: Set<number>
): { effectiveCwd: string; directConvId: string; chainArgs: string } {
  const argsList: string[] = [];
  let effectiveCwd = '';
  let directConvId = '';
  let cur: ProcessInfo | null = proc;
  const seen = new Set<number>();
  for (let depth = 0; depth < 8 && cur && !seen.has(cur.pid); depth++) {
    seen.add(cur.pid);
    if (stopPids.has(cur.pid)) break;
    const args = String(cur.args || '').trim();
    if (args) argsList.push(args);
    const det = procDetailsMap?.get?.(cur.pid);
    if (!effectiveCwd && det?.cwd && isMeaningfulCwd(det.cwd)) effectiveCwd = det.cwd.replace(/\/+$/, '');
    if (!directConvId) {
      if (det?.convId) {
        directConvId = det.convId;
      } else {
        const cm = args.replace(/\\/g, '/').match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//i);
        if (cm?.[1]) directConvId = cm[1];
      }
    }
    cur = procByPid.get(cur.ppid) || null;
  }
  if (!effectiveCwd) {
    const own = procDetailsMap?.get?.(proc.pid)?.cwd || '';
    if (own) effectiveCwd = own.replace(/\/+$/, '');
  }
  return { effectiveCwd, directConvId, chainArgs: argsList.join(' \n ') };
}

function readConversationWorkspaces(brainDir: string, convId: string, nowMs: number) {
  const cached = CONV_META_CACHE.get(convId);
  if (cached && nowMs - cached.ts < CONV_META_TTL_MS) return cached;
  const workspaces = new Set<string>();
  const taskSnippets: string[] = [];
  const convDir = brainDir && join(brainDir, convId);
  if (convDir && existsSync(convDir)) {
    const tail = readTailUtf8(join(convDir, '.system_generated', 'logs', 'transcript.jsonl'), 98304);
    if (tail) {
      const wsRe = /"(?:workspaceUris|file:\/\/|Cwd|Path)":\s*\[?\s*"(?:file:\/\/\/?)?((?:\/Users\/|\/home\/|[A-Za-z]:[\\/])[^"\s,\]}]+)/gi;
      let m: RegExpExecArray | null;
      while ((m = wsRe.exec(tail)) !== null) {
        const dir = m[1].replace(/\\\\/g, '/').replace(/\\/g, '/').replace(/\/[^/]+\.[a-zA-Z0-9]{1,8}$/, '');
        if (dir.length > 6) workspaces.add(dir);
      }
      const cmdRe = /"CommandLine":\s*"([^"]{4,220})"/g;
      while ((m = cmdRe.exec(tail)) !== null) {
        taskSnippets.push(m[1].replace(/\\"/g, '"').replace(/\\n/g, ' '));
      }
    }
    const tasksDir = join(convDir, '.system_generated', 'tasks');
    if (existsSync(tasksDir)) {
      try {
        for (const f of readdirSync(tasksDir)) {
          if (f.endsWith('.log')) taskSnippets.push(f.replace(/\.log$/, ''));
        }
      } catch {}
    }
  }
  const res = { ts: nowMs, workspaces: [...workspaces].slice(0, 12), taskSnippets: taskSnippets.slice(-16) };
  CONV_META_CACHE.set(convId, res);
  if (CONV_META_CACHE.size > 64) {
    const firstKey = CONV_META_CACHE.keys().next().value;
    if (firstKey !== undefined) CONV_META_CACHE.delete(firstKey);
  }
  return res;
}

function isOrcaOnlyRecord(workspacePaths: string[] = []): boolean {
  return Array.isArray(workspacePaths)
    && workspacePaths.length > 0
    && workspacePaths.every(w => /\/(?:\.orca|orca\/workspaces)\b/i.test(String(w || '')));
}

export function buildCandidateSessions(
  sessions: SessionCandidateInput[] = [],
  summaryIndex: Map<string, ConversationSummaryRecord> | null = null
): SessionCandidate[] {
  const merged = new Map<string, SessionCandidate>();
  for (const s of sessions || []) {
    if (!s?.id) continue;
    const sum = summaryIndex?.get?.(s.id) || null;
    const rootSum = sum?.parentId ? resolveRootSummary(summaryIndex, s.id) : sum;
    const targetId = rootSum?.id || s.id;
    const ws = [
      ...(Array.isArray(s.workspacePaths) ? s.workspacePaths : []),
      ...(s.workspace ? [String(s.workspace)] : []),
      ...(Array.isArray(rootSum?.workspacePaths) ? rootSum.workspacePaths : [])
    ].map(w => String(w || '').replace(/\/+$/, '')).filter(Boolean);
    if (isOrcaOnlyRecord(ws)) continue;
    merged.set(targetId, {
      id: targetId,
      title: String(rootSum?.title || s.title || targetId.slice(0, 12)).trim(),
      status: s.status || 'idle',
      projectName: String(rootSum?.projectName || s.projectName || '').trim(),
      workspacePaths: [...new Set(ws)],
      updatedAtMs: Math.max(Number(s.updatedAtMs || 0), Number(rootSum?.updatedAtMs || 0))
    });
  }
  if (summaryIndex && summaryIndex.size > 0) {
    let added = 0;
    for (const rec of summaryIndex.values()) {
      if (rec.parentId || merged.has(rec.id)) continue;
      if (isOrcaOnlyRecord(rec.workspacePaths)) continue;
      merged.set(rec.id, {
        id: rec.id,
        title: rec.title || rec.id.slice(0, 12),
        status: rec.status === 'CASCADE_RUN_STATUS_RUNNING' ? 'running' : 'idle',
        projectName: rec.projectName || '',
        workspacePaths: rec.workspacePaths || [],
        updatedAtMs: rec.updatedAtMs || 0
      });
      added += 1;
      if (added >= 80) break;
    }
  }
  return [...merged.values()];
}

export function resolveTaskConversation({
  rawArgs = '',
  chainArgs = '',
  effectiveCwd = '',
  directConvId = '',
  candidates = [],
  summaryIndex = null,
  brainDir = '',
  nowMs = Date.now()
}: {
  rawArgs?: string;
  chainArgs?: string;
  effectiveCwd?: string;
  directConvId?: string;
  candidates?: SessionCandidate[];
  summaryIndex?: Map<string, ConversationSummaryRecord> | null;
  brainDir?: string;
  nowMs?: number;
}) {
  const byId = new Map(candidates.map(s => [s.id, s]));
  const attach = (s: SessionCandidate) => ({
    conversation_id: s.id,
    conversation_title: s.title || s.id.slice(0, 12),
    conversation_status: s.status || 'idle',
    project_name: s.projectName || ''
  });

  const cmdConv = chainArgs.match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//)?.[1] || '';
  const hitId = directConvId || cmdConv;
  if (hitId) {
    const rootSum = resolveRootSummary(summaryIndex, hitId);
    const rootId = rootSum?.id || hitId;
    if (byId.has(rootId)) return attach(byId.get(rootId)!);
    if (rootSum) {
      return {
        conversation_id: rootSum.id,
        conversation_title: rootSum.title || `会话 ${rootSum.id.slice(0, 8)}`,
        conversation_status: rootSum.status === 'CASCADE_RUN_STATUS_RUNNING' ? 'running' : 'idle',
        project_name: rootSum.projectName || ''
      };
    }
    return { conversation_id: hitId, conversation_title: `会话 ${hitId.slice(0, 8)}`, conversation_status: 'idle', project_name: '' };
  }

  const cleanCwd = isMeaningfulCwd(effectiveCwd) ? effectiveCwd.replace(/\/+$/, '') : '';
  const cleanCwdLow = cleanCwd.toLowerCase();
  const hayArgs = `${rawArgs}\n${chainArgs}`;
  const hayArgsLow = hayArgs.toLowerCase();
  const rawTrim = String(rawArgs || '').trim();
  let best: SessionCandidate | null = null;
  let bestScore = 0;

  for (const s of candidates) {
    let score = 0;
    const isRunning = s.status === 'running' || s.status === 'waiting';
    const meta = brainDir ? readConversationWorkspaces(brainDir, s.id, nowMs) : { workspaces: [], taskSnippets: [] };
    const allWs = [...new Set([...(s.workspacePaths || []), ...(meta.workspaces || [])])];

    if (cleanCwd) {
      for (const ws of allWs) {
        const normWs = String(ws || '').replace(/\/+$/, '');
        if (!normWs) continue;
        const normLow = normWs.toLowerCase();
        if (cleanCwdLow === normLow || cleanCwdLow.startsWith(`${normLow}/`)) {
          score = Math.max(score, 82 + Math.min(18, Math.floor(normWs.length / 4)));
        } else if (normLow.startsWith(`${cleanCwdLow}/`) && cleanCwd.split('/').length >= 4) {
          score = Math.max(score, 62);
        }
      }
    }
    for (const ws of allWs) {
      const normWs = String(ws || '').replace(/\/+$/, '');
      if (normWs.length > 10 && hayArgsLow.includes(normWs.toLowerCase())) score = Math.max(score, 78);
    }
    if (s.projectName && s.projectName.length >= 2) {
      const pn = s.projectName.toLowerCase();
      if (cleanCwdLow && (cleanCwdLow.endsWith(`/${pn}`) || cleanCwdLow.includes(`/${pn}/`))) score = Math.max(score, 70);
      else if (hayArgsLow.includes(`/${pn}/`) || hayArgsLow.includes(`/${pn} `)) score = Math.max(score, 52);
    }
    for (const snip of meta.taskSnippets) {
      const sTrim = String(snip || '').trim();
      if (sTrim.length < 8) continue;
      if (rawTrim.length >= 10 && sTrim.includes(rawTrim.slice(0, 36))) score = Math.max(score, 98);
      else if (hayArgs.includes(sTrim.slice(0, 32))) score = Math.max(score, 96);
    }
    if (score > 0) {
      if (isRunning) score += 35;
      if (score > bestScore || (score === bestScore && (s.updatedAtMs || 0) > (best?.updatedAtMs || 0))) {
        best = s;
        bestScore = score;
      }
    }
  }

  if (best && bestScore >= 48) return attach(best);
  let fallbackProj = '';
  if (cleanCwd) {
    const devMatch = cleanCwd.match(/\/(?:Developer|Projects|Workspace|repos|code|src)\/(?:[^/]+\/)*([^/]+)$/i);
    if (devMatch?.[1]) fallbackProj = devMatch[1];
  }
  return { conversation_id: '', conversation_title: '', conversation_status: '', project_name: fallbackProj };
}

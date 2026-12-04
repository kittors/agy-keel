import type { ProcessInfo } from '../../types/memory.ts';

const ORPHAN_PATTERNS = [
  'sidecar_sdk/register_loader.js',
  'agy-fast/dist/mcp-server.mjs',
  'scripts/external-agent-mcp.mjs',
  'agy-powertools/sidecars',
  'agy-session-spotlight/sidecars',
  'agy-memory-guard/sidecars'
];

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export type KillFn = (pid: number, signal?: NodeJS.Signals | number) => unknown;

export async function cleanOrphanSidecars(
  rawProcs: ProcessInfo[] = [],
  { minAgeSec = 300, killFn = process.kill }: { minAgeSec?: number; killFn?: KillFn } = {}
) {
  const cleaned: Array<{ pid: number; rss_mb: number; args: string }> = [];
  for (const p of rawProcs) {
    if (p.ppid !== 1 || (p.age_sec || 0) < minAgeSec) continue;
    const args = String(p.args || '');
    if (!ORPHAN_PATTERNS.some(pat => args.includes(pat))) continue;
    if (args.includes('Contents/MacOS/Antigravity') || args.includes('bin/language_server')) continue;
    try {
      killFn(p.pid, 'SIGTERM');
      await sleep(900);
      try {
        killFn(p.pid, 0);
        killFn(p.pid, 'SIGKILL');
      } catch {}
      cleaned.push({ pid: p.pid, rss_mb: p.rss_mb, args: args.slice(0, 120) });
    } catch {}
  }
  return cleaned;
}

export function restartSidecarProcess({
  pid,
  rawProcs = [],
  currentPid = process.pid,
  killFn = process.kill
}: {
  pid: unknown;
  rawProcs?: ProcessInfo[];
  currentPid?: number;
  killFn?: KillFn;
}) {
  const targetPid = Number(pid);
  if (!Number.isInteger(targetPid) || targetPid <= 1) return { ok: false, error: '无效的 PID' };
  if (targetPid === currentPid) return { ok: false, error: '不允许重启 Keel 自身进程' };
  const lsProc = rawProcs.find(p => String(p.args || '').includes('Antigravity.app/Contents/Resources/bin/language_server --standalone'));
  if (!lsProc) return { ok: false, error: '未检测到运行中的核心引擎' };
  const target = rawProcs.find(p => p.pid === targetPid);
  if (!target) return { ok: false, error: `进程 PID ${targetPid} 不存在` };
  if (target.ppid !== lsProc.pid || !String(target.args || '').includes('sidecar_sdk/register_loader.js')) {
    return { ok: false, error: '安全拦截：目标不是受核心引擎托管的第三方插件服务' };
  }
  try {
    killFn(targetPid, 'SIGTERM');
    return { ok: true, pid: targetPid, message: `已向插件服务 (PID ${targetPid}) 发送优雅重启信号` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '重启失败' };
  }
}

export function terminateSessionTaskProcess({
  pid,
  rawProcs = [],
  currentPid = process.pid,
  allowedProjectServicePids = null,
  killFn = process.kill
}: {
  pid: unknown;
  rawProcs?: ProcessInfo[];
  currentPid?: number;
  allowedProjectServicePids?: Set<number> | null;
  killFn?: KillFn;
}) {
  const targetPid = Number(pid);
  if (!Number.isInteger(targetPid) || targetPid <= 1) return { ok: false, error: '无效的进程号' };
  if (targetPid === currentPid) return { ok: false, error: '安全拦截：不允许终止 Keel 自身进程' };
  const byPid = new Map(rawProcs.map(p => [p.pid, p]));
  const lsProc = rawProcs.find(p => String(p.args || '').includes('Antigravity.app/Contents/Resources/bin/language_server --standalone'));
  if (!lsProc) return { ok: false, error: '未检测到运行中的核心引擎' };
  if (targetPid === lsProc.pid) return { ok: false, error: '安全拦截：不允许终止核心引擎' };
  const target = byPid.get(targetPid);
  if (!target) return { ok: false, error: '目标任务进程已退出或不存在' };

  const args = String(target.args || '');
  if (
    args.includes('Antigravity.app/Contents/')
    || args.includes('Antigravity Helper')
    || args.includes('sidecar_sdk/register_loader.js')
    || args.includes('agy-fast/dist/mcp-server.mjs')
    || args.includes('external-agent-mcp.mjs')
    || args.includes('magpie mcp artifacts')
    || /^\/(?:System|usr\/libexec|usr\/sbin|sbin|Applications)\//.test(args)
  ) {
    return { ok: false, error: '安全拦截：目标为核心程序、系统服务、插件服务或 MCP，不可终止' };
  }

  let cur = target.ppid;
  let underLs = false;
  for (let depth = 0; depth < 24 && cur > 1; depth++) {
    if (cur === currentPid) return { ok: false, error: '安全拦截：目标属于 Keel 内部子进程' };
    if (cur === lsProc.pid) { underLs = true; break; }
    const parent = byPid.get(cur);
    if (!parent) break;
    if (String(parent.args || '').includes('sidecar_sdk/register_loader.js')) {
      return { ok: false, error: '安全拦截：目标属于插件内部进程' };
    }
    cur = parent.ppid;
  }
  const isVerifiedProjectService = Boolean(allowedProjectServicePids && allowedProjectServicePids.has?.(targetPid));
  if (!underLs && !isVerifiedProjectService) {
    return { ok: false, error: '安全拦截：目标不属于 Antigravity 会话派生子任务或受管项目服务' };
  }

  try {
    killFn(targetPid, 'SIGTERM');
    return {
      ok: true,
      pid: targetPid,
      message: isVerifiedProjectService && !underLs
        ? `已安全停止项目本地服务（PID ${targetPid}）`
        : `已安全停止会话子任务（PID ${targetPid}）`
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '停止任务失败' };
  }
}

export function terminateSessionTaskBatch({
  pids = [],
  rawProcs = [],
  currentPid = process.pid,
  allowedProjectServicePids = null,
  killFn = process.kill
}: {
  pids?: unknown[];
  rawProcs?: ProcessInfo[];
  currentPid?: number;
  allowedProjectServicePids?: Set<number> | null;
  killFn?: KillFn;
}) {
  const unique = [...new Set((Array.isArray(pids) ? pids : []).map(Number).filter(n => Number.isInteger(n) && n > 1))];
  if (!unique.length) return { ok: false, error: '未提供有效的进程号列表', stopped: [] as number[], failed: [] as Array<{ pid: number; error?: string }> };
  const stopped: number[] = [];
  const failed: Array<{ pid: number; error?: string }> = [];
  for (const pid of unique) {
    const res = terminateSessionTaskProcess({ pid, rawProcs, currentPid, allowedProjectServicePids, killFn });
    if (res.ok) stopped.push(pid);
    else failed.push({ pid, error: res.error });
  }
  return {
    ok: stopped.length > 0,
    stopped,
    failed,
    message: stopped.length > 0 ? `已安全停止 ${stopped.length} 个会话进程` : (failed[0]?.error || '停止失败')
  };
}

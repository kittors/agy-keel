import { execFile } from 'node:child_process';
import {
  existsSync, mkdirSync, readdirSync, readFileSync,
  renameSync, rmdirSync, statSync, unlinkSync, writeFileSync
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
const ORPHAN_PATTERNS = [
  'sidecar_sdk/register_loader.js',
  'agy-powertools/sidecars',
  'agy-session-spotlight/sidecars',
  'agy-memory-guard/sidecars'
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function walkPngFiles(dirPath, rootDir = dirPath, out = []) {
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkPngFiles(full, rootDir, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
      try {
        const st = statSync(full);
        out.push({ full, rel: relative(rootDir, full), size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
  }
  return out;
}

function pruneEmptyDirs(dirPath, stopAt) {
  if (!existsSync(dirPath) || resolve(dirPath) === resolve(stopAt)) return;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isDirectory()) pruneEmptyDirs(join(dirPath, entry.name), stopAt);
  }
  try {
    if (readdirSync(dirPath).length === 0) rmdirSync(dirPath);
  } catch {}
}

export function inspectLauncherGuard(launcherAppPath) {
  const scriptPath = join(launcherAppPath, 'Contents', 'MacOS', 'launch');
  if (!existsSync(scriptPath)) {
    return { present: false, status: 'missing', gomemlimit: '', gogc: '', path: scriptPath };
  }
  try {
    const content = readFileSync(scriptPath, 'utf8');
    const gm = content.match(/GOMEMLIMIT=["']?([^"'\s\n]+)/);
    const gc = content.match(/GOGC=["']?([^"'\s\n]+)/);
    return {
      present: true,
      status: gm ? 'protected' : 'unconfigured',
      gomemlimit: gm ? gm[1] : '',
      gogc: gc ? gc[1] : '',
      path: scriptPath
    };
  } catch {
    return { present: false, status: 'unreadable', gomemlimit: '', gogc: '', path: scriptPath };
  }
}

export function ensureLauncherMemLimit(launcherAppPath, { gomemlimit = '3072MiB', gogc = '50' } = {}) {
  const scriptPath = join(launcherAppPath, 'Contents', 'MacOS', 'launch');
  if (!existsSync(scriptPath)) {
    return { ok: false, reason: 'launcher_not_found', path: scriptPath };
  }
  const original = readFileSync(scriptPath, 'utf8');
  let updated = original;
  if (/export\s+GOMEMLIMIT=/m.test(updated)) {
    updated = updated.replace(/export\s+GOMEMLIMIT=.*$/m, `export GOMEMLIMIT="${gomemlimit}"`);
  } else {
    updated = updated.replace(/^(#!.*\n)/, `$1export GOMEMLIMIT="${gomemlimit}"\n`);
  }
  if (/export\s+GOGC=/m.test(updated)) {
    updated = updated.replace(/export\s+GOGC=.*$/m, `export GOGC="${gogc}"`);
  } else {
    updated = updated.replace(/^(export\s+GOMEMLIMIT=.*\n)/m, `$1export GOGC="${gogc}"\n`);
  }
  if (updated !== original) {
    writeFileSync(scriptPath, updated, { mode: 0o755 });
  }
  return { ok: true, changed: updated !== original, gomemlimit, gogc, path: scriptPath };
}

export function scanFdHotspots({ brainDir, cliConversationsDir }, memCfg = {}, nowMs = Date.now()) {
  const idleMs = Number(memCfg.brainIdleHours || 6) * 3600 * 1000;
  const pngThreshold = Number(memCfg.brainPngArchiveThreshold || 250);
  const brainHotspots = [];

  if (brainDir && existsSync(brainDir)) {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
      const convDir = join(brainDir, entry.name);
      try {
        const st = statSync(convDir);
        const pngs = walkPngFiles(convDir);
        if (pngs.length < pngThreshold) continue;
        const latestMtime = Math.max(st.mtimeMs, ...pngs.map(p => p.mtimeMs));
        const idleHours = Number(((nowMs - latestMtime) / 3600000).toFixed(1));
        const totalMb = Number((pngs.reduce((s, p) => s + p.size, 0) / (1024 * 1024)).toFixed(1));
        brainHotspots.push({
          conversationId: entry.name,
          pngCount: pngs.length,
          sizeMb: totalMb,
          idleHours,
          eligible: nowMs - latestMtime >= idleMs
        });
      } catch {}
    }
  }
  brainHotspots.sort((a, b) => b.pngCount - a.pngCount);

  const staleCliDbs = [];
  if (cliConversationsDir && existsSync(cliConversationsDir)) {
    const keepNewest = Number(memCfg.cliDbKeepNewest || 20);
    const minAgeMs = Number(memCfg.cliDbMinAgeHours || 48) * 3600 * 1000;
    const allDbs = readdirSync(cliConversationsDir)
      .filter(f => f.endsWith('.db'))
      .map(name => {
        const full = join(cliConversationsDir, name);
        try {
          const st = statSync(full);
          return { name, full, mtimeMs: st.mtimeMs, sizeMb: Number((st.size / (1024 * 1024)).toFixed(2)) };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const item of allDbs.slice(keepNewest)) {
      if (nowMs - item.mtimeMs >= minAgeMs) staleCliDbs.push(item);
    }
  }

  return {
    brainHotspots,
    staleCliDbsCount: staleCliDbs.length,
    staleCliDbsMb: Number(staleCliDbs.reduce((s, d) => s + d.sizeMb, 0).toFixed(1))
  };
}

export async function archiveIdleBrainPngs({ brainDir, archiveBrainDir }, memCfg = {}, nowMs = Date.now()) {
  const hotspots = scanFdHotspots({ brainDir }, memCfg, nowMs).brainHotspots.filter(h => h.eligible);
  mkdirSync(archiveBrainDir, { recursive: true, mode: 0o700 });
  const archived = [];

  for (const h of hotspots) {
    const convDir = join(brainDir, h.conversationId);
    const pngs = walkPngFiles(convDir);
    if (pngs.length === 0) continue;
    const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-');
    const tarName = `brain-${h.conversationId}-png-${stamp}.tar.gz`;
    const tarPath = join(archiveBrainDir, tarName);

    await execFileAsync('tar', ['-czf', tarPath, '-C', convDir, ...pngs.map(p => p.rel)], { timeout: 60000 });
    // 校验归档完整性后才清理源文件
    const { stdout } = await execFileAsync('tar', ['-tzf', tarPath], { timeout: 30000 });
    const count = stdout.split(/\r?\n/).filter(Boolean).length;
    if (count < pngs.length) {
      unlinkSync(tarPath);
      continue;
    }
    for (const p of pngs) {
      try { unlinkSync(p.full); } catch {}
    }
    pruneEmptyDirs(convDir, convDir);
    archived.push({ conversationId: h.conversationId, count: pngs.length, sizeMb: h.sizeMb, tarName });
  }
  return archived;
}

export function archiveStaleCliDbs({ cliConversationsDir, archiveCliDbDir }, memCfg = {}, nowMs = Date.now()) {
  if (!cliConversationsDir || !existsSync(cliConversationsDir)) return [];
  mkdirSync(archiveCliDbDir, { recursive: true, mode: 0o700 });
  const keepNewest = Number(memCfg.cliDbKeepNewest || 20);
  const minAgeMs = Number(memCfg.cliDbMinAgeHours || 48) * 3600 * 1000;

  const dbs = readdirSync(cliConversationsDir)
    .filter(f => f.endsWith('.db'))
    .map(name => {
      const full = join(cliConversationsDir, name);
      try {
        const st = statSync(full);
        return { name, full, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const moved = [];
  for (const db of dbs.slice(keepNewest)) {
    if (nowMs - db.mtimeMs < minAgeMs) continue;
    for (const suffix of ['', '-wal', '-shm']) {
      const src = `${db.full}${suffix}`;
      if (!existsSync(src)) continue;
      const dst = join(archiveCliDbDir, `${db.name}${suffix}`);
      try {
        renameSync(src, dst);
        if (suffix === '') moved.push(db.name);
      } catch {}
    }
  }
  return moved;
}

export function listArchives({ archiveBrainDir, archiveCliDbDir }) {
  const brainArchives = [];
  if (archiveBrainDir && existsSync(archiveBrainDir)) {
    for (const entry of readdirSync(archiveBrainDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tar.gz')) continue;
      const full = join(archiveBrainDir, entry.name);
      try {
        const st = statSync(full);
        const m = entry.name.match(/^brain-([a-zA-Z0-9_-]+)-png-/);
        brainArchives.push({
          id: entry.name,
          name: entry.name,
          conversationId: m ? m[1] : '',
          sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)),
          createdAtMs: st.mtimeMs,
          path: full
        });
      } catch {}
    }
  }
  brainArchives.sort((a, b) => b.createdAtMs - a.createdAtMs);

  let cliCount = 0;
  let cliSize = 0;
  if (archiveCliDbDir && existsSync(archiveCliDbDir)) {
    for (const f of readdirSync(archiveCliDbDir)) {
      if (!f.endsWith('.db')) continue;
      try {
        const st = statSync(join(archiveCliDbDir, f));
        if (st.isFile()) {
          cliCount++;
          cliSize += st.size;
        }
      } catch {}
    }
  }

  return {
    brainArchives,
    cliArchive: {
      count: cliCount,
      sizeMb: Number((cliSize / (1024 * 1024)).toFixed(1)),
      path: archiveCliDbDir
    }
  };
}

export async function restoreBrainArchive({ brainDir, archiveBrainDir }, archiveId) {
  const list = listArchives({ archiveBrainDir }).brainArchives;
  const target = list.find(a => a.id === archiveId || a.name === archiveId);
  if (!target || !target.conversationId || !VALID_ID_RE.test(target.conversationId)) {
    return { ok: false, error: '未找到归档文件或会话 ID 无效' };
  }
  const safeRoot = resolve(archiveBrainDir);
  const resolvedTar = resolve(target.path);
  if (!resolvedTar.startsWith(`${safeRoot}/`)) {
    return { ok: false, error: '归档路径越界，已拒绝解压' };
  }
  const destDir = join(brainDir, target.conversationId);
  mkdirSync(destDir, { recursive: true });
  const { stdout } = await execFileAsync('tar', ['-tzf', resolvedTar], { timeout: 30000 });
  const members = stdout.split(/\r?\n/).filter(Boolean);
  for (const m of members) {
    if (m.startsWith('/') || m.split('/').includes('..')) {
      return { ok: false, error: `归档内存在非法路径条目：${m}` };
    }
  }
  await execFileAsync('tar', ['-xzf', resolvedTar, '-C', destDir], { timeout: 60000 });
  return { ok: true, restoredCount: members.length, conversationId: target.conversationId, destDir };
}

export async function cleanOrphanSidecars(rawProcs = [], { minAgeSec = 300, killFn = process.kill } = {}) {
  const cleaned = [];
  for (const p of rawProcs) {
    if (p.ppid !== 1 || p.age_sec < minAgeSec) continue;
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

export function restartSidecarProcess({ pid, rawProcs = [], currentPid = process.pid, killFn = process.kill } = {}) {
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
    return { ok: false, error: err?.message || '重启失败' };
  }
}

export function terminateSessionTaskProcess({ pid, rawProcs = [], currentPid = process.pid, killFn = process.kill } = {}) {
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
  ) {
    return { ok: false, error: '安全拦截：目标为核心程序、插件服务或 MCP，不可终止' };
  }

  let cur = target.ppid;
  let underLs = false;
  for (let depth = 0; depth < 24 && cur > 1; depth++) {
    if (cur === currentPid) return { ok: false, error: '安全拦截：目标属于 Keel 内部子进程' };
    if (cur === lsProc.pid) {
      underLs = true;
      break;
    }
    const parent = byPid.get(cur);
    if (!parent) break;
    if (String(parent.args || '').includes('sidecar_sdk/register_loader.js')) {
      return { ok: false, error: '安全拦截：目标属于插件内部进程' };
    }
    cur = parent.ppid;
  }
  if (!underLs) return { ok: false, error: '安全拦截：目标不属于 Antigravity 会话派生子任务' };

  try {
    killFn(targetPid, 'SIGTERM');
    return { ok: true, pid: targetPid, message: `已安全停止会话子任务（PID ${targetPid}）` };
  } catch (err) {
    return { ok: false, error: err?.message || '停止任务失败' };
  }
}

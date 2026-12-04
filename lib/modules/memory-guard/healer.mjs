import { execFile } from 'node:child_process';
import {
  existsSync, mkdirSync, readdirSync, readFileSync,
  renameSync, rmdirSync, statSync, unlinkSync, writeFileSync
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const ORPHAN_PATTERNS = [
  'sidecar_sdk/register_loader.js',
  'agy-fast/dist/mcp-server.mjs',
  'scripts/external-agent-mcp.mjs',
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

/**
 * 联合判断会话最后活跃时间：同时检查 transcript.jsonl、会话 .db 与 .db-wal，防止误归档活跃会话。
 */
export function getConversationLastActivityMs({ brainDir, conversationsDir }, cid) {
  let latest = 0;
  const candidates = [
    brainDir && join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl'),
    conversationsDir && join(conversationsDir, `${cid}.db`),
    conversationsDir && join(conversationsDir, `${cid}.db-wal`)
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (existsSync(p)) latest = Math.max(latest, statSync(p).mtimeMs);
    } catch {}
  }
  return latest;
}

export function inspectHooksHealth({ hooksPath, pluginsDir } = {}) {
  const issues = [];
  const checkFile = (filePath, label) => {
    if (!filePath || !existsSync(filePath)) return;
    try {
      const raw = readFileSync(filePath, 'utf8');
      if (raw.includes('orca-status') && raw.includes('command -p cat') && raw.includes('&')) {
        issues.push(`${label} 含阻塞型 orca-status 后台 cat & Hook`);
      }
    } catch {}
  };
  checkFile(hooksPath, 'hooks.json');
  if (pluginsDir && existsSync(pluginsDir)) {
    try {
      for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        checkFile(join(pluginsDir, entry.name, 'hooks.json'), `${entry.name}/hooks.json`);
      }
    } catch {}
  }
  return { ok: issues.length === 0, issue: issues.join('；'), issues };
}

/**
 * 双启动器兼容检测：优先检查 Keel/Antigravity 直启脚本，若本机启用 Powertools 启动器则一并检测同步。
 */
export function inspectLauncherGuard({ keelAppPath, launcherAppPath, powertoolsLaunchScriptPath } = {}, memCfg = {}) {
  const desiredMem = String(memCfg?.gomemlimit || '3072MiB');
  const desiredGc = String(memCfg?.gogc || '50');

  for (const appPath of [keelAppPath, launcherAppPath].filter(Boolean)) {
    const scriptPath = join(appPath, 'Contents', 'MacOS', 'launch');
    if (!existsSync(scriptPath)) continue;
    try {
      const content = readFileSync(scriptPath, 'utf8');
      const gm = content.match(/GOMEMLIMIT=["']?([^"'\s\n]+)/);
      const gc = content.match(/GOGC=["']?([^"'\s\n]+)/);
      const gomemlimit = gm ? gm[1] : '';
      const gogc = gc ? gc[1] : '';
      const present = Boolean(gomemlimit);
      const synced = present && gomemlimit === desiredMem && (!gogc || gogc === desiredGc);
      return {
        kind: 'app-script',
        present,
        synced,
        status: present ? (synced ? 'ok' : 'out-of-sync') : 'missing-gomemlimit',
        gomemlimit,
        gogc,
        path: scriptPath
      };
    } catch {}
  }

  if (powertoolsLaunchScriptPath && existsSync(powertoolsLaunchScriptPath)) {
    try {
      const text = readFileSync(powertoolsLaunchScriptPath, 'utf8');
      const hasGuard = text.includes('GOMEMLIMIT') && text.includes('buildMacMemoryGuardEnv');
      const mMem = text.match(/DEFAULT_LS_GOMEMLIMIT\s*=\s*['"]([^'"]+)['"]/);
      const mGc = text.match(/DEFAULT_LS_GOGC\s*=\s*['"]([^'"]+)['"]/);
      const gomemlimit = mMem ? mMem[1] : '';
      const gogc = mGc ? mGc[1] : '';
      const synced = hasGuard && gomemlimit === desiredMem && gogc === desiredGc;
      return {
        kind: 'powertools-launcher',
        present: hasGuard,
        synced,
        status: hasGuard ? (synced ? 'ok' : 'out-of-sync') : 'missing-gomemlimit',
        gomemlimit,
        gogc,
        path: powertoolsLaunchScriptPath
      };
    } catch {}
  }

  return { kind: 'none', present: false, synced: false, status: 'missing', gomemlimit: '', gogc: '', path: '' };
}

export async function ensureLauncherMemLimit(paths = {}, memCfg = {}) {
  const gomemlimit = String(memCfg?.gomemlimit || '3072MiB');
  const gogc = String(memCfg?.gogc || '50');
  const status = inspectLauncherGuard(paths, memCfg);

  if (status.kind === 'app-script' && status.path && existsSync(status.path)) {
    const original = readFileSync(status.path, 'utf8');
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
    if (updated !== original) writeFileSync(status.path, updated, { mode: 0o755 });
    return { ok: true, healed: updated !== original, gomemlimit, gogc, path: status.path };
  }

  if (status.kind === 'powertools-launcher' && status.path && existsSync(status.path)) {
    const original = readFileSync(status.path, 'utf8');
    if (original.includes('buildMacMemoryGuardEnv')) {
      const updated = original
        .replace(/const DEFAULT_LS_GOMEMLIMIT = ['"][^'"]+['"];/, `const DEFAULT_LS_GOMEMLIMIT = '${gomemlimit}';`)
        .replace(/const DEFAULT_LS_GOGC = ['"][^'"]+['"];/, `const DEFAULT_LS_GOGC = '${gogc}';`);
      if (updated === original) return { ok: true, healed: false, gomemlimit, gogc, path: status.path };
      writeFileSync(`${status.path}.pre-keel.bak`, original, 'utf8');
      writeFileSync(status.path, updated, 'utf8');
      try {
        await execFileAsync(process.execPath, [status.path, '--dry-run'], { timeout: 8000 });
        return { ok: true, healed: true, gomemlimit, gogc, path: status.path };
      } catch (err) {
        try { writeFileSync(status.path, original, 'utf8'); } catch {}
        return { ok: false, healed: false, error: err?.message || 'verify-failed-reverted' };
      }
    }
  }

  return { ok: false, healed: false, reason: 'launcher_not_found' };
}

export function scanFdHotspots({ brainDir, conversationsDir, cliConversationsDir }, memCfg = {}, nowMs = Date.now()) {
  const idleMs = Number(memCfg.brainIdleHours || 6) * 3600 * 1000;
  const pngThreshold = Number(memCfg.brainPngArchiveThreshold || 250);
  const brainHotspots = [];

  if (brainDir && existsSync(brainDir)) {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
      const convDir = join(brainDir, entry.name);
      try {
        const pngs = walkPngFiles(convDir);
        if (pngs.length < Math.min(pngThreshold, 40)) continue;
        const st = statSync(convDir);
        const lastAct = getConversationLastActivityMs({ brainDir, conversationsDir }, entry.name);
        const latestMtime = Math.max(st.mtimeMs, lastAct, ...pngs.map(p => p.mtimeMs));
        const idleHours = Number(((nowMs - latestMtime) / 3600000).toFixed(1));
        const totalMb = Number((pngs.reduce((s, p) => s + p.size, 0) / (1024 * 1024)).toFixed(1));
        brainHotspots.push({
          conversationId: entry.name,
          pngCount: pngs.length,
          sizeMb: totalMb,
          idleHours,
          meetsThreshold: pngs.length >= pngThreshold,
          eligible: pngs.length >= pngThreshold && (nowMs - latestMtime) >= idleMs
        });
      } catch {}
    }
  }
  brainHotspots.sort((a, b) => b.pngCount - a.pngCount);

  let cliDbCount = 0;
  let cliTotalMb = 0;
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
    cliDbCount = allDbs.length;
    cliTotalMb = Number(allDbs.reduce((s, d) => s + d.sizeMb, 0).toFixed(1));
    for (const item of allDbs.slice(keepNewest)) {
      if (nowMs - item.mtimeMs >= minAgeMs) staleCliDbs.push(item);
    }
  }

  return {
    brainHotspots: brainHotspots.slice(0, 20),
    eligibleBrainCount: brainHotspots.filter(h => h.eligible).length,
    cliDbCount,
    cliTotalMb,
    staleCliDbsCount: staleCliDbs.length,
    staleCliDbsMb: Number(staleCliDbs.reduce((s, d) => s + d.sizeMb, 0).toFixed(1))
  };
}

export async function archiveIdleBrainPngs(
  { brainDir, conversationsDir, archiveBrainDir },
  memCfg = {},
  { conversationId = '', forceThreshold = false, nowMs = Date.now() } = {}
) {
  const targets = [];
  if (conversationId && VALID_ID_RE.test(conversationId)) {
    const convDir = join(brainDir, conversationId);
    if (existsSync(convDir)) {
      const pngs = walkPngFiles(convDir);
      if (pngs.length > 0 && (forceThreshold || pngs.length >= Number(memCfg.brainPngArchiveThreshold || 250))) {
        const sizeMb = Number((pngs.reduce((s, p) => s + p.size, 0) / (1024 * 1024)).toFixed(1));
        targets.push({ conversationId, pngs, sizeMb });
      }
    }
  } else {
    const hotspots = scanFdHotspots({ brainDir, conversationsDir }, memCfg, nowMs).brainHotspots.filter(h => h.eligible);
    for (const h of hotspots) {
      const pngs = walkPngFiles(join(brainDir, h.conversationId));
      if (pngs.length > 0) targets.push({ conversationId: h.conversationId, pngs, sizeMb: h.sizeMb });
    }
  }

  mkdirSync(archiveBrainDir, { recursive: true, mode: 0o700 });
  const archived = [];
  for (const item of targets) {
    const convDir = join(brainDir, item.conversationId);
    const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-');
    const tarName = `brain-${item.conversationId}-png-${stamp}.tar.gz`;
    const tarPath = join(archiveBrainDir, tarName);
    await execFileAsync('tar', ['-czf', tarPath, '-C', convDir, ...item.pngs.map(p => p.rel)], { timeout: 60000 });
    const { stdout } = await execFileAsync('tar', ['-tzf', tarPath], { timeout: 30000 });
    const count = stdout.split(/\r?\n/).filter(Boolean).length;
    if (count < item.pngs.length) {
      unlinkSync(tarPath);
      continue;
    }
    for (const p of item.pngs) {
      try { unlinkSync(p.full); } catch {}
    }
    pruneEmptyDirs(convDir, convDir);
    archived.push({ conversationId: item.conversationId, pngCount: item.pngs.length, sizeMb: item.sizeMb, tarName });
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
      try { return { name, full, mtimeMs: statSync(full).mtimeMs }; }
      catch { return null; }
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

/**
 * 兼容扫描 ~/.gemini/archive 根目录、旧版 auto-brain-frames 与 Keel brain-pngs 全部无损归档包，无缝承接历史归档！
 */
export function listArchives({ archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir, archiveCliDbDir }) {
  const brainArchives = [];
  const scanDir = (dirPath, scope) => {
    if (!dirPath || !existsSync(dirPath)) return;
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tar.gz')) continue;
      const full = join(dirPath, entry.name);
      try {
        const st = statSync(full);
        const m = entry.name.match(/^brain-([a-zA-Z0-9_-]+)-png-/);
        brainArchives.push({
          id: `${scope}/${entry.name}`,
          scope,
          name: entry.name,
          conversationId: m ? m[1] : '',
          sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)),
          createdAtMs: st.mtimeMs,
          path: full
        });
      } catch {}
    }
  };
  scanDir(archiveBrainDir, 'brain-pngs');
  scanDir(archiveDir, 'root');
  scanDir(legacyAutoBrainArchiveDir, 'auto-brain-frames');
  brainArchives.sort((a, b) => b.createdAtMs - a.createdAtMs);

  let cliCount = 0;
  let cliSize = 0;
  if (archiveCliDbDir && existsSync(archiveCliDbDir)) {
    for (const f of readdirSync(archiveCliDbDir)) {
      if (!f.endsWith('.db')) continue;
      try {
        const st = statSync(join(archiveCliDbDir, f));
        if (st.isFile()) { cliCount++; cliSize += st.size; }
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

export async function restoreBrainArchive({ brainDir, archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir }, archiveId) {
  const list = listArchives({ archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir }).brainArchives;
  const target = list.find(a => a.id === archiveId || a.name === archiveId);
  if (!target || !target.conversationId || !VALID_ID_RE.test(target.conversationId)) {
    return { ok: false, error: '未找到归档文件或会话 ID 无效' };
  }
  const safeRoot = resolve(archiveDir || archiveBrainDir);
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

export function cleanOldSpills(spillsDir, memCfg = {}, nowMs = Date.now()) {
  if (!spillsDir || !existsSync(spillsDir)) return 0;
  const maxAgeMs = Number(memCfg.spillsMaxAgeHours || 24) * 3600 * 1000;
  let removed = 0;
  try {
    for (const name of readdirSync(spillsDir)) {
      const full = join(spillsDir, name);
      try {
        const st = statSync(full);
        if (st.isFile() && (nowMs - st.mtimeMs) > maxAgeMs) {
          unlinkSync(full);
          removed++;
        }
      } catch {}
    }
  } catch {}
  return removed;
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

export function terminateSessionTaskProcess({
  pid,
  rawProcs = [],
  currentPid = process.pid,
  allowedProjectServicePids = null,
  killFn = process.kill
} = {}) {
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
    return { ok: true, pid: targetPid, message: isVerifiedProjectService && !underLs ? `已安全停止项目本地服务（PID ${targetPid}）` : `已安全停止会话子任务（PID ${targetPid}）` };
  } catch (err) {
    return { ok: false, error: err?.message || '停止任务失败' };
  }
}

export function terminateSessionTaskBatch({
  pids = [],
  rawProcs = [],
  currentPid = process.pid,
  allowedProjectServicePids = null,
  killFn = process.kill
} = {}) {
  const unique = [...new Set((Array.isArray(pids) ? pids : []).map(Number).filter(n => Number.isInteger(n) && n > 1))];
  if (!unique.length) return { ok: false, error: '未提供有效的进程号列表', stopped: [], failed: [] };
  const stopped = [];
  const failed = [];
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

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { MemoryGuardConfig } from '../../types/config.ts';
import { invalidateHotspotCache, scanFdHotspotsAsync, walkPngFilesAsync } from './hotspot-scanner.ts';

const execFileAsync = promisify(execFile);
const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

interface PngEntry {
  full: string;
  rel: string;
  size: number;
  mtimeMs: number;
}

const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp)$/i;
const TEMP_MEDIA_DIRS = ['.tempmediaStorage', 'browser_sandbox'];

function walkPngFiles(dirPath: string, rootDir = dirPath, out: PngEntry[] = []): PngEntry[] {
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) walkPngFiles(full, rootDir, out);
    else if (entry.isFile() && MEDIA_EXT_RE.test(entry.name)) {
      try {
        const st = statSync(full);
        out.push({ full, rel: relative(rootDir, full), size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
  }
  return out;
}

function pruneEmptyDirs(dirPath: string, stopAt: string): void {
  if (!existsSync(dirPath) || resolve(dirPath) === resolve(stopAt)) return;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isDirectory()) pruneEmptyDirs(join(dirPath, entry.name), stopAt);
  }
  try {
    if (readdirSync(dirPath).length === 0) rmdirSync(dirPath);
  } catch {}
}

export function getConversationLastActivityMs(
  { brainDir, conversationsDir }: { brainDir?: string; conversationsDir?: string },
  cid: string
): number {
  let latest = 0;
  const candidates = [
    brainDir && join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl'),
    conversationsDir && join(conversationsDir, `${cid}.db`),
    conversationsDir && join(conversationsDir, `${cid}.db-wal`)
  ].filter((x): x is string => Boolean(x));
  for (const p of candidates) {
    try {
      if (existsSync(p)) latest = Math.max(latest, statSync(p).mtimeMs);
    } catch {}
  }
  return latest;
}

export interface ArchivePaths {
  brainDir?: string;
  conversationsDir?: string;
  cliConversationsDir?: string;
  archiveDir?: string;
  archiveBrainDir?: string;
  legacyAutoBrainArchiveDir?: string;
  archiveCliDbDir?: string;
}

export function scanFdHotspots(
  { brainDir, conversationsDir, cliConversationsDir }: ArchivePaths,
  memCfg: Partial<MemoryGuardConfig> = {},
  nowMs = Date.now()
) {
  const idleMs = Number(memCfg.brainIdleHours || 6) * 3600 * 1000;
  const pngThreshold = Number(memCfg.brainPngArchiveThreshold || 250);
  const brainHotspots: Array<{
    conversationId: string;
    pngCount: number;
    sizeMb: number;
    idleHours: number;
    meetsThreshold: boolean;
    eligible: boolean;
  }> = [];

  if (brainDir && existsSync(brainDir)) {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
      const convDir = join(brainDir, entry.name);
      try {
        const pngs = walkPngFiles(convDir);
        const totalMb = Number((pngs.reduce((s, p) => s + p.size, 0) / (1024 * 1024)).toFixed(1));
        if (pngs.length < Math.min(pngThreshold, 25) && totalMb < 10) continue;
        const st = statSync(convDir);
        const lastAct = getConversationLastActivityMs({ brainDir, conversationsDir }, entry.name);
        const latestMtime = Math.max(st.mtimeMs, lastAct, ...pngs.map(p => p.mtimeMs));
        const idleHours = Number(((nowMs - latestMtime) / 3600000).toFixed(1));
        const meetsThreshold = pngs.length >= pngThreshold || totalMb >= 15;
        brainHotspots.push({
          conversationId: entry.name,
          pngCount: pngs.length,
          sizeMb: totalMb,
          idleHours,
          meetsThreshold,
          eligible: meetsThreshold && (nowMs - latestMtime) >= idleMs
        });
      } catch {}
    }
  }
  brainHotspots.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.sizeMb - a.sizeMb || b.pngCount - a.pngCount;
  });
  const eligibleBrains = brainHotspots.filter(h => h.eligible);

  let cliDbCount = 0;
  let cliTotalMb = 0;
  const staleCliDbs: Array<{ name: string; full: string; mtimeMs: number; sizeMb: number }> = [];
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
      .filter((x): x is { name: string; full: string; mtimeMs: number; sizeMb: number } => Boolean(x))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    cliDbCount = allDbs.length;
    cliTotalMb = Number(allDbs.reduce((s, d) => s + d.sizeMb, 0).toFixed(1));
    for (const item of allDbs.slice(keepNewest)) {
      if (nowMs - item.mtimeMs >= minAgeMs) staleCliDbs.push(item);
    }
  }

  return {
    brainHotspots: brainHotspots.slice(0, 20),
    eligibleBrainCount: eligibleBrains.length,
    eligibleBrainPngCount: eligibleBrains.reduce((sum, h) => sum + h.pngCount, 0),
    eligibleBrainMb: Number(eligibleBrains.reduce((sum, h) => sum + h.sizeMb, 0).toFixed(1)),
    cliDbCount,
    cliTotalMb,
    staleCliDbsCount: staleCliDbs.length,
    staleCliDbsMb: Number(staleCliDbs.reduce((s, d) => s + d.sizeMb, 0).toFixed(1))
  };
}

export async function archiveIdleBrainPngs(
  { brainDir, conversationsDir, archiveBrainDir }: ArchivePaths,
  memCfg: Partial<MemoryGuardConfig> = {},
  {
    conversationId = '',
    forceThreshold = false,
    nowMs = Date.now(),
    preScannedHotspots = null
  }: {
    conversationId?: string;
    forceThreshold?: boolean;
    nowMs?: number;
    preScannedHotspots?: Array<{ conversationId: string; sizeMb: number; eligible?: boolean }> | null;
  } = {}
) {
  if (!brainDir || !archiveBrainDir) return [];
  const targets: Array<{ conversationId: string; pngs: PngEntry[]; sizeMb: number }> = [];
  if (conversationId && VALID_ID_RE.test(conversationId)) {
    const convDir = join(brainDir, conversationId);
    if (existsSync(convDir)) {
      const pngs = await walkPngFilesAsync(convDir);
      if (pngs.length > 0 && (forceThreshold || pngs.length >= Number(memCfg.brainPngArchiveThreshold || 250))) {
        const sizeMb = Number((pngs.reduce((s, p) => s + p.size, 0) / (1024 * 1024)).toFixed(1));
        targets.push({ conversationId, pngs, sizeMb });
      }
    }
  } else {
    const hotspots = Array.isArray(preScannedHotspots)
      ? preScannedHotspots.filter(h => h.eligible !== false)
      : (await scanFdHotspotsAsync({ brainDir, conversationsDir }, memCfg, { nowMs })).brainHotspots.filter(h => h.eligible);
    for (const h of hotspots) {
      const pngs = await walkPngFilesAsync(join(brainDir, h.conversationId));
      if (pngs.length > 0) targets.push({ conversationId: h.conversationId, pngs, sizeMb: h.sizeMb });
    }
  }

  mkdirSync(archiveBrainDir, { recursive: true, mode: 0o700 });
  const archived: Array<{ conversationId: string; pngCount: number; sizeMb: number; tarName: string }> = [];
  for (const item of targets) {
    const convDir = join(brainDir, item.conversationId);
    const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-');
    const tarName = `brain-${item.conversationId}-png-${stamp}.tar.gz`;
    const tarPath = join(archiveBrainDir, tarName);
    await execFileAsync('tar', ['-czf', tarName, '-C', convDir, ...item.pngs.map(p => p.rel)], { cwd: archiveBrainDir, timeout: 60000, windowsHide: true });
    const { stdout } = await execFileAsync('tar', ['-tzf', tarName], { cwd: archiveBrainDir, timeout: 30000, windowsHide: true });
    const count = stdout.split(/\r?\n/).filter(Boolean).length;
    if (count < item.pngs.length) { unlinkSync(tarPath); continue; }
    for (const p of item.pngs) { try { unlinkSync(p.full); } catch {} }
    pruneEmptyDirs(convDir, convDir);
    invalidateHotspotCache(brainDir, item.conversationId);
    archived.push({ conversationId: item.conversationId, pngCount: item.pngs.length, sizeMb: item.sizeMb, tarName });
  }
  return archived;
}

export function archiveStaleCliDbs(
  { cliConversationsDir, archiveCliDbDir }: ArchivePaths,
  memCfg: Partial<MemoryGuardConfig> = {},
  nowMs = Date.now()
): string[] {
  if (!cliConversationsDir || !archiveCliDbDir || !existsSync(cliConversationsDir)) return [];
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
    .filter((x): x is { name: string; full: string; mtimeMs: number } => Boolean(x))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const moved: string[] = [];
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

export function listArchives({ archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir, archiveCliDbDir }: ArchivePaths) {
  const brainArchives: Array<{
    id: string;
    scope: string;
    name: string;
    conversationId: string;
    sizeMb: number;
    createdAtMs: number;
    path: string;
  }> = [];
  const scanDir = (dirPath: string | undefined, scope: string) => {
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
    cliArchive: { count: cliCount, sizeMb: Number((cliSize / (1024 * 1024)).toFixed(1)), path: archiveCliDbDir || '' }
  };
}

export async function restoreBrainArchive(
  { brainDir, archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir }: ArchivePaths,
  archiveId: string
) {
  const list = listArchives({ archiveDir, archiveBrainDir, legacyAutoBrainArchiveDir }).brainArchives;
  const target = list.find(a => a.id === archiveId || a.name === archiveId);
  if (!target || !target.conversationId || !VALID_ID_RE.test(target.conversationId) || !brainDir) {
    return { ok: false, error: '未找到归档文件或会话 ID 无效' };
  }
  const safeRoot = resolve(archiveDir || archiveBrainDir || '');
  const resolvedTar = resolve(target.path);
  const relFromRoot = relative(safeRoot, resolvedTar);
  if (!relFromRoot || relFromRoot.startsWith('..') || isAbsolute(relFromRoot)) return { ok: false, error: '归档路径越界，已拒绝解压' };
  const destDir = join(brainDir, target.conversationId);
  mkdirSync(destDir, { recursive: true });
  const tarDir = dirname(resolvedTar);
  const tarBase = basename(resolvedTar);
  const { stdout } = await execFileAsync('tar', ['-tzf', tarBase], { cwd: tarDir, timeout: 30000, windowsHide: true });
  const members = stdout.split(/\r?\n/).filter(Boolean);
  for (const m of members) {
    if (m.startsWith('/') || m.startsWith('\\') || /^[A-Za-z]:/.test(m) || m.split(/[\\/]/).includes('..')) return { ok: false, error: `归档内存在非法路径条目：${m}` };
  }
  await execFileAsync('tar', ['-xzf', tarBase, '-C', destDir], { cwd: tarDir, timeout: 60000, windowsHide: true });
  return { ok: true, restoredCount: members.length, conversationId: target.conversationId, destDir };
}

export function cleanOldSpills(spillsDir: string | undefined, memCfg: Partial<MemoryGuardConfig> = {}, nowMs = Date.now()): number {
  if (!spillsDir || !existsSync(spillsDir)) return 0;
  const maxAgeMs = Number(memCfg.spillsMaxAgeHours || 24) * 3600 * 1000;
  let removed = 0;
  try {
    for (const name of readdirSync(spillsDir)) {
      const full = join(spillsDir, name);
      try {
        const st = statSync(full);
        if (st.isFile() && (nowMs - st.mtimeMs) > maxAgeMs) { unlinkSync(full); removed++; }
      } catch {}
    }
  } catch {}
  return removed;
}

export function cleanIdleTempMedia(
  { brainDir, conversationsDir }: ArchivePaths,
  memCfg: Partial<MemoryGuardConfig> = {},
  nowMs = Date.now()
): { filesRemoved: number; freedMb: number; conversationsTouched: number } {
  if (!brainDir || !existsSync(brainDir)) return { filesRemoved: 0, freedMb: 0, conversationsTouched: 0 };
  const idleMs = Math.max(2, Number(memCfg.brainIdleHours || 6)) * 3600 * 1000;
  let filesRemoved = 0;
  let freedBytes = 0;
  let conversationsTouched = 0;
  try {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
      const convDir = join(brainDir, entry.name);
      const lastAct = getConversationLastActivityMs({ brainDir, conversationsDir }, entry.name);
      if (lastAct > 0 && (nowMs - lastAct) < idleMs) continue;
      let convRemoved = 0;
      for (const sub of TEMP_MEDIA_DIRS) {
        const subDir = join(convDir, sub);
        if (!existsSync(subDir)) continue;
        const files = walkPngFiles(subDir);
        for (const f of files) {
          if ((nowMs - f.mtimeMs) < idleMs) continue;
          try { unlinkSync(f.full); filesRemoved++; convRemoved++; freedBytes += f.size; } catch {}
        }
        try { pruneEmptyDirs(subDir, convDir); } catch {}
      }
      if (convRemoved > 0) conversationsTouched++;
    }
  } catch {}
  return { filesRemoved, freedMb: Number((freedBytes / (1024 * 1024)).toFixed(1)), conversationsTouched };
}

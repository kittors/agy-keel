import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { MemoryGuardConfig } from '../../types/config.ts';
import type { ArchivePaths } from './archive-ops.ts';

const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp)$/i;
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1024;
const SLICE_BUDGET_MS = 8;

export interface BrainHotspotItem {
  conversationId: string;
  pngCount: number;
  sizeMb: number;
  idleHours: number;
  meetsThreshold: boolean;
  eligible: boolean;
}

export interface FdHotspotsScanResult {
  brainHotspots: BrainHotspotItem[];
  eligibleBrainCount: number;
  eligibleBrainPngCount: number;
  eligibleBrainMb: number;
  cliDbCount: number;
  cliTotalMb: number;
  staleCliDbsCount: number;
  staleCliDbsMb: number;
}

interface CachedConvMediaSummary {
  stamp: string;
  cachedAtMs: number;
  pngCount: number;
  totalBytes: number;
  latestMediaMtimeMs: number;
}

const cacheByBrainDir = new Map<string, Map<string, CachedConvMediaSummary>>();

function yieldEventLoop(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

async function statSafe(p: string): Promise<{ mtimeMs: number; size: number } | null> {
  try {
    const st = await stat(p);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

async function statMtimeMs(p: string): Promise<number> {
  const st = await statSafe(p);
  return st ? st.mtimeMs : 0;
}

async function computeConvDirStamp(
  convDir: string,
  conversationsDir: string | undefined,
  cid: string,
  convDirMtimeMs: number
): Promise<{ stamp: string; lastActMs: number }> {
  const probePaths = [
    join(convDir, '.system_generated'),
    join(convDir, '.system_generated', 'steps'),
    join(convDir, '.system_generated', 'logs', 'transcript.jsonl'),
    join(convDir, '.user_uploaded'),
    join(convDir, 'scratch'),
    join(convDir, 'browser_sandbox'),
    join(convDir, 'browser_evidence')
  ];
  if (conversationsDir) {
    probePaths.push(join(conversationsDir, `${cid}.db`), join(conversationsDir, `${cid}.db-wal`));
  }
  const mtimes = await Promise.all(probePaths.map(statMtimeMs));
  const lastActMs = Math.max(mtimes[2] || 0, mtimes[7] || 0, mtimes[8] || 0);
  const stamp = [Math.round(convDirMtimeMs), ...mtimes.map(m => Math.round(m))].join(':');
  return { stamp, lastActMs };
}

export interface AsyncPngEntry {
  full: string;
  rel: string;
  size: number;
  mtimeMs: number;
}

export async function walkPngFilesAsync(
  dirPath: string,
  rootDir = dirPath,
  clock: { sliceStart: number } = { sliceStart: performance.now() },
  shouldAbort?: () => boolean
): Promise<AsyncPngEntry[]> {
  const out: AsyncPngEntry[] = [];
  const stack: string[] = [dirPath];
  while (stack.length > 0) {
    if (shouldAbort?.()) return out;
    if (performance.now() - clock.sliceStart >= SLICE_BUDGET_MS) {
      await yieldEventLoop();
      if (shouldAbort?.()) return out;
      clock.sliceStart = performance.now();
    }
    const cur = stack.pop()!;
    let entries;
    try {
      entries = await readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && MEDIA_EXT_RE.test(entry.name)) {
        const st = await statSafe(full);
        if (st) out.push({ full, rel: relative(rootDir, full), size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  }
  return out;
}

function getBrainCache(brainDir: string): Map<string, CachedConvMediaSummary> {
  let cache = cacheByBrainDir.get(brainDir);
  if (!cache) {
    cache = new Map();
    cacheByBrainDir.set(brainDir, cache);
  }
  return cache;
}

export function invalidateHotspotCache(brainDir?: string, conversationId?: string): void {
  if (!brainDir) {
    cacheByBrainDir.clear();
    return;
  }
  const cache = cacheByBrainDir.get(brainDir);
  if (!cache) return;
  if (conversationId) cache.delete(conversationId);
  else cache.clear();
}

export async function scanFdHotspotsAsync(
  { brainDir, conversationsDir, cliConversationsDir }: ArchivePaths,
  memCfg: Partial<MemoryGuardConfig> = {},
  { nowMs = Date.now(), forceRescan = false, shouldAbort }: { nowMs?: number; forceRescan?: boolean; shouldAbort?: () => boolean } = {}
): Promise<FdHotspotsScanResult> {
  const idleMs = Number(memCfg.brainIdleHours || 6) * 3600 * 1000;
  const pngThreshold = Number(memCfg.brainPngArchiveThreshold || 250);
  const brainHotspots: BrainHotspotItem[] = [];
  const clock = { sliceStart: performance.now() };

  if (brainDir) {
    let entries: Dirent[];
    try {
      entries = await readdir(brainDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    const cache = getBrainCache(brainDir);
    const seenIds = new Set<string>();

    for (const entry of entries) {
      if (shouldAbort?.()) break;
      if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
      if (performance.now() - clock.sliceStart >= SLICE_BUDGET_MS) {
        await yieldEventLoop();
        if (shouldAbort?.()) break;
        clock.sliceStart = performance.now();
      }
      const cid = entry.name;
      seenIds.add(cid);
      const convDir = join(brainDir, cid);
      const st = await statSafe(convDir);
      if (!st) continue;
      const { stamp, lastActMs } = await computeConvDirStamp(convDir, conversationsDir, cid, st.mtimeMs);
      const cached = !forceRescan ? cache.get(cid) : undefined;
      let summary: CachedConvMediaSummary;
      if (cached && cached.stamp === stamp && nowMs - cached.cachedAtMs < CACHE_TTL_MS) {
        summary = cached;
      } else {
        const pngs = await walkPngFilesAsync(convDir, convDir, clock, shouldAbort);
        if (shouldAbort?.()) break;
        let totalBytes = 0;
        let latestMediaMtimeMs = 0;
        for (const p of pngs) {
          totalBytes += p.size;
          if (p.mtimeMs > latestMediaMtimeMs) latestMediaMtimeMs = p.mtimeMs;
        }
        summary = { stamp, cachedAtMs: nowMs, pngCount: pngs.length, totalBytes, latestMediaMtimeMs };
        cache.set(cid, summary);
      }

      const totalMb = Number((summary.totalBytes / (1024 * 1024)).toFixed(1));
      if (summary.pngCount < Math.min(pngThreshold, 25) && totalMb < 10) continue;
      const latestMtime = Math.max(st.mtimeMs, lastActMs, summary.latestMediaMtimeMs);
      const idleHours = Number(((nowMs - latestMtime) / 3600000).toFixed(1));
      const meetsThreshold = summary.pngCount >= pngThreshold || totalMb >= 15;
      brainHotspots.push({
        conversationId: cid,
        pngCount: summary.pngCount,
        sizeMb: totalMb,
        idleHours,
        meetsThreshold,
        eligible: meetsThreshold && (nowMs - latestMtime) >= idleMs
      });
    }

    for (const oldId of cache.keys()) {
      if (!shouldAbort?.() && !seenIds.has(oldId)) cache.delete(oldId);
    }
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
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
  if (cliConversationsDir && !shouldAbort?.()) {
    let names: string[];
    try {
      names = (await readdir(cliConversationsDir)).filter(f => f.endsWith('.db'));
    } catch {
      names = [];
    }
    const keepNewest = Number(memCfg.cliDbKeepNewest || 20);
    const minAgeMs = Number(memCfg.cliDbMinAgeHours || 48) * 3600 * 1000;
    const allDbs: Array<{ name: string; full: string; mtimeMs: number; sizeMb: number }> = [];
    for (const name of names) {
      if (shouldAbort?.()) break;
      if (performance.now() - clock.sliceStart >= SLICE_BUDGET_MS) {
        await yieldEventLoop();
        if (shouldAbort?.()) break;
        clock.sliceStart = performance.now();
      }
      const full = join(cliConversationsDir, name);
      const st = await statSafe(full);
      if (st) allDbs.push({ name, full, mtimeMs: st.mtimeMs, sizeMb: Number((st.size / (1024 * 1024)).toFixed(2)) });
    }
    allDbs.sort((a, b) => b.mtimeMs - a.mtimeMs);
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

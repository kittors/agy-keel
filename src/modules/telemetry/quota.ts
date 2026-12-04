import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANTIGRAVITY_DIR } from '../../core/paths.ts';
import { FIVE_HOURS_MS, SEVEN_DAYS_MS } from './accounts.ts';
import type { CodexQuotaSnapshot } from './codex-quota.ts';
import { readLocalCodexQuota } from './codex-quota.ts';
import { fetchLiveQuotaFromLanguageServer } from './ls-quota.ts';

export interface QuotaBucketItem {
  id: string;
  group: string;
  window: '5h' | 'weekly';
  remainingPercent: number;
  resetTimeMs: number;
}

export interface QuotaSnapshot {
  available: boolean;
  source: string;
  updatedAtMs: number;
  fiveHourRemaining: number | null;
  weeklyRemaining: number | null;
  weeklySpanMs: number;
  buckets: QuotaBucketItem[];
  codex?: CodexQuotaSnapshot;
}

export interface QuotaReader {
  read(opts?: { force?: boolean; nowMs?: number }): Promise<QuotaSnapshot>;
  peek(): QuotaSnapshot | null;
}

function parseQuotaBucketsFromLocalCache(appDataDir: string): QuotaBucketItem[] {
  const candidates = [
    join(appDataDir, 'keel', 'quota-samples.json'),
    join(appDataDir, 'plugin_data', 'agy-powertools', 'quota-samples.json')
  ];
  const samplePath = candidates.find(p => existsSync(p));
  if (!samplePath) return [];
  try {
    const list = JSON.parse(readFileSync(samplePath, 'utf8')) as unknown;
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list
      .filter((s): s is Record<string, unknown> => Boolean(
        s && typeof s === 'object'
        && Number.isFinite(Number((s as Record<string, unknown>).lastFraction))
        && Number((s as Record<string, unknown>).resetTimeMs) > now - 3600_000
      ))
      .slice(-8)
      .map(s => {
        const resetTimeMs = Number(s.resetTimeMs);
        const spanMs = Math.max(0, resetTimeMs - now);
        const windowKind: '5h' | 'weekly' = spanMs > FIVE_HOURS_MS * 1.5 ? 'weekly' : '5h';
        return {
          id: String(s.id || ''),
          group: String(s.groupName || s.bucketId || 'default'),
          window: windowKind,
          remainingPercent: Number((Math.max(0, Math.min(1, Number(s.lastFraction))) * 100).toFixed(1)),
          resetTimeMs
        };
      });
  } catch {
    return [];
  }
}

export function createQuotaReader({ appDataDir = ANTIGRAVITY_DIR, ttlMs = 60_000 } = {}): QuotaReader {
  let cached: { atMs: number; value: QuotaSnapshot | null } = { atMs: 0, value: null };

  async function read({ force = false, nowMs = Date.now() } = {}): Promise<QuotaSnapshot> {
    if (!force && cached.value && nowMs - cached.atMs < ttlMs) {
      return cached.value;
    }

    let buckets: QuotaBucketItem[] = [];
    let source = 'none';

    const lsQuota = await fetchLiveQuotaFromLanguageServer({ forceRefresh: force, nowMs }).catch(() => null);
    if (lsQuota?.available && Array.isArray(lsQuota.groups) && lsQuota.groups.length > 0) {
      source = 'language_server';
      for (const g of lsQuota.groups) {
        for (const b of g.buckets || []) {
          if (b.remainingFraction == null) continue;
          const windowKind: '5h' | 'weekly' = b.window === 'weekly' ? 'weekly' : '5h';
          buckets.push({
            id: String(b.bucketId || ''),
            group: String(g.displayName || 'default'),
            window: windowKind,
            remainingPercent: Number((Math.max(0, Math.min(1, b.remainingFraction)) * 100).toFixed(1)),
            resetTimeMs: Number(b.resetTimeMs || (nowMs + (windowKind === 'weekly' ? SEVEN_DAYS_MS : FIVE_HOURS_MS)))
          });
        }
      }
    }

    if (buckets.length === 0) {
      buckets = parseQuotaBucketsFromLocalCache(appDataDir);
      if (buckets.length > 0) source = 'local_cache';
    }

    const fiveHour = buckets.filter(b => b.window === '5h');
    const weekly = buckets.filter(b => b.window === 'weekly');
    const minOf = (arr: QuotaBucketItem[]): number | null => (
      arr.length ? Math.min(...arr.map(x => x.remainingPercent)) : null
    );

    const codex = readLocalCodexQuota(undefined, nowMs);
    const value: QuotaSnapshot = {
      available: buckets.length > 0,
      source,
      updatedAtMs: nowMs,
      fiveHourRemaining: minOf(fiveHour),
      weeklyRemaining: minOf(weekly),
      weeklySpanMs: SEVEN_DAYS_MS,
      buckets,
      codex
    };
    cached = { atMs: nowMs, value };
    return value;
  }

  return {
    read,
    peek() {
      return cached.value;
    }
  };
}

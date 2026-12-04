import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requestLocalJson } from '../../core/http-client.ts';
import { ANTIGRAVITY_DIR } from '../../core/paths.ts';
import { FIVE_HOURS_MS, SEVEN_DAYS_MS } from './accounts.ts';
import type { CodexQuotaSnapshot } from './codex-quota.ts';
import { readLocalCodexQuota } from './codex-quota.ts';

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

    const lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '';
    const csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
    let buckets: QuotaBucketItem[] = [];
    let source = 'none';

    if (lsAddress && csrfToken) {
      const res = await requestLocalJson({
        url: `http://${lsAddress}/product.v1.UserService/GetUserStatus`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken
        },
        body: JSON.stringify({}),
        timeoutMs: 2500
      });
      const data = res.data as {
        quotaInfo?: { buckets?: Array<Record<string, unknown>> };
        userStatus?: { quotaBuckets?: Array<Record<string, unknown>> };
      } | null;
      const rawBuckets = data?.quotaInfo?.buckets || data?.userStatus?.quotaBuckets || [];
      if (res.ok && Array.isArray(rawBuckets) && rawBuckets.length > 0) {
        source = 'language_server';
        buckets = rawBuckets.map(b => {
          const resetMs = Date.parse(String(b.resetTime || '')) || (nowMs + FIVE_HOURS_MS);
          const frac = Number(b.remainingFraction ?? b.remaining ?? 1);
          const windowKind: '5h' | 'weekly' = (resetMs - nowMs) > FIVE_HOURS_MS * 1.5 ? 'weekly' : '5h';
          return {
            id: String(b.bucketId || b.id || ''),
            group: String(b.groupName || b.modelGroup || 'default'),
            window: windowKind,
            remainingPercent: Number((Math.max(0, Math.min(1, frac)) * 100).toFixed(1)),
            resetTimeMs: resetMs
          };
        });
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

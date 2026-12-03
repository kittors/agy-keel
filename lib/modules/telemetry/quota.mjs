import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requestLocalJson } from '../../core/http-client.mjs';
import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';

const FIVE_HOURS_MS = 5 * 3600_000;
const SEVEN_DAYS_MS = 7 * 86400_000;

function parseQuotaBucketsFromPowertoolsCache(appDataDir) {
  const samplePath = join(appDataDir, 'plugin_data', 'agy-powertools', 'quota-samples.json');
  if (!existsSync(samplePath)) return [];
  try {
    const list = JSON.parse(readFileSync(samplePath, 'utf8'));
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list
      .filter(s => s && Number.isFinite(Number(s.lastFraction)) && Number(s.resetTimeMs) > now - 3600_000)
      .slice(-8)
      .map(s => {
        const spanMs = Math.max(0, Number(s.resetTimeMs) - now);
        const windowKind = spanMs > FIVE_HOURS_MS * 1.5 ? 'weekly' : '5h';
        return {
          id: String(s.id || ''),
          group: String(s.groupName || s.bucketId || 'default'),
          window: windowKind,
          remainingPercent: Number((Math.max(0, Math.min(1, Number(s.lastFraction))) * 100).toFixed(1)),
          resetTimeMs: Number(s.resetTimeMs)
        };
      });
  } catch {
    return [];
  }
}

/**
 * 只读轻量配额读取器（P3）：
 * - 优先走本地 language_server GetUserStatus 缓存（带 60s 冷却，绝不触发远端刷新风暴）
 * - 若未连接 LS 环境变量，自动平滑回退读取本地配额采样缓存
 */
export function createQuotaReader({ appDataDir = ANTIGRAVITY_DIR, ttlMs = 60_000 } = {}) {
  let cached = { atMs: 0, value: null };

  async function read({ force = false, nowMs = Date.now() } = {}) {
    if (!force && cached.value && nowMs - cached.atMs < ttlMs) {
      return cached.value;
    }

    const lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '';
    const csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
    let buckets = [];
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
      const rawBuckets = res.data?.quotaInfo?.buckets || res.data?.userStatus?.quotaBuckets || [];
      if (res.ok && Array.isArray(rawBuckets) && rawBuckets.length > 0) {
        source = 'language_server';
        buckets = rawBuckets.map(b => {
          const resetMs = Date.parse(b.resetTime || '') || (nowMs + FIVE_HOURS_MS);
          const frac = Number(b.remainingFraction ?? b.remaining ?? 1);
          const windowKind = (resetMs - nowMs) > FIVE_HOURS_MS * 1.5 ? 'weekly' : '5h';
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
      buckets = parseQuotaBucketsFromPowertoolsCache(appDataDir);
      if (buckets.length > 0) source = 'local_cache';
    }

    const fiveHour = buckets.filter(b => b.window === '5h');
    const weekly = buckets.filter(b => b.window === 'weekly');
    const minOf = arr => (arr.length ? Math.min(...arr.map(x => x.remainingPercent)) : null);

    const value = {
      available: buckets.length > 0,
      source,
      updatedAtMs: nowMs,
      fiveHourRemaining: minOf(fiveHour),
      weeklyRemaining: minOf(weekly),
      weeklySpanMs: SEVEN_DAYS_MS,
      buckets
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

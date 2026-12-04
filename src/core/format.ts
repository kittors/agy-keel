export function formatBytesMb(mb: unknown): string {
  const value = Number(mb);
  if (!Number.isFinite(value) || value < 0) return '0 MB';
  if (value >= 1024) return `${(value / 1024).toFixed(2)} GB`;
  return `${Math.round(value)} MB`;
}

export function formatDurationClock(totalSec: unknown): string {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationHuman(totalSec: unknown, locale = 'zh-CN'): string {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const isZh = String(locale || '').startsWith('zh');
  if (d > 0) return isZh ? `${d} 天 ${h} 小时` : `${d}d ${h}h`;
  if (h > 0) return isZh ? `${h} 小时 ${m} 分` : `${h}h ${m}m`;
  if (m > 0) return isZh ? `${m} 分 ${s} 秒` : `${m}m ${s}s`;
  return isZh ? `${s} 秒` : `${s}s`;
}

export function formatTokens(count: unknown, unit = 'compact'): string {
  const n = Math.max(0, Number(count) || 0);
  if (unit === 'zh') {
    if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
    if (n >= 1e4) return `${(n / 1e4).toFixed(1)} 万`;
    return Math.round(n).toLocaleString('en-US');
  }
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export const DEFAULT_CNY_RATE = 7.22;

export function formatCost(
  usdAmount: unknown,
  { currency = 'USD', cnyRate = DEFAULT_CNY_RATE }: { currency?: string; cnyRate?: number } = {}
): string {
  const val = Number(usdAmount);
  if (!Number.isFinite(val)) return '-';
  const isCny = String(currency || 'USD').toUpperCase() === 'CNY';
  const converted = isCny ? val * (Number(cnyRate) > 0 ? Number(cnyRate) : DEFAULT_CNY_RATE) : val;
  const symbol = isCny ? '¥' : '$';
  if (converted === 0) return `${symbol}0.00`;
  if (converted < 0.01) return `${symbol}${converted.toFixed(4)}`;
  if (converted < 1) return `${symbol}${converted.toFixed(3)}`;
  return `${symbol}${converted.toFixed(2)}`;
}

export function formatLatencyMs(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '-';
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(2)}s`;
}

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

import { buildAdaptiveHeatmap, type AdaptiveGridHeatmap, type HeatmapCell, type HeatmapViewMode } from './dashboard-heatmap.ts';
import type { TimeBounds } from './sqlite.ts';
import { fmtBucketRange } from './sqlite.ts';

export type { AdaptiveGridHeatmap, HeatmapCell, HeatmapViewMode };

export interface DashboardEventPoint {
  tsMs: number;
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  isError: boolean;
}

export interface TimelineBucket {
  key: string;
  label: string;
  tsMs: number;
  requests: number;
  successCount: number;
  errorCount: number;
  tokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  inputTokens: number;
  costUsd: number;
}

export interface SparklinePoint {
  label: string;
  tsMs: number;
  requests: number;
  tokens: number;
  costUsd: number;
}

const WK_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n: number): string => String(n).padStart(2, '0');
const startOfDay = (ms: number): Date => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; };
const addDays = (d: Date, delta: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0, 0, 0, 0);
const startOfMonday = (d: Date): Date => addDays(d, -((d.getDay() + 6) % 7));
const fmtMd = (d: Date): string => `${d.getMonth() + 1}/${d.getDate()}`;
const fmtMdPad = (d: Date): string => `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
const fmtDayTitle = (d: Date): string => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} (周${WK_SHORT[d.getDay()]})`;

function emptyBucket(key: string, label: string, tsMs: number): TimelineBucket {
  return {
    key, label, tsMs,
    requests: 0, successCount: 0, errorCount: 0,
    tokens: 0, totalTokens: 0, cacheReadTokens: 0, inputTokens: 0, costUsd: 0
  };
}

function buildHourlyBuckets(startMs: number, count: number): TimelineBucket[] {
  return Array.from({ length: count }, (_, i) => {
    const s = startMs + i * 3600_000;
    const d = new Date(s);
    const key = `${fmtMd(d)} ${pad2(d.getHours())}:00 - ${pad2((d.getHours() + 1) % 24)}:00`;
    return emptyBucket(key, `${pad2(d.getHours())}:00`, s);
  });
}

function buildDailyBuckets(firstDay: Date, count: number): TimelineBucket[] {
  return Array.from({ length: count }, (_, i) => {
    const d = addDays(firstDay, i);
    return emptyBucket(fmtDayTitle(d), fmtMdPad(d), d.getTime());
  });
}

function buildWeeklyBuckets(firstMon: Date, count: number): TimelineBucket[] {
  return Array.from({ length: count }, (_, i) => {
    const s = addDays(firstMon, i * 7);
    const e = addDays(s, 6);
    return emptyBucket(`${fmtMd(s)} - ${fmtMd(e)}`, fmtMdPad(s), s.getTime());
  });
}

export function buildAdaptiveDashboardViews({
  bounds,
  winStart,
  winEnd,
  nowMs,
  events
}: {
  bounds: TimeBounds;
  winStart: number;
  winEnd: number;
  nowMs: number;
  events: readonly DashboardEventPoint[];
}): {
  timelineMode: 'hourly' | 'daily' | 'weekly';
  timelineSubtitle: string;
  timeline: TimelineBucket[];
  sparkline: SparklinePoint[];
  gridHeatmap: AdaptiveGridHeatmap;
} {
  const todayStart = startOfDay(nowMs);
  const range = bounds.range;

  let timelineMode: 'hourly' | 'daily' | 'weekly' = 'daily';
  let timelineSubtitle = '按日趋势';
  let timeline: TimelineBucket[] = [];
  let bucketMs = 86400_000;
  let originMs = todayStart.getTime();

  if (range === 'today') {
    timelineMode = 'hourly';
    timelineSubtitle = '今日 · 按小时';
    originMs = todayStart.getTime();
    bucketMs = 3600_000;
    timeline = buildHourlyBuckets(originMs, 24);
  } else if (range === '24h' || (range === 'custom' && winEnd - winStart <= 48 * 3600_000)) {
    timelineMode = 'hourly';
    const dEnd = new Date(range === '24h' ? nowMs : winEnd);
    dEnd.setMinutes(0, 0, 0);
    const hours = range === '24h' ? 24 : Math.max(2, Math.min(48, Math.ceil((winEnd - winStart) / 3600_000)));
    originMs = range === '24h' ? dEnd.getTime() - 23 * 3600_000 : Math.floor(winStart / 3600_000) * 3600_000;
    bucketMs = 3600_000;
    timelineSubtitle = range === '24h' ? '近 24 小时 · 按小时' : '按小时趋势';
    timeline = buildHourlyBuckets(originMs, hours);
  } else if (range === 'week') {
    const mon = startOfMonday(todayStart);
    const elapsedDays = Math.max(1, Math.min(7, Math.round((todayStart.getTime() - mon.getTime()) / 86400_000) + 1));
    if (elapsedDays === 1) {
      timelineMode = 'hourly';
      timelineSubtitle = '本周 · 按小时';
      originMs = mon.getTime();
      bucketMs = 3600_000;
      timeline = buildHourlyBuckets(originMs, 24);
    } else {
      originMs = mon.getTime();
      bucketMs = 86400_000;
      timelineMode = 'daily';
      timelineSubtitle = '本周 · 按日';
      timeline = buildDailyBuckets(mon, elapsedDays);
    }
  } else if (range === '7d') {
    const first = addDays(todayStart, -6);
    originMs = first.getTime();
    bucketMs = 86400_000;
    timelineMode = 'daily';
    timelineSubtitle = '近 7 天 · 按日';
    timeline = buildDailyBuckets(first, 7);
  } else if (range === 'month') {
    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
    const elapsedDays = Math.max(1, Math.round((todayStart.getTime() - monthStart.getTime()) / 86400_000) + 1);
    if (elapsedDays === 1) {
      timelineMode = 'hourly';
      timelineSubtitle = `${todayStart.getMonth() + 1} 月 · 按小时`;
      originMs = monthStart.getTime();
      bucketMs = 3600_000;
      timeline = buildHourlyBuckets(originMs, 24);
    } else {
      timelineMode = 'daily';
      timelineSubtitle = `${todayStart.getMonth() + 1} 月 · 按日`;
      originMs = monthStart.getTime();
      bucketMs = 86400_000;
      timeline = buildDailyBuckets(monthStart, elapsedDays);
    }
  } else if (range === '30d') {
    const first = addDays(todayStart, -29);
    originMs = first.getTime();
    bucketMs = 86400_000;
    timelineMode = 'daily';
    timelineSubtitle = '近 30 天 · 按日';
    timeline = buildDailyBuckets(first, 30);
  } else {
    const firstDay = startOfDay(winStart);
    const lastDay = startOfDay(winEnd);
    const totalDays = Math.max(1, Math.round((lastDay.getTime() - firstDay.getTime()) / 86400_000) + 1);
    if (totalDays <= 2) {
      timelineMode = 'hourly';
      const hrs = Math.max(2, Math.min(48, Math.ceil((winEnd - firstDay.getTime()) / 3600_000)));
      originMs = firstDay.getTime();
      bucketMs = 3600_000;
      timelineSubtitle = '按小时趋势';
      timeline = buildHourlyBuckets(originMs, hrs);
    } else if (totalDays <= 62) {
      timelineMode = 'daily';
      originMs = firstDay.getTime();
      bucketMs = 86400_000;
      timelineSubtitle = range === 'all' ? `全部 · 共 ${totalDays} 天` : `共 ${totalDays} 天 · 按日`;
      timeline = buildDailyBuckets(firstDay, totalDays);
    } else {
      timelineMode = 'weekly';
      const firstMon = startOfMonday(firstDay);
      const weeks = Math.max(2, Math.min(53, Math.ceil((lastDay.getTime() - firstMon.getTime() + 86400_000) / (7 * 86400_000))));
      originMs = firstMon.getTime();
      bucketMs = 7 * 86400_000;
      timelineSubtitle = `按周趋势 · 共 ${weeks} 周`;
      timeline = buildWeeklyBuckets(firstMon, weeks);
    }
  }

  for (const ev of events) {
    const idx = Math.floor((ev.tsMs - originMs) / bucketMs);
    if (idx >= 0 && idx < timeline.length) {
      const b = timeline[idx];
      b.requests += 1;
      if (ev.isError) b.errorCount += 1;
      else b.successCount += 1;
      b.tokens += ev.tokens;
      b.totalTokens += ev.tokens;
      b.inputTokens += ev.inputTokens;
      b.cacheReadTokens += ev.cacheReadTokens;
      b.costUsd += ev.costUsd;
    }
  }
  for (const b of timeline) b.costUsd = Number(b.costUsd.toFixed(4));

  let sparkline: SparklinePoint[];
  if (timeline.length >= 6 && timeline.length <= 36) {
    sparkline = timeline.map(b => ({ label: b.key, tsMs: b.tsMs, requests: b.requests, tokens: b.tokens, costUsd: b.costUsd }));
  } else {
    const sparkN = 24;
    const span = Math.max(3600_000, winEnd - winStart);
    sparkline = Array.from({ length: sparkN }, (_, i) => {
      const sMs = winStart + (i / sparkN) * span;
      const eMs = winStart + ((i + 1) / sparkN) * span;
      return { label: fmtBucketRange(sMs, eMs), tsMs: Math.round(sMs), requests: 0, tokens: 0, costUsd: 0 };
    });
    for (const ev of events) {
      const frac = Math.max(0, Math.min(0.999999, (ev.tsMs - winStart) / span));
      const si = Math.floor(frac * sparkN);
      sparkline[si].requests += 1;
      sparkline[si].tokens += ev.tokens;
      sparkline[si].costUsd += ev.costUsd;
    }
    for (const sp of sparkline) sp.costUsd = Number(sp.costUsd.toFixed(4));
  }

  const gridHeatmap = buildAdaptiveHeatmap({ bounds, winStart, winEnd, nowMs, events });
  return { timelineMode, timelineSubtitle, timeline, sparkline, gridHeatmap };
}

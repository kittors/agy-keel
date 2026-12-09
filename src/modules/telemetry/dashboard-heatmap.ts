import type { TimeBounds } from './sqlite.ts';
import { toDayKey } from './sqlite.ts';
import type { DashboardEventPoint } from './dashboard-views.ts';

export type HeatmapViewMode = 'day-hours' | 'week-hours' | 'month-calendar' | 'multi-week';

export interface HeatmapCell {
  label: string;
  subLabel?: string;
  dayNum?: string;
  startMs: number;
  endMs: number;
  tokens: number;
  requests: number;
  costUsd: number;
  isPad?: boolean;
  isFuture?: boolean;
  isToday?: boolean;
}

export interface AdaptiveGridHeatmap {
  mode: HeatmapViewMode;
  subtitle: string;
  cols: number;
  rows: number;
  rowLabels: string[];
  colLabels: string[];
  axisLabels: string[];
  cells: HeatmapCell[];
}

const WK_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
const WK_MON_FIRST = ['一', '二', '三', '四', '五', '六', '日'];
const pad2 = (n: number): string => String(n).padStart(2, '0');
const startOfDay = (ms: number): Date => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; };
const addDays = (d: Date, delta: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0, 0, 0, 0);
const startOfMonday = (d: Date): Date => addDays(d, -((d.getDay() + 6) % 7));
const fmtMd = (d: Date): string => `${d.getMonth() + 1}/${d.getDate()}`;
const fmtDayTitle = (d: Date): string => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} (周${WK_SHORT[d.getDay()]})`;

function aggregateEventsByDay(events: readonly DashboardEventPoint[]) {
  const map = new Map<string, { requests: number; tokens: number; costUsd: number }>();
  for (const ev of events) {
    const k = toDayKey(ev.tsMs);
    const cur = map.get(k) || { requests: 0, tokens: 0, costUsd: 0 };
    cur.requests += 1;
    cur.tokens += ev.tokens;
    cur.costUsd += ev.costUsd;
    map.set(k, cur);
  }
  return map;
}

export function buildAdaptiveHeatmap({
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
}): AdaptiveGridHeatmap {
  const todayStart = startOfDay(nowMs);
  const todayKey = toDayKey(nowMs);
  const range = bounds.range;
  const spanDays = Math.max(1, Math.ceil((winEnd - winStart) / 86400_000));

  const isDayMode = range === 'today' || range === '24h' || (range === 'custom' && winEnd - winStart <= 48 * 3600_000);
  const isWeekMode = range === 'week' || range === '7d' || (range === 'custom' && spanDays > 2 && spanDays <= 10);
  const isMonthMode = range === 'month' || range === '30d' || (range === 'custom' && spanDays > 10 && spanDays <= 45);

  if (isDayMode) {
    const startH = range === 'today'
      ? todayStart.getTime()
      : (() => {
          const d = new Date(range === '24h' ? nowMs : winEnd);
          d.setMinutes(0, 0, 0);
          return d.getTime() - 23 * 3600_000;
        })();
    const cells: HeatmapCell[] = Array.from({ length: 24 }, (_, i) => {
      const sMs = startH + i * 3600_000;
      const d = new Date(sMs);
      return {
        label: `${fmtMd(d)} ${pad2(d.getHours())}:00 - ${pad2((d.getHours() + 1) % 24)}:00`,
        dayNum: pad2(d.getHours()),
        startMs: sMs,
        endMs: sMs + 3600_000,
        tokens: 0,
        requests: 0,
        costUsd: 0,
        isFuture: sMs > nowMs
      };
    });
    for (const ev of events) {
      const idx = Math.floor((ev.tsMs - startH) / 3600_000);
      if (idx >= 0 && idx < 24) {
        cells[idx].requests += 1;
        cells[idx].tokens += ev.tokens;
        cells[idx].costUsd += ev.costUsd;
      }
    }
    for (const c of cells) c.costUsd = Number(c.costUsd.toFixed(4));
    return {
      mode: 'day-hours',
      subtitle: range === '24h' ? '近 24 小时 · 逐小时分布' : '今日 24 小时分布（每格 1 小时）',
      cols: 12,
      rows: 2,
      rowLabels: range === 'today' ? ['上午', '下午'] : ['前12h', '后12h'],
      colLabels: [],
      axisLabels: [cells[0].dayNum + ':00', cells[6].dayNum + ':00', cells[12].dayNum + ':00', cells[18].dayNum + ':00', cells[23].dayNum + ':00'],
      cells
    };
  }

  if (isWeekMode) {
    const firstDay = range === 'week'
      ? startOfMonday(todayStart)
      : (range === '7d' ? addDays(todayStart, -6) : startOfDay(winStart));
    const dayCount = range === 'week' || range === '7d' ? 7 : Math.min(10, Math.max(3, spanDays));
    const slotsPerDay = 12;
    const rowLabels: string[] = [];
    const cells: HeatmapCell[] = [];
    const originDayMs = firstDay.getTime();
    for (let r = 0; r < dayCount; r++) {
      const d = addDays(firstDay, r);
      rowLabels.push(`${fmtMd(d)} ${WK_SHORT[d.getDay()]}`);
      for (let c = 0; c < slotsPerDay; c++) {
        const sMs = d.getTime() + c * 2 * 3600_000;
        const endH = (c + 1) * 2;
        cells.push({
          label: `${fmtMd(d)} (周${WK_SHORT[d.getDay()]}) ${pad2(c * 2)}:00 - ${pad2(endH)}:00`,
          startMs: sMs,
          endMs: sMs + 2 * 3600_000,
          tokens: 0,
          requests: 0,
          costUsd: 0,
          isFuture: sMs > nowMs
        });
      }
    }
    for (const ev of events) {
      const dayIdx = Math.floor((ev.tsMs - originDayMs) / 86400_000);
      if (dayIdx < 0 || dayIdx >= dayCount) continue;
      const slot = Math.min(slotsPerDay - 1, Math.floor(new Date(ev.tsMs).getHours() / 2));
      const cell = cells[dayIdx * slotsPerDay + slot];
      if (cell) {
        cell.requests += 1;
        cell.tokens += ev.tokens;
        cell.costUsd += ev.costUsd;
      }
    }
    for (const c of cells) c.costUsd = Number(c.costUsd.toFixed(4));
    return {
      mode: 'week-hours',
      subtitle: range === 'week' ? '本周 7 天 · 时段分布（每格 2 小时）' : `近 ${dayCount} 天 · 时段分布（每格 2 小时）`,
      cols: slotsPerDay,
      rows: dayCount,
      rowLabels,
      colLabels: ['00:00', '06:00', '12:00', '18:00', '24:00'],
      axisLabels: ['00:00', '06:00', '12:00', '18:00', '24:00'],
      cells
    };
  }

  const dayAgg = aggregateEventsByDay(events);
  if (isMonthMode) {
    let rangeFirst: Date;
    let rangeLast: Date;
    let subtitle: string;
    if (range === 'month') {
      rangeFirst = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
      rangeLast = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 0);
      subtitle = `${todayStart.getFullYear()} 年 ${todayStart.getMonth() + 1} 月日历（每日汇总）`;
    } else if (range === '30d') {
      rangeFirst = addDays(todayStart, -29);
      rangeLast = todayStart;
      subtitle = '近 30 天日历（每日汇总）';
    } else {
      rangeFirst = startOfDay(winStart);
      rangeLast = startOfDay(winEnd);
      subtitle = `${fmtMd(rangeFirst)} - ${fmtMd(rangeLast)} 日历（每日汇总）`;
    }
    const gridStart = startOfMonday(rangeFirst);
    const gridEnd = addDays(startOfMonday(rangeLast), 6);
    const rows = Math.max(1, Math.ceil((Math.round((gridEnd.getTime() - gridStart.getTime()) / 86400_000) + 1) / 7));
    const rangeFirstMs = rangeFirst.getTime();
    const rangeLastMs = rangeLast.getTime();
    const firstActiveIdx = Math.round((rangeFirstMs - gridStart.getTime()) / 86400_000);
    const cells: HeatmapCell[] = [];
    for (let i = 0; i < rows * 7; i++) {
      const d = addDays(gridStart, i);
      const ms = d.getTime();
      const k = toDayKey(ms);
      const isPad = ms < rangeFirstMs || ms > rangeLastMs;
      const isFuture = !isPad && ms > todayStart.getTime();
      const stat = isPad ? null : dayAgg.get(k);
      const showMonthPrefix = !isPad && (d.getDate() === 1 || (range !== 'month' && i === firstActiveIdx));
      cells.push({
        label: fmtDayTitle(d),
        dayNum: isPad ? '' : (showMonthPrefix ? `${d.getMonth() + 1}/${d.getDate()}` : String(d.getDate())),
        startMs: ms,
        endMs: ms + 86400_000,
        tokens: stat ? stat.tokens : 0,
        requests: stat ? stat.requests : 0,
        costUsd: stat ? Number(stat.costUsd.toFixed(4)) : 0,
        isPad,
        isFuture,
        isToday: k === todayKey
      });
    }
    return {
      mode: 'month-calendar',
      subtitle,
      cols: 7,
      rows,
      rowLabels: [],
      colLabels: WK_MON_FIRST,
      axisLabels: WK_MON_FIRST,
      cells
    };
  }

  const firstDay = startOfDay(winStart);
  const lastDay = startOfDay(winEnd);
  const gridEnd = addDays(startOfMonday(lastDay), 6);
  const rawWeeks = Math.ceil((gridEnd.getTime() - startOfMonday(firstDay).getTime() + 86400_000) / (7 * 86400_000));
  const cols = Math.max(12, Math.min(53, rawWeeks));
  const gridStart = addDays(gridEnd, -(cols * 7 - 1));
  const cells: HeatmapCell[] = [];
  for (let i = 0; i < cols * 7; i++) {
    const d = addDays(gridStart, i);
    const ms = d.getTime();
    const k = toDayKey(ms);
    const stat = dayAgg.get(k);
    cells.push({
      label: fmtDayTitle(d),
      startMs: ms,
      endMs: ms + 86400_000,
      tokens: stat ? stat.tokens : 0,
      requests: stat ? stat.requests : 0,
      costUsd: stat ? Number(stat.costUsd.toFixed(4)) : 0,
      isFuture: ms > todayStart.getTime(),
      isToday: k === todayKey
    });
  }
  const axisLabels = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const d = addDays(gridStart, Math.min(cols * 7 - 1, Math.floor(f * (cols * 7 - 1))));
    return `${d.getMonth() + 1}/${d.getDate()}`;
  });
  return {
    mode: 'multi-week',
    subtitle: `近 ${cols} 周 · 每日汇总`,
    cols,
    rows: 7,
    rowLabels: WK_MON_FIRST,
    colLabels: [],
    axisLabels,
    cells
  };
}

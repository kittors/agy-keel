import type { TimeBounds } from './sqlite.ts';
import { toDayKey } from './sqlite.ts';
import type { DashboardEventPoint } from './dashboard-views.ts';

export type HeatmapViewMode = 'day-10m' | 'week-hourly' | 'month-3h' | 'year-daily';

export interface HeatmapCell {
  label: string;
  startMs: number;
  endMs: number;
  tokens: number;
  requests: number;
  costUsd: number;
  isFuture?: boolean;
  isToday?: boolean;
}

export interface AdaptiveGridHeatmap {
  mode: HeatmapViewMode;
  subtitle: string;
  cols: number;
  rows: number;
  flow: 'row' | 'col';
  rowLabels: string[];
  axisLabels: string[];
  cells: HeatmapCell[];
}

const WK_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n: number): string => String(n).padStart(2, '0');
const startOfDay = (ms: number): Date => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; };
const addDays = (d: Date, delta: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0, 0, 0, 0);
const startOfMonday = (d: Date): Date => addDays(d, -((d.getDay() + 6) % 7));
const fmtMd = (d: Date): string => `${d.getMonth() + 1}/${d.getDate()}`;
const fmtMdPad = (d: Date): string => `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
const fmtDayTitle = (d: Date): string => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} (周${WK_SHORT[d.getDay()]})`;

/**
 * 统一精致小方格点阵热力图（恒定高度 ~105~120px，零样式剧烈跳变、零宽屏巨型方格）：
 * - 今日 / 24h        -> 24 列 × 6 行（每格 10 分钟，横轴 24 小时）
 * - 本周 / 近 7 天     -> 24 列 × 7 行（每格 1 小时，纵轴 7 天）
 * - 本月 / 近 30 天    -> 30~31 列 × 8 行（每格 3 小时，横轴整月每日不裁切）
 * - 全部 / 超长范围    -> 53 列 × 7 行（经典 GitHub 年度每日点阵，每格 1 天）
 */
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
    const cols = 24;
    const rows = 6; // 每小时 6 段，每格 10 分钟
    const startH = range === 'today'
      ? todayStart.getTime()
      : (() => {
          const d = new Date(range === '24h' ? nowMs : winEnd);
          d.setMinutes(0, 0, 0);
          return d.getTime() - 23 * 3600_000;
        })();
    // 按列优先（每列 6 行 = 该小时的 :00 ~ :50）
    const cells: HeatmapCell[] = [];
    for (let c = 0; c < cols; c++) {
      const hStart = startH + c * 3600_000;
      const hd = new Date(hStart);
      for (let r = 0; r < rows; r++) {
        const sMs = hStart + r * 600_000;
        const eMs = sMs + 600_000;
        const m1 = r * 10;
        const m2 = m1 + 10;
        const endStr = m2 === 60 ? `${pad2((hd.getHours() + 1) % 24)}:00` : `${pad2(hd.getHours())}:${pad2(m2)}`;
        cells.push({
          label: `${fmtMd(hd)} ${pad2(hd.getHours())}:${pad2(m1)} - ${endStr}`,
          startMs: sMs,
          endMs: eMs,
          tokens: 0,
          requests: 0,
          costUsd: 0,
          isFuture: sMs > nowMs,
          isToday: sMs <= nowMs && nowMs < eMs
        });
      }
    }
    for (const ev of events) {
      const diffMs = ev.tsMs - startH;
      if (diffMs < 0 || diffMs >= cols * 3600_000) continue;
      const c = Math.floor(diffMs / 3600_000);
      const r = Math.min(rows - 1, Math.floor((diffMs % 3600_000) / 600_000));
      const cell = cells[c * rows + r];
      if (cell) {
        cell.requests += 1;
        cell.tokens += ev.tokens;
        cell.costUsd += ev.costUsd;
      }
    }
    for (const c of cells) c.costUsd = Number(c.costUsd.toFixed(4));
    const axisIdx = [0, 6, 12, 18, 23];
    const axisLabels = axisIdx.map(i => `${pad2(new Date(startH + i * 3600_000).getHours())}:00`);
    return {
      mode: 'day-10m',
      subtitle: range === '24h' ? '近 24 小时 · 每格 10 分钟' : '今日 24 小时 · 每格 10 分钟',
      cols,
      rows,
      flow: 'col',
      rowLabels: [':00', '', '', ':30', '', ':50'],
      axisLabels,
      cells
    };
  }

  if (isWeekMode) {
    const firstDay = range === 'week'
      ? startOfMonday(todayStart)
      : (range === '7d' ? addDays(todayStart, -6) : startOfDay(winStart));
    const rows = range === 'week' || range === '7d' ? 7 : Math.min(10, Math.max(3, spanDays));
    const cols = 24; // 每格 1 小时
    const rowLabels: string[] = [];
    const cells: HeatmapCell[] = [];
    const originDayMs = firstDay.getTime();
    // 按行优先（每行 1 天，24 列 = 00:00 ~ 23:00）
    for (let r = 0; r < rows; r++) {
      const d = addDays(firstDay, r);
      rowLabels.push(`${fmtMd(d)} ${WK_SHORT[d.getDay()]}`);
      const isToday = toDayKey(d.getTime()) === todayKey;
      for (let c = 0; c < cols; c++) {
        const sMs = d.getTime() + c * 3600_000;
        const eMs = sMs + 3600_000;
        cells.push({
          label: `${fmtMd(d)} (周${WK_SHORT[d.getDay()]}) ${pad2(c)}:00 - ${pad2((c + 1) % 24)}:00`,
          startMs: sMs,
          endMs: eMs,
          tokens: 0,
          requests: 0,
          costUsd: 0,
          isFuture: sMs > nowMs,
          isToday: isToday && c === new Date(nowMs).getHours()
        });
      }
    }
    for (const ev of events) {
      const dayIdx = Math.floor((ev.tsMs - originDayMs) / 86400_000);
      if (dayIdx < 0 || dayIdx >= rows) continue;
      const hr = new Date(ev.tsMs).getHours();
      const cell = cells[dayIdx * cols + hr];
      if (cell) {
        cell.requests += 1;
        cell.tokens += ev.tokens;
        cell.costUsd += ev.costUsd;
      }
    }
    for (const c of cells) c.costUsd = Number(c.costUsd.toFixed(4));
    return {
      mode: 'week-hourly',
      subtitle: range === 'week' ? '本周 7 天 · 每格 1 小时' : `近 ${rows} 天 · 每格 1 小时`,
      cols,
      rows,
      flow: 'row',
      rowLabels,
      axisLabels: ['00:00', '06:00', '12:00', '18:00', '23:00'],
      cells
    };
  }

  if (isMonthMode) {
    let firstDay: Date;
    let cols: number;
    let subtitle: string;
    if (range === 'month') {
      firstDay = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
      const lastDay = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 0);
      cols = lastDay.getDate();
      subtitle = `${todayStart.getFullYear()} 年 ${todayStart.getMonth() + 1} 月 · 每日 8 时段（每格 3 小时）`;
    } else if (range === '30d') {
      firstDay = addDays(todayStart, -29);
      cols = 30;
      subtitle = '近 30 天 · 每日 8 时段（每格 3 小时）';
    } else {
      firstDay = startOfDay(winStart);
      cols = Math.min(45, Math.max(11, Math.round((startOfDay(winEnd).getTime() - firstDay.getTime()) / 86400_000) + 1));
      subtitle = `${fmtMd(firstDay)} - ${fmtMd(addDays(firstDay, cols - 1))} · 每格 3 小时`;
    }
    const rows = 8; // 8 个 3 小时时段：00-03 .. 21-24
    const originDayMs = firstDay.getTime();
    const cells: HeatmapCell[] = [];
    // 按列优先（每列 1 天，每行 3 小时）
    for (let c = 0; c < cols; c++) {
      const d = addDays(firstDay, c);
      const isToday = toDayKey(d.getTime()) === todayKey;
      const curSlot = Math.floor(new Date(nowMs).getHours() / 3);
      for (let r = 0; r < rows; r++) {
        const sMs = d.getTime() + r * 3 * 3600_000;
        const eMs = sMs + 3 * 3600_000;
        const h1 = r * 3;
        const h2 = (r + 1) * 3;
        cells.push({
          label: `${fmtMd(d)} (周${WK_SHORT[d.getDay()]}) ${pad2(h1)}:00 - ${pad2(h2)}:00`,
          startMs: sMs,
          endMs: eMs,
          tokens: 0,
          requests: 0,
          costUsd: 0,
          isFuture: sMs > nowMs,
          isToday: isToday && r === curSlot
        });
      }
    }
    for (const ev of events) {
      const dayIdx = Math.floor((ev.tsMs - originDayMs) / 86400_000);
      if (dayIdx < 0 || dayIdx >= cols) continue;
      const slot = Math.min(rows - 1, Math.floor(new Date(ev.tsMs).getHours() / 3));
      const cell = cells[dayIdx * rows + slot];
      if (cell) {
        cell.requests += 1;
        cell.tokens += ev.tokens;
        cell.costUsd += ev.costUsd;
      }
    }
    for (const c of cells) c.costUsd = Number(c.costUsd.toFixed(4));
    const axisLabels = [0, 0.25, 0.5, 0.75, 1].map(f => fmtMdPad(addDays(firstDay, Math.round(f * (cols - 1)))));
    return {
      mode: 'month-3h',
      subtitle,
      cols,
      rows,
      flow: 'col',
      rowLabels: ['00h', '', '06h', '', '12h', '', '18h', ''],
      axisLabels,
      cells
    };
  }

  // 全部 / 超长自定义（> 45 天）：恒定经典 53 周 × 7 天年度点阵，永不缩成少列巨型砖块
  const cols = 53;
  const rows = 7;
  const anchorLast = bounds.hasUpperBound ? startOfDay(winEnd) : todayStart;
  const gridEnd = addDays(startOfMonday(anchorLast), 6);
  const gridStart = addDays(gridEnd, -(cols * rows - 1));

  const dayAgg = new Map<string, { requests: number; tokens: number; costUsd: number }>();
  for (const ev of events) {
    const k = toDayKey(ev.tsMs);
    const cur = dayAgg.get(k) || { requests: 0, tokens: 0, costUsd: 0 };
    cur.requests += 1;
    cur.tokens += ev.tokens;
    cur.costUsd += ev.costUsd;
    dayAgg.set(k, cur);
  }

  const cells: HeatmapCell[] = [];
  for (let i = 0; i < cols * rows; i++) {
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
  const axisLabels = [0, 0.2, 0.4, 0.6, 0.8, 1].map(f => {
    const d = addDays(gridStart, Math.min(cols * rows - 1, Math.round(f * (cols * rows - 1))));
    return `${d.getMonth() + 1}月`;
  });
  return {
    mode: 'year-daily',
    subtitle: '近 53 周 · 每日汇总',
    cols,
    rows,
    flow: 'col',
    rowLabels: ['一', '', '三', '', '五', '', '日'],
    axisLabels,
    cells
  };
}

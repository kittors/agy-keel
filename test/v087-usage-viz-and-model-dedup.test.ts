import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildAdaptiveDashboardViews } from '../src/modules/telemetry/dashboard-views.ts';
import { queryRequests } from '../src/modules/telemetry/query-requests.ts';
import { openTelemetryDb, rangeCutoffMs, resolveTimeBounds, toDayKey } from '../src/modules/telemetry/sqlite.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('buildAdaptiveDashboardViews switches heatmap layout and timeline granularity across day, week, month, and all ranges', () => {
  const nowMs = new Date(2026, 11, 9, 15, 30, 0).getTime(); // 2026-12-09 (Wed) 15:30
  const events = [
    { tsMs: new Date(2026, 11, 9, 10, 15, 0).getTime(), tokens: 120_000, inputTokens: 20_000, cacheReadTokens: 90_000, outputTokens: 10_000, costUsd: 0.45, isError: false },
    { tsMs: new Date(2026, 11, 8, 21, 10, 0).getTime(), tokens: 300_000, inputTokens: 40_000, cacheReadTokens: 240_000, outputTokens: 20_000, costUsd: 1.12, isError: true },
    { tsMs: new Date(2026, 11, 1, 9, 0, 0).getTime(), tokens: 200_000, inputTokens: 30_000, cacheReadTokens: 150_000, outputTokens: 20_000, costUsd: 0.8, isError: false },
    { tsMs: new Date(2026, 8, 15, 11, 0, 0).getTime(), tokens: 90_000, inputTokens: 10_000, cacheReadTokens: 70_000, outputTokens: 10_000, costUsd: 0.3, isError: false }
  ];

  // 1. 今日 -> 24 列 × 6 行（每格 10 分钟）+ 按小时趋势 + 带标签 sparkline
  const todayBounds = resolveTimeBounds('today', null, null, nowMs);
  const vToday = buildAdaptiveDashboardViews({ bounds: todayBounds, winStart: todayBounds.startMs, winEnd: nowMs, nowMs, events });
  assert.equal(vToday.timelineMode, 'hourly');
  assert.equal(vToday.timeline.length, 24);
  assert.equal(vToday.gridHeatmap.mode, 'day-10m');
  assert.equal(vToday.gridHeatmap.cols, 24);
  assert.equal(vToday.gridHeatmap.rows, 6);
  assert.equal(vToday.gridHeatmap.cells.length, 144);
  assert.equal(vToday.gridHeatmap.cells[10 * 6 + 1].requests, 1, '10:15 event should land in hour 10 slot 1 (10:10-10:20)');
  assert.ok(vToday.sparkline.every(sp => typeof sp.label === 'string' && sp.label.length > 0));

  // 2. 本周（周三 12/9）-> 周一起点，趋势仅画周一至周三（3天，不把未来几天画成暴跌 0）+ 热力图 24 列 × 7 行
  const weekBounds = resolveTimeBounds('week', null, null, nowMs);
  assert.equal(new Date(rangeCutoffMs('week', nowMs)).getDay(), 1, 'week range must start on Monday');
  const vWeek = buildAdaptiveDashboardViews({ bounds: weekBounds, winStart: weekBounds.startMs, winEnd: nowMs, nowMs, events });
  assert.equal(vWeek.timelineMode, 'daily');
  assert.equal(vWeek.timeline.length, 3);
  assert.equal(vWeek.gridHeatmap.mode, 'week-hourly');
  assert.equal(vWeek.gridHeatmap.rows, 7);
  assert.equal(vWeek.gridHeatmap.cols, 24);
  assert.equal(vWeek.gridHeatmap.cells.length, 168);

  // 3. 本月 -> 31 列 × 8 行（每日 8 个 3 小时段，不裁掉月初 12/1）+ 12/1..12/9 9日趋势
  const monthBounds = resolveTimeBounds('month', null, null, nowMs);
  const vMonth = buildAdaptiveDashboardViews({ bounds: monthBounds, winStart: monthBounds.startMs, winEnd: nowMs, nowMs, events });
  assert.equal(vMonth.timelineMode, 'daily');
  assert.equal(vMonth.timeline.length, 9);
  assert.equal(vMonth.gridHeatmap.mode, 'month-3h');
  assert.equal(vMonth.gridHeatmap.cols, 31);
  assert.equal(vMonth.gridHeatmap.rows, 8);
  assert.equal(vMonth.gridHeatmap.cells.length, 248);
  assert.equal(vMonth.gridHeatmap.cells[0 * 8 + 3].requests, 1, 'Dec 1 09:00 event must land in day 0 slot 3 (09:00-12:00)');
  assert.equal(vMonth.gridHeatmap.cells[8 * 8 + 3].requests, 1, 'Dec 9 10:15 event must land in day 8 slot 3');

  // 4. 全部 -> 恒定经典 53 列 × 7 行年度贡献图，不因数据少缩成 12 列大砖块
  const allBounds = resolveTimeBounds('all', null, null, nowMs);
  const vAll = buildAdaptiveDashboardViews({ bounds: allBounds, winStart: events[3].tsMs, winEnd: nowMs, nowMs, events });
  assert.equal(vAll.timelineMode, 'weekly');
  assert.equal(vAll.gridHeatmap.mode, 'year-daily');
  assert.equal(vAll.gridHeatmap.cols, 53);
  assert.equal(vAll.gridHeatmap.rows, 7);
  assert.equal(vAll.gridHeatmap.cells.length, 371);
});

test('queryRequests deduplicates model dropdown by canonical name and filters across all raw tiers and CLI prefixes', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'keel-v087-req-'));
  try {
    const db = openTelemetryDb(join(tmp, 'usage.sqlite'));
    assert.ok(db, 'node:sqlite should be available');
    const now = Date.now();
    const day = toDayKey(now);
    const ins = db.prepare(`
      INSERT INTO requests (id, conversation_id, source, idx, ts_ms, day, model, role, account_email, error_msg, retries, input_tokens, cache_read_tokens, output_tokens, thinking_tokens, cost_usd, cache_drop, sig, is_duplicate)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'chat', 'a@test.com', '', 0, 1000, 2000, 500, 0, 0.05, 0, ?, 0)
    `);
    const rows: Array<[string, string, string]> = [
      ['r1', 'desktop', 'Gemini 4 Neon (High)'],
      ['r2', 'desktop', 'Gemini 4 Neon (Medium)'],
      ['r3', 'desktop', 'Gemini 4 Neon (Low)'],
      ['r4', 'cli', 'agy-cli/gemini-4-neon'],
      ['r5', 'desktop', 'Gemini 3.8 Flash'],
      ['r6', 'desktop', 'Gemini 4 Carbon (High)']
    ];
    rows.forEach(([id, source, model], i) => ins.run(id, 'conv-1', source, i, now - i * 1000, day, model, `sig-${id}`));

    const ctx = {
      ensureOpen: () => db,
      refreshAccountDirIfNeeded: () => ({ metaMap: new Map(), timeline: [] }),
      getLastSyncMs: () => now
    } as never;

    const allRes = queryRequests(ctx, { range: 'all' });
    assert.deepEqual(allRes.models, ['Gemini 3.8 Flash', 'Gemini 4 Carbon', 'Gemini 4 Neon']);

    const neonRes = queryRequests(ctx, { range: 'all', model: 'Gemini 4 Neon' });
    assert.equal(neonRes.total, 4, 'selecting canonical Gemini 4 Neon should match all tiers and agy-cli prefix');
    db.close();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('aux-panel ships interactive KPI sparklines, Plan B trend/heatmap switcher, week filter, and clean shortModel', () => {
  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.8.7', initialTab: 'usage' });
  assert.ok(html.includes('id="usage-viz-seg"'));
  assert.ok(html.includes('data-viz-m="trend"'));
  assert.ok(html.includes('data-viz-m="heatmap"'));
  assert.ok(html.includes('["week", "本周"]'));
  assert.ok(html.includes('bindSparklineInteractions'));
  assert.ok(html.includes('class="keel-spark-box"'));
  assert.ok(html.includes('renderUsageTrendInto'));
  assert.ok(html.includes('renderUsageHeatmapInto'));
  assert.ok(html.includes('class="keel-ut-dots-ring"'), 'trend points must use non-scaling-stroke zero-length SVG paths to stay circular and subpixel-aligned');
  assert.ok(html.includes('class="keel-axis-x is-pct"'), 'trend X-axis ticks must align by exact data percentage');
  assert.ok(!html.includes('<circle cx="\' + p.x'), 'must not render circles inside preserveAspectRatio="none" SVG');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => new Function(m[1]));
  }
});

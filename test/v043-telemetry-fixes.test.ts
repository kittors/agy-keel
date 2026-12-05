import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore } from '../src/core/config.ts';
import { computeConcurrencyMetrics } from '../src/modules/telemetry/concurrency.ts';
import { estimateQuotaCapacity } from '../src/modules/telemetry/quota-estimator.ts';
import { recordQuotaSampleBatch } from '../src/modules/telemetry/quota-recorder.ts';
import { openTelemetryDb } from '../src/modules/telemetry/sqlite.ts';
import { createTelemetryStore } from '../src/modules/telemetry/store.ts';
import { listCandidateDbFiles } from '../src/modules/telemetry/sync.ts';
import { startKeelMicrokernel } from '../sidecars/keel/main.ts';

test('listCandidateDbFiles ranks active WAL-writing session DBs first even when main .db mtime is stale', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-wal-rank-'));
  try {
    const convDir = join(dir, 'conversations');
    const cliDir = join(dir, 'cli-conversations');
    mkdirSync(convDir, { recursive: true });
    mkdirSync(cliDir, { recursive: true });

    const nowSec = Math.floor(Date.now() / 1000);
    // 创建 15 个主 .db 较新（10 分钟前）但未写 WAL 的普通会话库
    for (let i = 0; i < 15; i++) {
      const p = join(convDir, `idle-${String(i).padStart(2, '0')}.db`);
      writeFileSync(p, 'idle');
      const ts = nowSec - 600 - i * 10;
      utimesSync(p, ts, ts);
    }

    // 创建 1 个主 .db 停留在 3 小时前未 checkpoint，但 .db-wal 刚刚更新的活跃会话
    const activeDb = join(convDir, 'active-wal-session.db');
    const activeWal = `${activeDb}-wal`;
    writeFileSync(activeDb, 'old-main-db');
    writeFileSync(activeWal, 'fresh-wal-frames');
    utimesSync(activeDb, nowSec - 10_800, nowSec - 10_800);
    utimesSync(activeWal, nowSec, nowSec);

    const ranked = listCandidateDbFiles(convDir, cliDir);
    assert.equal(ranked.length, 16);
    assert.equal(ranked[0].full, activeDb, 'active WAL session must rank #1 ahead of top-12 incremental scan cutoff');
    assert.ok(ranked[0].mtimeMs >= (nowSec - 2) * 1000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('liveRunningCount elevates realtime activeNow & peakConcurrency1m and isolates per-account filter', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-live-conc-'));
  try {
    mkdirSync(join(dir, 'keel'), { recursive: true });
    writeFileSync(
      join(dir, 'keel', 'account-timeline.json'),
      JSON.stringify([{ email: 'active@example.com', sinceMs: Date.now() - 3600_000 }])
    );

    const dbPath = join(dir, 'keel', 'usage.sqlite');
    const rawDb = openTelemetryDb(dbPath);
    assert.ok(rawDb);
    const emptyRes = computeConcurrencyMetrics(
      rawDb,
      Date.now(),
      { sql: '1=1', params: [] },
      { sql: '1=1', params: [] },
      3
    );
    assert.equal(emptyRes.activeNow, 3);
    assert.equal(emptyRes.peakConcurrency1m, 3);
    assert.equal(emptyRes.peakConcurrency, 3);
    rawDb.close();

    const store = createTelemetryStore({
      usageDbPath: dbPath,
      conversationsDir: join(dir, 'conversations'),
      cliConversationsDir: join(dir, 'cli-conversations'),
      appDataDir: dir
    });
    const dashAll = store.getDashboard({ range: '24h', account: 'all', liveRunningCount: 3 }) as {
      realtime: { activeNow: number; peakConcurrency1m: number };
    };
    assert.equal(dashAll.realtime.activeNow, 3);
    assert.equal(dashAll.realtime.peakConcurrency1m, 3);

    const dashActive = store.getDashboard({ range: '24h', account: 'active@example.com', liveRunningCount: 3 }) as {
      realtime: { activeNow: number; peakConcurrency1m: number };
    };
    assert.equal(dashActive.realtime.activeNow, 3);

    const dashOther = store.getDashboard({ range: '24h', account: 'other@example.com', liveRunningCount: 3 }) as {
      realtime: { activeNow: number; peakConcurrency1m: number };
    };
    assert.equal(dashOther.realtime.activeNow, 0, 'non-active account filter must not inherit active account running sessions');
    await store.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('recordQuotaSampleBatch preserves earliest epoch anchor when compacting beyond 48 checkpoints', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-cp-compact-'));
  try {
    const baseMs = 1_796_400_000_000;
    const resetMs = baseMs + 7 * 86400_000;
    let latestMap = new Map();

    for (let i = 0; i < 60; i++) {
      latestMap = recordQuotaSampleBatch(
        dir,
        'anchor@example.com',
        [{
          bucketId: 'gemini-weekly',
          groupName: 'Gemini',
          window: 'weekly',
          fraction: Number((1 - i * 0.01).toFixed(4)),
          resetTimeMs: resetMs,
          observedTokens: i * 45_000_000,
          observedCost: i * 18,
          observedRequests: i * 100
        }],
        false,
        baseMs + i * 5 * 60_000
      );
    }

    const entry = latestMap.get('anchor@example.com::gemini-weekly');
    assert.ok(entry);
    const cps = entry.checkpoints || [];
    assert.equal(cps.length, 48);
    assert.equal(cps[0].tsMs, baseMs, 'earliest anchor of active epoch must never be evicted');
    assert.equal(cps[0].fraction, 1);
    assert.equal(cps[cps.length - 1].tsMs, baseMs + 59 * 5 * 60_000, 'latest checkpoint must be preserved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('quota estimator fixes missing display after mid-cycle switch and prevents 40% high-cache tail inflation while still correcting missing prefixes', () => {
  // 1) 复现 yuan364299311 场景：周期内合法切号 + 尾段 48 点跨度仅 2.27%，已耗 63.58% / 2.95B / $1185.27
  const estYuan = estimateQuotaCapacity({
    windowKind: 'weekly',
    sampleEntry: {
      id: 'yuan@example.com::gemini-weekly',
      epochId: 2,
      checkpoints: [
        { epochId: 2, fraction: 0.3869, observedTokens: 2_820_000_000, observedCost: 1135, observedRequests: 11_700 },
        { epochId: 2, fraction: 0.3750, observedTokens: 2_890_000_000, observedCost: 1162, observedRequests: 11_920 },
        { epochId: 2, fraction: 0.3642, observedTokens: 2_950_000_000, observedCost: 1185.27, observedRequests: 12_100 }
      ]
    },
    curFrac: 0.3642,
    curTok: 2_950_000_000,
    curCost: 1185.27,
    curReqs: 12_100,
    hasAccountSwitchInWindow: true
  });
  assert.equal(estYuan.estStatus, 'ready');
  assert.equal(estYuan.estMethod, 'linear_clean');
  assert.ok(estYuan.estCapTokens && Math.abs(estYuan.estCapTokens - 4_639_823_844) < 5_000_000);
  assert.ok(estYuan.estCapCostUsd && Math.abs(estYuan.estCapCostUsd - 1864.22) < 1);

  // 2) 复现 agirosimoxi108 场景：尾段高缓存 7.15% 跨度隐含 6.03B，但本周期从头记录完整（56.81% / 2.46B / $989.36）
  const estAgir = estimateQuotaCapacity({
    windowKind: 'weekly',
    sampleEntry: {
      id: 'agir@example.com::gemini-weekly',
      epochId: 1,
      checkpoints: [
        { epochId: 1, fraction: 0.5034, observedTokens: 2_030_000_000, observedCost: 816, observedRequests: 7900 },
        { epochId: 1, fraction: 0.4800, observedTokens: 2_171_000_000, observedCost: 873, observedRequests: 8400 },
        { epochId: 1, fraction: 0.4560, observedTokens: 2_316_000_000, observedCost: 931, observedRequests: 8880 },
        { epochId: 1, fraction: 0.4319, observedTokens: 2_460_000_000, observedCost: 989.36, observedRequests: 9335 }
      ]
    },
    curFrac: 0.4319,
    curTok: 2_460_000_000,
    curCost: 989.36,
    curReqs: 9335
  });
  assert.equal(estAgir.estStatus, 'ready');
  assert.equal(estAgir.estMethod, 'linear_clean');
  assert.ok(estAgir.estCapTokens && Math.abs(estAgir.estCapTokens - 4_330_223_552) < 5_000_000, 'must not inflate to 6.03B');
  assert.ok(estAgir.estCapCostUsd && Math.abs(estAgir.estCapCostUsd - 1741.52) < 1);

  // 3) 真正跨设备前段漏记（前 30% 在其他机器消耗，本机从 0.70 起测 observedTokens = 0）：必须仍用 segment_median 纠正
  const estCrossDevice = estimateQuotaCapacity({
    windowKind: 'weekly',
    sampleEntry: {
      id: 'cross@example.com::gemini-weekly',
      epochId: 1,
      checkpoints: [
        { epochId: 1, fraction: 0.70, observedTokens: 0, observedCost: 0, observedRequests: 0 },
        { epochId: 1, fraction: 0.65, observedTokens: 225_000_000, observedCost: 90, observedRequests: 400 },
        { epochId: 1, fraction: 0.60, observedTokens: 450_000_000, observedCost: 180, observedRequests: 800 },
        { epochId: 1, fraction: 0.55, observedTokens: 675_000_000, observedCost: 270, observedRequests: 1200 }
      ]
    },
    curFrac: 0.55,
    curTok: 675_000_000,
    curCost: 270,
    curReqs: 1200
  });
  assert.equal(estCrossDevice.estStatus, 'ready');
  assert.equal(estCrossDevice.estMethod, 'segment_median');
  assert.equal(estCrossDevice.estCapTokens, 4_500_000_000);
  assert.equal(estCrossDevice.estCapCostUsd, 1800);
});

test('force-refresh endpoints and UI scripts include live concurrency, refresh feedback, and remaining-quota tooltip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-v043-e2e-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
  configStore.save({
    modules: { memoryGuard: false, spotlight: false, telemetry: true, composerIndicators: true, workspaceUx: true, i18n: false }
  });
  const server = await startKeelMicrokernel({
    port: 0,
    authToken: 'tok-v043',
    enableCdpLoop: false,
    configStore
  });
  try {
    const usage = await fetch(`${server.baseUrl}/api/usage?range=24h&account=all&refresh=1`, {
      headers: { 'x-keel-token': 'tok-v043' }
    }).then(r => r.json()) as { available: boolean; lastSyncMs: number; realtime: { activeNow: number; peakConcurrency1m: number } };
    assert.equal(usage.available, true);
    assert.equal(typeof usage.lastSyncMs, 'number');
    assert.equal(typeof usage.realtime.activeNow, 'number');

    const html = await fetch(`${server.baseUrl}/`).then(r => r.text());
    assert.ok(html.includes('已同步最新实时数据'));
    assert.ok(html.includes('已刷新最新额度'));
    assert.ok(html.includes('pendingManualRefresh'));
    assert.ok(html.includes('当前在途并发 '));
    assert.ok(html.includes('预计剩余 '));
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

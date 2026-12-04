import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { estimateQuotaCapacity } from '../src/modules/telemetry/quota-estimator.ts';
import { computeAccountActiveIntervals, recordQuotaSampleBatch } from '../src/modules/telemetry/quota-recorder.ts';
import { openTelemetryDb } from '../src/modules/telemetry/sqlite.ts';
import { createTelemetryStore } from '../src/modules/telemetry/store.ts';
import { renderAuxClientQuotaScript } from '../src/ui/aux-panel/client-quota.ts';

interface SqliteMod {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...args: unknown[]): void;
      get(...args: unknown[]): Record<string, unknown> | undefined;
    };
    close(): void;
  };
}

const { DatabaseSync } = ((process as unknown as { getBuiltinModule?: (id: string) => SqliteMod }).getBuiltinModule?.('node:sqlite')
  || createRequire(import.meta.url)('node:sqlite')) as SqliteMod;

function encodeVarint(n: number | bigint): Buffer {
  let v = BigInt(n);
  const out: number[] = [];
  do {
    let b = Number(v & 127n);
    v >>= 7n;
    if (v > 0n) b |= 128;
    out.push(b);
  } while (v > 0n);
  return Buffer.from(out);
}

function encodeFieldVarint(field: number, val: number): Buffer {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(val)]);
}

function encodeFieldBytes(field: number, buf: Buffer | string): Buffer {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'utf8');
  return Buffer.concat([encodeVarint((field << 3) | 2), encodeVarint(b.length), b]);
}

function encodeTimestamp(ms: number): Buffer {
  const sec = Math.floor(ms / 1000);
  const nanos = Math.round((ms - sec * 1000) * 1e6);
  return Buffer.concat([encodeFieldVarint(1, sec), encodeFieldVarint(2, nanos)]);
}

function buildGenBlob(opts: {
  modelName: string;
  input: number;
  cacheRead: number;
  output: number;
  ttftMs: number;
  streamMs: number;
  stepIdx?: number;
}): Buffer {
  const usage = Buffer.concat([
    encodeFieldVarint(2, opts.input),
    encodeFieldVarint(3, opts.output),
    encodeFieldVarint(5, opts.cacheRead)
  ]);
  const chat = Buffer.concat([
    encodeFieldBytes(4, usage),
    encodeFieldBytes(11, encodeTimestamp(opts.ttftMs)),
    encodeFieldBytes(12, encodeTimestamp(opts.streamMs)),
    encodeFieldBytes(21, opts.modelName)
  ]);
  const parts = [encodeFieldBytes(1, chat)];
  if (typeof opts.stepIdx === 'number') parts.push(encodeFieldVarint(2, opts.stepIdx));
  return Buffer.concat(parts);
}

function buildStepMeta(tsMs: number): Buffer {
  return encodeFieldBytes(1, encodeTimestamp(tsMs));
}

function writeConvDb(
  dbPath: string,
  gens: Array<{ idx: number; data: Buffer }>,
  steps: Array<{ idx: number; tsMs: number }>
): void {
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB); CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);');
  for (const g of gens) db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(g.idx, g.data);
  for (const s of steps) db.prepare('INSERT INTO steps (idx, metadata) VALUES (?, ?)').run(s.idx, buildStepMeta(s.tsMs));
  db.close();
}

test('fork deduplication excludes duplicate copies globally while preserving cross-day requests and step timestamps', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-quota-dedup-'));
  const convDir = join(dir, 'conversations');
  const cliDir = join(dir, 'cli-conversations');
  mkdirSync(convDir, { recursive: true });
  mkdirSync(cliDir, { recursive: true });

  try {
    const now = Date.now();
    const tRecent = now - 30 * 60_000;
    const tOld = now - 5 * 86400_000;

    const genA = buildGenBlob({ modelName: 'Gemini 4 Carbon (High)', input: 10_000, cacheRead: 90_000, output: 2_000, ttftMs: 410, streamMs: 4200, stepIdx: 1 });
    const genB = buildGenBlob({ modelName: 'Gemini 4 Carbon (High)', input: 8_000, cacheRead: 120_000, output: 1_500, ttftMs: 380, streamMs: 3600, stepIdx: 2 });

    // 原始会话 + Fork 拷贝（完全相同的 idx、时间戳和 token）
    writeConvDb(join(convDir, 'conv-orig.db'), [{ idx: 0, data: genA }, { idx: 1, data: genB }], [{ idx: 1, tsMs: tRecent }, { idx: 2, tsMs: tRecent + 20_000 }]);
    writeConvDb(join(convDir, 'conv-fork.db'), [{ idx: 0, data: genA }, { idx: 1, data: genB }], [{ idx: 1, tsMs: tRecent }, { idx: 2, tsMs: tRecent + 20_000 }]);

    // 5 天前的旧会话：即使不含 stepIdx 且文件 mtime 被刷新到现在，仍应读取 steps 真实时间戳且不被误判为重复
    const genStale = buildGenBlob({ modelName: 'Gemini 4 Carbon (High)', input: 10_000, cacheRead: 90_000, output: 2_000, ttftMs: 410, streamMs: 4200 });
    const stalePath = join(convDir, 'conv-stale-mtime.db');
    writeConvDb(stalePath, [{ idx: 0, data: genStale }], [{ idx: 0, tsMs: tOld }]);
    utimesSync(stalePath, new Date(now), new Date(now));

    const store = createTelemetryStore({
      usageDbPath: join(dir, 'usage.sqlite'),
      conversationsDir: convDir,
      cliConversationsDir: cliDir,
      appDataDir: dir
    });
    store.syncAll({ nowMs: now });

    // 全站 7d：仅统计 2 条去重后的最近请求 + 1 条 5 天前请求 = 3 条（Fork 的 2 条重复不计费）
    const dash7d = store.getDashboard({ range: '7d', nowMs: now }) as { totals: { requests: number; totalTokens: number } };
    assert.equal(dash7d.totals.requests, 3);
    assert.equal(dash7d.totals.totalTokens, (102_000 + 129_500) + 102_000);

    // 端到端 getQuotaDashboard 验证：5h 窗口排除 Fork 重复与 5 天前 mtime 穿越脏数据，并持久化三件套
    const qDash = store.getQuotaDashboard({
      available: true,
      email: 'alice@example.com',
      name: 'Alice',
      userTier: { name: 'Google AI Ultra' },
      groups: [{
        displayName: 'Gemini',
        buckets: [
          { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.70, resetTimeMs: now + 6 * 86400_000 },
          { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.96, resetTimeMs: now + 4 * 3600_000 }
        ]
      }],
      fetchedAt: now
    }) as {
      groups: Array<{
        key: string;
        weekly: { observedRequests: number; observedTokens: number; estStatus: string };
        fiveH: { observedRequests: number; observedTokens: number; estStatus: string; estCapTokens: number | null };
      }>;
    };
    const gGem = qDash.groups.find(g => g.key === 'gemini');
    assert.ok(gGem);
    assert.equal(gGem.fiveH.observedRequests, 2);
    assert.equal(gGem.fiveH.observedTokens, 102_000 + 129_500);
    assert.equal(gGem.fiveH.estStatus, 'collecting');
    assert.equal(gGem.fiveH.estCapTokens, null);
    assert.ok(existsSync(join(dir, 'keel', 'accounts.json')));
    assert.ok(existsSync(join(dir, 'keel', 'account-timeline.json')));
    assert.ok(existsSync(join(dir, 'keel', 'quota-samples.json')));

    // 24h 窗口：5 天前被刷新 mtime 的旧库不会穿越进近 24 小时
    const dash24h = store.getDashboard({ range: '24h', nowMs: now }) as { totals: { requests: number } };
    assert.equal(dash24h.totals.requests, 2);

    // 全局请求分页排除 Fork 重复，但按单会话查看 conv-fork 仍保留记录
    assert.equal(store.queryRequests({ range: '7d' }).total, 3);
    assert.equal(store.queryRequests({ range: '7d', conversationId: 'conv-fork' }).total, 2);

    await store.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mid-cycle quota rebound invalidates old estimate and recovers cleanly via segment median', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-quota-rebound-'));
  try {
    const email = 'user@example.com';
    const bucketId = 'gemini-weekly';
    const baseMs = 1_796_300_000_000;
    const resetMs = baseMs + 5 * 86400_000;

    // 阶段 1：重置前单调消耗 0.80 -> 0.72 -> 0.64（每 8% 约 40M，原满额 500M）
    recordQuotaSampleBatch(dir, email, [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.80, resetTimeMs: resetMs, observedTokens: 100_000_000, observedCost: 40, observedRequests: 20 }], false, baseMs);
    recordQuotaSampleBatch(dir, email, [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.72, resetTimeMs: resetMs, observedTokens: 140_000_000, observedCost: 56, observedRequests: 28 }], false, baseMs + 300_000);
    recordQuotaSampleBatch(dir, email, [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.64, resetTimeMs: resetMs, observedTokens: 180_000_000, observedCost: 72, observedRequests: 36 }], false, baseMs + 600_000);

    // 阶段 1.5：模拟服务端正常 +0.55% 缓存抖动（0.64 -> 0.6455），绝不能误判为重置
    const jitterMap = recordQuotaSampleBatch(
      dir,
      email,
      [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.6455, resetTimeMs: resetMs, observedTokens: 180_500_000, observedCost: 72.2, observedRequests: 37 }],
      false,
      baseMs + 750_000
    );
    const afterJitter = jitterMap.get(`${email}::${bucketId}`);
    assert.ok(afterJitter);
    assert.equal(afterJitter.reboundAtMs, null);
    assert.equal(afterJitter.epochId, 1);

    // 阶段 2：真正的大幅官方补偿/提前重置（+30%：从 64.55% 回升到 95%）
    const afterReboundMap = recordQuotaSampleBatch(
      dir,
      email,
      [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.95, resetTimeMs: resetMs, observedTokens: 180_500_000, observedCost: 72.2, observedRequests: 37 }],
      false,
      baseMs + 900_000
    );
    const sampleAfterRebound = afterReboundMap.get(`${email}::${bucketId}`);
    assert.ok(sampleAfterRebound);
    assert.equal(sampleAfterRebound.reboundAtMs, baseMs + 900_000);
    assert.equal(sampleAfterRebound.epochId, 2);
    const reboundCp = sampleAfterRebound.checkpoints?.[sampleAfterRebound.checkpoints.length - 1];
    assert.equal(reboundCp?.event, 'quota_rebound');
    assert.equal(reboundCp?.observedTokens, 180_500_000);

    // 重置刚发生时（即使旧 epoch 有 2 段），静默隐藏不稳定满额估算
    const estDuringReset = estimateQuotaCapacity({
      windowKind: 'weekly',
      sampleEntry: sampleAfterRebound,
      curFrac: 0.95,
      curTok: 180_500_000,
      curCost: 72.2,
      curReqs: 37,
      hasMidCycleReset: true
    });
    assert.equal(estDuringReset.estStatus, 'reset_resampling');
    assert.equal(estDuringReset.estCapTokens, null);
    assert.equal(estDuringReset.resetDetected, true);

    // 阶段 3：重置后继续累加真实已耗，产生 2 个新纪元干净段（+15M/5次、+18M/6次，新真实满额 300M）
    recordQuotaSampleBatch(dir, email, [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.90, resetTimeMs: resetMs, observedTokens: 195_500_000, observedCost: 78.2, observedRequests: 42 }], false, baseMs + 1_200_000);
    const recoveredMap = recordQuotaSampleBatch(dir, email, [{ bucketId, groupName: 'Gemini', window: 'weekly', fraction: 0.84, resetTimeMs: resetMs, observedTokens: 213_500_000, observedCost: 85.4, observedRequests: 48 }], false, baseMs + 1_500_000);
    const estRecovered = estimateQuotaCapacity({
      windowKind: 'weekly',
      sampleEntry: recoveredMap.get(`${email}::${bucketId}`),
      curFrac: 0.84,
      curTok: 213_500_000,
      curCost: 85.4,
      curReqs: 48,
      hasMidCycleReset: true
    });
    assert.equal(estRecovered.estStatus, 'ready');
    assert.equal(estRecovered.estMethod, 'segment_median');
    assert.equal(estRecovered.cleanSegments, 2);
    assert.equal(estRecovered.estCapTokens, 300_000_000);
    assert.equal(estRecovered.estCapCostUsd, 120);
    assert.ok(existsSync(join(dir, 'keel', 'quota-samples.json')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('low-sample 5h window hides noisy linear estimate and weighted median rejects outlier segments', () => {
  // 复现用户截图中的 5h 窗口（仅耗 4.3% / 25.51M）：应返回 collecting 并隐藏满额估算
  const estLow = estimateQuotaCapacity({
    windowKind: '5h',
    sampleEntry: null,
    curFrac: 0.957,
    curTok: 25_510_000,
    curCost: 8.54,
    curReqs: 10
  });
  assert.equal(estLow.estStatus, 'collecting');
  assert.equal(estLow.estCapTokens, null);
  assert.equal(estLow.estCapCostUsd, null);

  // 4 个段里混入 1 个 5x 异常离群段（2000M vs 400M），加权中位数应剔除离群段保持精确 400M
  const estOutlier = estimateQuotaCapacity({
    windowKind: 'weekly',
    sampleEntry: {
      id: 'u@example.com::gemini-weekly',
      epochId: 1,
      checkpoints: [
        { epochId: 1, fraction: 0.90, observedTokens: 0, observedCost: 0, observedRequests: 0 },
        { epochId: 1, fraction: 0.85, observedTokens: 20_000_000, observedCost: 8, observedRequests: 5 },
        { epochId: 1, fraction: 0.80, observedTokens: 40_000_000, observedCost: 16, observedRequests: 10 },
        { epochId: 1, fraction: 0.78, observedTokens: 80_000_000, observedCost: 32, observedRequests: 14 },
        { epochId: 1, fraction: 0.73, observedTokens: 100_000_000, observedCost: 40, observedRequests: 19 }
      ]
    },
    curFrac: 0.73,
    curTok: 100_000_000,
    curCost: 40,
    curReqs: 19
  });
  assert.equal(estOutlier.estStatus, 'ready');
  assert.equal(estOutlier.estMethod, 'segment_median');
  assert.equal(estOutlier.cleanSegments, 3);
  assert.equal(estOutlier.estCapTokens, 400_000_000);
});

test('account timeline isolates intervals, tolerates cycle-edge switch, migrates v3 DB losslessly, and renders A1 UI copy', () => {
  const start = 1_796_284_500_000;
  const end = start + 24 * 3600_000;

  // 场景 A：账号 B 在周期起点后 49 秒切入开启新周期，不应被误判为中途切号
  const edgeRes = computeAccountActiveIntervals(
    [{ email: 'a@example.com', sinceMs: start - 86400_000 }, { email: 'b@example.com', sinceMs: start + 49_000 }],
    'b@example.com',
    start,
    end
  );
  assert.equal(edgeRes.switchedInWindow, false);
  assert.equal(edgeRes.intervals.length, 1);
  assert.equal(edgeRes.intervals[0].startMs, start + 49_000);

  // 场景 B：账号在周期进行了 2 小时后切号，必须标记 switchedInWindow = true
  const midRes = computeAccountActiveIntervals(
    [{ email: 'a@example.com', sinceMs: start - 3600_000 }, { email: 'b@example.com', sinceMs: start + 2 * 3600_000 }],
    'b@example.com',
    start,
    end
  );
  assert.equal(midRes.switchedInWindow, true);
  assert.equal(midRes.intervals[0].startMs, start + 2 * 3600_000);

  // 场景 C：验证 v3 -> v4 无损迁移：自动去重且保留已有 account_email
  const dir = mkdtempSync(join(tmpdir(), 'keel-v3-mig-'));
  try {
    const dbPath = join(dir, 'usage.sqlite');
    const v3 = new DatabaseSync(dbPath);
    v3.exec(`
      CREATE TABLE file_cursors (file_path TEXT PRIMARY KEY, source TEXT, conversation_id TEXT, stamp TEXT, last_idx INTEGER, updated_at INTEGER);
      CREATE TABLE requests (
        id TEXT PRIMARY KEY, conversation_id TEXT, source TEXT, idx INTEGER, ts_ms INTEGER, day TEXT, model TEXT, role TEXT,
        account_email TEXT DEFAULT '', error_msg TEXT DEFAULT '', retries INTEGER DEFAULT 0,
        input_tokens INTEGER DEFAULT 0, cache_read_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, thinking_tokens INTEGER DEFAULT 0,
        ttft_ms INTEGER, streaming_ms INTEGER, tps REAL, cost_usd REAL, cache_drop INTEGER DEFAULT 0
      );
      INSERT INTO requests VALUES ('d:c1:0','c1','desktop',0,1796300000000,'2026-12-04','Gemini 4','planner','b@example.com','',0,1000,9000,500,0,300,2000,250,0.01,0);
      INSERT INTO requests VALUES ('d:c2:0','c2','desktop',0,1796300000000,'2026-12-04','Gemini 4','planner','b@example.com','',0,1000,9000,500,0,300,2000,250,0.01,0);
      PRAGMA user_version = 3;
    `);
    v3.close();

    const upgraded = openTelemetryDb(dbPath);
    assert.ok(upgraded);
    const ver = Number(upgraded.prepare('PRAGMA user_version').get()?.user_version);
    assert.equal(ver, 5);
    const dupCnt = Number(upgraded.prepare('SELECT COUNT(*) AS c FROM requests WHERE is_duplicate = 1').get()?.c);
    assert.equal(dupCnt, 1);
    const acct = String(upgraded.prepare("SELECT account_email FROM requests WHERE id = 'd:c1:0'").get()?.account_email || '');
    assert.equal(acct, 'b@example.com');
    upgraded.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // 场景 D：验证服务端短间隔阶梯脉冲（80 秒内跳变）不会被切为异常低估微段
  const t0 = 1_796_361_600_000;
  const pulseEst = estimateQuotaCapacity({
    windowKind: '5h',
    sampleEntry: {
      id: 'u@example.com::gemini-5h',
      epochId: 1,
      checkpoints: [
        { tsMs: t0, epochId: 1, fraction: 0.933, observedTokens: 64_000_000, observedCost: 20, observedRequests: 190 },
        { tsMs: t0 + 80_000, epochId: 1, fraction: 0.926, observedTokens: 66_000_000, observedCost: 21, observedRequests: 200 },
        { tsMs: t0 + 160_000, epochId: 1, fraction: 0.919, observedTokens: 68_000_000, observedCost: 22, observedRequests: 210 }
      ]
    },
    curFrac: 0.919,
    curTok: 68_000_000,
    curCost: 22,
    curReqs: 210
  });
  assert.equal(pulseEst.cleanSegments, 0);
  assert.notEqual(pulseEst.estMethod, 'segment_median');

  // 场景 E：验证前端仅展示干净客观数据，绝不输出令人迷惑的重置/采样状态文案
  const uiScript = renderAuxClientQuotaScript();
  assert.equal(uiScript.includes('检测到额度重置'), false);
  assert.equal(uiScript.includes('采样估算中'), false);
  assert.ok(uiScript.includes('估算满额 '));
});

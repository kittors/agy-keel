import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decodeGenerationRow, estimateUsageCostUsd } from '../lib/modules/telemetry/decoder.mjs';
import { createTelemetryStore } from '../lib/modules/telemetry/store.mjs';

const { DatabaseSync } = process.getBuiltinModule?.('node:sqlite')
  || createRequire(import.meta.url)('node:sqlite');

function encodeVarint(n) {
  let v = BigInt(n);
  const out = [];
  do {
    let b = Number(v & 127n);
    v >>= 7n;
    if (v > 0n) b |= 128;
    out.push(b);
  } while (v > 0n);
  return Buffer.from(out);
}

function encodeFieldVarint(field, val) {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(val)]);
}

function encodeFieldBytes(field, buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'utf8');
  return Buffer.concat([encodeVarint((field << 3) | 2), encodeVarint(b.length), b]);
}

function encodeDuration(ms) {
  const sec = Math.floor(ms / 1000);
  const nanos = Math.round((ms - sec * 1000) * 1e6);
  return Buffer.concat([encodeFieldVarint(1, sec), encodeFieldVarint(2, nanos)]);
}

function buildGenBlob({ modelName, input, cacheRead, output, ttftMs, streamMs, tsMs }) {
  const usage = Buffer.concat([
    encodeFieldVarint(2, input),
    encodeFieldVarint(3, output),
    encodeFieldVarint(5, cacheRead)
  ]);
  const chat = Buffer.concat([
    encodeFieldBytes(4, usage),
    encodeFieldBytes(11, encodeDuration(ttftMs)),
    encodeFieldBytes(12, encodeDuration(streamMs)),
    encodeFieldBytes(21, modelName)
  ]);
  return Buffer.concat([
    encodeFieldBytes(1, chat),
    encodeFieldBytes(4, encodeDuration(tsMs))
  ]);
}

test('zero-copy protobuf decoder and incremental SQLite telemetry store aggregate accurately', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-telem-'));
  const convDir = join(dir, 'conversations');
  const cliDir = join(dir, 'cli-conversations');
  mkdirSync(convDir, { recursive: true });
  mkdirSync(cliDir, { recursive: true });

  try {
    const now = Date.now();
    const row1 = buildGenBlob({
      modelName: 'Gemini 4 Carbon (High)',
      input: 2000,
      cacheRead: 38000,
      output: 1000,
      ttftMs: 420,
      streamMs: 5000,
      tsMs: now - 60_000
    });
    const decoded = decodeGenerationRow(row1);
    assert.equal(decoded.modelName, 'Gemini 4 Carbon (High)');
    assert.equal(decoded.cacheReadTokens, 38000);
    assert.equal(decoded.tps, 200);
    assert.ok(estimateUsageCostUsd({ model: decoded.modelName, inputTokens: 2000, cacheReadTokens: 38000, outputTokens: 1000 }) > 0);

    // 真实 Antigravity DB 字段 4 为任意非 Timestamp 字节，decoder 必须安全跳过而不抛 Unsupported wire type
    const rawWithOpaqueField4 = Buffer.concat([
      encodeFieldBytes(1, Buffer.concat([
        encodeFieldBytes(4, Buffer.concat([encodeFieldVarint(2, 1000), encodeFieldVarint(3, 500), encodeFieldVarint(5, 9000)])),
        encodeFieldBytes(11, encodeDuration(300)),
        encodeFieldBytes(12, encodeDuration(2500)),
        encodeFieldBytes(21, 'Gemini 4 Neon (XHigh)')
      ])),
      encodeFieldBytes(4, Buffer.from('opaque-non-proto-payload-string-xyz', 'utf8'))
    ]);
    const decodedOpaque = decodeGenerationRow(rawWithOpaqueField4);
    assert.equal(decodedOpaque.modelName, 'Gemini 4 Neon (XHigh)');
    assert.equal(decodedOpaque.tps, 200);

    // 制造一条 2 分钟内异常掉缓存的请求
    const row2 = buildGenBlob({
      modelName: 'Gemini 4 Carbon (High)',
      input: 42000,
      cacheRead: 500,
      output: 800,
      ttftMs: 900,
      streamMs: 4000,
      tsMs: now - 10_000
    });

    const convDbPath = join(convDir, 'conv-abc-123.db');
    const srcDb = new DatabaseSync(convDbPath);
    srcDb.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
    srcDb.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(0, row1);
    srcDb.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(1, row2);
    srcDb.close();

    // 另建一个 3 天前的历史会话库，用于严格验证 24h 与 custom 双边闭区间过滤
    const oldTs = now - 3 * 86400_000;
    const oldDbPath = join(convDir, 'conv-old-999.db');
    const oldDb = new DatabaseSync(oldDbPath);
    oldDb.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
    oldDb.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(0, row1);
    oldDb.close();
    const oldDate = new Date(oldTs);
    utimesSync(oldDbPath, oldDate, oldDate);

    const store = createTelemetryStore({
      usageDbPath: join(dir, 'usage.sqlite'),
      conversationsDir: convDir,
      cliConversationsDir: cliDir,
      appDataDir: dir
    });

    const sync1 = store.syncAll({ nowMs: now });
    assert.equal(sync1.inserted, 3);

    // 再次同步未变动文件应跳过（0 新增）
    const sync2 = store.syncAll({ nowMs: now + 1000 });
    assert.equal(sync2.inserted, 0);

    const dash = store.getDashboard({ range: '7d', nowMs: now });
    assert.equal(dash.totals.requests, 3);
    assert.equal(dash.totals.cacheDrops, 1);
    assert.equal(dash.byModel.length, 1);
    assert.ok(dash.heatmap.length >= 1);

    const dropReqs = store.queryRequests({ onlyCacheDrop: true });
    assert.equal(dropReqs.total, 1);
    assert.equal(dropReqs.items[0].idx, 1);

    // 24h 窗口：只包含今天的 2 条，自动排除 3 天前的历史会话
    const dash24h = store.getDashboard({ range: '24h', nowMs: now });
    assert.equal(dash24h.range, '24h');
    assert.equal(dash24h.totals.requests, 2);

    // 自定义闭区间：仅锁定 3 天前那天，排除今天的新记录
    const dashCustom = store.getDashboard({ range: 'custom', fromMs: oldTs - 3600_000, toMs: oldTs + 3600_000, nowMs: now });
    assert.equal(dashCustom.range, 'custom');
    assert.equal(dashCustom.totals.requests, 1);
    const reqsCustom = store.queryRequests({ range: 'custom', fromMs: oldTs - 3600_000, toMs: oldTs + 3600_000 });
    assert.equal(reqsCustom.total, 1);
    assert.equal(reqsCustom.items[0].conversation_id, 'conv-old-999');

    await store.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

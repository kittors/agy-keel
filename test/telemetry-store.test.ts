import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decodeGenerationRow, estimateUsageCostUsd } from '../src/modules/telemetry/decoder.ts';
import { createTelemetryStore } from '../src/modules/telemetry/store.ts';

interface SqliteMod {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): { run(...args: unknown[]): void };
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

function encodeDuration(ms: number): Buffer {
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
  tsMs: number;
}): Buffer {
  const usage = Buffer.concat([
    encodeFieldVarint(2, opts.input),
    encodeFieldVarint(3, opts.output),
    encodeFieldVarint(5, opts.cacheRead)
  ]);
  const chat = Buffer.concat([
    encodeFieldBytes(4, usage),
    encodeFieldBytes(11, encodeDuration(opts.ttftMs)),
    encodeFieldBytes(12, encodeDuration(opts.streamMs)),
    encodeFieldBytes(21, opts.modelName)
  ]);
  return Buffer.concat([
    encodeFieldBytes(1, chat),
    encodeFieldBytes(4, encodeDuration(opts.tsMs))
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
    if (!decoded) throw new Error('expected decoded row');
    assert.equal(decoded.modelName, 'Gemini 4 Carbon (High)');
    assert.equal(decoded.cacheReadTokens, 38000);
    assert.equal(decoded.tps, 200);
    assert.ok((estimateUsageCostUsd({ model: decoded.modelName || '', inputTokens: 2000, cacheReadTokens: 38000, outputTokens: 1000 }) ?? 0) > 0);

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
    if (!decodedOpaque) throw new Error('expected decodedOpaque row');
    assert.equal(decodedOpaque.modelName, 'Gemini 4 Neon (XHigh)');
    assert.equal(decodedOpaque.tps, 200);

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

    const sync2 = store.syncAll({ nowMs: now + 1000 });
    assert.equal(sync2.inserted, 0);

    const dash = store.getDashboard({ range: '7d', nowMs: now }) as {
      totals: { requests: number; cacheDrops: number; ttftP50Ms: number | null; ttftP90Ms: number | null };
      byModel: unknown[];
      heatmap: unknown[];
    };
    assert.equal(dash.totals.requests, 3);
    assert.equal(dash.totals.cacheDrops, 1);
    assert.equal(dash.totals.ttftP50Ms, 420);
    assert.equal(dash.totals.ttftP90Ms, 900);
    assert.equal(dash.byModel.length, 1);
    assert.ok(dash.heatmap.length >= 1);

    const lightMap = store.getBatchLightSummaries(['conv-abc-123', 'conv-old-999', 'missing-id']);
    assert.equal(lightMap.size, 2);
    assert.equal(lightMap.get('conv-abc-123')?.source, 'sqlite');
    assert.equal(lightMap.get('conv-abc-123')?.requestCount, 2);
    assert.equal(lightMap.get('conv-abc-123')?.modelName, 'Gemini 4 Carbon (High)');
    assert.equal(lightMap.get('conv-old-999')?.requestCount, 1);
    // Repeated query with no DB writes reuses cached map instance (zero extra SQL)
    assert.equal(store.getBatchLightSummaries(['conv-abc-123', 'conv-old-999', 'missing-id']), lightMap);

    const dropReqs = store.queryRequests({ onlyCacheDrop: true });
    assert.equal(dropReqs.total, 1);
    assert.equal(dropReqs.items[0].idx, 1);

    const dash24h = store.getDashboard({ range: '24h', nowMs: now }) as { range: string; totals: { requests: number } };
    assert.equal(dash24h.range, '24h');
    assert.equal(dash24h.totals.requests, 2);

    const dashCustom = store.getDashboard({ range: 'custom', fromMs: oldTs - 3600_000, toMs: oldTs + 3600_000, nowMs: now }) as { range: string; totals: { requests: number } };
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

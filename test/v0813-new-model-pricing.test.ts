import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  KNOWN_MODEL_ENUMS,
  decodeGenerationRow
} from '../src/modules/telemetry/decoder.ts';
import {
  backfillMissingCosts,
  canonicalModelDisplayName,
  estimateUsageCostUsd,
  getModelContextWindow
} from '../src/modules/telemetry/pricing.ts';
import { openTelemetryDb } from '../src/modules/telemetry/sqlite.ts';
import { detectModelBrand } from '../src/ui/foundation/brands.ts';

function encodeVarint(n: number): number[] {
  const out: number[] = [];
  let v = BigInt(n);
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return out;
}

function encodeBytes(fieldNum: number, payload: Uint8Array | string): Uint8Array {
  const body = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const tag = encodeVarint((fieldNum << 3) | 2);
  const len = encodeVarint(body.length);
  return Uint8Array.from([...tag, ...len, ...body]);
}

function encodeVarField(fieldNum: number, value: number): Uint8Array {
  return Uint8Array.from([...encodeVarint((fieldNum << 3) | 0), ...encodeVarint(value)]);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

test('Gemini Helium and versionless element model names price accurately and merge cleanly', () => {
  // Gemini Helium ($1.50 / $0.075 / $7.50 per 1M, 1M context)
  for (const label of [
    'Gemini Helium (XHigh)',
    'Gemini 4 Helium (High)',
    'gemini-4-helium',
    'gemini-helium',
    'agy-cli/gemini-4-helium',
    'gemini-4-helium-s',
    'Orchestrator (Helium)'
  ]) {
    const cost = estimateUsageCostUsd({
      model: label,
      inputTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      outputTokens: 1_000_000
    });
    assert.equal(cost, 9.075, `Expected $9.075 for ${label}, got ${cost}`);
    assert.equal(getModelContextWindow(label), 1_000_000);
  }

  // 无版本号 Gemini 4 系列均回落到正确费率并合并 canonical 名称
  const neonCost = estimateUsageCostUsd({ model: 'Gemini Neon (XHigh)', inputTokens: 1_000_000, cacheReadTokens: 1_000_000, outputTokens: 1_000_000 });
  assert.equal(neonCost, 18.15);
  assert.equal(estimateUsageCostUsd({ model: 'gemini-4-neon-s', inputTokens: 1_000_000 }), 3);
  assert.equal(estimateUsageCostUsd({ model: 'Gemini Carbon (High)', inputTokens: 1_000_000 }), 4);
  assert.equal(estimateUsageCostUsd({ model: 'Gemini Argon (High)', inputTokens: 1_000_000 }), 4);
  assert.equal(estimateUsageCostUsd({ model: 'Gemini Hydrogen (High)', inputTokens: 1_000_000 }), 1.5);

  assert.equal(canonicalModelDisplayName('Gemini Neon (XHigh)'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('Gemini 4 Neon (XHigh)'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('gemini-4-neon-s'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('Gemini Helium (XHigh)'), 'Gemini Helium');
  assert.equal(canonicalModelDisplayName('gemini-4-helium'), 'Gemini Helium');
  assert.equal(canonicalModelDisplayName('Gemini Carbon (Medium)'), 'Gemini 4 Carbon');
  assert.equal(canonicalModelDisplayName('Gemini Hydrogen (High)'), 'Gemini 4 Hydrogen');
  assert.equal(KNOWN_MODEL_ENUMS.get(1559), 'Gemini Helium (XHigh)');
  assert.equal(detectModelBrand('Helium (XHigh)'), 'gemini');
});

test('decodeGenerationRow preserves rawModelSlug for future unknown display labels', () => {
  const usage = concatBytes([
    encodeVarField(2, 1000),
    encodeVarField(3, 200),
    encodeVarField(5, 9000)
  ]);
  const chat = concatBytes([
    encodeVarField(3, 1559),
    encodeBytes(4, usage),
    encodeBytes(19, 'gemini-4-helium'),
    encodeBytes(21, 'Future Codename Label (High)')
  ]);
  const row = decodeGenerationRow(encodeBytes(1, chat));
  assert.equal(row.modelName, 'Future Codename Label (High)');
  assert.equal(row.rawModelSlug, 'gemini-4-helium');
  assert.equal(estimateUsageCostUsd({ model: row.modelName, inputTokens: 1000 }), null);
  assert.equal(estimateUsageCostUsd({ model: row.rawModelSlug, inputTokens: 1_000_000 }), 1.5);
});

test('backfillMissingCosts populates null historical costs for newly priced models without touching zero-token or existing rows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-backfill-'));
  try {
    const db = openTelemetryDb(join(dir, 'usage.sqlite'));
    assert.ok(db);
    const ins = db.prepare(`
      INSERT INTO requests (
        id, conversation_id, source, idx, ts_ms, day, model, role,
        account_email, error_msg, retries, input_tokens, cache_read_tokens, output_tokens,
        thinking_tokens, ttft_ms, streaming_ms, tps, cost_usd, cache_drop, sig, is_duplicate
      ) VALUES (?, 'c1', 'desktop', ?, 1797750000000, '2026-12-20', ?, '', 'u@example.com', '', 0, ?, ?, ?, 0, 1000, 500, 100, ?, 0, ?, 0)
    `);
    ins.run('r1', 0, 'Gemini Helium (XHigh)', 10_000, 100_000, 2_000, null, 's1');
    ins.run('r2', 1, 'Gemini Neon (XHigh)', 10_000, 100_000, 2_000, null, 's2');
    ins.run('r3', 2, 'Gemini Helium (XHigh)', 0, 0, 0, null, 's3');
    ins.run('r4', 3, 'Gemini 4 Neon (XHigh)', 10_000, 0, 0, 9.99, 's4');

    const changed = backfillMissingCosts(db);
    assert.equal(changed, 2);

    const r1 = db.prepare("SELECT cost_usd FROM requests WHERE id = 'r1'").get() as { cost_usd: number };
    const r2 = db.prepare("SELECT cost_usd FROM requests WHERE id = 'r2'").get() as { cost_usd: number };
    const r3 = db.prepare("SELECT cost_usd FROM requests WHERE id = 'r3'").get() as { cost_usd: number | null };
    const r4 = db.prepare("SELECT cost_usd FROM requests WHERE id = 'r4'").get() as { cost_usd: number };

    // Helium: (10000*1.5 + 100000*0.075 + 2000*7.5)/1e6 = 0.0375
    assert.ok(Math.abs(r1.cost_usd - 0.0375) < 1e-9, `Expected 0.0375, got ${r1.cost_usd}`);
    // Neon: (10000*3 + 100000*0.15 + 2000*15)/1e6 = 0.075
    assert.ok(Math.abs(r2.cost_usd - 0.075) < 1e-9, `Expected 0.075, got ${r2.cost_usd}`);
    assert.equal(r3.cost_usd, null);
    assert.equal(r4.cost_usd, 9.99);

    // 幂等性：再次执行无多余写入
    assert.equal(backfillMissingCosts(db), 0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

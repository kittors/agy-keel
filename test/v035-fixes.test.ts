import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveDevToolsPortFile } from '../src/core/paths.ts';
import {
  clearLsQuotaCache,
  fetchLiveQuotaFromLanguageServer,
  normalizeLsQuotaPayload
} from '../src/modules/telemetry/ls-quota.ts';
import {
  aggregateCanonicalModelRows,
  canonicalModelDisplayName,
  classifyHealthCellState,
  estimateUsageCostUsd
} from '../src/modules/telemetry/pricing.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';

test('fetchLiveQuotaFromLanguageServer reads GetUserStatus + RetrieveUserQuotaSummary without CDP', async () => {
  clearLsQuotaCache();
  const server = createServer((req, res) => {
    if (req.headers['x-antigravity-csrf-token'] !== 'csrf-ok') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url?.endsWith('/GetUserStatus')) {
      res.end(JSON.stringify({
        userStatus: {
          email: 'winuser@example.com',
          name: 'Win User',
          userTier: { id: 'g1-pro-tier', name: 'Google AI Pro', description: 'Google AI Pro' }
        }
      }));
      return;
    }
    if (req.url?.endsWith('/RetrieveUserQuotaSummary')) {
      res.end(JSON.stringify({
        response: {
          groups: [
            {
              displayName: 'Gemini Models',
              buckets: [
                { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.72, resetTime: '2026-12-10T08:00:00Z' },
                { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.85, resetTime: '2026-12-04T15:00:00Z' }
              ]
            }
          ]
        }
      }));
      return;
    }
    res.end('{}');
  });

  const port = await new Promise<number>(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 0);
    });
  });

  try {
    const out = await fetchLiveQuotaFromLanguageServer({
      forceRefresh: true,
      lsAddress: `127.0.0.1:${port}`,
      csrfToken: 'csrf-ok'
    });
    assert.equal(out.available, true);
    assert.equal(out.source, 'live-ls');
    assert.equal(out.email, 'winuser@example.com');
    assert.equal(out.userTier?.name, 'Google AI Pro');
    assert.equal(out.groups?.length, 1);
    assert.equal(out.groups?.[0].buckets?.length, 2);
    assert.equal(out.groups?.[0].buckets?.[0].remainingFraction, 0.72);
    assert.ok(Number.isFinite(out.groups?.[0].buckets?.[0].resetTimeMs));

    const emptyRes = normalizeLsQuotaPayload({ userStatus: {} }, { response: { groups: [] } });
    assert.equal(emptyRes.available, false);
    assert.equal(emptyRes.reason, 'not_signed_in');
  } finally {
    clearLsQuotaCache();
    await new Promise<void>(done => server.close(() => done()));
  }
});

test('resolveDevToolsPortFile prioritizes platform support directory and picks existing file dynamically', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-win-cdp-'));
  const firstDir = join(dir, 'AppData', 'Roaming', 'Antigravity');
  const secondDir = join(dir, '.config', 'Antigravity');
  const prevCdp = process.env.ANTIGRAVITY_CDP_PORT_FILE;
  const prevAgy = process.env.AGY_BROWSER_ACTIVE_PORT_FILE;
  delete process.env.ANTIGRAVITY_CDP_PORT_FILE;
  delete process.env.AGY_BROWSER_ACTIVE_PORT_FILE;
  try {
    // 未创建时回落到首位（即当前平台优先目录，而非 macOS 硬编码路径）
    assert.equal(resolveDevToolsPortFile([firstDir, secondDir]), join(firstDir, 'DevToolsActivePort'));
    const altPort = join(dir, 'DevToolsActivePort');
    writeFileSync(altPort, '9333\n', 'utf8');
    assert.equal(resolveDevToolsPortFile([firstDir, dir]), altPort);
  } finally {
    if (prevCdp !== undefined) process.env.ANTIGRAVITY_CDP_PORT_FILE = prevCdp;
    if (prevAgy !== undefined) process.env.AGY_BROWSER_ACTIVE_PORT_FILE = prevAgy;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('canonicalModelDisplayName merges variants and agy-cli slugs, fixes pricing, and grades health cells cleanly', () => {
  assert.equal(canonicalModelDisplayName('Gemini 4 Neon (High)'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('Gemini 4 Neon (Extra High)'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('agy-cli/gemini-4-neon'), 'Gemini 4 Neon');
  assert.equal(canonicalModelDisplayName('agy-cli/claude-opus-5-5'), 'Claude Opus 5.5');

  // 回归：agy-cli/gemini-4-neon 过去无法匹配价格返回 null ($0.00)，修复后按 Gemini 4 Neon 正常计价
  const cliCost = estimateUsageCostUsd({ model: 'agy-cli/gemini-4-neon', inputTokens: 1_000_000 });
  assert.equal(cliCost, 3);

  const merged = aggregateCanonicalModelRows([
    { model: 'Gemini 4 Neon (Extra High)', requests: 100, successCount: 99, totalTokens: 2_000_000, inputTokens: 100_000, cacheReadTokens: 1_800_000, costUsd: 10, ttftSum: 5000, ttftCnt: 10, timedOut: 1000, timedMs: 10000 },
    { model: 'Gemini 4 Neon (High)', requests: 50, successCount: 50, totalTokens: 1_000_000, inputTokens: 50_000, cacheReadTokens: 900_000, costUsd: 5, ttftSum: 2500, ttftCnt: 5, timedOut: 500, timedMs: 5000 },
    { model: 'agy-cli/gemini-4-neon', requests: 2, successCount: 2, totalTokens: 27_500, inputTokens: 20_000, cacheReadTokens: 5_000, costUsd: 0.1, ttftSum: 0, ttftCnt: 0, timedOut: 0, timedMs: 0 }
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].model, 'Gemini 4 Neon');
  assert.equal(merged[0].requests, 152);
  assert.equal(merged[0].totalTokens, 3_027_500);

  // 回归：200 次中偶发 1 次错误 (99.5% 成功) 应为温和 warn，不再整格标红 err
  assert.equal(classifyHealthCellState(0, 0, 0), 'empty');
  assert.equal(classifyHealthCellState(200, 0, 0), 'ok');
  assert.equal(classifyHealthCellState(200, 1, 0), 'warn');
  assert.equal(classifyHealthCellState(200, 0, 2), 'drop');
  assert.equal(classifyHealthCellState(10, 2, 0), 'err');
  assert.equal(classifyHealthCellState(3, 2, 0), 'err');
});

test('i18n-settings and i18n-ext remote slices stay under 32 KB and cover Antigravity 2.38 General settings', () => {
  const settingsSlice = buildRemoteClientSlice('i18n-settings');
  const extSlice = buildRemoteClientSlice('i18n-ext');
  assert.ok(settingsSlice && settingsSlice.bytes > 2000 && settingsSlice.bytes < 32 * 1024, `i18n-settings bytes=${settingsSlice?.bytes}`);
  assert.ok(extSlice && extSlice.bytes > 1000 && extSlice.bytes < 32 * 1024, `i18n-ext bytes=${extSlice?.bytes}`);
  assert.doesNotThrow(() => new Function(settingsSlice.code));
  assert.doesNotThrow(() => new Function(extSlice.code));

  for (const key of [
    'Interface Layout',
    'Knowledge Work',
    'Software Engineering',
    'This computer',
    'Queued messages',
    'Send Immediately',
    'Voice mode',
    'Not set',
    'Configure agent execution, queued message delivery, and permissions.'
  ]) {
    assert.ok(settingsSlice.code.includes(key), `i18n-settings missing key: ${key}`);
  }
});

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportConfigBundle, normalizeConfig } from '../src/core/config.ts';
import { parseCodexRateLimitLines, readLocalCodexQuota } from '../src/modules/telemetry/codex-quota.ts';
import { buildClientInjectionBundle, buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { askBtwSideChat, extractRecentConversationContext } from '../src/modules/workspace/translator.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('Codex quota reader parses active primary/secondary windows and resets expired windows to 100%', () => {
  const now = 1_796_367_000_000;
  const futureSec = Math.floor((now + 3 * 3600_000) / 1000);
  const pastSec = Math.floor((now - 60_000) / 1000);

  const sample = [
    JSON.stringify({ type: 'session_meta', payload: { id: 'abc' } }),
    JSON.stringify({
      timestamp: new Date(now - 10_000).toISOString(),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        rate_limits: {
          plan_type: 'pro',
          primary: { used_percent: 23.4, window_minutes: 300, resets_at: futureSec },
          secondary: { used_percent: 61.5, window_minutes: 10080, resets_at: pastSec }
        }
      }
    })
  ].join('\n');

  const snap = parseCodexRateLimitLines(sample, now);
  assert.ok(snap && snap.available);
  assert.equal(snap.planType, 'pro');
  assert.equal(snap.fiveH?.remainingPct, 76.6);
  assert.equal(snap.fiveHourRemaining, 77);
  // secondary 窗口已过 resetTime，应自动归满 100%
  assert.equal(snap.weekly?.remainingPct, 100);
  assert.equal(snap.weeklyRemaining, 100);

  // 端到端目录扫描测试
  const dir = mkdtempSync(join(tmpdir(), 'keel-codex-'));
  try {
    const dayDir = join(dir, '2026', '12', '04');
    mkdirSync(dayDir, { recursive: true });
    writeFileSync(join(dayDir, 'rollout-1.jsonl'), sample + '\n', 'utf8');
    const diskSnap = readLocalCodexQuota(dir, now, true);
    assert.equal(diskSnap.available, true);
    assert.equal(diskSnap.fiveHourRemaining, 77);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('config export redacts aiApiKey and /btw extracts recent context cleanly without polluting main chat', async () => {
  const cfg = normalizeConfig({
    ux: { aiBaseUrl: 'http://127.0.0.1:11434/v1', aiModel: 'qwen2.5:7b', aiApiKey: 'sk-secret-value-123' }
  });
  assert.equal(cfg.ux.aiApiKey, 'sk-secret-value-123');
  const exported = exportConfigBundle(cfg, '0.3.0');
  assert.equal(exported.config.ux.aiApiKey, '', 'Exported config bundle must redact aiApiKey');

  const dir = mkdtempSync(join(tmpdir(), 'keel-btw-'));
  try {
    const cid = '22222222-3333-4444-8555-666666666666';
    const logDir = join(dir, cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript.jsonl'), [
      JSON.stringify({ type: 'USER_INPUT', content: '<USER_REQUEST> Refactor telemetry store </USER_REQUEST>' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Updated sqlite schema to v5 successfully.' })
    ].join('\n') + '\n', 'utf8');

    const ctxText = extractRecentConversationContext(cid, dir);
    assert.ok(ctxText.includes('Refactor telemetry store'));
    assert.ok(ctxText.includes('sqlite schema to v5'));

    const res = await askBtwSideChat({ question: 'Which schema version?', conversationId: cid, aiBaseUrl: '', brainDir: dir });
    assert.equal(res.ok, false);
    assert.equal(res.needConfig, true);
    assert.ok(res.contextSummary?.includes('v5'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Phase 4.1 remote slices compile cleanly, respect default-off thinkingTranslate, and appear in settings UI', () => {
  const defCfg = normalizeConfig({ modules: { workspaceUx: true } });
  assert.equal(defCfg.ux.thinkingTranslate, false);
  assert.equal(defCfg.ux.btwSideChat, true);
  assert.equal(defCfg.composer.codexQuotaRing, false);

  const defBundle = buildClientInjectionBundle({ config: defCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.equal(defBundle.remoteSlices.some(s => s.name === 'ux-translate'), false);
  assert.equal(defBundle.remoteSlices.some(s => s.name === 'ux-btw'), true);

  const onCfg = normalizeConfig({ modules: { workspaceUx: true }, ux: { thinkingTranslate: true } });
  const onBundle = buildClientInjectionBundle({ config: onCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.equal(onBundle.remoteSlices.some(s => s.name === 'ux-translate'), true);

  for (const name of ['ux-translate', 'ux-btw']) {
    const built = buildRemoteClientSlice(name);
    assert.ok(built && built.bytes > 200 && built.bytes < 32 * 1024);
    assert.doesNotThrow(() => new Function(built.code));
  }

  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.3.0', embedded: true });
  assert.ok(html.includes('思考过程与步骤摘要翻译'));
  assert.ok(html.includes('/btw 支线问答'));
  assert.ok(html.includes('本地 Codex 额度圆环'));
});

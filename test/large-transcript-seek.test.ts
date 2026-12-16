import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeConfig } from '../src/core/config.ts';
import { createSessionTracker } from '../src/modules/spotlight/session-tracker.ts';
import { locateLastUserTurn, readFirstPromptTitle } from '../src/modules/spotlight/transcript-seek.ts';
import { buildClientInjectionBundle, buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';

test('large transcript (>384 KB) with >512 KB active turn locates true turn start and count without 64h drift', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-large-seek-'));
  const prevLs = process.env.ANTIGRAVITY_LS_ADDRESS;
  delete process.env.ANTIGRAVITY_LS_ADDRESS;
  try {
    const cid = '11111111-2222-4333-8444-555555555555';
    const logDir = join(dir, 'brain', cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, 'transcript.jsonl');

    const now = Date.now();
    const oldTurn1Ms = now - 64 * 3600_000 - 41 * 60_000;
    const recentTurnMs = now - 12 * 60_000;
    const lines: string[] = [];

    // 第 1 轮（64 小时前）
    lines.push(JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      created_at: new Date(oldTurn1Ms).toISOString(),
      content: '<USER_REQUEST> First turn from 64 hours ago </USER_REQUEST>'
    }));
    lines.push(JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(oldTurn1Ms + 20_000).toISOString(),
      content: 'Done turn 1 with literal mention of "type":"USER_INPUT" inside assistant text'
    }));

    // 中间 10 轮历史记录，每轮填充约 20 KB
    const filler = 'x'.repeat(18_000);
    for (let t = 2; t <= 11; t++) {
      const ts = oldTurn1Ms + t * 3600_000;
      lines.push(JSON.stringify({
        step_index: t * 10,
        type: 'USER_INPUT',
        created_at: new Date(ts).toISOString(),
        content: `<USER_REQUEST> Turn ${t} request </USER_REQUEST>`
      }));
      lines.push(JSON.stringify({
        step_index: t * 10 + 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(ts + 30_000).toISOString(),
        content: `${filler} "type":"USER_INPUT"`
      }));
    }

    // 第 12 轮（12 分钟前开始，但单轮工具输出 > 512 KB，超过旧 256 KB 末尾截断窗口！）
    lines.push(JSON.stringify({
      step_index: 500,
      type: 'USER_INPUT',
      created_at: new Date(recentTurnMs).toISOString(),
      content: '<USER_REQUEST> Active turn 12 started 12m ago </USER_REQUEST>'
    }));
    // 紧跟一条中断噪声行，应被忽略而不覆盖真正轮次起点
    lines.push(JSON.stringify({
      step_index: 501,
      type: 'USER_INPUT',
      created_at: new Date(recentTurnMs + 10_000).toISOString(),
      content: 'Error: The stream was interrupted'
    }));
    const bigToolOutput = 'y'.repeat(140_000) + ' literal "type":"USER_INPUT" inside tool output';
    for (let k = 0; k < 4; k++) {
      lines.push(JSON.stringify({
        step_index: 502 + k * 2,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(recentTurnMs + (k + 1) * 60_000).toISOString(),
        tool_calls: [{ name: 'read_file', args: { Path: `/tmp/f${k}.ts` } }]
      }));
      lines.push(JSON.stringify({
        step_index: 503 + k * 2,
        type: 'GENERIC',
        status: 'DONE',
        created_at: new Date(recentTurnMs + (k + 1) * 60_000 + 2_000).toISOString(),
        content: bigToolOutput
      }));
    }
    lines.push(JSON.stringify({
      step_index: 520,
      type: 'PLANNER_RESPONSE',
      status: 'RUNNING',
      created_at: new Date(now - 5_000).toISOString(),
      tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }]
    }));

    const payload = lines.join('\n') + '\n';
    writeFileSync(logPath, payload, 'utf8');
    const size = Buffer.byteLength(payload, 'utf8');
    assert.ok(size > 700_000, `Expected > 700 KB test log, got ${size}`);

    // 1) 直接验证 transcript-seek 工具
    assert.equal(readFirstPromptTitle(logPath, size), 'First turn from 64 hours ago');
    const loc = locateLastUserTurn(logPath, size);
    assert.equal(loc.priorTurnCount, 11);
    assert.ok(size - loc.lastTurnOffset > 512_000, 'Last turn itself must span > 512 KB');

    // 2) 通过真实 createSessionTracker.snapshot 端到端验证计时绝不漂回 64 小时
    const tracker = createSessionTracker({ appDataDir: dir, maxSessions: 10 });
    const snap = await tracker.snapshot({ nowMs: now });
    const sess = snap.sessions.find(s => s.id === cid) as {
      title?: string;
      status?: string;
      elapsedSec?: number;
      turnCount?: number;
      lastTurnStartedAtMs?: number;
    } | undefined;
    assert.ok(sess, 'Session should appear in snapshot');
    assert.equal(sess.title, 'First turn from 64 hours ago');
    assert.equal(sess.status, 'running');
    assert.equal(sess.turnCount, 12);
    assert.ok(Math.abs((sess.lastTurnStartedAtMs || 0) - recentTurnMs) < 1000);
    assert.ok((sess.elapsedSec || 0) >= 715 && (sess.elapsedSec || 0) <= 725, `Expected ~720s (12m), got ${sess.elapsedSec}s`);
  } finally {
    if (prevLs !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevLs;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client bundle splits remote slices cleanly and unregisters cleanly when disabled', () => {
  const fullCfg = normalizeConfig({
    modules: { memoryGuard: true, spotlight: true, telemetry: true, composerIndicators: true, workspaceUx: true, i18n: true },
    language: 'zh-CN'
  });
  const fullBundle = buildClientInjectionBundle({ config: fullCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.deepEqual(fullBundle.activeSlices, ['spotlight', 'spotlight-filter', 'spotlight-dock', 'composer', 'ux', 'ux-file-menu', 'ux-input', 'ux-folder-drop', 'ux-session-actions', 'ux-btw', 'ux-overview-progress', 'ux-sidebar-quota', 'i18n', 'i18n-settings', 'i18n-ext']);
  assert.deepEqual(fullBundle.inlineSlices, ['spotlight', 'composer', 'i18n']);
  assert.deepEqual(fullBundle.remoteSlices.map(s => s.name), ['spotlight-filter', 'spotlight-dock', 'ux', 'ux-file-menu', 'ux-input', 'ux-folder-drop', 'ux-session-actions', 'ux-btw', 'ux-overview-progress', 'ux-sidebar-quota', 'i18n-settings', 'i18n-ext']);
  assert.ok(fullBundle.totalBytes < 158 * 1024, `Inline bundle should drop below 158 KB, got ${fullBundle.totalBytes}`);

  const uxSlice = buildRemoteClientSlice('ux');
  assert.ok(uxSlice && uxSlice.bytes > 500 && uxSlice.bytes < 32 * 1024);
  assert.doesNotThrow(() => new Function(uxSlice.code));
  assert.equal(buildRemoteClientSlice('non-existent'), null);

  const uxOffCfg = normalizeConfig({
    modules: { memoryGuard: true, spotlight: false, telemetry: true, composerIndicators: true, workspaceUx: false, i18n: false },
    language: 'zh-CN'
  });
  const uxOffBundle = buildClientInjectionBundle({ config: uxOffCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.equal(uxOffBundle.remoteSlices.length, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTranscriptText } from '../lib/modules/spotlight/session-tracker.mjs';

test('spotlight tracker parses active runs, deducts ask_question wait time, and ignores daemons', () => {
  const base = Date.parse('2026-12-03T10:00:00.000Z');
  const lines = [
    JSON.stringify({
      step_index: 1,
      type: 'USER_INPUT',
      created_at: new Date(base).toISOString(),
      content: '<USER_REQUEST>Build Keel microkernel</USER_REQUEST>'
    }),
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      created_at: new Date(base + 5000).toISOString(),
      model: 'Gemini 4 Carbon (High)',
      input_tokens: 1500,
      cache_read_tokens: 8500,
      output_tokens: 300,
      tool_calls: [
        { name: 'ask_question', args: {} },
        { name: 'run_command', args: { IsDaemon: true } }
      ]
    }),
    JSON.stringify({
      step_index: 3,
      type: 'GENERIC',
      created_at: new Date(base + 65_000).toISOString(),
      content: 'User answered'
    }),
    JSON.stringify({
      step_index: 4,
      type: 'GENERIC',
      status: 'RUNNING',
      created_at: new Date(base + 66_000).toISOString(),
      content: 'Background task started with ID: daemon-1'
    }),
    JSON.stringify({
      step_index: 5,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(base + 75_000).toISOString(),
      content: 'All done.'
    })
  ].join('\n');

  const res = parseTranscriptText(lines, { nowMs: base + 80_000 });
  assert.equal(res.status, 'completed');
  assert.equal(res.title, 'Build Keel microkernel');
  assert.equal(res.backgroundTasks, 0); // IsDaemon 任务不计入阻塞后台任务
  // 总跨度 75s，但中间 ask_question 等待了 60s，净执行时长应为 15s
  assert.equal(res.elapsedSec, 15);
  assert.equal(res.fallbackTokens.cacheReadTokens, 8500);
});

test('spotlight tracker marks pending ask_question as waiting', () => {
  const base = Date.parse('2026-12-03T10:00:00.000Z');
  const lines = [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(base).toISOString(), content: 'Need choice' }),
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      created_at: new Date(base + 8000).toISOString(),
      tool_calls: [{ name: 'ask_question', args: {} }]
    })
  ].join('\n');

  const res = parseTranscriptText(lines, { nowMs: base + 50_000 });
  assert.equal(res.status, 'waiting');
  assert.equal(res.waitingForInput, true);
  assert.equal(res.elapsedSec, 8);
});

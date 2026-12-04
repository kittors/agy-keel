import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { readConversationSummaryIndex } from '../src/core/conv-summary-index.ts';
import { createSessionTracker, parseTranscriptText } from '../src/modules/spotlight/session-tracker.ts';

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
  assert.equal(res.backgroundTasks, 0);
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

test('spotlight tracker recognizes Antigravity 2.0 background command lifecycle', () => {
  const base = Date.parse('2026-12-03T18:00:00.000Z');
  const startLines = [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(base).toISOString(), content: 'Run full CI' }),
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(base + 2000).toISOString(),
      tool_calls: [{ name: 'run_command', args: { CommandLine: 'make check-fast' } }]
    }),
    JSON.stringify({
      step_index: 3,
      type: 'GENERIC',
      status: 'RUNNING',
      created_at: new Date(base + 3000).toISOString(),
      content: 'Tool is running as a background task with task id: conv-99/task-3\nTask Description: make check-fast'
    }),
    JSON.stringify({
      step_index: 4,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(base + 5000).toISOString(),
      content: 'Waiting for CI pipeline to finish.'
    })
  ];

  const runningRes = parseTranscriptText(startLines.join('\n'), { nowMs: base + 30_000 });
  assert.equal(runningRes.status, 'running');
  assert.equal(runningRes.backgroundTasks, 1);
  assert.match(runningRes.stage, /make check-fast/);

  const doneLines = [
    ...startLines,
    JSON.stringify({
      step_index: 5,
      type: 'SYSTEM_MESSAGE',
      status: 'DONE',
      created_at: new Date(base + 60_000).toISOString(),
      content: '[Message] sender=conv-99/task-3 content=Task id "conv-99/task-3" finished with result: ok'
    })
  ];
  const doneRes = parseTranscriptText(doneLines.join('\n'), { nowMs: base + 70_000 });
  assert.equal(doneRes.backgroundTasks, 0);
  assert.equal(doneRes.status, 'completed');
});

test('spotlight tracker ignores fake background task strings inside read_file or completed command outputs', () => {
  const base = Date.parse('2026-12-04T02:00:00.000Z');
  const lines = [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(base).toISOString(), content: 'Inspect tests' }),
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(base + 1000).toISOString(),
      tool_calls: [
        { name: 'read_file', args: { Path: '/tmp/test.ts' } },
        { name: 'run_command', args: { CommandLine: 'node probe.mjs' } }
      ]
    }),
    JSON.stringify({
      step_index: 3,
      type: 'GENERIC',
      status: 'DONE',
      created_at: new Date(base + 2000).toISOString(),
      content: [
        'Created At: 2026-12-04T10:00:02+08:00',
        'Completed At: 2026-12-04T10:00:02+08:00',
        "38: content: 'Background task started with ID: daemon-1'",
        "91: content: 'Tool is running as a background task with task id: conv-99/task-3'",
        'const BG_TASK_STATUS_RUN_RE = /Task:\\s*([^\\s]+)\\nStatus:\\s*RUNNING/i;',
        'Task: fake-from-read\nStatus: RUNNING'
      ].join('\n')
    }),
    JSON.stringify({
      step_index: 4,
      type: 'GENERIC',
      status: 'DONE',
      created_at: new Date(base + 3000).toISOString(),
      content: [
        'Created At: 2026-12-04T10:00:03+08:00',
        'Completed At: 2026-12-04T10:00:04+08:00',
        'Tool is running as a background task with task id: other-conv/task-77'
      ].join('\n')
    }),
    JSON.stringify({
      step_index: 5,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(base + 5000).toISOString(),
      content: 'Inspection complete.'
    })
  ].join('\n');

  const res = parseTranscriptText(lines, { nowMs: base + 120_000, conversationId: 'self-conv-1' });
  assert.equal(res.backgroundTasks, 0);
  assert.equal(res.status, 'completed');
  assert.equal(res.elapsedSec, 5);
});

test('spotlight tracker drops phantom background tasks without log file and rejects cross-conversation task IDs', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'keel-bg-test-'));
  try {
    const convId = 'conv-main-0001';
    const tasksDir = join(tmp, 'brain', convId, '.system_generated', 'tasks');
    mkdirSync(tasksDir, { recursive: true });
    writeFileSync(join(tasksDir, 'task-live.log'), 'running...\n');

    const base = Date.parse('2026-12-04T03:00:00.000Z');
    const lines = [
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(base).toISOString(), content: 'Run commands' }),
      JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(base + 1000).toISOString(),
        tool_calls: [
          { name: 'run_command', args: { CommandLine: 'cmd1' } },
          { name: 'run_command', args: { CommandLine: 'cmd2' } },
          { name: 'run_command', args: { CommandLine: 'cmd3' } }
        ]
      }),
      JSON.stringify({
        step_index: 3,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: new Date(base + 2000).toISOString(),
        content: `Created At: 2026-12-04T11:00:02+08:00\nTool is running as a background task with task id: ${convId}/task-missing\nTask Description: missing`
      }),
      JSON.stringify({
        step_index: 4,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: new Date(base + 2100).toISOString(),
        content: 'Created At: 2026-12-04T11:00:02+08:00\nTool is running as a background task with task id: foreign-conv/task-live\nTask Description: foreign'
      }),
      JSON.stringify({
        step_index: 5,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: new Date(base + 2200).toISOString(),
        content: `Created At: 2026-12-04T11:00:02+08:00\nTool is running as a background task with task id: ${convId}/task-live\nTask Description: live`
      }),
      JSON.stringify({ step_index: 6, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: new Date(base + 3000).toISOString(), content: 'Waiting.' })
    ].join('\n');

    const res = parseTranscriptText(lines, { nowMs: base + 30_000, appDataDir: tmp, conversationId: convId });
    assert.equal(res.backgroundTasks, 1);
    assert.equal(res.status, 'running');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('session tracker excludes subagents from summary DB and parent invoke_subagent transcripts, and refreshes index immediately on DB change', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'keel-sub-test-'));
  try {
    const dbPath = join(tmp, 'conversation_summaries.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT,
        preview TEXT,
        workspace_uris TEXT,
        project_id TEXT,
        parent_conversation_id TEXT,
        status TEXT,
        last_modified_time TEXT
      );
      CREATE TABLE conversations_fts (conversation_id TEXT, project TEXT, workspace TEXT);
    `);
    const nowIso = new Date().toISOString();
    const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    ins.run('main-conv-1111', 'Main Session', '', '[]', '', '', 'CASCADE_RUN_STATUS_IDLE', nowIso);
    ins.run('sub-from-db-2222', '', '', '[]', '', 'main-conv-1111', 'CASCADE_RUN_STATUS_RUNNING', nowIso);

    const idx1 = readConversationSummaryIndex(tmp, Date.now());
    assert.equal(idx1.get('sub-from-db-2222')?.parentId, 'main-conv-1111');

    // Insert a brand-new subagent within 10ms (< 4s TTL) and verify immediate refresh when DB signature changes
    ins.run('sub-fresh-3333', '', '', '[]', '', 'main-conv-1111', 'CASCADE_RUN_STATUS_RUNNING', nowIso);
    db.close();
    const idx2 = readConversationSummaryIndex(tmp, Date.now());
    assert.equal(idx2.get('sub-fresh-3333')?.parentId, 'main-conv-1111');

    const writeTranscript = (cid: string, rows: unknown[]) => {
      const dir = join(tmp, 'brain', cid, '.system_generated', 'logs');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'transcript.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    };
    const base = Date.now() - 5000;
    writeTranscript('main-conv-1111', [
      { step_index: 1, type: 'USER_INPUT', created_at: new Date(base).toISOString(), content: 'Audit UI' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: new Date(base + 500).toISOString(), tool_calls: [{ name: 'invoke_subagent', args: {} }] },
      { step_index: 3, type: 'GENERIC', status: 'DONE', created_at: new Date(base + 1000).toISOString(), content: 'Subagent started conversationId: sub-unlisted-4444' }
    ]);
    writeTranscript('sub-from-db-2222', [
      { step_index: 1, type: 'USER_INPUT', created_at: new Date(base + 1200).toISOString(), content: 'Subagent task A' }
    ]);
    writeTranscript('sub-unlisted-4444', [
      { step_index: 1, type: 'USER_INPUT', created_at: new Date(base + 1300).toISOString(), content: 'Subagent task B' }
    ]);

    const prevAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
    const prevCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
    delete process.env.ANTIGRAVITY_LS_ADDRESS;
    delete process.env.ANTIGRAVITY_CSRF_TOKEN;
    try {
      const tracker = createSessionTracker({ appDataDir: tmp });
      const snap = await tracker.snapshot({ nowMs: Date.now() });
      const ids = snap.sessions.map(s => s.id);
      assert.ok(ids.includes('main-conv-1111'));
      assert.equal(ids.includes('sub-from-db-2222'), false);
      assert.equal(ids.includes('sub-fresh-3333'), false);
      assert.equal(ids.includes('sub-unlisted-4444'), false);
    } finally {
      if (prevAddr !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevAddr;
      if (prevCsrf !== undefined) process.env.ANTIGRAVITY_CSRF_TOKEN = prevCsrf;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

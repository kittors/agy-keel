import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { spExtractHostActiveFromSummaries, spParseProtoTimeMs } from '../src/client/spotlight/host-store.ts';
import { createSessionTracker } from '../src/modules/spotlight/session-tracker.ts';
import { collectActiveSubagentsByRoot } from '../src/modules/spotlight/transcript-finalize.ts';

test('host-store extracts Swarm/subagent-active roots while filtering workers, side-questions, and idle daemons', () => {
  const summaries = {
    'root-swarm-1': {
      summary: '延迟显示与波动问题排查',
      status: 1,
      notFullyIdle: true,
      hasRunningSubagents: true,
      hasActiveChildren: false,
      backgroundTaskCount: 0,
      waitingSteps: [],
      lastUserInputTime: { seconds: '1796400338', nanos: 921000000 },
      lastModifiedTime: { seconds: '1796400474', nanos: 139000000 },
      annotations: { title: '延迟显示与波动问题排查', sideQuestionCascadeIds: ['side-q-1'] },
      trajectoryMetadata: { parentConversationId: '', rootConversationId: 'root-swarm-1', nestingDepth: 0, projectId: 'proj-deneb' }
    },
    'root-waiting-2': {
      summary: 'Approve deployment',
      status: 1,
      notFullyIdle: true,
      waitingSteps: [{ stepIndex: 12 }],
      lastUserInputTime: '2026-12-04T15:00:00.000Z',
      trajectoryMetadata: { parentConversationId: '', rootConversationId: 'root-waiting-2', nestingDepth: 0 }
    },
    'worker-sub-1': {
      summary: '',
      status: 2,
      notFullyIdle: true,
      trajectoryMetadata: { parentConversationId: 'root-swarm-1', rootConversationId: 'root-swarm-1', nestingDepth: 1 }
    },
    'side-q-1': {
      summary: 'Side question',
      status: 2,
      notFullyIdle: true,
      trajectoryMetadata: { parentConversationId: '', rootConversationId: 'side-q-1', nestingDepth: 0 }
    },
    'idle-daemon-3': {
      summary: 'Local Test Link For Demo',
      status: 1,
      notFullyIdle: false,
      hasRunningSubagents: false,
      hasActiveChildren: false,
      backgroundTaskCount: 1,
      trajectoryMetadata: { parentConversationId: '', rootConversationId: 'idle-daemon-3', nestingDepth: 0 }
    },
    'archived-4': {
      summary: 'Archived running',
      status: 2,
      archived: true,
      trajectoryMetadata: { parentConversationId: '', rootConversationId: 'archived-4', nestingDepth: 0 }
    }
  };

  const active = spExtractHostActiveFromSummaries(summaries);
  assert.deepEqual([...active.keys()].sort(), ['root-swarm-1', 'root-waiting-2']);

  const swarm = active.get('root-swarm-1')!;
  assert.equal(swarm.status, 'running');
  assert.equal(swarm.activityKind, 'subagent');
  assert.equal(swarm.title, '延迟显示与波动问题排查');
  assert.equal(swarm.projectId, 'proj-deneb');
  assert.equal(swarm.startedAtMs, 1796400338921);
  assert.equal(swarm.updatedAtMs, 1796400474139);

  const wait = active.get('root-waiting-2')!;
  assert.equal(wait.status, 'waiting');
  assert.equal(wait.activityKind, 'waiting');
  assert.equal(wait.startedAtMs, Date.parse('2026-12-04T15:00:00.000Z'));

  assert.equal(spParseProtoTimeMs(null), null);
  assert.equal(spParseProtoTimeMs(123), null);
});

test('backend attributes running Swarm worker subagents in summary DB and API back to idle coordinator root', async () => {
  const nowMs = Date.now();
  const summaryIndex = new Map([
    ['coord-root-1', { id: 'coord-root-1', parentId: '', status: 'CASCADE_RUN_STATUS_IDLE', updatedAtMs: nowMs - 20_000 }],
    ['worker-a-111', { id: 'worker-a-111', parentId: 'coord-root-1', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: nowMs - 5_000 }],
    ['worker-nested', { id: 'worker-nested', parentId: 'worker-a-111', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: nowMs - 3_000 }],
    ['worker-stale', { id: 'worker-stale', parentId: 'coord-root-1', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: nowMs - 45 * 60_000 }],
    ['worker-api-idle', { id: 'worker-api-idle', parentId: 'coord-root-1', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: nowMs - 2_000 }]
  ]);
  const apiMap = new Map([
    ['worker-api-idle', { parentId: 'coord-root-1', state: { runState: 'RUN_STATE_IDLE' } }]
  ]);

  const counts = collectActiveSubagentsByRoot(summaryIndex, apiMap, nowMs);
  assert.equal(counts.get('coord-root-1'), 2);

  // End-to-end session tracker test with sqlite summary DB
  const tmp = mkdtempSync(join(tmpdir(), 'keel-swarm-root-'));
  try {
    const db = new DatabaseSync(join(tmp, 'conversation_summaries.db'));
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
    const nowIso = new Date(nowMs).toISOString();
    const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    ins.run('coord-swarm-01', '延迟显示与波动问题排查', '', '[]', 'proj-1', '', 'CASCADE_RUN_STATUS_IDLE', nowIso);
    ins.run('worker-swarm-01', '', '', '[]', 'proj-1', 'coord-swarm-01', 'CASCADE_RUN_STATUS_RUNNING', nowIso);
    db.close();

    const logDir = join(tmp, 'brain', 'coord-swarm-01', '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(nowMs - 60_000).toISOString(), content: '排查问题' }),
      JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: new Date(nowMs - 30_000).toISOString(), content: '等待 worker 完成' })
    ].join('\n') + '\n');

    const prevAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
    const prevCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
    delete process.env.ANTIGRAVITY_LS_ADDRESS;
    delete process.env.ANTIGRAVITY_CSRF_TOKEN;
    try {
      const tracker = createSessionTracker({ appDataDir: tmp });
      const snap = await tracker.snapshot({ nowMs });
      const root = snap.sessions.find(s => s.id === 'coord-swarm-01');
      assert.ok(root, 'Coordinator root should be present');
      assert.equal(root.status, 'running');
      assert.equal(root.activityKind, 'subagent');
      assert.equal(root.subagents, 1);
      assert.equal(snap.sessions.some(s => s.id === 'worker-swarm-01'), false, 'Worker must remain hidden from top-level list');
    } finally {
      if (prevAddr !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevAddr;
      if (prevCsrf !== undefined) process.env.ANTIGRAVITY_CSRF_TOKEN = prevCsrf;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

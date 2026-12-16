import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { extractHostCatalogSessions, groupSessionsByProject } from '../src/client/spotlight/filter-data.ts';
import { buildQuotaWinTooltip, formatQuotaResetText, formatQuotaTokens, parseSidebarQuotaResponse } from '../src/client/ux/sidebar-quota-data.ts';
import { resolveWindowReferenceCap } from '../src/modules/telemetry/quota-ref-cap.ts';
import { describeToolAction } from '../src/modules/spotlight/task-progress-describe.ts';
import { spExtractHostUnreadFromStore } from '../src/client/spotlight/host-store.ts';
import { filterDockSessions } from '../src/client/spotlight/row-sync.ts';
import { spRt, type SpotlightSession } from '../src/client/spotlight/state.ts';
import { createConfigStore, normalizeConfig } from '../src/core/config.ts';
import { parseLastTurnProgressText, readConversationTaskProgress } from '../src/modules/spotlight/task-progress.ts';
import { buildClientInjectionBundle, buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { startKeelMicrokernel } from '../src/server/main.ts';

test('task-progress parser extracts focus, plan steps, parallel rounds, step timings, errors, and live thinking', () => {
  const sampleLines = [
    JSON.stringify({
      step_index: 10,
      type: 'USER_INPUT',
      created_at: '2026-12-13T10:00:00Z',
      content: '<USER_REQUEST>\n实现任务进度与筛选栏\n</USER_REQUEST>'
    }),
    JSON.stringify({
      step_index: 11,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-13T10:00:02Z',
      tool_calls: [
        { name: 'update_focus', args: { focus: '"分析侧边栏与概览架构"' } },
        {
          name: 'update_steps',
          args: {
            steps: JSON.stringify([
              { title: '解析后端进度', status: 'done' },
              { title: '升级左侧筛选', status: 'in_progress' },
              { title: '渲染概览面板', status: 'pending' }
            ])
          }
        },
        { name: 'read_file', args: { Path: '"/repo/src/dock.ts"', StartLine: 1, EndLine: 120 } },
        { name: 'mcp_agy-fast_fast_batch_search', args: { toolSummary: '"Search overview panel"', queries: [{ pattern: 'overview' }, { pattern: 'dock' }] } }
      ]
    }),
    JSON.stringify({
      step_index: 12,
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-13T10:00:02Z',
      content: 'Created At: 2026-12-13T10:00:02Z Completed At: 2026-12-13T10:00:02Z OK'
    }),
    JSON.stringify({
      step_index: 13,
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-13T10:00:02Z',
      content: 'Created At: 2026-12-13T10:00:02Z Completed At: 2026-12-13T10:00:02Z OK'
    }),
    JSON.stringify({
      step_index: 14,
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-13T10:00:02Z',
      content: 'Created At: 2026-12-13T10:00:02Z Completed At: 2026-12-13T10:00:04Z Showing lines 1-120'
    }),
    JSON.stringify({
      step_index: 15,
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-13T10:00:02Z',
      content: 'Created At: 2026-12-13T10:00:02Z Completed At: 2026-12-13T10:00:05Z matches'
    }),
    JSON.stringify({
      step_index: 16,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-13T10:00:07Z',
      tool_calls: [
        { name: 'run_command', args: { CommandLine: '"npm test"', toolSummary: '"Run unit tests"' } }
      ]
    }),
    JSON.stringify({
      step_index: 17,
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-13T10:00:07Z',
      content: 'Created At: 2026-12-13T10:00:07Z Completed At: 2026-12-13T10:00:09Z Command exited with code 1'
    })
  ].join('\n');

  const parsed = parseLastTurnProgressText(sampleLines, 4, false);
  assert.equal(parsed.userTurnCount, 5);
  assert.equal(parsed.promptTitle, '实现任务进度与筛选栏');
  assert.equal(parsed.focusText, '分析侧边栏与概览架构');
  assert.equal(parsed.planSteps.length, 3);
  assert.equal(parsed.planSteps[1].status, 'in_progress');
  // update_focus 和 update_steps 作为元工具不污染工具步数
  assert.equal(parsed.toolCallCount, 3);
  assert.equal(parsed.rounds.length, 2);
  assert.equal(parsed.rounds[0].kind, 'parallel');
  assert.equal(parsed.rounds[0].parallelCount, 2);
  assert.equal(parsed.rounds[0].items[0].verb, '读取');
  assert.equal(parsed.rounds[0].items[0].target, 'dock.ts:1-120');
  assert.equal(parsed.rounds[0].items[0].durationMs, 2000);
  assert.equal(parsed.rounds[0].items[1].durationMs, 3000);
  assert.equal(parsed.rounds[1].status, 'error');
  assert.equal(parsed.rounds[1].items[0].status, 'error');

  // 写入临时目录测试 readConversationTaskProgress 的实时尾部思考波次与历史收口
  const root = mkdtempSync(join(tmpdir(), 'keel-ovp-'));
  try {
    const cid = 'conv-progress-1234';
    const logDir = join(root, 'brain', cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript.jsonl'), `${sampleLines}\n`, 'utf8');

    const nowMs = Date.parse('2026-12-13T10:00:15Z');
    const live = readConversationTaskProgress({
      appDataDir: root,
      conversationId: cid,
      lang: 'zh-CN',
      liveSession: { status: 'running', activityKind: 'main', title: '进度测试会话', backgroundTasks: 2, subagents: 1 },
      nowMs
    });
    assert.ok(live);
    assert.equal(live.roundCount, 3, 'Running session after finished tool wave appends live thinking round');
    assert.equal(live.rounds[2].kind, 'thinking');
    assert.equal(live.rounds[2].status, 'running');
    assert.equal(live.rounds[2].durationMs, 6000);
    assert.equal(live.backgroundTasks, 2);
    assert.equal(live.subagents, 1);

    // 路径穿越 ID 必须拒绝
    assert.equal(readConversationTaskProgress({ appDataDir: root, conversationId: '../escape' }), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('dock filters (all/todo/running) and host unread extraction behave cleanly', () => {
  const mkSess = (id: string, status: string, updatedAtMs: number): SpotlightSession => ({
    id, title: `T-${id}`, status, updatedAtMs
  });
  const items: SpotlightSession[] = [
    mkSess('w1', 'waiting', 5000),
    mkSess('r1', 'running', 4000),
    mkSess('r2', 'cancelling', 3500),
    mkSess('c1', 'completed', 3000)
  ];

  const allRes = filterDockSessions(items, 'all');
  assert.equal(allRes.isRecentFallback, false);
  assert.deepEqual(allRes.list.map(s => s.id), ['w1', 'r1', 'r2', 'c1']);

  const todoRes = filterDockSessions(items, 'todo');
  assert.deepEqual(todoRes.list.map(s => s.id), ['w1', 'c1']);

  const runRes = filterDockSessions(items, 'running');
  assert.deepEqual(runRes.list.map(s => s.id), ['r1', 'r2']);

  // 当活跃与待办均为空时，'all' 优雅降级展示近期会话，'todo'/'running' 保持空列表
  spRt.sessionMap.clear();
  spRt.sessionMap.set('idle1', mkSess('idle1', 'idle', 9000));
  spRt.sessionMap.set('idle2', mkSess('idle2', 'idle', 8000));
  const emptyAll = filterDockSessions([], 'all');
  assert.equal(emptyAll.isRecentFallback, true);
  assert.deepEqual(emptyAll.list.map(s => s.id), ['idle1', 'idle2']);
  assert.equal(filterDockSessions([], 'todo').list.length, 0);
  assert.equal(filterDockSessions([], 'running').list.length, 0);
  spRt.sessionMap.clear();

  // 原生未读提取：过滤当前会话、运行中会话、子代理与已 ack 会话
  const nowSec = Math.floor(Date.now() / 1000);
  const nowMs = nowSec * 1000;
  spRt.ackedCompletedAt.clear();
  spRt.ackedCompletedAt.set('acked-1', nowMs + 1000);
  const summaries = {
    'unread-1': { summary: 'Done in BG', lastModifiedTime: { seconds: nowSec - 10 } },
    'cur-1': { summary: 'Current Open', lastModifiedTime: { seconds: nowSec - 5 } },
    'run-1': { summary: 'Running Now', lastModifiedTime: { seconds: nowSec - 5 } },
    'acked-1': { summary: 'Already Acked', lastModifiedTime: { seconds: nowSec - 10 } },
    'sub-1': { summary: 'Child Subagent', lastModifiedTime: { seconds: nowSec - 10 }, trajectoryMetadata: { parentConversationId: 'unread-1' } },
    'old-read': { summary: 'Viewed Recently', lastModifiedTime: { seconds: nowSec - 100 } }
  };
  const viewed = {
    'unread-1': nowSec - 120,
    'cur-1': nowSec - 120,
    'run-1': nowSec - 120,
    'acked-1': nowSec - 120,
    'sub-1': nowSec - 120,
    'old-read': nowSec - 50
  };
  const unread = spExtractHostUnreadFromStore(summaries, viewed, new Set(['run-1']), 'cur-1', nowMs);
  assert.deepEqual(unread.map(u => u.id), ['unread-1']);
  spRt.ackedCompletedAt.clear();
});

test('project-grouped filtering separates todo/running by native projects, supports search, and places standalone last', () => {
  const nowMs = Date.now();
  const projects = [
    { id: 'proj-deneb', name: 'Deneb' },
    { id: 'proj-plume', name: 'plume' },
    { id: 'outside-of-project', name: 'Outside of Project' }
  ];
  const summaries = {
    's-deneb-run': { summary: 'Fix Remote Desktop', status: 2, trajectoryMetadata: { projectId: 'proj-deneb' }, lastModifiedTime: { seconds: Math.floor(nowMs / 1000) } },
    's-plume-done': { summary: 'CloudShip Merge✓', status: 1, trajectoryMetadata: { projectId: 'proj-plume' }, lastModifiedTime: { seconds: Math.floor((nowMs - 5000) / 1000) } },
    's-solo-wait': { summary: 'Standalone Migration ✓', status: 2, waitingSteps: [{}], trajectoryMetadata: { projectId: 'outside-of-project' }, lastModifiedTime: { seconds: Math.floor((nowMs - 2000) / 1000) } },
    's-plume-idle': { summary: 'Old Plume Notes', status: 1, trajectoryMetadata: { projectId: 'proj-plume' }, lastModifiedTime: { seconds: Math.floor((nowMs - 86400_000) / 1000) } },
    's-archived': { summary: 'Archived Hidden', archived: true, status: 1, trajectoryMetadata: { projectId: 'proj-plume' } }
  };
  const overlay = new Map<string, SpotlightSession>([
    ['s-plume-done', { id: 's-plume-done', title: 'CloudShip Merge✓', projectId: 'proj-plume', status: 'completed', completedAtMs: nowMs - 5000 }]
  ]);

  const { sessions, projectOrder } = extractHostCatalogSessions(summaries, projects, overlay, nowMs);
  assert.equal(sessions.some(s => s.id === 's-archived'), false, 'Archived sessions must be filtered out');
  assert.equal(sessions.find(s => s.id === 's-plume-done')?.title, 'CloudShip Merge');
  assert.equal(sessions.find(s => s.id === 's-solo-wait')?.title, 'Standalone Migration');

  const todoGroups = groupSessionsByProject({ sessions, filter: 'todo', query: '', projectOrder, standaloneLabel: '独立会话' });
  assert.deepEqual(todoGroups.groups.map(g => [g.projectName, g.sessions.map(s => s.id)]), [
    ['plume', ['s-plume-done']],
    ['独立会话', ['s-solo-wait']]
  ]);

  const runGroups = groupSessionsByProject({ sessions, filter: 'running', query: '', projectOrder, standaloneLabel: '独立会话' });
  assert.deepEqual(runGroups.groups.map(g => [g.projectName, g.sessions.map(s => s.id)]), [
    ['Deneb', ['s-deneb-run']]
  ]);

  // 搜索项目名 'plume' 在「全部」视图下命中该项目下全部非归档会话
  const searchProj = groupSessionsByProject({ sessions, filter: 'all', query: 'plume', projectOrder, standaloneLabel: '独立会话' });
  assert.equal(searchProj.groups.length, 1);
  assert.equal(searchProj.groups[0].projectName, 'plume');
  assert.deepEqual(searchProj.groups[0].sessions.map(s => s.id), ['s-plume-done', 's-plume-idle']);
});

test('overviewTaskProgress config toggle gates ux-overview-progress slice and sidecar routes work end-to-end', async () => {
  const offCfg = normalizeConfig({ modules: { workspaceUx: true }, ux: { overviewTaskProgress: false } });
  const offBundle = buildClientInjectionBundle({ config: offCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.equal(offBundle.activeSlices.includes('ux-overview-progress'), false);

  const onSlice = buildRemoteClientSlice('ux-overview-progress');
  const quotaSlice = buildRemoteClientSlice('ux-sidebar-quota');
  const dockSlice = buildRemoteClientSlice('spotlight-dock');
  const filterSlice = buildRemoteClientSlice('spotlight-filter');
  assert.ok(onSlice && onSlice.bytes > 1000 && onSlice.bytes < 32 * 1024);
  assert.ok(quotaSlice && quotaSlice.bytes > 1000 && quotaSlice.bytes < 32 * 1024);
  assert.ok(dockSlice && dockSlice.bytes > 1000 && dockSlice.bytes < 32 * 1024);
  assert.ok(filterSlice && filterSlice.bytes > 1000 && filterSlice.bytes < 32 * 1024);
  assert.match(filterSlice.code, /\.keel-pf-list mark\{/);
  assert.match(filterSlice.code, /\.keel-pf-search:focus/);
  assert.doesNotThrow(() => new Function(onSlice.code));
  assert.doesNotThrow(() => new Function(quotaSlice.code));
  assert.doesNotThrow(() => new Function(dockSlice.code));
  assert.doesNotThrow(() => new Function(filterSlice.code));

  // 验证 Gemini 双环额度解析优先锁定 Gemini 池而非第三方模型池，且中文动作名润色到位
  const parsedQ = parseSidebarQuotaResponse({
    available: true,
    email: 'dev@example.com',
    userTier: { id: 'g1-ultra', name: 'Google AI Ultra' },
    groups: [
      {
        displayName: 'Gemini Models',
        buckets: [
          { window: 'weekly', remainingFraction: 0.946, resetTimeMs: 1797730851000 },
          { window: '5h', remainingFraction: 0.766, resetTimeMs: 1797141020000 }
        ]
      },
      {
        displayName: 'Claude and GPT models',
        buckets: [{ window: 'weekly', remainingFraction: 0.266, resetTimeMs: 1797403212000 }]
      }
    ]
  });
  assert.ok(parsedQ && parsedQ.available);
  assert.equal(parsedQ.tier, 'AI Ultra');
  assert.equal(parsedQ.geminiWeekly.pct, 94.6);
  assert.equal(parsedQ.gemini5h.pct, 76.6);
  assert.equal(parsedQ.otherLabel, 'Claude / GPT');
  assert.equal(parsedQ.otherWeeklyPct, 26.6);
  assert.equal(formatQuotaResetText(null, 100, false), '满额可用');
  const sendMsgAct = describeToolAction({ name: 'send_message', args: {} }, false);
  assert.equal(sendMsgAct.verb, '协作');
  assert.equal(sendMsgAct.target, '通知子代理');

  const tmpDir = mkdtempSync(join(tmpdir(), 'keel-srv-v0812-'));
  const cfgStore = createConfigStore({ configPath: join(tmpDir, 'config.json') });
  cfgStore.save({ modules: { memoryGuard: false, spotlight: true, telemetry: false, composerIndicators: false, workspaceUx: true, i18n: false } });
  const srv = await startKeelMicrokernel({ port: 0, authToken: 'sec-tok', enableCdpLoop: false, configStore: cfgStore });
  try {
    const ackAllRes = await fetch(`${srv.baseUrl}/api/spotlight/ack-all`, {
      method: 'POST',
      headers: { 'x-keel-token': 'sec-tok', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(ackAllRes.status, 200);
    const ackJson = await ackAllRes.json() as { ok: boolean; cleared: number };
    assert.equal(ackJson.ok, true);
    assert.equal(typeof ackJson.cleared, 'number');

    const badProg = await fetch(`${srv.baseUrl}/api/spotlight/progress?id=../bad`, {
      headers: { 'x-keel-token': 'sec-tok' }
    });
    assert.equal(badProg.status, 404);

    const noAuth = await fetch(`${srv.baseUrl}/api/spotlight/progress?id=conv-valid-1234`);
    assert.equal(noAuth.status, 401);
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('quota reference cap derives 5h capacity via paired weekly slope or prev cycle and parses popover metrics', () => {
  const baseTs = 1_797_150_000_000;
  const paired = resolveWindowReferenceCap({
    windowKind: '5h',
    curEstCapTokens: null,
    sampleEntry: {
      id: 'u@example.com::gemini-5h',
      epochId: 1,
      checkpoints: [
        { tsMs: baseTs, epochId: 1, fraction: 0.980, observedTokens: 0 },
        { tsMs: baseTs + 900_000, epochId: 1, fraction: 0.972, observedTokens: 8_000_000 },
        // 73 秒后仅 5h 步进落盘而周限额未落盘，严格 5s 同批配对必须忽略该异步错位点
        { tsMs: baseTs + 973_000, epochId: 1, fraction: 0.967, observedTokens: 9_300_000 }
      ]
    },
    peerSampleEntry: {
      id: 'u@example.com::gemini-weekly',
      epochId: 1,
      checkpoints: [
        { tsMs: baseTs, epochId: 1, fraction: 0.940, observedTokens: 280_000_000 },
        { tsMs: baseTs + 900_000, epochId: 1, fraction: 0.938, observedTokens: 288_000_000 }
      ]
    },
    peerEstCapTokens: 4_600_000_000,
    peerEstCapCostUsd: 1600
  });
  assert.equal(paired.refCapSource, 'paired_weekly');
  assert.equal(paired.refCapTokens, 1_150_000_000);
  assert.equal(paired.refCapCostUsd, 400);

  const prevCycle = resolveWindowReferenceCap({
    windowKind: '5h',
    curEstCapTokens: null,
    sampleEntry: { id: 'u@example.com::gemini-5h', lastReadyCapTokens: 1_200_000_000, lastReadyCapCostUsd: 420 },
    peerSampleEntry: null,
    peerEstCapTokens: null,
    peerEstCapCostUsd: null
  });
  assert.equal(prevCycle.refCapSource, 'prev_cycle');
  assert.equal(prevCycle.refCapTokens, 1_200_000_000);

  const parsed = parseSidebarQuotaResponse({
    available: true,
    email: 'dev@example.com',
    cycleStats: { requests: 1495, tokens: 307_764_064, costUsd: 109.56, cacheHitPercent: 96.1 },
    groups: [{
      key: 'gemini',
      displayName: 'Gemini Models',
      weekly: {
        remainingPct: 93.3, remainingFraction: 0.933, resetTimeMs: baseTs + 86400_000,
        observedTokens: 307_764_064, observedCostUsd: 109.56, observedRequests: 1495,
        estCapTokens: 4_600_000_000, estCapCostUsd: 1637.7, estRemainingTokens: 4_291_800_000, estStatus: 'ready'
      },
      fiveH: {
        remainingPct: 97.2, remainingFraction: 0.972, resetTimeMs: baseTs + 7200_000,
        observedTokens: 7_966_485, observedCostUsd: 4.19, observedRequests: 33,
        estCapTokens: null, refCapTokens: 1_150_000_000, refCapCostUsd: 409.4, refCapSource: 'paired_weekly',
        estRemainingTokens: 1_117_800_000, estStatus: 'collecting'
      }
    }]
  });
  assert.ok(parsed && parsed.cycleStats?.cacheHitPct === 96.1);
  assert.equal(formatQuotaTokens(parsed.geminiWeekly.usedTokens), '307.8M');
  assert.equal(formatQuotaTokens(parsed.geminiWeekly.remTokens), '4.29B');
  assert.equal(formatQuotaTokens(parsed.geminiWeekly.capTokens), '4.6B');
  assert.equal(parsed.gemini5h.isRefEst, true);
  assert.equal(formatQuotaTokens(parsed.gemini5h.capTokens, { approx: true }), '~1.15B');
  assert.match(buildQuotaWinTooltip(parsed.gemini5h, false), /按周限额联动估算/);
  assert.match(buildQuotaWinTooltip(parsed.geminiWeekly, true), /Est\. left 4\.29B/);
});

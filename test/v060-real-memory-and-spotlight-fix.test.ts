import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { parseLsLsofOutput } from '../src/modules/memory-guard/parsers.ts';
import { finalizeTranscriptState } from '../src/modules/spotlight/transcript-finalize.ts';
import { createTranscriptState, feedChunk } from '../src/modules/spotlight/transcript-parser.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('parseLsLsofOutput tracks open_conv_db_count and evaluateHealth replaces placebo buttons with real restart/reload actions', () => {
  const sampleLsof = [
    'COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME',
    'language 78226 u   12r  REG   1,15  1024 1 /Users/u/.gemini/antigravity/conversations/aaa.db',
    'language 78226 u   13r  REG   1,15  1024 2 /Users/u/.gemini/antigravity/conversations/aaa.db-wal',
    'language 78226 u   14r  REG   1,15  1024 3 /Users/u/.gemini/antigravity/conversations/bbb.db',
    'language 78226 u   15r  DIR   1,15   128 4 /Users/u/.gemini/antigravity/brain/aaa'
  ].join('\n');
  const parsed = parseLsLsofOutput(sampleLsof);
  assert.equal(parsed.open_conv_db_count, 2);

  const res = evaluateHealth(
    {
      language_server: {
        pid: 78226, etime: '1-10:00:00', age_sec: 122400, mem_mb: 4250, rss_mb: 2700, cmprs_mb: 1550,
        has_gomemlimit: true, gomemlimit_value: '3072MiB', total_fds: 3189, closed_sockets: 0,
        brain_fds: 1605, conv_db_fds: 994, open_conv_db_count: 265, cli_conv_fds: 20, max_dup_db: 2, max_dup_db_name: ''
      },
      renderers: { count: 7, total_mb: 2070, max_mb: 1310 }
    },
    { gomemlimit: '2048MiB', lsMemWarnMb: 3200, lsMemCritMb: 4500, lsFdsWarn: 3000, rendererMemWarnMb: 1200 }
  );

  const lsAlert = res.alert_details.find(a => a.title.includes('核心引擎内存'));
  assert.equal(lsAlert?.actionType, 'tab');
  assert.equal(lsAlert?.actionLabel, '查看进程');
  assert.equal(lsAlert?.secondaryAction?.label, '调整限额');
  assert.ok(lsAlert?.metrics?.some(m => m.label === '常驻库' && m.value === '265 个'));

  const fdAlert = res.alert_details.find(a => a.title.includes('打开文件数'));
  assert.equal(fdAlert?.actionType, 'settings');
  assert.ok(fdAlert?.metrics?.some(m => m.label === '记录库' && m.value.includes('265库')));

  const renAlert = res.alert_details.find(a => a.title.includes('界面窗口'));
  assert.equal(renAlert?.actionType, 'reload-hub');
  assert.equal(renAlert?.actionLabel, '重载界面释放');

  // 彻底禁止监控页告警出现极端「重启应用释放」按钮
  for (const a of res.alert_details) {
    assert.notEqual(a.actionType, 'restart-app');
    assert.ok(!String(a.actionLabel || '').includes('重启应用'));
  }

  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.8.4', initialTab: 'monitor' });
  assert.ok(html.includes('id="btn-silent-purge"'));
  assert.ok(html.includes('id="btn-reload-hub"'));
  assert.ok(html.includes('/api/memory/purge-silent'));
  assert.ok(html.includes('/api/memory/reload-hub'));
  assert.ok(!html.includes('重启应用释放'));
  assert.ok(!html.includes('/api/memory/restart-app'));
  assert.ok(html.includes('isPanelVisible'));
  assert.ok(html.includes('isHibernated'));
});

test('completed session with early-canceled schedule Timer and 0-byte task log immediately leaves running state', () => {
  const root = mkdtempSync(join(tmpdir(), 'keel-v060-timer-'));
  try {
    const cid = '322a5ac4-c2f3-4d44-bda8-7006a87de045';
    const tasksDir = join(root, 'brain', cid, '.system_generated', 'tasks');
    mkdirSync(tasksDir, { recursive: true });
    // 复现宿主在调用 schedule Timer 时创建的 0 字节空日志
    writeFileSync(join(tasksDir, 'task-97.log'), '');

    const state = createTranscriptState();
    const lines = [
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: '2026-12-05T18:30:49Z', content: '调研远程桌面移植方案' }),
      JSON.stringify({
        step_index: 96, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-05T18:38:04Z',
        tool_calls: [{ name: 'schedule', args: { DurationSeconds: 120, TimerCondition: 'any', Prompt: '检查汇报' } }]
      }),
      JSON.stringify({
        step_index: 97, type: 'GENERIC', status: 'RUNNING', created_at: '2026-12-05T18:38:05Z',
        content: `Created At: 2026-12-06T02:38:05+08:00\nTool is running as a background task with task id: ${cid}/task-97\nTask Description: Timer: 2m, Prompt: 检查汇报`
      }),
      JSON.stringify({
        step_index: 98, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-05T18:38:06Z',
        content: '正在等待子代理汇总结果。'
      }),
      JSON.stringify({
        step_index: 99, type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: '2026-12-05T18:38:23Z',
        content: '[Message] sender=subagent-xyz priority=HIGH content=子代理完成报告'
      }),
      JSON.stringify({
        step_index: 100, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-05T18:38:23Z',
        content: '已完成全部调研并输出最终方案。'
      })
    ].join('\n') + '\n';

    feedChunk(state, lines, { fallbackMs: Date.parse('2026-12-05T18:38:23Z'), lang: 'zh-CN', flush: true });

    const apiMap = new Map([[cid, { state: { runState: 'RUN_STATE_IDLE' } }]]);
    // 结束 30 秒后（旧版会在此一直误判 running 长达 15 分钟！）
    const res = finalizeTranscriptState(state, {
      appDataDir: root,
      conversationId: cid,
      apiMap,
      nowMs: Date.parse('2026-12-05T18:38:53Z'),
      lang: 'zh-CN'
    });

    assert.equal(res.backgroundTasks, 0);
    assert.notEqual(res.status, 'running');
    assert.equal(res.status, 'completed');
    assert.equal(res.stage, '已完成');
    assert.equal(res.elapsedSec, 454);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

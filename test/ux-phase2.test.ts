import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { classifyApprovalButton } from '../src/client/ux/auto-approve.ts';
import { normalizeConfig } from '../src/core/config.ts';
import { searchConversations } from '../src/modules/telemetry/search.ts';
import { buildClientInjectionBundle, buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('streaming full-text search finds prose, code blocks, and terminal commands across large transcripts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-search-p2-'));
  try {
    const cid = 'a1b2c3d4-0000-4000-8000-000000000001';
    const logDir = join(dir, cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, 'transcript.jsonl');

    const pad = 'z'.repeat(200_000);
    const lines = [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST> Inspect deploy pipeline </USER_REQUEST>' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', content: pad }),
      JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: pad }),
      // 放在文件正中间（> 600 KB 处，旧头尾 512 KB 策略必漏！）
      JSON.stringify({ step_index: 3, type: 'USER_INPUT', content: '<USER_REQUEST> Check unique token </USER_REQUEST>' }),
      JSON.stringify({
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        content: 'Here is code:\n```ts\nconst magicSentinelCode = "KEEL_CODE_MATCH_99";\n```',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'docker compose up --keel-cmd-match-88' } }]
      }),
      JSON.stringify({ step_index: 5, type: 'PLANNER_RESPONSE', content: pad }),
      JSON.stringify({ step_index: 6, type: 'PLANNER_RESPONSE', content: pad })
    ];
    writeFileSync(logPath, lines.join('\n') + '\n', 'utf8');

    const codeRes = searchConversations('KEEL_CODE_MATCH_99', { brainDir: dir });
    assert.equal(codeRes.results.length, 1);
    assert.equal(codeRes.results[0].kind, 'code');
    assert.equal(codeRes.results[0].turnNumber, 2);
    assert.equal(codeRes.results[0].stepIndex, 4);

    const cmdRes = searchConversations('keel-cmd-match-88', { brainDir: dir });
    assert.equal(cmdRes.results.length, 1);
    assert.equal(cmdRes.results[0].kind, 'command');
    assert.equal(cmdRes.results[0].turnNumber, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('auto-approve classifier strictly allows single permission actions and blocks always/global/ask_question', () => {
  // 允许：明确命令审批中的单次 Allow / Run
  assert.equal(classifyApprovalButton({ buttonText: 'Run', containerText: 'Agent wants to run command npm test' }).allow, true);
  assert.equal(classifyApprovalButton({ buttonText: '允许一次', containerText: '子智能体请求执行命令，是否允许？' }).allow, true);
  assert.equal(classifyApprovalButton({ buttonText: 'Allow once', containerText: 'Permission required to execute tool call' }).allow, true);

  // 严禁：永久/全局授权
  assert.equal(classifyApprovalButton({ buttonText: 'Always allow', containerText: 'Agent wants to run command' }).allow, false);
  assert.equal(classifyApprovalButton({ buttonText: '始终允许', containerText: '执行命令权限审批' }).allow, false);
  assert.equal(classifyApprovalButton({ buttonText: 'Allow all future', containerText: 'Permission required' }).allow, false);

  // 严禁：普通 ask_question 问答（含单选/提交/跳过）
  assert.equal(classifyApprovalButton({ buttonText: 'Confirm', containerText: 'Permission required', hasQuestionInputs: true }).allow, false);
  assert.equal(classifyApprovalButton({ buttonText: 'Submit', containerText: 'Choose an option' }).allow, false);
  assert.equal(classifyApprovalButton({ buttonText: 'Run', containerText: 'Regular chat toolbar' }).allow, false);

  // 严禁：设置页或自身节点
  assert.equal(classifyApprovalButton({ buttonText: 'Allow', containerText: 'Permission required', insideSettings: true }).allow, false);
  assert.equal(classifyApprovalButton({ buttonText: 'Allow', containerText: 'Permission required', insideOwnRoot: true }).allow, false);
});

test('Phase 2 remote slices respect default-off autoApprovePermission and settings UI exposes controls', () => {
  const defaultCfg = normalizeConfig({ modules: { workspaceUx: true } });
  assert.equal(defaultCfg.ux.autoApprovePermission, false);
  const defBundle = buildClientInjectionBundle({ config: defaultCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.ok(defBundle.remoteSlices.some(s => s.name === 'ux-session-actions'));
  assert.equal(defBundle.remoteSlices.some(s => s.name === 'ux-auto-approve'), false);

  const onCfg = normalizeConfig({ modules: { workspaceUx: true }, ux: { autoApprovePermission: true } });
  const onBundle = buildClientInjectionBundle({ config: onCfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.ok(onBundle.remoteSlices.some(s => s.name === 'ux-auto-approve'));

  for (const name of ['ux-session-actions', 'ux-auto-approve']) {
    const built = buildRemoteClientSlice(name);
    assert.ok(built && built.bytes > 200 && built.bytes < 32 * 1024);
    assert.doesNotThrow(() => new Function(built.code));
  }

  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.2.6', embedded: true });
  assert.ok(html.includes('自动允许权限审批'));
  assert.ok(html.includes('分支会话功能'));
  assert.ok(html.includes('消息编辑功能'));
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { normalizeConfig } from '../src/core/config.ts';
import { evaluateSessionRulesHook } from '../src/hooks/session-rules-hook.ts';
import {
  MANAGED_RULE_MARKER,
  buildSessionRuleHookReminder,
  readManagedRulesStatus,
  syncManagedSessionRules
} from '../src/modules/workspace/rules-manager.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('managed session rules write cleanly when enabled, delete cleanly on disable, and never overwrite user-authored files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-rules-'));
  try {
    const ruleFile = join(dir, 'rules', 'keel-session-rules.md');
    const pluginsDir = join(dir, 'plugins');
    mkdirSync(join(pluginsDir, 'agy-fast'), { recursive: true });
    writeFileSync(join(pluginsDir, 'agy-fast', 'plugin.json'), '{"name":"agy-fast"}', 'utf8');

    // 1) 默认关闭：不生成任何文件
    const offCfg = normalizeConfig({ modules: { workspaceUx: true } });
    assert.equal(offCfg.ux.builtinSessionRules, false);
    const s0 = syncManagedSessionRules(offCfg, { ruleFilePath: ruleFile, pluginsDir });
    assert.equal(s0.active, false);
    assert.equal(s0.hasAgyFast, true);
    assert.equal(existsSync(ruleFile), false);

    // 2) 开启总开关 + 双子规则：生成带 trigger: always_on 与 agy-fast 协同说明的托管规则
    const onCfg = normalizeConfig({
      modules: { workspaceUx: true },
      ux: { builtinSessionRules: true, stageProgressRule: true, parallelReadRule: true }
    });
    const s1 = syncManagedSessionRules(onCfg, { ruleFilePath: ruleFile, pluginsDir });
    assert.equal(s1.active, true);
    assert.equal(s1.stageProgress, true);
    assert.equal(s1.parallelRead, true);
    assert.ok(s1.bytes > 300 && s1.bytes < 4096);
    assert.equal(s1.hookReady, true);
    assert.ok(s1.preview.includes('Codex-Style Visible Commentary'));
    const text = readFileSync(ruleFile, 'utf8');
    assert.ok(text.includes('trigger: always_on'));
    assert.ok(text.includes(MANAGED_RULE_MARKER));
    assert.ok(text.includes('Stage Progress Reporting'));
    assert.ok(text.includes('visible assistant message'));
    assert.ok(text.includes('agy-fast'));
    const stRead = readManagedRulesStatus(onCfg, { ruleFilePath: ruleFile, pluginsDir });
    assert.equal(stRead.active, true);
    assert.equal(stRead.hookReady, true);
    assert.equal(stRead.preview, text);

    // 3) 仅留阶段汇报：并行读取段落移除
    const stageOnly = normalizeConfig({
      modules: { workspaceUx: true },
      ux: { builtinSessionRules: true, stageProgressRule: true, parallelReadRule: false }
    });
    syncManagedSessionRules(stageOnly, { ruleFilePath: ruleFile, pluginsDir });
    const stageTxt = readFileSync(ruleFile, 'utf8');
    assert.ok(stageTxt.includes('Stage Progress Reporting'));
    assert.equal(stageTxt.includes('Parallel Search and File Reading'), false);

    // 4) 关闭总开关：托管文件立刻清除零残留
    const sOff = syncManagedSessionRules(offCfg, { ruleFilePath: ruleFile, pluginsDir });
    assert.equal(sOff.active, false);
    assert.equal(existsSync(ruleFile), false);

    // 5) 保护用户自写同名文件（不含托管标记）：关闭时绝不误删
    mkdirSync(join(dir, 'rules'), { recursive: true });
    writeFileSync(ruleFile, '# My manual custom rule\n', 'utf8');
    syncManagedSessionRules(offCfg, { ruleFilePath: ruleFile, pluginsDir });
    assert.equal(existsSync(ruleFile), true);
    assert.equal(readFileSync(ruleFile, 'utf8'), '# My manual custom rule\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('settings UI exposes builtin session rules, stage progress, parallel read, dual-keepalive pill, and preview', () => {
  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.4.5', embedded: true });
  assert.ok(html.includes('内置会话规则'));
  assert.ok(html.includes('阶段汇报'));
  assert.ok(html.includes('并行检索与读取'));
  assert.ok(html.includes('规则 + Hook 双保活'));
  assert.ok(html.includes('查看当前生效规则原文'));
});

test('PreInvocation sparse keepalive hook protects prompt cache, hot-activates old sessions, refreshes long chats, and works via symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-hook-'));
  try {
    const cfgPath = join(dir, 'config.json');
    const statePath = join(dir, 'rule-hook-state.json');
    const pluginsDir = join(dir, 'plugins');
    mkdirSync(join(pluginsDir, 'agy-fast'), { recursive: true });
    writeFileSync(join(pluginsDir, 'agy-fast', 'plugin.json'), '{"name":"agy-fast"}', 'utf8');

    // 1) 开关关闭 -> 零注入
    writeFileSync(cfgPath, JSON.stringify({ modules: { workspaceUx: true }, ux: { builtinSessionRules: false, stageProgressRule: true, parallelReadRule: true } }));
    assert.deepEqual(evaluateSessionRulesHook({ conversationId: 'c1', invocationNum: 1, initialNumSteps: 10 }, { configPath: cfgPath, statePath, pluginsDir }), {});

    // 2) 开启总开关
    writeFileSync(cfgPath, JSON.stringify({ modules: { workspaceUx: true }, ux: { builtinSessionRules: true, stageProgressRule: true, parallelReadRule: true } }));

    // 2a) 工具循环中间轮（invocationNum > 1）绝不注入，保护整轮 Prompt Cache
    assert.deepEqual(evaluateSessionRulesHook({ conversationId: 'c-old', invocationNum: 2, initialNumSteps: 10 }, { configPath: cfgPath, statePath, pluginsDir }), {});

    // 2b) 新会话第 0 步（<user_rules> 已原生载入），只记录基线不重复注入
    assert.deepEqual(evaluateSessionRulesHook({ conversationId: 'c-new', invocationNum: 1, initialNumSteps: 0 }, { configPath: cfgPath, statePath, pluginsDir }), {});

    // 2c) 老会话热激活（initialNumSteps = 12 且之前未注入过当前规则签名）-> 立即注入 1 条保活提示
    const hotRes = evaluateSessionRulesHook({ conversationId: 'c-old', invocationNum: 1, initialNumSteps: 12 }, { configPath: cfgPath, statePath, pluginsDir });
    assert.equal(hotRes.injectSteps?.length, 1);
    const msg = hotRes.injectSteps?.[0]?.systemMessage?.systemMessage || '';
    assert.ok(msg.includes('[Keel Active Session Rules]'));
    assert.ok(msg.includes('visible assistant message'));
    assert.ok(msg.includes('agy-fast'));
    assert.equal(msg, buildSessionRuleHookReminder({ stageProgress: true, parallelRead: true, hasAgyFast: true }));

    // 2d) 紧接着下一轮（步数差 < 24 且规则未变）-> 静默返回 {} 不刷屏
    assert.deepEqual(evaluateSessionRulesHook({ conversationId: 'c-old', invocationNum: 1, initialNumSteps: 18 }, { configPath: cfgPath, statePath, pluginsDir }), {});

    // 2e) 长对话推进 >= 24 步 -> 稀疏保活唤醒 1 次
    const refreshRes = evaluateSessionRulesHook({ conversationId: 'c-old', invocationNum: 1, initialNumSteps: 36 }, { configPath: cfgPath, statePath, pluginsDir });
    assert.equal(refreshRes.injectSteps?.length, 1);

    // 2f) 用户关闭「并行读取」导致规则签名变化 -> 老会话下一句立刻按新签名热更新
    writeFileSync(cfgPath, JSON.stringify({ modules: { workspaceUx: true }, ux: { builtinSessionRules: true, stageProgressRule: true, parallelReadRule: false } }));
    const changedRes = evaluateSessionRulesHook({ conversationId: 'c-old', invocationNum: 1, initialNumSteps: 38 }, { configPath: cfgPath, statePath, pluginsDir });
    assert.equal(changedRes.injectSteps?.length, 1);
    assert.equal(changedRes.injectSteps?.[0]?.systemMessage?.systemMessage.includes('Parallel Reading'), false);

    // 3) 真实子进程经由软链/Junction 路径执行（复现插件 symlink / Windows Junction 安装态）
    const linkRoot = join(dir, 'keel-link');
    symlinkSync(resolve('.'), linkRoot, process.platform === 'win32' ? 'junction' : undefined);
    const env = { ...process.env, AGY_KEEL_DATA_DIR: dir, AGY_KEEL_HOME: dir };
    const stdout = execFileSync(process.execPath, [join(linkRoot, 'src/hooks/session-rules-hook.ts')], {
      input: JSON.stringify({ conversationId: 'c-cli', invocationNum: 1, initialNumSteps: 15 }),
      encoding: 'utf8',
      env
    }).trim();
    const parsed = JSON.parse(stdout) as { injectSteps?: Array<{ systemMessage?: { systemMessage?: string } }> };
    assert.equal(parsed.injectSteps?.length, 1);
    assert.ok(parsed.injectSteps?.[0]?.systemMessage?.systemMessage?.includes('[Keel Active Session Rules]'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

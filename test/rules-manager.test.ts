import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeConfig } from '../src/core/config.ts';
import {
  MANAGED_RULE_MARKER,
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
    assert.ok(s1.bytes > 200 && s1.bytes < 2048);
    const text = readFileSync(ruleFile, 'utf8');
    assert.ok(text.includes('trigger: always_on'));
    assert.ok(text.includes(MANAGED_RULE_MARKER));
    assert.ok(text.includes('Stage Progress Reporting'));
    assert.ok(text.includes('agy-fast'));
    assert.equal(readManagedRulesStatus(onCfg, { ruleFilePath: ruleFile, pluginsDir }).active, true);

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

test('settings UI exposes builtin session rules, stage progress, and parallel read controls', () => {
  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.2.7', embedded: true });
  assert.ok(html.includes('内置会话规则'));
  assert.ok(html.includes('阶段汇报'));
  assert.ok(html.includes('并行检索与读取'));
});

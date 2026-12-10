import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseSshCommandToTarget } from '../src/client/ux/input-helpers.ts';
import { normalizeConfig } from '../src/core/config.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { inspectLocalDirectory } from '../src/server/routes-ux.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('parseSshCommandToTarget extracts user@host[:port] and strips passwords safely', () => {
  assert.equal(parseSshCommandToTarget('ssh root@192.168.1.10'), 'root@192.168.1.10');
  assert.equal(parseSshCommandToTarget('ssh -p 2222 ubuntu@example.com'), 'ubuntu@example.com:2222');
  assert.equal(parseSshCommandToTarget('ssh -p 22 ubuntu@example.com'), 'ubuntu@example.com');
  assert.equal(
    parseSshCommandToTarget("sshpass -p 'SuperSecret!123' ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=no -l admin -p 2200 10.48.1.34"),
    'admin@10.48.1.34:2200'
  );
  assert.equal(parseSshCommandToTarget('ssh user:myPassword@my.server.internal:2222'), 'user@my.server.internal:2222');
  assert.equal(parseSshCommandToTarget('ssh -p2222 root@server-149 "ls -la"'), 'root@server-149:2222');
  assert.equal(parseSshCommandToTarget('just normal plain text'), null);
  assert.equal(parseSshCommandToTarget('multiline\nssh root@1.2.3.4'), null);
});

test('inspectLocalDirectory validates directories and falls back to parent dir for dropped files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-ux-dir-'));
  try {
    const sub = join(dir, 'demo-project');
    mkdirSync(sub, { recursive: true });
    const file = join(sub, 'README.md');
    writeFileSync(file, '# hi\n', 'utf8');

    const resDir = inspectLocalDirectory(sub);
    assert.equal(resDir.ok, true);
    if (resDir.ok) {
      assert.equal(resDir.name, 'demo-project');
      assert.ok(resDir.fileUri.startsWith('file://'));
    }

    const resFile = inspectLocalDirectory(file);
    assert.equal(resFile.ok, true);
    if (resFile.ok) assert.equal(resFile.name, 'demo-project');

    const resMissing = inspectLocalDirectory(join(dir, 'does-not-exist-xyz'));
    assert.equal(resMissing.ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Phase 1 remote slices compile cleanly, config normalizes new fields, and settings UI exposes Enhance & Appearance', () => {
  for (const name of ['ux', 'ux-file-menu', 'ux-input', 'ux-folder-drop']) {
    const built = buildRemoteClientSlice(name);
    assert.ok(built && built.bytes > 200 && built.bytes < 32 * 1024, `Invalid remote slice ${name}`);
    assert.doesNotThrow(() => new Function(built.code), `Syntax error in remote slice ${name}`);
  }

  const cfg = normalizeConfig({
    ux: { sshPasteParse: false, folderDropPinTop: true, pasteCollapseThreshold: 5000, userBubblePreset: 'sage' }
  });
  assert.equal(cfg.ux.sshPasteParse, false);
  assert.equal(cfg.ux.folderDropPinTop, true);
  assert.equal(cfg.ux.pasteCollapseThreshold, 5000);
  assert.equal(cfg.ux.userBubblePreset, 'sage');

  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.2.5', embedded: true });
  assert.ok(html.includes('data-cat-tab="enhance"'));
  assert.ok(html.includes('data-cat-tab="appearance"'));
  assert.ok(html.includes('识别粘贴的 SSH 命令'));
  assert.ok(html.includes('拖拽文件夹到侧边栏创建项目'));
  assert.ok(html.includes('拖入项目自动置顶'));
  assert.ok(html.includes('长文本触发阈值'));
  assert.ok(html.includes('inp-custom-css'));
  // 确保设置页内联脚本文法合法
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 1);
  for (const s of scripts) {
    assert.doesNotThrow(() => new Function(s), 'Settings inline script syntax error');
  }
});

test('UX slice constrains external README badge images and Keel READMEs avoid stretched badge cards', () => {
  const uxSlice = buildRemoteClientSlice('ux');
  assert.ok(uxSlice && uxSlice.bytes < 32 * 1024);
  assert.match(uxSlice.code, /shields\.io/);
  assert.match(uxSlice.code, /\/badge\.svg/);
  assert.match(uxSlice.code, /height:\s*20px\s*!important/);
  assert.match(uxSlice.code, /width:\s*auto\s*!important/);

  for (const rel of ['README.md', 'README_ZH.md']) {
    const md = readFileSync(join(process.cwd(), rel), 'utf8');
    assert.doesNotMatch(md, /<img[^>]+(?:shields\.io|\/badge\.svg)/i, `${rel} should not embed stretched remote badge imgs`);
    assert.match(md, /actions\/workflows\/ci\.yml/);
    assert.match(md, /\/releases/);
    assert.match(md, /\.\/LICENSE/);
  }
});

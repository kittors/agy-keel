import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isDirLockError, replacePluginDirectory } from '../src/core/updater-fs.ts';
import { splitBilingualReleaseNotes } from '../src/core/updater.ts';

function makeTempTree(): { root: string; pluginRoot: string; newRoot: string; stageDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'keel-win-upd-'));
  const pluginRoot = join(root, 'agy-keel');
  const stageDir = join(root, 'stage');
  const newRoot = join(stageDir, 'extract', 'agy-keel-v0.8.5');
  mkdirSync(join(pluginRoot, 'src', 'legacy'), { recursive: true });
  writeFileSync(join(pluginRoot, 'plugin.json'), '{"version":"0.8.2"}');
  writeFileSync(join(pluginRoot, 'src', 'keep.ts'), 'export const v = 1;');
  writeFileSync(join(pluginRoot, 'src', 'legacy', 'old.ts'), 'export const old = true;');

  mkdirSync(join(newRoot, 'src'), { recursive: true });
  writeFileSync(join(newRoot, 'plugin.json'), '{"version":"0.8.5"}');
  writeFileSync(join(newRoot, 'src', 'keep.ts'), 'export const v = 2;');
  writeFileSync(join(newRoot, 'src', 'added.ts'), 'export const added = true;');
  return { root, pluginRoot, newRoot, stageDir };
}

test('replacePluginDirectory updates in-place on Windows without renaming locked pluginRoot', () => {
  const { root, pluginRoot, newRoot, stageDir } = makeTempTree();
  try {
    let renameCalled = false;
    const res = replacePluginDirectory({
      newRoot,
      pluginRoot,
      stageDir,
      platform: 'win32',
      renameImpl: (() => {
        renameCalled = true;
        const err = new Error('EPERM: operation not permitted, rename') as NodeJS.ErrnoException;
        err.code = 'EPERM';
        throw err;
      }) as never
    });

    assert.equal(res.mode, 'in-place');
    assert.equal(renameCalled, false, 'Windows path must not rename pluginRoot directory');
    assert.equal(JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.8.5');
    assert.equal(readFileSync(join(pluginRoot, 'src', 'keep.ts'), 'utf8'), 'export const v = 2;');
    assert.equal(readFileSync(join(pluginRoot, 'src', 'added.ts'), 'utf8'), 'export const added = true;');
    assert.equal(existsSync(join(pluginRoot, 'src', 'legacy', 'old.ts')), false, 'Stale removed files should be pruned');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('replacePluginDirectory falls back to in-place update when atomic rename hits EPERM on POSIX', () => {
  const { root, pluginRoot, newRoot, stageDir } = makeTempTree();
  try {
    const res = replacePluginDirectory({
      newRoot,
      pluginRoot,
      stageDir,
      platform: 'darwin',
      renameImpl: (() => {
        const err = new Error('EPERM: operation not permitted') as NodeJS.ErrnoException;
        err.code = 'EPERM';
        throw err;
      }) as never
    });

    assert.equal(res.mode, 'in-place');
    assert.equal(JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.8.5');
    assert.equal(existsSync(join(pluginRoot, 'src', 'added.ts')), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('isDirLockError detects EPERM/EBUSY/EACCES codes and messages', () => {
  assert.equal(isDirLockError(Object.assign(new Error('nope'), { code: 'EPERM' })), true);
  assert.equal(isDirLockError(Object.assign(new Error('busy'), { code: 'EBUSY' })), true);
  assert.equal(isDirLockError(new Error('EACCES: permission denied')), true);
  assert.equal(isDirLockError(new Error('ENOENT: missing')), false);
});

test('splitBilingualReleaseNotes splits unclosed <!-- lang:zh --> / <!-- lang:en --> sections cleanly', () => {
  const body = [
    '<!-- lang:zh -->',
    '### 本次优化（v0.8.4）',
    '- 移除极端重启按钮，并兼容行内提及 `<!-- lang:en -->` 的文案不被误切',
    '',
    '<!-- lang:en -->',
    '### Improvements (v0.8.4)',
    '- Removed disruptive restart buttons'
  ].join('\n');
  const split = splitBilingualReleaseNotes(body);
  assert.ok(split.zh.includes('本次优化'));
  assert.ok(split.zh.includes('不被误切'));
  assert.ok(!split.zh.includes('Improvements'));
  assert.ok(split.en.includes('Improvements'));
  assert.ok(!split.en.includes('本次优化'));
  assert.ok(!split.en.includes('不被误切'));
});

test('Windows updater spawn options enforce windowsHide and ELECTRON_RUN_AS_NODE without cmd timeout', () => {
  const fsSrc = readFileSync(new URL('../src/core/updater-fs.ts', import.meta.url), 'utf8');
  const applySrc = readFileSync(new URL('../src/core/updater-apply.ts', import.meta.url), 'utf8');
  assert.ok(fsSrc.includes('windowsHide: true'));
  assert.ok(fsSrc.includes("ELECTRON_RUN_AS_NODE: '1'"));
  assert.ok(!fsSrc.includes('timeout /t'));
  assert.ok(applySrc.includes("'-xzf', 'release.tar.gz', '-C', 'extract'"));
  assert.ok(applySrc.includes('windowsHide: true'));
});

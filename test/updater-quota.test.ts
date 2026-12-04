import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { compareSemver, parseSha256Sums, verifySha256Buffer } from '../src/core/updater.ts';
import { CORE_ZH_DICT } from '../src/modules/workspace/i18n-zh.ts';
import { humanizePageTarget } from '../src/ui/foundation/index.ts';

test('semver comparison and SHA-256 checksum parser/verifier work accurately', () => {
  assert.equal(compareSemver('0.2.0', '0.1.0'), 1);
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('0.1.0', '0.1.1'), -1);

  const buf = Buffer.from('agy-keel-release-payload');
  const hex = createHash('sha256').update(buf).digest('hex');
  assert.equal(verifySha256Buffer(buf, hex), true);
  assert.equal(verifySha256Buffer(buf, '0'.repeat(64)), false);

  const map = parseSha256Sums(`${hex}  agy-keel-v0.2.0.tar.gz\n`);
  assert.equal(map.get('agy-keel-v0.2.0.tar.gz'), hex);
});

test('humanizePageTarget cleans data:text/html and plugin URLs without raw HTML entity leakage', () => {
  assert.equal(humanizePageTarget({ title: '<!DOCTYPE html><html></html>', url: 'data:text/html,foo' }), '内置动态视图');
  assert.equal(humanizePageTarget({ title: '', url: 'plugin://agy-keel--keel/?token=secret' }), 'Keel 控制面板');
  assert.equal(humanizePageTarget({ title: 'My Workspace - Outside of Project - Antigravity', url: 'file:///index.html' }), 'My Workspace');
});

test('lightweight zh-CN dictionary covers core UI terms under 18 KB', () => {
  const count = Object.keys(CORE_ZH_DICT).length;
  assert.ok(count >= 140, `Expected rich core dictionary, got ${count}`);
  const bytes = Buffer.byteLength(JSON.stringify(CORE_ZH_DICT), 'utf8');
  assert.ok(bytes < 18 * 1024, `Dictionary exceeded 18 KB budget: ${bytes}`);
});

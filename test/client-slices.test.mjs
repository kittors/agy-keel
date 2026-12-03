import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeConfig } from '../lib/core/config.mjs';
import { PLUGIN_ROOT } from '../lib/core/paths.mjs';
import { buildClientInjectionBundle } from '../lib/modules/workspace/enhancer-manifest.mjs';

test('client shell stays under 25 KB, uses exactly 1 MutationObserver, and obeys zero-injection for disabled modules', () => {
  const clientDir = join(PLUGIN_ROOT, 'lib', 'client');
  const files = readdirSync(clientDir).filter(f => f.endsWith('.js'));
  let observers = 0;
  for (const f of files) {
    const src = readFileSync(join(clientDir, f), 'utf8');
    const hits = src.match(/new\s+MutationObserver\b/g);
    if (hits) observers += hits.length;
    assert.equal(/border-left\s*:/i.test(src), false, `Found forbidden left accent bar in ${f}`);
  }
  assert.equal(observers, 1);

  const minimalCfg = normalizeConfig({
    modules: {
      memoryGuard: true,
      spotlight: false,
      telemetry: false,
      composerIndicators: false,
      workspaceUx: false,
      i18n: false
    }
  });
  const minimalBundle = buildClientInjectionBundle({
    config: minimalCfg,
    sidecarBaseUrl: 'http://127.0.0.1:4000',
    authToken: 'test-tok'
  });
  assert.deepEqual(minimalBundle.activeSlices, []);
  assert.ok(minimalBundle.shellBytes < 25 * 1024, `Shell too big: ${minimalBundle.shellBytes}`);
  assert.equal(minimalBundle.code.includes('agy-keel-active-dock'), false);

  const fullCfg = normalizeConfig({
    modules: {
      memoryGuard: true,
      spotlight: true,
      telemetry: true,
      composerIndicators: true,
      workspaceUx: true,
      i18n: true
    },
    language: 'zh-CN'
  });
  const fullBundle = buildClientInjectionBundle({
    config: fullCfg,
    sidecarBaseUrl: 'http://127.0.0.1:4000',
    authToken: 'test-tok'
  });
  assert.deepEqual(fullBundle.activeSlices, ['spotlight', 'composer', 'ux', 'i18n']);
  assert.ok(fullBundle.totalBytes < 160 * 1024, `Full bundle should stay featherweight (<160KB), got ${fullBundle.totalBytes}`);
});

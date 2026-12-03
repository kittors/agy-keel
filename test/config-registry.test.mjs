import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  applyMemoryPreset,
  createConfigStore,
  exportConfigBundle,
  normalizeConfig,
  parseImportedConfigBundle
} from '../lib/core/config.mjs';
import { createModuleRegistry } from '../lib/core/registry.mjs';

test('config store persists atomically and validates export/import bundles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-cfg-'));
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
    const initial = store.get();
    assert.equal(initial.modules.memoryGuard, true);
    assert.equal(initial.modules.i18n, false);
    assert.equal(initial.spotlight.highlightStyle, 'pill');

    const updated = store.update({ currency: 'CNY', memory: applyMemoryPreset('compact') });
    assert.equal(updated.currency, 'CNY');
    assert.equal(updated.memory.gomemlimit, '2048MiB');
    assert.equal(updated.memory.gogc, '35');

    const bundle = exportConfigBundle(updated, '0.1.0');
    const parsed = parseImportedConfigBundle(JSON.stringify(bundle));
    assert.equal(parsed.currency, 'CNY');
    assert.equal(parsed.memory.gomemlimit, '2048MiB');

    assert.throws(() => parseImportedConfigBundle('{"format":"wrong"}'), /不支持的配置文件格式/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lazy module registry loads zero disabled modules and disposes on disable', async () => {
  const registry = createModuleRegistry();
  let disposed = 0;
  let started = 0;

  registry.register('alpha', {
    isEnabled: cfg => cfg.modules.memoryGuard,
    loader: async () => () => ({
      start: () => { started++; },
      dispose: () => { disposed++; }
    })
  });

  registry.register('beta', {
    isEnabled: cfg => cfg.modules.i18n,
    loader: async () => () => ({
      start: () => { started++; },
      dispose: () => { disposed++; }
    })
  });

  const cfg1 = normalizeConfig({ modules: { memoryGuard: true, i18n: false } });
  const r1 = await registry.reconcile(cfg1);
  assert.deepEqual(r1.loaded, ['alpha']);
  assert.equal(registry.isLoaded('alpha'), true);
  assert.equal(registry.isLoaded('beta'), false);
  assert.equal(registry.stats().beta.loadCount, 0);
  assert.equal(started, 1);

  const cfg2 = normalizeConfig({ modules: { memoryGuard: false, i18n: true } });
  const r2 = await registry.reconcile(cfg2);
  assert.deepEqual(r2.unloaded, ['alpha']);
  assert.deepEqual(r2.loaded, ['beta']);
  assert.equal(disposed, 1);
  assert.equal(registry.isLoaded('alpha'), false);
  assert.equal(registry.isLoaded('beta'), true);

  await registry.disposeAll();
  assert.equal(disposed, 2);
});

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  applyMemoryPreset,
  createConfigStore,
  exportConfigBundle,
  normalizeConfig,
  parseImportedConfigBundle
} from '../src/core/config.ts';
import { createModuleRegistry } from '../src/core/registry.ts';

test('config store persists atomically and validates export/import bundles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-cfg-'));
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
    const initial = store.get();
    assert.equal(initial.schemaVersion, 2);
    assert.equal(initial.modules.memoryGuard, true);
    assert.equal(initial.modules.spotlight, true);
    assert.equal(initial.modules.telemetry, true);
    assert.equal(initial.modules.composerIndicators, true);
    assert.equal(initial.modules.workspaceUx, true);
    assert.equal(initial.modules.i18n, true);
    assert.equal(initial.spotlight.highlightStyle, 'pill');

    const updated = store.update({ currency: 'CNY', memory: applyMemoryPreset('compact') });
    assert.equal(updated.currency, 'CNY');
    assert.equal(updated.memory.gomemlimit, '2048MiB');
    assert.equal(updated.memory.gogc, '35');

    const bundle = exportConfigBundle(updated, '0.2.0');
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

test('legacy v1 config auto-enables core modules once on upgrade and preserves explicit user opt-out afterwards', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-mig-'));
  try {
    const cfgPath = join(dir, 'config.json');
    // 模拟早期老版本磁盘配置（无 schemaVersion，且部分核心模块处于历史关闭态）
    writeFileSync(cfgPath, JSON.stringify({
      modules: {
        memoryGuard: false,
        spotlight: true,
        telemetry: false,
        composerIndicators: false,
        workspaceUx: true,
        i18n: false
      },
      currency: 'CNY'
    }));

    const store1 = createConfigStore({ configPath: cfgPath, dataDir: dir });
    const upgraded = store1.get();
    assert.equal(upgraded.schemaVersion, 2);
    assert.equal(upgraded.currency, 'CNY');
    assert.equal(upgraded.modules.memoryGuard, true);
    assert.equal(upgraded.modules.telemetry, true);
    assert.equal(upgraded.modules.composerIndicators, true);
    assert.equal(upgraded.modules.i18n, true);

    // 确认迁移结果已原子持久化为 schemaVersion: 2
    const persisted = JSON.parse(readFileSync(cfgPath, 'utf8')) as { schemaVersion: number; modules: Record<string, boolean> };
    assert.equal(persisted.schemaVersion, 2);
    assert.equal(persisted.modules.memoryGuard, true);

    // 升级完成后用户主动关闭某模块，下次重启加载必须严格尊重用户选择
    store1.update({ modules: { memoryGuard: false, i18n: false } });
    const store2 = createConfigStore({ configPath: cfgPath, dataDir: dir });
    const reloaded = store2.get();
    assert.equal(reloaded.schemaVersion, 2);
    assert.equal(reloaded.modules.memoryGuard, false);
    assert.equal(reloaded.modules.i18n, false);
    assert.equal(reloaded.modules.telemetry, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

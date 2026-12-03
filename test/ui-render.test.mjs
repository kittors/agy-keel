import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore } from '../lib/core/config.mjs';
import { startKeelMicrokernel } from '../sidecars/keel/main.mjs';

test('keel microkernel serves authenticated APIs, health, and Satin UI pages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-e2e-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
  // 测 E2E 仅开启轻配置，关闭后台重采集以加速测试
  configStore.save({
    modules: { memoryGuard: false, spotlight: false, telemetry: true, composerIndicators: true, workspaceUx: true, i18n: false }
  });

  const server = await startKeelMicrokernel({
    port: 0,
    authToken: 'secret-keel-token',
    enableCdpLoop: false,
    configStore
  });

  try {
    const health = await fetch(`${server.baseUrl}/health`).then(r => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.name, 'agy-keel');
    assert.equal(health.modules.memoryGuard.loaded, false);
    assert.equal(health.modules.telemetry.loaded, true);

    const unauth = await fetch(`${server.baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    const state = await fetch(`${server.baseUrl}/api/state`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json());
    assert.equal(state.config.modules.memoryGuard, false);

    const panelHtml = await fetch(`${server.baseUrl}/`).then(r => r.text());
    assert.ok(panelHtml.includes('<title>Keel</title>'));
    assert.ok(panelHtml.includes('sn-ld-matrix'));
    assert.ok(panelHtml.includes('data-tab="monitor"'));
    assert.ok(panelHtml.includes('data-tab="processes"'));
    assert.ok(panelHtml.includes('data-tab="usage"'));
    assert.ok(panelHtml.includes('data-tab="quota"'));
    assert.ok(panelHtml.includes('data-tab="requests"'));
    assert.equal(panelHtml.includes('data-tab="spotlight"'), false, 'aux panel should not render redundant spotlight tab');
    assert.equal(/border-left\s*:\s*[2-9]px/i.test(panelHtml), false);
    for (const m of panelHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => new Function(m[1]), 'aux-panel inline script must have valid JS syntax');
    }

    const usageRes = await fetch(`${server.baseUrl}/api/usage?range=month&account=all`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json());
    assert.equal(usageRes.available, true);
    assert.ok(Array.isArray(usageRes.accounts));
    assert.ok(Array.isArray(usageRes.sparkline));
    assert.ok(usageRes.gridHeatmap && Array.isArray(usageRes.gridHeatmap.cells));
    assert.ok(Array.isArray(usageRes.timeline));
    assert.ok(['hourly', 'daily'].includes(usageRes.timelineMode));

    const settingsHtml = await fetch(`${server.baseUrl}/settings?embedded=1`).then(r => r.text());
    assert.ok(settingsHtml.includes('按需模块注册表'));
    assert.ok(settingsHtml.includes('save-toast'));
    for (const m of settingsHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => new Function(m[1]), 'settings-view inline script must have valid JS syntax');
    }

    const launchdRes = await fetch(`${server.baseUrl}/api/memory/launchd`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json());
    assert.equal(typeof launchdRes.supported, 'boolean');

    const quotaRes = await fetch(`${server.baseUrl}/api/quota`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json());
    assert.equal(typeof quotaRes.available, 'boolean');
    assert.ok(Array.isArray(quotaRes.groups));

    const hotspotsRes = await fetch(`${server.baseUrl}/api/memory/hotspots`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json());
    assert.ok(Array.isArray(hotspotsRes.brainHotspots));

    const ackRes = await fetch(`${server.baseUrl}/api/spotlight/ack`, {
      method: 'POST',
      headers: { 'x-keel-token': 'secret-keel-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'conv-demo' })
    }).then(r => r.json());
    assert.equal(ackRes.ok, true);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

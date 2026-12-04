import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore } from '../src/core/config.ts';
import { startKeelMicrokernel } from '../sidecars/keel/main.ts';

test('keel microkernel serves authenticated APIs, health, Satin UI, and 4-stage stop micro-interactions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-e2e-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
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
    const health = await fetch(`${server.baseUrl}/health`).then(r => r.json()) as {
      ok: boolean;
      name: string;
      modules: { memoryGuard: { loaded: boolean }; telemetry: { loaded: boolean } };
    };
    assert.equal(health.ok, true);
    assert.equal(health.name, 'agy-keel');
    assert.equal(health.modules.memoryGuard.loaded, false);
    assert.equal(health.modules.telemetry.loaded, true);

    const unauth = await fetch(`${server.baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    const state = await fetch(`${server.baseUrl}/api/state`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json()) as { config: { modules: { memoryGuard: boolean } } };
    assert.equal(state.config.modules.memoryGuard, false);

    const panelHtml = await fetch(`${server.baseUrl}/`).then(r => r.text());
    assert.ok(panelHtml.includes('<title>Keel</title>'));
    assert.ok(panelHtml.includes('sn-ld-matrix'));
    assert.ok(panelHtml.includes('data-tab="monitor"'));
    assert.ok(panelHtml.includes('data-tab="processes"'));
    assert.ok(panelHtml.includes('data-tab="usage"'));
    assert.ok(panelHtml.includes('data-tab="quota"'));
    assert.ok(panelHtml.includes('data-tab="requests"'));
    assert.equal(panelHtml.includes('data-tab="spotlight"'), false);
    assert.equal(/border-left\s*:\s*[2-9]px/i.test(panelHtml), false);

    // 验证四阶段停止微交互与防截断硬约束
    assert.ok(panelHtml.includes('id="keel-toast"'));
    assert.ok(panelHtml.includes('keel-arm-pop'));
    assert.ok(panelHtml.includes('keel-arm-countdown'));
    assert.ok(panelHtml.includes('is-stop-armed'));
    assert.ok(panelHtml.includes('is-stopping'));
    assert.ok(panelHtml.includes('is-exiting'));
    assert.equal(/addEventListener\(\s*["']click["'][^)]*,\s*true\s*\)/.test(panelHtml), false);

    // 验证 Satin 视口统一扫光骨架、全页同构骨架屏与 NumberFlow 数值滚动微动效
    assert.ok(panelHtml.includes('background-attachment: fixed'));
    assert.ok(panelHtml.includes('@keyframes sn-sk'));
    assert.ok(panelHtml.includes('.sn-nf-col'));
    assert.ok(panelHtml.includes('createNumberFlow'));
    assert.ok(panelHtml.includes('nfUpdate'));
    assert.ok(panelHtml.includes('staggerReveal'));
    assert.ok(panelHtml.includes('SKEL_GRACE_MS'));
    assert.ok(panelHtml.includes('id="monitor-skel"'));
    assert.ok(panelHtml.includes('id="proc-skel"'));
    assert.ok(panelHtml.includes('buildUsageSkeletonHtml'));
    assert.ok(panelHtml.includes('buildRequestsSkeletonHtml'));
    assert.ok(panelHtml.includes('buildQuotaSkeletonHtml'));
    assert.ok(panelHtml.includes('buildMonitorSkeletonHtml'));
    assert.ok(panelHtml.includes('buildProcessesSkeletonHtml'));

    for (const m of panelHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => new Function(m[1]), 'aux-panel inline script must have valid JS syntax');
    }

    const usageRes = await fetch(`${server.baseUrl}/api/usage?range=month&account=all`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json()) as {
      available: boolean;
      accounts: unknown[];
      sparkline: unknown[];
      gridHeatmap: { cells: unknown[] };
      timeline: unknown[];
      timelineMode: string;
    };
    assert.equal(usageRes.available, true);
    assert.ok(Array.isArray(usageRes.accounts));
    assert.ok(Array.isArray(usageRes.sparkline));
    assert.ok(usageRes.gridHeatmap && Array.isArray(usageRes.gridHeatmap.cells));
    assert.ok(Array.isArray(usageRes.timeline));
    assert.ok(['hourly', 'daily'].includes(usageRes.timelineMode));

    const settingsHtml = await fetch(`${server.baseUrl}/settings?embedded=1`).then(r => r.text());
    assert.ok(settingsHtml.includes('按需模块注册表'));
    assert.ok(settingsHtml.includes('save-toast'));
    assert.ok(settingsHtml.includes('data-skel="settings"'));
    assert.ok(settingsHtml.includes('sn-sk-pill'));
    assert.ok(settingsHtml.includes('background-attachment: fixed'));
    for (const m of settingsHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => new Function(m[1]), 'settings-view inline script must have valid JS syntax');
    }

    const launchdRes = await fetch(`${server.baseUrl}/api/memory/launchd`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json()) as { supported: boolean };
    assert.equal(typeof launchdRes.supported, 'boolean');

    const quotaRes = await fetch(`${server.baseUrl}/api/quota`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json()) as { available: boolean; groups: unknown[] };
    assert.equal(typeof quotaRes.available, 'boolean');
    assert.ok(Array.isArray(quotaRes.groups));

    const hotspotsRes = await fetch(`${server.baseUrl}/api/memory/hotspots`, {
      headers: { 'x-keel-token': 'secret-keel-token' }
    }).then(r => r.json()) as { brainHotspots: unknown[] };
    assert.ok(Array.isArray(hotspotsRes.brainHotspots));

    const ackRes = await fetch(`${server.baseUrl}/api/spotlight/ack`, {
      method: 'POST',
      headers: { 'x-keel-token': 'secret-keel-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'conv-demo' })
    }).then(r => r.json()) as { ok: boolean };
    assert.equal(ackRes.ok, true);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

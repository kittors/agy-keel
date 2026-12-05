import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_CONFIG } from '../src/core/config-defaults.ts';
import { createConfigStore } from '../src/core/config.ts';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { runSafeMemoryRelief } from '../src/modules/memory-guard/relieve.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';
import { renderAuxClientUtilsScript } from '../src/ui/aux-panel/client-utils.ts';
import { startKeelMicrokernel } from '../sidecars/keel/main.ts';

test('default overview range is today across config defaults, UI bootstrap, and /api/usage', async () => {
  assert.equal(DEFAULT_CONFIG.overviewRange, 'today');

  const html = renderAuxPanelHtml({ authToken: 't', version: '0.4.4' });
  assert.ok(html.includes('let usageRange = "today";'));
  assert.ok(html.includes('return RANGE_LABELS[usageRange] || "今日";'));

  const dir = mkdtempSync(join(tmpdir(), 'keel-v044-range-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
  configStore.save({
    modules: { memoryGuard: false, spotlight: false, telemetry: true, composerIndicators: false, workspaceUx: false, i18n: false }
  });
  const server = await startKeelMicrokernel({ port: 0, authToken: 'tok-v044', enableCdpLoop: false, configStore });
  try {
    const usage = await fetch(`${server.baseUrl}/api/usage?account=all`, {
      headers: { 'x-keel-token': 'tok-v044' }
    }).then(r => r.json()) as { available: boolean; range: string };
    assert.equal(usage.available, true);
    assert.equal(usage.range, 'today');
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('TPS formats with t/s unit and 4-tier color scale; TTFT formats with 4-tier color scale in requests & usage UI', () => {
  const utilsSrc = renderAuxClientUtilsScript(JSON.stringify({ token: '', initialTab: 'usage', icons: {}, brands: {}, runtimes: {} }));
  const fn = new Function('location', `${utilsSrc}\nreturn { fmtTps, tpsToneClass, fmtTtft, ttftToneClass };`) as (loc: { search: string }) => {
    fmtTps: (v: unknown, d?: number) => string;
    tpsToneClass: (v: unknown) => string;
    fmtTtft: (ms: unknown) => string;
    ttftToneClass: (ms: unknown) => string;
  };
  const { fmtTps, tpsToneClass, fmtTtft, ttftToneClass } = fn({ search: '' });

  assert.equal(fmtTps(531, 0), '531 t/s');
  assert.equal(fmtTps(145.24, 1), '145.2 t/s');
  assert.equal(fmtTps(0, 0), '--');

  assert.equal(tpsToneClass(531), 'tone-ok');
  assert.equal(tpsToneClass(200), 'tone-ok');
  assert.equal(tpsToneClass(147), 'tone-info');
  assert.equal(tpsToneClass(72), 'tone-warn');
  assert.equal(tpsToneClass(32), 'tone-crit');
  assert.equal(tpsToneClass(0), '');

  assert.equal(fmtTtft(850), '850ms');
  assert.equal(fmtTtft(6240), '6.2s');
  assert.equal(ttftToneClass(1800), 'tone-ok');
  assert.equal(ttftToneClass(6200), 'tone-info');
  assert.equal(ttftToneClass(11200), 'tone-warn');
  assert.equal(ttftToneClass(18500), 'tone-crit');
  assert.equal(ttftToneClass(0), '');

  const html = renderAuxPanelHtml({ authToken: 't', version: '0.4.4' });
  assert.ok(html.includes('.keel-req-metrics'));
  assert.ok(html.includes('.tone-info'));
  assert.ok(html.includes('首 Token 延迟'));
  assert.ok(html.includes('首 \' + esc(ttftTxt)'));
  assert.ok(html.includes('fmtTps(t.avgTps, 1)'));
});

test('runSafeMemoryRelief reuses fresh snapshot, runs maintenance in fast mode, and reports honest GC-only reclamation', async () => {
  const refreshOpts: Array<Record<string, unknown> | undefined> = [];
  const maintOpts: Array<Record<string, unknown> | undefined> = [];
  const alerts: string[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  const cachedBefore = {
    ts: nowSec - 2,
    ag_total_mb: 7200,
    language_server: { mem_mb: 3020 },
    sidecars: [{ pid: 201, name: 'agy-keel', isSelf: true, restartable: false, mem_mb: 58 }]
  };

  const res = await runSafeMemoryRelief({
    getMemoryConfig: () => ({ sidecarMemWarnMb: 260, lsMemWarnMb: 3200 } as never),
    getLatestSnapshot: () => cachedBefore as never,
    refresh: async opts => {
      refreshOpts.push(opts);
      return {
        ts: nowSec,
        ag_total_mb: 6850, // 模拟无关派生任务自然下降 350 MB，但未重启任何进程
        language_server: { mem_mb: 3018 },
        sidecars: cachedBefore.sidecars
      } as never;
    },
    triggerGc: async () => ({ ok: true, reclaimedMb: 24.6, pagesProcessed: 5 }),
    runMaintenance: async opts => {
      maintOpts.push(opts as Record<string, unknown>);
      return { archivedBrains: [], archivedCliDbs: [], orphansCleaned: [], launcherHealed: null };
    },
    restartSidecar: () => ({ ok: false }),
    appendAlert: (_lv, msg) => { alerts.push(msg); }
  });

  assert.equal(refreshOpts.length, 1, 'should reuse fresh cached snapshot and only run one lightweight after-refresh');
  assert.equal(refreshOpts[0]?.includeHotspots, false);
  assert.equal(maintOpts[0]?.fast, true);
  assert.equal(res.realDropMb, 350);
  assert.equal(res.reclaimedTotalMb, 24.6, 'must not attribute unrelated process fluctuation as relief gain when no process was restarted');
  assert.ok(res.snapshot && res.snapshot.ag_total_mb === 6850);
  assert.ok(res.summary.includes('释放页面堆 25 MB'));
  assert.ok(res.summary.includes('Go 进程无法外部强制 GC'));
  assert.ok(alerts[0]?.includes('释放页面堆 25 MB'));

  // 同时验证未配置 GOMEMLIMIT 时核心引擎告警会明确告知原因
  const health = evaluateHealth(
    {
      language_server: {
        pid: 100, mem_mb: 3300, rss_mb: 3300, cmprs_mb: 0, age_sec: 1000, etime: '00:16:40',
        total_fds: 1200, closed_sockets: 0, brain_fds: 200, conv_db_fds: 200, cli_conv_fds: 0,
        max_dup_db: 1, max_dup_db_name: '', has_gomemlimit: false, gomemlimit_value: ''
      }
    },
    { lsMemWarnMb: 3200, lsMemCritMb: 4500 }
  );
  assert.equal(health.status, 'WARN');
  assert.ok(health.alert_details[0]?.detail.includes('未注入启动器内存上限'));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { runSafeMemoryRelief } from '../src/modules/memory-guard/relieve.ts';
import { sweepMaxConcurrency } from '../src/modules/telemetry/concurrency.ts';
import { isAllowedReleaseUrl } from '../src/core/updater-apply.ts';
import { splitBilingualReleaseNotes } from '../src/core/updater.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('evaluateHealth avoids false-positive warn when cooling within active GOMEMLIMIT and offers one-click relieve action', () => {
  const cooling = evaluateHealth(
    {
      language_server: {
        pid: 100, mem_mb: 2336, rss_mb: 2336, cmprs_mb: 0, age_sec: 33840, etime: '09:24:00',
        total_fds: 1834, closed_sockets: 0, brain_fds: 791, conv_db_fds: 446, cli_conv_fds: 0,
        max_dup_db: 1, max_dup_db_name: '', has_gomemlimit: true, gomemlimit_value: '3072MiB'
      },
      growth_mb_per_hour: -782
    },
    { gomemlimit: '2048MiB', lsMemWarnMb: 2200, lsMemCritMb: 3200 }
  );
  assert.equal(cooling.status, 'HEALTHY');
  assert.equal(cooling.warnings.length, 0);

  const rising = evaluateHealth(
    {
      language_server: {
        pid: 100, mem_mb: 2700, rss_mb: 2700, cmprs_mb: 0, age_sec: 33840, etime: '09:24:00',
        total_fds: 1834, closed_sockets: 0, brain_fds: 791, conv_db_fds: 446, cli_conv_fds: 0,
        max_dup_db: 1, max_dup_db_name: '', has_gomemlimit: true, gomemlimit_value: '3072MiB'
      },
      growth_mb_per_hour: 240
    },
    { gomemlimit: '2048MiB', lsMemWarnMb: 2200, lsMemCritMb: 3200 }
  );
  assert.equal(rising.status, 'WARN');
  assert.equal(rising.alert_details[0]?.actionType, 'tab');
  assert.equal(rising.alert_details[0]?.actionLabel, '查看进程');
});

test('runSafeMemoryRelief reclaims memory without touching language_server or active sessions', async () => {
  let refreshCount = 0;
  const restarted: unknown[] = [];
  const alerts: string[] = [];
  const res = await runSafeMemoryRelief({
    getMemoryConfig: () => ({ sidecarMemWarnMb: 260 } as never),
    refresh: async () => {
      refreshCount += 1;
      return {
        ag_total_mb: refreshCount === 1 ? 4620 : 4290,
        language_server: { mem_mb: 2330 },
        sidecars: [
          { pid: 201, name: 'agy-keel', isSelf: true, restartable: false, mem_mb: 50 },
          { pid: 202, name: 'heavy-plugin', isSelf: false, restartable: true, mem_mb: 340 }
        ]
      } as never;
    },
    triggerGc: async () => ({ ok: true, reclaimedMb: 180, pagesProcessed: 4 }),
    runMaintenance: async () => ({ archivedBrains: [{ id: 1 }], archivedCliDbs: [], orphansCleaned: [{ pid: 999 }], launcherHealed: { healed: true } }),
    restartSidecar: pid => { restarted.push(pid); return { ok: true }; },
    appendAlert: (_lv, msg) => { alerts.push(msg); }
  });

  assert.equal(res.ok, true);
  assert.equal(res.activeSessionsPreserved, true);
  assert.equal(res.reclaimedTotalMb, 330);
  assert.equal(res.archivedCount, 1);
  assert.equal(res.orphansCleanedCount, 1);
  assert.equal(res.sidecarsRestarted, 1);
  assert.equal(res.launcherSynced, true);
  assert.deepEqual(restarted, [202]);
  assert.ok(alerts[0]?.includes('活跃会话零中断'));
});

test('sweepMaxConcurrency computes exact overlapping concurrency peak', () => {
  const peak = sweepMaxConcurrency([
    [1000, 5000],
    [2000, 6000],
    [2500, 4000],
    [5500, 9000],
    [9500, 12000]
  ]);
  assert.equal(peak, 3);
  assert.equal(sweepMaxConcurrency([]), 0);
});

test('splitBilingualReleaseNotes extracts zh/en sections and enforces strict GitHub HTTPS whitelist', () => {
  const bi = splitBilingualReleaseNotes(
    '<!-- lang:zh -->\n## 新增功能\n- 骨架屏\n<!-- /lang:zh -->\n<!-- lang:en -->\n## What\'s New\n- Skeleton loading\n<!-- /lang:en -->'
  );
  assert.ok(bi.zh.includes('骨架屏'));
  assert.ok(!bi.zh.includes('Skeleton loading'));
  assert.ok(bi.en.includes('Skeleton loading'));
  assert.ok(!bi.en.includes('骨架屏'));

  assert.equal(isAllowedReleaseUrl('https://github.com/kittors/agy-keel/releases/download/v0.4.0/agy-keel.tar.gz'), true);
  assert.equal(isAllowedReleaseUrl('https://objects.githubusercontent.com/file.tar.gz'), true);
  assert.equal(isAllowedReleaseUrl('http://github.com/kittors/agy-keel/file.tar.gz'), false);
  assert.equal(isAllowedReleaseUrl('https://evil.example.com/file.tar.gz'), false);
});

test('i18n slices cover newly reported Antigravity 2.38 App & Appearance settings under 32 KB', () => {
  const s = buildRemoteClientSlice('i18n-settings');
  const e = buildRemoteClientSlice('i18n-ext');
  assert.ok(s && s.bytes < 32 * 1024, `i18n-settings bytes=${s?.bytes}`);
  assert.ok(e && e.bytes < 32 * 1024, `i18n-ext bytes=${e?.bytes}`);
  for (const key of [
    'Notification settings',
    'Open System Preferences',
    'Version',
    'Contrast',
    'Strong',
    'Font',
    'System UI',
    'Seasonal touches',
    'Small holiday details through Jan 1',
    'Preset',
    'Default Light',
    'Background',
    'Foreground',
    'Accent'
  ]) {
    assert.ok(s.code.includes(key), `i18n-settings missing key: ${key}`);
  }
});

test('Aux Panel and Settings UI include concurrency pill, exact tooltips, relieve button, and Markdown updater', () => {
  const aux = renderAuxPanelHtml({ authToken: 't', version: '0.4.0' });
  assert.ok(aux.includes('keel-rpm-pill'));
  assert.ok(aux.includes('req-sum-rpm'));
  assert.ok(aux.includes('btn-silent-purge'));
  assert.ok(aux.includes('/api/memory/purge-silent'));
  assert.ok(aux.includes('quick-reclaim-bar'));
  assert.ok(aux.includes('fmtExactCostTip'));
  assert.ok(aux.includes('settings-upd-dot'));

  const settings = renderSettingsViewHtml({ authToken: 't', version: '0.4.0' });
  assert.ok(settings.includes('renderReleaseMarkdown'));
  assert.ok(settings.includes('/api/updates/apply'));
  assert.ok(settings.includes('resolveUpdateLocale'));
  for (const m of settings.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => new Function(m[1]));
  }
});

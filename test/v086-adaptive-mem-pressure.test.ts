import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import {
  buildQuickReclaimSummary,
  computeAdaptiveMemoryThresholds,
  evaluateMemoryPressure
} from '../src/modules/memory-guard/mem-pressure.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('computeAdaptiveMemoryThresholds scales smoothly across 8GB..256GB RAM tiers and respects compact preset', () => {
  const t8 = computeAdaptiveMemoryThresholds(8 * 1024);
  const t16 = computeAdaptiveMemoryThresholds(16 * 1024);
  const t24 = computeAdaptiveMemoryThresholds(24 * 1024);
  const t32 = computeAdaptiveMemoryThresholds(32 * 1024);
  const t64 = computeAdaptiveMemoryThresholds(64 * 1024);
  const t128 = computeAdaptiveMemoryThresholds(128 * 1024);
  const t256 = computeAdaptiveMemoryThresholds(256 * 1024);

  assert.equal(t8.warnMb, 2048);
  assert.equal(t8.critMb, 3072);
  assert.equal(t16.warnMb, 4096);
  assert.equal(t16.critMb, 6144);
  assert.equal(t24.warnMb, Math.round(5.5 * 1024));
  assert.equal(t32.warnMb, 7 * 1024);
  assert.equal(t32.critMb, 11 * 1024);
  assert.equal(t64.warnMb, 12 * 1024);
  assert.equal(t64.critMb, 20 * 1024);
  assert.equal(t128.warnMb, 16 * 1024);
  assert.equal(t128.critMb, 26 * 1024);
  assert.equal(t256.warnMb, t128.warnMb, 'ultra-large RAM workstations still cap runaway leak ceiling');
  assert.equal(t256.critMb, t128.critMb);

  const t32Compact = computeAdaptiveMemoryThresholds(32 * 1024, { preset: 'compact' });
  assert.ok(t32Compact.warnMb < t32.warnMb && t32Compact.critMb < t32.critMb);
});

test('evaluateHealth and evaluateMemoryPressure keep 6.15GB calm on 32GB/64GB machines but flag 16GB/8GB accurately', () => {
  const commonSnap = {
    ag_total_mb: 6298, // 6.15 GB
    ag_core_mb: 6298,
    ag_main_mb: 320,
    gpu_mb: 740,
    renderers: { count: 4, total_mb: 1770, max_mb: 1100 },
    swap: { total_mb: 7168, used_mb: 6062, free_mb: 1106 },
    language_server: {
      pid: 1001,
      etime: '2-11:00:00',
      age_sec: 212400,
      mem_mb: 3279,
      rss_mb: 2900,
      cmprs_mb: 379,
      has_gomemlimit: true,
      gomemlimit_value: '2048MiB',
      total_fds: 2485,
      closed_sockets: 0,
      brain_fds: 1209,
      conv_db_fds: 682,
      cli_conv_fds: 0,
      max_dup_db: 2,
      max_dup_db_name: ''
    },
    growth_mb_per_hour: -120
  };

  // 32 GB 设备：6.15 GB 仅占 19%，完全正常且不误报红点/警告
  const res32 = evaluateHealth({ ...commonSnap, sys_mem: { total_mb: 32 * 1024, free_mb: 8192 } });
  assert.equal(res32.mem_pressure.level, 'normal');
  assert.equal(res32.status, 'HEALTHY');
  assert.equal(res32.mem_pressure.app_pct, 19);

  // 64 GB 设备：6.15 GB 仅占 10%，完全正常
  const res64 = evaluateHealth({ ...commonSnap, sys_mem: { total_mb: 64 * 1024, free_mb: 24576 } });
  assert.equal(res64.mem_pressure.level, 'normal');
  assert.equal(res64.status, 'HEALTHY');
  assert.equal(res64.mem_pressure.app_pct, 10);

  // 16 GB 设备：6.15 GB 占 38%，达到吃紧线（6.0 GB）触发 high / CRITICAL
  const res16 = evaluateHealth({ ...commonSnap, sys_mem: { total_mb: 16 * 1024, free_mb: 1200 } });
  assert.equal(res16.mem_pressure.level, 'high');
  assert.equal(res16.status, 'CRITICAL');

  // 8 GB 设备：即便应用只占 3.2 GB（单项未破 3200 MB），依然准确判定为吃紧
  const res8 = evaluateHealth({
    ag_total_mb: 3280,
    sys_mem: { total_mb: 8 * 1024, free_mb: 400 },
    swap: { total_mb: 4096, used_mb: 2800, free_mb: 1296 }
  });
  assert.equal(res8.mem_pressure.level, 'high');
  assert.equal(res8.status, 'CRITICAL');
});

test('evaluateMemoryPressure boosts pressure one tier on large-RAM hosts when system swap is genuinely saturated', () => {
  const calm64 = evaluateMemoryPressure({
    ag_total_mb: 5200,
    sys_mem: { total_mb: 64 * 1024, free_mb: 20480 },
    swap: { total_mb: 8192, used_mb: 2400, free_mb: 5792 }
  });
  assert.equal(calm64.level, 'normal');
  assert.equal(calm64.swap_boosted, false);

  const saturated64 = evaluateMemoryPressure({
    ag_total_mb: 5200,
    sys_mem: { total_mb: 64 * 1024, free_mb: 512 },
    swap: { total_mb: 24576, used_mb: 18432, free_mb: 6144 }
  });
  assert.equal(saturated64.level, 'elevated');
  assert.equal(saturated64.swap_elevated, true);
  assert.equal(saturated64.swap_boosted, true);
  assert.ok(saturated64.reason.includes('虚拟内存吃紧'));
});

test('buildQuickReclaimSummary collects closable webviews, render cache, hot sidecar, high tasks, and disk hotspots', () => {
  const summary = buildQuickReclaimSummary(
    {
      renderers: { count: 4, total_mb: 1750, max_mb: 1200 },
      gpu_mb: 1020,
      closable_webviews: { count: 3, duplicate_count: 1, external_count: 2, local_count: 1, titles: ['Preview'] },
      sidecars: [
        {
          pid: 901, ppid: 100, name: 'agy-keel', label: 'Keel', cwd: '/tmp', ports: [],
          cpu_pct: 1, mem_mb: 60, rss_mb: 60, cmprs_mb: 0, etime: '01:00:00', age_sec: 3600,
          isSelf: true, isOrphan: false, restartable: false
        },
        {
          pid: 902, ppid: 100, name: 'heavy-plugin', label: '重型插件', cwd: '/tmp', ports: [],
          cpu_pct: 2, mem_mb: 420, rss_mb: 400, cmprs_mb: 20, etime: '02:00:00', age_sec: 7200,
          isSelf: false, isOrphan: false, restartable: true
        }
      ],
      session_tasks: {
        count: 1, total_count: 1, listening_count: 1, total_mb: 1450, tree_total_mb: 1450, max_mb: 1450,
        items: [
          {
            pid: 501, ppid: 100, source: 'session-tree', name: 'next dev', summary: 'Next 开发服',
            category: 'web', service_group: 'web', service_group_label: '开发服务', service_group_short: '服务',
            icon: 'globe', runtime: 'node', runtime_label: 'Node', cmd: 'next dev', cwd: '/tmp/app',
            matched_workspace: '/tmp/app', ports: [], cpu_pct: 3, mem_mb: 1450, cmprs_mb: 0, rss_mb: 1450,
            etime: '01:20:00', age_sec: 4800, stoppable: true, conversation_id: 'c1',
            conversation_title: 'App', conversation_status: 'active', project_name: 'app'
          }
        ],
        groups: [],
        project_groups: []
      }
    },
    {
      brainHotspots: [],
      eligibleBrainCount: 2,
      eligibleBrainMb: 340,
      staleCliDbsCount: 3,
      staleCliDbsMb: 48
    }
  );

  assert.equal(summary.closable_webviews, 3);
  assert.equal(summary.duplicate_webviews, 1);
  assert.equal(summary.render_cache_mb, 2770);
  assert.deepEqual(summary.hot_sidecar, { pid: 902, name: 'heavy-plugin', label: '重型插件', mem_mb: 420 });
  assert.deepEqual(summary.high_tasks, { count: 1, total_mb: 1450 });
  assert.deepEqual(summary.archivable_disk, { brain_count: 2, cli_db_count: 3, total_mb: 388 });
});

test('aux-panel client script parses cleanly and places quick-reclaim actions inside the hero card', () => {
  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.8.6', initialTab: 'monitor' });
  const heroIdx = html.indexOf('class="mg-card mg-hero-card"');
  const purgeIdx = html.indexOf('id="btn-silent-purge"');
  const healthCardIdx = html.indexOf('class="mg-card mg-health-card"');
  assert.ok(heroIdx > 0 && purgeIdx > heroIdx && purgeIdx < healthCardIdx, 'quick reclaim buttons must sit inside the top hero card above health rows');
  assert.ok(html.includes('const dotLevel = (pLevel === "high" || hasHardCrit) ? "CRITICAL" : (pLevel === "elevated" ? "WARN" : "HEALTHY");'), 'monitor tab dot should stay strictly synchronized with adaptive memory pressure level and hard criticals');

  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => new Function(m[1]));
  }
});

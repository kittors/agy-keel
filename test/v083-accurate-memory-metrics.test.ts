import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGrowthSlopeMbPerHour, sanitizeMetricHistory } from '../src/modules/memory-guard/parsers.ts';
import { purgeMemorySilentlyOp } from '../src/modules/memory-guard/ui-memory-ops.ts';
import type { MemorySnapshot } from '../src/types/memory.ts';

function fakeSnap(overrides: Partial<MemorySnapshot> = {}): MemorySnapshot {
  return {
    timestamp: new Date().toISOString(),
    ts: Math.floor(Date.now() / 1000),
    ag_total_mb: 7500,
    ag_core_mb: 5800,
    self_mem_mb: 55,
    mem_source: 'footprint',
    swap: { total_mb: 9216, used_mb: 7800, free_mb: 1416 },
    language_server: {
      pid: 88331,
      etime: '02-09:00:00',
      age_sec: 205200,
      mem_mb: 3270,
      cmprs_mb: 2100,
      rss_mb: 1100,
      has_gomemlimit: true,
      gomemlimit_value: '2048MiB',
      total_fds: 2420,
      closed_sockets: 0,
      brain_fds: 1192,
      conv_db_fds: 642,
      cli_conv_fds: 20,
      max_dup_db: 2,
      max_dup_db_name: 'a.db'
    },
    ag_main_mb: 150,
    gpu_mb: 915,
    renderers: { count: 10, total_mb: 2600, max_mb: 1788 },
    sidecars: [],
    mcps: [],
    session_tasks: { count: 0, total_count: 0, listening_count: 0, total_mb: 0, tree_total_mb: 0, max_mb: 0, items: [], groups: [], project_groups: [] },
    rpc_listconv_rpm: 0,
    active_conversations_15m: 1,
    hooks_health: { ok: true, issue: '', issues: [] },
    launcher_guard: {},
    status: 'WARN',
    warnings: [],
    criticals: [],
    alert_details: [],
    ...overrides
  };
}

test('sanitizeMetricHistory strips single-frame top-timeout RSS V-dips while keeping genuine sustained drops', () => {
  const baseTs = 1796739300;
  // 真实复现 22:18:55 的单帧 RSS 假深坑：3326 -> 974.2 -> 3318
  const withFakeDip = [
    { ts: baseTs, ls_mem_mb: 3301 },
    { ts: baseTs + 30, ls_mem_mb: 3326 },
    { ts: baseTs + 55, ls_mem_mb: 974.2 },
    { ts: baseTs + 80, ls_mem_mb: 3318 },
    { ts: baseTs + 110, ls_mem_mb: 3290 }
  ];
  const sanitized = sanitizeMetricHistory(withFakeDip);
  assert.equal(sanitized.length, 4);
  assert.ok(sanitized.every(p => p.ls_mem_mb > 3000));

  // 真实重启应用后持续下降绝不能被误滤
  const genuineRestart = [
    { ts: baseTs, ls_mem_mb: 3300 },
    { ts: baseTs + 30, ls_mem_mb: 610 },
    { ts: baseTs + 60, ls_mem_mb: 625 },
    { ts: baseTs + 90, ls_mem_mb: 640 }
  ];
  assert.equal(sanitizeMetricHistory(genuineRestart).length, 4);
});

test('computeGrowthSlopeMbPerHour resists trailing RSS drop glitch instead of reporting -14288 MB/h', () => {
  const t0 = 1796739000;
  const pts = [
    { ts: t0, ls_mem_mb: 3280 },
    { ts: t0 + 180, ls_mem_mb: 3300 },
    { ts: t0 + 360, ls_mem_mb: 3310 },
    { ts: t0 + 480, ls_mem_mb: 3326 },
    { ts: t0 + 505, ls_mem_mb: 974.2 }
  ];
  const slope = computeGrowthSlopeMbPerHour(pts);
  assert.ok(Math.abs(slope) < 500, `Expected calm real slope, got ${slope} MB/h`);
});

test('purgeMemorySilentlyOp never fabricates GB drop when metric source degrades from footprint to rss', async () => {
  const before = fakeSnap({ mem_source: 'footprint', renderers: { count: 10, total_mb: 2600, max_mb: 1788 }, gpu_mb: 915 });
  const afterDegraded = fakeSnap({ mem_source: 'rss', renderers: { count: 10, total_mb: 480, max_mb: 360 }, gpu_mb: 199 });
  const res = await purgeMemorySilentlyOp({
    cdpHub: {
      runSilentMemoryPurge: async () => ({ ok: true, purgedWebviews: 0, purgedTitles: [], sweptTargets: 3, jsReclaimedMb: 4, nodesReclaimed: 120 })
    } as never,
    getLatestSnapshot: () => before,
    refresh: async () => afterDegraded,
    appendAlert: () => {}
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.realDropMb, 0);
    assert.equal(res.effectiveDropMb, 0);
    assert.ok(res.summary.includes('采样暂忙'));
  }
});

test('purgeMemorySilentlyOp honestly explains primary memory owner when no zombie webviews exist', async () => {
  const before = fakeSnap({ mem_source: 'footprint', renderers: { count: 10, total_mb: 1800, max_mb: 1500 }, gpu_mb: 800 });
  const after = fakeSnap({ mem_source: 'footprint', renderers: { count: 10, total_mb: 1796, max_mb: 1496 }, gpu_mb: 799 });
  const res = await purgeMemorySilentlyOp({
    cdpHub: {
      runSilentMemoryPurge: async () => ({ ok: true, purgedWebviews: 0, purgedTitles: [], sweptTargets: 2, jsReclaimedMb: 5, nodesReclaimed: 80 })
    } as never,
    getLatestSnapshot: () => before,
    refresh: async () => after,
    appendAlert: () => {}
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.realDropMb, 5);
    assert.ok(res.summary.includes('后台已无僵尸网页'));
    assert.ok(res.summary.includes('核心引擎'));
  }
});

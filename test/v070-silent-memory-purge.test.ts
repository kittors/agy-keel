import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeWebviewDedupKey, summarizeClosableWebviews } from '../src/core/cdp-memory-purge.ts';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('summarizeClosableWebviews detects duplicate dashboards and ignores protected Antigravity hub/plugin pages', () => {
  const targets = [
    { id: '1', type: 'page', title: 'Antigravity Hub', url: 'https://127.0.0.1:52699/c/abc', webSocketDebuggerUrl: 'ws://127.0.0.1:1/1' },
    { id: '2', type: 'page', title: '国网安徽电力', url: 'http://127.0.0.1:19151/dwqskScgk/v2/index.html#/', webSocketDebuggerUrl: 'ws://127.0.0.1:1/2' },
    { id: '3', type: 'page', title: '国网安徽电力', url: 'http://127.0.0.1:19151/dwqskScgk/v2/index.html#/?sbPlan=1', webSocketDebuggerUrl: 'ws://127.0.0.1:1/3' },
    { id: '4', type: 'page', title: 'Liquid Glass', url: 'https://liquidglass.onemorethink.dev/docs', webSocketDebuggerUrl: 'ws://127.0.0.1:1/4' },
    { id: '5', type: 'page', title: 'Liquid Glass', url: 'https://liquidglass.onemorethink.dev/docs/', webSocketDebuggerUrl: 'ws://127.0.0.1:1/5' },
    { id: '6', type: 'iframe', title: 'Keel', url: 'plugin://agy-keel--keel-52726/', webSocketDebuggerUrl: 'ws://127.0.0.1:1/6' }
  ];
  assert.equal(normalizeWebviewDedupKey(targets[1].url), normalizeWebviewDedupKey(targets[2].url));
  assert.equal(normalizeWebviewDedupKey(targets[3].url), normalizeWebviewDedupKey(targets[4].url));
  const summary = summarizeClosableWebviews(targets);
  assert.equal(summary.count, 4);
  assert.equal(summary.duplicate_count, 2);
  assert.equal(summary.local_count, 2);
  assert.equal(summary.external_count, 2);
});

test('evaluateHealth avoids false warning on steady 2GB-capped engine and prioritizes silent purge for bloated webviews', () => {
  const res = evaluateHealth(
    {
      ag_total_mb: 10300,
      growth_mb_per_hour: 40,
      gpu_mb: 1730,
      language_server: {
        pid: 88331, etime: '1-13:08:00', age_sec: 133680, mem_mb: 2510, rss_mb: 650, cmprs_mb: 1860,
        has_gomemlimit: true, gomemlimit_value: '2048MiB', total_fds: 2182, closed_sockets: 0,
        brain_fds: 984, conv_db_fds: 608, open_conv_db_count: 140, cli_conv_fds: 0, max_dup_db: 2, max_dup_db_name: ''
      },
      renderers: { count: 14, total_mb: 5520, max_mb: 2790 },
      closable_webviews: {
        count: 9,
        duplicate_count: 3,
        external_count: 4,
        local_count: 5,
        titles: ['国网安徽电力全时空生产管控平台', 'Introduction — Liquid Glass UI', '合肥市域地图变电站图文收集表']
      }
    },
    { gomemlimit: '2048MiB', lsMemWarnMb: 2200, lsMemCritMb: 3200, rendererMemWarnMb: 2400 }
  );

  // 核心引擎 2.51 GB 在 2 GB 限额稳态包络（2764 MB）内不应误报逼重启
  assert.equal(res.alert_details.some(a => a.title.includes('核心引擎')), false);
  assert.equal(res.alert_details[0]?.actionType, 'purge-silent');
  assert.equal(res.alert_details[0]?.actionLabel, '无感释放');
  assert.ok(res.alert_details[0]?.metrics?.some(m => m.label === '可清后台页' && m.value === '9 个'));
  assert.ok(res.alert_details[0]?.metrics?.some(m => m.label === '重复副本' && m.value === '3 个'));
});

test('aux-panel ships zero-restart silent purge UI, trend signature memoization, and zero-size iframe hibernation', () => {
  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.7.0', initialTab: 'monitor' });
  assert.ok(html.includes('id="btn-silent-purge"'));
  assert.ok(html.includes('无感释放内存'));
  assert.ok(html.includes('lastTrendSig'));
  assert.ok(html.includes('window.innerWidth > 20 && window.innerHeight > 20'));
  assert.ok(html.includes('setupPanelVisibilityHibernation'));
});

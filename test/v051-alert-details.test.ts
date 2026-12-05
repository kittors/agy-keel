import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('evaluateHealth enriches FD alert with handle breakdown, top hotspot titles, and settings secondary action', () => {
  const convMap = new Map([
    ['conv-alpha-1111', { title: '合肥地图标牌修改', projectName: 'quantum' }],
    ['conv-beta-2222', { title: 'Antigravity 内存溢出修复', projectName: 'agy-keel' }],
    ['conv-gamma-3333', { title: '离线沙盒排查', projectName: 'quantum' }]
  ]);
  const res = evaluateHealth(
    {
      language_server: {
        pid: 78226,
        etime: '1-04:12:00',
        age_sec: 101520,
        mem_mb: 2980,
        rss_mb: 2650,
        cmprs_mb: 330,
        has_gomemlimit: true,
        gomemlimit_value: '3072MiB',
        total_fds: 3082,
        closed_sockets: 0,
        brain_fds: 1409,
        conv_db_fds: 1067,
        cli_conv_fds: 42,
        max_dup_db: 2,
        max_dup_db_name: ''
      }
    },
    { lsFdsWarn: 3000, lsFdsCrit: 4500 },
    120,
    {
      hotspots: {
        brainHotspots: [
          { conversationId: 'conv-gamma-3333', pngCount: 120, sizeMb: 28, idleHours: 2.5, meetsThreshold: true, eligible: false },
          { conversationId: 'conv-alpha-1111', pngCount: 1842, sizeMb: 412.5, idleHours: 14.2, meetsThreshold: true, eligible: true },
          { conversationId: 'conv-beta-2222', pngCount: 980, sizeMb: 218.0, idleHours: 36.0, meetsThreshold: true, eligible: true }
        ],
        eligibleBrainCount: 2,
        staleCliDbsCount: 3,
        staleCliDbsMb: 45.2
      },
      convSummaryMap: convMap
    }
  );

  assert.equal(res.status, 'WARN');
  const alert = res.alert_details[0];
  assert.ok(alert);
  assert.equal(alert.actionType, 'restart-app');
  assert.equal(alert.actionLabel, '重启应用释放');
  assert.ok(alert.detail.includes('2 个闲置高图会话'));
  assert.ok(alert.detail.includes('3 个陈旧 CLI 库'));

  const metricMap = new Map((alert.metrics || []).map(m => [m.label, m.value]));
  assert.equal(metricMap.get('总打开数'), '3,082 / 10,240');
  assert.equal(metricMap.get('会话目录'), '1,409');
  assert.equal(metricMap.get('记录库'), '1,067');
  assert.equal(metricMap.get('CLI 库'), '42');
  assert.equal(metricMap.get('其他连接/管道'), '564');
  assert.ok(String(metricMap.get('可归档省磁盘') || '').includes('2 会话'));

  assert.equal(alert.items?.length, 3);
  assert.equal(alert.items?.[0]?.title, '合肥地图标牌修改');
  assert.ok(alert.items?.[0]?.meta.includes('1,842 张'));
  assert.ok(alert.items?.[0]?.sub?.includes('quantum'));
  assert.ok(alert.items?.[0]?.sub?.includes('可归档省磁盘'));
  assert.equal(alert.items?.[1]?.title, 'Antigravity 内存溢出修复');
  assert.equal(alert.items?.[2]?.title, '离线沙盒排查');
  assert.ok(alert.items?.[2]?.sub?.includes('近期活跃'));

  assert.equal(alert.secondaryAction?.label, '归档省磁盘');
  assert.equal(alert.secondaryAction?.actionType, 'settings');
  assert.equal(alert.secondaryAction?.actionCat, 'memory');
});

test('evaluateHealth provides structured metrics and sub-items for memory, dupDb, renderer, and session tasks', () => {
  const convMap = new Map([['dup-conv-9999', { title: '重复连接测试会话', projectName: 'demo' }]]);
  const res = evaluateHealth(
    {
      ag_total_mb: 7200,
      growth_mb_per_hour: 380,
      language_server: {
        pid: 101,
        etime: '05:22:10',
        age_sec: 19330,
        mem_mb: 3680,
        rss_mb: 3100,
        cmprs_mb: 580,
        has_gomemlimit: true,
        gomemlimit_value: '3072MiB',
        total_fds: 1200,
        closed_sockets: 0,
        brain_fds: 400,
        conv_db_fds: 300,
        cli_conv_fds: 0,
        max_dup_db: 8,
        max_dup_db_name: 'dup-conv-9999.db'
      },
      renderers: { count: 10, total_mb: 3100, max_mb: 2550 },
      session_tasks: {
        count: 2,
        total_count: 2,
        listening_count: 1,
        total_mb: 2900,
        tree_total_mb: 2900,
        max_mb: 1900,
        items: [
          {
            pid: 401, ppid: 101, source: 'session-tree', name: 'vite dev', summary: 'Vite 开发服务',
            category: 'web', service_group: 'web', service_group_label: '开发服务', service_group_short: '服务',
            icon: 'globe', runtime: 'node', runtime_label: 'Node', cmd: 'node vite', cwd: '/tmp/a', matched_workspace: '/tmp/a',
            ports: [], cpu_pct: 5, mem_mb: 1900, cmprs_mb: 0, rss_mb: 1900, etime: '01:00:00', age_sec: 3600,
            stoppable: true, conversation_id: 'c1', conversation_title: 'Web', conversation_status: 'active', project_name: 'web'
          },
          {
            pid: 402, ppid: 101, source: 'session-tree', name: 'tsc --watch', summary: 'TS 监听构建',
            category: 'build', service_group: 'build', service_group_label: '构建任务', service_group_short: '构建',
            icon: 'cpu', runtime: 'node', runtime_label: 'Node', cmd: 'node tsc', cwd: '/tmp/b', matched_workspace: '/tmp/b',
            ports: [], cpu_pct: 2, mem_mb: 1000, cmprs_mb: 0, rss_mb: 1000, etime: '00:45:00', age_sec: 2700,
            stoppable: true, conversation_id: 'c2', conversation_title: 'API', conversation_status: 'active', project_name: 'api'
          }
        ],
        groups: [],
        project_groups: []
      }
    },
    { lsMemWarnMb: 3200, lsMemCritMb: 4500, dupDbWarn: 6, rendererMemWarnMb: 2400, taskMemWarnMb: 2500 },
    120,
    {
      convSummaryMap: convMap,
      rendererPages: {
        pages: [
          { title: '主窗口会话', kind: 'antigravity-hub', usedMb: 248, domNodes: 19400 },
          { title: 'Keel', kind: 'keel-panel', usedMb: 24, domNodes: 1200 }
        ]
      }
    }
  );

  assert.equal(res.alert_details.length, 4);
  const lsAlert = res.alert_details.find(a => a.title.includes('核心引擎内存'));
  assert.ok(lsAlert?.metrics?.some(m => m.label === '内存增速' && m.value === '+380 MB/时'));
  assert.ok(lsAlert?.metrics?.some(m => m.label === '压缩内存' && m.value === '580 MB'));
  assert.equal(lsAlert?.secondaryAction?.label, '查看进程');

  const dupAlert = res.alert_details.find(a => a.title.includes('重复打开'));
  assert.equal(dupAlert?.items?.[0]?.title, '重复连接测试会话');

  const renAlert = res.alert_details.find(a => a.title.includes('界面窗口'));
  assert.equal(renAlert?.items?.[0]?.title, '主窗口会话');
  assert.ok(renAlert?.items?.[0]?.meta.includes('248 MB'));

  const taskAlert = res.alert_details.find(a => a.title.includes('会话后台任务'));
  assert.equal(taskAlert?.items?.length, 2);
  assert.equal(taskAlert?.items?.[0]?.title, 'vite dev');
  assert.ok(taskAlert?.items?.[0]?.sub?.includes('PID 401'));
});

test('aux-panel renders floating anchored alert popover with metrics, hotspot rows, and settled hold hysteresis', () => {
  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.5.3', initialTab: 'monitor' });
  assert.ok(html.includes('id="alert-popover"'));
  assert.ok(html.includes('id="alert-pop-close" type="button" class="sn-btn sn-ghost sn-ibtn mg-alert-pop-x"'));
  assert.ok(html.includes('.mg-alert-pop {'));
  assert.ok(html.includes('position: fixed; z-index: 9996;'));
  assert.ok(!html.includes('class="mg-alert-drawer"'), 'alert details should render in a floating popover rather than an inline push-down drawer');
  assert.ok(html.includes('function placeAlertPopover()'));
  assert.ok(html.includes('function closeAlertPopover()'));
  assert.ok(html.includes('.mg-alert-metrics'));
  assert.ok(html.includes('.mg-alert-chip'));
  assert.ok(html.includes('.mg-alert-sublist'));
  assert.ok(html.includes('.mg-alert-card[data-level="SETTLED"]'));
  assert.ok(html.includes('lastExpandedAlertDetails'));
  assert.ok(html.includes('指标已回落至预警线以下'));
  assert.ok(html.includes('const singleMode = displayDetails.length === 1;'));
  assert.ok(html.includes('item.secondaryAction'));
});

test('evaluateHealth honors full eligibleBrainMb / eligibleBrainPngCount summary even when hotspot list is truncated', () => {
  const res = evaluateHealth(
    {
      language_server: {
        pid: 1, etime: '02:00:00', age_sec: 7200, mem_mb: 2000, rss_mb: 1800, cmprs_mb: 200,
        has_gomemlimit: true, gomemlimit_value: '3072MiB', total_fds: 3200, closed_sockets: 0,
        brain_fds: 1500, conv_db_fds: 1100, cli_conv_fds: 0, max_dup_db: 1, max_dup_db_name: ''
      }
    },
    { lsFdsWarn: 3000 },
    120,
    {
      hotspots: {
        brainHotspots: [],
        eligibleBrainCount: 2,
        eligibleBrainPngCount: 64,
        eligibleBrainMb: 58.4,
        staleCliDbsCount: 0,
        staleCliDbsMb: 0
      }
    }
  );
  const alert = res.alert_details[0];
  assert.ok(alert?.detail.includes('64 张 · 58 MB'));
  assert.ok(alert?.metrics?.some(m => m.label === '可归档省磁盘' && m.value === '2 会话 · 58 MB'));
});

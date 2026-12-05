import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { invalidateHotspotCache, scanFdHotspotsAsync } from '../src/modules/memory-guard/hotspot-scanner.ts';

test('scanFdHotspotsAsync yields event loop during deep directory trees and caches unchanged sessions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keel-v052-hotspots-'));
  try {
    const brainDir = join(root, 'brain');
    mkdirSync(brainDir, { recursive: true });
    const oldDate = new Date(Date.now() - 24 * 3600 * 1000);

    // 构造 40 个模拟会话，其中包含大量 .system_generated/steps 子目录与可归档大图
    for (let i = 0; i < 40; i++) {
      const cid = `conv-bench-${String(i).padStart(3, '0')}`;
      const convDir = join(brainDir, cid);
      const stepsDir = join(convDir, '.system_generated', 'steps');
      mkdirSync(stepsDir, { recursive: true });
      for (let s = 0; s < 15; s++) {
        const sd = join(stepsDir, String(s));
        mkdirSync(sd, { recursive: true });
        writeFileSync(join(sd, 'output.txt'), 'ok');
      }
      if (i < 2) {
        for (let k = 0; k < 4; k++) {
          const img = join(convDir, `shot-${k}.png`);
          writeFileSync(img, Buffer.alloc(4 * 1024 * 1024, 1));
          utimesSync(img, oldDate, oldDate);
        }
      }
      utimesSync(stepsDir, oldDate, oldDate);
      utimesSync(join(convDir, '.system_generated'), oldDate, oldDate);
      utimesSync(convDir, oldDate, oldDate);
    }

    invalidateHotspotCache(brainDir);

    // 测量扫描期间事件循环是否持续让出（同步阻塞时 tickCount=0 且单次阻塞≈整段耗时）
    let maxLagMs = 0;
    let tickCount = 0;
    let lastTick = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const lag = now - lastTick - 10;
      if (lag > maxLagMs) maxLagMs = lag;
      tickCount++;
      lastTick = now;
    }, 10);

    const t1 = performance.now();
    const first = await scanFdHotspotsAsync({ brainDir }, { brainIdleHours: 6, brainPngArchiveThreshold: 250 });
    const coldMs = performance.now() - t1;
    clearInterval(timer);

    assert.equal(first.eligibleBrainCount, 2);
    assert.equal(first.eligibleBrainPngCount, 8);
    assert.ok(first.eligibleBrainMb >= 31);
    assert.ok(tickCount >= 2 || coldMs < 40, `Expected event loop ticks interleaved during async scan (ticks=${tickCount}, coldMs=${Math.round(coldMs)})`);
    assert.ok(maxLagMs < Math.max(600, coldMs * 0.75), `Expected event-loop lag well below full scan (${Math.round(coldMs)}ms), got ${Math.round(maxLagMs)}ms`);

    // 二次扫描命中增量缓存，结果一致且明显快于全量冷扫
    const t2 = performance.now();
    const second = await scanFdHotspotsAsync({ brainDir }, { brainIdleHours: 6, brainPngArchiveThreshold: 250 });
    const cachedMs = performance.now() - t2;
    assert.equal(second.eligibleBrainCount, 2);
    assert.equal(second.eligibleBrainPngCount, 8);
    assert.ok(cachedMs < Math.max(450, coldMs * 0.6), `Expected cached rescan faster than cold scan (${Math.round(coldMs)}ms), got ${Math.round(cachedMs)}ms`);

    // 修改其中一个会话目录添加新图后，stamp 变化触发精准重扫
    const newImg = join(brainDir, 'conv-bench-000', 'extra.webp');
    writeFileSync(newImg, Buffer.alloc(2 * 1024 * 1024, 2));
    utimesSync(newImg, oldDate, oldDate);
    const futureTouch = new Date(Date.now() - 12 * 3600 * 1000);
    utimesSync(join(brainDir, 'conv-bench-000'), futureTouch, futureTouch);
    const third = await scanFdHotspotsAsync({ brainDir }, { brainIdleHours: 6, brainPngArchiveThreshold: 250 });
    assert.equal(third.eligibleBrainPngCount, 9);
  } finally {
    invalidateHotspotCache(join(root, 'brain'));
    rmSync(root, { recursive: true, force: true });
  }
});

test('evaluateHealth ranks session_tasks alert top item and Top 3 strictly by memory descending', () => {
  const mkItem = (pid: number, name: string, memMb: number) => ({
    pid, ppid: 1, source: 'project-service' as const, name, summary: name,
    category: 'web', service_group: 'web' as const, service_group_label: '服务', service_group_short: '服务',
    icon: 'globe', runtime: 'node', runtime_label: 'Node', cmd: name, cwd: '/tmp', matched_workspace: '/tmp',
    ports: [], cpu_pct: 1, mem_mb: memMb, cmprs_mb: 0, rss_mb: memMb, etime: '00:10:00', age_sec: 600,
    stoppable: true, conversation_id: 'c', conversation_title: 'T', conversation_status: 'active', project_name: 'proj'
  });

  const res = evaluateHealth(
    {
      session_tasks: {
        count: 3, total_count: 3, listening_count: 1, total_mb: 2600, tree_total_mb: 2600, max_mb: 1400,
        items: [
          mkItem(100, '前端开发服务（低占）', 10),
          mkItem(101, 'link 构建进程', 1400),
          mkItem(102, 'compile 编译进程', 950)
        ],
        groups: [],
        project_groups: []
      }
    },
    { taskMemWarnMb: 2500 }
  );

  const alert = res.alert_details[0];
  assert.ok(alert);
  assert.ok(alert.detail.includes('link 构建进程'));
  assert.equal(alert.items?.[0]?.title, 'link 构建进程');
  assert.equal(alert.items?.[1]?.title, 'compile 编译进程');
  assert.equal(alert.items?.[2]?.title, '前端开发服务（低占）');
});

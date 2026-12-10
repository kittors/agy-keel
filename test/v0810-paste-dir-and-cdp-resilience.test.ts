import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { isEphemeralSandboxPath } from '../src/client/ux/input-helpers.ts';
import { createSharedCdpHub } from '../src/core/cdp-hub.ts';
import { applyCdpProbeResult, probeCdpTargets, type CdpProbeResult } from '../src/core/cdp-protocol.ts';
import { normalizeConfig } from '../src/core/config.ts';
import { ANTIGRAVITY_DIR, GEMINI_DIR, LEGACY_PASTE_ATTACHMENT_DIR, PASTE_ATTACHMENT_DIR } from '../src/core/paths.ts';
import { openTelemetryDb, reconcileRequestDuplicates } from '../src/modules/telemetry/sqlite.ts';
import { handleUxRoutes } from '../src/server/routes-ux.ts';
import type { RouteContext } from '../src/server/types.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';

test('PASTE_ATTACHMENT_DIR lives outside protected ~/.gemini/antigravity boundary and is exempt from ephemeral re-copy', async () => {
  const normDir = resolve(PASTE_ATTACHMENT_DIR);
  const normGemini = resolve(GEMINI_DIR);
  const normAgy = resolve(ANTIGRAVITY_DIR);

  assert.ok(!normDir.startsWith(normAgy), `PASTE_ATTACHMENT_DIR must not live inside ${normAgy}, got ${normDir}`);
  assert.ok(!normDir.startsWith(normGemini), `PASTE_ATTACHMENT_DIR must not live inside ${normGemini}, got ${normDir}`);
  assert.ok(resolve(LEGACY_PASTE_ATTACHMENT_DIR).startsWith(normAgy), 'legacy dir points to previous protected path for stale cleanup');

  // 正反配对断言：自产粘贴目录豁免，第三方沙箱临时目录仍需落盘
  assert.equal(isEphemeralSandboxPath(join(PASTE_ATTACHMENT_DIR, 'paste-20261210-153000-a1b2c3.txt')), false);
  assert.equal(isEphemeralSandboxPath('/var/folders/ab/cd/T/TemporaryItems/wechat-shot.png'), true);
  assert.equal(isEphemeralSandboxPath('C:\\Users\\demo\\AppData\\Local\\Temp\\snip.png'), true);

  const cfg = normalizeConfig({});
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const handled = await handleUxRoutes({
      req,
      res,
      url,
      configStore: { get: () => cfg } as RouteContext['configStore'],
      cdpHub: { syncClientBundle: async () => {} } as unknown as RouteContext['cdpHub']
    } as RouteContext);
    if (!handled) { res.writeHead(404); res.end(); }
  });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
  const created: string[] = [];
  try {
    const addr = srv.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;
    const res = await fetch(`${base}/api/ux/paste-attachment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'agent readable attachment', ext: 'txt' })
    }).then(r => r.json() as Promise<{ ok?: boolean; path?: string }>);
    assert.equal(res.ok, true);
    assert.ok(res.path);
    created.push(res.path);
    assert.ok(!resolve(res.path).startsWith(normGemini), 'saved attachment must be outside ~/.gemini/');
    assert.equal(readFileSync(res.path, 'utf8'), 'agent readable attachment');
  } finally {
    srv.close();
    for (const p of created) if (existsSync(p)) { try { unlinkSync(p); } catch {} }
  }
});

test('probeCdpTargets distinguishes refused vs timeout vs reachable over non-pooled HTTP', async () => {
  // 1. 正常响应的本地模拟 CDP 服务
  const okSrv = createServer((req, res) => {
    if (req.url === '/json/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: 'p1', type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:443/', webSocketDebuggerUrl: 'ws://127.0.0.1:1/p1' }]));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>(r => okSrv.listen(0, '127.0.0.1', r));
  const okAddr = okSrv.address();
  assert.ok(okAddr && typeof okAddr === 'object');

  // 2. 挂起超时的慢响应服务
  const slowSrv = createServer((_req, _res) => { /* intentionally stall */ });
  await new Promise<void>(r => slowSrv.listen(0, '127.0.0.1', r));
  const slowAddr = slowSrv.address();
  assert.ok(slowAddr && typeof slowAddr === 'object');

  // 3. 刚释放确保未监听的死端口
  const deadSrv = createServer();
  await new Promise<void>(r => deadSrv.listen(0, '127.0.0.1', r));
  const deadPort = (deadSrv.address() as { port: number }).port;
  await new Promise<void>(r => deadSrv.close(() => r()));

  try {
    const okRes = await probeCdpTargets(okAddr.port, 1000);
    assert.equal(okRes.reachable, true);
    assert.equal(okRes.targets.length, 1);

    const toRes = await probeCdpTargets(slowAddr.port, 120);
    assert.equal(toRes.reachable, false);
    assert.equal(toRes.reason, 'timeout');

    const refRes = await probeCdpTargets(deadPort, 1000);
    assert.equal(refRes.reachable, false);
    assert.equal(refRes.reason, 'refused');
  } finally {
    okSrv.close();
    slowSrv.closeAllConnections?.();
    slowSrv.close();
  }
});

test('createSharedCdpHub tolerates 1-2 transient timeouts after connect, but flips on 3 consecutive timeouts or genuine ECONNREFUSED', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-cdp-hyst-'));
  try {
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, '57180\n/devtools/browser/live\n', 'utf8');
    const queue: CdpProbeResult[] = [
      { reachable: true, targets: [{ id: '1', type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:57180/1' }] },
      { reachable: false, targets: [], reason: 'timeout' },
      { reachable: false, targets: [], reason: 'network_error' },
      { reachable: true, targets: [{ id: '1', type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:57180/1' }] },
      { reachable: false, targets: [], reason: 'timeout' },
      { reachable: false, targets: [], reason: 'timeout' },
      { reachable: false, targets: [], reason: 'timeout' },
      { reachable: true, targets: [{ id: '1', type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:57180/1' }] },
      { reachable: false, targets: [], reason: 'refused' },
      { reachable: false, targets: [], reason: 'refused' }
    ];
    const events: boolean[] = [];
    const hub = createSharedCdpHub({
      portFile,
      transientFailThreshold: 3,
      probeTargets: async () => queue.shift() || { reachable: false, targets: [], reason: 'refused' },
      onReachableChange: r => events.push(r)
    });

    // 初次连通
    assert.equal((await hub.listPages()).available, true);
    assert.equal(hub.getStatus().available, true);

    // 1 次 timeout + 1 次 network_error：不误翻 available=false
    await hub.listPages();
    assert.equal(hub.getStatus().available, true, 'single timeout must not flip healthy CDP to false');
    await hub.listPages();
    assert.equal(hub.getStatus().available, true, '2 transient failures below threshold must stay true');
    assert.deepEqual(events, [true]);

    // 恢复连通后清零计数
    await hub.listPages();
    assert.equal(hub.getStatus().available, true);

    // 连续 3 次 timeout 才真正判定失联
    await hub.listPages();
    assert.equal(hub.getStatus().available, true);
    await hub.listPages();
    assert.equal(hub.getStatus().available, true);
    await hub.listPages();
    assert.equal(hub.getStatus().available, false, '3 consecutive timeouts must flip to false');
    assert.deepEqual(events, [true, false]);

    // 再次恢复连通，随后遇到真实 ECONNREFUSED（二次确认仍 refused）应立即翻转 false
    await hub.listPages();
    assert.equal(hub.getStatus().available, true);
    await hub.listPages();
    assert.equal(hub.getStatus().available, false, 'confirmed ECONNREFUSED must report false immediately');
    assert.deepEqual(events, [true, false, true, false]);

    // 纯状态机冷启动失败立即报 false
    const cold = { lastReachable: null, lastGoodPort: null, consecutiveTransientFails: 0 };
    const tr = applyCdpProbeResult(cold, 57180, { reachable: false, targets: [], reason: 'timeout' }, 3);
    assert.equal(tr.reachable, false);
    assert.equal(cold.lastReachable, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('reconcileRequestDuplicates supports incremental per-sig dedup without rewriting untouched groups', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-inc-dedup-'));
  try {
    const db = openTelemetryDb(join(dir, 'usage.sqlite'));
    assert.ok(db);
    const ins = db.prepare(`
      INSERT INTO requests (id, conversation_id, source, idx, ts_ms, day, model, role, account_email, error_msg, retries, input_tokens, cache_read_tokens, output_tokens, thinking_tokens, ttft_ms, streaming_ms, tps, cost_usd, cache_drop, sig, is_duplicate)
      VALUES (?, ?, 'desktop', ?, ?, '2026-12-10', 'Gemini 4 Neon', 'chat', '', '', 0, 100, 0, 10, 0, 100, 200, 50, 0.01, 0, ?, ?)
    `);
    ins.run('a1', 'c1', 1, 1000, 'sig-a', 0);
    ins.run('a2', 'c2', 1, 1000, 'sig-a', 1);
    ins.run('b1', 'c1', 2, 2000, 'sig-b', 0);
    ins.run('b2', 'c2', 2, 2000, 'sig-b', 0); // 新增未标重
    ins.run('b3', 'c3', 2, 2000, 'sig-b', 0); // 新增未标重

    reconcileRequestDuplicates(db, new Set(['sig-b']));
    const rows = db.prepare('SELECT id, is_duplicate FROM requests ORDER BY rowid').all() as Array<{ id: string; is_duplicate: number }>;
    assert.deepEqual(rows.map(r => [r.id, r.is_duplicate]), [
      ['a1', 0],
      ['a2', 1],
      ['b1', 0],
      ['b2', 1],
      ['b3', 1]
    ]);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('aux-panel client script includes CDP banner hysteresis debounce and parses cleanly', () => {
  const html = renderAuxPanelHtml({ authToken: 'tok', version: '0.8.10', initialTab: 'quota' });
  assert.ok(html.includes('cdpSeenReady') && html.includes('cdpDownStreak'));
  assert.ok(html.includes('syncCdpState('));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => new Function(m[1]));
  }
});

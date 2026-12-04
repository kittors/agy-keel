import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildCleanHostEnv,
  createCdpBootstrap,
  evaluateAutoRelaunch,
  parseDarwinHostProcessLine,
  parseLinuxHostProcessLine,
  parsePsElapsedSec,
  readBootstrapState,
  type HostProcessInfo
} from '../src/core/cdp-bootstrap.ts';
import { createSharedCdpHub } from '../src/core/cdp-hub.ts';
import { createConfigStore, normalizeConfig } from '../src/core/config.ts';
import { startKeelMicrokernel } from '../src/server/main.ts';

function extractLastInlineScript(html: string): string {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length > 0, 'expected inline <script> tag');
  return matches[matches.length - 1][1];
}

test('parsePsElapsedSec parses MM:SS, HH:MM:SS, and DD-HH:MM:SS', () => {
  assert.equal(parsePsElapsedSec('00:08'), 8);
  assert.equal(parsePsElapsedSec('17:07'), 1027);
  assert.equal(parsePsElapsedSec('01:02:03'), 3723);
  assert.equal(parsePsElapsedSec('2-03:04:05'), 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
  assert.equal(parsePsElapsedSec('bad'), Number.POSITIVE_INFINITY);
});

test('parseDarwinHostProcessLine and parseLinuxHostProcessLine match only main desktop host process', () => {
  const mainMac = parseDarwinHostProcessLine('54682 1 00:09 /Applications/Antigravity.app/Contents/MacOS/Antigravity');
  assert.deepEqual(mainMac, {
    pid: 54682,
    uptimeSec: 9,
    appPath: '/Applications/Antigravity.app',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    hasRemoteDebugArg: false
  });

  const cdpMac = parseDarwinHostProcessLine(
    '61234 1 00:12 /Users/demo/Applications/Antigravity.app/Contents/MacOS/Antigravity --remote-debugging-port=0'
  );
  assert.equal(cdpMac?.hasRemoteDebugArg, true);
  assert.equal(cdpMac?.appPath, '/Users/demo/Applications/Antigravity.app');

  const helperMac = parseDarwinHostProcessLine(
    '54695 54682 00:08 /Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --type=gpu-process'
  );
  assert.equal(helperMac, null);

  // 回归：Antigravity 2.0 sidecar 宿主进程是无 --type= 的 Antigravity Helper，绝不可误匹配为桌面主进程
  const sidecarHelperMac = parseDarwinHostProcessLine(
    '68897 54876 00:10 /Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --import=file:///Users/demo/.gemini/antigravity/lib/node_modules/sidecar_sdk/register_loader.js --max-old-space-size=48 main.ts'
  );
  assert.equal(sidecarHelperMac, null);

  const mainLinux = parseLinuxHostProcessLine('3100 1 00:05 /opt/Antigravity/antigravity');
  assert.equal(mainLinux?.pid, 3100);
  assert.equal(mainLinux?.hasRemoteDebugArg, false);

  const rendererLinux = parseLinuxHostProcessLine('3101 3100 00:05 /opt/Antigravity/antigravity --type=renderer');
  assert.equal(rendererLinux, null);
});

test('evaluateAutoRelaunch enforces cold-start, busy-guard, cooldown, and ready-reset invariants', () => {
  const coldHost: HostProcessInfo = {
    pid: 1001,
    uptimeSec: 12,
    appPath: '/Applications/Antigravity.app',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    hasRemoteDebugArg: false
  };
  const emptyState = { lastAttemptAtMs: 0, lastAttemptHostPid: 0, consecutiveFailures: 0, lastResult: 'idle', lastCheckedAtMs: 0 };
  const now = 1_700_000_000_000;

  // 冷启动 + 无活跃对话 + 无 CDP -> 触发重拉
  const go = evaluateAutoRelaunch({
    enabled: true, cdpReachable: false, hostProc: coldHost, activeRunningCount: 0, state: emptyState, nowMs: now
  });
  assert.equal(go.shouldRelaunch, true);
  assert.equal(go.reason, 'cold_start_missing_cdp');

  // CDP 可达 -> 重置状态不重拉
  const ready = evaluateAutoRelaunch({
    enabled: true, cdpReachable: true, hostProc: coldHost, activeRunningCount: 0, state: emptyState, nowMs: now
  });
  assert.equal(ready.shouldRelaunch, false);
  assert.equal(ready.resetState, true);

  // 老窗口 (> 55s) -> 绝不擅自重启
  const oldWin = evaluateAutoRelaunch({
    enabled: true, cdpReachable: false, hostProc: { ...coldHost, uptimeSec: 180 }, activeRunningCount: 0, state: emptyState, nowMs: now
  });
  assert.equal(oldWin.shouldRelaunch, false);
  assert.equal(oldWin.reason, 'skipped_not_cold');

  // 有活跃会话 -> 绝不打断
  const busy = evaluateAutoRelaunch({
    enabled: true, cdpReachable: false, hostProc: coldHost, activeRunningCount: 1, state: emptyState, nowMs: now
  });
  assert.equal(busy.shouldRelaunch, false);
  assert.equal(busy.reason, 'skipped_busy');

  // 已带 --remote-debugging-port 参数 -> 不重拉
  const flagged = evaluateAutoRelaunch({
    enabled: true, cdpReachable: false, hostProc: { ...coldHost, hasRemoteDebugArg: true }, activeRunningCount: 0, state: emptyState, nowMs: now
  });
  assert.equal(flagged.shouldRelaunch, false);
  assert.equal(flagged.reason, 'already_has_flag');

  // 刚尝试过但新进程仍无 CDP -> 冷却熔断，杜绝死循环
  const cooled = evaluateAutoRelaunch({
    enabled: true,
    cdpReachable: false,
    hostProc: { ...coldHost, pid: 1002 },
    activeRunningCount: 0,
    state: { ...emptyState, lastAttemptAtMs: now - 15_000, lastAttemptHostPid: 1001 },
    nowMs: now
  });
  assert.equal(cooled.shouldRelaunch, false);
  assert.equal(cooled.reason, 'cooldown_blocked');
  assert.equal(cooled.incrementFailure, true);
});

test('createCdpBootstrap clears lock on markCdpReady so unlimited future restarts auto-relaunch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-cdp-boot-'));
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
    const statePath = join(dir, 'cdp-bootstrap.json');
    let cdpAvailable = false;
    let hostPid = 2001;
    let spawnCount = 0;
    let activeCount = 0;

    const fakeHub = {
      listPages: async () => ({ available: cdpAvailable, port: cdpAvailable ? 9333 : null, targets: [] })
    } as unknown as ReturnType<typeof createSharedCdpHub>;

    const makeCtrl = () => createCdpBootstrap({
      cdpHub: fakeHub,
      configStore,
      statePath,
      getActiveRunningCount: () => activeCount,
      detectHost: async () => ({
        pid: hostPid,
        uptimeSec: 8,
        appPath: '/Applications/Antigravity.app',
        execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
        hasRemoteDebugArg: false
      }),
      spawnRelaunch: () => {
        spawnCount++;
        return { ok: true };
      }
    });

    // 第一次冷启动触发重拉
    const ctrl1 = makeCtrl();
    const r1 = await ctrl1.evaluateAndMaybeRelaunch();
    assert.equal(r1.triggered, true);
    assert.equal(spawnCount, 1);

    // 若紧接着新进程仍无 CDP -> 冷却熔断
    hostPid = 2002;
    const ctrl2 = makeCtrl();
    const r2 = await ctrl2.evaluateAndMaybeRelaunch();
    assert.equal(r2.triggered, false);
    assert.equal(r2.reason, 'cooldown_blocked');
    assert.equal(spawnCount, 1);

    // 模拟 CDP 恢复可用 -> 立刻清锁
    cdpAvailable = true;
    ctrl2.markCdpReady();
    const saved = readBootstrapState(statePath);
    assert.equal(saved.consecutiveFailures, 0);
    assert.equal(saved.lastAttemptAtMs, 0);

    // 用户再次重启 Antigravity（第 N 次） -> 再次顺利自动补开
    cdpAvailable = false;
    hostPid = 2003;
    const ctrl3 = makeCtrl();
    const r3 = await ctrl3.evaluateAndMaybeRelaunch();
    assert.equal(r3.triggered, true);
    assert.equal(spawnCount, 2);

    // 手动触发时若存在活跃会话，必须先返回 busy 提醒，确认 allowBusy 后才放行
    activeCount = 2;
    const ctrl4 = makeCtrl();
    const mBusy = await ctrl4.triggerManualRelaunch({ allowBusy: false });
    assert.equal(mBusy.ok, false);
    assert.equal(mBusy.busy, true);
    assert.equal(spawnCount, 2);

    const mForce = await ctrl4.triggerManualRelaunch({ allowBusy: true });
    assert.equal(mForce.ok, true);
    assert.equal(spawnCount, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stale DevToolsActivePort file reports available=false instead of false positive', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-stale-cdp-'));
  try {
    const portFile = join(dir, 'DevToolsActivePort');
    // 写入一个未监听的死端口（回归：旧版本 listPages 会误返回 available=true）
    writeFileSync(portFile, '65431\n/devtools/browser/dead\n', 'utf8');
    const hub = createSharedCdpHub({ portFile });
    const pages = await hub.listPages();
    assert.equal(pages.available, false);
    assert.equal(pages.port, null);
    assert.equal(hub.getStatus().available, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildCleanHostEnv strips ELECTRON_RUN_AS_NODE and sidecar env while setting memory guards', () => {
  const dirty: NodeJS.ProcessEnv = {
    HOME: '/Users/demo',
    USER: 'demo',
    PATH: '/Users/demo/.gemini/antigravity/bin',
    ELECTRON_RUN_AS_NODE: '1',
    ELECTRON_NO_ATTACH_CONSOLE: '1',
    NODE_OPTIONS: '--max-old-space-size=48',
    NODE_PATH: '/tmp/sidecar_sdk',
    NODE_USE_ENV_PROXY: '0',
    ANTIGRAVITY_LS_ADDRESS: 'localhost:57277',
    ANTIGRAVITY_CSRF_TOKEN: 'secret-csrf',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'secret-ui',
    AGY_KEEL_VERSION: '0.3.3',
    PORT: '57635'
  };
  const clean = buildCleanHostEnv(dirty, { gomemlimit: '3072MiB', gogc: '50', platform: 'darwin' });
  assert.equal(clean.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(clean.ELECTRON_NO_ATTACH_CONSOLE, undefined);
  assert.equal(clean.NODE_OPTIONS, undefined);
  assert.equal(clean.NODE_PATH, undefined);
  assert.equal(clean.NODE_USE_ENV_PROXY, undefined);
  assert.equal(clean.ANTIGRAVITY_LS_ADDRESS, undefined);
  assert.equal(clean.ANTIGRAVITY_CSRF_TOKEN, undefined);
  assert.equal(clean.ANTIGRAVITY_SIDECAR_UI_TOKEN, undefined);
  assert.equal(clean.AGY_KEEL_VERSION, undefined);
  assert.equal(clean.PORT, undefined);
  assert.equal(clean.HOME, '/Users/demo');
  assert.equal(clean.USER, 'demo');
  assert.equal(clean.GOMEMLIMIT, '3072MiB');
  assert.equal(clean.GOGC, '50');
  assert.ok(String(clean.PATH || '').includes('/usr/bin:/bin'));
});

test('server exposes cdp.bootstrap state, config defaults, and valid UI scripts', async () => {
  assert.equal(normalizeConfig({}).autoRelaunchWithCdp, true);
  assert.equal(normalizeConfig({ autoRelaunchWithCdp: false }).autoRelaunchWithCdp, false);

  const dir = mkdtempSync(join(tmpdir(), 'keel-cdp-ui-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
  const inst = await startKeelMicrokernel({ port: 0, authToken: 'cdp-test-token', enableCdpLoop: false, configStore });
  try {
    const stateRes = await fetch(`${inst.baseUrl}/api/state`, { headers: { 'x-keel-token': inst.authToken } });
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json() as { cdp: { available: boolean; bootstrap: { autoRelaunchEnabled: boolean } } };
    assert.equal(typeof stateJson.cdp.available, 'boolean');
    assert.equal(stateJson.cdp.bootstrap.autoRelaunchEnabled, true);

    const auxHtml = await (await fetch(`${inst.baseUrl}/?token=${inst.authToken}`)).text();
    assert.match(auxHtml, /id="cdp-banner"/);
    assert.match(auxHtml, /id="btn-cdp-relaunch"/);
    assert.doesNotThrow(() => new Function(extractLastInlineScript(auxHtml)));

    const settingsHtml = await (await fetch(`${inst.baseUrl}/settings?token=${inst.authToken}`)).text();
    assert.match(settingsHtml, /启动时自动开启调试端口/);
    assert.match(settingsHtml, /autoRelaunchWithCdp/);
    assert.doesNotThrow(() => new Function(extractLastInlineScript(settingsHtml)));
  } finally {
    await inst.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

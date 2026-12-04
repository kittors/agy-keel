import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCdpBootstrap } from '../src/core/cdp-bootstrap.ts';
import type { SharedCdpHub } from '../src/core/cdp-hub.ts';
import { createConfigStore } from '../src/core/config.ts';
import {
  appPathToFileUrl,
  classifyDockEntries,
  extractPersistentAppEntries
} from '../src/core/dock-launcher.ts';
import { startKeelMicrokernel } from '../src/server/main.ts';

const SAMPLE_DOCK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>persistent-apps</key>
  <array>
    <dict>
      <key>GUID</key><integer>1</integer>
      <key>tile-data</key>
      <dict>
        <key>book</key><data>Ym9vaw==</data>
        <key>file-data</key>
        <dict>
          <key>_CFURLString</key><string>file:///Applications/Safari.app/</string>
          <key>_CFURLStringType</key><integer>15</integer>
        </dict>
        <key>file-label</key><string>Safari</string>
      </dict>
    </dict>
    <dict>
      <key>GUID</key><integer>2</integer>
      <key>tile-data</key>
      <dict>
        <key>file-data</key>
        <dict>
          <key>_CFURLString</key><string>file:///Applications/Antigravity.app/</string>
        </dict>
        <key>file-label</key><string>Antigravity</string>
      </dict>
    </dict>
    <dict>
      <key>GUID</key><integer>3</integer>
      <key>tile-data</key>
      <dict>
        <key>file-data</key>
        <dict>
          <key>_CFURLString</key><string>file:///Users/demo/Applications/Antigravity%20(Keel).app/</string>
        </dict>
        <key>file-label</key><string>Antigravity (Keel)</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>`;

test('appPathToFileUrl encodes spaces cleanly and appends trailing slash', () => {
  assert.equal(
    appPathToFileUrl('/Users/demo/Applications/Antigravity (Keel).app'),
    'file:///Users/demo/Applications/Antigravity%20(Keel).app/'
  );
  assert.equal(appPathToFileUrl('/Applications/Antigravity.app/'), 'file:///Applications/Antigravity.app/');
});

test('extractPersistentAppEntries and classifyDockEntries parse nested plist dicts accurately', () => {
  const entries = extractPersistentAppEntries(SAMPLE_DOCK_XML);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[0], { index: 0, url: 'file:///Applications/Safari.app/', label: 'Safari' });
  assert.deepEqual(entries[1], { index: 1, url: 'file:///Applications/Antigravity.app/', label: 'Antigravity' });
  assert.deepEqual(entries[2], {
    index: 2,
    url: 'file:///Users/demo/Applications/Antigravity%20(Keel).app/',
    label: 'Antigravity (Keel)'
  });

  const keelMode = classifyDockEntries(entries, '/Users/demo/Applications/Antigravity (Keel).app');
  assert.equal(keelMode.dockMode, 'keel');
  assert.equal(keelMode.keelIndex, 2);
  assert.equal(keelMode.originalIndex, 1);

  const origOnly = classifyDockEntries(entries.slice(0, 2), '/Users/demo/Applications/Antigravity (Keel).app');
  assert.equal(origOnly.dockMode, 'original');
  assert.equal(origOnly.originalIndex, 1);
  assert.equal(origOnly.keelIndex, -1);

  const noneMode = classifyDockEntries(entries.slice(0, 1), '/Users/demo/Applications/Antigravity (Keel).app');
  assert.equal(noneMode.dockMode, 'none');
  assert.equal(noneMode.targetIndex, -1);
});

test('scheduleStartupCheck fast-paths cold launch without --remote-debugging-port in <200ms test window', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-fast-boot-'));
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
    const statePath = join(dir, 'cdp-bootstrap.json');
    const spawnCalls: Array<Record<string, unknown>> = [];
    const fakeHub = {
      listPages: async () => ({ available: false, port: null, targets: [] })
    } as unknown as SharedCdpHub;

    const ctrl = createCdpBootstrap({
      cdpHub: fakeHub,
      configStore,
      statePath,
      getActiveRunningCount: () => 0,
      detectHost: async () => ({
        pid: 4200,
        uptimeSec: 3,
        appPath: '/Applications/Antigravity.app',
        execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
        hasRemoteDebugArg: false
      }),
      spawnRelaunch: opts => {
        spawnCalls.push(opts as unknown as Record<string, unknown>);
        return { ok: true };
      }
    });

    const t0 = Date.now();
    ctrl.scheduleStartupCheck(40, 2000);
    await new Promise(r => setTimeout(r, 150));
    ctrl.stop();
    const elapsed = Date.now() - t0;

    assert.equal(spawnCalls.length, 1, 'expected fast-path relaunch without waiting for retry timer');
    assert.equal(spawnCalls[0].initialDelaySec, 0.15);
    assert.ok(elapsed < 1000, `expected fast path under 1s, got ${elapsed}ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GET /api/launcher returns dock status and Settings page renders Dock zero-relaunch toggle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-dock-api-'));
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), dataDir: dir });
  const inst = await startKeelMicrokernel({ port: 0, authToken: 'dock-test-tok', enableCdpLoop: false, configStore });
  try {
    const res = await fetch(`${inst.baseUrl}/api/launcher`, { headers: { 'x-keel-token': inst.authToken } });
    assert.equal(res.status, 200);
    const json = await res.json() as { supported: boolean; dock: { supported: boolean; dockMode: string } };
    assert.equal(typeof json.dock.supported, 'boolean');
    assert.ok(['keel', 'original', 'none'].includes(json.dock.dockMode));

    const html = await (await fetch(`${inst.baseUrl}/settings?token=${inst.authToken}`)).text();
    assert.match(html, /Dock 零重启直启入口/);
    assert.match(html, /btn-st-dock-toggle/);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(scripts.length > 0);
    assert.doesNotThrow(() => new Function(scripts[scripts.length - 1][1]));
  } finally {
    await inst.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

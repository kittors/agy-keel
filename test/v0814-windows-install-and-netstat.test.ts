import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { parseWindowsNetstatOutput, parseWindowsPageFileJson, parseWindowsProcessJson } from '../src/modules/memory-guard/win-collector.ts';

test('Windows process and pagefile parsers strip leading UTF-8 BOM from PowerShell stdout', () => {
  const payload = '\uFEFF' + JSON.stringify({
    procs: [{ ProcessId: 1234, ParentProcessId: 100, WorkingSetSize: 64 * 1024 * 1024, Name: 'node.exe', CommandLine: 'node D:\\项目\\app.ts' }],
    pagefile: [{ AllocatedBaseSize: 2048, CurrentUsage: 512 }]
  });
  const procs = parseWindowsProcessJson(payload);
  assert.equal(procs.length, 1);
  assert.equal(procs[0].args, 'node D:\\项目\\app.ts');
  assert.deepEqual(parseWindowsPageFileJson(payload), { total_mb: 2048, used_mb: 512, free_mb: 1536 });
});

test('parseWindowsNetstatOutput handles localized and OEM-garbled listening states without matching ESTABLISHED', () => {
  const sample = [
    'Active Connections',
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       1001',
    '  TCP    127.0.0.1:5173         0.0.0.0:0              侦听            1002',
    '  TCP    [::1]:8080             [::]:0                 正在傾聽        1002',
    '  TCP    0.0.0.0:4321           0.0.0.0:0              \uFFFD\uFFFD          1003',
    '  TCP    [::]:9090              [::]:0                 ABHÖREN         1004',
    '  TCP    127.0.0.1:57180        127.0.0.1:61000        ESTABLISHED     1005',
    '  TCP    127.0.0.1:57181        127.0.0.1:61001        TIME_WAIT       1006',
    '  TCP    127.0.0.1:57182        127.0.0.1:61002        \uFFFD\uFFFD          1007'
  ].join('\r\n');

  const map = parseWindowsNetstatOutput(sample);
  assert.deepEqual(map.get(1001)?.map(p => p.port), [3000]);
  assert.deepEqual(map.get(1002)?.map(p => p.port), [5173, 8080]);
  assert.deepEqual(map.get(1003)?.map(p => p.port), [4321]);
  assert.deepEqual(map.get(1004)?.map(p => p.port), [9090]);
  assert.equal(map.has(1005), false);
  assert.equal(map.has(1006), false);
  assert.equal(map.has(1007), false);
});

test('install.sh and Windows PowerShell installers copy hooks.json and support safe Junction link/uninstall', () => {
  const root = resolve('.');
  const installSh = readFileSync(join(root, 'install.sh'), 'utf8');
  assert.ok(installSh.includes('hooks.json'), 'install.sh must copy hooks.json in copy mode');
  assert.ok(existsSync(join(root, 'install.ps1')), 'install.ps1 must exist');
  assert.ok(existsSync(join(root, 'uninstall.ps1')), 'uninstall.ps1 must exist');

  if (process.platform !== 'win32') return;

  const sandbox = mkdtempSync(join(tmpdir(), 'keel-ps-install-'));
  try {
    const fakeHome = join(sandbox, 'home');
    const pluginTarget = join(fakeHome, '.gemini', 'config', 'plugins', 'agy-keel');
    const dataDir = join(fakeHome, '.gemini', 'antigravity', 'keel');
    const rulesDir = join(fakeHome, '.gemini', 'config', 'rules');
    const ruleFile = join(rulesDir, 'keel-session-rules.md');

    // 1) Copy install via install.ps1
    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(root, 'install.ps1'),
      '-TargetDir', pluginTarget
    ], { windowsHide: true });
    assert.equal(existsSync(join(pluginTarget, 'plugin.json')), true);
    assert.equal(existsSync(join(pluginTarget, 'hooks.json')), true);
    assert.equal(existsSync(join(pluginTarget, 'sidecars', 'keel', 'main.ts')), true);

    // 2) Replace with -Link Junction mode (admin-free)
    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(root, 'install.ps1'),
      '-Link',
      '-TargetDir', pluginTarget
    ], { windowsHide: true });
    assert.equal(existsSync(join(pluginTarget, 'hooks.json')), true);

    // 3) Uninstall with -KeepConfig preserves data dir and user-authored rule, removes junction safely without touching repo
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'config.json'), '{"ok":true}', 'utf8');
    mkdirSync(rulesDir, { recursive: true });
    writeFileSync(ruleFile, '# custom user rule without marker\n', 'utf8');

    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(root, 'uninstall.ps1'),
      '-KeepConfig',
      '-HomeDir', fakeHome
    ], { windowsHide: true });
    assert.equal(existsSync(pluginTarget), false);
    assert.equal(existsSync(join(root, 'plugin.json')), true, 'uninstalling junction must never delete repo files');
    assert.equal(existsSync(join(dataDir, 'config.json')), true);
    assert.equal(existsSync(ruleFile), true);

    // 4) Full uninstall removes data dir and managed rule
    writeFileSync(ruleFile, '<!-- managed-by: agy-keel -->\n# Managed\n', 'utf8');
    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(root, 'uninstall.ps1'),
      '-HomeDir', fakeHome
    ], { windowsHide: true });
    assert.equal(existsSync(dataDir), false);
    assert.equal(existsSync(ruleFile), false);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

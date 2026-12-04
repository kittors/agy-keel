import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  classifySessionTask,
  extractSessionTasks,
  parseEtimeSec,
  parseListeningLsofOutput,
  parseSizeMb,
  parseTopMemOutput
} from '../src/modules/memory-guard/collector.ts';
import {
  cleanOldSpills,
  inspectHooksHealth,
  listArchives,
  restartSidecarProcess,
  terminateSessionTaskBatch,
  terminateSessionTaskProcess
} from '../src/modules/memory-guard/healer.ts';
import type { ProcessInfo } from '../src/types/memory.ts';

function proc(p: Partial<ProcessInfo> & { pid: number; ppid: number; args: string }): ProcessInfo {
  return {
    rss_mb: p.mem_mb ?? 0,
    mem_mb: p.mem_mb ?? 0,
    cmprs_mb: 0,
    cpu_pct: p.cpu_pct ?? 0,
    etime: '05:00',
    age_sec: 300,
    ...p
  };
}

test('size, etime, and top memory parsers match macOS phys_footprint', () => {
  assert.equal(parseSizeMb('2.5G'), 2560);
  assert.equal(parseSizeMb('512M+'), 512);
  assert.equal(parseEtimeSec('1-02:03:04'), 93784);

  const topMap = parseTopMemOutput(`
Processes: 400 total
PID    MEM      CMPRS
2422   1800M    210M
48722  42M      0B
`);
  assert.equal(topMap.get(2422)?.mem_mb, 1800);
  assert.equal(topMap.get(48722)?.mem_mb, 42);
});

test('extractSessionTasks separates core engine from session child tasks and classifies culprits', () => {
  assert.equal(classifySessionTask('python3 -m mlx_lm.server').name, '本地 AI 模型推理 (MLX)');
  assert.equal(classifySessionTask('/Users/dev/go/pkg/tool/darwin_arm64/compile main.go').name, 'Go 编译与测试');
  assert.equal(classifySessionTask('node /repo/my-app/node_modules/.bin/vite').name, '前端开发服务（my-app）');

  const procs = [
    proc({ pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' }),
    proc({ pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 400, ppid: 200, mem_mb: 2400, args: 'python3 -m mlx_lm.generate --model qwen' }),
    proc({ pid: 500, ppid: 1, mem_mb: 3000, args: 'com.apple.Virtualization.VirtualMachine' })
  ];

  const tasks = extractSessionTasks(procs, {
    lsPid: 200,
    agMainPid: 100,
    knownPids: new Set([100, 200, 300]),
    selfPid: 300
  });

  assert.equal(tasks.count, 1);
  assert.equal(tasks.total_mb, 2400);
  assert.equal(tasks.items[0].pid, 400);
  assert.equal(tasks.items[0].stoppable, true);
});

test('healer safety guards reject core processes and allow only valid child tasks or third-party sidecars', () => {
  const procs = [
    proc({ pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 301, ppid: 200, args: 'node sidecar_sdk/register_loader.js third-party' }),
    proc({ pid: 400, ppid: 200, args: 'python3 worker.py' }),
    proc({ pid: 999, ppid: 1, args: 'external-app' })
  ];

  const killed: Array<[number, unknown]> = [];
  const fakeKill = (pid: number, sig?: NodeJS.Signals | number) => { killed.push([pid, sig]); };

  assert.equal(terminateSessionTaskProcess({ pid: 200, rawProcs: procs, currentPid: 300, killFn: fakeKill }).ok, false);
  assert.equal(terminateSessionTaskProcess({ pid: 300, rawProcs: procs, currentPid: 300, killFn: fakeKill }).ok, false);
  assert.equal(terminateSessionTaskProcess({ pid: 999, rawProcs: procs, currentPid: 300, killFn: fakeKill }).ok, false);

  const okTask = terminateSessionTaskProcess({ pid: 400, rawProcs: procs, currentPid: 300, killFn: fakeKill });
  assert.equal(okTask.ok, true);

  assert.equal(restartSidecarProcess({ pid: 300, rawProcs: procs, currentPid: 300, killFn: fakeKill }).ok, false);
  assert.equal(restartSidecarProcess({ pid: 301, rawProcs: procs, currentPid: 300, killFn: fakeKill }).ok, true);
  assert.deepEqual(killed, [[400, 'SIGTERM'], [301, 'SIGTERM']]);
});

test('healer detects blocking hooks, cleans stale spills, and lists legacy archives', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-heal-'));
  try {
    const hooksPath = join(dir, 'hooks.json');
    writeFileSync(hooksPath, '{"cmd":"orca-status && command -p cat &"}');
    const health = inspectHooksHealth({ hooksPath });
    assert.equal(health.ok, false);
    assert.ok(health.issue?.includes('orca-status'));

    const spillsDir = join(dir, 'spills');
    mkdirSync(spillsDir, { recursive: true });
    const oldFile = join(spillsDir, 'old.txt');
    const freshFile = join(spillsDir, 'fresh.txt');
    writeFileSync(oldFile, 'old');
    writeFileSync(freshFile, 'fresh');
    const oldDate = new Date(Date.now() - 48 * 3600 * 1000);
    utimesSync(oldFile, oldDate, oldDate);
    assert.equal(cleanOldSpills(spillsDir, { spillsMaxAgeHours: 24 }), 1);

    const archiveDir = join(dir, 'archive');
    const legacyAuto = join(archiveDir, 'auto-brain-frames');
    const keelBrain = join(archiveDir, 'brain-pngs');
    mkdirSync(legacyAuto, { recursive: true });
    mkdirSync(keelBrain, { recursive: true });
    writeFileSync(join(archiveDir, 'brain-conv1111-png-2026.tar.gz'), 'a');
    writeFileSync(join(legacyAuto, 'brain-conv2222-png-2026.tar.gz'), 'b');
    writeFileSync(join(keelBrain, 'brain-conv3333-png-2026.tar.gz'), 'c');
    const listed = listArchives({ archiveDir, archiveBrainDir: keelBrain, legacyAutoBrainArchiveDir: legacyAuto });
    assert.equal(listed.brainArchives.length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseListeningLsofOutput normalizes wildcard listeners and terminateSessionTaskBatch enforces guards', () => {
  const sample = ['p401', 'cnode', 'n*:3000', 'n[::]:3000', 'n127.0.0.1:8080', 'p402', 'cpostgres', 'n[::1]:5432'].join('\n');
  const map = parseListeningLsofOutput(sample);
  assert.deepEqual(map.get(401)?.map(p => p.port), [3000, 8080]);
  assert.equal(map.get(401)?.[0].endpoint, '127.0.0.1:3000');
  assert.equal(map.get(401)?.[1].endpoint, '127.0.0.1:8080');
  assert.equal(map.get(402)?.length, 1);
  assert.equal(map.get(402)?.[0].endpoint, '127.0.0.1:5432');

  const procs = [
    proc({ pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 400, ppid: 200, args: 'python3 worker.py' }),
    proc({ pid: 401, ppid: 200, args: 'go run ./cmd/api' }),
    proc({ pid: 999, ppid: 1, args: 'external-app' })
  ];
  const killed: Array<[number, unknown]> = [];
  const res = terminateSessionTaskBatch({
    pids: [400, 401, 200, 300, 999, 400],
    rawProcs: procs,
    currentPid: 300,
    killFn: (pid, sig) => { killed.push([pid, sig]); }
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.stopped, [400, 401]);
  assert.deepEqual(res.failed.map(f => f.pid), [200, 300, 999]);
  assert.deepEqual(killed, [[400, 'SIGTERM'], [401, 'SIGTERM']]);
});

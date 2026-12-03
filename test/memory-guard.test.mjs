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
} from '../lib/modules/memory-guard/collector.mjs';
import {
  cleanOldSpills,
  inspectHooksHealth,
  listArchives,
  restartSidecarProcess,
  terminateSessionTaskBatch,
  terminateSessionTaskProcess
} from '../lib/modules/memory-guard/healer.mjs';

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
  assert.equal(topMap.get(2422).mem_mb, 1800);
  assert.equal(topMap.get(48722).mem_mb, 42);
});

test('extractSessionTasks separates core engine from session child tasks and classifies culprits', () => {
  assert.equal(classifySessionTask('python3 -m mlx_lm.server').name, '本地 AI 模型推理 (MLX)');
  assert.equal(classifySessionTask('/Users/dev/go/pkg/tool/darwin_arm64/compile main.go').name, 'Go 编译与测试');
  assert.equal(classifySessionTask('node /repo/my-app/node_modules/.bin/vite').name, '前端开发服务（my-app）');

  const procs = [
    { pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' },
    { pid: 400, ppid: 200, mem_mb: 2400, args: 'python3 -m mlx_lm.generate --model qwen' },
    { pid: 500, ppid: 1, mem_mb: 3000, args: 'com.apple.Virtualization.VirtualMachine' }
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
    { pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, args: 'node sidecar_sdk/register_loader.js keel' },
    { pid: 301, ppid: 200, args: 'node sidecar_sdk/register_loader.js third-party' },
    { pid: 400, ppid: 200, args: 'python3 worker.py' },
    { pid: 999, ppid: 1, args: 'external-app' }
  ];

  const killed = [];
  const fakeKill = (pid, sig) => killed.push([pid, sig]);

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
    assert.ok(health.issue.includes('orca-status'));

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

test('parseListeningLsofOutput normalizes wildcard listeners and deduplicates per pid/port', () => {
  const sample = [
    'p401',
    'cnode',
    'n*:3000',
    'n[::]:3000',
    'n127.0.0.1:8080',
    'p402',
    'cpostgres',
    'n[::1]:5432'
  ].join('\n');
  const map = parseListeningLsofOutput(sample);
  assert.deepEqual(map.get(401).map(p => p.port), [3000, 8080]);
  assert.equal(map.get(401)[0].endpoint, '127.0.0.1:3000');
  assert.equal(map.get(401)[1].endpoint, '127.0.0.1:8080');
  assert.equal(map.get(402).length, 1);
  assert.equal(map.get(402)[0].endpoint, '127.0.0.1:5432');
});

test('classifySessionTask identifies major runtimes and extractSessionTasks groups low-memory services by conversation', () => {
  assert.equal(classifySessionTask('go run ./cmd/api').runtime, 'go');
  assert.equal(classifySessionTask('python3 -m http.server 8000').runtime, 'python');
  assert.equal(classifySessionTask('java -jar order-service.jar').runtime, 'java');
  assert.equal(classifySessionTask('cargo run --release').runtime, 'rust');
  assert.equal(classifySessionTask('redis-server --port 6379').runtime, 'redis');
  assert.equal(classifySessionTask('postgres -D /usr/local/var/postgres').runtime, 'postgres');
  assert.equal(classifySessionTask('docker compose up').runtime, 'docker');
  assert.equal(classifySessionTask('node server.mjs').runtime, 'node');

  const procs = [
    { pid: 100, ppid: 1, mem_mb: 500, cpu_pct: 1.2, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, mem_mb: 1400, cpu_pct: 2.5, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, mem_mb: 48, cpu_pct: 0.4, args: 'node sidecar_sdk/register_loader.js keel' },
    { pid: 410, ppid: 200, mem_mb: 2, cpu_pct: 0.0, args: '/bin/zsh -lc go run ./cmd/api' },
    { pid: 411, ppid: 410, mem_mb: 3, cpu_pct: 4.5, args: 'go run ./cmd/api' },
    { pid: 412, ppid: 200, mem_mb: 120, cpu_pct: 12.0, args: 'python3 worker.py --queue orders' }
  ];
  const listeningMap = new Map([
    [411, [{ host: '127.0.0.1', port: 8080, endpoint: '127.0.0.1:8080', protocol: 'http', url: 'http://127.0.0.1:8080' }]]
  ]);
  const procDetailsMap = new Map([
    [411, { cwd: '/Users/dev/orders-api', convId: 'conv-orders-1' }],
    [412, { cwd: '/Users/dev/orders-api', convId: 'conv-orders-1' }]
  ]);
  const sessions = [
    { id: 'conv-orders-1', title: '订单中心接口联调', status: 'running', workspace: '/Users/dev/orders-api' }
  ];

  const tasks = extractSessionTasks(procs, {
    lsPid: 200,
    agMainPid: 100,
    knownPids: new Set([100, 200, 300]),
    selfPid: 300,
    minDisplayMb: 15,
    listeningMap,
    procDetailsMap,
    sessions
  });

  // 空壳 zsh(410) 因无端口且有存活子进程 411 应被折叠；仅有 3 MB 但监听 8080 的 Go 服务 411 必保留
  assert.deepEqual(tasks.items.map(t => t.pid).sort((a, b) => a - b), [411, 412]);
  assert.equal(tasks.listening_count, 1);
  assert.equal(tasks.groups.length, 1);
  assert.equal(tasks.groups[0].conversation_id, 'conv-orders-1');
  assert.equal(tasks.groups[0].title, '订单中心接口联调');
  assert.equal(tasks.groups[0].items.length, 2);
  assert.equal(tasks.groups[0].port_count, 1);
});

test('terminateSessionTaskBatch stops valid child tasks while rejecting core and external pids', () => {
  const procs = [
    { pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, args: 'node sidecar_sdk/register_loader.js keel' },
    { pid: 400, ppid: 200, args: 'python3 worker.py' },
    { pid: 401, ppid: 200, args: 'go run ./cmd/api' },
    { pid: 999, ppid: 1, args: 'external-app' }
  ];
  const killed = [];
  const res = terminateSessionTaskBatch({
    pids: [400, 401, 200, 300, 999, 400],
    rawProcs: procs,
    currentPid: 300,
    killFn: (pid, sig) => killed.push([pid, sig])
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.stopped, [400, 401]);
  assert.deepEqual(res.failed.map(f => f.pid), [200, 300, 999]);
  assert.deepEqual(killed, [[400, 'SIGTERM'], [401, 'SIGTERM']]);
});

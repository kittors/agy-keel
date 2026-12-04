import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  classifySessionTask,
  collectProjectWorkspaces,
  extractSessionTasks,
  isSystemOrDesktopAppProc,
  isValidProjectWorkspacePath,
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

test('collectProjectWorkspaces filters non-project paths and extractSessionTasks builds 3-level project_groups including detached project services', () => {
  assert.equal(isValidProjectWorkspacePath('/Users/dev'), false);
  assert.equal(isValidProjectWorkspacePath('/Users/dev/.orca/bots/demo'), false);
  assert.equal(isValidProjectWorkspacePath('/tmp'), false);
  assert.equal(isValidProjectWorkspacePath('/Users/dev/Developer/Satin'), true);
  assert.equal(isSystemOrDesktopAppProc('/Applications/WeChat.app/Contents/MacOS/WeChat'), true);
  assert.equal(isSystemOrDesktopAppProc('/usr/libexec/rapportd'), true);
  assert.equal(isSystemOrDesktopAppProc('python3 serve.py 5192 .'), false);

  const summaryIndex = new Map([
    ['conv-satin-1', {
      id: 'conv-satin-1',
      title: 'Satin 官网设计稿预览',
      projectId: 'proj-satin',
      projectName: 'Satin',
      workspacePaths: ['/Users/dev/Developer/opensource/Satin'],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_RUNNING',
      updatedAtMs: 2000
    }],
    ['conv-plume-1', {
      id: 'conv-plume-1',
      title: 'Plume 构建测试',
      projectId: 'proj-plume',
      projectName: 'plume',
      workspacePaths: ['/Users/dev/Developer/plume'],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_RUNNING',
      updatedAtMs: 1800
    }],
    ['conv-standalone-1', {
      id: 'conv-standalone-1',
      title: '独立会话排查任务',
      projectId: '',
      projectName: '',
      workspacePaths: [],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_RUNNING',
      updatedAtMs: 1900
    }],
    ['conv-orca-bot', {
      id: 'conv-orca-bot',
      title: 'Orca Bot',
      projectId: 'orca',
      projectName: 'orca',
      workspacePaths: ['/Users/dev/.orca/bots/helper'],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_IDLE',
      updatedAtMs: 2500
    }]
  ]);

  const workspaces = collectProjectWorkspaces(summaryIndex, []);
  assert.equal(workspaces.some(w => w.path.includes('.orca')), false);
  assert.equal(workspaces.length, 2);

  const procs = [
    { pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' },
    // 脱离进程树（ppid=1）但命中 Satin 项目的本地 HTTP 服务
    { pid: 501, ppid: 1, mem_mb: 12, cpu_pct: 0.3, args: 'python3 serve.py 5192 .' },
    // 桌面应用监听端口：必须被严格排除
    { pid: 502, ppid: 1, mem_mb: 180, cpu_pct: 1.0, args: '/Applications/WeChat.app/Contents/MacOS/WeChat' },
    // 会话进程树下的 plume 测试进程
    { pid: 503, ppid: 200, mem_mb: 64, cpu_pct: 8.0, args: 'go test ./...' },
    // 独立会话下的子进程
    { pid: 504, ppid: 200, mem_mb: 45, cpu_pct: 2.0, args: 'python3 analyze.py' }
  ];
  const listeningMap = new Map([
    [300, [{ host: '127.0.0.1', port: 49746, endpoint: '127.0.0.1:49746', protocol: 'tcp', url: '' }]],
    [501, [{ host: '127.0.0.1', port: 5192, endpoint: '127.0.0.1:5192', protocol: 'http', url: 'http://127.0.0.1:5192' }]],
    [502, [{ host: '127.0.0.1', port: 19999, endpoint: '127.0.0.1:19999', protocol: 'tcp', url: '' }]]
  ]);
  const procDetailsMap = new Map([
    [501, { cwd: '/Users/dev/Developer/opensource/Satin', convId: '' }],
    [502, { cwd: '/Users/dev/Developer/opensource/Satin', convId: '' }],
    [503, { cwd: '/Users/dev/Developer/plume', convId: '' }],
    [504, { cwd: '/tmp', convId: 'conv-standalone-1' }]
  ]);

  const tasks = extractSessionTasks(procs, {
    lsPid: 200,
    agMainPid: 100,
    knownPids: new Set([100, 200, 300]),
    selfPid: 300,
    minDisplayMb: 15,
    listeningMap,
    procDetailsMap,
    summaryIndex,
    projectWorkspaces: workspaces
  });

  // 应包含 501（脱离进程树的 Satin 项目服务）、503（plume 会话测试）、504（独立会话）；不含 300（Sidecar）与 502（桌面应用 WeChat）
  assert.deepEqual(tasks.items.map(t => t.pid).sort((a, b) => a - b), [501, 503, 504]);
  assert.equal(tasks.listening_count, 1);
  assert.deepEqual(tasks.project_service_pids, [501]);

  const satinProj = tasks.project_groups.find(pg => pg.project_name === 'Satin');
  assert.ok(satinProj);
  assert.equal(satinProj.is_project, true);
  assert.equal(satinProj.port_count, 1);
  assert.equal(satinProj.sessions[0].conversation_id, 'conv-satin-1');
  assert.equal(satinProj.sessions[0].items[0].source, 'project-service');
  assert.equal(satinProj.sessions[0].items[0].stoppable, true);

  const standaloneProj = tasks.project_groups.find(pg => pg.key === '__standalone__');
  assert.ok(standaloneProj);
  assert.equal(standaloneProj.project_name, '独立会话');
  assert.equal(standaloneProj.is_project, false);
  assert.equal(standaloneProj.sessions[0].conversation_id, 'conv-standalone-1');

  // healer 安全停止：认证项目服务 501 可停止，WeChat 502 即使误传入白名单也必须因 /Applications/ 硬规则拦截
  const killed = [];
  const fakeKill = (pid, sig) => killed.push([pid, sig]);
  const allowed = new Set([501, 502]);
  assert.equal(terminateSessionTaskProcess({ pid: 501, rawProcs: procs, currentPid: 300, allowedProjectServicePids: allowed, killFn: fakeKill }).ok, true);
  assert.equal(terminateSessionTaskProcess({ pid: 502, rawProcs: procs, currentPid: 300, allowedProjectServicePids: allowed, killFn: fakeKill }).ok, false);
  assert.deepEqual(killed, [[501, 'SIGTERM']]);
});

test('extractSessionTasks aggregates multiple sessions under one project and multiple categories within one session', () => {
  const summaryIndex = new Map([
    ['conv-a', {
      id: 'conv-a',
      title: '全栈联调会话',
      projectId: 'proj-mall',
      projectName: 'mall-web',
      workspacePaths: ['/Users/dev/Developer/mall-web'],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_RUNNING',
      updatedAtMs: 5000
    }],
    ['conv-b', {
      id: 'conv-b',
      title: '数据库迁移会话',
      projectId: 'proj-mall',
      projectName: 'mall-web',
      workspacePaths: ['/Users/dev/Developer/mall-web'],
      parentId: '',
      status: 'CASCADE_RUN_STATUS_RUNNING',
      updatedAtMs: 4500
    }]
  ]);

  const procs = [
    { pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' },
    // conv-a 内同时运行：前端 Vite、后端 Go API、Redis、2 个 Go 测试（共 3 大分类 5 个进程）
    { pid: 601, ppid: 200, mem_mb: 90, args: 'node /Users/dev/Developer/mall-web/node_modules/.bin/vite --port 5173' },
    { pid: 602, ppid: 200, mem_mb: 45, args: 'go run ./cmd/api' },
    { pid: 603, ppid: 200, mem_mb: 28, args: 'redis-server --port 6379' },
    { pid: 604, ppid: 200, mem_mb: 55, args: 'go test ./internal/order/...' },
    { pid: 605, ppid: 200, mem_mb: 42, args: 'go test ./internal/pay/...' },
    // conv-b 属于同一个项目 mall-web，运行 Python 迁移脚本
    { pid: 606, ppid: 200, mem_mb: 35, args: 'python3 scripts/migrate.py' }
  ];
  const listeningMap = new Map([
    [601, [{ host: '127.0.0.1', port: 5173, endpoint: '127.0.0.1:5173', protocol: 'http', url: 'http://127.0.0.1:5173' }]],
    [602, [{ host: '127.0.0.1', port: 8080, endpoint: '127.0.0.1:8080', protocol: 'http', url: 'http://127.0.0.1:8080' }]],
    [603, [{ host: '127.0.0.1', port: 6379, endpoint: '127.0.0.1:6379', protocol: 'tcp', url: '' }]]
  ]);
  const procDetailsMap = new Map([
    [601, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-a' }],
    [602, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-a' }],
    [603, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-a' }],
    [604, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-a' }],
    [605, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-a' }],
    [606, { cwd: '/Users/dev/Developer/mall-web', convId: 'conv-b' }]
  ]);

  const tasks = extractSessionTasks(procs, {
    lsPid: 200,
    agMainPid: 100,
    knownPids: new Set([100, 200, 300]),
    selfPid: 300,
    minDisplayMb: 15,
    listeningMap,
    procDetailsMap,
    summaryIndex
  });

  // 同项目的两个会话（conv-a / conv-b）应聚合在唯一一级项目 mall-web 下
  assert.equal(tasks.project_groups.length, 1);
  const mall = tasks.project_groups[0];
  assert.equal(mall.project_name, 'mall-web');
  assert.equal(mall.session_count, 2);
  assert.equal(mall.count, 6);
  assert.equal(mall.port_count, 3);
  assert.equal(mall.stoppable_count, 6);

  // conv-a 内部按优先级有序聚合为 3 个分类：web(2) -> data(1) -> build(2)
  const convA = mall.sessions.find(s => s.conversation_id === 'conv-a');
  assert.ok(convA);
  assert.deepEqual(convA.categories.map(c => [c.key, c.count]), [
    ['web', 2],
    ['data', 1],
    ['build', 2]
  ]);
  assert.equal(convA.categories[0].label, '开发与接口服务');
  assert.equal(convA.categories[1].label, '数据与容器服务');
  assert.equal(convA.categories[2].label, '编译与测试任务');

  // conv-b 内部应为单个 bg 分类
  const convB = mall.sessions.find(s => s.conversation_id === 'conv-b');
  assert.ok(convB);
  assert.deepEqual(convB.categories.map(c => [c.key, c.count]), [['bg', 1]]);
});

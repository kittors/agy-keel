import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifySessionTask,
  collectProjectWorkspaces,
  extractSessionTasks,
  isSystemOrDesktopAppProc,
  isValidProjectWorkspacePath
} from '../src/modules/memory-guard/collector.ts';
import { terminateSessionTaskProcess } from '../src/modules/memory-guard/healer.ts';
import type { ListeningPort, ProcessInfo } from '../src/types/memory.ts';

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
    proc({ pid: 100, ppid: 1, mem_mb: 500, cpu_pct: 1.2, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' }),
    proc({ pid: 200, ppid: 100, mem_mb: 1400, cpu_pct: 2.5, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, mem_mb: 48, cpu_pct: 0.4, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 410, ppid: 200, mem_mb: 2, cpu_pct: 0.0, args: '/bin/zsh -lc go run ./cmd/api' }),
    proc({ pid: 411, ppid: 410, mem_mb: 3, cpu_pct: 4.5, args: 'go run ./cmd/api' }),
    proc({ pid: 412, ppid: 200, mem_mb: 120, cpu_pct: 12.0, args: 'python3 worker.py --queue orders' })
  ];
  const listeningMap = new Map<number, ListeningPort[]>([
    [411, [{ host: '127.0.0.1', port: 8080, endpoint: '127.0.0.1:8080', protocol: 'http', url: 'http://127.0.0.1:8080' }]]
  ]);
  const procDetailsMap = new Map([
    [411, { cwd: '/Users/dev/orders-api', convId: 'conv-orders-1' }],
    [412, { cwd: '/Users/dev/orders-api', convId: 'conv-orders-1' }]
  ]);
  const sessions = [{ id: 'conv-orders-1', title: '订单中心接口联调', status: 'running', workspace: '/Users/dev/orders-api' }];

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

  assert.deepEqual(tasks.items.map(t => t.pid).sort((a, b) => a - b), [411, 412]);
  assert.equal(tasks.listening_count, 1);
  assert.equal(tasks.groups.length, 1);
  assert.equal(tasks.groups[0].conversation_id, 'conv-orders-1');
  assert.equal(tasks.groups[0].title, '订单中心接口联调');
  assert.equal(tasks.groups[0].items.length, 2);
  assert.equal(tasks.groups[0].port_count, 1);
});

test('collectProjectWorkspaces filters non-project paths and builds 3-level project_groups including detached project services', () => {
  assert.equal(isValidProjectWorkspacePath('/Users/dev'), false);
  assert.equal(isValidProjectWorkspacePath('/Users/dev/.orca/bots/demo'), false);
  assert.equal(isValidProjectWorkspacePath('/tmp'), false);
  assert.equal(isValidProjectWorkspacePath('/Users/dev/Developer/Satin'), true);
  assert.equal(isSystemOrDesktopAppProc('/Applications/WeChat.app/Contents/MacOS/WeChat'), true);
  assert.equal(isSystemOrDesktopAppProc('/usr/libexec/rapportd'), true);
  assert.equal(isSystemOrDesktopAppProc('python3 serve.py 5192 .'), false);

  const summaryIndex = new Map([
    ['conv-satin-1', { id: 'conv-satin-1', title: 'Satin 官网设计稿预览', projectId: 'proj-satin', projectName: 'Satin', workspacePaths: ['/Users/dev/Developer/opensource/Satin'], parentId: '', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: 2000 }],
    ['conv-plume-1', { id: 'conv-plume-1', title: 'Plume 构建测试', projectId: 'proj-plume', projectName: 'plume', workspacePaths: ['/Users/dev/Developer/plume'], parentId: '', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: 1800 }],
    ['conv-standalone-1', { id: 'conv-standalone-1', title: '独立会话排查任务', projectId: '', projectName: '', workspacePaths: [], parentId: '', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: 1900 }],
    ['conv-orca-bot', { id: 'conv-orca-bot', title: 'Orca Bot', projectId: 'orca', projectName: 'orca', workspacePaths: ['/Users/dev/.orca/bots/helper'], parentId: '', status: 'CASCADE_RUN_STATUS_IDLE', updatedAtMs: 2500 }]
  ]);

  const workspaces = collectProjectWorkspaces(summaryIndex, []);
  assert.equal(workspaces.some(w => w.path.includes('.orca')), false);
  assert.equal(workspaces.length, 2);

  const procs = [
    proc({ pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' }),
    proc({ pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 501, ppid: 1, mem_mb: 12, cpu_pct: 0.3, args: 'python3 serve.py 5192 .' }),
    proc({ pid: 502, ppid: 1, mem_mb: 180, cpu_pct: 1.0, args: '/Applications/WeChat.app/Contents/MacOS/WeChat' }),
    proc({ pid: 503, ppid: 200, mem_mb: 64, cpu_pct: 8.0, args: 'go test ./...' }),
    proc({ pid: 504, ppid: 200, mem_mb: 45, cpu_pct: 2.0, args: 'python3 analyze.py' })
  ];
  const listeningMap = new Map<number, ListeningPort[]>([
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

  const killed: Array<[number, unknown]> = [];
  const fakeKill = (pid: number, sig?: NodeJS.Signals | number) => { killed.push([pid, sig]); };
  const allowed = new Set([501, 502]);
  assert.equal(terminateSessionTaskProcess({ pid: 501, rawProcs: procs, currentPid: 300, allowedProjectServicePids: allowed, killFn: fakeKill }).ok, true);
  assert.equal(terminateSessionTaskProcess({ pid: 502, rawProcs: procs, currentPid: 300, allowedProjectServicePids: allowed, killFn: fakeKill }).ok, false);
  assert.deepEqual(killed, [[501, 'SIGTERM']]);
});

test('extractSessionTasks aggregates multiple sessions under one project and multiple categories within one session', () => {
  const summaryIndex = new Map([
    ['conv-a', { id: 'conv-a', title: '全栈联调会话', projectId: 'proj-mall', projectName: 'mall-web', workspacePaths: ['/Users/dev/Developer/mall-web'], parentId: '', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: 5000 }],
    ['conv-b', { id: 'conv-b', title: '数据库迁移会话', projectId: 'proj-mall', projectName: 'mall-web', workspacePaths: ['/Users/dev/Developer/mall-web'], parentId: '', status: 'CASCADE_RUN_STATUS_RUNNING', updatedAtMs: 4500 }]
  ]);
  const procs = [
    proc({ pid: 100, ppid: 1, mem_mb: 500, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' }),
    proc({ pid: 200, ppid: 100, mem_mb: 1400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }),
    proc({ pid: 300, ppid: 200, mem_mb: 48, args: 'node sidecar_sdk/register_loader.js keel' }),
    proc({ pid: 601, ppid: 200, mem_mb: 90, args: 'node /Users/dev/Developer/mall-web/node_modules/.bin/vite --port 5173' }),
    proc({ pid: 602, ppid: 200, mem_mb: 45, args: 'go run ./cmd/api' }),
    proc({ pid: 603, ppid: 200, mem_mb: 28, args: 'redis-server --port 6379' }),
    proc({ pid: 604, ppid: 200, mem_mb: 55, args: 'go test ./internal/order/...' }),
    proc({ pid: 605, ppid: 200, mem_mb: 42, args: 'go test ./internal/pay/...' }),
    proc({ pid: 606, ppid: 200, mem_mb: 35, args: 'python3 scripts/migrate.py' })
  ];
  const listeningMap = new Map<number, ListeningPort[]>([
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

  assert.equal(tasks.project_groups.length, 1);
  const mall = tasks.project_groups[0];
  assert.equal(mall.project_name, 'mall-web');
  assert.equal(mall.session_count, 2);
  assert.equal(mall.count, 6);
  assert.equal(mall.port_count, 3);
  assert.equal(mall.stoppable_count, 6);

  const convA = mall.sessions.find(s => s.conversation_id === 'conv-a');
  assert.ok(convA);
  assert.deepEqual(convA.categories.map(c => [c.key, c.count]), [['web', 2], ['data', 1], ['build', 2]]);
  assert.equal(convA.categories[0].label, '开发与接口服务');

  const convB = mall.sessions.find(s => s.conversation_id === 'conv-b');
  assert.ok(convB);
  assert.deepEqual(convB.categories.map(c => [c.key, c.count]), [['bg', 1]]);
});

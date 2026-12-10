import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { extractPathFromText, normalizeRawPath } from '../src/client/ux/file-menu.ts';
import { buildOpenFileCommand, buildOpenUrlCommand, normalizeLocalFilePath } from '../src/core/os-open.ts';
import { archiveIdleBrainPngs, restoreBrainArchive } from '../src/modules/memory-guard/archive-ops.ts';
import { restartSidecarProcess, terminateSessionTaskProcess } from '../src/modules/memory-guard/process-ops.ts';
import { extractSessionTasks } from '../src/modules/memory-guard/session-tasks.ts';
import { extractProjectHint } from '../src/modules/memory-guard/task-classifier.ts';
import {
  isAntigravityGpuArgs,
  isAntigravityMainArgs,
  isAntigravityRendererArgs,
  isLanguageServerArgs,
  isProtectedSystemProcArgs,
  isSidecarLoaderArgs,
  parseWindowsNetstatOutput,
  parseWindowsPageFileJson,
  parseWindowsProcessJson
} from '../src/modules/memory-guard/win-collector.ts';
import { isMeaningfulCwd, isValidProjectWorkspacePath, matchWorkspaceForProc } from '../src/modules/memory-guard/workspace-index.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('os-open normalizes Windows file:// URIs and builds zero-popup explorer/editor/URL commands', () => {
  assert.equal(
    normalizeLocalFilePath('file:///C:/Users/Dey/My%20Project/results_v2_197.json', 'win32', 'C:\\Users\\Dey'),
    'C:\\Users\\Dey\\My Project\\results_v2_197.json'
  );
  assert.equal(
    normalizeLocalFilePath('/C:/Users/Dey/results_v2_197.json', 'win32', 'C:\\Users\\Dey'),
    'C:\\Users\\Dey\\results_v2_197.json'
  );
  assert.equal(
    normalizeLocalFilePath('~/docs/report.json', 'win32', 'C:\\Users\\Dey'),
    'C:\\Users\\Dey\\docs\\report.json'
  );

  // Windows 文件定位：explorer.exe /select,"..." + windowsVerbatimArguments + windowsHide
  const revealFile = buildOpenFileCommand('C:/Users/Dey/My Project/results_v2_197.json', {
    editor: 'finder',
    isDirectory: false,
    platform: 'win32'
  });
  assert.equal(revealFile.cmd, 'explorer.exe');
  assert.deepEqual(revealFile.args, ['/select,"C:\\Users\\Dey\\My Project\\results_v2_197.json"']);
  assert.equal(revealFile.windowsVerbatimArguments, true);
  assert.equal(revealFile.windowsHide, true);

  // Windows 目录定位：直接用 explorer.exe 打开目录（不带 /select,）
  const revealDir = buildOpenFileCommand('C:/Users/Dey/My Project', {
    editor: 'finder',
    isDirectory: true,
    platform: 'win32'
  });
  assert.equal(revealDir.cmd, 'explorer.exe');
  assert.deepEqual(revealDir.args, ['C:\\Users\\Dey\\My Project']);
  assert.equal(revealDir.windowsHide, true);

  // Windows 默认程序打开：直接 explorer.exe（免疫 & / 空格 / cmd 元字符且无黑框）
  const openDef = buildOpenFileCommand('C:/Users/Dey/A & B/results_v2_197.json', {
    editor: 'default',
    platform: 'win32'
  });
  assert.equal(openDef.cmd, 'explorer.exe');
  assert.deepEqual(openDef.args, ['C:\\Users\\Dey\\A & B\\results_v2_197.json']);
  assert.equal(openDef.windowsHide, true);

  // Windows VS Code / Cursor：启用 shell:true 解析 .cmd，同时保持 windowsHide:true
  const openCode = buildOpenFileCommand('C:/Users/Dey/app.ts', { editor: 'code', line: 42, platform: 'win32' });
  assert.equal(openCode.cmd, 'code');
  assert.deepEqual(openCode.args, ['-g', 'C:\\Users\\Dey\\app.ts:42']);
  assert.equal(openCode.shell, true);
  assert.equal(openCode.windowsHide, true);

  // Windows 外部 URL：rundll32 url.dll,FileProtocolHandler 防止 & 被 cmd 截断
  const openUrl = buildOpenUrlCommand('https://github.com/kittors/agy-keel?a=1&b=2', 'win32');
  assert.equal(openUrl.cmd, 'rundll32.exe');
  assert.deepEqual(openUrl.args, ['url.dll,FileProtocolHandler', 'https://github.com/kittors/agy-keel?a=1&b=2']);
  assert.equal(openUrl.windowsHide, true);

  // macOS 与 Linux 保持原样不回归
  assert.deepEqual(buildOpenFileCommand('/Users/demo/a.json', { editor: 'finder', platform: 'darwin' }).args, ['-R', '/Users/demo/a.json']);
  assert.equal(buildOpenFileCommand('/home/demo/a.json', { editor: 'finder', platform: 'linux' }).cmd, 'xdg-open');
});

test('file-menu path parser handles Windows drive paths, line numbers, file:/// URIs, and platform reveal label', () => {
  assert.deepEqual(normalizeRawPath('C:\\Users\\Dey\\results_v2_197.json'), {
    path: 'C:\\Users\\Dey\\results_v2_197.json',
    line: null
  });
  assert.deepEqual(normalizeRawPath('file:///C:/Users/Dey/My%20Project/results_v2_197.json'), {
    path: 'C:/Users/Dey/My Project/results_v2_197.json',
    line: null
  });
  assert.deepEqual(normalizeRawPath('C:\\Users\\Dey\\My Project\\app.ts:42'), {
    path: 'C:\\Users\\Dey\\My Project\\app.ts',
    line: 42
  });
  assert.deepEqual(normalizeRawPath('D:\\work\\app\\index.ts:88:12'), {
    path: 'D:\\work\\app\\index.ts',
    line: 88
  });
  assert.deepEqual(normalizeRawPath('C:/Users/Dey/app.ts#L25'), {
    path: 'C:/Users/Dey/app.ts',
    line: 25
  });
  assert.deepEqual(extractPathFromText('查看结果 C:\\Users\\Dey\\results_v2_197.json:12 即可'), {
    path: 'C:\\Users\\Dey\\results_v2_197.json',
    line: 12
  });
  assert.equal(normalizeRawPath('https://example.com/a.json'), null);

  const slice = buildRemoteClientSlice('ux-file-menu');
  assert.ok(slice && slice.code.includes('在资源管理器中定位') && slice.code.includes('在访达中定位'));
  assert.doesNotThrow(() => new Function(slice.code));
});

test('Windows process, pagefile, and netstat parsers feed memory-guard & process-ops cleanly', () => {
  const nowMs = Date.UTC(2026, 11, 10, 10, 0, 0);
  const createdMs = nowMs - 3725_000; // 1h 2m 5s ago
  const sampleJson = JSON.stringify({
    procs: [
      {
        ProcessId: 1000,
        ParentProcessId: 500,
        WorkingSetSize: 220 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'Antigravity.exe',
        ExecutablePath: 'C:\\Users\\Dey\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe',
        CommandLine: '"C:\\Users\\Dey\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --remote-debugging-port=0'
      },
      {
        ProcessId: 1010,
        ParentProcessId: 1000,
        WorkingSetSize: 640 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'Antigravity.exe',
        CommandLine: '"C:\\Users\\Dey\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --type=renderer --lang=zh-CN'
      },
      {
        ProcessId: 1020,
        ParentProcessId: 1000,
        WorkingSetSize: 180 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'Antigravity.exe',
        CommandLine: '"C:\\Users\\Dey\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --type=gpu-process'
      },
      {
        ProcessId: 2000,
        ParentProcessId: 1000,
        WorkingSetSize: 950 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'language_server_windows_x64.exe',
        CommandLine: '"C:\\Users\\Dey\\AppData\\Local\\Programs\\Antigravity\\resources\\bin\\language_server_windows_x64.exe" --standalone --enable_sidecars'
      },
      {
        ProcessId: 2100,
        ParentProcessId: 2000,
        WorkingSetSize: 52 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'Antigravity.exe',
        CommandLine: 'node --import=file:///C:/Users/Dey/.gemini/antigravity/lib/node_modules/sidecar_sdk/register_loader.js main.ts'
      },
      {
        ProcessId: 2200,
        ParentProcessId: 2000,
        WorkingSetSize: 45 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'node.exe',
        CommandLine: 'node --import=C:\\Users\\Dey\\.gemini\\antigravity\\lib\\node_modules\\sidecar_sdk\\register_loader.js other.mjs'
      },
      {
        ProcessId: 3000,
        ParentProcessId: 2000,
        WorkingSetSize: 128 * 1024 * 1024,
        CreationDate: new Date(nowMs - 90_000).toISOString(),
        Name: 'node.exe',
        CommandLine: 'node C:\\Users\\Dey\\demo-web\\node_modules\\vite\\bin\\vite.js --port 5173'
      },
      {
        ProcessId: 4000,
        ParentProcessId: 4,
        WorkingSetSize: 64 * 1024 * 1024,
        CreationDate: `/Date(${createdMs})/`,
        Name: 'svchost.exe',
        CommandLine: 'C:\\Windows\\System32\\svchost.exe -k netsvcs'
      }
    ],
    pagefile: [
      { AllocatedBaseSize: 4096, CurrentUsage: 1024 },
      { AllocatedBaseSize: 2048, CurrentUsage: 256 }
    ]
  });

  const procs = parseWindowsProcessJson(sampleJson, nowMs);
  assert.equal(procs.length, 8);
  assert.equal(procs[0].mem_mb, 220);
  assert.equal(procs[0].etime, '01:02:05');

  assert.equal(isAntigravityMainArgs(procs[0].args, procs[0].ppid), true);
  assert.equal(isAntigravityRendererArgs(procs[1].args), true);
  assert.equal(isAntigravityGpuArgs(procs[2].args), true);
  assert.equal(isLanguageServerArgs(procs[3].args), true);
  assert.equal(isSidecarLoaderArgs(procs[4].args), true);
  assert.equal(isSidecarLoaderArgs(procs[5].args), true);
  assert.equal(isProtectedSystemProcArgs(procs[7].args), true);

  const pf = parseWindowsPageFileJson(sampleJson);
  assert.deepEqual(pf, { total_mb: 6144, used_mb: 1280, free_mb: 4864 });

  const netstatText = [
    'Active Connections',
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:5173           0.0.0.0:0              LISTENING       3000',
    '  TCP    [::1]:3000             [::]:0                 侦听            3000',
    '  TCP    127.0.0.1:57180        127.0.0.1:61000        ESTABLISHED     1000'
  ].join('\r\n');
  const listenMap = parseWindowsNetstatOutput(netstatText);
  assert.deepEqual(listenMap.get(3000)?.map(p => p.port), [3000, 5173]);
  assert.equal(listenMap.has(1000), false);

  // 会话任务提取 + 进程安全终止守卫在 Windows 进程树下全通
  const tasks = extractSessionTasks(procs, {
    lsPid: 2000,
    agMainPid: 1000,
    knownPids: new Set([1000, 1010, 1020, 2000, 2100, 2200]),
    selfPid: 2100,
    listeningMap: listenMap
  });
  assert.equal(tasks.items.length, 1);
  assert.equal(tasks.items[0].pid, 3000);
  assert.equal(tasks.items[0].name, '前端开发服务（demo-web）');

  const killed: number[] = [];
  const killFn = (pid: number) => { killed.push(pid); };
  assert.equal(terminateSessionTaskProcess({ pid: 2000, rawProcs: procs, currentPid: 2100, killFn }).ok, false);
  assert.equal(terminateSessionTaskProcess({ pid: 1000, rawProcs: procs, currentPid: 2100, killFn }).ok, false);
  assert.equal(terminateSessionTaskProcess({ pid: 4000, rawProcs: procs, currentPid: 2100, killFn }).ok, false);
  assert.equal(terminateSessionTaskProcess({ pid: 3000, rawProcs: procs, currentPid: 2100, killFn }).ok, true);
  assert.equal(restartSidecarProcess({ pid: 2200, rawProcs: procs, currentPid: 2100, killFn }).ok, true);
  assert.deepEqual(killed, [3000, 2200]);
});

test('Windows workspace validation, project hints, archive restore boundary, and platform-adaptive UI work cleanly', async () => {
  assert.equal(isValidProjectWorkspacePath('C:\\Users\\Dey\\my-app'), true);
  assert.equal(isValidProjectWorkspacePath('D:/work/keel'), true);
  assert.equal(isValidProjectWorkspacePath('/C:/Users/Dey/my-app'), true);
  assert.equal(isValidProjectWorkspacePath('C:\\Windows\\System32'), false);
  assert.equal(isValidProjectWorkspacePath('C:\\Program Files\\Antigravity'), false);
  assert.equal(isValidProjectWorkspacePath('C:\\Users\\Dey'), false);
  assert.equal(isValidProjectWorkspacePath('C:\\Users\\Dey\\AppData\\Local\\Temp'), false);
  assert.equal(isMeaningfulCwd('C:\\Users\\Dey\\my-app'), true);
  assert.equal(isMeaningfulCwd('C:\\Windows\\System32'), false);

  const matched = matchWorkspaceForProc(
    'C:\\Users\\Dey\\my-app\\packages\\web',
    'node vite',
    [{ path: 'C:\\Users\\Dey\\my-app', pathLow: 'c:/users/dey/my-app', projectName: 'my-app', updatedAtMs: 1 }]
  );
  assert.equal(matched?.projectName, 'my-app');
  assert.equal(extractProjectHint('node C:\\Users\\Dey\\demo-web\\node_modules\\vite\\bin\\vite.js'), 'demo-web');

  // 归档打包与还原走相对 tar 文件名 + 跨平台 relative() 越界校验
  const root = mkdtempSync(join(tmpdir(), 'keel-win-arch-'));
  try {
    const brainDir = join(root, 'brain');
    const archiveDir = join(root, 'archive');
    const archiveBrainDir = join(archiveDir, 'brain-pngs');
    const convId = 'conv-win-001';
    const convDir = join(brainDir, convId);
    mkdirSync(convDir, { recursive: true });
    writeFileSync(join(convDir, 'shot1.png'), Buffer.from('fakepng1'));
    writeFileSync(join(convDir, 'shot2.png'), Buffer.from('fakepng2'));

    const archived = await archiveIdleBrainPngs(
      { brainDir, archiveDir, archiveBrainDir },
      { brainPngArchiveThreshold: 1 },
      { conversationId: convId, forceThreshold: true }
    );
    assert.equal(archived.length, 1);
    assert.equal(existsSync(join(convDir, 'shot1.png')), false);

    const restored = await restoreBrainArchive(
      { brainDir, archiveDir, archiveBrainDir },
      archived[0].tarName
    );
    assert.equal(restored.ok, true);
    assert.equal(readFileSync(join(convDir, 'shot1.png'), 'utf8'), 'fakepng1');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  // 面板与设置页 UI 含跨平台资源管理器/访达动态文案且脚本可编译
  const auxHtml = renderAuxPanelHtml({ authToken: 'tok', version: '0.8.11', initialTab: 'processes' });
  assert.ok(auxHtml.includes('fileMgrShortLabel') && auxHtml.includes('资源管理器') && auxHtml.includes('在资源管理器中打开项目目录'));
  for (const m of auxHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]));

  const setHtml = renderSettingsViewHtml({ authToken: 'tok', version: '0.8.11', embedded: true });
  for (const m of setHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]));
});

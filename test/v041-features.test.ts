import assert from 'node:assert/strict';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { extractPathFromText, normalizeRawPath } from '../src/client/ux/file-menu.ts';
import {
  computeTargetDimensions,
  resolveImageCompressPlan,
  shouldCompressImageFile
} from '../src/client/ux/image-compress.ts';
import {
  formatFileLinkSnippet,
  inferTextPasteExt,
  isEphemeralSandboxPath,
  isImageLikeFile,
  shouldCollapseFileToLink,
  shouldCollapseImageBatchToPaths
} from '../src/client/ux/input-helpers.ts';
import { normalizeConfig } from '../src/core/config.ts';
import { extractSessionTasks } from '../src/modules/memory-guard/session-tasks.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { handleUxRoutes } from '../src/server/routes-ux.ts';
import type { RouteContext } from '../src/server/types.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('file context menu ignores URLs, IP:port, routes, and long prose while matching real local files', () => {
  assert.equal(normalizeRawPath('http://127.0.0.1:4603/#/map'), null);
  assert.equal(normalizeRawPath('https://github.com/kittors/agy-keel'), null);
  assert.equal(normalizeRawPath('/127.0.0.1:4603'), null);
  assert.equal(normalizeRawPath('//cdn.example.com/bundle.js'), null);
  assert.equal(normalizeRawPath('/settings'), null);
  assert.equal(normalizeRawPath('/chat/12345'), null);

  assert.deepEqual(normalizeRawPath('file:///Users/kittors/Downloads/agy-keel-v0.4.0.zip'), {
    path: '/Users/kittors/Downloads/agy-keel-v0.4.0.zip',
    line: null
  });
  assert.deepEqual(normalizeRawPath('file:///Users/kittors/app/src/index.ts#L42'), {
    path: '/Users/kittors/app/src/index.ts',
    line: 42
  });
  assert.deepEqual(normalizeRawPath('~/Developer/demo/app.tsx:128'), {
    path: '~/Developer/demo/app.tsx',
    line: 128
  });

  // 复现用户截图：网页 URL 绝不可被误识别为本地文件路径
  assert.equal(extractPathFromText('标准入口: http://127.0.0.1:4603/#/map'), null);
  assert.equal(extractPathFromText('免登直达: http://127.0.0.1:4603/#/map?mapAccess=abc'), null);
  assert.equal(extractPathFromText(`${'这是一段普通中文说明文字'.repeat(6)} /Users/kittors/a.ts`), null);
  assert.deepEqual(extractPathFromText('/Users/kittors/Developer/app/main.ts:18'), {
    path: '/Users/kittors/Developer/app/main.ts',
    line: 18
  });

  const slice = buildRemoteClientSlice('ux-file-menu');
  assert.ok(slice && slice.bytes > 500 && slice.bytes < 32 * 1024);
  assert.doesNotThrow(() => new Function(slice.code));
  assert.ok(slice.code.includes("window.addEventListener('contextmenu'"));
  assert.ok(slice.code.includes('stopImmediatePropagation'));
  assert.ok(slice.code.includes('closeContextMenu'));
});

test('long text extension inference, video/xlsx/oversize file classification, and file:// link formatting work accurately', () => {
  assert.equal(inferTextPasteExt('{"a":1,"b":[2,3]}'), 'json');
  assert.equal(inferTextPasteExt('col1\tcol2\tcol3\n1\t2\t3\n4\t5\t6'), 'tsv');
  assert.equal(inferTextPasteExt('a,b,c\n1,2,3\n4,5,6\n7,8,9'), 'csv');
  assert.equal(inferTextPasteExt('SELECT * FROM metrics WHERE ts > 0;'), 'sql');
  assert.equal(inferTextPasteExt('# Report\n- item 1\n- item 2'), 'md');
  assert.equal(inferTextPasteExt('plain long log line output'), 'txt');

  assert.deepEqual(shouldCollapseFileToLink({ name: 'demo.mp4', type: 'video/mp4', size: 300_000 }), { collapse: true, reason: 'media' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'screen.mov', type: '', size: 12_000_000 }), { collapse: true, reason: 'media' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'Q4-report.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 48_000 }), { collapse: true, reason: 'document' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'export.csv', type: 'text/csv', size: 12_000 }), { collapse: true, reason: 'document' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'spec.pdf', type: 'application/pdf', size: 80_000 }), { collapse: true, reason: 'document' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'bundle.zip', type: 'application/zip', size: 120_000 }), { collapse: true, reason: 'archive' });
  // 任意体积的高清图片（如微信 6.2 MB 原图）均必须放行原生上传，绝不误压成文件链接
  assert.equal(isImageLikeFile({ name: 'de93f0f12200da571353f88b132eec18.jpg', type: 'image/jpeg' }), true);
  assert.deepEqual(shouldCollapseFileToLink({ name: 'de93f0f12200da571353f88b132eec18.jpg', type: 'image/jpeg', size: 6_500_000 }, 2 * 1024 * 1024), { collapse: false, reason: 'keep' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'huge.png', type: 'image/png', size: 12_000_000 }, 2 * 1024 * 1024), { collapse: false, reason: 'keep' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'photo.heic', type: '', size: 8_000_000 }, 2 * 1024 * 1024), { collapse: false, reason: 'keep' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'dump.dat', type: 'application/octet-stream', size: 4_500_000 }, 2 * 1024 * 1024), { collapse: true, reason: 'oversize' });
  assert.deepEqual(shouldCollapseFileToLink({ name: 'shot.png', type: 'image/png', size: 180_000 }, 2 * 1024 * 1024), { collapse: false, reason: 'keep' });

  // 批量图片超 9 张自动输出绝对路径：默认关闭不拦截，开启后 >9 张（10 张起）才触发
  const nineImgs = Array.from({ length: 9 }, (_, i) => ({ name: `img-${i}.jpg`, type: 'image/jpeg' }));
  const tenImgs = Array.from({ length: 10 }, (_, i) => ({ name: `img-${i}.jpg`, type: 'image/jpeg' }));
  assert.equal(shouldCollapseImageBatchToPaths(tenImgs, false, 9), false);
  assert.equal(shouldCollapseImageBatchToPaths(nineImgs, true, 9), false);
  assert.equal(shouldCollapseImageBatchToPaths(tenImgs, true, 9), true);

  assert.equal(
    formatFileLinkSnippet('/Users/kittors/Downloads/Q4 报表 (终版).xlsx'),
    '/Users/kittors/Downloads/Q4 报表 (终版).xlsx'
  );
  assert.equal(
    formatFileLinkSnippet('/Users/kittors/Movies/demo.mp4'),
    '/Users/kittors/Movies/demo.mp4'
  );
  assert.equal(
    isEphemeralSandboxPath('/Users/kittors/Library/Containers/com.tencent.xinWeChat/Data/Documents/xwechat_files/wxid_1/temp/RWTemp/2026-12/a.jpg'),
    true
  );
  assert.equal(isEphemeralSandboxPath('/Users/kittors/Downloads/report.xlsx'), false);

  const cfg = normalizeConfig({});
  assert.equal(cfg.ux.pasteCollapse, true);
  assert.equal(cfg.ux.fileLinkPaste, true);
  assert.equal(cfg.ux.fileLinkMaxMb, 2);
  assert.equal(cfg.ux.imageBatchToPath, false);
  assert.equal(cfg.ux.imageBatchThreshold, 9);
  assert.equal(cfg.ux.imageCompress, true);
  assert.equal(cfg.ux.imageCompressQuality, 85);

  // 图片高清压缩计划、尺寸缩放（不放大）与触发门槛校验
  assert.deepEqual(resolveImageCompressPlan(92), { qualityPct: 92, quality: 0.92, maxEdge: 2560, minBytes: 1024 * 1024 });
  assert.deepEqual(resolveImageCompressPlan(85), { qualityPct: 85, quality: 0.85, maxEdge: 2048, minBytes: 1024 * 1024 });
  assert.deepEqual(resolveImageCompressPlan(65), { qualityPct: 65, quality: 0.65, maxEdge: 1280, minBytes: 1024 * 1024 });
  assert.deepEqual(computeTargetDimensions(4032, 3024, 2048), { width: 2048, height: 1536, scaled: true });
  assert.deepEqual(computeTargetDimensions(1440, 900, 2048), { width: 1440, height: 900, scaled: false });
  assert.equal(shouldCompressImageFile({ name: 'wechat.jpg', type: 'image/jpeg', size: 6_200_000 }, { enabled: true }), true);
  assert.equal(shouldCompressImageFile({ name: 'wechat.jpg', type: 'image/jpeg', size: 6_200_000 }, { enabled: false }), false);
  assert.equal(shouldCompressImageFile({ name: 'small.png', type: 'image/png', size: 420_000 }, { enabled: true }), false);
  assert.equal(shouldCompressImageFile({ name: 'anim.gif', type: 'image/gif', size: 4_000_000 }, { enabled: true }), false);
  assert.equal(shouldCompressImageFile({ name: 'logo.svg', type: 'image/svg+xml', size: 2_000_000 }, { enabled: true }), false);

  const inputSlice = buildRemoteClientSlice('ux-input');
  assert.ok(inputSlice && inputSlice.bytes > 500 && inputSlice.bytes < 32 * 1024);
  assert.doesNotThrow(() => new Function(inputSlice.code));
});

test('POST /api/ux/paste-attachment and /api/ux/paste-file persist files cleanly and return fileUrl', async () => {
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
  await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', resolve));
  const createdPaths: string[] = [];
  try {
    const addr = srv.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;

    const textRes = await fetch(`${base}/api/ux/paste-attachment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '{"hello":"keel"}', ext: 'json' })
    }).then(r => r.json() as Promise<{ ok?: boolean; path?: string; name?: string; fileUrl?: string; bytes?: number }>);
    assert.equal(textRes.ok, true);
    assert.ok(textRes.path && textRes.path.endsWith('.json'));
    assert.ok(textRes.fileUrl?.startsWith('file://'));
    createdPaths.push(textRes.path);
    assert.equal(readFileSync(textRes.path, 'utf8'), '{"hello":"keel"}');

    const fakeXlsx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]);
    const binRes = await fetch(`${base}/api/ux/paste-file?name=${encodeURIComponent('../季度报表.xlsx')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: fakeXlsx
    }).then(r => r.json() as Promise<{ ok?: boolean; path?: string; name?: string; fileUrl?: string; bytes?: number }>);
    assert.equal(binRes.ok, true);
    assert.equal(binRes.name, '季度报表.xlsx');
    assert.equal(binRes.bytes, fakeXlsx.length);
    assert.ok(binRes.path && binRes.path.endsWith('.xlsx') && !binRes.path.includes('..'));
    assert.ok(binRes.fileUrl?.startsWith('file://'));
    createdPaths.push(binRes.path);
    assert.deepEqual(readFileSync(binRes.path), fakeXlsx);
  } finally {
    srv.close();
    for (const p of createdPaths) {
      if (existsSync(p)) { try { unlinkSync(p); } catch {} }
    }
  }
});

test('extractSessionTasks collapses homogeneous worker pool processes under the same parent while preserving port services', () => {
  const cwd = '/Users/kittors/Developer/opensource/CliProxy/codeProxy-wt-hardening-20261205';
  const vitestCmd = `/usr/local/bin/node --require ${cwd}/node_modules/vitest/suppress-warnings.cjs ${cwd}/node_modules/vitest/dist/worker.js`;
  const viteCmd = `/usr/local/bin/node ${cwd}/node_modules/.bin/vite --port 4603`;
  const procs = [
    { pid: 1000, ppid: 1, rss_mb: 800, mem_mb: 800, cmprs_mb: 10, cpu_pct: 2, etime: '01:00:00', age_sec: 3600, args: 'language_server_macos_arm' },
    { pid: 98389, ppid: 1000, rss_mb: 12, mem_mb: 12, cmprs_mb: 0, cpu_pct: 0.5, etime: '00:15', age_sec: 15, args: '/bin/zsh -c npx vitest run' },
    { pid: 98393, ppid: 98389, rss_mb: 398, mem_mb: 398, cmprs_mb: 126, cpu_pct: 25.8, etime: '00:12', age_sec: 12, args: vitestCmd },
    { pid: 98395, ppid: 98389, rss_mb: 382, mem_mb: 382, cmprs_mb: 133, cpu_pct: 19.7, etime: '00:11', age_sec: 11, args: vitestCmd },
    { pid: 98397, ppid: 98389, rss_mb: 350, mem_mb: 350, cmprs_mb: 100, cpu_pct: 15.0, etime: '00:10', age_sec: 10, args: vitestCmd },
    { pid: 98401, ppid: 1000, rss_mb: 180, mem_mb: 180, cmprs_mb: 20, cpu_pct: 1.5, etime: '05:00', age_sec: 300, args: viteCmd }
  ];
  const procDetailsMap = new Map([
    [98393, { cwd, convId: '' }],
    [98395, { cwd, convId: '' }],
    [98397, { cwd, convId: '' }],
    [98401, { cwd, convId: '' }]
  ]);
  const listeningMap = new Map([
    [98401, [{ host: '127.0.0.1', port: 4603, endpoint: '127.0.0.1:4603', protocol: 'http' as const, url: 'http://127.0.0.1:4603' }]]
  ]);

  const res = extractSessionTasks(procs, { lsPid: 1000, procDetailsMap, listeningMap });
  assert.equal(res.items.length, 2, '3 homogeneous Vitest workers should collapse into 1 item alongside 1 Vite port service');
  const vitestItem = res.items.find(it => it.ports.length === 0);
  const viteItem = res.items.find(it => it.ports.length === 1);
  assert.ok(vitestItem && viteItem);
  assert.equal(vitestItem.worker_count, 3);
  assert.deepEqual([...(vitestItem.worker_pids || [])].sort((a, b) => a - b), [98393, 98395, 98397]);
  assert.equal(vitestItem.mem_mb, 1130);
  assert.equal(vitestItem.cmprs_mb, 359);
  assert.equal(viteItem.worker_count, undefined);
});

test('Settings view prominently showcases GitHub official logo, repository URL, and link-paste controls', () => {
  const html = renderSettingsViewHtml({ authToken: 'tok', version: '0.4.1', embedded: true });
  assert.ok(html.includes('M12 .297c-6.63 0-12 5.373-12 12'), 'GitHub official Invertocat logo SVG missing');
  assert.ok(html.includes('id="btn-st-github-repo"'));
  assert.ok(html.includes('https://github.com/kittors/agy-keel'));
  assert.ok(html.includes('kittors/agy-keel'));
  assert.ok(html.includes('renderModulesRepoSection'));
  assert.ok(html.includes('data-open-gh'));
  assert.ok(html.includes('data-copy-gh'));
  assert.ok(html.includes('ux.fileLinkPaste'));
  assert.ok(html.includes('ux.fileLinkMaxMb'));
  assert.ok(html.includes('ux.imageBatchToPath'));
  assert.ok(html.includes('ux.imageBatchThreshold'));
  assert.ok(html.includes('ux.imageCompress'));
  assert.ok(html.includes('ux.imageCompressQuality'));

  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 1);
  for (const s of scripts) {
    assert.doesNotThrow(() => new Function(s), 'Settings inline script syntax error');
  }
});

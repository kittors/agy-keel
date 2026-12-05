import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeConfig } from '../src/core/config.ts';
import {
  classifyPageTarget,
  isClosableWebviewTarget,
  isLocalPreviewTarget
} from '../src/core/cdp-protocol.ts';
import { cleanIdleTempMedia, scanFdHotspots } from '../src/modules/memory-guard/archive-ops.ts';
import { evaluateHealth } from '../src/modules/memory-guard/health-eval.ts';
import { buildClientInjectionBundle } from '../src/modules/workspace/enhancer-manifest.ts';
import { renderAuxPanelHtml } from '../src/ui/aux-panel/index.ts';
import { renderSettingsViewHtml } from '../src/ui/settings/index.ts';

test('classifyPageTarget protects Antigravity hub even when title mentions Keel and gates closable webviews strictly', () => {
  const hubWithKeelTitle = {
    id: 'hub-1',
    type: 'page',
    title: 'Keel v0.5.0 架构设计 - Antigravity',
    url: 'https://127.0.0.1:60353/c/29ef6d8c-e836-48a6-9f8a-d1aae8f9ceb8',
    webSocketDebuggerUrl: 'ws://127.0.0.1:60351/devtools/page/hub-1'
  };
  assert.equal(classifyPageTarget(hubWithKeelTitle), 'antigravity-hub');
  assert.equal(isClosableWebviewTarget(hubWithKeelTitle), false);

  const keelPanel = {
    id: 'panel-1',
    type: 'page',
    title: 'Keel',
    url: 'plugin://agy-keel--keel-49553/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:60351/devtools/page/panel-1'
  };
  assert.equal(classifyPageTarget(keelPanel), 'keel-panel');
  assert.equal(isClosableWebviewTarget(keelPanel), false);

  const dataPlaceholder = {
    id: 'data-1',
    type: 'page',
    title: 'data:text/html,<!doctype html>',
    url: 'data:text/html,<!doctype html>',
    webSocketDebuggerUrl: 'ws://127.0.0.1:60351/devtools/page/data-1'
  };
  assert.equal(isClosableWebviewTarget(dataPlaceholder), false);

  const extImage = {
    id: 'img-1',
    type: 'page',
    title: '173328444561089800.jpg (1706×1279)',
    url: 'https://img.jiemian.com/jiemian/original/20241204/173328444561089800.jpg',
    webSocketDebuggerUrl: 'ws://127.0.0.1:60351/devtools/page/img-1'
  };
  assert.equal(classifyPageTarget(extImage), 'webview');
  assert.equal(isClosableWebviewTarget(extImage), true);
  assert.equal(isLocalPreviewTarget(extImage), false);

  const localDev = {
    id: 'dev-1',
    type: 'page',
    title: '国网安徽电力全时空生产管控平台',
    url: 'http://127.0.0.1:19151/dwqskScgk/v2/index.html#/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:60351/devtools/page/dev-1'
  };
  assert.equal(isClosableWebviewTarget(localDev), true);
  assert.equal(isLocalPreviewTarget(localDev), true);
});

test('archive scanner detects jpg/webp media by size threshold and cleanIdleTempMedia spares active sessions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keel-media-v050-'));
  try {
    const brainDir = join(dir, 'brain');
    const nowMs = Date.now();
    const oldSec = Math.floor((nowMs - 10 * 3600_000) / 1000);
    const freshSec = Math.floor((nowMs - 120_000) / 1000);

    // 1) 闲置会话：16 张 .jpg 共 16 MB + 临时沙盒图 + 普通 .md 文档
    const idleConv = join(brainDir, 'idle-conv-001');
    mkdirSync(join(idleConv, 'scratch'), { recursive: true });
    mkdirSync(join(idleConv, '.tempmediaStorage'), { recursive: true });
    mkdirSync(join(idleConv, 'browser_sandbox'), { recursive: true });
    const chunk = Buffer.alloc(1024 * 1024, 0x41);
    for (let i = 0; i < 16; i++) {
      const f = join(idleConv, 'scratch', `shot-${i}.jpg`);
      writeFileSync(f, chunk);
      utimesSync(f, oldSec, oldSec);
    }
    const tmpImg = join(idleConv, '.tempmediaStorage', 'tmp-1.png');
    const sbImg = join(idleConv, 'browser_sandbox', 'sb-1.webp');
    const docFile = join(idleConv, 'notes.md');
    writeFileSync(tmpImg, chunk);
    writeFileSync(sbImg, chunk);
    writeFileSync(docFile, '# keep me');
    for (const p of [tmpImg, sbImg, docFile, idleConv]) utimesSync(p, oldSec, oldSec);

    // 2) 活跃会话：同样有 .tempmediaStorage，绝不可被清理
    const activeConv = join(brainDir, 'active-conv-002');
    mkdirSync(join(activeConv, '.tempmediaStorage'), { recursive: true });
    const activeTmp = join(activeConv, '.tempmediaStorage', 'live.png');
    writeFileSync(activeTmp, chunk);
    utimesSync(activeTmp, freshSec, freshSec);
    utimesSync(activeConv, freshSec, freshSec);

    const hotspots = scanFdHotspots({ brainDir }, { brainIdleHours: 6, brainPngArchiveThreshold: 250 }, nowMs);
    const idleSpot = hotspots.brainHotspots.find(h => h.conversationId === 'idle-conv-001');
    assert.ok(idleSpot, 'idle jpg/webp conversation exceeding 15 MB must be detected even below 250 count');
    assert.equal(idleSpot.meetsThreshold, true);
    assert.equal(idleSpot.eligible, true);

    const cleaned = cleanIdleTempMedia({ brainDir }, { brainIdleHours: 6 }, nowMs);
    assert.equal(cleaned.filesRemoved, 2);
    assert.equal(cleaned.freedMb, 2);
    assert.equal(cleaned.conversationsTouched, 1);
    assert.equal(existsSync(tmpImg), false);
    assert.equal(existsSync(sbImg), false);
    assert.equal(existsSync(docFile), true, 'normal markdown artifacts must never be deleted');
    assert.equal(existsSync(activeTmp), true, 'active conversation temp media must never be deleted');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('evaluateHealth calibrates steady GOMEMLIMIT envelope to avoid false critical alerts while catching spikes', () => {
  const baseLs = {
    pid: 100, mem_mb: 3347, rss_mb: 2300, cmprs_mb: 1047, age_sec: 86400, etime: '01-00:00:00',
    total_fds: 2500, closed_sockets: 0, brain_fds: 1000, conv_db_fds: 800, cli_conv_fds: 20,
    max_dup_db: 2, max_dup_db_name: '', has_gomemlimit: true, gomemlimit_value: '3072MiB'
  };
  const steady = evaluateHealth({ language_server: baseLs, growth_mb_per_hour: 15 }, { lsMemWarnMb: 3200, lsMemCritMb: 4500 });
  assert.equal(steady.status, 'HEALTHY', 'steady footprint within 1.15x active GOMEMLIMIT must not spam red alerts');

  const spiking = evaluateHealth({ language_server: baseLs, growth_mb_per_hour: 260 }, { lsMemWarnMb: 3200, lsMemCritMb: 4500 });
  assert.equal(spiking.status, 'WARN', 'rapidly rising memory above threshold must still warn immediately');
});

test('longChatRenderTrim injects content-visibility CSS when enabled, and UI ships deterministic narrow filter bar + webview close controls', () => {
  const cfgOn = normalizeConfig({ modules: { workspaceUx: true } });
  assert.equal(cfgOn.ux.longChatRenderTrim, true);
  const bundleOn = buildClientInjectionBundle({ config: cfgOn, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 't' });
  const allClientCode = [bundleOn.code, ...(bundleOn.remoteSlices || []).map(s => s.getCode())].join('\n');
  assert.ok(allClientCode.includes('content-visibility: auto'));

  const auxHtml = renderAuxPanelHtml({ authToken: 't', version: '0.5.0' });
  assert.ok(auxHtml.includes('keel-filter-picks'));
  assert.ok(auxHtml.includes('keel-filter-meta'));
  assert.ok(auxHtml.includes('.keel-filter-row.has-meta'));
  assert.ok(auxHtml.includes('/api/memory/close-page'));
  assert.ok(auxHtml.includes('/api/memory/close-idle-pages'));
  assert.ok(auxHtml.includes('清闲置 ('));
  assert.ok(auxHtml.includes('系统内置'));
  assert.ok(auxHtml.includes('堆已紧凑（维持 '));

  const settingsHtml = renderSettingsViewHtml({ authToken: 't', version: '0.5.0', embedded: true });
  assert.ok(settingsHtml.includes('长对话视口外渲染休眠'));
});

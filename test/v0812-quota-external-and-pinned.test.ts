import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { patchFilterRowLive } from '../src/client/spotlight/filter-render.ts';
import { buildSpotlightFilterStyles } from '../src/client/spotlight/filter-styles.ts';
import { buildSidebarQuotaCss } from '../src/client/ux/sidebar-quota-css.ts';
import { buildQuotaWinTooltip, parseSidebarQuotaResponse } from '../src/client/ux/sidebar-quota-data.ts';
import { DEFAULT_CONFIG } from '../src/core/config-defaults.ts';
import { discoverExternalConversationDirs } from '../src/core/paths.ts';
import { applyPairWindowRefCaps, type EnrichableQuotaWin } from '../src/modules/telemetry/quota-ref-cap.ts';
import { buildRemoteClientSlice } from '../src/modules/workspace/enhancer-manifest.ts';
import { createConfigStore } from '../src/core/config.ts';
import { startKeelMicrokernel } from '../src/server/main.ts';

test('pinned-only section-header fade guards prevent mid-list blur and composerIndicators defaults on', () => {
  const quotaCss = buildSidebarQuotaCss();
  assert.match(quotaCss, /\[data-testid="section-header"\]\[data-keel-pinned="1"\]::after/);
  assert.equal(/\[data-keel-scrolled="1"\]\s+\[data-testid="section-header"\]::after/.test(quotaCss), false);

  const filterCss = buildSpotlightFilterStyles();
  assert.match(filterCss, /\.keel-pf-grp-hd\[data-keel-pinned="1"\]::after/);
  assert.equal(/\.keel-pf-grp-hd::after/.test(filterCss), false);

  assert.equal(DEFAULT_CONFIG.modules.composerIndicators, true);

  const slice = buildRemoteClientSlice('ux-sidebar-quota');
  assert.ok(slice && slice.bytes > 1000 && slice.bytes < 32 * 1024);
  assert.doesNotThrow(() => new Function(slice.code));
});

test('discoverExternalConversationDirs finds T3 Code, Orca, and custom isolated agy dirs while skipping defaults', () => {
  const home = mkdtempSync(join(tmpdir(), 'keel-ext-dirs-'));
  try {
    const defDesktop = join(home, '.gemini', 'antigravity', 'conversations');
    const defCli = join(home, '.gemini', 'antigravity-cli', 'conversations');
    const t3Conv = join(home, '.t3', 'userdata', 'providers', 'antigravity', 'hash1', 'antigravity-acp', 'conversations');
    const orcaConv = join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat', 'antigravity-acp', 'conversations');
    const customGemini = join(home, '.gemini', 'antigravity-work', 'conversations');
    const emptyGemini = join(home, '.gemini', 'antigravity-empty', 'conversations');

    for (const d of [defDesktop, defCli, t3Conv, orcaConv, customGemini, emptyGemini]) mkdirSync(d, { recursive: true });
    writeFileSync(join(defDesktop, 'a.db'), '');
    writeFileSync(join(defCli, 'b.db'), '');
    writeFileSync(join(t3Conv, 'c.db'), '');
    writeFileSync(join(orcaConv, 'd.db'), '');
    writeFileSync(join(customGemini, 'e.db'), '');

    const found = discoverExternalConversationDirs(home, [defDesktop, defCli]);
    assert.deepEqual(
      found.map(x => [x.source, x.dir]).sort((a, b) => a[0].localeCompare(b[0])),
      [
        ['ext-acp', customGemini],
        ['orca-acp', orcaConv],
        ['t3-acp', t3Conv]
      ]
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('external usage gap is detected for cross-device/third-party quota drops and rendered transparently', () => {
  const baseTs = 1_797_150_000_000;
  const sampleById = new Map([
    ['u@example.com::gemini-5h', {
      id: 'u@example.com::gemini-5h',
      epochId: 1,
      checkpoints: [
        { tsMs: baseTs, epochId: 1, fraction: 0.980, observedTokens: 0 },
        { tsMs: baseTs + 600_000, epochId: 1, fraction: 0.972, observedTokens: 8_000_000 }
      ]
    }],
    ['u@example.com::gemini-weekly', {
      id: 'u@example.com::gemini-weekly',
      epochId: 1,
      checkpoints: [
        { tsMs: baseTs, epochId: 1, fraction: 0.940, observedTokens: 280_000_000 },
        { tsMs: baseTs + 600_000, epochId: 1, fraction: 0.938, observedTokens: 288_000_000 }
      ]
    }]
  ]);

  const weekly: EnrichableQuotaWin = {
    bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.935,
    observedTokens: 298_000_000, estCapTokens: 4_600_000_000, estCapCostUsd: 1600,
    estRemainingTokens: 4_301_000_000, estRemainingCostUsd: 1496,
    refCapTokens: null, refCapCostUsd: null, refCapSource: 'none', externalGapTokens: 0
  };
  const fiveH: EnrichableQuotaWin = {
    bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.962,
    observedTokens: 10_000_000, estCapTokens: null, estCapCostUsd: null,
    estRemainingTokens: null, estRemainingCostUsd: null,
    refCapTokens: null, refCapCostUsd: null, refCapSource: 'none', externalGapTokens: 0
  };

  applyPairWindowRefCaps('u@example.com', sampleById, weekly, fiveH);
  assert.equal(weekly.externalGapTokens, 0, 'Complete local weekly window has no external gap');
  assert.equal(fiveH.refCapSource, 'paired_weekly');
  assert.ok(fiveH.externalGapTokens > 25_000_000, `Expected significant cross-device gap, got ${fiveH.externalGapTokens}`);

  const parsed = parseSidebarQuotaResponse({
    available: true,
    email: 'u@example.com',
    groups: [{
      key: 'gemini',
      displayName: 'Gemini Models',
      weekly: { remainingPct: 93.5, remainingFraction: 0.935, observedTokens: 298_000_000, estCapTokens: 4_600_000_000, estStatus: 'ready', externalGapTokens: 0 },
      fiveH: { remainingPct: 96.2, remainingFraction: 0.962, observedTokens: 10_000_000, refCapTokens: fiveH.refCapTokens, refCapSource: 'paired_weekly', estRemainingTokens: fiveH.estRemainingTokens, externalGapTokens: fiveH.externalGapTokens, estStatus: 'collecting' }
    }]
  });
  assert.ok(parsed && parsed.gemini5h.externalGapTokens > 25_000_000);
  const tipZh = buildQuotaWinTooltip(parsed.gemini5h, false);
  assert.match(tipZh, /本机已采集/);
  assert.match(tipZh, /跨端或外部隔离工具消耗/);
  assert.match(tipZh, /按 Token 成本比例扣减/);
});

test('filter list patches running clock & stage in-place without destroying hovered row nodes and ignores unrelated scroll', () => {
  const filterSlice = buildRemoteClientSlice('spotlight-filter');
  assert.ok(filterSlice && filterSlice.bytes < 32 * 1024, `spotlight-filter too large: ${filterSlice?.bytes}`);
  assert.equal(/Math\.floor\(nowMs\s*\/\s*1000\)/.test(filterSlice.code), false, 'must not trigger full DOM rebuild every second');

  const timeEl = { textContent: '10:58' };
  const subEl = { textContent: '正在调用 update_steps', remove() { this.textContent = ''; } };
  const rowEl = {
    dataset: { conversationId: 'conv-run-1' },
    querySelector: (sel: string) => (sel === '.keel-pf-time' ? timeEl : (sel === '.keel-pf-sub' ? subEl : null)),
    appendChild: () => {}
  };
  const fakeContainer = { querySelectorAll: () => [rowEl] } as unknown as HTMLElement;
  const fakeBr = { formatCompact: (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`, formatAgo: () => '' } as never;
  const startMs = 1_797_150_000_000;
  patchFilterRowLive(
    fakeContainer,
    new Map([['conv-run-1', { id: 'conv-run-1', title: 'Test', status: 'running', activeTurnStartedAtMs: startMs, currentStage: '运行命令: deploy.sh' }]]),
    fakeBr,
    startMs + 659_000,
    false
  );
  assert.equal(timeEl.textContent, '10:59');
  assert.equal(subEl.textContent, '运行命令: deploy.sh');
});

test('monitor and processes panes show one-click enablement card when memoryGuard is off instead of infinite skeleton', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'keel-mem-off-'));
  const cfgStore = createConfigStore({ configPath: join(tmp, 'config.json') });
  cfgStore.save({ modules: { memoryGuard: false, spotlight: false, telemetry: false, composerIndicators: false, workspaceUx: false, i18n: false } });
  const srv = await startKeelMicrokernel({ port: 0, authToken: 'tok-mem', enableCdpLoop: false, configStore: cfgStore });
  try {
    const html = await fetch(`${srv.baseUrl}/?tab=monitor`).then(r => r.text());
    assert.match(html, /isMemoryGuardDisabled/);
    assert.match(html, /data-enable-mem-guard="1"/);
    assert.match(html, /data-mem-disabled="1"/);
    assert.match(html, /sn-btn sn-secondary sn-sm" data-open-mem-settings="1"/);
    assert.equal(/wireFourStageConfirm|executeMemoryRelief/.test(html), false, 'aux panel must not call removed helper names');
    assert.match(html, /bindConfirmAction\(clrBtn,/);
    assert.match(html, /bindConfirmAction\(actEl,/);
    assert.match(html, /handleSilentPurgeAction\(btn\)/);
    assert.match(html, /id="proc-search-in"[^>]*placeholder="搜索服务或端口…"/);
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'aux panel must embed inline script');
    assert.doesNotThrow(() => new Function(scriptMatch[1]));

    const stOff = await fetch(`${srv.baseUrl}/api/state`, { headers: { 'x-keel-token': 'tok-mem' } }).then(r => r.json()) as {
      config: { modules: { memoryGuard: boolean } };
      memory: unknown;
    };
    assert.equal(stOff.config.modules.memoryGuard, false);
    assert.equal(stOff.memory, null);

    // 通过一键启用接口热启 memoryGuard 后，/api/state 立即返回实时 memory 快照
    const upd = await fetch(`${srv.baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'x-keel-token': 'tok-mem', 'Content-Type': 'application/json' },
      body: JSON.stringify({ modules: { memoryGuard: true } })
    }).then(r => r.json()) as { ok: boolean; modules: { memoryGuard: { loaded: boolean } } };
    assert.equal(upd.ok, true);
    assert.equal(upd.modules.memoryGuard.loaded, true);

    const stOn = await fetch(`${srv.baseUrl}/api/state`, { headers: { 'x-keel-token': 'tok-mem' } }).then(r => r.json()) as {
      memory: { ag_total_mb?: number } | null;
    };
    assert.ok(stOn.memory && typeof stOn.memory.ag_total_mb === 'number', 'memoryGuard hot-enable must return live snapshot immediately');
  } finally {
    await srv.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

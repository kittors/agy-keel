import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { normalizeConfig } from '../src/core/config.ts';
import { PLUGIN_ROOT } from '../src/core/paths.ts';
import { buildClientInjectionBundle } from '../src/modules/workspace/enhancer-manifest.ts';

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

interface MockNode {
  tagName: string;
  nodeType: number;
  id: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  attrs: Map<string, string>;
  children: MockNode[];
  parentElement: MockNode | null;
  isConnected: boolean;
  removed: boolean;
  classList: { add(): void; remove(): void; toggle(): void };
  getAttribute(k: string): string | null;
  setAttribute(k: string, v: string): void;
  getBoundingClientRect(): { width: number; height: number };
  addEventListener(): void;
  removeEventListener(): void;
  appendChild(ch: MockNode): MockNode;
  insertBefore(ch: MockNode): MockNode;
  insertAdjacentElement(_pos: string, ch: MockNode): MockNode;
  querySelector(sel: string): MockNode | null;
  remove(): void;
}

test('client shell stays under 25 KB, uses exactly 1 MutationObserver, and obeys zero-injection for disabled modules', () => {
  const clientDir = join(PLUGIN_ROOT, 'src', 'client');
  const files = walkTsFiles(clientDir);
  let observers = 0;
  for (const full of files) {
    const src = readFileSync(full, 'utf8');
    const hits = src.match(/new\s+MutationObserver\b/g);
    if (hits) observers += hits.length;
    assert.equal(/border-left\s*:/i.test(src), false, `Found forbidden left accent bar in ${full}`);
  }
  assert.equal(observers, 1);

  const minimalCfg = normalizeConfig({
    modules: {
      memoryGuard: true,
      spotlight: false,
      telemetry: false,
      composerIndicators: false,
      workspaceUx: false,
      i18n: false
    }
  });
  const minimalBundle = buildClientInjectionBundle({
    config: minimalCfg,
    sidecarBaseUrl: 'http://127.0.0.1:4000',
    authToken: 'test-tok'
  });
  assert.deepEqual(minimalBundle.activeSlices, []);
  assert.ok(minimalBundle.shellBytes < 25 * 1024, `Shell too big: ${minimalBundle.shellBytes}`);
  assert.equal(minimalBundle.code.includes('agy-keel-active-dock'), false);
  assert.doesNotThrow(() => new Function(minimalBundle.code));

  const fullCfg = normalizeConfig({
    modules: {
      memoryGuard: true,
      spotlight: true,
      telemetry: true,
      composerIndicators: true,
      workspaceUx: true,
      i18n: true
    },
    language: 'zh-CN'
  });
  const fullBundle = buildClientInjectionBundle({
    config: fullCfg,
    sidecarBaseUrl: 'http://127.0.0.1:4000',
    authToken: 'test-tok'
  });
  assert.deepEqual(fullBundle.activeSlices, ['spotlight', 'spotlight-filter', 'spotlight-dock', 'composer', 'ux', 'ux-file-menu', 'ux-input', 'ux-folder-drop', 'ux-session-actions', 'ux-btw', 'ux-overview-progress', 'ux-sidebar-quota', 'i18n', 'i18n-settings', 'i18n-ext']);
  assert.ok(fullBundle.totalBytes < 160 * 1024, `Full bundle should stay featherweight (<160KB), got ${fullBundle.totalBytes}`);
  assert.doesNotThrow(() => new Function(fullBundle.code));
});

test('non-structural config edits keep bundle hash stable and hot-reload preserves embedded settings panel', () => {
  const cfgA = normalizeConfig({
    modules: { memoryGuard: true, spotlight: false, telemetry: false, composerIndicators: false, workspaceUx: false, i18n: false },
    spotlight: { highlightStyle: 'pill', showHoverCard: true },
    currency: 'USD'
  });
  const cfgB = normalizeConfig({
    modules: { memoryGuard: true, spotlight: false, telemetry: false, composerIndicators: false, workspaceUx: false, i18n: false },
    spotlight: { highlightStyle: 'aurora', showHoverCard: false },
    currency: 'CNY'
  });
  const bundleA = buildClientInjectionBundle({ config: cfgA, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  const bundleB = buildClientInjectionBundle({ config: cfgB, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.equal(bundleA.hash, bundleB.hash, 'Ordinary option changes must not alter bundle hash');

  const makeNode = (tag: string, attrs: Record<string, string> = {}): MockNode => ({
    tagName: tag.toUpperCase(),
    nodeType: 1,
    id: attrs.id || '',
    style: {},
    dataset: {},
    attrs: new Map(Object.entries(attrs)),
    children: [],
    parentElement: null,
    isConnected: true,
    removed: false,
    classList: { add() {}, remove() {}, toggle() {} },
    getAttribute(k) { return this.attrs.get(k) ?? null; },
    setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'id') this.id = String(v); },
    getBoundingClientRect() { return { width: 480, height: 600 }; },
    addEventListener() {},
    removeEventListener() {},
    appendChild(ch) { ch.parentElement = this; this.children.push(ch); return ch; },
    insertBefore(ch) { ch.parentElement = this; this.children.push(ch); return ch; },
    insertAdjacentElement(_pos, ch) { ch.parentElement = this.parentElement; this.parentElement?.children.push(ch); return ch; },
    querySelector(sel) {
      const m = sel.match(/data-testid="([^"]+)"/);
      if (m) return this.children.find(c => c.getAttribute('data-testid') === m[1]) || null;
      if (sel === 'iframe') return this.children.find(c => c.tagName === 'IFRAME') || null;
      return null;
    },
    remove() { this.removed = true; this.isConnected = false; }
  });

  const body = makeNode('body');
  const dialog = makeNode('div');
  const sideCol = makeNode('div');
  const contentCol = makeNode('div');
  const nativePane = makeNode('div');
  const searchInput = makeNode('input', { 'data-testid': 'settings-search-input' });
  const navWrap = makeNode('div');
  const anchorBtn = makeNode('button', { 'data-testid': 'settings-nav-item-Browser' });
  navWrap.appendChild(anchorBtn);
  sideCol.appendChild(searchInput);
  sideCol.appendChild(navWrap);
  contentCol.appendChild(nativePane);
  dialog.appendChild(sideCol);
  dialog.appendChild(contentCol);
  body.appendChild(dialog);

  const head = makeNode('head');
  const styleEl = makeNode('style', { id: 'agy-keel-shell-css', 'data-agy-ext-root': 'agy-keel' });
  const extWrap = makeNode('div', { 'data-testid': 'agy-keel-settings-nav-wrap', 'data-agy-ext-root': 'agy-keel' });
  const unrelatedEl = makeNode('div', { 'data-testid': 'agy-keel-titlebar-btn', 'data-agy-ext-root': 'agy-keel' });
  head.appendChild(styleEl);
  sideCol.appendChild(extWrap);

  const allNodes = () => [head, styleEl, body, dialog, sideCol, contentCol, nativePane, searchInput, navWrap, anchorBtn, extWrap, unrelatedEl, ...contentCol.children];
  const document = {
    hidden: false,
    body,
    head,
    documentElement: makeNode('html'),
    createElement(tag: string) { return makeNode(tag); },
    getElementById(id: string) { return allNodes().find(n => !n.removed && n.id === id) || null; },
    querySelector(sel: string) {
      const m = sel.match(/data-testid="([^"]+)"/);
      if (m) return allNodes().find(n => !n.removed && n.getAttribute('data-testid') === m[1]) || null;
      return null;
    },
    querySelectorAll(sel: string) {
      if (sel === '[data-agy-ext-root="agy-keel"]') {
        return allNodes().filter(n => !n.removed && n.getAttribute('data-agy-ext-root') === 'agy-keel');
      }
      return [];
    },
    addEventListener() {},
    removeEventListener() {}
  };

  const sandbox: Record<string, unknown> = {
    window: null,
    document,
    location: { pathname: '/', search: '' },
    URL,
    URLSearchParams,
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '' }),
    setTimeout: () => 1,
    clearTimeout() {},
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  };
  sandbox.window = sandbox;
  (sandbox as { addEventListener: () => void; removeEventListener: () => void }).addEventListener = () => {};
  (sandbox as { addEventListener: () => void; removeEventListener: () => void }).removeEventListener = () => {};
  vm.createContext(sandbox);

  vm.runInContext(bundleA.code, sandbox);
  const api = (sandbox as { __AGY_KEEL__: {
    activateSettingsView(cat?: string): void;
    isSettingsOpen(): boolean;
    applyState(p: Record<string, unknown>): void;
    getBoot(): { config: { spotlight: { highlightStyle: string } } };
  } }).__AGY_KEEL__;
  api.activateSettingsView('spotlight');
  assert.equal(api.isSettingsOpen(), true);
  assert.equal(nativePane.style.display, 'none');

  // 1) 普通配置走 applyState 实时更新，设置页绝不退出
  api.applyState({ config: cfgB });
  assert.equal(api.getBoot().config.spotlight.highlightStyle, 'aurora');
  assert.equal(api.isSettingsOpen(), true);

  // 2) 跨模块变更触发整壳重注入时，内嵌设置页与关键样式无损热移交
  const panelBefore = document.querySelector('[data-testid="agy-keel-settings-panel"]');
  assert.ok(panelBefore);
  vm.runInContext(bundleB.code, sandbox);
  const apiAfter = (sandbox as { __AGY_KEEL__: { isSettingsOpen(): boolean } }).__AGY_KEEL__;
  assert.equal(apiAfter.isSettingsOpen(), true);
  assert.equal(panelBefore.removed, false);
  assert.equal(extWrap.removed, false);
  assert.equal(styleEl.removed, false);
  assert.equal(unrelatedEl.removed, true);
  assert.equal(nativePane.style.display, 'none');
});

test('client shell MutationObserver ignores Keel own DOM mutations and spotlight excludes subagent nodes', () => {
  const cfg = normalizeConfig({
    modules: { memoryGuard: true, spotlight: false, telemetry: false, composerIndicators: false, workspaceUx: false, i18n: false }
  });
  const bundle = buildClientInjectionBundle({ config: cfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });

  let observedCallback: ((list: unknown[]) => void) | null = null;
  let tickRuns = 0;
  const timers: Array<() => void> = [];
  const flushTimers = () => { while (timers.length) timers.shift()?.(); };
  class FakeMutationObserver {
    constructor(cb: (list: unknown[]) => void) { observedCallback = cb; }
    observe() {}
    disconnect() {}
  }
  class FakeElement {
    extRoot: string | null;
    parentElement: FakeElement | null = null;
    constructor(extRoot: string | null = null) { this.extRoot = extRoot; }
    closest(sel: string): FakeElement | null {
      if (sel.includes('data-agy-ext-root="agy-keel"') && this.extRoot === 'agy-keel') return this;
      return this.parentElement?.closest(sel) || null;
    }
  }
  const ownEl = new FakeElement('agy-keel');
  const nativeEl = new FakeElement(null);
  const noopNode = {
    tagName: 'DIV',
    style: {},
    dataset: {},
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    remove() {}
  };
  const sandbox: Record<string, unknown> = {
    window: null,
    Element: FakeElement,
    MutationObserver: FakeMutationObserver,
    document: {
      hidden: false,
      body: noopNode,
      head: noopNode,
      documentElement: noopNode,
      getElementById: () => null,
      createElement: () => ({ ...noopNode }),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {}
    },
    location: { pathname: '/', search: '' },
    URL,
    URLSearchParams,
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '' }),
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; },
    clearTimeout() { timers.length = 0; },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  };
  sandbox.window = sandbox;
  (sandbox as { addEventListener: () => void; removeEventListener: () => void }).addEventListener = () => {};
  (sandbox as { addEventListener: () => void; removeEventListener: () => void }).removeEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle.code, sandbox);

  const api = (sandbox as { __AGY_KEEL__: { registerSlice(name: string, slice: { onTick(): void }): void } }).__AGY_KEEL__;
  flushTimers();
  api.registerSlice('probe', { onTick() { tickRuns++; } });
  tickRuns = 0;

  assert.ok(observedCallback, 'MutationObserver should be active');
  const cb = observedCallback as (list: unknown[]) => void;
  // 1) Mutations inside Keel own DOM or data-agy-sp-* attributes must NOT re-trigger onTick
  cb([
    { type: 'childList', target: ownEl, addedNodes: [], removedNodes: [] },
    { type: 'attributes', target: nativeEl, attributeName: 'data-agy-sp-status', addedNodes: [], removedNodes: [] },
    { type: 'childList', target: nativeEl, addedNodes: [ownEl], removedNodes: [] }
  ]);
  flushTimers();
  assert.equal(tickRuns, 0, 'Keel own DOM mutations must not self-trigger scheduleTick');

  // 2) External native mutations still trigger onTick normally
  cb([{ type: 'childList', target: nativeEl, addedNodes: [nativeEl], removedNodes: [] }]);
  flushTimers();
  assert.equal(tickRuns, 1, 'External host DOM mutations must trigger scheduleTick');

  // 3) Static check on spotlight sidebar-dom: excludes subagent nodes & recognizes native 2.0 testids directly
  const sidebarDomSrc = readFileSync(join(PLUGIN_ROOT, 'src', 'client', 'spotlight', 'sidebar-dom.ts'), 'utf8');
  assert.ok(sidebarDomSrc.includes('status-loading-spinner'));
  assert.ok(sidebarDomSrc.includes('status-task-running'));
  assert.ok(sidebarDomSrc.includes('subagent-node'));
});

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore, normalizeConfig } from '../src/core/config.ts';
import { assembleClientGroup, buildClientInjectionBundle } from '../src/modules/workspace/enhancer-manifest.ts';
import { CORE_ZH_DICT } from '../src/modules/workspace/i18n-zh.ts';
import { clearFullZhDictCache, FULL_ZH_PARTS, loadFullZhDict, loadFullZhTemplates } from '../src/modules/workspace/i18n/index.ts';
import { startKeelMicrokernel } from '../src/server/main.ts';

test('full zh-CN i18n catalog covers 4500+ Antigravity UI strings and 800+ dynamic templates', () => {
  clearFullZhDictCache();
  assert.equal(FULL_ZH_PARTS.length, 15);
  const full = loadFullZhDict('/nonexistent/keel-i18n-test.json');
  const tpls = loadFullZhTemplates();
  const total = Object.keys(full).length;
  assert.ok(total >= 4500, `Expected >= 4500 entries, got ${total}`);
  assert.ok(tpls.length >= 800, `Expected >= 800 templates, got ${tpls.length}`);

  // 截图反馈项必须进入首屏核心词典，全量词典覆盖对象映射与解构默认参数项
  const coreMustHave: Array<[string, string]> = [
    ['Search or enter a URL', '搜索或输入网址'],
    ['Open File', '打开文件'],
    ['Side Question', '侧边提问'],
    ['Search tabs, files and more', '搜索标签页、文件及更多内容']
  ];
  for (const [en, zh] of coreMustHave) {
    assert.equal(CORE_ZH_DICT[en], zh, `CORE_ZH_DICT missing or mismatch for "${en}"`);
    assert.equal(full[en], zh, `full dict missing or mismatch for "${en}"`);
  }
  const fullMustHave: string[] = [
    'Dismiss', 'Try again', 'Add to Chat', 'Split Terminal', 'Search for content to open',
    'Layout Controls', 'Search shortcuts...', 'Search shortcuts'
  ];
  for (const en of fullMustHave) {
    assert.ok(typeof full[en] === 'string' && full[en].length > 0, `full dict missing "${en}"`);
  }

  for (const [k, v] of Object.entries(full)) {
    assert.ok(k.length > 0 && typeof v === 'string' && v.trim().length > 0, `Empty value for "${k}"`);
    assert.ok(!v.includes('——'), `Chinese em-dash forbidden in translation for "${k}": ${v}`);
  }
  for (const [en, zh] of tpls) {
    assert.ok(en.includes('{0}') && zh.trim().length > 0, `Invalid template entry: ${en}`);
    assert.ok(!zh.includes('——'), `Chinese em-dash forbidden in template for "${en}": ${zh}`);
  }
});

test('GET /api/i18n/dict serves full merged dictionary and respects language toggle', async () => {
  clearFullZhDictCache();
  const dir = mkdtempSync(join(tmpdir(), 'keel-i18n-'));
  const cfg = createConfigStore({ configPath: join(dir, 'config.json') });
  cfg.update({ modules: { i18n: true, memoryGuard: false, spotlight: false, telemetry: false }, language: 'zh-CN' });
  const inst = await startKeelMicrokernel({ port: 0, authToken: 'tok-i18n', enableCdpLoop: false, configStore: cfg });
  try {
    const res = await fetch(`${inst.baseUrl}/api/i18n/dict`, {
      headers: { 'x-keel-token': 'tok-i18n' }
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      count: number;
      dict: Record<string, string>;
      templateCount: number;
      templates: Array<[string, string]>;
    };
    assert.equal(body.ok, true);
    assert.ok(body.count >= 4500, `API dict count=${body.count}`);
    assert.ok(body.templateCount >= 800 && body.templates.length === body.templateCount, `API templateCount=${body.templateCount}`);
    assert.equal(body.dict['Search or enter a URL'], '搜索或输入网址');
    assert.equal(body.dict['Layout Controls'], '布局控制');
    assert.equal(body.dict['Search shortcuts...'], '搜索快捷键…');

    cfg.update({ language: 'en-US' });
    const resEn = await fetch(`${inst.baseUrl}/api/i18n/dict`, {
      headers: { 'x-keel-token': 'tok-i18n' }
    });
    const bodyEn = (await resEn.json()) as { ok: boolean; count: number; dict: Record<string, string> };
    assert.equal(bodyEn.ok, true);
    assert.equal(bodyEn.count, 0);
  } finally {
    await inst.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client i18n slice translates text, placeholder, title, aria-label, Unicode punctuation, dynamic rules, and preserves protected regions', async () => {
  const code = assembleClientGroup(['i18n/index.ts'], { wrapIife: true, compact: false });
  const extRulesCode = assembleClientGroup(['i18n/rules-ext.ts'], { wrapIife: true, compact: false });
  assert.ok(code.includes('/api/i18n/dict'));

  type FakeEl = {
    tagName: string;
    attrs: Map<string, string>;
    closestSel?: string;
    getAttribute(n: string): string | null;
    setAttribute(n: string, v: string): void;
    hasAttribute(n: string): boolean;
    removeAttribute(n: string): void;
    closest(sel: string): FakeEl | null;
  };
  const makeEl = (tagName: string, init: Record<string, string> = {}, protectedRegion = false): FakeEl => {
    const attrs = new Map(Object.entries(init));
    const el: FakeEl = {
      tagName,
      attrs,
      getAttribute: n => (attrs.has(n) ? attrs.get(n)! : null),
      setAttribute: (n, v) => { attrs.set(n, v); },
      hasAttribute: n => attrs.has(n),
      removeAttribute: n => { attrs.delete(n); },
      closest: () => (protectedRegion ? el : null)
    };
    return el;
  };

  const textNodes = [
    { nodeValue: 'Open File', parentElement: makeEl('SPAN'), parentNode: true },
    { nodeValue: 'Side Question', parentElement: makeEl('SPAN'), parentNode: true },
    { nodeValue: 'Loading\u2026', parentElement: makeEl('SPAN'), parentNode: true },
    { nodeValue: 'Show 5 more subagents', parentElement: makeEl('BUTTON'), parentNode: true },
    { nodeValue: '3 lines added, 2 lines removed', parentElement: makeEl('SPAN'), parentNode: true },
    { nodeValue: 'Configure global network secrets and environment variables for your remote environments.', parentElement: makeEl('P'), parentNode: true },
    { nodeValue: 'Open Source', parentElement: makeEl('SPAN'), parentNode: true }, // 非属性通用短语不应误翻用户项目名
    { nodeValue: 'Open File', parentElement: makeEl('CODE', {}, true), parentNode: true }, // 代码块保护区
    { nodeValue: 'ok', parentElement: makeEl('SPAN'), parentNode: true }, // 小写短变量名绝不可误命中 OK
    { nodeValue: 'agent', parentElement: makeEl('SPAN'), parentNode: true }, // 小写单单词绝不可误命中 Agent
    { nodeValue: 'Agent', parentElement: makeEl('SPAN', { style: 'color: var(--syntax-type)' }), parentNode: true }, // 语法高亮 token 绝不可翻
    { nodeValue: 'Name', parentElement: makeEl('SPAN', {}, true), parentNode: true } // .code-line / [data-line-tokens] 内绝不可翻
  ];

  const inputEl = makeEl('INPUT', { placeholder: 'Search or enter a URL', 'aria-label': 'Search for content to open' });
  const btnEl = makeEl('BUTTON', { title: 'Configure GitHub', 'aria-label': 'Delete my-hook' });
  const protectedInput = makeEl('INPUT', { placeholder: 'Search or enter a URL' }, true);
  const allEls = [inputEl, btnEl, protectedInput];

  const holder: { slice: { init(): void; onTick(): void; dispose(): void } | null } = { slice: null };
  const fakeWindow = {
    __AGY_KEEL__: {
      getBoot: () => ({ i18nDict: { 'Open File': '打开文件', 'Side Question': '侧边提问', 'Search or enter a URL': '搜索或输入网址', 'Search for content to open': '搜索要打开的内容', 'Loading...': '正在加载…', OK: '确定', Agent: '智能体', Name: '名称' } }),
      apiFetch: async () => ({
        ok: true,
        dict: { 'Open File': '打开文件', 'Side Question': '侧边提问', OK: '确定', Agent: '智能体', Name: '名称' },
        templates: [
          ['Configure global network secrets and environment variables for your {0} environments.', '为你的 {0} 环境配置全局网络密钥和环境变量。']
        ]
      }),
      registerSlice: (_name: string, slice: { init(): void; onTick(): void; dispose(): void }) => { holder.slice = slice; },
      registerFastMutate: () => {},
      unregisterFastMutate: () => {}
    }
  };
  const fakeDocument = {
    body: {},
    createTreeWalker: (_root: unknown, _mask: number, filter: { acceptNode(n: unknown): number }) => {
      let idx = 0;
      return {
        nextNode() {
          while (idx < textNodes.length) {
            const cur = textNodes[idx++];
            if (filter.acceptNode(cur) === 1) return cur;
          }
          return null;
        }
      };
    },
    querySelectorAll: (sel: string) => {
      if (sel.includes('placeholder')) return allEls.filter(e => e.hasAttribute('placeholder'));
      if (sel.includes('[title]')) return allEls.filter(e => e.hasAttribute('title') || e.hasAttribute('aria-label'));
      const m = /^\[([^\]]+)\]$/.exec(sel);
      if (m) return allEls.filter(e => e.hasAttribute(m[1]));
      return [];
    }
  };

  const fn = new Function('window', 'document', 'NodeFilter', code);
  fn(fakeWindow, fakeDocument, { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 });
  const fnExt = new Function('window', 'document', extRulesCode);
  fnExt(fakeWindow, fakeDocument);
  assert.ok(holder.slice);
  holder.slice.init();
  await new Promise(r => setTimeout(r, 80));

  assert.equal(textNodes[0].nodeValue, '打开文件');
  assert.equal(textNodes[1].nodeValue, '侧边提问');
  assert.equal(textNodes[2].nodeValue, '正在加载…');
  assert.equal(textNodes[3].nodeValue, '展开其余 5 个子代理');
  assert.equal(textNodes[4].nodeValue, '新增 3 行，删除 2 行');
  assert.equal(textNodes[5].nodeValue, '为你的远程环境配置全局网络密钥和环境变量。');
  assert.equal(textNodes[6].nodeValue, 'Open Source');
  assert.equal(textNodes[7].nodeValue, 'Open File');
  assert.equal(textNodes[8].nodeValue, 'ok');
  assert.equal(textNodes[9].nodeValue, 'agent');
  assert.equal(textNodes[10].nodeValue, 'Agent');
  assert.equal(textNodes[11].nodeValue, 'Name');

  // 确认代码/Diff/文件查看器与文件树全部结构隔离选择器已内置
  for (const sel of ['.code-line', '.code-block', '.line-content', '[data-line-tokens]', '[data-diff-type]', '[data-file-uri]', '[data-testid="commentable-content"]', '[data-testid="agent-message-bubble"]', 'file-tree-node-icon', '--syntax-']) {
    assert.ok(code.includes(sel), `i18n client missing code-protection guard: ${sel}`);
  }

  assert.equal(inputEl.getAttribute('placeholder'), '搜索或输入网址');
  assert.equal(inputEl.getAttribute('aria-label'), '搜索要打开的内容');
  assert.equal(btnEl.getAttribute('title'), '配置 GitHub');
  assert.equal(btnEl.getAttribute('aria-label'), '删除 my-hook');
  assert.equal(protectedInput.getAttribute('placeholder'), 'Search or enter a URL');

  // 停用卸载后所有文本与属性无损还原
  holder.slice.dispose();
  assert.equal(textNodes[0].nodeValue, 'Open File');
  assert.equal(inputEl.getAttribute('placeholder'), 'Search or enter a URL');
  assert.equal(inputEl.getAttribute('aria-label'), 'Search for content to open');
  assert.equal(btnEl.getAttribute('title'), 'Configure GitHub');
  assert.equal(btnEl.getAttribute('aria-label'), 'Delete my-hook');
});

test('client bundle stays well within size budgets after i18n engine upgrade', () => {
  const cfg = normalizeConfig({
    modules: { memoryGuard: true, spotlight: true, telemetry: true, composerIndicators: true, workspaceUx: true, i18n: true },
    language: 'zh-CN'
  });
  const bundle = buildClientInjectionBundle({ config: cfg, sidecarBaseUrl: 'http://127.0.0.1:4000', authToken: 'tok' });
  assert.ok(bundle.shellBytes <= 25 * 1024, `shellBytes=${bundle.shellBytes}`);
  assert.ok(bundle.totalBytes <= 160 * 1024, `totalBytes=${bundle.totalBytes}`);
});

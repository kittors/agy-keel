import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAuxClientRequestsScript } from '../src/ui/aux-panel/client-requests.ts';
import { renderAuxAnalyticsCss } from '../src/ui/aux-panel/styles-analytics.ts';
import { renderAuxProcessesCss } from '../src/ui/aux-panel/styles-processes.ts';

test('requests detail and empty rows avoid hardcoded colspan=8 and sync dynamically with visible columns', () => {
  const script = renderAuxClientRequestsScript();
  const analyticsCss = renderAuxAnalyticsCss();
  const processesCss = renderAuxProcessesCss();

  assert.equal(script.includes('<td colspan="8">'), false, 'must not hardcode colspan="8" which creates ghost columns when .keel-col-wide is hidden');
  assert.ok(script.includes('function reqColSpan()'), 'must define reqColSpan() helper');
  assert.ok(script.includes('function syncReqColSpans()'), 'must define syncReqColSpans() helper');
  assert.ok(script.includes('keel-req-detail-acct'), 'account field in detail grid must carry .keel-req-detail-acct');

  // 真实执行脚本中的 reqColSpan / syncReqColSpans 行为校验（窄屏 5 列 / 宽屏 8 列）
  const fnMatch = script.match(/(function reqColSpan\(\)[\s\S]*?function syncReqColSpans\(\)[\s\S]*?\n  \})/);
  assert.ok(fnMatch, 'reqColSpan and syncReqColSpans functions must be extractable');
  const buildRunner = (narrow: boolean, visibleThs: number) => {
    const detailTd = { colSpan: 8 };
    const emptyTd = { colSpan: 8 };
    const ths = Array.from({ length: 8 }, (_, i) => ({ display: i < visibleThs ? 'table-cell' : 'none' }));
    const tbody = {
      closest: () => ({ querySelectorAll: () => ths }),
      querySelectorAll: (sel: string) => sel.includes('sn-tbl-detail') ? [detailTd, emptyTd] : []
    };
    const runner = new Function(
      'window', 'document', 'el', 'getComputedStyle',
      `${fnMatch![1]}; return { init: reqColSpan(), sync: syncReqColSpans };`
    );
    const api = runner(
      { matchMedia: () => ({ matches: narrow }) },
      {},
      (id: string) => id === 'req-tbody' ? tbody : null,
      (node: { display: string }) => ({ display: node.display })
    ) as { init: number; sync: () => void };
    api.sync();
    return { init: api.init, detailSpan: detailTd.colSpan, emptySpan: emptyTd.colSpan };
  };

  const narrowRes = buildRunner(true, 5);
  assert.equal(narrowRes.init, 5);
  assert.equal(narrowRes.detailSpan, 5);
  assert.equal(narrowRes.emptySpan, 5);

  const wideRes = buildRunner(false, 8);
  assert.equal(wideRes.init, 8);
  assert.equal(wideRes.detailSpan, 8);
  assert.equal(wideRes.emptySpan, 8);

  // 详情网格溢出保护与窄屏 3+2+1 布局
  assert.match(analyticsCss, /\.keel-req-detail-grid\s*>\s*div\s*\{[^}]*min-width:\s*0/);
  assert.match(analyticsCss, /\.keel-req-err\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(processesCss, /@media\s*\(max-width:\s*640px\)[\s\S]*\.keel-req-detail-acct\s*\{\s*grid-column:\s*1\s*\/\s*-1/);
});

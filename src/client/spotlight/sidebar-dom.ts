import {
  SP_COMPETING_CARD_SELECTOR,
  SP_EXT_ATTR,
  SP_NATIVE_AGE_TEXT_RE,
  SP_NATIVE_TIP_SELECTOR,
  spExtractConversationId,
  spRt
} from './state.ts';
import { spIsInteractiveEl } from './utils.ts';

export interface NativeIndicator {
  el: Element;
  kind: 'spinner' | 'background';
}

export function findNativeRelativeAgeEl(row: Element | null): Element | null {
  if (!row || typeof row.querySelectorAll !== 'function') return null;
  const rowRect = row.getBoundingClientRect?.() || null;
  for (const el of row.querySelectorAll('span, time, div')) {
    if (el.closest?.(`[${SP_EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
    if (el.children && el.children.length > 0) continue;
    const text = String(el.textContent || '').trim();
    if (!text || !SP_NATIVE_AGE_TEXT_RE.test(text)) continue;
    if (rowRect && rowRect.width > 0) {
      const rect = el.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.left >= rowRect.left + rowRect.width * 0.5) return el;
      if (el.getAttribute?.('data-agy-sp-muted-age') === 'true') return el;
    } else {
      return el;
    }
  }
  return null;
}

export function findNativeUnreadDotEl(row: Element | null): Element | null {
  if (!row || typeof row.querySelectorAll !== 'function') return null;
  const direct = row.querySelector('[data-testid="status-unread-dot"]');
  if (direct && !direct.closest?.(`[${SP_EXT_ATTR}]`)) return direct;
  const rowRect = row.getBoundingClientRect?.() || null;
  for (const el of row.querySelectorAll('span, div')) {
    if (el.closest?.(`[${SP_EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
    if (el.children && el.children.length > 0) continue;
    if (String(el.textContent || '').trim()) continue;
    if (spIsInteractiveEl(el, row)) continue;
    if (el.getAttribute?.('data-agy-sp-muted-dot') === 'true') return el;
    const rect = el.getBoundingClientRect?.();
    if (!rect || rect.width < 4 || rect.width > 12 || rect.height < 4 || rect.height > 12) continue;
    if (Math.abs(rect.width - rect.height) > 2) continue;
    if (rowRect && rowRect.width > 0 && rect.left < rowRect.left + rowRect.width * 0.5) continue;
    const cs = getComputedStyle(el);
    const radius = parseFloat(cs.borderTopLeftRadius || '0');
    if (radius >= 3 && cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') {
      return el;
    }
  }
  return null;
}

function isTerminalStatusSvg(svg: Element): boolean {
  const clsVal = (svg as SVGElement).className;
  const rawCls = typeof clsVal === 'string' ? clsVal : String((clsVal as { baseVal?: string })?.baseVal || svg.getAttribute('class') || '');
  const parentCls = typeof svg.parentElement?.className === 'string' ? svg.parentElement.className : '';
  const meta = [rawCls, parentCls, svg.getAttribute('data-testid') || '', svg.getAttribute('aria-label') || '', svg.getAttribute('title') || '', svg.parentElement?.getAttribute('data-testid') || '', svg.parentElement?.getAttribute('aria-label') || '', svg.parentElement?.getAttribute('title') || ''].join(' ');
  if (/(?:unread|check|done|complete|pin|star|archive|bell|bookmark|dot|badge|alert|warn|error|chevron|arrow|folder|git|branch|lock|trash|more|menu|ellipsis)/i.test(meta)) return false;
  if (/(?:lucide-terminal|terminal|background[-_ ]?task|subagent[-_ ]?running|command[-_ ]?running|task[-_ ]?running)/i.test(meta)) return true;
  const polylines = svg.querySelectorAll('polyline');
  const lines = svg.querySelectorAll('line');
  if (polylines.length === 1 && lines.length === 1) return true;
  const paths = svg.querySelectorAll('path');
  if (paths.length === 2 && polylines.length === 0 && lines.length === 0) {
    const dAll = `${paths[0].getAttribute('d') || ''} ${paths[1].getAttribute('d') || ''}`;
    if (/[ML]\s*4\b[\s\S]*17/i.test(dAll) || /[ML]\s*12\b[\s\S]*19/i.test(dAll)) return true;
  }
  return false;
}

export function findNativeActivityIndicator(row: Element | null): NativeIndicator | null {
  if (!row || typeof row.querySelectorAll !== 'function') return null;
  const spinner = row.querySelector('[data-testid="status-loading-spinner"], [data-agy-sb-native-spinner="true"]');
  if (spinner && !spinner.closest(`[${SP_EXT_ATTR}]`)) return { el: spinner, kind: 'spinner' };
  const bgTask = row.querySelector('[data-testid="status-task-running"]');
  if (bgTask && !bgTask.closest(`[${SP_EXT_ATTR}]`)) return { el: bgTask, kind: 'background' };

  const rowRect = row.getBoundingClientRect?.() || null;
  const candidates = [...row.querySelectorAll('*')];
  let trailingStatusSvg: Element | null = null;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i];
    if (!el || el === row) continue;
    if (el.closest?.(`[${SP_EXT_ATTR}], [data-agy-powertools-root], .agy-row-actions`)) continue;
    const nearestRow: Element | null = el.closest?.('.agy-sidebar-row, [data-testid="subagent-node"]') || null;
    if (nearestRow && nearestRow !== row) continue;
    if (spIsInteractiveEl(el, row)) continue;
    const tag = String(el.tagName || '').toUpperCase();
    if (['A', 'PATH', 'CIRCLE', 'RECT', 'ELLIPSE', 'POLYLINE', 'LINE', 'POLYGON', 'G', 'DEFS'].includes(tag)) continue;
    if (el.querySelector?.('button, [role="button"], a[href]')) continue;
    if (String(el.textContent || '').trim()) continue;

    if (tag === 'SVG') {
      const rect = el.getBoundingClientRect?.();
      if (rect && !(rect.width > 0 && rect.width <= 32 && rect.height > 0 && rect.height <= 32)) continue;
      if ((el.querySelectorAll?.('circle, rect, ellipse') || []).length >= 4) return { el, kind: 'spinner' };
      if (!trailingStatusSvg && isTerminalStatusSvg(el) && (!rowRect || rowRect.width <= 0 || !rect || rect.left >= rowRect.left + rowRect.width * 0.55)) {
        trailingStatusSvg = el;
      }
      continue;
    }

    const kids = el.children ? [...el.children] : [];
    if (kids.length === 4 && kids.every(k => !String(k.textContent || '').trim() && !spIsInteractiveEl(k, row))) {
      const rect = el.getBoundingClientRect?.();
      if (!rect || (rect.width > 0 && rect.width <= 32 && rect.height > 0 && rect.height <= 32)) return { el, kind: 'spinner' };
    }

    const rawCls = (el as HTMLElement).className;
    const cls = typeof rawCls === 'string' ? rawCls : String((rawCls as { baseVal?: string })?.baseVal || el.getAttribute?.('class') || '');
    const marker = `${el.getAttribute?.('data-testid') || ''} ${el.getAttribute?.('aria-label') || ''} ${cls}`;
    if (/(?:dot[-_ ]?spinner|loading[-_ ]?dots|running[-_ ]?indicator|status[-_ ]?spinner|four[-_ ]?dots|animate-spin|sb-native-dots)/i.test(marker)) {
      const rect = el.getBoundingClientRect?.();
      if (!rect || (rect.width <= 32 && rect.height <= 32)) return { el, kind: 'spinner' };
    }
  }
  return trailingStatusSvg ? { el: trailingStatusSvg, kind: 'background' } : null;
}

function isNativePortalCandidate(el: Element): boolean {
  if (el.getAttribute('role') === 'tooltip') return true;
  if (el.hasAttribute('data-radix-popper-content-wrapper') || el.hasAttribute('data-floating-ui-portal') || el.hasAttribute('data-base-ui-portal')) return true;
  return typeof (el as HTMLElement).className === 'string' && /\breact-tooltip\b/.test((el as HTMLElement).className);
}

export function suppressCompetingHoverCards(anchor: Element, titleText: string): void {
  if (!anchor || !document.body) return;
  const mark = (el: Element | null): void => {
    if (!el || el === spRt.hoverCard || el === spRt.dockPopover) return;
    if (el.closest?.(`[${SP_EXT_ATTR}="${spRt.extId}"]`)) return;
    if (el.contains?.(anchor)) return;
    if (el.getAttribute?.('data-agy-sp-suppressed-tip') !== 'true') {
      el.setAttribute?.('data-agy-sp-suppressed-tip', 'true');
    }
    spRt.suppressedTips.add(el);
  };

  for (const el of document.querySelectorAll(SP_COMPETING_CARD_SELECTOR)) mark(el);

  const refIds = new Set<string>();
  const collectRefs = (node: Element | null | undefined): void => {
    if (!node || typeof node.getAttribute !== 'function') return;
    for (const attr of ['aria-describedby', 'data-tooltip-id']) {
      const val = node.getAttribute(attr);
      if (val) for (const id of String(val).split(/\s+/)) if (id) refIds.add(id);
    }
  };
  collectRefs(anchor);
  collectRefs(anchor.parentElement);
  collectRefs(anchor.querySelector?.('a[href^="/c/"]'));
  for (const id of refIds) {
    const tipEl = document.getElementById(id);
    if (tipEl) mark(tipEl);
  }

  const needle = String(titleText || '').trim();
  const shortNeedle = needle.slice(0, 12);
  const candidates = new Set<Element>();
  for (const el of document.querySelectorAll(SP_NATIVE_TIP_SELECTOR)) candidates.add(el);
  for (const child of [...(document.body.children || [])]) {
    if (isNativePortalCandidate(child)) candidates.add(child);
  }
  for (const el of candidates) {
    if (!el || el === spRt.hoverCard || el === spRt.dockPopover) continue;
    if (el.closest?.(`[${SP_EXT_ATTR}="${spRt.extId}"]`)) continue;
    if (el.contains?.(anchor)) continue;
    const txt = String(el.textContent || '').trim();
    if (!txt || txt.length > 600) continue;
    const looksLikeSessionTip = Boolean(
      (shortNeedle && txt.includes(shortNeedle))
      || /(?:Updated\s+\d|更新于\s+\d|Working|Unread|未读|进行中|task running)/i.test(txt)
    );
    if (looksLikeSessionTip) mark(el);
  }
}

function onFastDomMutate(): void {
  if (spRt.destroyed || !spRt.hoveredRow || !spRt.hoveredRow.isConnected) return;
  suppressCompetingHoverCards(spRt.hoveredRow, spRt.sessionMap.get(spRt.hoveredSessionId)?.title || spRt.hoveredTitle || '');
}

export function startTipSuppression(anchor: Element, titleText: string): void {
  spRt.hoveredTitle = titleText || '';
  suppressCompetingHoverCards(anchor, spRt.hoveredTitle);
  spRt.api?.registerFastMutate?.(onFastDomMutate);
}

export function restoreSuppressedNativeTips(): void {
  spRt.api?.unregisterFastMutate?.(onFastDomMutate);
  for (const el of spRt.suppressedTips) {
    try { el.removeAttribute('data-agy-sp-suppressed-tip'); } catch {}
  }
  spRt.suppressedTips.clear();
}

function isExcludedRow(el: Element): boolean {
  return Boolean(el.closest?.(`[${SP_EXT_ATTR}="${spRt.extId}"], [data-keel-filter-hidden="1"], [data-testid="subagent-node"], [data-testid*="subagent"]`));
}

export function findSidebarRows(): Element[] {
  const rows = new Set<Element>();
  for (const el of document.querySelectorAll('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) {
    if (!isExcludedRow(el)) rows.add(el);
  }
  if (rows.size === 0) {
    const scope = document.querySelector('[data-testid="conversation-list-sidebar"], [data-testid="sidebar"], aside, nav, [role="navigation"]');
    if (scope) {
      for (const link of scope.querySelectorAll('a[href^="/c/"]')) {
        if (isExcludedRow(link)) continue;
        const container = link.closest('.agy-sidebar-row, [data-agy-spotlight-row], li, [role="listitem"]') || link;
        if (container && !isExcludedRow(container)) rows.add(container);
      }
    }
  }
  return [...rows];
}

export function getRowConversationId(row: Element | null): string {
  if (!row) return '';
  const attrId = row.getAttribute('data-cascade-id') || row.getAttribute('data-conversation-id') || row.getAttribute('data-agy-conversation-id');
  if (attrId) return attrId.trim();
  const link = row.matches?.('a[href^="/c/"]') ? row : row.querySelector?.('a[href^="/c/"]');
  return spExtractConversationId(link?.getAttribute?.('href') || '');
}

import { buildSidebarQuotaCss, SB_QUOTA_STYLE_ID } from './sidebar-quota-css.ts';
import {
  parseSidebarQuotaResponse,
  quotaToneColor,
  type ParsedSidebarQuota,
  type RawQuotaResp
} from './sidebar-quota-data.ts';
import { gqMk, gqSvgEl, renderSidebarQuotaPopover } from './sidebar-quota-popover.ts';

const gqApi = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (gqApi) {
  const BTN_TEST_ID = 'keel-gemini-quota-ring';
  const POP_TEST_ID = 'keel-gemini-quota-popover';
  const SECTION_ZH: Record<string, string> = { Projects: '项目', Conversations: '独立会话' };
  const C_OUT = 2 * Math.PI * 10.4;
  const C_IN = 2 * Math.PI * 7.0;

  let disposed = false;
  let btnEl: HTMLButtonElement | null = null;
  let popEl: HTMLElement | null = null;
  let rowHostEl: HTMLElement | null = null;
  let nativeScrollEl: HTMLElement | null = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let scrollRaf = 0;
  let lastFetchMs = 0;
  let fetching = false;
  let quota: ParsedSidebarQuota | null = null;
  let popOpen = false;

  const isEn = (): boolean => gqApi.getBoot()?.config?.language === 'en-US';
  const isDark = (): boolean => document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark';
  const setFlag = (el: Element, k: string, on: boolean): void => {
    if (on) { if (el.getAttribute(k) !== '1') el.setAttribute(k, '1'); }
    else if (el.hasAttribute(k)) el.removeAttribute(k);
  };

  const buildDualRingSvg = (): SVGSVGElement => {
    const s = gqSvgEl('svg', { class: 'keel-gq-svg', viewBox: '0 0 26 26', 'aria-hidden': 'true' });
    const defs = gqSvgEl('defs', {});
    const lg = gqSvgEl('linearGradient', { id: 'keel-gq-grad', x1: '15%', y1: '10%', x2: '85%', y2: '90%' });
    lg.append(
      gqSvgEl('stop', { offset: '0%', 'stop-color': '#a855f7' }),
      gqSvgEl('stop', { offset: '55%', 'stop-color': '#60a5fa' }),
      gqSvgEl('stop', { offset: '100%', 'stop-color': '#2563eb' })
    );
    defs.appendChild(lg);
    s.append(
      defs,
      gqSvgEl('circle', { class: 'keel-gq-track', cx: '13', cy: '13', r: '10.4' }),
      gqSvgEl('circle', { class: 'keel-gq-track', cx: '13', cy: '13', r: '7.0' }),
      gqSvgEl('circle', { class: 'keel-gq-arc keel-gq-arc-w', cx: '13', cy: '13', r: '10.4', transform: 'rotate(-90 13 13)', 'stroke-dasharray': C_OUT.toFixed(2), 'stroke-dashoffset': C_OUT.toFixed(2) }),
      gqSvgEl('circle', { class: 'keel-gq-arc keel-gq-arc-5', cx: '13', cy: '13', r: '7.0', transform: 'rotate(-90 13 13)', 'stroke-dasharray': C_IN.toFixed(2), 'stroke-dashoffset': C_IN.toFixed(2) }),
      gqSvgEl('path', { class: 'keel-gq-star', d: 'M13 8.4C13 11.1 11.1 13 8.4 13C11.1 13 13 14.9 13 17.6C13 14.9 14.9 13 17.6 13C14.9 13 13 11.1 13 8.4Z', fill: 'url(#keel-gq-grad)' })
    );
    return s;
  };

  const updateRingVisual = (): void => {
    if (!btnEl) return;
    const dark = isDark();
    const wPct = quota?.geminiWeekly.pct ?? null;
    const hPct = quota?.gemini5h.pct ?? null;
    const wArc = btnEl.querySelector<SVGCircleElement>('.keel-gq-arc-w');
    const hArc = btnEl.querySelector<SVGCircleElement>('.keel-gq-arc-5');
    if (wArc) {
      wArc.style.stroke = quotaToneColor(wPct, dark);
      wArc.setAttribute('stroke-dashoffset', (C_OUT * (1 - (wPct === null ? 0.15 : Math.max(0.03, wPct / 100)))).toFixed(2));
    }
    if (hArc) {
      hArc.style.stroke = quotaToneColor(hPct, dark);
      hArc.setAttribute('stroke-dashoffset', (C_IN * (1 - (hPct === null ? 0.15 : Math.max(0.03, hPct / 100)))).toFixed(2));
    }
    btnEl.setAttribute('aria-label', isEn() ? 'Gemini Quota' : 'Gemini 额度');
  };

  const renderPopover = (): void => {
    if (!popEl) return;
    renderSidebarQuotaPopover({
      popEl,
      quota,
      fetching,
      en: isEn(),
      dark: isDark(),
      tokenUnit: gqApi.getBoot()?.config?.tokenUnit,
      onRefresh: () => { void fetchQuota(true); }
    });
  };

  const positionPopover = (): void => {
    if (!popEl || !btnEl) return;
    const rect = btnEl.getBoundingClientRect();
    const popW = popEl.offsetWidth || 246;
    const popH = popEl.offsetHeight || 296;
    const left = Math.max(6, Math.min(window.innerWidth - popW - 10, rect.right - popW));
    const top = Math.max(10, rect.top - popH - 8);
    popEl.style.left = `${Math.round(left)}px`;
    popEl.style.top = `${Math.round(top)}px`;
  };

  const setPopOpen = (next: boolean): void => {
    popOpen = next;
    if (btnEl) btnEl.dataset.open = next ? 'true' : 'false';
    if (!popEl) return;
    if (next) {
      renderPopover();
      positionPopover();
      popEl.dataset.open = 'true';
      popEl.setAttribute('aria-hidden', 'false');
      if (Date.now() - lastFetchMs > 45_000) void fetchQuota(false);
    } else {
      popEl.dataset.open = 'false';
      popEl.setAttribute('aria-hidden', 'true');
    }
  };

  const scheduleClose = (): void => {
    if (openTimer) { clearTimeout(openTimer); openTimer = null; }
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { closeTimer = null; setPopOpen(false); }, 180);
  };

  const ensurePopover = (): HTMLElement => {
    if (popEl && popEl.isConnected) return popEl;
    popEl = gqMk('div', 'keel-gq-pop');
    popEl.setAttribute('data-agy-ext-root', gqApi.EXT_ROOT);
    popEl.setAttribute('data-testid', POP_TEST_ID);
    popEl.setAttribute('aria-hidden', 'true');
    popEl.addEventListener('pointerenter', () => { if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; } });
    popEl.addEventListener('pointerleave', scheduleClose);
    document.body?.appendChild(popEl);
    return popEl;
  };

  const fetchQuota = async (force: boolean): Promise<void> => {
    if (disposed || fetching) return;
    if (!force && Date.now() - lastFetchMs < 60_000 && quota?.available) return;
    fetching = true;
    if (popOpen) renderPopover();
    try {
      const res = await gqApi.apiFetch<RawQuotaResp>(`/api/quota${force ? '?refresh=1' : ''}`);
      const parsed = parseSidebarQuotaResponse(res);
      if (parsed) quota = parsed;
      lastFetchMs = Date.now();
    } catch {} finally {
      fetching = false;
      updateRingVisual();
      if (popOpen) { renderPopover(); positionPopover(); }
    }
  };

  const localizeNativeHeaders = (convList: HTMLElement | null): void => {
    if (!convList) return;
    const en = isEn();
    for (const el of convList.querySelectorAll<HTMLElement>('[data-testid="section-header"] span, [data-testid="section-header"] h2')) {
      if (el.children.length > 0 && el.tagName === 'H2') continue;
      const orig = el.getAttribute('data-keel-orig-txt');
      if (en) {
        if (orig) { if (el.textContent !== orig) el.textContent = orig; el.removeAttribute('data-keel-orig-txt'); }
        continue;
      }
      const cur = (el.textContent || '').trim();
      const target = SECTION_ZH[orig || cur];
      if (!target) continue;
      if (!orig) el.setAttribute('data-keel-orig-txt', cur);
      if (el.textContent !== target) el.textContent = target;
    }
  };

  const syncNativeScrollEffects = (): void => {
    const el = nativeScrollEl;
    if (!el || !el.isConnected) return;
    localizeNativeHeaders(el);
    const ov = el.scrollHeight - el.clientHeight > 3;
    const scrolled = ov && el.scrollTop > 2;
    setFlag(el, 'data-keel-scrolled', scrolled);
    if (ov && el.scrollTop + el.clientHeight < el.scrollHeight - 2) { if (el.getAttribute('data-keel-fade') !== 'bottom') el.setAttribute('data-keel-fade', 'bottom'); }
    else if (el.hasAttribute('data-keel-fade')) el.removeAttribute('data-keel-fade');
    const hostTop = el.getBoundingClientRect().top;
    for (const hdr of el.querySelectorAll<HTMLElement>('[data-testid="section-header"]')) {
      setFlag(hdr, 'data-keel-pinned', scrolled && Math.abs(hdr.getBoundingClientRect().top - hostTop) <= 6);
    }
  };

  const onNativeScroll = (): void => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; syncNativeScrollEffects(); });
  };

  const syncNativeListPolish = (): void => {
    const convList = document.querySelector<HTMLElement>('[data-testid="conversation-list-sidebar"]');
    if (nativeScrollEl !== convList) {
      if (nativeScrollEl) {
        nativeScrollEl.removeEventListener('scroll', onNativeScroll);
        nativeScrollEl.removeAttribute('data-keel-fade');
        nativeScrollEl.removeAttribute('data-keel-scrolled');
      }
      nativeScrollEl = convList;
      if (convList) convList.addEventListener('scroll', onNativeScroll, { passive: true });
    }
    syncNativeScrollEffects();
  };

  const mountQuotaRing = (): void => {
    const cfg = gqApi.getBoot()?.config;
    if (cfg?.ux?.sidebarQuotaRing === false) {
      rowHostEl?.removeAttribute('data-keel-settings-row');
      rowHostEl = null;
      btnEl?.remove();
      btnEl = null;
      setPopOpen(false);
      return;
    }
    const settingsBtn = document.querySelector<HTMLElement>('[data-testid="settings-button"]');
    const parent = settingsBtn?.parentElement;
    if (!settingsBtn || !parent) return;

    if (rowHostEl && rowHostEl !== parent) rowHostEl.removeAttribute('data-keel-settings-row');
    rowHostEl = parent;
    if (parent.getAttribute('data-keel-settings-row') !== '1') parent.setAttribute('data-keel-settings-row', '1');

    if (!btnEl || !btnEl.isConnected) {
      btnEl = gqMk('button', 'keel-gq-btn no-focus-ring');
      btnEl.type = 'button';
      btnEl.setAttribute('data-agy-ext-root', gqApi.EXT_ROOT);
      btnEl.setAttribute('data-testid', BTN_TEST_ID);
      btnEl.appendChild(buildDualRingSvg());
      btnEl.addEventListener('pointerenter', () => {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (openTimer) clearTimeout(openTimer);
        openTimer = setTimeout(() => { openTimer = null; ensurePopover(); setPopOpen(true); }, 110);
      });
      btnEl.addEventListener('pointerleave', scheduleClose);
      btnEl.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        ensurePopover();
        setPopOpen(!popOpen);
      });
      parent.appendChild(btnEl);
    } else if (btnEl.parentElement !== parent) {
      parent.appendChild(btnEl);
    }
    updateRingVisual();
  };

  const syncAll = (forceQuota = false): void => {
    if (disposed) return;
    if (!document.getElementById(SB_QUOTA_STYLE_ID)) gqApi.injectStyle(SB_QUOTA_STYLE_ID, buildSidebarQuotaCss());
    syncNativeListPolish();
    mountQuotaRing();
    if (forceQuota || !quota) void fetchQuota(false);
  };

  gqApi.registerSlice('ux-sidebar-quota', {
    init() {
      disposed = false;
      gqApi.injectStyle(SB_QUOTA_STYLE_ID, buildSidebarQuotaCss());
      syncAll(true);
      pollTimer = setInterval(() => {
        if (disposed || document.hidden) return;
        void fetchQuota(false);
      }, 90_000);
    },
    onState() { syncAll(false); },
    onTick() { syncAll(false); },
    dispose() {
      disposed = true;
      if (openTimer) { clearTimeout(openTimer); openTimer = null; }
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
      if (nativeScrollEl) {
        nativeScrollEl.removeEventListener('scroll', onNativeScroll);
        nativeScrollEl.removeAttribute('data-keel-fade');
        nativeScrollEl.removeAttribute('data-keel-scrolled');
        nativeScrollEl = null;
      }
      for (const el of document.querySelectorAll<HTMLElement>('[data-keel-pinned]')) {
        el.removeAttribute('data-keel-pinned');
      }
      for (const el of document.querySelectorAll<HTMLElement>('[data-keel-orig-txt]')) {
        const orig = el.getAttribute('data-keel-orig-txt');
        if (orig) el.textContent = orig;
        el.removeAttribute('data-keel-orig-txt');
      }
      rowHostEl?.removeAttribute('data-keel-settings-row');
      rowHostEl = null;
      btnEl?.remove();
      btnEl = null;
      popEl?.remove();
      popEl = null;
      gqApi.injectStyle(SB_QUOTA_STYLE_ID, '');
    }
  });
}

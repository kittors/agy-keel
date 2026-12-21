import type { KeelClientBoot, KeelClientState } from '../types.d.ts';
import {
  closePopover,
  openOrTogglePopover,
  renderDualQuotaRingSvg,
  renderPopoverBody,
  syncTriggerStates
} from './popovers.ts';
import type { ComposerTelemetry } from './styles.ts';
import { CP_CHIP_ID, CP_STYLE_ID, cpRt, ensureComposerStyles } from './styles.ts';

if (cpRt.api) {
  const api = cpRt.api;

  const findActiveConversationId = (): string => {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '')
      || location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return (m ? (m[1] || m[0]) : '') || api.spotlightBridge?.getCurrentId?.() || '';
  };

  const findInlineToolbarAnchor = (): { parent: HTMLElement; after: HTMLElement } | null => {
    const footers = [...document.querySelectorAll<HTMLElement>('.agy-composer-footer')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 180 && r.height > 16;
    });
    footers.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    for (const footer of footers) {
      if (footer.querySelector('[data-agy-powertools-root], [class*="pt-ctx"], [class*="pt-speed"], [data-testid*="powertools"]')) return null;
      const modelBtn = footer.querySelector<HTMLElement>('[data-testid="model-selector-trigger"], button[aria-label^="Select model"]')
        || [...footer.querySelectorAll<HTMLElement>('button')].find(b => {
          if (b.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)) return false;
          const txt = (b.textContent || '').trim();
          return /(?:Gemini|Claude|GPT|Orchestrator|Sonnet|Opus|Flash|Neon|Carbon|Helium|Hydrogen|Argon)/i.test(txt) && txt.length < 48;
        });
      if (!modelBtn) continue;
      let anchor: HTMLElement = modelBtn;
      while (anchor.parentElement && anchor.parentElement !== footer) {
        const disp = getComputedStyle(anchor.parentElement).display;
        if (disp === 'flex' || disp === 'inline-flex') break;
        anchor = anchor.parentElement;
      }
      if (anchor.parentElement) return { parent: anchor.parentElement, after: anchor };
    }
    return null;
  };

  const resolveTelemetryForConv = (convId: string, state: KeelClientState): ComposerTelemetry | null => {
    const sessions = state?.spotlight?.sessions || [];
    const sess = convId ? sessions.find(s => s.id === convId) : null;
    const base = (sess?.telemetry as ComposerTelemetry | undefined) || null;
    return (cpRt.activeDetailedCache.id === convId && cpRt.activeDetailedCache.data)
      ? Object.assign({}, base || {}, cpRt.activeDetailedCache.data)
      : base;
  };

  const fetchSessionDetailed = (convId: string, detailed: boolean): void => {
    const key = `${convId}:${detailed ? 1 : 0}`;
    if (!convId || cpRt.activeFetchInFlight === key) return;
    cpRt.activeFetchInFlight = key;
    api.apiFetch<{ ok?: boolean; session?: ComposerTelemetry }>(
      `/api/usage/session?id=${encodeURIComponent(convId)}&detailed=${detailed ? '1' : '0'}`
    )
      .then(res => {
        if (res && res.ok && res.session) {
          cpRt.activeDetailedCache = { id: convId, ts: Date.now(), data: res.session };
          renderChip(api.getState(), api.getBoot());
          if (cpRt.popoverMode && cpRt.popoverEl) renderPopoverBody(res.session, api.getState()?.quota, api.getBoot());
        }
      })
      .catch(() => {})
      .finally(() => { cpRt.activeFetchInFlight = ''; });
  };
  cpRt.fetchSessionDetailed = fetchSessionDetailed;

  const onDocPointerDown = (ev: PointerEvent): void => {
    if (!cpRt.popoverMode || !cpRt.popoverEl) return;
    const target = ev.target as Node | null;
    if (target && cpRt.popoverEl.contains(target)) return;
    const chip = document.getElementById(CP_CHIP_ID);
    if (chip && target && chip.contains(target)) return;
    closePopover();
  };

  const onDocKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && cpRt.popoverMode) closePopover();
  };

  const renderChip = (state: KeelClientState, boot: KeelClientBoot | null): void => {
    const comp = boot?.config?.composer;
    if (!comp || (!comp.contextRing && !comp.speedStats && !comp.quotaRing && !comp.codexQuotaRing)) {
      document.getElementById(CP_CHIP_ID)?.remove();
      closePopover();
      return;
    }
    const convId = findActiveConversationId();
    if (convId !== cpRt.lastConvId) { cpRt.lastConvId = convId; closePopover(); }
    const t = resolveTelemetryForConv(convId, state);
    const quota = state?.quota;

    const cachedTot = Number(cpRt.activeDetailedCache.data?.totalTokens || 0);
    const needRefresh = !t || !(Number(t.totalTokens) > 0) || typeof t.contextPercent !== 'number'
      || (cpRt.activeDetailedCache.id !== convId)
      || (Number(t.totalTokens) > cachedTot && Date.now() - cpRt.activeDetailedCache.ts > 6000);
    if (convId && needRefresh && (Date.now() - cpRt.activeDetailedCache.ts > 4500 || cpRt.activeDetailedCache.id !== convId)) {
      fetchSessionDetailed(convId, false);
    }
    if (!t || !(Number(t.totalTokens) > 0)) {
      document.getElementById(CP_CHIP_ID)?.remove();
      return;
    }

    const anchor = findInlineToolbarAnchor();
    if (!anchor) { document.getElementById(CP_CHIP_ID)?.remove(); return; }
    ensureComposerStyles();

    let chip = document.getElementById(CP_CHIP_ID);
    if (!chip) {
      chip = document.createElement('span');
      chip.id = CP_CHIP_ID;
      chip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      chip.addEventListener('click', e => {
        const trigger = (e.target as Element | null)?.closest?.('[data-keel-trigger]');
        if (!trigger) return;
        e.stopPropagation();
        const mode = trigger.getAttribute('data-keel-trigger') || 'stats';
        const curState = api.getState();
        const curBoot = api.getBoot();
        const cid = findActiveConversationId();
        const curTel = resolveTelemetryForConv(cid, curState);
        if (curTel) openOrTogglePopover(mode === 'context' ? 'context' : 'stats', trigger, curTel, curState?.quota, curBoot, cid);
      });
    }
    if (chip.parentElement !== anchor.parent || chip.previousElementSibling !== anchor.after) {
      anchor.after.insertAdjacentElement('afterend', chip);
    }

    const parts: string[] = [];
    if (comp.contextRing && typeof t.contextPercent === 'number') {
      const pct = Number(t.contextPercent);
      const pctStr = pct % 1 === 0 ? `${pct}%` : `${pct.toFixed(1)}%`;
      const color = comp.indicatorTone === 'muted' ? 'currentColor' : pct >= 90 ? '#d92d20' : pct >= 75 ? '#d97706' : 'var(--foreground,#374151)';
      const dash = `${((Math.min(100, Math.max(0, pct)) / 100) * 37.7).toFixed(1)} 37.7`;
      parts.push(`<button type="button" class="keel-ci-btn no-focus-ring" data-keel-trigger="context" title="上下文窗口 ${pctStr}，点击查看上下文构成拆解"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="1.9"/><circle cx="8" cy="8" r="6" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 8 8)"/></svg>${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${pctStr}</span>`}</button>`);
    }
    const speedVal = (typeof t.latestTps === 'number' && t.latestTps > 0) ? t.latestTps : t.avgTps;
    if (comp.speedStats && typeof speedVal === 'number' && speedVal > 0) {
      const spdText = `${speedVal.toFixed(1)} tok/s`;
      const cls = comp.indicatorTone === 'muted' || speedVal < 40 ? 'keel-ci-btn no-focus-ring keel-ci-speed is-mid' : 'keel-ci-btn no-focus-ring keel-ci-speed';
      parts.push(`<button type="button" class="${cls}" data-keel-trigger="stats" title="生成速度 ${spdText}，点击查看会话统计与吞吐趋势"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12 16 8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${spdText}</span>`}</button>`);
    }
    if (comp.quotaRing && quota?.available) {
      parts.push(`<button type="button" class="keel-ci-btn no-focus-ring" data-keel-trigger="stats" title="账号额度余量">${renderDualQuotaRingSvg(quota.fiveHourRemaining, quota.weeklyRemaining)}${comp.compactIcons ? '' : `<span class="keel-ci-lbl">${quota.fiveHourRemaining ?? quota.weeklyRemaining ?? '-'}%</span>`}</button>`);
    }
    if (comp.codexQuotaRing && quota?.codex?.available) {
      const c5 = quota.codex.fiveHourRemaining ?? null;
      const cw = quota.codex.weeklyRemaining ?? null;
      parts.push(`<button type="button" class="keel-ci-btn no-focus-ring" data-keel-trigger="stats" title="本地 Codex 额度（5h ${c5 ?? '-'}% · 周 ${cw ?? '-'}%）">${renderDualQuotaRingSvg(c5, cw)}${comp.compactIcons ? '' : `<span class="keel-ci-lbl">Codex ${c5 ?? cw ?? '-'}%</span>`}</button>`);
    }
    if (!parts.length) { chip.remove(); return; }
    const nextHtml = parts.join('');
    if (chip.dataset.keelHtml !== nextHtml) {
      chip.dataset.keelHtml = nextHtml;
      chip.innerHTML = nextHtml;
      syncTriggerStates();
    }
  };

  const onFastMutate = (): void => {
    if (cpRt.fastMutateTimer) return;
    cpRt.fastMutateTimer = setTimeout(() => { cpRt.fastMutateTimer = null; renderChip(api.getState(), api.getBoot()); }, 220);
  };

  api.registerSlice('composer', {
    init(_api, boot, state) {
      document.addEventListener('pointerdown', onDocPointerDown, true);
      document.addEventListener('keydown', onDocKeyDown, true);
      api.registerFastMutate?.('composer', onFastMutate);
      renderChip(state, boot);
    },
    onState(state, boot) { renderChip(state, boot); },
    onTick(state, boot) { renderChip(state, boot); },
    dispose() {
      if (cpRt.fastMutateTimer) { clearTimeout(cpRt.fastMutateTimer); cpRt.fastMutateTimer = null; }
      api.unregisterFastMutate?.('composer');
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
      closePopover();
      document.getElementById(CP_CHIP_ID)?.remove();
      api.injectStyle(CP_STYLE_ID, '');
    }
  });
}

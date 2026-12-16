import type { KeelClientBoot, KeelClientState } from '../types.d.ts';
import { buildOverviewProgressCss, OVP_STYLE_ID } from './overview-progress-css.ts';
import {
  computePillDisplay,
  ovpFormatStepDur,
  renderOverviewProgressCard,
  type OvpData
} from './overview-progress-render.ts';

const ovpApi = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (ovpApi) {
  const ROOT_TEST_ID = 'keel-overview-task-progress';
  const COLLAPSE_KEY = 'agy-keel-ovp:collapsed:v1';

  let collapsed = false;
  let planExpanded: boolean | null = null;
  let expandedSteps = false;
  let activeConvId = '';
  let cachedData: OvpData | null = null;
  let lastRenderSig = '';
  let lastFetchMs = 0;
  let lastPtrDownMs = 0;
  let fetchInFlight = '';
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  try { collapsed = localStorage.getItem(COLLAPSE_KEY) === 'true'; } catch {}

  const syncRoundsFade = (el: HTMLElement | null): void => {
    if (!el || !el.isConnected) return;
    const ov = el.scrollHeight - el.clientHeight > 3;
    const top = ov && el.scrollTop > 2;
    const bot = ov && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    const val = top && bot ? 'both' : (top ? 'top' : (bot ? 'bottom' : ''));
    if (val) { if (el.getAttribute('data-keel-fade') !== val) el.setAttribute('data-keel-fade', val); }
    else if (el.hasAttribute('data-keel-fade')) el.removeAttribute('data-keel-fade');
  };

  const extractConvId = (): string => {
    const m = /\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{3,127})(?:[/?#]|$)/.exec(location.pathname || '');
    return m ? m[1] : '';
  };

  const findOverviewMount = (): { container: Element; before: ChildNode | null; layout: string; elevated: boolean } | null => {
    const panel = document.querySelector<HTMLElement>('[data-testid="overview-panel"]');
    if (!panel) return null;
    const rect = panel.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return null;
    const layout = panel.getAttribute('data-layout') === 'single' ? 'single' : 'cards';
    const anchor = panel.querySelector<HTMLElement>('[data-testid="overview-panel-overview-card"]')
      || (layout === 'cards' ? panel.querySelector<HTMLElement>('[data-testid="overview-panel-host-header"]') : null);
    if (anchor?.parentElement) return { container: anchor.parentElement, before: anchor.nextSibling, layout, elevated: anchor.className.includes('shadow') };
    const divList = panel.querySelector<HTMLElement>('.divide-y');
    if (divList) {
      const first = divList.firstElementChild;
      return { container: divList, before: first?.querySelector('[data-testid^="overview-panel-row-"]') ? first.nextSibling : divList.firstChild, layout: 'single', elevated: false };
    }
    return { container: panel, before: panel.firstChild, layout, elevated: false };
  };

  const resetForConv = (convId: string): void => {
    if (convId === activeConvId) return;
    activeConvId = convId;
    expandedSteps = false;
    planExpanded = null;
    cachedData = null;
    lastRenderSig = '';
    lastFetchMs = 0;
  };

  const readFiberStepIndex = (el: Element): number | null => {
    const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    if (!fk) return null;
    let n: Record<string, unknown> | null = (el as unknown as Record<string, Record<string, unknown>>)[fk] || null;
    for (let i = 0; n && i < 14; i++) {
      const p = n.memoizedProps as Record<string, unknown> | undefined;
      if (p) {
        if (typeof p.stepIndex === 'number') return p.stepIndex;
        if (typeof p.userStepIndex === 'number') return p.userStepIndex;
      }
      n = (n.return as Record<string, Record<string, unknown>> | null) || null;
    }
    return null;
  };

  const jumpToStep = (stepIndex: number): void => {
    const candidates = [...document.querySelectorAll<HTMLElement>('[data-testid="tool-group-collapsible"], [data-testid="agent-response"], [data-testid="user-input-step"]')];
    if (!candidates.length) return;
    let best: HTMLElement | null = null;
    let bestDiff = Infinity;
    for (const el of candidates) {
      const idx = readFiberStepIndex(el);
      if (idx === null) continue;
      const diff = Math.abs(idx - stepIndex);
      if (diff < bestDiff) { bestDiff = diff; best = el; }
    }
    const target = best || candidates[candidates.length - 1];
    try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
    target.classList.add('keel-jump-flash');
    setTimeout(() => { target.classList.remove('keel-jump-flash'); }, 2200);
  };

  const buildDataSig = (d: OvpData, isEn: boolean, currency: string, tokenUnit: string): string => {
    const r = d.rounds[d.rounds.length - 1];
    const it = r?.items[r.items.length - 1];
    return [
      d.conversationId, d.status, d.activityKind, d.roundCount, d.toolCallCount, d.focusText, d.backgroundTasks, d.subagents,
      d.planSteps.map(s => `${s.status}:${s.title}`), d.rounds.length, r?.status, r?.items.length, it?.status, it?.durationMs,
      d.telemetry?.totalTokens, d.telemetry?.cacheHitPercent, d.telemetry?.avgTps, d.telemetry?.costUsd,
      collapsed ? 1 : 0, expandedSteps ? 1 : 0, planExpanded, isEn ? 1 : 0, currency, tokenUnit
    ].join('#');
  };

  const getFallbackDataFromState = (convId: string, state: KeelClientState | null, isEn: boolean): OvpData | null => {
    const hit = state?.spotlight?.sessions?.find(s => String(s?.id || '') === convId);
    if (!hit) return null;
    const stage = String(hit.currentStage || hit.stage || '');
    return {
      conversationId: convId, title: String(hit.title || convId.slice(0, 12)), promptTitle: '',
      status: String(hit.status || 'idle'), activityKind: String(hit.activityKind || 'idle'),
      userTurnCount: Number(hit.turnCount || 0), roundCount: 0, toolCallCount: 0,
      startedAtMs: typeof hit.activeTurnStartedAtMs === 'number' ? hit.activeTurnStartedAtMs : null,
      pausedElapsedMs: typeof hit.pausedElapsedMs === 'number' ? hit.pausedElapsedMs : null,
      durationMs: typeof hit.lastTurnDurationMs === 'number' ? hit.lastTurnDurationMs : null,
      focusText: stage, stageText: stage || (isEn ? 'Loading progress…' : '正在同步任务进度…'),
      planSteps: [], backgroundTasks: Number(hit.backgroundTasks || 0), subagents: Number(hit.subagents || 0),
      rounds: [], telemetry: (hit.telemetry as OvpData['telemetry']) || null
    };
  };

  const renderNow = (force = false): void => {
    if (disposed) return;
    const boot = ovpApi.getBoot();
    const cfg = boot?.config;
    if (!cfg?.modules?.workspaceUx || cfg.ux?.overviewTaskProgress === false) {
      document.querySelectorAll(`[data-testid="${ROOT_TEST_ID}"]`).forEach(el => el.remove());
      return;
    }
    const convId = extractConvId();
    if (!convId) {
      document.querySelectorAll(`[data-testid="${ROOT_TEST_ID}"]`).forEach(el => el.remove());
      return;
    }
    const mount = findOverviewMount();
    if (!mount) return;
    if (!document.getElementById(OVP_STYLE_ID)) ovpApi.injectStyle(OVP_STYLE_ID, buildOverviewProgressCss());

    const isEn = cfg.language === 'en-US';
    const currency = cfg.currency || 'USD';
    const tokenUnit = cfg.tokenUnit || 'compact';
    const data = (cachedData && cachedData.conversationId === convId)
      ? cachedData
      : getFallbackDataFromState(convId, ovpApi.getState(), isEn);
    if (!data) return;

    let root = document.querySelector<HTMLElement>(`[data-testid="${ROOT_TEST_ID}"]`);
    const needsCreate = !root || !root.isConnected;
    if (!root) {
      root = document.createElement('section');
      root.className = 'keel-ovp';
      root.setAttribute('data-testid', ROOT_TEST_ID);
      root.setAttribute('data-agy-ext-root', ovpApi.EXT_ROOT);
      root.addEventListener('pointerdown', () => { lastPtrDownMs = Date.now(); }, true);
    }
    root.setAttribute('data-layout', mount.layout);
    if (mount.elevated) root.setAttribute('data-elevated', 'true');
    else root.removeAttribute('data-elevated');
    if (root.parentElement !== mount.container) mount.container.insertBefore(root, mount.before);
    if (!force && !needsCreate && Date.now() - lastPtrDownMs < 420) return;

    const allPlanDone = data.planSteps.length > 0 && data.planSteps.every(s => s.status === 'done' || s.status === 'skipped');
    const getEffPlanOpen = () => (planExpanded !== null ? planExpanded : !allPlanDone);
    const makeSig = () => `${buildDataSig(data, isEn, currency, tokenUnit)}#${getEffPlanOpen() ? '1' : '0'}`;
    const sig = makeSig();
    if (!force && !needsCreate && sig === lastRenderSig) return;
    const prevScroll = root.querySelector<HTMLElement>('.kov-rs')?.scrollTop || 0;
    lastRenderSig = sig;

    renderOverviewProgressCard(root, data, Date.now(), {
      collapsed,
      expandedSteps,
      planExpanded: getEffPlanOpen(),
      isEn,
      currency,
      tokenUnit,
      onToggleCollapse() {
        collapsed = !collapsed;
        try { localStorage.setItem(COLLAPSE_KEY, String(collapsed)); } catch {}
        root?.setAttribute('data-collapsed', collapsed ? 'true' : 'false');
        root?.querySelector('.kov-hd')?.setAttribute('aria-expanded', String(!collapsed));
        lastRenderSig = makeSig();
      },
      onToggleExpandSteps() {
        expandedSteps = !expandedSteps;
        renderNow(true);
        if (expandedSteps) {
          const rEl = root?.querySelector<HTMLElement>('.kov-rs');
          if (rEl && rEl.scrollHeight > rEl.clientHeight) { rEl.scrollTop = rEl.scrollHeight; syncRoundsFade(rEl); }
        }
      },
      onTogglePlan() {
        const pEl = root?.querySelector<HTMLElement>('.kov-pl');
        const curOpen = pEl ? pEl.dataset.open === 'true' : getEffPlanOpen();
        planExpanded = !curOpen;
        if (pEl) pEl.dataset.open = planExpanded ? 'true' : 'false';
        root?.querySelector('.kov-ph')?.setAttribute('aria-expanded', String(planExpanded));
        lastRenderSig = makeSig();
      },
      onJumpStep: jumpToStep
    });

    const nextRounds = root.querySelector<HTMLElement>('.kov-rs');
    if (nextRounds) {
      if (prevScroll > 0) nextRounds.scrollTop = prevScroll;
      nextRounds.addEventListener('scroll', () => syncRoundsFade(nextRounds), { passive: true });
      requestAnimationFrame(() => syncRoundsFade(nextRounds));
    }
  };

  const tickLiveClocks = (): void => {
    const root = document.querySelector<HTMLElement>(`[data-testid="${ROOT_TEST_ID}"]`);
    if (!root || !cachedData || cachedData.conversationId !== activeConvId) return;
    const nowMs = Date.now();
    const isEn = ovpApi.getBoot()?.config?.language === 'en-US';
    const pillTxt = root.querySelector<HTMLElement>('.kov-pt[data-live-start]');
    if (pillTxt) {
      const info = computePillDisplay(cachedData, nowMs, isEn);
      if (pillTxt.textContent !== info.text) pillTxt.textContent = info.text;
    }
    for (const el of root.querySelectorAll<HTMLElement>('[data-live-step-start]')) {
      const start = Number(el.getAttribute('data-live-step-start') || 0);
      if (start > 0) {
        const next = ovpFormatStepDur(Math.max(0, nowMs - start), true);
        if (el.textContent !== next) el.textContent = next;
      }
    }
  };

  const maybeFetchProgress = (force = false): void => {
    if (disposed || document.hidden) return;
    const cfg = ovpApi.getBoot()?.config;
    if (!cfg?.modules?.workspaceUx || cfg.ux?.overviewTaskProgress === false) return;
    const convId = extractConvId();
    if (!convId || !findOverviewMount()) return;
    resetForConv(convId);
    const nowMs = Date.now();
    const isRunning = cachedData?.status === 'running' || cachedData?.status === 'waiting' || cachedData?.status === 'cancelling';
    const minInterval = isRunning ? 2200 : 12_000;
    if (!force && nowMs - lastFetchMs < minInterval) return;
    if (fetchInFlight === convId) return;

    fetchInFlight = convId;
    lastFetchMs = nowMs;
    ovpApi.apiFetch<OvpData & { ok?: boolean }>(`/api/spotlight/progress?id=${encodeURIComponent(convId)}`).then(res => {
      if (fetchInFlight === convId) fetchInFlight = '';
      if (disposed || !res?.ok || res.conversationId !== extractConvId()) return;
      cachedData = res;
      renderNow(false);
    }).catch(() => {
      if (fetchInFlight === convId) fetchInFlight = '';
    });
  };

  const syncAll = (boot: KeelClientBoot | null, forceFetch = false): void => {
    if (disposed) return;
    if (!boot?.config?.modules?.workspaceUx || boot.config.ux?.overviewTaskProgress === false) {
      document.querySelectorAll(`[data-testid="${ROOT_TEST_ID}"]`).forEach(el => el.remove());
      return;
    }
    const convId = extractConvId();
    resetForConv(convId);
    renderNow(false);
    maybeFetchProgress(forceFetch);
  };

  ovpApi.registerSlice('ux-overview-progress', {
    init(_a, boot) {
      disposed = false;
      ovpApi.injectStyle(OVP_STYLE_ID, buildOverviewProgressCss());
      syncAll(boot, true);
      liveTimer = setInterval(() => {
        if (disposed || document.hidden) return;
        tickLiveClocks();
        maybeFetchProgress(false);
      }, 1000);
    },
    onState(_s, boot) {
      syncAll(boot, true);
    },
    onTick(_s, boot) {
      syncAll(boot, false);
    },
    dispose() {
      disposed = true;
      if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
      document.querySelectorAll(`[data-testid="${ROOT_TEST_ID}"]`).forEach(el => el.remove());
      ovpApi.injectStyle(OVP_STYLE_ID, '');
      cachedData = null;
      lastRenderSig = '';
    }
  });
}

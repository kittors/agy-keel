import { resolveRowSession } from './row-sync.ts';
import { findNativeActivityIndicator, restoreSuppressedNativeTips, startTipSuppression } from './sidebar-dom.ts';
import type { SpotlightTelemetry } from './state.ts';
import { SP_EXT_ATTR, spGetCfg, spRt } from './state.ts';
import {
  spCopyText,
  spFormatClock,
  spFormatCost,
  spFormatHuman,
  spFormatReadableProject,
  spFormatTokens,
  spFormatTtft,
  spShortModelLabel
} from './utils.ts';

function ensureHoverCard(): HTMLElement {
  if (spRt.hoverCard && spRt.hoverCard.isConnected) return spRt.hoverCard;
  spRt.hoverCard = document.createElement('div');
  spRt.hoverCard.className = 'agy-sp-hover-card';
  spRt.hoverCard.setAttribute(SP_EXT_ATTR, spRt.extId);
  spRt.hoverCard.setAttribute('role', 'tooltip');
  spRt.hoverCard.setAttribute('aria-hidden', 'true');
  document.body?.appendChild(spRt.hoverCard);
  return spRt.hoverCard;
}

function positionHoverCard(anchor: Element): void {
  const card = ensureHoverCard();
  if (!card || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const vw = Math.max(320, window.innerWidth || 1280);
  const vh = Math.max(240, window.innerHeight || 800);
  const cw = Math.max(220, card.offsetWidth || 274);
  const ch = Math.max(60, card.offsetHeight || 110);
  const gap = 10;
  const pad = 10;
  const sidebarRect = anchor.closest('aside, nav, [data-testid="sidebar"]')?.getBoundingClientRect() || rect;
  let left = Math.max(rect.right, sidebarRect.right) + gap;
  if (left + cw > vw - pad && rect.left - cw - gap >= pad) left = rect.left - cw - gap;
  left = Math.max(pad, Math.min(vw - cw - pad, left));
  const top = Math.max(pad, Math.min(vh - ch - pad, rect.top - 4));
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
}

export function requestPriorityTelemetry(sessionId: string): void {
  if (!sessionId || spRt.requestedTelemetryIds.has(sessionId)) return;
  spRt.requestedTelemetryIds.add(sessionId);
  spRt.api?.apiFetch<{ telemetry?: SpotlightTelemetry }>('/api/spotlight/priority', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: sessionId })
  }).then(res => {
    if (res?.telemetry) {
      spRt.priorityTelemetryCache.set(sessionId, res.telemetry);
      if (spRt.hoveredRow && spRt.hoveredRow.isConnected && spRt.hoveredSessionId === sessionId) {
        renderHoverCard(spRt.hoveredRow, sessionId);
      }
    }
  });
}

export function renderHoverCard(row: Element, sessionId: string): void {
  const cfg = spGetCfg();
  if (!cfg.enabled || !cfg.showHoverCard || !row || !sessionId) { hideHoverCard(); return; }
  const nowMs = Date.now();
  const isDockRow = Boolean(row.classList?.contains('agy-sp-dock-item') || row.classList?.contains('keel-pf-item'));
  const indicator = isDockRow ? null : findNativeActivityIndicator(row);
  const session = isDockRow
    ? (spRt.lastDockItems.find(it => it.id === sessionId) || resolveRowSession(row, sessionId, nowMs, null, cfg))
    : resolveRowSession(row, sessionId, nowMs, indicator, cfg);

  if (session?.telemetry?.source !== 'sqlite') requestPriorityTelemetry(sessionId);

  const card = ensureHoverCard();
  const t = spCopyText(cfg.isEn);
  const isActive = ['running', 'waiting', 'cancelling'].includes(session.status);

  card.textContent = '';

  const eyebrow = document.createElement('div');
  eyebrow.className = 'agy-sp-hc-eyebrow';
  const badge = document.createElement('span');
  badge.className = 'agy-sp-hc-badge';
  badge.setAttribute('data-status', session.status);
  const statusText = session.status === 'waiting' ? t.waiting
    : session.status === 'cancelling' ? t.cancelling
    : session.status === 'completed' ? t.completed
    : session.status === 'running' ? (session.activityKind === 'background' ? t.background : t.running)
    : t.idle;
  const readableProject = spFormatReadableProject(session);
  const badgeText = document.createElement('span');
  badgeText.className = 'agy-sp-hc-badge-text';
  badgeText.textContent = readableProject ? `${statusText} · ${readableProject}` : statusText;
  badge.appendChild(badgeText);
  eyebrow.appendChild(badge);

  const modelShort = spShortModelLabel(session.telemetry?.modelName || session.model);
  if (modelShort) {
    const mEl = document.createElement('span');
    mEl.className = 'agy-sp-hc-model';
    mEl.textContent = modelShort;
    eyebrow.appendChild(mEl);
  }
  card.appendChild(eyebrow);

  const title = document.createElement('div');
  title.className = 'agy-sp-hc-title';
  title.textContent = session.title;
  card.appendChild(title);

  const tel: SpotlightTelemetry = session.telemetry || {};
  const hasTokens = Number(tel.totalTokens) > 0;
  const hasAnyTelemetry = hasTokens || Number(tel.requestCount) > 0;
  if (hasAnyTelemetry) {
    const grid = document.createElement('div');
    grid.className = 'agy-sp-hc-grid';
    const appendCell = (label: string, value: string, sub: string, tone = ''): void => {
      const cell = document.createElement('div');
      cell.className = 'agy-sp-hc-cell';
      const lEl = document.createElement('div');
      lEl.className = 'agy-sp-hc-cell-label';
      lEl.textContent = label;
      const vEl = document.createElement('div');
      vEl.className = 'agy-sp-hc-cell-value';
      if (tone) vEl.setAttribute('data-tone', tone);
      vEl.textContent = value;
      cell.appendChild(lEl);
      cell.appendChild(vEl);
      if (sub) {
        const sEl = document.createElement('div');
        sEl.className = 'agy-sp-hc-cell-sub';
        sEl.textContent = sub;
        cell.appendChild(sEl);
      }
      grid.appendChild(cell);
    };

    appendCell(
      t.totalTokensLabel,
      hasTokens ? spFormatTokens(tel.totalTokens, cfg.tokenUnit) : '—',
      hasTokens ? t.inOutSub(spFormatTokens(tel.inputTokens, cfg.tokenUnit), spFormatTokens(tel.outputTokens, cfg.tokenUnit)) : ''
    );
    const hasCacheHit = typeof tel.cacheHitPercent === 'number' && Number.isFinite(tel.cacheHitPercent);
    appendCell(
      t.cacheHitLabel,
      hasCacheHit ? `${(tel.cacheHitPercent as number).toFixed(1)}%` : '—',
      Number(tel.cacheReadTokens) > 0 ? t.cacheReadSub(spFormatTokens(tel.cacheReadTokens, cfg.tokenUnit)) : '',
      hasCacheHit && (tel.cacheHitPercent as number) >= 70 ? 'good' : ''
    );
    appendCell(
      t.costLabel,
      spFormatCost(tel.costUsd, cfg.currency, hasTokens),
      Number(tel.requestCount) > 0 ? t.reqSub(Number(tel.requestCount)) : ''
    );
    const hasTps = typeof tel.avgTps === 'number' && Number.isFinite(tel.avgTps) && tel.avgTps > 0;
    const ttftText = spFormatTtft(tel.avgTtftMs);
    appendCell(
      t.avgSpeedLabel,
      hasTps ? `${(tel.avgTps as number).toFixed(1)} tok/s` : '—',
      ttftText ? t.ttftSub(ttftText) : '',
      hasTps && (tel.avgTps as number) >= 80 ? 'good' : ''
    );
    card.appendChild(grid);
  } else {
    const pending = document.createElement('div');
    pending.className = 'agy-sp-hc-pending';
    pending.textContent = t.pendingTelemetry;
    card.appendChild(pending);
  }

  if (cfg.showHoverDuration) {
    const foot = document.createElement('div');
    foot.className = 'agy-sp-hc-foot';
    const durationRow = document.createElement('div');
    durationRow.className = 'agy-sp-hc-meta-row';
    const durSpan = document.createElement('span');
    durSpan.className = 'agy-sp-hc-duration-inline';
    durSpan.setAttribute('data-active', isActive ? 'true' : 'false');
    durSpan.setAttribute('data-status', session.status);
    if (session.status === 'waiting' && typeof session.pausedElapsedMs === 'number' && Number.isFinite(session.pausedElapsedMs)) {
      durSpan.textContent = `${t.pausedLabel} ${spFormatHuman(session.pausedElapsedMs, cfg.isEn)}`;
    } else if (isActive && session.activeTurnStartedAtMs) {
      durSpan.textContent = `${t.activeLabel} ${spFormatHuman(nowMs - session.activeTurnStartedAtMs, cfg.isEn)}`;
    } else if (typeof session.lastTurnDurationMs === 'number' && Number.isFinite(session.lastTurnDurationMs)) {
      durSpan.textContent = `${t.lastLabel} ${spFormatHuman(session.lastTurnDurationMs, cfg.isEn)}`;
    }

    const startClock = spFormatClock(isActive ? session.activeTurnStartedAtMs : (session.lastTurnStartedAtMs || session.updatedAtMs), nowMs);
    const rightMeta = document.createElement('span');
    const turnTag = (session.turnCount || 0) > 0 ? t.turnSummary(session.currentTurnNumber || session.turnCount || 1) : '';
    rightMeta.textContent = [turnTag, startClock ? `${isActive ? t.startedAt : t.updatedAt} ${startClock}` : ''].filter(Boolean).join(' · ');

    if (durSpan.textContent || rightMeta.textContent) {
      durationRow.appendChild(durSpan);
      durationRow.appendChild(rightMeta);
      foot.appendChild(durationRow);
    }
    if (isActive && session.currentStage) {
      const stageEl = document.createElement('div');
      stageEl.className = 'agy-sp-hc-stage';
      stageEl.textContent = session.currentStage;
      foot.appendChild(stageEl);
    }
    if (foot.children.length > 0) card.appendChild(foot);
  }

  card.setAttribute('data-open', 'true');
  card.setAttribute('aria-hidden', 'false');
  positionHoverCard(row);
  startTipSuppression(row, session.title);
}
spRt.renderHoverCard = renderHoverCard;

export function hideHoverCard(): void {
  if (spRt.hoverOpenTimer) { clearTimeout(spRt.hoverOpenTimer); spRt.hoverOpenTimer = null; }
  spRt.hoveredRow = null;
  spRt.hoveredSessionId = '';
  spRt.hoveredTitle = '';
  restoreSuppressedNativeTips();
  if (spRt.hoverCard) {
    spRt.hoverCard.setAttribute('data-open', 'false');
    spRt.hoverCard.setAttribute('aria-hidden', 'true');
  }
}
spRt.hideHoverCard = hideHoverCard;

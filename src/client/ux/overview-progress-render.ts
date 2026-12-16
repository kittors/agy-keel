export interface OvpItem {
  stepIndex: number;
  toolName: string;
  category: string;
  verb: string;
  target: string;
  detail: string;
  startedAtMs: number | null;
  durationMs: number | null;
  status: string;
}

export interface OvpRound {
  roundNumber: number;
  stepIndex: number;
  kind: string;
  parallelCount: number;
  startedAtMs: number | null;
  completedAtMs: number | null;
  durationMs: number | null;
  status: string;
  items: OvpItem[];
}

export interface OvpPlanStep {
  title: string;
  status: string;
}

export interface OvpTelemetry {
  totalTokens?: number;
  cacheHitPercent?: number | null;
  avgTps?: number | null;
  costUsd?: number | null;
}

export interface OvpData {
  conversationId: string;
  title: string;
  promptTitle: string;
  status: string;
  activityKind: string;
  userTurnCount: number;
  roundCount: number;
  toolCallCount: number;
  startedAtMs: number | null;
  pausedElapsedMs: number | null;
  durationMs: number | null;
  focusText: string;
  stageText: string;
  planSteps: OvpPlanStep[];
  backgroundTasks: number;
  subagents: number;
  rounds: OvpRound[];
  telemetry: OvpTelemetry | null;
}

export interface OvpRenderState {
  collapsed: boolean;
  expandedSteps: boolean;
  planExpanded: boolean;
  isEn: boolean;
  currency: string;
  tokenUnit: string;
  onToggleCollapse: () => void;
  onToggleExpandSteps: () => void;
  onTogglePlan: () => void;
  onJumpStep: (stepIndex: number) => void;
}

function ovpMk<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const OVP_ICONS: Record<string, string> = {
  chevron: 'M6 9l6 6 6-6',
  read: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  command: 'M4 17l6-6-6-6M12 19h8',
  subagent: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  web: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20',
  ask: 'M12 9v4M12 17h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
  think: 'M12 3a6 6 0 0 0-3 11.2V17h6v-2.8A6 6 0 0 0 12 3zM9 21h6',
  check: 'M20 6L9 17l-5-5',
  other: 'M12 6v6l4 2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z'
};

function ovpIconSvg(kind: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  for (const [k, v] of [['width', '12'], ['height', '12'], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.9'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) s.setAttribute(k, v);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', OVP_ICONS[kind] || OVP_ICONS.other);
  s.appendChild(p);
  return s;
}

export function ovpFormatClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}:${p(m)}:${p(sec % 60)}` : `${p(m)}:${p(sec % 60)}`;
}

export function ovpFormatStepDur(ms: number | null, isLive: boolean): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return isLive ? '0.0s' : '';
  if (ms < 1000 && !isLive) return ms > 0 ? `${(ms / 1000).toFixed(1)}s` : '<1s';
  const sec = ms / 1000;
  return sec < 60 ? `${sec.toFixed(1)}s` : `${Math.floor(sec / 60)}m${String(Math.floor(sec % 60)).padStart(2, '0')}s`;
}

function ovpFormatTokens(val: number, unit: string): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  const trim = (n: number, d: number) => n.toFixed(d).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
  if (unit === 'zh') return val >= 1e8 ? `${trim(val / 1e8, 2)}亿` : val >= 1e4 ? `${trim(val / 1e4, 1)}万` : String(Math.round(val));
  return val >= 1e6 ? `${trim(val / 1e6, 2)}M` : val >= 1e3 ? `${trim(val / 1e3, 1)}K` : String(Math.round(val));
}

function ovpFormatCost(usd: number | null | undefined, currency: string): string {
  if (usd == null || !Number.isFinite(Number(usd)) || Number(usd) < 0) return '';
  const isCny = currency === 'CNY';
  const v = isCny ? Number(usd) * 7.22 : Number(usd);
  const sym = isCny ? '¥' : '$';
  return `${sym}${v === 0 ? '0.00' : v < 0.01 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : v.toFixed(1)}`;
}

export function computePillDisplay(data: OvpData, nowMs: number, isEn: boolean): { tone: string; text: string; liveStartMs: number | null } {
  const st = data.status;
  if (st === 'waiting') {
    const t = data.pausedElapsedMs != null ? ` ${ovpFormatClock(data.pausedElapsedMs)}` : '';
    return { tone: 'waiting', text: `${isEn ? 'Waiting' : '待确认'}${t}`, liveStartMs: null };
  }
  if (st === 'running' || st === 'cancelling') {
    const label = st === 'cancelling'
      ? (isEn ? 'Stopping' : '停止中')
      : (data.activityKind === 'background' ? (isEn ? 'Background' : '后台中') : (isEn ? 'Running' : '执行中'));
    const elapsed = data.startedAtMs ? Math.max(0, nowMs - data.startedAtMs) : 0;
    return { tone: 'running', text: `${label} ${ovpFormatClock(elapsed)}`, liveStartMs: data.startedAtMs };
  }
  const dur = data.durationMs != null && data.durationMs > 0 ? ` ${ovpFormatClock(data.durationMs)}` : '';
  return { tone: st === 'completed' ? 'done' : 'idle', text: `${isEn ? 'Done' : '已完成'}${dur}`, liveStartMs: null };
}

export function renderOverviewProgressCard(root: HTMLElement, data: OvpData, nowMs: number, ui: OvpRenderState): void {
  const isEn = ui.isEn;
  root.dataset.collapsed = ui.collapsed ? 'true' : 'false';
  root.textContent = '';

  const hd = ovpMk('button', 'kov-hd no-focus-ring');
  hd.type = 'button';
  hd.setAttribute('aria-expanded', String(!ui.collapsed));
  hd.setAttribute('data-testid', 'keel-ovp-toggle');
  hd.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); ui.onToggleCollapse(); };

  const hdL = ovpMk('span', 'kov-hl');
  const chev = ovpMk('span', 'kov-ch');
  chev.appendChild(ovpIconSvg('chevron'));
  const title = ovpMk('span', 'kov-t', isEn ? 'Task Progress' : '任务进度');
  const countParts: string[] = [];
  if (data.roundCount > 0) countParts.push(isEn ? `${data.roundCount}r` : `${data.roundCount} 轮`);
  if (data.toolCallCount > 0) countParts.push(isEn ? `${data.toolCallCount} tools` : `${data.toolCallCount} 工具`);
  hdL.append(chev, title);
  if (countParts.length) hdL.appendChild(ovpMk('span', 'kov-cnt', countParts.join(' · ')));

  const pillInfo = computePillDisplay(data, nowMs, isEn);
  const pill = ovpMk('span', 'kov-pill');
  pill.dataset.tone = pillInfo.tone;
  pill.setAttribute('data-testid', 'keel-ovp-status-pill');
  const pillDot = ovpMk('span', 'kov-pd');
  pillDot.setAttribute('aria-hidden', 'true');
  const pillTxt = ovpMk('span', 'kov-pt', pillInfo.text);
  if (pillInfo.liveStartMs) pillTxt.dataset.liveStart = String(pillInfo.liveStartMs);
  pill.append(pillDot, pillTxt);
  hd.append(hdL, pill);
  root.appendChild(hd);

  const body = ovpMk('div', 'kov-b');
  const bodyIn = ovpMk('div', 'kov-bi');

  const focusStr = data.focusText || data.stageText || data.promptTitle;
  if (focusStr) {
    const fBox = ovpMk('div', 'kov-f');
    const fTone = (data.status === 'running' || data.status === 'cancelling') ? 'running' : (data.status === 'waiting' ? 'waiting' : 'done');
    fBox.dataset.tone = fTone;
    const fIc = ovpMk('span', 'kov-fi');
    if (fTone === 'running') fIc.appendChild(ovpMk('span', 'kov-sp'));
    else { fIc.dataset.tone = fTone; fIc.appendChild(ovpIconSvg(fTone === 'waiting' ? 'ask' : 'check')); }
    const fCol = ovpMk('div', 'kov-fc');
    const fTxt = ovpMk('div', 'kov-ft', focusStr);
    fTxt.title = focusStr;
    fCol.appendChild(fTxt);
    if (data.backgroundTasks > 0 || data.subagents > 0) {
      const badges = ovpMk('div', 'kov-bs');
      if (data.backgroundTasks > 0) { const b = ovpMk('span', 'kov-tag', isEn ? `Background ${data.backgroundTasks}` : `后台 ${data.backgroundTasks}`); b.dataset.tone = 'run'; badges.appendChild(b); }
      if (data.subagents > 0) { const s = ovpMk('span', 'kov-tag', isEn ? `Subagents ${data.subagents}` : `子代理 ${data.subagents}`); s.dataset.tone = 'run'; badges.appendChild(s); }
      fCol.appendChild(badges);
    }
    fBox.append(fIc, fCol);
    bodyIn.appendChild(fBox);
  }

  if (data.planSteps.length > 0) {
    const doneCnt = data.planSteps.filter(s => s.status === 'done' || s.status === 'skipped').length;
    const pct = Math.round((doneCnt / data.planSteps.length) * 100);
    const planWrap = ovpMk('div', 'kov-pl');
    planWrap.dataset.open = ui.planExpanded ? 'true' : 'false';
    const planHd = ovpMk('button', 'kov-ph no-focus-ring');
    planHd.type = 'button';
    planHd.setAttribute('aria-expanded', String(ui.planExpanded));
    planHd.setAttribute('data-testid', 'keel-ovp-plan-toggle');
    planHd.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); ui.onTogglePlan(); };
    const pChev = ovpMk('span', 'kov-pch');
    pChev.appendChild(ovpIconSvg('chevron'));
    const bar = ovpMk('span', 'kov-pb');
    const fill = ovpMk('span', 'kov-pf');
    fill.style.width = `${pct}%`;
    if (doneCnt >= data.planSteps.length) fill.dataset.allDone = 'true';
    bar.appendChild(fill);
    planHd.append(pChev, ovpMk('span', '', isEn ? 'Steps' : '计划步骤'), bar, ovpMk('span', 'kov-pc', `${doneCnt}/${data.planSteps.length}`));
    planWrap.appendChild(planHd);
    const pWrap = ovpMk('div', 'kov-pw');
    const pIn = ovpMk('div', 'kov-pi');
    const pList = ovpMk('div', 'kov-pl-l');
    const symMap: Record<string, string> = { done: '✓', in_progress: '●', failed: '×', skipped: '–', pending: '○' };
    for (const ps of data.planSteps) {
      const row = ovpMk('div', 'kov-pr');
      row.dataset.st = ps.status;
      row.append(ovpMk('span', 'kov-ps', symMap[ps.status] || '○'), ovpMk('span', '', ps.title));
      pList.appendChild(row);
    }
    pIn.appendChild(pList);
    pWrap.appendChild(pIn);
    planWrap.appendChild(pWrap);
    bodyIn.appendChild(planWrap);
  }

  const allRounds = data.rounds || [];
  if (allRounds.length > 0) {
    const visibleRounds = ui.expandedSteps ? allRounds : allRounds.slice(-3);
    const hiddenItemCount = ui.expandedSteps ? 0 : allRounds.slice(0, Math.max(0, allRounds.length - visibleRounds.length)).reduce((s, r) => s + Math.max(1, r.items.length), 0);
    const roundsEl = ovpMk('div', 'kov-rs');
    roundsEl.dataset.expanded = ui.expandedSteps ? 'true' : 'false';

    for (const r of visibleRounds) {
      const isRoundLive = r.status === 'running' && r.startedAtMs != null;
      const rBox = ovpMk('div', 'kov-r');
      if (isRoundLive) rBox.dataset.live = 'true';
      const rHead = ovpMk('div', 'kov-rh');
      const rL = ovpMk('span', 'kov-rhl');
      rL.append(ovpMk('span', 'kov-rd'), ovpMk('span', 'kov-rn', isEn ? `Round ${r.roundNumber}` : `第 ${r.roundNumber} 轮`));
      if (r.kind === 'parallel' && r.parallelCount > 1) { const b = ovpMk('span', 'kov-rb', isEn ? `Parallel ×${r.parallelCount}` : `并行 ×${r.parallelCount}`); b.dataset.kind = 'parallel'; rL.appendChild(b); }
      else if (r.kind === 'thinking') { const b = ovpMk('span', 'kov-rb', r.status === 'running' ? (isEn ? 'Thinking' : '思考中') : (isEn ? 'Reply' : '回复')); b.dataset.kind = 'thinking'; rL.appendChild(b); }
      else if (r.kind === 'waiting') { const b = ovpMk('span', 'kov-rb', isEn ? 'Waiting' : '等待确认'); b.dataset.kind = 'waiting'; rL.appendChild(b); }
      const rDurMs = isRoundLive ? Math.max(0, nowMs - (r.startedAtMs as number)) : r.durationMs;
      const rDur = ovpMk('span', 'kov-rdur', ovpFormatStepDur(rDurMs, isRoundLive));
      if (isRoundLive) { rDur.dataset.live = 'true'; rDur.dataset.liveStepStart = String(r.startedAtMs); }
      rHead.append(rL, rDur);
      rBox.appendChild(rHead);

      if (r.items.length > 0) {
        const itemsEl = ovpMk('div', 'kov-its');
        for (const it of r.items) {
          const btn = ovpMk('button', 'kov-s no-focus-ring');
          btn.type = 'button';
          btn.dataset.st = it.status;
          btn.dataset.cat = it.category;
          btn.title = it.detail ? `${it.verb} ${it.detail}` : `${it.verb} ${it.target}`;
          btn.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); ui.onJumpStep(it.stepIndex); };
          const stL = ovpMk('span', 'kov-sl');
          const stIc = ovpMk('span', 'kov-si');
          stIc.appendChild(ovpIconSvg(it.category));
          stL.append(stIc, ovpMk('span', 'kov-sv', it.verb), ovpMk('span', 'kov-stgt', it.target));
          const isStepLive = it.status === 'running' && it.startedAtMs != null;
          const sDurMs = isStepLive ? Math.max(0, nowMs - (it.startedAtMs as number)) : it.durationMs;
          const durText = it.status === 'error' ? (isEn ? 'Failed' : '失败') : (it.status === 'waiting' ? (isEn ? 'Wait' : '待确认') : ovpFormatStepDur(sDurMs, isStepLive));
          const stDur = ovpMk('span', 'kov-sd', durText);
          if (isStepLive) stDur.dataset.liveStepStart = String(it.startedAtMs);
          btn.append(stL, stDur);
          itemsEl.appendChild(btn);
        }
        rBox.appendChild(itemsEl);
      }
      roundsEl.appendChild(rBox);
    }
    bodyIn.appendChild(roundsEl);

    if (allRounds.length > 3) {
      const totalSteps = data.toolCallCount || allRounds.reduce((s, r) => s + Math.max(1, r.items.length), 0);
      const moreTxt = ui.expandedSteps ? (isEn ? 'Collapse steps' : '收起历史步骤') : (isEn ? `Show all ${totalSteps} steps (${hiddenItemCount} hidden)` : `展开全部 ${totalSteps} 条步骤`);
      const moreBtn = ovpMk('button', 'kov-more no-focus-ring');
      moreBtn.type = 'button';
      moreBtn.dataset.exp = ui.expandedSteps ? 'true' : 'false';
      moreBtn.setAttribute('data-testid', 'keel-ovp-more');
      const mIc = ovpMk('span', 'kov-mi');
      mIc.appendChild(ovpIconSvg('chevron'));
      moreBtn.append(ovpMk('span', '', moreTxt), mIc);
      moreBtn.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); ui.onToggleExpandSteps(); };
      bodyIn.appendChild(moreBtn);
    }
  } else {
    bodyIn.appendChild(ovpMk('div', 'kov-emp', isEn ? 'Waiting for first tool step…' : '等待本轮执行步骤…'));
  }

  const tel = data.telemetry;
  if (tel && Number(tel.totalTokens) > 0) {
    const stats = ovpMk('div', 'kov-sts');
    stats.setAttribute('data-testid', 'keel-ovp-stats');
    const addStat = (label: string, val: string, tone = ''): void => {
      if (!val) return;
      const item = ovpMk('span', 'kov-st');
      if (tone) item.dataset.tone = tone;
      item.append(ovpMk('span', '', label), ovpMk('b', '', val));
      stats.appendChild(item);
    };
    addStat('Token', ovpFormatTokens(Number(tel.totalTokens), ui.tokenUnit));
    if (typeof tel.cacheHitPercent === 'number' && Number.isFinite(tel.cacheHitPercent)) addStat(isEn ? 'Cache' : '缓存', `${tel.cacheHitPercent.toFixed(1)}%`, tel.cacheHitPercent >= 70 ? 'good' : '');
    if (typeof tel.avgTps === 'number' && Number.isFinite(tel.avgTps) && tel.avgTps > 0) addStat('', `${tel.avgTps.toFixed(0)} tok/s`);
    const costStr = ovpFormatCost(tel.costUsd, ui.currency);
    if (costStr) addStat('', costStr);
    if (stats.children.length > 0) bodyIn.appendChild(stats);
  }

  body.appendChild(bodyIn);
  root.appendChild(body);
}

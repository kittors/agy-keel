import { statSync } from 'node:fs';
import { join } from 'node:path';
import {
  createTranscriptState,
  feedChunk,
  readFileSliceUtf8,
  type TranscriptState
} from './transcript-parser.ts';

export const VALID_CONV_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{3,127}$/;
const BG_TASK_ACTIVE_WINDOW_MS = 2 * 60 * 60 * 1000;
const BG_TASK_NO_LOG_GRACE_MS = 15_000;
const BG_TASK_EMPTY_LOG_IDLE_GRACE_MS = 45_000;
const BG_TASK_IDLE_MAX_STALE_MS = 3 * 60 * 1000;
const STALE_RUNNING_FALLBACK_MS = 25 * 60 * 1000;
const SUBAGENT_NO_LOG_GRACE_MS = 15_000;
export const COMPLETED_RETENTION_MS = 15 * 60 * 1000;
const TIMER_DESC_RE = /^(?:Timer|Cron)\s*:/i;

function parseTimerDescDurationMs(desc?: string): number {
  if (!desc || !/^Timer\s*:/i.test(desc)) return 0;
  const head = desc.slice(desc.indexOf(':') + 1).split(',')[0] || '';
  let totalMs = 0;
  for (const m of head.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|s|sec|secs)\b/gi)) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    const unit = m[2].toLowerCase();
    if (unit.startsWith('h')) totalMs += val * 3600 * 1000;
    else if (unit.startsWith('m')) totalMs += val * 60 * 1000;
    else totalMs += val * 1000;
  }
  return Math.round(totalMs);
}

function getTaskLogStat(appDataDir: string, conversationId: string, taskId: string): { mtimeMs: number; size: number } | null {
  if (!appDataDir || !conversationId || !taskId) return null;
  const suffix = String(taskId).split('/').pop();
  if (!suffix || !/^[a-zA-Z0-9_-]+$/.test(suffix)) return null;
  const logPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'tasks', `${suffix}.log`);
  try {
    const st = statSync(logPath);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

function inspectSubagentTranscript(appDataDir: string, subId: string): { exists: boolean; mtimeMs: number | null; finished: boolean } {
  if (!appDataDir || !subId || !VALID_CONV_ID_RE.test(subId)) {
    return { exists: false, mtimeMs: null, finished: false };
  }
  const tPath = join(appDataDir, 'brain', subId, '.system_generated', 'logs', 'transcript.jsonl');
  try {
    const st = statSync(tPath);
    let finished = false;
    if (st.size > 0) {
      const readLen = Math.min(st.size, 4096);
      const tail = readFileSliceUtf8(tPath, st.size - readLen, readLen);
      const lines = tail.split('\n').map(l => l.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const step = JSON.parse(lines[i]) as { type?: string; status?: string; tool_calls?: unknown[] };
          if (step?.type === 'PLANNER_RESPONSE' && step.status === 'DONE' && (!Array.isArray(step.tool_calls) || step.tool_calls.length === 0)) {
            finished = true;
          }
          break;
        } catch {}
      }
    }
    return { exists: true, mtimeMs: st.mtimeMs, finished };
  } catch {
    return { exists: false, mtimeMs: null, finished: false };
  }
}

export interface FinalizeTranscriptOptions {
  fileMtimeMs?: number | null;
  nowMs?: number;
  waitingStep?: { startedAtMs?: number | null } | null;
  appDataDir?: string;
  conversationId?: string;
  apiMap?: Map<string, { state?: { runState?: string } }> | null;
  lang?: string;
}

export function finalizeTranscriptState(
  state: TranscriptState,
  {
    fileMtimeMs = null,
    nowMs = Date.now(),
    waitingStep = null,
    appDataDir = '',
    conversationId = '',
    apiMap = null,
    lang = 'zh-CN'
  }: FinalizeTranscriptOptions = {}
) {
  const turn = state.currentTurn;
  const selfApiState = conversationId ? (apiMap?.get?.(conversationId)?.state?.runState || '') : '';
  const apiIdleAndTurnDone = selfApiState === 'RUN_STATE_IDLE' && turn?.status === 'complete';
  let latestBgActivityMs = 0;

  let activeSubagentCount = 0;
  for (const [subId, meta] of state.activeSubagents.entries()) {
    const startedMs = Number(meta?.startedAtMs) || 0;
    const subApiState = apiMap?.get?.(subId)?.state?.runState || '';
    if (subApiState === 'RUN_STATE_IDLE') continue;
    if (appDataDir) {
      const info = inspectSubagentTranscript(appDataDir, subId);
      if (!info.exists) {
        if (startedMs > 0 && nowMs - startedMs > SUBAGENT_NO_LOG_GRACE_MS) continue;
      } else {
        if (info.finished) continue;
        if (info.mtimeMs !== null && nowMs - info.mtimeMs > STALE_RUNNING_FALLBACK_MS) continue;
        const refMs = Math.max(Number(info.mtimeMs) || 0, startedMs);
        if (refMs > 0 && nowMs - refMs <= BG_TASK_ACTIVE_WINDOW_MS) {
          activeSubagentCount++;
          if (refMs > latestBgActivityMs) latestBgActivityMs = refMs;
        }
        continue;
      }
    }
    if (startedMs > 0 && nowMs - startedMs <= BG_TASK_ACTIVE_WINDOW_MS) {
      activeSubagentCount++;
      if (startedMs > latestBgActivityMs) latestBgActivityMs = startedMs;
    }
  }

  let activeBgTaskCount = 0;
  for (const [taskId, meta] of state.activeBgTasks.entries()) {
    const slashIdx = taskId.indexOf('/');
    if (slashIdx > 0 && conversationId && taskId.slice(0, slashIdx) !== conversationId) continue;
    const isTimer = Boolean(meta?.desc && TIMER_DESC_RE.test(meta.desc));
    const startedMs = Number(meta?.startedAtMs) || 0;
    const heartbeatMs = Number(meta?.lastHeartbeatMs) || 0;
    if (isTimer) {
      if (apiIdleAndTurnDone && activeSubagentCount === 0) continue;
      const timerDurMs = parseTimerDescDurationMs(meta?.desc);
      if (timerDurMs > 0 && startedMs > 0 && nowMs > startedMs + timerDurMs + 15_000) continue;
    }
    const logStat = getTaskLogStat(appDataDir, conversationId, taskId);
    const logMtime = logStat ? logStat.mtimeMs : null;
    if (appDataDir && conversationId && logMtime === null) {
      const noFreshHeartbeat = !heartbeatMs || nowMs - heartbeatMs > 2 * 60 * 1000;
      if (startedMs > 0 && nowMs - startedMs > BG_TASK_NO_LOG_GRACE_MS && noFreshHeartbeat) continue;
    }
    const refMs = Math.max(Number(logMtime) || 0, heartbeatMs, startedMs);
    if (apiIdleAndTurnDone && logStat && logStat.size === 0 && refMs > 0 && nowMs - refMs > BG_TASK_EMPTY_LOG_IDLE_GRACE_MS) {
      continue;
    }
    const maxWindow = apiIdleAndTurnDone ? BG_TASK_IDLE_MAX_STALE_MS : BG_TASK_ACTIVE_WINDOW_MS;
    if (refMs > 0 && nowMs - refMs <= maxWindow) {
      activeBgTaskCount++;
      if (refMs > latestBgActivityMs) latestBgActivityMs = refMs;
    }
  }

  const effectiveUpdatedAtMs = Math.max(
    Number(fileMtimeMs) || 0,
    Number(turn?.completedAtMs) || 0,
    Number(turn?.lastActivityAtMs) || 0,
    Number(state.lastEventMs) || 0,
    latestBgActivityMs
  ) || 0;

  let pendingAskSinceMs: number | null = null;
  if (turn && state.pendingAskSteps.size > 0) {
    for (const meta of state.pendingAskSteps.values()) {
      if (meta.turnNumber === turn.turnNumber && Number.isFinite(meta.startedAtMs)) {
        if (pendingAskSinceMs === null || meta.startedAtMs < pendingAskSinceMs) pendingAskSinceMs = meta.startedAtMs;
      }
    }
  }

  const hasPendingAsk = pendingAskSinceMs !== null;
  const hasWaitingStep = Boolean(waitingStep);
  const hasBgWork = activeBgTaskCount > 0 || activeSubagentCount > 0;
  const mainRunning = Boolean(turn?.status === 'running' && effectiveUpdatedAtMs > 0 && nowMs - effectiveUpdatedAtMs <= STALE_RUNNING_FALLBACK_MS);

  let status: 'idle' | 'waiting' | 'running' | 'completed' = 'idle';
  if (hasPendingAsk || hasWaitingStep) status = 'waiting';
  else if (mainRunning || hasBgWork) status = 'running';
  else if (turn?.status === 'complete' && turn.completedAtMs && nowMs - turn.completedAtMs <= COMPLETED_RETENTION_MS) {
    status = 'completed';
  }

  const waitingSinceMs = waitingStep?.startedAtMs ?? pendingAskSinceMs ?? null;
  let elapsedMs = 0;
  if (turn && turn.startedAtMs) {
    if (status === 'waiting' && waitingSinceMs) elapsedMs = Math.max(0, waitingSinceMs - turn.startedAtMs - turn.waitingPausedMs);
    else if (status === 'running') elapsedMs = Math.max(0, nowMs - turn.startedAtMs - turn.waitingPausedMs);
    else if (turn.completedAtMs) elapsedMs = Math.max(0, turn.completedAtMs - turn.startedAtMs - turn.waitingPausedMs);
  }

  const isEn = lang === 'en-US' || lang === 'en';
  let stage = turn?.lastStage || '';
  if (status === 'waiting') {
    stage = isEn ? 'Waiting for confirmation' : '等待操作确认';
  } else if (!mainRunning && activeBgTaskCount > 0) {
    let firstDesc = '';
    for (const meta of state.activeBgTasks.values()) {
      if (meta?.desc) { firstDesc = meta.desc; break; }
    }
    stage = firstDesc
      ? (isEn ? `Running command: ${firstDesc}` : `运行命令：${firstDesc}`)
      : (isEn ? `Running command (${activeBgTaskCount})` : `运行后台命令 (${activeBgTaskCount})`);
  } else if (!mainRunning && activeSubagentCount > 0) {
    stage = isEn ? `Subagent (${activeSubagentCount})` : `等待子代理 (${activeSubagentCount})`;
  }

  return {
    status,
    inferredRunning: mainRunning || hasBgWork || hasPendingAsk,
    title: state.firstPromptTitle || turn?.promptTitle || '',
    turnCount: state.turnCount,
    model: state.lastModel || turn?.model || '',
    stage,
    assistantPreview: turn?.assistantPreview || '',
    elapsedSec: Math.floor(elapsedMs / 1000),
    elapsedMs,
    lastTurnStartedAtMs: turn?.startedAtMs ?? null,
    lastTurnCompletedAtMs: hasBgWork || hasPendingAsk ? null : (turn?.completedAtMs ?? null),
    waitingPausedMs: turn?.waitingPausedMs || 0,
    pendingAskSinceMs,
    backgroundTasks: activeBgTaskCount,
    subagents: activeSubagentCount,
    knownSubagentIds: state.knownSubagentIds,
    waitingForInput: status === 'waiting',
    lastActivityAtMs: effectiveUpdatedAtMs,
    fallbackTokens: {
      model: state.lastModel || '',
      inputTokens: state.inputTokens,
      cacheReadTokens: state.cacheReadTokens,
      outputTokens: state.outputTokens,
      requestCount: state.requestCount
    }
  };
}

export function parseTranscriptText(text: string, opts: FinalizeTranscriptOptions = {}) {
  const state = createTranscriptState();
  feedChunk(state, String(text || ''), { fallbackMs: opts.fileMtimeMs ?? opts.nowMs ?? Date.now(), lang: opts.lang || 'zh-CN', flush: true });
  return finalizeTranscriptState(state, opts);
}

const SUMMARY_SUBAGENT_MAX_STALE_MS = 30 * 60 * 1000;
const RUNNING_SUMMARY_STATUS_RE = /(?:RUNNING|CANCELLING)$/i;

export function collectActiveSubagentsByRoot(
  summaryIndex: Map<string, { id: string; parentId?: string; status?: string; updatedAtMs?: number }>,
  apiMap: Map<string, {
    parentId?: string;
    parentConversationId?: string;
    state?: { runState?: string };
    metadata?: { parentId?: string; parentConversationId?: string };
  }>,
  nowMs = Date.now()
): Map<string, number> {
  const counts = new Map<string, number>();
  const counted = new Set<string>();
  const parentOf = (id: string): string => {
    const api = apiMap.get(id);
    const p = api?.parentId || api?.parentConversationId || api?.metadata?.parentId || api?.metadata?.parentConversationId || summaryIndex.get(id)?.parentId || '';
    return String(p || '').trim();
  };
  const resolveRoot = (startParent: string): string => {
    let cur = startParent;
    const seen = new Set<string>();
    for (let depth = 0; depth < 8 && cur && !seen.has(cur); depth++) {
      seen.add(cur);
      const next = parentOf(cur);
      if (!next) break;
      cur = next;
    }
    return cur;
  };
  const addSub = (subId: string, directParent: string): void => {
    if (!subId || !directParent || counted.has(subId)) return;
    const rootId = resolveRoot(directParent);
    if (!rootId || rootId === subId || !VALID_CONV_ID_RE.test(rootId)) return;
    counted.add(subId);
    counts.set(rootId, (counts.get(rootId) || 0) + 1);
  };

  for (const [id, conv] of apiMap.entries()) {
    const rs = conv?.state?.runState || '';
    if (rs !== 'RUN_STATE_RUNNING' && rs !== 'RUN_STATE_CANCELLING') continue;
    const p = parentOf(id);
    if (p) addSub(id, p);
  }
  for (const rec of summaryIndex.values()) {
    if (!rec.parentId || counted.has(rec.id)) continue;
    const apiRs = apiMap.get(rec.id)?.state?.runState || '';
    if (apiRs === 'RUN_STATE_IDLE') continue;
    if (!RUNNING_SUMMARY_STATUS_RE.test(String(rec.status || ''))) continue;
    const updated = Number(rec.updatedAtMs) || 0;
    if (updated > 0 && nowMs - updated > SUMMARY_SUBAGENT_MAX_STALE_MS) continue;
    addSub(rec.id, rec.parentId);
  }
  return counts;
}

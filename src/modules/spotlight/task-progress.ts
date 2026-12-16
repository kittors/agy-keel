import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  cleanPrompt,
  describeToolAction,
  parseGenericTiming,
  parsePlanStepsArg,
  unwrapStr,
  type ProgressItemCategory,
  type ProgressStepStatus,
  type RawTranscriptStep,
  type TaskPlanStep
} from './task-progress-describe.ts';
import { VALID_CONV_ID_RE } from './transcript-finalize.ts';
import { parseIsoMs, readFileSliceUtf8 } from './transcript-parser.ts';
import { locateLastUserTurn } from './transcript-seek.ts';

export type { ProgressItemCategory, ProgressStepStatus, TaskPlanStep };

const MAX_READ_BYTES = 1536 * 1024;
const MAX_CACHE_ENTRIES = 16;
const MAX_ROUNDS_RETURNED = 48;
const META_TOOLS = new Set(['update_focus', 'update_steps']);

export interface TaskProgressItem {
  stepIndex: number;
  toolName: string;
  category: ProgressItemCategory;
  verb: string;
  target: string;
  detail: string;
  startedAtMs: number | null;
  durationMs: number | null;
  status: ProgressStepStatus;
}

export interface TaskProgressRound {
  roundNumber: number;
  stepIndex: number;
  kind: 'parallel' | 'tool' | 'thinking' | 'waiting';
  parallelCount: number;
  startedAtMs: number | null;
  completedAtMs: number | null;
  durationMs: number | null;
  status: ProgressStepStatus;
  items: TaskProgressItem[];
}

export interface TaskProgressSnapshot {
  ok: true;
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
  updatedAtMs: number;
  focusText: string;
  stageText: string;
  planSteps: TaskPlanStep[];
  backgroundTasks: number;
  subagents: number;
  rounds: TaskProgressRound[];
  telemetry: Record<string, unknown> | null;
}

interface ParsedTurnProgress {
  userTurnCount: number;
  promptTitle: string;
  turnStartedAtMs: number | null;
  lastStepAtMs: number | null;
  focusText: string;
  planSteps: TaskPlanStep[];
  rounds: TaskProgressRound[];
  toolCallCount: number;
  lastPlannerDoneNoTools: boolean;
}

const progressCache = new Map<string, { size: number; mtimeMs: number; lang: string; parsed: ParsedTurnProgress }>();

export function parseLastTurnProgressText(text: string, priorTurnCount: number, isEn: boolean): ParsedTurnProgress {
  const steps: RawTranscriptStep[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t) as RawTranscriptStep;
      if (obj && typeof obj === 'object') steps.push(obj);
    } catch {}
  }

  let userTurnCount = priorTurnCount;
  let promptTitle = '';
  let turnStartedAtMs: number | null = null;
  let lastStepAtMs: number | null = null;
  let focusText = '';
  let planSteps: TaskPlanStep[] = [];
  let toolCallCount = 0;
  let lastPlannerDoneNoTools = false;

  const genericByIndex = new Map<number, { createdMs: number | null; completedMs: number | null; isError: boolean; status: string }>();
  for (const s of steps) {
    if (s.type === 'GENERIC' && typeof s.step_index === 'number') {
      genericByIndex.set(s.step_index, { ...parseGenericTiming(s), status: String(s.status || '') });
    }
  }

  const rounds: TaskProgressRound[] = [];
  let prevBoundaryMs: number | null = null;

  for (const s of steps) {
    const stepMs = parseIsoMs(s.created_at);
    if (stepMs !== null) lastStepAtMs = stepMs;

    if (s.type === 'USER_INPUT') {
      const c = typeof s.content === 'string' ? s.content : '';
      if (/^Error: The stream was interrupted/i.test(c)) continue;
      userTurnCount++;
      promptTitle = cleanPrompt(c);
      turnStartedAtMs = stepMs;
      prevBoundaryMs = stepMs;
      focusText = '';
      planSteps = [];
      rounds.length = 0;
      toolCallCount = 0;
      lastPlannerDoneNoTools = false;
      continue;
    }

    if (s.type === 'GENERIC' && typeof s.step_index === 'number') {
      const endMs = genericByIndex.get(s.step_index)?.completedMs ?? stepMs;
      if (endMs !== null && (prevBoundaryMs === null || endMs > prevBoundaryMs)) prevBoundaryMs = endMs;
      continue;
    }

    if (s.type !== 'PLANNER_RESPONSE') continue;
    const calls = Array.isArray(s.tool_calls) ? s.tool_calls : [];
    const plannerIdx = typeof s.step_index === 'number' ? s.step_index : 0;
    const roundStart = prevBoundaryMs ?? stepMs;

    for (const c of calls) {
      if (c?.name === 'update_focus') {
        const f = unwrapStr(c.args?.focus);
        if (f) focusText = f.slice(0, 96);
      } else if (c?.name === 'update_steps') {
        const parsed = parsePlanStepsArg(c.args?.steps);
        if (parsed) planSteps = parsed;
      }
    }

    if (calls.length > 0) {
      lastPlannerDoneNoTools = false;
      const items: TaskProgressItem[] = [];
      let maxEndMs: number | null = stepMs;
      let anyRunning = false;
      let anyWaiting = false;
      let anyError = false;

      for (let i = 0; i < calls.length; i++) {
        const c = calls[i];
        const resIdx = plannerIdx + 1 + i;
        const gen = genericByIndex.get(resIdx);
        if (gen?.completedMs && (!maxEndMs || gen.completedMs > maxEndMs)) maxEndMs = gen.completedMs;
        if (c?.name && META_TOOLS.has(c.name)) continue;

        toolCallCount++;
        const desc = describeToolAction(c, isEn);
        const itemStart = gen?.createdMs ?? stepMs;
        let itemStatus: ProgressStepStatus = 'done';
        if (!gen) itemStatus = desc.category === 'ask' ? 'waiting' : 'running';
        else if (gen.status === 'RUNNING') itemStatus = 'running';
        else if (gen.isError) itemStatus = 'error';

        const itemDur = gen && itemStart !== null && gen.completedMs !== null
          ? Math.max(0, gen.completedMs - itemStart)
          : null;
        if (itemStatus === 'running') anyRunning = true;
        if (itemStatus === 'waiting') anyWaiting = true;
        if (itemStatus === 'error') anyError = true;

        items.push({
          stepIndex: resIdx,
          toolName: String(c?.name || ''),
          category: desc.category,
          verb: desc.verb,
          target: desc.target,
          detail: desc.detail.replace(/\s+/g, ' ').trim().slice(0, 160),
          startedAtMs: itemStart,
          durationMs: itemDur,
          status: itemStatus
        });
      }

      if (items.length > 0) {
        const roundStatus: ProgressStepStatus = anyWaiting ? 'waiting' : anyRunning ? 'running' : anyError ? 'error' : 'done';
        const roundDur = (roundStatus === 'done' || roundStatus === 'error') && roundStart !== null && maxEndMs !== null
          ? Math.max(0, maxEndMs - roundStart)
          : null;
        rounds.push({
          roundNumber: rounds.length + 1,
          stepIndex: plannerIdx,
          kind: anyWaiting ? 'waiting' : (items.length > 1 ? 'parallel' : 'tool'),
          parallelCount: items.length,
          startedAtMs: roundStart,
          completedAtMs: roundStatus === 'running' || roundStatus === 'waiting' ? null : maxEndMs,
          durationMs: roundDur,
          status: roundStatus,
          items
        });
      }
      if (maxEndMs !== null) prevBoundaryMs = maxEndMs;
      continue;
    }

    const hasReply = typeof s.content === 'string' && s.content.trim().length > 0;
    const isDone = s.status === 'DONE' || hasReply;
    lastPlannerDoneNoTools = isDone;
    if (isDone && rounds.length === 0 && stepMs !== null) {
      const dur = roundStart !== null ? Math.max(0, stepMs - roundStart) : null;
      rounds.push({
        roundNumber: 1,
        stepIndex: plannerIdx,
        kind: 'thinking',
        parallelCount: 0,
        startedAtMs: roundStart,
        completedAtMs: stepMs,
        durationMs: dur,
        status: 'done',
        items: [{
          stepIndex: plannerIdx,
          toolName: 'response',
          category: 'think',
          verb: isEn ? 'Reply' : '生成回复',
          target: cleanPrompt(s.content).slice(0, 44) || (isEn ? 'Completed' : '已完成回复'),
          detail: '',
          startedAtMs: roundStart,
          durationMs: dur,
          status: 'done'
        }]
      });
    }
    if (stepMs !== null) prevBoundaryMs = stepMs;
  }

  return {
    userTurnCount: Math.max(1, userTurnCount),
    promptTitle,
    turnStartedAtMs,
    lastStepAtMs,
    focusText,
    planSteps,
    rounds,
    toolCallCount,
    lastPlannerDoneNoTools
  };
}

export function readConversationTaskProgress({
  appDataDir,
  conversationId,
  lang = 'zh-CN',
  liveSession = null,
  telemetry = null,
  nowMs = Date.now()
}: {
  appDataDir: string;
  conversationId: string;
  lang?: string;
  liveSession?: Record<string, unknown> | null;
  telemetry?: Record<string, unknown> | null;
  nowMs?: number;
}): TaskProgressSnapshot | null {
  if (!conversationId || !VALID_CONV_ID_RE.test(conversationId)) return null;
  const isEn = lang === 'en-US' || lang === 'en';
  const filePath = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');

  let parsed: ParsedTurnProgress | null = null;
  let fileMtimeMs = 0;

  if (existsSync(filePath)) {
    try {
      const st = statSync(filePath);
      fileMtimeMs = st.mtimeMs;
      const cacheKey = `${conversationId}|${isEn ? 'en' : 'zh'}`;
      const hit = progressCache.get(cacheKey);
      if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
        parsed = hit.parsed;
      } else {
        const located = locateLastUserTurn(filePath, st.size);
        const startOffset = st.size - located.lastTurnOffset > MAX_READ_BYTES
          ? Math.max(located.lastTurnOffset, st.size - MAX_READ_BYTES)
          : located.lastTurnOffset;
        let text = readFileSliceUtf8(filePath, startOffset, st.size - startOffset);
        if (startOffset > located.lastTurnOffset) {
          const nl = text.indexOf('\n');
          if (nl >= 0) text = text.slice(nl + 1);
        }
        parsed = parseLastTurnProgressText(text, located.priorTurnCount, isEn);
        progressCache.delete(cacheKey);
        progressCache.set(cacheKey, { size: st.size, mtimeMs: st.mtimeMs, lang: isEn ? 'en' : 'zh', parsed });
        while (progressCache.size > MAX_CACHE_ENTRIES) {
          const oldest = progressCache.keys().next().value;
          if (oldest !== undefined) progressCache.delete(oldest);
        }
      }
    } catch {}
  }

  const status = String(liveSession?.status || (parsed && !parsed.lastPlannerDoneNoTools ? 'running' : 'idle'));
  const isLiveActive = status === 'running' || status === 'waiting' || status === 'cancelling';
  const activityKind = String(liveSession?.activityKind || (status === 'running' ? 'main' : status === 'waiting' ? 'waiting' : 'idle'));
  const rounds = parsed ? parsed.rounds.map(r => {
    const items = r.items.map(it => (!isLiveActive && it.status === 'running' ? { ...it, status: 'done' as const } : { ...it }));
    const rStatus = !isLiveActive && r.status === 'running' ? 'done' as const : r.status;
    return { ...r, status: rStatus, items };
  }) : [];

  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const isLiveThinking = status === 'running'
    && activityKind !== 'background'
    && (!lastRound || (lastRound.status !== 'running' && lastRound.status !== 'waiting'));

  if (isLiveThinking) {
    const thinkStart = lastRound?.completedAtMs ?? parsed?.lastStepAtMs ?? (Number(liveSession?.activeTurnStartedAtMs) || nowMs);
    rounds.push({
      roundNumber: rounds.length + 1,
      stepIndex: (lastRound?.stepIndex || 0) + 1,
      kind: 'thinking',
      parallelCount: 0,
      startedAtMs: thinkStart,
      completedAtMs: null,
      durationMs: Math.max(0, nowMs - thinkStart),
      status: 'running',
      items: []
    });
  }

  const trimmedRounds = rounds.length > MAX_ROUNDS_RETURNED ? rounds.slice(-MAX_ROUNDS_RETURNED) : rounds;
  const activePlanTitle = parsed?.planSteps.find(s => s.status === 'in_progress')?.title || '';
  const focusText = parsed?.focusText || activePlanTitle || parsed?.promptTitle || String(liveSession?.currentStage || liveSession?.stage || '');
  const startedAtMs = typeof liveSession?.activeTurnStartedAtMs === 'number'
    ? liveSession.activeTurnStartedAtMs
    : (parsed?.turnStartedAtMs ?? (typeof liveSession?.lastTurnStartedAtMs === 'number' ? liveSession.lastTurnStartedAtMs : null));
  const pausedElapsedMs = typeof liveSession?.pausedElapsedMs === 'number' ? liveSession.pausedElapsedMs : null;
  const durationMs = typeof liveSession?.lastTurnDurationMs === 'number'
    ? liveSession.lastTurnDurationMs
    : (startedAtMs && parsed?.lastStepAtMs && parsed.lastStepAtMs >= startedAtMs ? parsed.lastStepAtMs - startedAtMs : null);

  return {
    ok: true,
    conversationId,
    title: String(liveSession?.title || parsed?.promptTitle || conversationId.slice(0, 12)),
    promptTitle: parsed?.promptTitle || '',
    status,
    activityKind,
    userTurnCount: Math.max(Number(liveSession?.turnCount || 0), parsed?.userTurnCount || 0),
    roundCount: rounds.length,
    toolCallCount: parsed?.toolCallCount || 0,
    startedAtMs,
    pausedElapsedMs,
    durationMs,
    updatedAtMs: Math.max(fileMtimeMs, Number(liveSession?.updatedAtMs || 0)),
    focusText,
    stageText: String(liveSession?.currentStage || liveSession?.stage || ''),
    planSteps: parsed?.planSteps || [],
    backgroundTasks: Number(liveSession?.backgroundTasks || 0),
    subagents: Number(liveSession?.subagents || 0),
    rounds: trimmedRounds,
    telemetry: telemetry || (liveSession?.telemetry as Record<string, unknown> | null) || null
  };
}

import { closeSync, openSync, readSync } from 'node:fs';

const CHUNK_READ_SIZE = 64 * 1024;
const SHARED_READ_BUF = Buffer.allocUnsafe(CHUNK_READ_SIZE);

const BG_TASK_START_RE = /(?:Background task started with ID|background task with task id):\s*["']?([^\s.,;)"']+)["']?/i;
const BG_TASK_DESC_RE = /Task Description:\s*([^\r\n]+)/i;
const BG_TASK_STATUS_RUN_RE = /Task:\s*([^\s.,;)"']+)\s*\r?\nStatus:\s*RUNNING\b/i;
const BG_TASK_STATUS_END_RE = /Task:\s*([^\s.,;)"']+)\s*\r?\nStatus:\s*(?:DONE|COMPLETED|FAILED|CANCELLED|CANCELED|KILLED|EXITED|STOPPED)\b/i;
const BG_TASK_END_RE = /(?:Background task|Task(?:\s+id)?|Command)\s+["']?([^\s.,;)"']+)["']?\s+(?:completed|finished|exited|failed|was canceled|cancelled|terminated|stopped)/gi;
const BG_STILL_RUNNING_RE = /(?:Background command|Task(?:\s+id)?[^\r\n]*)\s+is still running/i;
const SUBAGENT_START_RE = /conversationId["':=\s]+([a-zA-Z0-9_-]{8,64})/i;
const SUBAGENT_END_RE = /Subagent\s+([a-zA-Z0-9_-]{8,64})\s+(?:completed|finished|failed|stopped)/i;
const SUBAGENT_ERROR_ID_RE = /subagent[=\s:]+([a-zA-Z0-9_-]{8,64})/gi;
const SYSTEM_SENDER_RE = /sender=([^\s,\]]+)/gi;
const SERVER_RESTART_STOP_RE = /language_server restarted|all background tasks were terminated/i;

export interface TurnState {
  turnNumber: number;
  promptTitle: string;
  startedAtMs: number;
  completedAtMs: number | null;
  lastActivityAtMs: number;
  waitingPausedMs: number;
  toolCalls: number;
  lastStage: string;
  assistantPreview: string;
  model: string;
  status: 'running' | 'complete';
}

export interface TranscriptState {
  firstPromptTitle: string;
  turnCount: number;
  completedDurationSumMs: number;
  currentTurn: TurnState | null;
  lastModel: string;
  lastEventMs: number | null;
  remainder: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  requestCount: number;
  daemonStepIndices: Set<number>;
  subagentCallStepIndices: Set<number>;
  pendingAskSteps: Map<number, { startedAtMs: number; turnNumber: number }>;
  activeBgTasks: Map<string, { startedAtMs: number; lastHeartbeatMs?: number; turnNumber: number; desc?: string }>;
  activeSubagents: Map<string, { startedAtMs: number; turnNumber: number }>;
}

export function parseIsoMs(raw: unknown): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function extractPromptText(content: unknown): string {
  return String(content || '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAssistantText(content: unknown): string {
  return String(content || '').replace(/\s+/g, ' ').trim();
}

function describeToolCall(call: { name?: string } | undefined, lang = 'zh-CN'): string {
  const name = String(call?.name || '');
  const isEn = lang === 'en-US' || lang === 'en';
  if (/read_file|read_slices|quick_outline/.test(name)) return isEn ? 'Reading files' : '正在读取代码';
  if (/edit_file|write_file|apply_edits/.test(name)) return isEn ? 'Editing code' : '正在编写修改';
  if (/run_command|run_checks/.test(name)) return isEn ? 'Running command' : '正在执行命令';
  if (/search|grep|find/.test(name)) return isEn ? 'Searching codebase' : '正在检索工程';
  if (/browser|invoke_subagent/.test(name)) return isEn ? 'Running subagent' : '子代理协同中';
  return isEn ? `Using ${name || 'tool'}` : `正在调用 ${name || '工具'}`;
}

function isDaemonToolArg(call: { name?: string; args?: Record<string, unknown> } | undefined): boolean {
  const raw = call?.args?.IsDaemon;
  if (raw === true) return true;
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'true') return true;
  return Boolean(call?.name === 'schedule' && call?.args?.CronExpression);
}

export function createTranscriptState(): TranscriptState {
  return {
    firstPromptTitle: '',
    turnCount: 0,
    completedDurationSumMs: 0,
    currentTurn: null,
    lastModel: '',
    lastEventMs: null,
    remainder: '',
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    requestCount: 0,
    daemonStepIndices: new Set(),
    subagentCallStepIndices: new Set(),
    pendingAskSteps: new Map(),
    activeBgTasks: new Map(),
    activeSubagents: new Map()
  };
}

function pruneOldIndices(set: Set<number>, currentStepIndex: number): void {
  if (!Number.isInteger(currentStepIndex) || set.size <= 32) return;
  const threshold = currentStepIndex - 128;
  for (const idx of set) {
    if (idx < threshold) set.delete(idx);
  }
}

interface RawStep {
  type?: string;
  status?: string;
  step_index?: number;
  created_at?: string;
  content?: unknown;
  model?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  output_tokens?: number;
  tool_calls?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

function trackBackgroundLifecycle(
  state: TranscriptState,
  step: RawStep,
  stepCreatedMs: number | null,
  fallbackMs: number,
  turnNumber: number
): void {
  const content = typeof step.content === 'string' ? step.content : '';
  if (!content) return;

  if (step.type === 'SYSTEM_MESSAGE' && SERVER_RESTART_STOP_RE.test(content)) {
    state.activeBgTasks.clear();
    state.activeSubagents.clear();
    return;
  }

  const stepIdx = typeof step.step_index === 'number' ? step.step_index : -1;
  if (step.type === 'GENERIC' && (step.status === 'RUNNING' || step.status === 'DONE')) {
    if (state.daemonStepIndices.has(stepIdx)) {
      state.daemonStepIndices.delete(stepIdx);
    } else {
      const m = content.match(BG_TASK_START_RE);
      if (m?.[1]) {
        const desc = (content.match(BG_TASK_DESC_RE)?.[1] || '').trim().slice(0, 80);
        state.activeBgTasks.set(m[1].trim(), { startedAtMs: stepCreatedMs ?? fallbackMs, turnNumber, desc });
      }
      const stRun = content.match(BG_TASK_STATUS_RUN_RE);
      if (stRun?.[1]) {
        const tid = stRun[1].trim();
        const prev = state.activeBgTasks.get(tid);
        if (prev) state.activeBgTasks.set(tid, { ...prev, lastHeartbeatMs: stepCreatedMs ?? fallbackMs });
        else state.activeBgTasks.set(tid, { startedAtMs: stepCreatedMs ?? fallbackMs, lastHeartbeatMs: stepCreatedMs ?? fallbackMs, turnNumber });
      }
      const stEnd = content.match(BG_TASK_STATUS_END_RE);
      if (stEnd?.[1]) {
        const tid = stEnd[1].trim();
        state.activeBgTasks.delete(tid);
        for (const k of [...state.activeBgTasks.keys()]) {
          if (k === tid || k.endsWith(`/${tid}`)) state.activeBgTasks.delete(k);
        }
      }
    }
  }

  if (step.type === 'GENERIC' && state.subagentCallStepIndices.has(stepIdx)) {
    state.subagentCallStepIndices.delete(stepIdx);
    const m = content.match(SUBAGENT_START_RE);
    if (m?.[1]) state.activeSubagents.set(m[1].trim(), { startedAtMs: stepCreatedMs ?? fallbackMs, turnNumber });
  }

  if (step.type === 'SYSTEM_MESSAGE' || (step.type === 'GENERIC' && /was canceled|cancelled/i.test(content))) {
    BG_TASK_END_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BG_TASK_END_RE.exec(content)) !== null) {
      if (m[1]) state.activeBgTasks.delete(m[1].trim());
    }
  }

  if (step.type === 'SYSTEM_MESSAGE') {
    const isStillRunning = BG_STILL_RUNNING_RE.test(content);
    SYSTEM_SENDER_RE.lastIndex = 0;
    let sm: RegExpExecArray | null;
    while ((sm = SYSTEM_SENDER_RE.exec(content)) !== null) {
      const sender = sm[1]?.trim();
      if (!sender) continue;
      if (state.activeBgTasks.has(sender)) {
        if (isStillRunning) {
          const prev = state.activeBgTasks.get(sender)!;
          state.activeBgTasks.set(sender, { ...prev, lastHeartbeatMs: stepCreatedMs ?? fallbackMs });
        } else {
          state.activeBgTasks.delete(sender);
        }
      }
      if (state.activeSubagents.has(sender)) state.activeSubagents.delete(sender);
    }
    SUBAGENT_ERROR_ID_RE.lastIndex = 0;
    let em: RegExpExecArray | null;
    while ((em = SUBAGENT_ERROR_ID_RE.exec(content)) !== null) {
      if (em[1]) state.activeSubagents.delete(em[1].trim());
    }
    const subEnd = content.match(SUBAGENT_END_RE);
    if (subEnd?.[1]) state.activeSubagents.delete(subEnd[1].trim());
  }
}

function applyStep(state: TranscriptState, step: RawStep, { fallbackMs, lang }: { fallbackMs: number; lang: string }): void {
  const stepCreatedMs = parseIsoMs(step.created_at);
  if (stepCreatedMs !== null && (state.lastEventMs === null || stepCreatedMs > state.lastEventMs)) {
    state.lastEventMs = stepCreatedMs;
  }
  const stepIdx = typeof step.step_index === 'number' && Number.isInteger(step.step_index) ? step.step_index : null;
  if (stepIdx !== null) {
    pruneOldIndices(state.daemonStepIndices, stepIdx);
    pruneOldIndices(state.subagentCallStepIndices, stepIdx);
  }

  const turn = state.currentTurn;
  trackBackgroundLifecycle(state, step, stepCreatedMs, fallbackMs, turn?.turnNumber || 0);

  if (step.type === 'USER_INPUT') {
    const content = typeof step.content === 'string' ? step.content : '';
    if (/^Error: The stream was interrupted/i.test(content)) return;
    if (turn && turn.status === 'running') {
      turn.status = 'complete';
      turn.completedAtMs = turn.lastActivityAtMs || stepCreatedMs || turn.startedAtMs;
      if (turn.completedAtMs >= turn.startedAtMs) {
        state.completedDurationSumMs += Math.max(0, turn.completedAtMs - turn.startedAtMs - turn.waitingPausedMs);
      }
    }
    const prompt = extractPromptText(content).slice(0, 120);
    if (state.turnCount === 0) state.firstPromptTitle = prompt;
    state.turnCount++;
    const startedAtMs = stepCreatedMs ?? fallbackMs;
    state.currentTurn = {
      turnNumber: state.turnCount,
      promptTitle: prompt,
      startedAtMs,
      completedAtMs: null,
      lastActivityAtMs: startedAtMs,
      waitingPausedMs: 0,
      toolCalls: 0,
      lastStage: lang === 'en-US' ? 'Thinking' : '正在思考与规划',
      assistantPreview: '',
      model: state.lastModel,
      status: 'running'
    };
    state.pendingAskSteps.clear();
    return;
  }

  if (!turn) return;
  if (stepCreatedMs !== null && stepCreatedMs > (turn.lastActivityAtMs || 0)) turn.lastActivityAtMs = stepCreatedMs;

  if (step.type === 'GENERIC' && stepIdx !== null && state.pendingAskSteps.has(stepIdx)) {
    const ask = state.pendingAskSteps.get(stepIdx);
    state.pendingAskSteps.delete(stepIdx);
    if (stepCreatedMs !== null && ask && stepCreatedMs > ask.startedAtMs) {
      turn.waitingPausedMs += (stepCreatedMs - ask.startedAtMs);
    }
  }

  if (step.type === 'PLANNER_RESPONSE') {
    if (typeof step.model === 'string' && step.model.trim()) {
      state.lastModel = step.model.trim();
      turn.model = state.lastModel;
    }
    const inTok = Number(step.input_tokens) || 0;
    const cacheTok = Number(step.cache_read_tokens) || 0;
    const outTok = Number(step.output_tokens) || 0;
    if (inTok > 0) state.inputTokens += inTok;
    if (cacheTok > 0) state.cacheReadTokens += cacheTok;
    if (outTok > 0) state.outputTokens += outTok;
    if (inTok > 0 || cacheTok > 0 || outTok > 0) state.requestCount++;

    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    const preview = cleanAssistantText(step.content);
    if (preview) turn.assistantPreview = preview.slice(0, 200);

    if (calls.length > 0) {
      if (stepIdx !== null) {
        for (let i = 0; i < calls.length; i++) {
          const call = calls[i];
          const resIdx = stepIdx + 1 + i;
          if (isDaemonToolArg(call)) state.daemonStepIndices.add(resIdx);
          if (call?.name === 'invoke_subagent') state.subagentCallStepIndices.add(resIdx);
          if (call?.name === 'ask_question') {
            state.pendingAskSteps.set(resIdx, { startedAtMs: stepCreatedMs ?? fallbackMs, turnNumber: turn.turnNumber });
          }
          if (call?.name === 'manage_task' && call?.args?.Action === 'kill' && typeof call?.args?.TaskId === 'string') {
            const killId = call.args.TaskId.trim();
            if (killId) {
              state.activeBgTasks.delete(killId);
              for (const k of [...state.activeBgTasks.keys()]) {
                if (k === killId || k.endsWith(`/${killId}`)) state.activeBgTasks.delete(k);
              }
            }
          }
          if (call?.name === 'manage_subagents') {
            if (call?.args?.Action === 'kill_all') state.activeSubagents.clear();
            else if (call?.args?.Action === 'kill' && Array.isArray(call?.args?.ConversationIds)) {
              for (const sid of call.args.ConversationIds) {
                if (typeof sid === 'string' && sid.trim()) state.activeSubagents.delete(sid.trim());
              }
            }
          }
        }
      }
      turn.toolCalls += calls.length;
      turn.lastStage = calls.some(c => c?.name === 'ask_question')
        ? (lang === 'en-US' ? 'Waiting for reply' : '等待用户输入回答')
        : describeToolCall(calls[calls.length - 1], lang);
      turn.status = 'running';
      turn.completedAtMs = null;
      return;
    }

    if (step.status === 'DONE' || (!calls.length && preview)) {
      turn.status = 'complete';
      turn.completedAtMs = stepCreatedMs ?? fallbackMs;
    }
  }
}

export function feedChunk(
  state: TranscriptState,
  chunk: string,
  { fallbackMs, lang, flush = false }: { fallbackMs: number; lang: string; flush?: boolean }
): void {
  const combined = state.remainder + chunk;
  const lines = combined.split(/\r?\n/);
  state.remainder = flush ? '' : (lines.pop() ?? '');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const step = JSON.parse(trimmed) as RawStep;
      if (step && typeof step === 'object') applyStep(state, step, { fallbackMs, lang });
    } catch {}
  }
}

export function readFileSliceUtf8(filePath: string, offset: number, length: number): string {
  if (length <= 0) return '';
  const fd = openSync(filePath, 'r');
  try {
    const buf = length <= CHUNK_READ_SIZE ? SHARED_READ_BUF : Buffer.allocUnsafe(length);
    let total = 0;
    while (total < length) {
      const n = readSync(fd, buf, total, length - total, offset + total);
      if (n <= 0) break;
      total += n;
    }
    return buf.subarray(0, total).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export function feedFileRange(
  state: TranscriptState,
  filePath: string,
  startOffset: number,
  byteLength: number,
  opts: { fallbackMs: number; lang: string }
): void {
  let cursor = startOffset;
  let remaining = byteLength;
  while (remaining > 0) {
    const size = Math.min(remaining, CHUNK_READ_SIZE);
    const chunk = readFileSliceUtf8(filePath, cursor, size);
    if (!chunk) break;
    feedChunk(state, chunk, opts);
    cursor += size;
    remaining -= size;
  }
}

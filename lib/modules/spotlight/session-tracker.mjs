import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.mjs';
import { requestLocalJson } from '../../core/http-client.mjs';
import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';

const CHUNK_READ_SIZE = 64 * 1024;
const SHARED_READ_BUF = Buffer.allocUnsafe(CHUNK_READ_SIZE);
const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{3,127}$/;

const BG_TASK_ACTIVE_WINDOW_MS = 2 * 60 * 60 * 1000;
const STALE_RUNNING_FALLBACK_MS = 25 * 60 * 1000;
const SUBAGENT_NO_LOG_GRACE_MS = 15_000;
const COMPLETED_RETENTION_MS = 15 * 60 * 1000;
const API_STICKY_CACHE_MS = 30_000;
const API_BACKOFF_BASE_MS = 4000;
const API_BACKOFF_MAX_MS = 30_000;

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

function parseIsoMs(raw) {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function extractPromptText(content) {
  return String(content || '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAssistantText(content) {
  return String(content || '').replace(/\s+/g, ' ').trim();
}

function describeToolCall(call, lang = 'zh-CN') {
  const name = String(call?.name || '');
  const isEn = lang === 'en-US' || lang === 'en';
  if (/read_file|read_slices|quick_outline/.test(name)) return isEn ? 'Reading files' : '正在读取代码';
  if (/edit_file|write_file|apply_edits/.test(name)) return isEn ? 'Editing code' : '正在编写修改';
  if (/run_command|run_checks/.test(name)) return isEn ? 'Running command' : '正在执行命令';
  if (/search|grep|find/.test(name)) return isEn ? 'Searching codebase' : '正在检索工程';
  if (/browser|invoke_subagent/.test(name)) return isEn ? 'Running subagent' : '子代理协同中';
  return isEn ? `Using ${name || 'tool'}` : `正在调用 ${name || '工具'}`;
}

function isDaemonToolArg(call) {
  const raw = call?.args?.IsDaemon;
  if (raw === true) return true;
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'true') return true;
  if (call?.name === 'schedule' && call?.args?.CronExpression) return true;
  return false;
}

function createTranscriptState() {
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

function pruneOldIndices(set, currentStepIndex) {
  if (!Number.isInteger(currentStepIndex) || set.size <= 32) return;
  const threshold = currentStepIndex - 128;
  for (const idx of set) {
    if (idx < threshold) set.delete(idx);
  }
}

function trackBackgroundLifecycle(state, step, stepCreatedMs, fallbackMs, turnNumber) {
  const content = typeof step.content === 'string' ? step.content : '';
  if (!content) return;

  if (step.type === 'SYSTEM_MESSAGE' && SERVER_RESTART_STOP_RE.test(content)) {
    state.activeBgTasks.clear();
    state.activeSubagents.clear();
    return;
  }

  if (step.type === 'GENERIC' && (step.status === 'RUNNING' || step.status === 'DONE')) {
    if (state.daemonStepIndices.has(step.step_index)) {
      state.daemonStepIndices.delete(step.step_index);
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
          if (k === tid || k.endsWith('/' + tid)) state.activeBgTasks.delete(k);
        }
      }
    }
  }

  if (step.type === 'GENERIC' && state.subagentCallStepIndices.has(step.step_index)) {
    state.subagentCallStepIndices.delete(step.step_index);
    const m = content.match(SUBAGENT_START_RE);
    if (m?.[1]) {
      state.activeSubagents.set(m[1].trim(), { startedAtMs: stepCreatedMs ?? fallbackMs, turnNumber });
    }
  }

  if (step.type === 'SYSTEM_MESSAGE' || (step.type === 'GENERIC' && /was canceled|cancelled/i.test(content))) {
    BG_TASK_END_RE.lastIndex = 0;
    let m;
    while ((m = BG_TASK_END_RE.exec(content)) !== null) {
      if (m[1]) state.activeBgTasks.delete(m[1].trim());
    }
  }

  if (step.type === 'SYSTEM_MESSAGE') {
    const isStillRunning = BG_STILL_RUNNING_RE.test(content);
    SYSTEM_SENDER_RE.lastIndex = 0;
    let sm;
    while ((sm = SYSTEM_SENDER_RE.exec(content)) !== null) {
      const sender = sm[1]?.trim();
      if (!sender) continue;
      if (state.activeBgTasks.has(sender)) {
        if (isStillRunning) {
          const prev = state.activeBgTasks.get(sender);
          state.activeBgTasks.set(sender, { ...prev, lastHeartbeatMs: stepCreatedMs ?? fallbackMs });
        } else {
          state.activeBgTasks.delete(sender);
        }
      }
      if (state.activeSubagents.has(sender)) state.activeSubagents.delete(sender);
    }
    SUBAGENT_ERROR_ID_RE.lastIndex = 0;
    let em;
    while ((em = SUBAGENT_ERROR_ID_RE.exec(content)) !== null) {
      if (em[1]) state.activeSubagents.delete(em[1].trim());
    }
    const subEnd = content.match(SUBAGENT_END_RE);
    if (subEnd?.[1]) state.activeSubagents.delete(subEnd[1].trim());
  }
}

function applyStep(state, step, { fallbackMs, lang }) {
  const stepCreatedMs = parseIsoMs(step.created_at);
  if (stepCreatedMs !== null && (state.lastEventMs === null || stepCreatedMs > state.lastEventMs)) {
    state.lastEventMs = stepCreatedMs;
  }
  if (Number.isInteger(step.step_index)) {
    pruneOldIndices(state.daemonStepIndices, step.step_index);
    pruneOldIndices(state.subagentCallStepIndices, step.step_index);
  }

  let turn = state.currentTurn;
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
  if (stepCreatedMs !== null && stepCreatedMs > (turn.lastActivityAtMs || 0)) {
    turn.lastActivityAtMs = stepCreatedMs;
  }

  if (step.type === 'GENERIC' && Number.isInteger(step.step_index) && state.pendingAskSteps.has(step.step_index)) {
    const ask = state.pendingAskSteps.get(step.step_index);
    state.pendingAskSteps.delete(step.step_index);
    if (stepCreatedMs !== null && ask?.startedAtMs !== null && stepCreatedMs > ask.startedAtMs) {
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
      if (Number.isInteger(step.step_index)) {
        for (let i = 0; i < calls.length; i++) {
          const call = calls[i];
          const resIdx = step.step_index + 1 + i;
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
                if (k === killId || k.endsWith('/' + killId)) state.activeBgTasks.delete(k);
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

function feedChunk(state, chunk, { fallbackMs, lang, flush = false }) {
  const combined = state.remainder + chunk;
  const lines = combined.split(/\r?\n/);
  state.remainder = flush ? '' : (lines.pop() ?? '');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const step = JSON.parse(trimmed);
      if (step && typeof step === 'object') applyStep(state, step, { fallbackMs, lang });
    } catch {}
  }
}

function readFileSliceUtf8(filePath, offset, length) {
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

function feedFileRange(state, filePath, startOffset, byteLength, opts) {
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

function getTaskLogMtimeMs(appDataDir, conversationId, taskId) {
  if (!appDataDir || !conversationId || !taskId) return null;
  const suffix = String(taskId).split('/').pop();
  if (!suffix || !/^[a-zA-Z0-9_-]+$/.test(suffix)) return null;
  const logPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'tasks', `${suffix}.log`);
  try { return statSync(logPath).mtimeMs; }
  catch { return null; }
}

function inspectSubagentTranscript(appDataDir, subId) {
  if (!appDataDir || !subId || !VALID_ID_RE.test(subId)) {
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
          const step = JSON.parse(lines[i]);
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

export function finalizeTranscriptState(state, {
  fileMtimeMs = null,
  nowMs = Date.now(),
  waitingStep = null,
  appDataDir = '',
  conversationId = '',
  apiMap = null,
  lang = 'zh-CN'
} = {}) {
  const turn = state.currentTurn;
  let activeBgTaskCount = 0;
  let latestBgActivityMs = 0;
  for (const [taskId, meta] of state.activeBgTasks.entries()) {
    const logMtime = getTaskLogMtimeMs(appDataDir, conversationId, taskId);
    const refMs = Math.max(Number(logMtime) || 0, Number(meta?.lastHeartbeatMs) || 0, Number(meta?.startedAtMs) || 0);
    if (refMs > 0 && nowMs - refMs <= BG_TASK_ACTIVE_WINDOW_MS) {
      activeBgTaskCount++;
      if (refMs > latestBgActivityMs) latestBgActivityMs = refMs;
    }
  }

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

  const effectiveUpdatedAtMs = Math.max(
    Number(fileMtimeMs) || 0,
    Number(turn?.completedAtMs) || 0,
    Number(turn?.lastActivityAtMs) || 0,
    Number(state.lastEventMs) || 0,
    latestBgActivityMs
  ) || 0;

  let pendingAskSinceMs = null;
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

  let status = 'idle';
  if (hasPendingAsk || hasWaitingStep) {
    status = 'waiting';
  } else if (mainRunning || hasBgWork) {
    status = 'running';
  } else if (turn?.status === 'complete' && turn.completedAtMs && nowMs - turn.completedAtMs <= COMPLETED_RETENTION_MS) {
    status = 'completed';
  }

  const waitingSinceMs = waitingStep?.startedAtMs ?? pendingAskSinceMs ?? null;
  let elapsedMs = 0;
  if (turn && turn.startedAtMs) {
    if (status === 'waiting' && waitingSinceMs) {
      elapsedMs = Math.max(0, waitingSinceMs - turn.startedAtMs - turn.waitingPausedMs);
    } else if (status === 'running') {
      elapsedMs = Math.max(0, nowMs - turn.startedAtMs - turn.waitingPausedMs);
    } else if (turn.completedAtMs) {
      elapsedMs = Math.max(0, turn.completedAtMs - turn.startedAtMs - turn.waitingPausedMs);
    }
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

export function parseTranscriptText(text, opts = {}) {
  const state = createTranscriptState();
  feedChunk(state, String(text || ''), { fallbackMs: opts.fileMtimeMs ?? opts.nowMs ?? Date.now(), lang: opts.lang || 'zh-CN', flush: true });
  return finalizeTranscriptState(state, opts);
}

export async function fetchOfficialConversations({
  lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '',
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '',
  pageSize = 50,
  timeoutMs = 3500
} = {}) {
  if (!lsAddress || !csrfToken) return { available: false, conversations: [] };
  const url = `http://${lsAddress}/product.v1.ConversationService/ListConversations`;
  const res = await requestLocalJson({
    url,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': csrfToken
    },
    body: JSON.stringify({ pageSize, includeArchived: false }),
    timeoutMs
  });
  if (!res.ok) return { available: false, conversations: [] };
  const list = Array.isArray(res.data?.conversations) ? res.data.conversations : [];
  return { available: true, conversations: list };
}

export function createSessionTracker({
  appDataDir = ANTIGRAVITY_DIR,
  telemetryStore = null,
  maxSessions = 50
} = {}) {
  const transcriptCache = new Map();
  const prevActiveSessions = new Map();
  const completedRecords = new Map();
  const priorityTelemetryIds = new Set();
  let lastGoodApi = { fetchedAtMs: 0, conversations: [], hadActive: false };
  let apiFetchState = { consecutiveFailures: 0, nextRetryMs: 0 };

  function getTranscriptPath(id) {
    return join(appDataDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
  }

  function scanRecentBrainIds(limit = maxSessions) {
    const brainDir = join(appDataDir, 'brain');
    if (!existsSync(brainDir)) return [];
    const list = [];
    try {
      for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
        const tp = getTranscriptPath(entry.name);
        if (!existsSync(tp)) continue;
        try {
          const st = statSync(tp);
          list.push({ id: entry.name, mtimeMs: st.mtimeMs });
        } catch {}
      }
    } catch {}
    list.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return list.slice(0, limit);
  }

  function readIncremental(id, nowMs, lang, apiMap) {
    const filePath = getTranscriptPath(id);
    if (!existsSync(filePath)) return null;
    let st;
    try { st = statSync(filePath); } catch { return null; }

    let entry = transcriptCache.get(id);
    const isColdLarge = st.size > 512 * 1024 && (nowMs - st.mtimeMs) > 30 * 60_000;
    if (!entry || st.size < entry.byteOffset) {
      const state = createTranscriptState();
      if (isColdLarge) {
        const startOffset = Math.max(0, st.size - 128 * 1024);
        feedFileRange(state, filePath, startOffset, st.size - startOffset, { fallbackMs: st.mtimeMs, lang });
      } else {
        feedFileRange(state, filePath, 0, st.size, { fallbackMs: st.mtimeMs, lang });
      }
      entry = { state, byteOffset: st.size, mtimeMs: st.mtimeMs };
    } else if (st.size > entry.byteOffset) {
      feedFileRange(entry.state, filePath, entry.byteOffset, st.size - entry.byteOffset, { fallbackMs: st.mtimeMs, lang });
      entry.byteOffset = st.size;
      entry.mtimeMs = st.mtimeMs;
    }

    transcriptCache.delete(id);
    transcriptCache.set(id, entry);
    while (transcriptCache.size > maxSessions + 16) {
      transcriptCache.delete(transcriptCache.keys().next().value);
    }

    return finalizeTranscriptState(entry.state, {
      fileMtimeMs: st.mtimeMs,
      nowMs,
      appDataDir,
      conversationId: id,
      apiMap,
      lang
    });
  }

  async function resolveOfficialApi(nowMs, forceApi) {
    const hasCache = lastGoodApi.fetchedAtMs > 0;
    const ttl = lastGoodApi.hadActive ? 5000 : 18_000;
    if (!forceApi && hasCache && nowMs - lastGoodApi.fetchedAtMs < ttl) {
      return { available: true, conversations: lastGoodApi.conversations };
    }
    if (!forceApi && apiFetchState.nextRetryMs > 0 && nowMs < apiFetchState.nextRetryMs) {
      if (hasCache && nowMs - lastGoodApi.fetchedAtMs <= API_STICKY_CACHE_MS) {
        return { available: true, conversations: lastGoodApi.conversations };
      }
      return { available: false, conversations: [] };
    }

    const res = await fetchOfficialConversations({ pageSize: maxSessions });
    if (res.available) {
      const hadActive = res.conversations.some(c => {
        const rs = c?.state?.runState || '';
        return rs === 'RUN_STATE_RUNNING' || rs === 'RUN_STATE_CANCELLING';
      });
      lastGoodApi = { fetchedAtMs: nowMs, conversations: res.conversations, hadActive };
      apiFetchState = { consecutiveFailures: 0, nextRetryMs: 0 };
      return res;
    }

    apiFetchState.consecutiveFailures++;
    const backoff = Math.min(API_BACKOFF_MAX_MS, API_BACKOFF_BASE_MS * (2 ** Math.max(0, apiFetchState.consecutiveFailures - 1)));
    apiFetchState.nextRetryMs = nowMs + backoff;
    if (hasCache && nowMs - lastGoodApi.fetchedAtMs <= API_STICKY_CACHE_MS) {
      return { available: true, conversations: lastGoodApi.conversations };
    }
    return { available: false, conversations: [] };
  }

  async function snapshot({ lang = 'zh-CN', nowMs = Date.now(), forceApi = false } = {}) {
    const apiResult = await resolveOfficialApi(nowMs, forceApi);
    const summaryIndex = readConversationSummaryIndex(appDataDir, nowMs);
    const apiMap = new Map();
    for (const conv of apiResult.conversations) {
      const id = conv?.id || conv?.conversationId;
      if (id && VALID_ID_RE.test(id)) apiMap.set(id, conv);
    }

    // 清理过期的刚完成记录
    for (const [cid, rec] of completedRecords.entries()) {
      if (nowMs - rec.completedAtMs > COMPLETED_RETENTION_MS) completedRecords.delete(cid);
    }

    // 官方 API 可用时仅以官方主会话为主，绝不把 brain/ 下子代理目录混进主会话列表
    const fallbackBrainIds = apiResult.available
      ? []
      : scanRecentBrainIds(maxSessions)
        .map(f => f.id)
        .filter(id => !summaryIndex.get(id)?.parentId);
    const idSet = apiResult.available
      ? new Set([...apiMap.keys(), ...completedRecords.keys(), ...prevActiveSessions.keys(), ...priorityTelemetryIds])
      : new Set([...fallbackBrainIds, ...completedRecords.keys(), ...priorityTelemetryIds]);

    const sessions = [];
    for (const id of idSet) {
      const apiConv = apiMap.get(id) || null;
      const summaryMeta = summaryIndex.get(id) || null;
      const apiRunState = apiConv?.state?.runState || '';
      const apiUpdateMs = parseIsoMs(apiConv?.state?.updateTime);
      const apiCreateMs = parseIsoMs(apiConv?.metadata?.createTime);
      const isPriority = priorityTelemetryIds.has(id);
      if (isPriority) priorityTelemetryIds.delete(id);

      const parsed = readIncremental(id, nowMs, lang, apiMap);
      if (!parsed && !apiConv) continue;

      const hasBgWork = (parsed?.backgroundTasks || 0) > 0 || (parsed?.subagents || 0) > 0;
      let status = 'idle';
      let activityKind = 'idle';

      if (apiConv && apiRunState) {
        if (apiRunState === 'RUN_STATE_RUNNING' || apiRunState === 'RUN_STATE_CANCELLING') {
          status = 'running';
          activityKind = 'main';
        } else if (hasBgWork) {
          status = 'running';
          activityKind = (parsed?.backgroundTasks || 0) > 0 ? 'background' : 'subagent';
        }
      } else if (parsed?.inferredRunning) {
        status = 'running';
        activityKind = (parsed?.backgroundTasks || 0) > 0 ? 'background' : ((parsed?.subagents || 0) > 0 ? 'subagent' : 'main');
      }

      const isActive = status === 'running';
      const waitingStep = (isActive || parsed?.inferredRunning) ? telemetryStore?.getWaitingStep?.(id) : null;
      const hasPendingAsk = Number.isFinite(parsed?.pendingAskSinceMs);
      if ((isActive || hasPendingAsk) && (waitingStep || hasPendingAsk)) {
        status = 'waiting';
        activityKind = 'waiting';
      }

      let elapsedSec = parsed?.elapsedSec || 0;
      if (status === 'waiting') {
        const waitSince = waitingStep?.startedAtMs ?? parsed?.pendingAskSinceMs ?? nowMs;
        if (parsed?.lastTurnStartedAtMs && waitSince >= parsed.lastTurnStartedAtMs) {
          elapsedSec = Math.floor(Math.max(0, waitSince - parsed.lastTurnStartedAtMs - (parsed.waitingPausedMs || 0)) / 1000);
        }
      }

      if (status === 'running' || status === 'waiting') {
        prevActiveSessions.set(id, { startedAtMs: parsed?.lastTurnStartedAtMs || nowMs, lastStatus: status });
        completedRecords.delete(id);
      } else {
        const prev = prevActiveSessions.get(id);
        if (prev) {
          prevActiveSessions.delete(id);
          completedRecords.set(id, {
            completedAtMs: parsed?.lastTurnCompletedAtMs || nowMs,
            elapsedSec: elapsedSec || Math.floor(Math.max(0, nowMs - prev.startedAtMs) / 1000)
          });
        }
        const comp = completedRecords.get(id);
        if (comp) {
          status = 'completed';
          elapsedSec = comp.elapsedSec;
        } else if (parsed?.status === 'completed') {
          status = 'completed';
        }
      }

      const title =
        String(apiConv?.annotations?.title || '').trim() ||
        String(apiConv?.state?.summary || '').trim() ||
        String(summaryMeta?.title || '').trim() ||
        parsed?.title ||
        id.slice(0, 12);

      const projectId = String(apiConv?.metadata?.projectId || apiConv?.metadata?.workspaceId || summaryMeta?.projectId || '').trim();
      const projectName = String(apiConv?.annotations?.projectName || apiConv?.metadata?.workspaceName || summaryMeta?.projectName || '').trim();
      const workspacePaths = Array.isArray(summaryMeta?.workspacePaths) ? summaryMeta.workspacePaths : [];
      const isRunningLike = status === 'running' || status === 'waiting';
      const activeTurnStartedAtMs = isRunningLike
        ? (parsed?.lastTurnStartedAtMs || (elapsedSec > 0 ? nowMs - elapsedSec * 1000 : nowMs))
        : null;
      const pausedElapsedMs = status === 'waiting' ? elapsedSec * 1000 : null;
      const compRec = completedRecords.get(id);
      const completedAtMs = status === 'completed'
        ? (compRec?.completedAtMs || parsed?.lastTurnCompletedAtMs || apiUpdateMs || nowMs)
        : null;
      const lastTurnDurationMs = status === 'completed'
        ? (compRec ? compRec.elapsedSec * 1000 : (parsed?.elapsedMs ?? null))
        : (parsed?.elapsedMs ?? null);
      const updatedAtMs = Math.max(apiUpdateMs || 0, parsed?.lastActivityAtMs || 0, apiCreateMs || 0);
      const stageText = status === 'waiting'
        ? (lang === 'en-US' ? 'Waiting for confirmation' : '等待操作确认')
        : (parsed?.stage || '');

      const telem = telemetryStore?.getSessionSummary?.(id, parsed?.fallbackTokens) || null;
      sessions.push({
        id,
        title,
        projectId,
        projectName,
        workspacePaths,
        status,
        activityKind,
        runStateSource: apiConv && apiRunState ? 'api' : 'transcript',
        stage: stageText,
        currentStage: stageText,
        model: telem?.modelName || parsed?.model || '',
        elapsedSec,
        activeTurnStartedAtMs,
        pausedElapsedMs,
        completedAtMs,
        lastTurnStartedAtMs: parsed?.lastTurnStartedAtMs ?? null,
        lastTurnDurationMs,
        updatedAtMs,
        backgroundTasks: parsed?.backgroundTasks || 0,
        subagents: parsed?.subagents || 0,
        turnCount: parsed?.turnCount || 0,
        currentTurnNumber: parsed?.turnCount || 0,
        lastActivityAtMs: updatedAtMs,
        telemetry: telem
      });
    }

    const rank = { waiting: 0, running: 1, completed: 2, idle: 3 };
    sessions.sort((a, b) => {
      const rDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (rDiff !== 0) return rDiff;
      return b.lastActivityAtMs - a.lastActivityAtMs;
    });

    return {
      updatedAtMs: nowMs,
      apiAvailable: apiResult.available,
      counts: {
        active: sessions.filter(s => s.status === 'running' || s.status === 'waiting').length,
        waiting: sessions.filter(s => s.status === 'waiting').length,
        completed: sessions.filter(s => s.status === 'completed').length,
        total: sessions.length
      },
      sessions: sessions.slice(0, maxSessions)
    };
  }

  return {
    snapshot,
    requestPriorityTelemetry(id) {
      if (id && VALID_ID_RE.test(id)) priorityTelemetryIds.add(id);
    },
    acknowledgeCompleted(id) {
      if (id) completedRecords.delete(id);
    },
    clearCache() {
      transcriptCache.clear();
      prevActiveSessions.clear();
      completedRecords.clear();
      priorityTelemetryIds.clear();
    }
  };
}

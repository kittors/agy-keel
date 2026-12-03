import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';
import { requestLocalJson } from '../../core/http-client.mjs';

const CHUNK_READ_SIZE = 64 * 1024;
const SHARED_READ_BUF = Buffer.allocUnsafe(CHUNK_READ_SIZE);

const BG_TASK_START_RE = /Background task started with ID:\s*([^\s.,;)]+)/i;
const BG_TASK_END_RE = /(?:Background task|Task|Command)\s+([^\s.,;)]+)\s+(?:completed|finished|exited|failed|was canceled|cancelled)/gi;
const BG_STILL_RUNNING_RE = /Background command is still running/i;
const SUBAGENT_START_RE = /conversationId["':=\s]+([a-zA-Z0-9_-]{8,64})/i;
const SUBAGENT_END_RE = /Subagent\s+([a-zA-Z0-9_-]{8,64})\s+(?:completed|finished|failed|stopped)/i;
const SYSTEM_SENDER_RE = /sender=([^\s,\]]+)/gi;
const SERVER_RESTART_STOP_RE = /language_server restarted|all background tasks were terminated/i;

function parseIsoMs(raw) {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function extractPromptText(content) {
  const cleaned = String(content || '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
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

  if (step.type === 'GENERIC' && step.status === 'RUNNING') {
    if (state.daemonStepIndices.has(step.step_index)) {
      state.daemonStepIndices.delete(step.step_index);
    } else {
      const m = content.match(BG_TASK_START_RE);
      if (m?.[1]) {
        state.activeBgTasks.set(m[1].trim(), { startedAtMs: stepCreatedMs ?? fallbackMs, turnNumber });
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
      if (state.activeBgTasks.has(sender) && !isStillRunning) state.activeBgTasks.delete(sender);
      if (state.activeSubagents.has(sender)) state.activeSubagents.delete(sender);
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

  // 用户回答了 ask_question，把等待空窗期从本轮耗时中扣除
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
          if (call?.name === 'manage_subagents' && call?.args?.Action === 'kill_all') {
            state.activeSubagents.clear();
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

export function finalizeTranscriptState(state, { fileMtimeMs = null, nowMs = Date.now(), waitingStep = null } = {}) {
  const turn = state.currentTurn;
  const hasPendingAsk = state.pendingAskSteps.size > 0;
  const hasWaitingStep = Boolean(waitingStep);
  const bgCount = state.activeBgTasks.size;
  const subCount = state.activeSubagents.size;

  let status = 'idle';
  if (hasPendingAsk || hasWaitingStep) {
    status = 'waiting';
  } else if (turn?.status === 'running' || bgCount > 0 || subCount > 0) {
    // 超过 25 分钟无任何事件且无后台任务时自动降级为空闲，避免残留误报
    const lastMs = state.lastEventMs || fileMtimeMs || 0;
    if (bgCount === 0 && subCount === 0 && nowMs - lastMs > 25 * 60_000) {
      status = 'idle';
    } else {
      status = 'running';
    }
  } else if (turn?.status === 'complete' && turn.completedAtMs && nowMs - turn.completedAtMs <= 10 * 60_000) {
    status = 'completed';
  }

  let waitingStartedAtMs = waitingStep?.startedAtMs || null;
  if (!waitingStartedAtMs && hasPendingAsk) {
    const firstAsk = state.pendingAskSteps.values().next().value;
    waitingStartedAtMs = firstAsk?.startedAtMs || null;
  }

  let elapsedMs = 0;
  if (turn && turn.startedAtMs) {
    if (status === 'waiting' && waitingStartedAtMs) {
      elapsedMs = Math.max(0, waitingStartedAtMs - turn.startedAtMs - turn.waitingPausedMs);
    } else if (status === 'running') {
      elapsedMs = Math.max(0, nowMs - turn.startedAtMs - turn.waitingPausedMs);
    } else if (turn.completedAtMs) {
      elapsedMs = Math.max(0, turn.completedAtMs - turn.startedAtMs - turn.waitingPausedMs);
    }
  }

  return {
    status,
    title: state.firstPromptTitle || '',
    turnCount: state.turnCount,
    model: state.lastModel || turn?.model || '',
    stage: turn?.lastStage || '',
    assistantPreview: turn?.assistantPreview || '',
    elapsedSec: Math.floor(elapsedMs / 1000),
    backgroundTasks: bgCount,
    subagents: subCount,
    waitingForInput: status === 'waiting',
    lastActivityAtMs: state.lastEventMs || fileMtimeMs || 0,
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
  maxSessions = 48
} = {}) {
  const transcriptCache = new Map();
  let lastApiFetch = { fetchedAtMs: 0, conversations: [], hadActive: false };

  function getTranscriptPath(id) {
    return join(appDataDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
  }

  function scanRecentBrainIds(limit = maxSessions) {
    const brainDir = join(appDataDir, 'brain');
    if (!existsSync(brainDir)) return [];
    const list = [];
    try {
      for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const tp = getTranscriptPath(entry.name);
        if (!existsSync(tp)) continue;
        try {
          const st = statSync(tp);
          list.push({ id: entry.name, mtimeMs: st.mtimeMs, size: st.size, path: tp });
        } catch {}
      }
    } catch {}
    list.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return list.slice(0, limit);
  }

  function readIncremental(id, nowMs, lang) {
    const filePath = getTranscriptPath(id);
    if (!existsSync(filePath)) return null;
    let st;
    try { st = statSync(filePath); } catch { return null; }

    let entry = transcriptCache.get(id);
    // 对超过 512 KB 且非近 30 分钟内活跃的冷会话，仅快读末尾 128 KB 以免冷启动吃掉几十 MB 堆内存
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

    const waitingStep = telemetryStore?.getWaitingStep?.(id) || null;
    return finalizeTranscriptState(entry.state, { fileMtimeMs: st.mtimeMs, nowMs, waitingStep });
  }

  async function snapshot({ lang = 'zh-CN', nowMs = Date.now(), forceApi = false } = {}) {
    // 活跃时 5 秒刷新一次官方会话列表，空闲时拉长到 20 秒，避免触发 ListConversations RPC 风暴
    const ttl = lastApiFetch.hadActive ? 5000 : 20_000;
    if (forceApi || nowMs - lastApiFetch.fetchedAtMs >= ttl) {
      const api = await fetchOfficialConversations({ pageSize: maxSessions });
      if (api.available) {
        const hadActive = api.conversations.some(c => /RUNNING|WAITING/i.test(String(c.status || '')));
        lastApiFetch = { fetchedAtMs: nowMs, conversations: api.conversations, hadActive };
      } else {
        lastApiFetch.fetchedAtMs = nowMs;
      }
    }

    const apiById = new Map();
    for (const c of lastApiFetch.conversations) {
      const id = c.conversationId || c.id;
      if (id) apiById.set(id, c);
    }

    const recentFiles = scanRecentBrainIds(maxSessions);
    const idSet = new Set([...apiById.keys(), ...recentFiles.map(f => f.id)]);
    const sessions = [];

    for (const id of idSet) {
      const apiMeta = apiById.get(id);
      const parsed = readIncremental(id, nowMs, lang);
      if (!parsed && !apiMeta) continue;

      let status = parsed?.status || 'idle';
      const apiStatus = String(apiMeta?.status || '').toUpperCase();
      if (apiStatus.includes('WAITING')) status = 'waiting';
      else if (apiStatus.includes('RUNNING') && status !== 'waiting') status = 'running';

      const telem = telemetryStore?.getSessionSummary?.(id, parsed?.fallbackTokens) || null;
      sessions.push({
        id,
        title: apiMeta?.title || parsed?.title || id.slice(0, 12),
        status,
        stage: parsed?.stage || '',
        model: telem?.modelName || parsed?.model || '',
        elapsedSec: parsed?.elapsedSec || 0,
        backgroundTasks: parsed?.backgroundTasks || 0,
        subagents: parsed?.subagents || 0,
        turnCount: parsed?.turnCount || 0,
        lastActivityAtMs: parsed?.lastActivityAtMs || Date.parse(apiMeta?.updatedAt || '') || 0,
        telemetry: telem
      });
    }

    const rank = { waiting: 0, running: 1, completed: 2, idle: 3 };
    sessions.sort((a, b) => {
      const rDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (rDiff !== 0) return rDiff;
      return b.lastActivityAtMs - a.lastActivityAtMs;
    });

    const activeCount = sessions.filter(s => s.status === 'running' || s.status === 'waiting').length;
    const waitingCount = sessions.filter(s => s.status === 'waiting').length;
    const completedCount = sessions.filter(s => s.status === 'completed').length;

    return {
      updatedAtMs: nowMs,
      counts: { active: activeCount, waiting: waitingCount, completed: completedCount, total: sessions.length },
      sessions: sessions.slice(0, maxSessions)
    };
  }

  return {
    snapshot,
    clearCache() {
      transcriptCache.clear();
    }
  };
}

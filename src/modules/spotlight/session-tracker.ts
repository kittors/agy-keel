import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readConversationSummaryIndex } from '../../core/conv-summary-index.ts';
import { requestLocalJson } from '../../core/http-client.ts';
import { ANTIGRAVITY_DIR } from '../../core/paths.ts';
import {
  COMPLETED_RETENTION_MS,
  VALID_CONV_ID_RE,
  collectActiveSubagentsByRoot,
  finalizeTranscriptState,
  parseTranscriptText
} from './transcript-finalize.ts';
import {
  createTranscriptState,
  feedFileRange,
  parseIsoMs,
  type TranscriptState
} from './transcript-parser.ts';
import { locateLastUserTurn, readFirstPromptTitle } from './transcript-seek.ts';

export { finalizeTranscriptState, parseTranscriptText };

const API_STICKY_CACHE_MS = 30_000;
const API_BACKOFF_BASE_MS = 4000;
const API_BACKOFF_MAX_MS = 30_000;

interface OfficialConversation {
  id?: string;
  conversationId?: string;
  parentId?: string;
  parentConversationId?: string;
  state?: { runState?: string; updateTime?: string; summary?: string };
  metadata?: { createTime?: string; projectId?: string; workspaceId?: string; workspaceName?: string; parentId?: string; parentConversationId?: string; isSubagent?: boolean };
  annotations?: { title?: string; projectName?: string };
}

export interface TrackerTelemetryBridge {
  getWaitingStep?(id: string): { startedAtMs?: number | null } | null;
  getBatchLightSummaries?(ids: readonly string[]): Map<string, { modelName?: string }>;
  buildFallbackLightSummary?(id: string, fallback?: Record<string, unknown> | null): { modelName?: string } | null;
  getSessionSummary?(id: string, fallback?: Record<string, unknown> | null): { modelName?: string } | null;
}

export async function fetchOfficialConversations({
  lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '',
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '',
  pageSize = 50,
  timeoutMs = 3500
} = {}): Promise<{ available: boolean; conversations: OfficialConversation[] }> {
  if (!lsAddress || !csrfToken) return { available: false, conversations: [] };
  const url = `http://${lsAddress}/product.v1.ConversationService/ListConversations`;
  const res = await requestLocalJson<{ conversations?: OfficialConversation[] }>({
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
}: {
  appDataDir?: string;
  telemetryStore?: TrackerTelemetryBridge | null;
  maxSessions?: number;
} = {}) {
  const transcriptCache = new Map<string, { state: TranscriptState; byteOffset: number; mtimeMs: number }>();
  const prevActiveSessions = new Map<string, { startedAtMs: number; lastStatus: string }>();
  const completedRecords = new Map<string, { completedAtMs: number; elapsedSec: number }>();
  const priorityTelemetryIds = new Set<string>();
  let lastGoodApi: { fetchedAtMs: number; conversations: OfficialConversation[]; hadActive: boolean } = {
    fetchedAtMs: 0,
    conversations: [],
    hadActive: false
  };
  let apiFetchState = { consecutiveFailures: 0, nextRetryMs: 0 };

  function getTranscriptPath(id: string): string {
    return join(appDataDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
  }

  function scanRecentBrainIds(limit = maxSessions): Array<{ id: string; mtimeMs: number }> {
    const brainDir = join(appDataDir, 'brain');
    if (!existsSync(brainDir)) return [];
    const list: Array<{ id: string; mtimeMs: number }> = [];
    try {
      for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !VALID_CONV_ID_RE.test(entry.name)) continue;
        const tp = getTranscriptPath(entry.name);
        if (!existsSync(tp)) continue;
        try { list.push({ id: entry.name, mtimeMs: statSync(tp).mtimeMs }); } catch {}
      }
    } catch {}
    list.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return list.slice(0, limit);
  }

  function readIncremental(id: string, nowMs: number, lang: string, apiMap: Map<string, OfficialConversation>) {
    const filePath = getTranscriptPath(id);
    if (!existsSync(filePath)) return null;
    let st;
    try { st = statSync(filePath); } catch { return null; }

    let entry = transcriptCache.get(id);
    if (!entry || st.size < entry.byteOffset) {
      const state = createTranscriptState();
      if (st.size > 384 * 1024) {
        const firstTitle = readFirstPromptTitle(filePath, st.size);
        if (firstTitle) state.firstPromptTitle = firstTitle;
        const located = locateLastUserTurn(filePath, st.size);
        state.turnCount = located.priorTurnCount;
        feedFileRange(state, filePath, located.lastTurnOffset, st.size - located.lastTurnOffset, { fallbackMs: st.mtimeMs, lang });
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
    const maxCache = Math.min(28, maxSessions);
    while (transcriptCache.size > maxCache) {
      const oldest = transcriptCache.keys().next().value;
      if (oldest !== undefined) transcriptCache.delete(oldest);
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

  async function resolveOfficialApi(nowMs: number, forceApi: boolean) {
    const hasCache = lastGoodApi.fetchedAtMs > 0;
    const ttl = lastGoodApi.hadActive ? 4000 : 6000;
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
    const apiMap = new Map<string, OfficialConversation>();
    for (const conv of apiResult.conversations) {
      const id = conv?.id || conv?.conversationId;
      if (id && VALID_CONV_ID_RE.test(id)) apiMap.set(id, conv);
    }

    for (const [cid, rec] of completedRecords.entries()) {
      if (nowMs - rec.completedAtMs > COMPLETED_RETENTION_MS) completedRecords.delete(cid);
    }

    const knownSubagentIds = new Set<string>();
    for (const rec of summaryIndex.values()) {
      if (rec.parentId) knownSubagentIds.add(rec.id);
    }
    for (const cached of transcriptCache.values()) {
      for (const sid of cached.state.knownSubagentIds) knownSubagentIds.add(sid);
    }
    const isSubagent = (id: string, apiConv: OfficialConversation | null): boolean => Boolean(
      knownSubagentIds.has(id) || summaryIndex.get(id)?.parentId || apiConv?.parentId || apiConv?.parentConversationId
      || apiConv?.metadata?.parentId || apiConv?.metadata?.parentConversationId || apiConv?.metadata?.isSubagent
    );

    const activeSubagentsByRoot = collectActiveSubagentsByRoot(summaryIndex, apiMap, nowMs);
    const hasSummaryDb = summaryIndex.size > 0;
    const fallbackBrainIds = apiResult.available
      ? []
      : scanRecentBrainIds(maxSessions)
        .map(f => f.id)
        .filter(id => !isSubagent(id, null) && (!hasSummaryDb || summaryIndex.has(id)));
    const idSet = apiResult.available
      ? new Set([...apiMap.keys(), ...activeSubagentsByRoot.keys(), ...completedRecords.keys(), ...prevActiveSessions.keys(), ...priorityTelemetryIds])
      : new Set([...fallbackBrainIds, ...activeSubagentsByRoot.keys(), ...completedRecords.keys(), ...priorityTelemetryIds]);

    const candidateIds = [...idSet].filter(id => !isSubagent(id, apiMap.get(id) || null));
    const batchTelem = telemetryStore?.getBatchLightSummaries?.(candidateIds) || null;

    const sessions: Array<{ id: string; [key: string]: unknown }> = [];
    for (const id of idSet) {
      const apiConv = apiMap.get(id) || null;
      const summaryMeta = summaryIndex.get(id) || null;
      if (isSubagent(id, apiConv)) {
        prevActiveSessions.delete(id);
        completedRecords.delete(id);
        priorityTelemetryIds.delete(id);
        continue;
      }
      const apiRunState = apiConv?.state?.runState || '';
      const apiUpdateMs = parseIsoMs(apiConv?.state?.updateTime);
      const apiCreateMs = parseIsoMs(apiConv?.metadata?.createTime);
      if (priorityTelemetryIds.has(id)) priorityTelemetryIds.delete(id);

      const parsed = readIncremental(id, nowMs, lang, apiMap);
      if (parsed?.knownSubagentIds) {
        for (const sid of parsed.knownSubagentIds) knownSubagentIds.add(sid);
      }
      if (!parsed && !apiConv) continue;

      const liveSubagents = Math.max(parsed?.subagents || 0, activeSubagentsByRoot.get(id) || 0);
      const hasBgWork = (parsed?.backgroundTasks || 0) > 0 || liveSubagents > 0;
      let status: 'idle' | 'running' | 'waiting' | 'completed' = 'idle';
      let activityKind = 'idle';

      if (apiConv && apiRunState) {
        if (apiRunState === 'RUN_STATE_RUNNING' || apiRunState === 'RUN_STATE_CANCELLING') {
          status = 'running';
          activityKind = 'main';
        } else if (hasBgWork) {
          status = 'running';
          activityKind = (parsed?.backgroundTasks || 0) > 0 ? 'background' : 'subagent';
        }
      } else if (parsed?.inferredRunning || hasBgWork) {
        status = 'running';
        activityKind = (parsed?.backgroundTasks || 0) > 0 ? 'background' : (liveSubagents > 0 ? 'subagent' : 'main');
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

      const prevActive = prevActiveSessions.get(id);
      const stableStartMs = parsed?.lastTurnStartedAtMs || prevActive?.startedAtMs || (elapsedSec > 0 ? nowMs - elapsedSec * 1000 : nowMs);
      if (status === 'running' || status === 'waiting') {
        prevActiveSessions.set(id, { startedAtMs: stableStartMs, lastStatus: status });
        completedRecords.delete(id);
      } else {
        if (prevActive) {
          prevActiveSessions.delete(id);
          completedRecords.set(id, {
            completedAtMs: parsed?.lastTurnCompletedAtMs || nowMs,
            elapsedSec: elapsedSec || Math.floor(Math.max(0, nowMs - prevActive.startedAtMs) / 1000)
          });
        }
        const comp = completedRecords.get(id);
        if (comp) { status = 'completed'; elapsedSec = comp.elapsedSec; }
        else if (parsed?.status === 'completed') status = 'completed';
      }

      const title = String(apiConv?.annotations?.title || '').trim()
        || String(apiConv?.state?.summary || '').trim()
        || String(summaryMeta?.title || '').trim()
        || parsed?.title
        || id.slice(0, 12);

      const projectId = String(apiConv?.metadata?.projectId || apiConv?.metadata?.workspaceId || summaryMeta?.projectId || '').trim();
      const projectName = String(apiConv?.annotations?.projectName || apiConv?.metadata?.workspaceName || summaryMeta?.projectName || '').trim();
      const workspacePaths = Array.isArray(summaryMeta?.workspacePaths) ? summaryMeta.workspacePaths : [];
      const isRunningLike = status === 'running' || status === 'waiting';
      const activeTurnStartedAtMs = isRunningLike ? stableStartMs : null;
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

      const telem = batchTelem
        ? (batchTelem.get(id) || telemetryStore?.buildFallbackLightSummary?.(id, parsed?.fallbackTokens) || null)
        : (telemetryStore?.getSessionSummary?.(id, parsed?.fallbackTokens) || null);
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
        model: (typeof telem?.modelName === 'string' ? telem.modelName : '') || parsed?.model || '',
        elapsedSec,
        activeTurnStartedAtMs,
        pausedElapsedMs,
        completedAtMs,
        lastTurnStartedAtMs: parsed?.lastTurnStartedAtMs ?? null,
        lastTurnDurationMs,
        updatedAtMs,
        backgroundTasks: parsed?.backgroundTasks || 0,
        subagents: liveSubagents,
        turnCount: parsed?.turnCount || 0,
        currentTurnNumber: parsed?.turnCount || 0,
        lastActivityAtMs: updatedAtMs,
        telemetry: telem
      });
    }

    const filtered = sessions.filter(s => {
      if (!knownSubagentIds.has(s.id)) return true;
      prevActiveSessions.delete(s.id);
      completedRecords.delete(s.id);
      return false;
    });
    const rank: Record<string, number> = { waiting: 0, running: 1, completed: 2, idle: 3 };
    filtered.sort((a, b) => {
      const rDiff = (rank[String(a.status)] ?? 9) - (rank[String(b.status)] ?? 9);
      if (rDiff !== 0) return rDiff;
      return Number(b.lastActivityAtMs || 0) - Number(a.lastActivityAtMs || 0);
    });

    return {
      updatedAtMs: nowMs,
      apiAvailable: apiResult.available,
      counts: {
        active: filtered.filter(s => s.status === 'running' || s.status === 'waiting').length,
        waiting: filtered.filter(s => s.status === 'waiting').length,
        completed: filtered.filter(s => s.status === 'completed').length,
        total: filtered.length
      },
      sessions: filtered.slice(0, maxSessions)
    };
  }

  return {
    snapshot,
    requestPriorityTelemetry(id: string) {
      if (id && VALID_CONV_ID_RE.test(id)) priorityTelemetryIds.add(id);
    },
    acknowledgeCompleted(id: string) {
      if (id) completedRecords.delete(id);
    },
    acknowledgeAllCompleted(): number {
      const n = completedRecords.size;
      completedRecords.clear();
      return n;
    },
    clearCache() {
      transcriptCache.clear();
      prevActiveSessions.clear();
      completedRecords.clear();
      priorityTelemetryIds.clear();
    }
  };
}

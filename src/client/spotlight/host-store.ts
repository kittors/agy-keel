import type { SpotlightSession } from './state.ts';
import { spPersistCompleted, spRt } from './state.ts';

export interface HostStoreActivity {
  id: string;
  title: string;
  projectId: string;
  status: 'running' | 'waiting';
  activityKind: 'main' | 'subagent' | 'waiting';
  startedAtMs: number | null;
  updatedAtMs: number | null;
}

interface RawHostSummary {
  summary?: string;
  status?: number | string;
  notFullyIdle?: boolean;
  hasRunningSubagents?: boolean;
  hasActiveChildren?: boolean;
  waitingSteps?: unknown[];
  archived?: boolean;
  deleted?: boolean;
  lastUserInputTime?: unknown;
  createdTime?: unknown;
  lastModifiedTime?: unknown;
  annotations?: { title?: string; sideQuestionCascadeIds?: string[] };
  trajectoryMetadata?: { parentConversationId?: string; rootConversationId?: string; nestingDepth?: number; projectId?: string };
}

export function spParseProtoTimeMs(ts: unknown): number | null {
  if (ts == null) return null;
  if (typeof ts === 'number') return Number.isFinite(ts) && ts > 1e11 ? ts : null;
  if (typeof ts === 'string') {
    const s = ts.trim();
    if (!s) return null;
    const n = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
    return Number.isFinite(n) && n > 1e11 ? n : null;
  }
  if (typeof ts === 'object') {
    const r = ts as { seconds?: number | string | bigint; nanos?: number | string };
    const sec = r.seconds != null ? Number(r.seconds) : Number.NaN;
    if (Number.isFinite(sec) && sec > 1e8) return Math.floor(sec * 1000 + (Number(r.nanos) || 0) / 1e6);
  }
  return null;
}

export function spExtractHostActiveFromSummaries(summaries: unknown): Map<string, HostStoreActivity> {
  const out = new Map<string, HostStoreActivity>();
  if (!summaries || typeof summaries !== 'object') return out;
  const entries: Array<[string, RawHostSummary]> = summaries instanceof Map
    ? [...(summaries as Map<string, RawHostSummary>).entries()]
    : Object.entries(summaries as Record<string, RawHostSummary>);

  const skip = new Set<string>();
  for (const [, raw] of entries) {
    const sq = raw?.annotations?.sideQuestionCascadeIds;
    if (Array.isArray(sq)) for (const sid of sq) if (typeof sid === 'string' && sid) skip.add(sid);
  }

  for (const [id, raw] of entries) {
    if (!id || !raw || typeof raw !== 'object' || skip.has(id) || raw.archived || raw.deleted) continue;
    const meta = raw.trajectoryMetadata;
    if (meta?.parentConversationId || Number(meta?.nestingDepth || 0) > 0 || (meta?.rootConversationId && meta.rootConversationId !== id)) continue;

    const waiting = Array.isArray(raw.waitingSteps) && raw.waitingSteps.length > 0;
    const main = raw.status === 2 || raw.status === 'CASCADE_RUN_STATUS_RUNNING' || raw.status === 'RUN_STATE_RUNNING';
    if (!waiting && !main && !raw.hasRunningSubagents && !raw.hasActiveChildren && !raw.notFullyIdle) continue;

    out.set(id, {
      id,
      title: String(raw.annotations?.title || raw.summary || '').trim(),
      projectId: String(meta?.projectId || '').trim(),
      status: waiting ? 'waiting' : 'running',
      activityKind: waiting ? 'waiting' : (main ? 'main' : 'subagent'),
      startedAtMs: spParseProtoTimeMs(raw.lastUserInputTime) || spParseProtoTimeMs(raw.createdTime),
      updatedAtMs: spParseProtoTimeMs(raw.lastModifiedTime)
    });
  }
  return out;
}

export interface HostStoreUnread {
  id: string;
  title: string;
  projectId: string;
  updatedAtMs: number;
}

export function spExtractHostUnreadFromStore(
  summaries: unknown,
  localLastViewedTimes: unknown,
  activeIds: Set<string>,
  currentId: string,
  nowMs: number
): HostStoreUnread[] {
  const out: HostStoreUnread[] = [];
  if (!summaries || typeof summaries !== 'object' || !localLastViewedTimes || typeof localLastViewedTimes !== 'object') return out;
  const viewed = localLastViewedTimes as Record<string, number>;
  const entries: Array<[string, RawHostSummary]> = summaries instanceof Map
    ? [...(summaries as Map<string, RawHostSummary>).entries()]
    : Object.entries(summaries as Record<string, RawHostSummary>);
  const maxAgeMs = 24 * 60 * 60 * 1000;

  for (const [id, raw] of entries) {
    if (!id || id === currentId || activeIds.has(id) || !raw || typeof raw !== 'object' || raw.archived || raw.deleted) continue;
    const meta = raw.trajectoryMetadata;
    if (meta?.parentConversationId || Number(meta?.nestingDepth || 0) > 0 || (meta?.rootConversationId && meta.rootConversationId !== id)) continue;
    const viewedSec = Number(viewed[id] || 0);
    const modMs = spParseProtoTimeMs(raw.lastModifiedTime);
    if (!viewedSec || !modMs || nowMs - modMs > maxAgeMs) continue;
    if (modMs <= viewedSec * 1000 + 2500) continue;
    if ((spRt.ackedCompletedAt.get(id) || 0) >= modMs) continue;
    out.push({
      id,
      title: String(raw.annotations?.title || raw.summary || '').trim(),
      projectId: String(meta?.projectId || '').trim(),
      updatedAtMs: modMs
    });
  }
  out.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return out.slice(0, 12);
}

export function spReadHostSummaryLastModMs(id: string): number | null {
  try {
    const sums = (spRt.api?.getHostHandles?.()?.store?.getState?.() as { trajectorySummaries?: { summaries?: unknown } } | undefined)?.trajectorySummaries?.summaries;
    if (!sums || typeof sums !== 'object') return null;
    const raw = sums instanceof Map ? sums.get(id) : (sums as Record<string, RawHostSummary>)[id];
    return raw ? (spParseProtoTimeMs(raw.lastModifiedTime) || spParseProtoTimeMs(raw.createdTime)) : null;
  } catch {
    return null;
  }
}

export function spReadHostStoreActiveMap(): Map<string, HostStoreActivity> {
  try {
    const st = spRt.api?.getHostHandles?.()?.store?.getState?.() as { trajectorySummaries?: { summaries?: unknown } } | undefined;
    return spExtractHostActiveFromSummaries(st?.trajectorySummaries?.summaries);
  } catch {
    return new Map();
  }
}

export function spReadHostStoreUnreadList(activeIds: Set<string>, currentId: string, nowMs: number): HostStoreUnread[] {
  try {
    const st = spRt.api?.getHostHandles?.()?.store?.getState?.() as {
      trajectorySummaries?: { summaries?: unknown };
      conversation?: { localLastViewedTimes?: unknown };
    } | undefined;
    return spExtractHostUnreadFromStore(st?.trajectorySummaries?.summaries, st?.conversation?.localLastViewedTimes, activeIds, currentId, nowMs);
  } catch {
    return [];
  }
}

export function spBuildHostStoreDockSession(e: HostStoreActivity, fb: SpotlightSession | null, nowMs: number): SpotlightSession {
  const status = fb?.status === 'waiting' || e.status === 'waiting' ? 'waiting' : (fb?.status === 'cancelling' ? 'cancelling' : 'running');
  const start = fb?.activeTurnStartedAtMs || fb?.lastTurnStartedAtMs || e.startedAtMs || spRt.localRunningSince.get(e.id) || nowMs;
  spRt.localRunningSince.set(e.id, start);
  spRt.lastActiveSeenMs.set(e.id, nowMs);
  spRt.domIdleObservedAt.delete(e.id);
  spRt.activeObserved.set(e.id, { startedAtMs: start, lastStatus: status });
  if (spRt.completedSessions.delete(e.id)) spPersistCompleted();

  let paused: number | null = null;
  if (status === 'waiting') {
    paused = typeof fb?.pausedElapsedMs === 'number' && Number.isFinite(fb.pausedElapsedMs)
      ? Math.max(0, fb.pausedElapsedMs)
      : (spRt.localPausedElapsed.get(e.id) ?? Math.max(0, nowMs - start));
    spRt.localPausedElapsed.set(e.id, paused);
  } else {
    spRt.localPausedElapsed.delete(e.id);
  }
  const tel = (fb?.telemetry?.source === 'sqlite' ? fb.telemetry : null) || spRt.priorityTelemetryCache.get(e.id) || fb?.telemetry || null;
  return {
    id: e.id,
    title: fb?.title || e.title || e.id,
    projectId: fb?.projectId || e.projectId || '',
    projectName: fb?.projectName || '',
    status,
    activityKind: status === 'waiting' ? 'waiting' : (fb?.activityKind && fb.activityKind !== 'idle' ? fb.activityKind : e.activityKind),
    runStateSource: 'api',
    turnCount: fb?.turnCount || 0,
    currentTurnNumber: fb?.currentTurnNumber || fb?.turnCount || 0,
    currentStage: fb?.currentStage || fb?.stage || '',
    model: tel?.modelName || fb?.model || '',
    activeTurnStartedAtMs: start,
    pausedElapsedMs: paused,
    completedAtMs: null,
    lastTurnStartedAtMs: fb?.lastTurnStartedAtMs ?? e.startedAtMs ?? null,
    lastTurnDurationMs: fb?.lastTurnDurationMs ?? null,
    updatedAtMs: fb?.updatedAtMs ?? e.updatedAtMs ?? nowMs,
    telemetry: tel
  };
}

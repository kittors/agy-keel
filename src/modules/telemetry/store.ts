import { maybeTrimHeap } from '../../core/heap-trim.ts';
import {
  ANTIGRAVITY_DIR,
  CLI_CONVERSATIONS_DIR,
  CONVERSATIONS_DIR,
  discoverExternalConversationDirs,
  HOME_DIR,
  USAGE_DB_PATH,
  type ExternalConversationDir
} from '../../core/paths.ts';
import type { AccountDirectory } from './accounts.ts';
import { loadAccountDirectory } from './accounts.ts';
import type { ModelPricingRate } from './decoder.ts';
import { backfillMissingCosts, loadPricingRates } from './decoder.ts';
import type { DashboardQueryOptions, RequestsQueryOptions } from './query-dashboard.ts';
import { getDashboard, queryRequests } from './query-dashboard.ts';
import type { LiveQuotaInput } from './query-quota.ts';
import { getQuotaDashboard } from './query-quota.ts';
import type { LightSessionSummary } from './query-light.ts';
import { buildFallbackLightSummary, getBatchLightSummaries } from './query-light.ts';
import type { SessionFallbackUsage, SessionSummary, SessionSummaryOptions } from './query-session.ts';
import { getSessionSummary } from './query-session.ts';
import type { SqliteDb } from './sqlite.ts';
import { openTelemetryDb } from './sqlite.ts';
import type { StepStatsCacheEntry, SyncAllResult, TelemetryRuntimeContext, WaitingStepInfo } from './sync.ts';
import { getWaitingStep, syncAll, syncSingleDbFile } from './sync.ts';

export interface TelemetryStoreOptions {
  usageDbPath?: string;
  conversationsDir?: string;
  cliConversationsDir?: string;
  extraConversationDirs?: ExternalConversationDir[] | null;
  appDataDir?: string;
}

export interface TelemetryStore {
  start(): Promise<void>;
  dispose(): Promise<void>;
  syncAll(opts?: { maxFilesPerScan?: number; offset?: number; nowMs?: number }): SyncAllResult;
  syncActiveIfStale(opts?: { force?: boolean; minIntervalMs?: number; maxFiles?: number; nowMs?: number }): SyncAllResult | null;
  syncSingleDbFile(filePath: string, source: string, nowMs?: number): number;
  getWaitingStep(conversationId: string): WaitingStepInfo | null;
  getBatchLightSummaries(conversationIds: readonly string[]): Map<string, LightSessionSummary>;
  buildFallbackLightSummary(conversationId: string, fallback?: SessionFallbackUsage | null): LightSessionSummary | null;
  getSessionSummary(conversationId: string, fallback?: SessionFallbackUsage | null, opts?: SessionSummaryOptions): SessionSummary | null;
  getDashboard(opts?: DashboardQueryOptions): Record<string, unknown>;
  getQuotaDashboard(liveQuota?: LiveQuotaInput | null): Record<string, unknown>;
  queryRequests(opts?: RequestsQueryOptions): {
    total: number;
    page: number;
    pageSize: number;
    items: Array<Record<string, unknown>>;
    models: string[];
  };
}

export function createTelemetryStore({
  usageDbPath = USAGE_DB_PATH,
  conversationsDir = CONVERSATIONS_DIR,
  cliConversationsDir = CLI_CONVERSATIONS_DIR,
  extraConversationDirs,
  appDataDir = ANTIGRAVITY_DIR
}: TelemetryStoreOptions = {}): TelemetryStore {
  const autoDiscoverExternal = extraConversationDirs === undefined && conversationsDir === CONVERSATIONS_DIR;
  let cachedExternalDirs: ExternalConversationDir[] = Array.isArray(extraConversationDirs) ? extraConversationDirs : [];
  let externalScannedAt = 0;
  function getExtraConversationDirs(): ExternalConversationDir[] {
    if (!autoDiscoverExternal) return cachedExternalDirs;
    const now = Date.now();
    if (now - externalScannedAt > 120_000 || externalScannedAt === 0) {
      cachedExternalDirs = discoverExternalConversationDirs(HOME_DIR, [conversationsDir, cliConversationsDir]);
      externalScannedAt = now;
    }
    return cachedExternalDirs;
  }
  let db: SqliteDb | null = null;
  let rates: ModelPricingRate[] = loadPricingRates(appDataDir);
  let ratesLoadedAt = Date.now();
  let acctDir: AccountDirectory = loadAccountDirectory(appDataDir);
  let acctLoadedAt = Date.now();
  let syncTimer: ReturnType<typeof setInterval> | null = null;
  let backfillTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSyncMs = 0;
  let writeEpoch = 0;
  let lightCache: { epoch: number; key: string; map: Map<string, LightSessionSummary> } | null = null;
  const stepStatsCache = new Map<string, StepStatsCacheEntry>();

  function ensureOpen(): SqliteDb | null {
    if (db) return db;
    db = openTelemetryDb(usageDbPath);
    return db;
  }

  function refreshRatesIfNeeded(nowMs = Date.now()): ModelPricingRate[] {
    if (nowMs - ratesLoadedAt > 60_000) {
      const prevSig = JSON.stringify(rates);
      rates = loadPricingRates(appDataDir);
      ratesLoadedAt = nowMs;
      if (db && JSON.stringify(rates) !== prevSig) {
        try {
          if (backfillMissingCosts(db, rates) > 0) writeEpoch++;
        } catch {}
      }
    }
    return rates;
  }

  function refreshAccountDirIfNeeded(nowMs = Date.now()): AccountDirectory {
    if (nowMs - acctLoadedAt > 30_000) {
      acctDir = loadAccountDirectory(appDataDir);
      acctLoadedAt = nowMs;
    }
    return acctDir;
  }

  const ctx: TelemetryRuntimeContext = {
    ensureOpen,
    refreshRatesIfNeeded,
    refreshAccountDirIfNeeded,
    conversationsDir,
    cliConversationsDir,
    getExtraConversationDirs,
    appDataDir,
    stepStatsCache,
    getLastSyncMs: () => lastSyncMs,
    setLastSyncMs: (ms: number) => { lastSyncMs = ms; }
  };

  function scheduleBackfill(offset: number): void {
    if (backfillTimer) { clearTimeout(backfillTimer); backfillTimer = null; }
    backfillTimer = setTimeout(() => {
      backfillTimer = null;
      const res = syncAll(ctx, { maxFilesPerScan: 6, offset });
      if (res.inserted > 0) writeEpoch++;
      if (res.remaining > 0) scheduleBackfill(offset + 6);
      else maybeTrimHeap(18, 30_000);
    }, 300);
    backfillTimer.unref?.();
  }

  function stopTimer(): void {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
    if (backfillTimer) {
      clearTimeout(backfillTimer);
      backfillTimer = null;
    }
  }

  async function start(): Promise<void> {
    stopTimer();
    const opened = ensureOpen();
    try {
      if (opened && backfillMissingCosts(opened, rates) > 0) writeEpoch++;
    } catch {}
    const first = syncAll(ctx, { maxFilesPerScan: 8, offset: 0 });
    if (first.inserted > 0) writeEpoch++;
    if (first.remaining > 0) scheduleBackfill(8);
    syncTimer = setInterval(() => {
      const res = syncAll(ctx, { maxFilesPerScan: 12, offset: 0 });
      if (res.inserted > 0) writeEpoch++;
      maybeTrimHeap();
    }, 30_000);
    syncTimer.unref?.();
  }

  async function dispose(): Promise<void> {
    stopTimer();
    stepStatsCache.clear();
    lightCache = null;
    if (db) {
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA shrink_memory;'); } catch {}
      try { db.close(); } catch {}
      db = null;
    }
  }

  return {
    start,
    dispose,
    syncAll: opts => {
      const res = syncAll(ctx, opts);
      if (res.inserted > 0) writeEpoch++;
      return res;
    },
    syncActiveIfStale: ({ force = false, minIntervalMs = 6000, maxFiles = 12, nowMs = Date.now() } = {}) => {
      if (!force && lastSyncMs > 0 && nowMs - lastSyncMs < minIntervalMs) return null;
      const res = syncAll(ctx, { maxFilesPerScan: force ? Math.max(20, maxFiles) : maxFiles, offset: 0, nowMs });
      if (res.inserted > 0) writeEpoch++;
      return res;
    },
    syncSingleDbFile: (filePath, source, nowMs) => {
      const n = syncSingleDbFile(ctx, filePath, source, nowMs);
      if (n > 0) writeEpoch++;
      return n;
    },
    getWaitingStep: conversationId => getWaitingStep(conversationsDir, conversationId),
    getBatchLightSummaries: conversationIds => {
      const key = conversationIds.join(',');
      if (lightCache && lightCache.epoch === writeEpoch && lightCache.key === key) {
        return lightCache.map;
      }
      const map = getBatchLightSummaries(ctx, conversationIds);
      lightCache = { epoch: writeEpoch, key, map };
      return map;
    },
    buildFallbackLightSummary: (conversationId, fallback) => buildFallbackLightSummary(ctx, conversationId, fallback),
    getSessionSummary: (conversationId, fallback, opts) => getSessionSummary(ctx, conversationId, fallback, opts),
    getDashboard: opts => getDashboard(ctx, opts),
    getQuotaDashboard: liveQuota => getQuotaDashboard(ctx, liveQuota),
    queryRequests: opts => queryRequests(ctx, opts)
  };
}

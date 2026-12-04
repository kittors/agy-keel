import { ANTIGRAVITY_DIR, CLI_CONVERSATIONS_DIR, CONVERSATIONS_DIR, USAGE_DB_PATH } from '../../core/paths.ts';
import type { AccountDirectory } from './accounts.ts';
import { loadAccountDirectory } from './accounts.ts';
import type { ModelPricingRate } from './decoder.ts';
import { loadPricingRates } from './decoder.ts';
import type { DashboardQueryOptions, RequestsQueryOptions } from './query-dashboard.ts';
import { getDashboard, queryRequests } from './query-dashboard.ts';
import type { LiveQuotaInput } from './query-quota.ts';
import { getQuotaDashboard } from './query-quota.ts';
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
  appDataDir?: string;
}

export interface TelemetryStore {
  start(): Promise<void>;
  dispose(): Promise<void>;
  syncAll(opts?: { maxFilesPerScan?: number; offset?: number; nowMs?: number }): SyncAllResult;
  syncSingleDbFile(filePath: string, source: string, nowMs?: number): number;
  getWaitingStep(conversationId: string): WaitingStepInfo | null;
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
  appDataDir = ANTIGRAVITY_DIR
}: TelemetryStoreOptions = {}): TelemetryStore {
  let db: SqliteDb | null = null;
  let rates: ModelPricingRate[] = loadPricingRates(appDataDir);
  let ratesLoadedAt = Date.now();
  let acctDir: AccountDirectory = loadAccountDirectory(appDataDir);
  let acctLoadedAt = Date.now();
  let syncTimer: ReturnType<typeof setInterval> | null = null;
  let backfillTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSyncMs = 0;
  const stepStatsCache = new Map<string, StepStatsCacheEntry>();

  function ensureOpen(): SqliteDb | null {
    if (db) return db;
    db = openTelemetryDb(usageDbPath);
    return db;
  }

  function refreshRatesIfNeeded(nowMs = Date.now()): ModelPricingRate[] {
    if (nowMs - ratesLoadedAt > 60_000) {
      rates = loadPricingRates(appDataDir);
      ratesLoadedAt = nowMs;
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
    appDataDir,
    stepStatsCache,
    getLastSyncMs: () => lastSyncMs,
    setLastSyncMs: (ms: number) => { lastSyncMs = ms; }
  };

  function scheduleBackfill(offset: number): void {
    if (backfillTimer) { clearTimeout(backfillTimer); backfillTimer = null; }
    backfillTimer = setTimeout(() => {
      backfillTimer = null;
      const res = syncAll(ctx, { maxFilesPerScan: 32, offset });
      if (res.remaining > 0) scheduleBackfill(offset + 32);
    }, 60);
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
    ensureOpen();
    const first = syncAll(ctx, { maxFilesPerScan: 28, offset: 0 });
    if (first.remaining > 0) scheduleBackfill(28);
    stopTimer();
    syncTimer = setInterval(() => {
      syncAll(ctx, { maxFilesPerScan: 30, offset: 0 });
    }, 30_000);
    syncTimer.unref?.();
  }

  async function dispose(): Promise<void> {
    stopTimer();
    if (db) {
      try { db.exec('PRAGMA shrink_memory;'); } catch {}
      try { db.close(); } catch {}
      db = null;
    }
  }

  return {
    start,
    dispose,
    syncAll: opts => syncAll(ctx, opts),
    syncSingleDbFile: (filePath, source, nowMs) => syncSingleDbFile(ctx, filePath, source, nowMs),
    getWaitingStep: conversationId => getWaitingStep(conversationsDir, conversationId),
    getSessionSummary: (conversationId, fallback, opts) => getSessionSummary(ctx, conversationId, fallback, opts),
    getDashboard: opts => getDashboard(ctx, opts),
    getQuotaDashboard: liveQuota => getQuotaDashboard(ctx, liveQuota),
    queryRequests: opts => queryRequests(ctx, opts)
  };
}

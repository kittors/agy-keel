import type { KeelClientApi } from '../types.d.ts';
import type { HostStoreActivity } from './host-store.ts';

export const SP_EXT_ATTR = 'data-agy-ext-root';
export const SP_STYLE_ID = 'agy-keel-spotlight-css';
export const SP_DOCK_TEST_ID = 'agy-keel-active-dock';
export const SP_COMPLETED_STORAGE_KEY = 'agy-keel-spotlight:completed:v1';
export const SP_ACKED_STORAGE_KEY = 'agy-keel-spotlight:acked:v1';
export const SP_DOCK_COLLAPSED_KEY = 'agy-keel-spotlight:dock-collapsed:v1';
export const SP_DOCK_FILTER_KEY = 'agy-keel-spotlight:dock-filter:v1';
export type SpotlightDockFilter = 'all' | 'todo' | 'running';
export const SP_IDLE_GRACE_MS = 3500;
export const SP_COMPLETED_TTL_MS = 30 * 60 * 1000;
export const SP_FOCUSED_COMPLETED_HOLD_MS = 6000;
export const SP_REFOCUS_COMPLETED_HOLD_MS = 2500;

export const SP_NATIVE_TIP_SELECTOR = '[role="tooltip"], .react-tooltip, [data-radix-popper-content-wrapper], [data-floating-ui-portal], [data-base-ui-portal]';
export const SP_COMPETING_CARD_SELECTOR = '.pt-run-hover-card, [data-testid="agy-sidebar-hover-card"], .agy-sp-hover-card:not([data-agy-ext-root="agy-keel"])';
export const SP_NATIVE_AGE_TEXT_RE = /^(?:刚刚|now|just now|\d+\s*[smhdwy]|\d+\s*mo|\d+分钟前|\d+小时前)$/i;

export interface SpotlightTelemetry {
  source?: string;
  modelName?: string;
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheHitPercent?: number | null;
  costUsd?: number | null;
  requestCount?: number;
  avgTps?: number | null;
  avgTtftMs?: number | null;
}

export interface SpotlightSession {
  id: string;
  title: string;
  projectId?: string;
  projectName?: string;
  status: string;
  activityKind?: string;
  runStateSource?: string;
  turnCount?: number;
  currentTurnNumber?: number;
  currentStage?: string;
  stage?: string;
  model?: string;
  activeTurnStartedAtMs?: number | null;
  pausedElapsedMs?: number | null;
  completedAtMs?: number | null;
  lastTurnStartedAtMs?: number | null;
  lastTurnDurationMs?: number | null;
  updatedAtMs?: number | null;
  lastActivityAtMs?: number | null;
  backgroundTasks?: number;
  subagents?: number;
  telemetry?: SpotlightTelemetry | null;
  nativeAgeEl?: Element | null;
}

export interface CompletedSessionEntry {
  completedAtMs: number;
  durationMs: number | null;
  autoClearAtMs: number | null;
  completedOnBlur: boolean;
}

export interface SpotlightCfg {
  enabled: boolean;
  highlightStyle: string;
  showInlineTimer: boolean;
  showHoverCard: boolean;
  showHoverDuration: boolean;
  highlightCompleted: boolean;
  showActiveDock: boolean;
  showDockPopover: boolean;
  currency: string;
  tokenUnit: string;
  isEn: boolean;
}

export interface SpotlightRuntime {
  api: KeelClientApi | undefined;
  extId: string;
  sessionMap: Map<string, SpotlightSession>;
  priorityTelemetryCache: Map<string, SpotlightTelemetry>;
  localRunningSince: Map<string, number>;
  localPausedElapsed: Map<string, number>;
  lastActiveSeenMs: Map<string, number>;
  lastDomActiveSeenMs: Map<string, number>;
  domIdleObservedAt: Map<string, number>;
  dockOrderTime: Map<string, number>;
  dockEmptySinceMs: number;
  styleInjected: boolean;
  activeObserved: Map<string, { startedAtMs: number; lastStatus: string }>;
  completedSessions: Map<string, CompletedSessionEntry>;
  ackedCompletedAt: Map<string, number>;
  recentClickAckMs: Map<string, number>;
  requestedTelemetryIds: Set<string>;
  suppressedTips: Set<Element>;
  dockEl: HTMLElement | null;
  dockPopover: HTMLElement | null;
  dockPopoverOpenTimer: ReturnType<typeof setTimeout> | null;
  dockPopoverCloseTimer: ReturnType<typeof setTimeout> | null;
  dockCollapsed: boolean;
  dockFilter: SpotlightDockFilter;
  dockUserToggled: boolean;
  lastDockItems: SpotlightSession[];
  hoverCard: HTMLElement | null;
  hoveredRow: Element | null;
  hoveredSessionId: string;
  hoveredTitle: string;
  hoverOpenTimer: ReturnType<typeof setTimeout> | null;
  tickTimer: ReturnType<typeof setInterval> | null;
  colorProbeCtx: CanvasRenderingContext2D | null;
  lastOpaqueBaseSyncMs: number;
  lastThemeKey: string;
  lastPruneMs: number;
  idleTickCounter: number;
  syncScheduled: boolean;
  destroyed: boolean;
  scheduleSync: () => void;
  syncDock: (resolvedById: Map<string, SpotlightSession>, hostActiveMap: Map<string, HostStoreActivity>, nowMs: number, cfg: SpotlightCfg) => void;
  removeDock: () => void;
  syncFilter: (resolvedById: Map<string, SpotlightSession>, hostActiveMap: Map<string, HostStoreActivity>, nowMs: number, cfg: SpotlightCfg) => void;
  removeFilter: () => void;
  hideDockPopover: (immediate?: boolean) => void;
  hideHoverCard: () => void;
  renderHoverCard: (row: Element, sessionId: string) => void;
  navigateToConversation: (id: string) => void;
}

const spGlobalWin = typeof window !== 'undefined' ? window : null;

export const spRt: SpotlightRuntime = {
  api: spGlobalWin?.__AGY_KEEL__,
  extId: spGlobalWin?.__AGY_KEEL__?.EXT_ROOT || 'agy-keel',
  sessionMap: new Map(),
  priorityTelemetryCache: new Map(),
  localRunningSince: new Map(),
  localPausedElapsed: new Map(),
  lastActiveSeenMs: new Map(),
  lastDomActiveSeenMs: new Map(),
  domIdleObservedAt: new Map(),
  dockOrderTime: new Map(),
  dockEmptySinceMs: 0,
  styleInjected: false,
  activeObserved: new Map(),
  completedSessions: new Map(),
  ackedCompletedAt: new Map(),
  recentClickAckMs: new Map(),
  requestedTelemetryIds: new Set(),
  suppressedTips: new Set(),
  dockEl: null,
  dockPopover: null,
  dockPopoverOpenTimer: null,
  dockPopoverCloseTimer: null,
  dockCollapsed: false,
  dockFilter: 'all',
  dockUserToggled: false,
  lastDockItems: [],
  hoverCard: null,
  hoveredRow: null,
  hoveredSessionId: '',
  hoveredTitle: '',
  hoverOpenTimer: null,
  tickTimer: null,
  colorProbeCtx: null,
  lastOpaqueBaseSyncMs: 0,
  lastThemeKey: '',
  lastPruneMs: 0,
  idleTickCounter: 0,
  syncScheduled: false,
  destroyed: false,
  scheduleSync: () => {},
  syncDock: () => {},
  removeDock: () => {},
  syncFilter: () => {},
  removeFilter: () => {},
  hideDockPopover: () => {},
  hideHoverCard: () => {},
  renderHoverCard: () => {},
  navigateToConversation: () => {}
};

export function spExtractConversationId(href: unknown): string {
  if (typeof href !== 'string') return '';
  const m = href.match(/\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})(?:[/?#]|$)/);
  return m ? m[1] : '';
}

export function spGetCurrentConversationId(): string {
  try { return spExtractConversationId(location.pathname || ''); } catch { return ''; }
}

export function spIsWindowFocused(): boolean {
  try { return typeof document.hasFocus === 'function' ? Boolean(document.hasFocus()) : true; } catch { return true; }
}

export function spGetCfg(): SpotlightCfg {
  const cfg = spRt.api?.getBoot()?.config;
  const sp = cfg?.spotlight;
  const isEn = cfg?.language === 'en-US';
  return {
    enabled: cfg?.modules?.spotlight !== false && sp?.syncNativeSidebar !== false,
    highlightStyle: sp?.highlightStyle || 'pill',
    showInlineTimer: sp?.showElapsedClock !== false,
    showHoverCard: sp?.showHoverCard !== false,
    showHoverDuration: sp?.showHoverDuration !== false,
    highlightCompleted: sp?.showCompletedBadge !== false,
    showActiveDock: sp?.showActiveDock !== false,
    showDockPopover: sp?.showDockPopover !== false,
    currency: cfg?.currency || 'USD',
    tokenUnit: cfg?.tokenUnit || 'compact',
    isEn
  };
}

export function spLoadPersistedCompleted(): void {
  try {
    const rawAck = sessionStorage.getItem(SP_ACKED_STORAGE_KEY);
    if (rawAck) {
      const parsedAck = JSON.parse(rawAck) as Record<string, number>;
      const nowMs = Date.now();
      for (const [id, ts] of Object.entries(parsedAck || {})) {
        if (id && Number.isFinite(ts) && nowMs - ts <= 24 * 60 * 60 * 1000) spRt.ackedCompletedAt.set(id, ts);
      }
    }
  } catch {}
  try {
    const raw = sessionStorage.getItem(SP_COMPLETED_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Partial<CompletedSessionEntry>>;
    if (!parsed || typeof parsed !== 'object') return;
    const nowMs = Date.now();
    for (const [id, entry] of Object.entries(parsed)) {
      if (!id || !entry || !Number.isFinite(entry.completedAtMs)) continue;
      if (nowMs - (entry.completedAtMs as number) > SP_COMPLETED_TTL_MS) continue;
      if ((spRt.ackedCompletedAt.get(id) || 0) >= (entry.completedAtMs as number)) continue;
      spRt.completedSessions.set(id, {
        completedAtMs: entry.completedAtMs as number,
        durationMs: Number.isFinite(entry.durationMs) ? (entry.durationMs as number) : null,
        autoClearAtMs: Number.isFinite(entry.autoClearAtMs) ? (entry.autoClearAtMs as number) : null,
        completedOnBlur: Boolean(entry.completedOnBlur)
      });
    }
  } catch {}
}

export function spPersistAcked(): void {
  try {
    const payload: Record<string, number> = {};
    for (const [id, ts] of spRt.ackedCompletedAt.entries()) payload[id] = ts;
    sessionStorage.setItem(SP_ACKED_STORAGE_KEY, JSON.stringify(payload));
  } catch {}
}

export function spPersistCompleted(): void {
  try {
    const payload: Record<string, CompletedSessionEntry> = {};
    for (const [id, entry] of spRt.completedSessions.entries()) payload[id] = entry;
    sessionStorage.setItem(SP_COMPLETED_STORAGE_KEY, JSON.stringify(payload));
  } catch {}
}

export function spAcknowledgeCompleted(id: string, nowMs = Date.now()): void {
  if (!id) return;
  const existing = spRt.completedSessions.get(id);
  const fromBackend = spRt.sessionMap.get(id);
  spRt.ackedCompletedAt.set(id, Math.max(existing?.completedAtMs || 0, fromBackend?.completedAtMs || 0, fromBackend?.updatedAtMs || 0, nowMs));
  spPersistAcked();
  if (spRt.completedSessions.delete(id)) spPersistCompleted();
  spRt.api?.apiFetch('/api/spotlight/ack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id })
  });
}

export function spAcknowledgeAllCompleted(ids: string[], nowMs = Date.now()): void {
  for (const id of ids) {
    if (!id) continue;
    const existing = spRt.completedSessions.get(id);
    const fromBackend = spRt.sessionMap.get(id);
    spRt.ackedCompletedAt.set(id, Math.max(existing?.completedAtMs || 0, fromBackend?.completedAtMs || 0, fromBackend?.updatedAtMs || 0, nowMs));
    spRt.completedSessions.delete(id);
  }
  spPersistAcked();
  spPersistCompleted();
  spRt.api?.apiFetch('/api/spotlight/ack-all', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  spRt.scheduleSync();
}

export function spMarkSessionCompleted(
  id: string,
  { completedAtMs, durationMs, nowMs }: { completedAtMs?: number | null; durationMs?: number | null; nowMs: number }
): void {
  if (!id || !spGetCfg().highlightCompleted) return;
  const ts = typeof completedAtMs === 'number' && Number.isFinite(completedAtMs) ? completedAtMs : nowMs;
  if ((spRt.ackedCompletedAt.get(id) || 0) >= ts) return;
  const recentClick = spRt.recentClickAckMs.get(id) || 0;
  if (recentClick > 0 && nowMs - recentClick <= 3000) {
    spAcknowledgeCompleted(id, nowMs);
    return;
  }
  if (nowMs - ts > SP_COMPLETED_TTL_MS) return;
  const existing = spRt.completedSessions.get(id);
  if (existing && existing.completedAtMs >= ts) return;

  const currentId = spGetCurrentConversationId();
  const focused = spIsWindowFocused();
  const isCurrent = Boolean(currentId && currentId === id);
  spRt.completedSessions.set(id, {
    completedAtMs: ts,
    durationMs: typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : null,
    autoClearAtMs: isCurrent && focused ? nowMs + SP_FOCUSED_COMPLETED_HOLD_MS : null,
    completedOnBlur: isCurrent && !focused
  });
  spPersistCompleted();
}

export function spSetDockCollapsed(next: boolean): void {
  spRt.dockCollapsed = Boolean(next);
  spRt.dockUserToggled = true;
  try { localStorage.setItem(SP_DOCK_COLLAPSED_KEY, String(spRt.dockCollapsed)); } catch {}
  if (!spRt.dockCollapsed) spRt.hideDockPopover(true);
  spRt.scheduleSync();
}

export function spSetDockFilter(next: SpotlightDockFilter): void {
  const safe: SpotlightDockFilter = next === 'todo' || next === 'running' ? next : 'all';
  if (spRt.dockFilter === safe) return;
  spRt.dockFilter = safe;
  try { localStorage.setItem(SP_DOCK_FILTER_KEY, safe); } catch {}
  spRt.scheduleSync();
}

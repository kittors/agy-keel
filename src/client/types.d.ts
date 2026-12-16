import type { HostStoreActivity } from './spotlight/host-store.ts';
import type { SpotlightCfg, SpotlightDockFilter, SpotlightRuntime, SpotlightSession } from './spotlight/state.ts';
import type { spCopyText } from './spotlight/utils.ts';
import type { KeelConfig } from '../types/config.ts';

export interface SpotlightDockBridge {
  rt: SpotlightRuntime;
  getCfg: () => SpotlightCfg;
  getCurrentId: () => string;
  collectDockSessions: (resolvedById: Map<string, SpotlightSession>, hostActiveMap: Map<string, HostStoreActivity>, nowMs: number, cfg: SpotlightCfg) => SpotlightSession[];
  filterDockSessions: (items: SpotlightSession[], filter: SpotlightDockFilter) => { list: SpotlightSession[]; isRecentFallback: boolean };
  ackCompleted: (id: string, nowMs?: number) => void;
  ackAllCompleted: (ids: string[], nowMs?: number) => void;
  setCollapsed: (next: boolean) => void;
  setFilter: (next: SpotlightDockFilter) => void;
  copyText: typeof spCopyText;
  formatAgo: (tsMs: unknown, nowMs: number, isEn: boolean) => string;
  formatCompact: (ms: unknown) => string;
  formatProject: (session: SpotlightSession | null | undefined) => string;
  scheduleSync: () => void;
}

export interface HostStore {
  getState?: () => Record<string, unknown>;
  dispatch?: (action: Record<string, unknown>) => unknown;
}

export interface HostRouter {
  navigate?: (opts: Record<string, unknown>) => unknown;
  state?: { location?: unknown };
}

export interface HostHandles {
  store: HostStore | null;
  router: HostRouter | null;
}

export interface HiddenNativeNode {
  node: HTMLElement;
  prevDisplay: string;
}

export interface SettingsHandoff {
  settingsActive: boolean;
  hiddenNativeNodes: HiddenNativeNode[];
}

export interface KeelClientBoot {
  version?: string;
  hash?: string;
  baseUrl: string;
  pluginBaseUrl?: string;
  token: string;
  activeSlices?: string[];
  config: KeelConfig;
  customCss?: string;
  i18nDict?: Record<string, string> | null;
}

export interface KeelClientState {
  config?: KeelConfig;
  spotlight?: {
    sessions?: Array<Record<string, unknown>>;
    counts?: { running?: number; waiting?: number; completed?: number };
  } | null;
  quota?: {
    available?: boolean;
    fiveHourRemaining?: number | null;
    weeklyRemaining?: number | null;
    codex?: {
      available?: boolean;
      fiveHourRemaining?: number | null;
      weeklyRemaining?: number | null;
    } | null;
  } | null;
  memory?: {
    status?: string;
    ag_total_mb?: number;
    self_mem_mb?: number;
  } | null;
  [key: string]: unknown;
}

export type FastMutateCallback = (mutations: MutationRecord[]) => void;

export interface KeelClientSlice {
  init?: (api: KeelClientApi, boot: KeelClientBoot | null, state: KeelClientState) => void;
  onState?: (state: KeelClientState, boot: KeelClientBoot | null) => void;
  onTick?: (state: KeelClientState, boot: KeelClientBoot | null) => void;
  dispose?: () => void;
}

export interface KeelClientApi {
  hash: string;
  EXT_ROOT: string;
  injectStyle(id: string, css: string): void;
  apiFetch<T = Record<string, unknown>>(path: string, opts?: RequestInit): Promise<T | null>;
  openSidecarDrawer(route?: string): void;
  openNativeSettingsToKeel(cat?: string): void;
  activateSettingsView(cat?: string): void;
  deactivateSettingsView(): void;
  isSettingsOpen(): boolean;
  getHostHandles(): HostHandles;
  registerSlice(name: string, slice: KeelClientSlice): void;
  unregisterSlice(name: string): void;
  markRemoteSlice(name: string, hash: string): void;
  getRemoteSliceMap(): Record<string, string>;
  registerFastMutate(fnOrKey: FastMutateCallback | string, maybeFn?: FastMutateCallback): void;
  unregisterFastMutate(fnOrKey: FastMutateCallback | string): void;
  mergeI18nDict?: (patch: Record<string, string>) => void;
  addI18nRules?: (rules: Array<[RegExp, (m: RegExpExecArray, tr: (s: string) => string | null, isAttr?: boolean) => string]>) => void;
  setI18nTemplates?: (pairs: Array<readonly [string, string]>) => void;
  matchI18nTemplate?: (normText: string, tr: (s: string) => string | null, isAttr?: boolean) => string | null;
  getPendingI18nTemplates?: () => Array<readonly [string, string]> | null;
  triggerI18nSweep?: () => void;
  applyState(patch: Partial<KeelClientState>): void;
  getBoot(): KeelClientBoot | null;
  getState(): KeelClientState;
  navigateToConversation?: (id: string) => void;
  spotlightBridge?: SpotlightDockBridge;
  boot(bootCfg: KeelClientBoot, initialState?: KeelClientState): void;
  dispose(opts?: { preserveSettings?: boolean }): void;
}

declare global {
  interface Window {
    __AGY_KEEL__?: KeelClientApi;
    __AGY_KEEL_SETTINGS_HANDOFF__?: SettingsHandoff;
  }
}

export {};

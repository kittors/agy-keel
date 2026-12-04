import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ConfigStore } from '../types/config.ts';
import type { HostProcessInfo } from './cdp-host-process.ts';
import {
  buildCleanHostEnv,
  detectHostProcess,
  parseDarwinHostProcessLine,
  parseLinuxHostProcessLine,
  parsePsElapsedSec,
  spawnDetachedHostRelaunch
} from './cdp-host-process.ts';
import type { SharedCdpHub } from './cdp-hub.ts';
import { atomicWriteJson } from './config.ts';
import { CDP_BOOTSTRAP_STATE_PATH } from './paths.ts';

export type { HostProcessInfo };
export {
  buildCleanHostEnv,
  detectHostProcess,
  parseDarwinHostProcessLine,
  parseLinuxHostProcessLine,
  parsePsElapsedSec,
  spawnDetachedHostRelaunch
};

export const COLD_START_MAX_UPTIME_SEC = 55;
export const RELAUNCH_COOLDOWN_MS = 120_000;

export interface CdpBootstrapState {
  lastAttemptAtMs: number;
  lastAttemptHostPid: number;
  consecutiveFailures: number;
  lastResult: string;
  lastCheckedAtMs: number;
}

export interface AutoRelaunchEvalInput {
  enabled: boolean;
  cdpReachable: boolean;
  hostProc: HostProcessInfo | null;
  activeRunningCount: number;
  state: CdpBootstrapState;
  nowMs: number;
  coldStartMaxUptimeSec?: number;
  cooldownMs?: number;
}

export interface AutoRelaunchDecision {
  shouldRelaunch: boolean;
  reason: string;
  resetState?: boolean;
  incrementFailure?: boolean;
}

const DEFAULT_STATE: CdpBootstrapState = {
  lastAttemptAtMs: 0,
  lastAttemptHostPid: 0,
  consecutiveFailures: 0,
  lastResult: 'idle',
  lastCheckedAtMs: 0
};

export function evaluateAutoRelaunch(input: AutoRelaunchEvalInput): AutoRelaunchDecision {
  const {
    enabled,
    cdpReachable,
    hostProc,
    activeRunningCount,
    state,
    nowMs,
    coldStartMaxUptimeSec = COLD_START_MAX_UPTIME_SEC,
    cooldownMs = RELAUNCH_COOLDOWN_MS
  } = input;

  if (cdpReachable) return { shouldRelaunch: false, reason: 'cdp_ready', resetState: true };
  if (!enabled) return { shouldRelaunch: false, reason: 'skipped_disabled' };
  if (!hostProc) return { shouldRelaunch: false, reason: 'host_not_found' };
  if (hostProc.hasRemoteDebugArg) return { shouldRelaunch: false, reason: 'already_has_flag' };
  if (hostProc.uptimeSec > coldStartMaxUptimeSec) return { shouldRelaunch: false, reason: 'skipped_not_cold' };
  if (activeRunningCount > 0) return { shouldRelaunch: false, reason: 'skipped_busy' };

  const elapsed = state.lastAttemptAtMs > 0 ? Math.max(0, nowMs - state.lastAttemptAtMs) : Number.POSITIVE_INFINITY;
  if (state.lastAttemptHostPid === hostProc.pid && elapsed < cooldownMs) {
    return { shouldRelaunch: false, reason: 'already_attempted_pid' };
  }
  if (elapsed < cooldownMs) {
    return { shouldRelaunch: false, reason: 'cooldown_blocked', incrementFailure: true };
  }
  if (state.consecutiveFailures >= 2 && elapsed < cooldownMs * 5) {
    return { shouldRelaunch: false, reason: 'cooldown_blocked' };
  }
  return { shouldRelaunch: true, reason: 'cold_start_missing_cdp' };
}

export function readBootstrapState(statePath = CDP_BOOTSTRAP_STATE_PATH): CdpBootstrapState {
  try {
    if (!existsSync(statePath)) return { ...DEFAULT_STATE };
    const raw = JSON.parse(readFileSync(statePath, 'utf8')) as Partial<CdpBootstrapState>;
    return {
      lastAttemptAtMs: Number(raw.lastAttemptAtMs) || 0,
      lastAttemptHostPid: Number(raw.lastAttemptHostPid) || 0,
      consecutiveFailures: Number(raw.consecutiveFailures) || 0,
      lastResult: typeof raw.lastResult === 'string' ? raw.lastResult : 'idle',
      lastCheckedAtMs: Number(raw.lastCheckedAtMs) || 0
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function writeBootstrapState(state: CdpBootstrapState, statePath = CDP_BOOTSTRAP_STATE_PATH): void {
  try {
    mkdirSync(dirname(statePath), { recursive: true, mode: 0o700 });
    atomicWriteJson(statePath, state);
  } catch {}
}

export interface CdpBootstrapOptions {
  cdpHub: SharedCdpHub;
  configStore: ConfigStore;
  getActiveRunningCount?: () => number;
  statePath?: string;
  detectHost?: () => Promise<HostProcessInfo | null>;
  spawnRelaunch?: typeof spawnDetachedHostRelaunch;
}

export function createCdpBootstrap({
  cdpHub,
  configStore,
  getActiveRunningCount = () => 0,
  statePath = CDP_BOOTSTRAP_STATE_PATH,
  detectHost = () => detectHostProcess(),
  spawnRelaunch = spawnDetachedHostRelaunch
}: CdpBootstrapOptions) {
  let state: CdpBootstrapState = readBootstrapState(statePath);
  let lastDecisionReason = state.lastResult || 'idle';
  let relaunchTriggered = false;
  let startupTimers: Array<ReturnType<typeof setTimeout>> = [];

  function persist(next: Partial<CdpBootstrapState>): void {
    state = { ...state, ...next };
    writeBootstrapState(state, statePath);
  }

  function markCdpReady(): void {
    lastDecisionReason = 'cdp_ready';
    if (state.consecutiveFailures !== 0 || state.lastAttemptAtMs !== 0 || state.lastResult !== 'cdp_ready') {
      persist({
        lastAttemptAtMs: 0,
        lastAttemptHostPid: 0,
        consecutiveFailures: 0,
        lastResult: 'cdp_ready',
        lastCheckedAtMs: Date.now()
      });
    }
  }

  async function evaluateAndMaybeRelaunch(prefetchedHost?: HostProcessInfo | null): Promise<{ triggered: boolean; reason: string }> {
    if (relaunchTriggered) return { triggered: false, reason: 'relaunching' };
    const pages = await cdpHub.listPages().catch(() => ({ available: false, port: null, targets: [] }));
    if (pages.available) {
      markCdpReady();
      return { triggered: false, reason: 'cdp_ready' };
    }
    const cfg = configStore.get();
    const hostProc = prefetchedHost !== undefined ? prefetchedHost : await detectHost();
    const activeRunningCount = Math.max(0, Number(getActiveRunningCount()) || 0);
    const nowMs = Date.now();
    const decision = evaluateAutoRelaunch({
      enabled: Boolean(cfg.autoRelaunchWithCdp),
      cdpReachable: false,
      hostProc,
      activeRunningCount,
      state,
      nowMs
    });
    lastDecisionReason = decision.reason;
    if (!decision.shouldRelaunch || !hostProc) {
      persist({
        lastResult: decision.reason,
        lastCheckedAtMs: nowMs,
        consecutiveFailures: decision.incrementFailure ? state.consecutiveFailures + 1 : state.consecutiveFailures
      });
      return { triggered: false, reason: decision.reason };
    }
    relaunchTriggered = true;
    persist({
      lastAttemptAtMs: nowMs,
      lastAttemptHostPid: hostProc.pid,
      lastResult: 'relaunching',
      lastCheckedAtMs: nowMs
    });
    const launched = spawnRelaunch({
      hostProc,
      gomemlimit: cfg.memory.gomemlimit,
      gogc: cfg.memory.gogc,
      initialDelaySec: 0.15
    });
    if (!launched.ok) {
      relaunchTriggered = false;
      lastDecisionReason = 'relaunch_failed';
      persist({ consecutiveFailures: state.consecutiveFailures + 1, lastResult: 'relaunch_failed', lastCheckedAtMs: Date.now() });
      return { triggered: false, reason: launched.error || 'relaunch_failed' };
    }
    return { triggered: true, reason: 'relaunching' };
  }

  function scheduleStartupCheck(fastDelayMs = 900, retryDelayMs = 2200): void {
    stop();
    const t1 = setTimeout(() => {
      void (async () => {
        const first = await cdpHub.listPages().catch(() => ({ available: false, port: null, targets: [] }));
        if (first.available) {
          markCdpReady();
          return;
        }
        // 主进程启动参数本身未带 --remote-debugging-port 时不可能凭空出现端口，直接极速触发
        const hostProc = await detectHost();
        if (hostProc && !hostProc.hasRemoteDebugArg) {
          await evaluateAndMaybeRelaunch(hostProc);
          return;
        }
        const t2 = setTimeout(() => { void evaluateAndMaybeRelaunch(); }, retryDelayMs);
        t2.unref?.();
        startupTimers.push(t2);
      })();
    }, fastDelayMs);
    t1.unref?.();
    startupTimers.push(t1);
  }

  async function triggerManualRelaunch({ allowBusy = false } = {}): Promise<{ ok: boolean; error?: string; hostPid?: number; appPath?: string; busy?: boolean }> {
    const activeRunningCount = Math.max(0, Number(getActiveRunningCount()) || 0);
    if (activeRunningCount > 0 && !allowBusy) {
      return { ok: false, busy: true, error: `当前有 ${activeRunningCount} 个正在运行中的会话，请确认是否继续重启` };
    }
    const hostProc = await detectHost();
    if (!hostProc) return { ok: false, error: '未检测到正在运行的 Antigravity 桌面主进程' };
    const cfg = configStore.get();
    relaunchTriggered = true;
    lastDecisionReason = 'manual_relaunching';
    persist({
      lastAttemptAtMs: Date.now(),
      lastAttemptHostPid: hostProc.pid,
      consecutiveFailures: 0,
      lastResult: 'manual_relaunching',
      lastCheckedAtMs: Date.now()
    });
    const launched = spawnRelaunch({ hostProc, gomemlimit: cfg.memory.gomemlimit, gogc: cfg.memory.gogc });
    if (!launched.ok) {
      relaunchTriggered = false;
      return { ok: false, error: launched.error || '触发重启失败' };
    }
    return { ok: true, hostPid: hostProc.pid, appPath: hostProc.appPath };
  }

  function stop(): void {
    for (const t of startupTimers) clearTimeout(t);
    startupTimers = [];
  }

  function getStatus() {
    return {
      autoRelaunchEnabled: Boolean(configStore.get().autoRelaunchWithCdp),
      lastResult: lastDecisionReason,
      consecutiveFailures: state.consecutiveFailures,
      relaunching: relaunchTriggered,
      supported: ['darwin', 'linux', 'win32'].includes(process.platform)
    };
  }

  return { scheduleStartupCheck, evaluateAndMaybeRelaunch, triggerManualRelaunch, markCdpReady, getStatus, stop };
}

export type CdpBootstrapController = ReturnType<typeof createCdpBootstrap>;

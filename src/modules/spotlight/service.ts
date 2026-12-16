import { isHubPageTarget, withCdpSession, type SharedCdpHub } from '../../core/cdp-hub.ts';
import { ANTIGRAVITY_DIR } from '../../core/paths.ts';
import type { ConfigStore } from '../../types/config.ts';
import { createSessionTracker, type TrackerTelemetryBridge } from './session-tracker.ts';
import { readConversationTaskProgress, type TaskProgressSnapshot } from './task-progress.ts';

export function createSpotlightModule({
  configStore,
  cdpHub,
  getTelemetryStore
}: {
  configStore: ConfigStore;
  cdpHub?: SharedCdpHub | null;
  getTelemetryStore?: () => TrackerTelemetryBridge | null;
}) {
  let tracker: ReturnType<typeof createSessionTracker> | null = null;
  let latest: { updatedAtMs: number; apiAvailable: boolean; counts: { active: number; waiting: number; completed: number; total: number }; sessions: Array<{ id: string; [key: string]: unknown }> } = {
    updatedAtMs: 0,
    apiAvailable: false,
    counts: { active: 0, waiting: 0, completed: 0, total: 0 },
    sessions: []
  };
  let timer: ReturnType<typeof setInterval> | null = null;

  async function refresh(forceApi = false) {
    if (!tracker) return latest;
    const cfg = configStore.get();
    const lang = cfg.language === 'en-US' ? 'en-US' : 'zh-CN';
    latest = await tracker.snapshot({ lang, forceApi });
    return latest;
  }

  async function focusConversation(id: string) {
    if (!id || !cdpHub) return { ok: false, reason: 'cdp_unavailable' };
    tracker?.acknowledgeCompleted(id);
    const { available, targets } = await cdpHub.listPages();
    if (!available) return { ok: false, reason: 'cdp_unavailable' };
    const hub = targets.find(isHubPageTarget);
    if (!hub?.webSocketDebuggerUrl) return { ok: false, reason: 'hub_not_found' };
    try {
      await withCdpSession(hub.webSocketDebuggerUrl, async ({ send }) => {
        await send('Runtime.evaluate', {
          expression: `window.__AGY_KEEL__?.navigateToConversation?.(${JSON.stringify(id)})`,
          returnByValue: true
        });
      }, 2500);
      return { ok: true, id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'focus_failed' };
    }
  }

  function stopTimer(): void {
    if (timer) { clearInterval(timer); timer = null; }
  }

  async function start(): Promise<void> {
    tracker = createSessionTracker({
      appDataDir: ANTIGRAVITY_DIR,
      telemetryStore: typeof getTelemetryStore === 'function' ? getTelemetryStore() : null
    });
    await refresh(true).catch(() => {});
    stopTimer();
    timer = setInterval(() => { refresh(false).catch(() => {}); }, 4500);
    timer.unref?.();
  }

  async function dispose(): Promise<void> {
    stopTimer();
    tracker?.clearCache();
    tracker = null;
  }

  return {
    start,
    dispose,
    refresh,
    focusConversation,
    requestPriorityTelemetry(id: string) {
      tracker?.requestPriorityTelemetry(id);
      return getTelemetryStore?.()?.getSessionSummary?.(id) || null;
    },
    acknowledgeCompleted(id: string) {
      tracker?.acknowledgeCompleted(id);
    },
    acknowledgeAllCompleted(): number {
      return tracker?.acknowledgeAllCompleted() || 0;
    },
    getTaskProgress(id: string): TaskProgressSnapshot | null {
      const cfg = configStore.get();
      const lang = cfg.language === 'en-US' ? 'en-US' : 'zh-CN';
      const liveSession = latest.sessions.find(s => s.id === id) || null;
      const telemetry = (getTelemetryStore?.()?.getSessionSummary?.(id) as Record<string, unknown> | null) || null;
      return readConversationTaskProgress({
        appDataDir: ANTIGRAVITY_DIR,
        conversationId: id,
        lang,
        liveSession,
        telemetry
      });
    },
    getSnapshot: () => latest,
    getActiveDockItems() {
      return latest.sessions.filter(s => s.status === 'waiting' || s.status === 'running' || s.status === 'completed');
    }
  };
}

export type SpotlightModule = ReturnType<typeof createSpotlightModule>;

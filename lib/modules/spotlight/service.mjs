import { isHubPageTarget, withCdpSession } from '../../core/cdp-hub.mjs';
import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';
import { createSessionTracker } from './session-tracker.mjs';

export function createSpotlightModule({ configStore, cdpHub, getTelemetryStore }) {
  let tracker = null;
  let latest = { updatedAtMs: 0, apiAvailable: false, counts: { active: 0, waiting: 0, completed: 0, total: 0 }, sessions: [] };
  let timer = null;

  async function refresh(forceApi = false) {
    if (!tracker) return latest;
    const cfg = configStore.get();
    const lang = cfg.language === 'en-US' ? 'en-US' : 'zh-CN';
    latest = await tracker.snapshot({ lang, forceApi });
    return latest;
  }

  async function focusConversation(id) {
    if (!id || !cdpHub) return { ok: false, reason: 'cdp_unavailable' };
    tracker?.acknowledgeCompleted(id);
    const { available, targets } = await cdpHub.listPages();
    if (!available) return { ok: false, reason: 'cdp_unavailable' };
    const hub = targets.find(isHubPageTarget);
    if (!hub) return { ok: false, reason: 'hub_not_found' };
    try {
      await withCdpSession(hub.webSocketDebuggerUrl, async ({ send }) => {
        await send('Runtime.evaluate', {
          expression: `window.__AGY_KEEL__?.navigateToConversation?.(${JSON.stringify(id)})`,
          returnByValue: true
        });
      }, 2500);
      return { ok: true, id };
    } catch (err) {
      return { ok: false, error: err?.message || 'focus_failed' };
    }
  }

  async function start() {
    tracker = createSessionTracker({
      appDataDir: ANTIGRAVITY_DIR,
      telemetryStore: typeof getTelemetryStore === 'function' ? getTelemetryStore() : null
    });
    await refresh(true).catch(() => {});
    stopTimer();
    timer = setInterval(() => { refresh(false).catch(() => {}); }, 4500);
    timer.unref?.();
  }

  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  async function dispose() {
    stopTimer();
    tracker?.clearCache();
    tracker = null;
  }

  return {
    start,
    dispose,
    refresh,
    focusConversation,
    requestPriorityTelemetry(id) {
      tracker?.requestPriorityTelemetry(id);
      return getTelemetryStore?.()?.getSessionSummary?.(id) || null;
    },
    acknowledgeCompleted(id) {
      tracker?.acknowledgeCompleted(id);
    },
    getSnapshot: () => latest,
    getActiveDockItems() {
      return latest.sessions.filter(s => s.status === 'waiting' || s.status === 'running' || s.status === 'completed');
    }
  };
}

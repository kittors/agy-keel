import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';
import { createSessionTracker } from './session-tracker.mjs';

export function createSpotlightModule({ configStore, getTelemetryStore }) {
  let tracker = null;
  let latest = { updatedAtMs: 0, counts: { active: 0, waiting: 0, completed: 0, total: 0 }, sessions: [] };
  let timer = null;

  async function refresh(forceApi = false) {
    if (!tracker) return latest;
    const cfg = configStore.get();
    const lang = cfg.language === 'en-US' ? 'en-US' : 'zh-CN';
    latest = await tracker.snapshot({ lang, forceApi });
    return latest;
  }

  async function start() {
    tracker = createSessionTracker({
      appDataDir: ANTIGRAVITY_DIR,
      telemetryStore: typeof getTelemetryStore === 'function' ? getTelemetryStore() : null
    });
    await refresh(true).catch(() => {});
    stopTimer();
    timer = setInterval(() => {
      refresh(false).catch(() => {});
    }, 4500);
    timer.unref?.();
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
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
    getSnapshot() {
      return latest;
    },
    getActiveDockItems() {
      return latest.sessions.filter(s => s.status === 'waiting' || s.status === 'running' || s.status === 'completed');
    }
  };
}

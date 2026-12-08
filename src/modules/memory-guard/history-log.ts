import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { atomicWriteJson } from '../../core/config.ts';
import { ALERTS_LOG_PATH, METRICS_LOG_PATH, NOTIFY_STATE_PATH, ensureKeelDirs } from '../../core/paths.ts';
import type { MemoryGuardConfig } from '../../types/config.ts';
import type { MemorySnapshot } from '../../types/memory.ts';
import { sanitizeMetricHistory } from './parsers.ts';

export interface MetricHistoryPoint {
  ts: number;
  timestamp: string;
  ag_total_mb: number;
  ls_mem_mb: number;
  ls_fds: number;
  self_mem_mb: number;
}

export function appendMemoryAlert(level: string, message: string): void {
  try {
    ensureKeelDirs();
    appendFileSync(ALERTS_LOG_PATH, `[${new Date().toISOString()}] [${level}] ${message}\n`, { mode: 0o600 });
  } catch {}
}

export function getRecentMemoryAlerts(limit = 15): string[] {
  if (!existsSync(ALERTS_LOG_PATH)) return [];
  try {
    return readFileSync(ALERTS_LOG_PATH, 'utf8').split(/\r?\n/).filter(Boolean).slice(-limit).reverse();
  } catch {
    return [];
  }
}

export function maybeNotifyMemoryAlert(memCfg: MemoryGuardConfig, key: string, title: string, subtitle: string, body: string): void {
  if (process.platform !== 'darwin' || !memCfg?.enableNotifications) return;
  let state: { last_notify_ts?: Record<string, number> } = { last_notify_ts: {} };
  try {
    if (existsSync(NOTIFY_STATE_PATH)) state = JSON.parse(readFileSync(NOTIFY_STATE_PATH, 'utf8')) || state;
  } catch {}
  const nowSec = Date.now() / 1000;
  const lastTs = Number(state.last_notify_ts?.[key] || 0);
  if (nowSec - lastTs < Number(memCfg.notifyCooldownSec || 3600)) return;
  state.last_notify_ts = { ...(state.last_notify_ts || {}), [key]: nowSec };
  try { atomicWriteJson(NOTIFY_STATE_PATH, state); } catch {}
  const sTitle = String(title).replace(/"/g, "'");
  const sSub = String(subtitle).replace(/"/g, "'");
  const sBody = String(body).replace(/"/g, "'").slice(0, 180);
  execFile('osascript', ['-e', `display notification "${sBody}" with title "${sTitle}" subtitle "${sSub}"`], { timeout: 5000 }, () => {});
}

export function loadMetricHistory(): MetricHistoryPoint[] {
  if (!existsSync(METRICS_LOG_PATH)) return [];
  try {
    const raw = readFileSync(METRICS_LOG_PATH, 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(-80)
      .map(l => { try { return JSON.parse(l) as MetricHistoryPoint; } catch { return null; } })
      .filter((x): x is MetricHistoryPoint => Boolean(x));
    return sanitizeMetricHistory(raw).slice(-60);
  } catch {
    return [];
  }
}

export function appendMetricHistoryPoint(history: MetricHistoryPoint[], snap: MemorySnapshot, memCfg: MemoryGuardConfig): MetricHistoryPoint[] {
  // macOS 非真实 footprint 降级帧绝不污染历史趋势
  if (snap.mem_source && snap.mem_source !== 'footprint') return history;
  const point: MetricHistoryPoint = {
    ts: snap.ts,
    timestamp: snap.timestamp,
    ag_total_mb: snap.ag_total_mb,
    ls_mem_mb: snap.language_server?.mem_mb || 0,
    ls_fds: snap.language_server?.total_fds || 0,
    self_mem_mb: snap.self_mem_mb || 0
  };
  const next = sanitizeMetricHistory(history.length >= 60 ? [...history.slice(-59), point] : [...history, point]);
  try {
    ensureKeelDirs();
    appendFileSync(METRICS_LOG_PATH, `${JSON.stringify(point)}\n`, { mode: 0o600 });
    if (statSync(METRICS_LOG_PATH).size > 384 * 1024) {
      const cutoff = Math.floor(Date.now() / 1000) - Number(memCfg?.metricsRetentionDays || 7) * 86400;
      const kept = readFileSync(METRICS_LOG_PATH, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .filter(ln => { try { return ((JSON.parse(ln) as { ts?: number }).ts || 0) >= cutoff; } catch { return false; } });
      writeFileSync(METRICS_LOG_PATH, kept.length ? `${kept.join('\n')}\n` : '', { mode: 0o600 });
    }
  } catch {}
  return next;
}

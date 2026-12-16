import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteJson } from '../../core/config.ts';
import type { AccountTimelineEntry, LocalQuotaSample, QuotaCheckpoint, TierInput } from './accounts.ts';
import { FIVE_HOURS_MS, normalizeEmail, quotaGroupDisplayTitle, quotaPoolKeyOf, SEVEN_DAYS_MS } from './accounts.ts';
import type { LiveQuotaInput } from './query-quota.ts';
import type { SqliteDb } from './sqlite.ts';

const MAX_CHECKPOINTS_PER_BUCKET = 48;
const MAX_SAVED_BUCKETS = 32;
const RESET_SHIFT_TOLERANCE_MS = 5 * 60_000;
const REBOUND_THRESHOLD = 0.08;
const REBOUND_FULL_THRESHOLD = 0.05;
const MIN_CHECKPOINT_INTERVAL_MS = 3 * 60_000;

export interface ActiveInterval {
  startMs: number;
  endMs: number;
}

interface StoredAccountItem {
  email: string;
  name: string;
  tier: TierInput | null;
  lastSeenMs: number;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function bootstrapAccountTimelineFromDb(
  db: SqliteDb | null,
  appDataDir: string,
  currentEmail = '',
  nowMs = Date.now()
): AccountTimelineEntry[] {
  const keelDir = join(appDataDir, 'keel');
  const tlPath = join(keelDir, 'account-timeline.json');
  const existing = readJsonSafe<AccountTimelineEntry[]>(tlPath, []);
  if (Array.isArray(existing) && existing.length > 0) return existing;

  const derived: AccountTimelineEntry[] = [];
  if (db) {
    try {
      const rows = db.prepare(`
        SELECT account_email AS email, MIN(ts_ms) AS firstTs, MAX(ts_ms) AS lastTs
        FROM requests
        WHERE account_email != '' AND is_duplicate = 0
        GROUP BY account_email
        ORDER BY lastTs ASC
      `).all();
      for (const r of rows) {
        const email = normalizeEmail(r.email);
        const firstTs = Number(r.firstTs) || 0;
        if (email && firstTs > 0) derived.push({ email, sinceMs: Math.round(firstTs) });
      }
      // 修正多账号交替时的最后切换点：若存在更晚开始的账号区间，按该账号晚于前一账号末次时间后的首条记录定位切换点
      if (rows.length >= 2) {
        derived.length = 0;
        const ordered = rows
          .map(r => ({ email: normalizeEmail(r.email), firstTs: Number(r.firstTs) || 0, lastTs: Number(r.lastTs) || 0 }))
          .filter(r => r.email && r.lastTs > 0)
          .sort((a, b) => a.lastTs - b.lastTs);
        for (let i = 0; i < ordered.length; i++) {
          const cur = ordered[i];
          if (i === 0) {
            derived.push({ email: cur.email, sinceMs: Math.round(cur.firstTs) });
          } else {
            const prevEnd = ordered[i - 1].lastTs;
            const afterRow = db.prepare(
              'SELECT MIN(ts_ms) AS switchTs FROM requests WHERE account_email = ? AND ts_ms > ? AND is_duplicate = 0'
            ).get(cur.email, prevEnd);
            const switchTs = Number(afterRow?.switchTs) || Math.max(prevEnd + 1000, cur.firstTs);
            derived.push({ email: cur.email, sinceMs: Math.round(switchTs) });
          }
        }
      }
    } catch {}
  }

  const normCur = normalizeEmail(currentEmail);
  if (normCur) {
    const tail = derived[derived.length - 1];
    if (!tail || tail.email !== normCur) {
      derived.push({ email: normCur, sinceMs: nowMs });
    }
  }

  if (derived.length > 0) {
    try {
      mkdirSync(keelDir, { recursive: true, mode: 0o700 });
      atomicWriteJson(tlPath, derived);
    } catch {}
  }
  return derived;
}

export function syncAccountIdentityAndBackfill(
  db: SqliteDb | null,
  appDataDir: string,
  liveQuota: LiveQuotaInput | null,
  nowMs = Date.now()
): AccountTimelineEntry[] {
  const email = normalizeEmail(liveQuota?.email);
  const keelDir = join(appDataDir, 'keel');
  const timeline = bootstrapAccountTimelineFromDb(db, appDataDir, email, nowMs);
  if (!email) return timeline;

  mkdirSync(keelDir, { recursive: true, mode: 0o700 });

  // 1) 更新 accounts.json
  const acctPath = join(keelDir, 'accounts.json');
  const rawAccts = readJsonSafe<{ accounts?: StoredAccountItem[] }>(acctPath, { accounts: [] });
  const list = Array.isArray(rawAccts?.accounts) ? [...rawAccts.accounts] : [];
  const idx = list.findIndex(a => normalizeEmail(a?.email) === email);
  const nextEntry: StoredAccountItem = {
    email,
    name: String(liveQuota?.name || (idx >= 0 ? list[idx].name : '') || '').trim(),
    tier: liveQuota?.userTier || (idx >= 0 ? list[idx].tier : null) || null,
    lastSeenMs: nowMs
  };
  let acctChanged = idx < 0
    || list[idx].name !== nextEntry.name
    || JSON.stringify(list[idx].tier) !== JSON.stringify(nextEntry.tier)
    || (nowMs - (list[idx].lastSeenMs || 0) > 10 * 60_000);
  if (idx >= 0) list[idx] = nextEntry;
  else list.push(nextEntry);
  if (acctChanged) {
    try { atomicWriteJson(acctPath, { accounts: list }); } catch {}
  }

  // 2) 更新 account-timeline.json（仅切号时追加）
  const tlPath = join(keelDir, 'account-timeline.json');
  const tail = timeline[timeline.length - 1];
  if (!tail || tail.email !== email) {
    timeline.push({ email, sinceMs: nowMs });
    if (timeline.length > 120) timeline.splice(0, timeline.length - 120);
    try { atomicWriteJson(tlPath, timeline); } catch {}
  }

  // 3) 回填该账号最后切换时间之后的空邮箱请求（避免卸载旧插件后的归属断层）
  const activeSince = timeline[timeline.length - 1]?.email === email ? timeline[timeline.length - 1].sinceMs : 0;
  if (db && activeSince > 0) {
    try {
      db.prepare("UPDATE requests SET account_email = ? WHERE account_email = '' AND ts_ms >= ?").run(email, activeSince);
    } catch {}
  }

  return timeline;
}

export function computeAccountActiveIntervals(
  timeline: readonly AccountTimelineEntry[],
  accountEmail: string,
  startMs: number,
  endMs: number
): { intervals: ActiveInterval[]; switchedInWindow: boolean } {
  const email = normalizeEmail(accountEmail);
  if (!email || timeline.length === 0) {
    return { intervals: [{ startMs, endMs }], switchedInWindow: false };
  }
  const EDGE_TOLERANCE_MS = 5 * 60_000;
  const intervals: ActiveInterval[] = [];
  let switchedInWindow = false;
  for (let i = 0; i < timeline.length; i++) {
    const segStart = timeline[i].sinceMs;
    const segEnd = i + 1 < timeline.length ? timeline[i + 1].sinceMs : endMs;
    const isTarget = timeline[i].email === email;
    const lo = Math.max(startMs, segStart);
    const hi = Math.min(endMs, segEnd);
    if (isTarget) {
      // 允许在周期起点前 5 分钟内切入本账号（例如切号即开启新周限额），不视为周期中途切号干扰
      if (segStart > startMs + EDGE_TOLERANCE_MS && segStart < endMs) switchedInWindow = true;
      if (hi > lo) intervals.push({ startMs: lo, endMs: hi });
    } else if (hi > startMs + EDGE_TOLERANCE_MS && hi > lo) {
      // 其他账号在周期起点 5 分钟之后仍处于活跃态，说明本窗口确实存在跨账号切换
      switchedInWindow = true;
    }
  }
  if (intervals.length === 0) return { intervals: [{ startMs, endMs }], switchedInWindow };
  return { intervals, switchedInWindow };
}

function compactCheckpoints(cps: readonly QuotaCheckpoint[], maxCount = MAX_CHECKPOINTS_PER_BUCKET): QuotaCheckpoint[] {
  if (cps.length <= maxCount) return [...cps];
  const recentKeep = Math.min(24, Math.floor(maxCount / 2));
  const head = cps.slice(0, cps.length - recentKeep);
  const tail = cps.slice(-recentKeep);
  const headBudget = Math.max(2, maxCount - tail.length);
  if (head.length <= headBudget) return [...head, ...tail];
  // 永远保留本纪元最早锚点，对中间历史均匀抽稀，避免周期起点被高频点冲掉
  const picked: QuotaCheckpoint[] = [head[0]];
  const slots = headBudget - 1;
  const step = (head.length - 1) / Math.max(1, slots);
  for (let i = 1; i <= slots; i++) {
    const idx = Math.min(head.length - 1, Math.round(i * step));
    if (picked[picked.length - 1] !== head[idx]) picked.push(head[idx]);
  }
  return [...picked, ...tail];
}

function isRealQuotaRebound(prevFrac: number | null, nextFrac: number): boolean {
  if (prevFrac == null) return false;
  const gain = nextFrac - prevFrac;
  return gain >= REBOUND_THRESHOLD || (nextFrac >= 0.99 && gain >= REBOUND_FULL_THRESHOLD);
}

function sanitizeLegacyFalseRebounds(prev: LocalQuotaSample | undefined): {
  checkpoints: QuotaCheckpoint[];
  reboundAtMs: number | null;
  cleaned: boolean;
} {
  const rawCps = Array.isArray(prev?.checkpoints) ? [...prev.checkpoints] : [];
  let reboundAtMs = Number.isFinite(prev?.reboundAtMs) ? Number(prev!.reboundAtMs) : null;
  let cleaned = false;
  const nextCps: QuotaCheckpoint[] = [];
  let lastValidReboundMs: number | null = null;

  for (let i = 0; i < rawCps.length; i++) {
    const cp = rawCps[i];
    if (cp?.event === 'quota_rebound') {
      const prevCp = i > 0 ? rawCps[i - 1] : null;
      const prevF = typeof prevCp?.fraction === 'number' ? prevCp.fraction : null;
      const curF = typeof cp.fraction === 'number' ? cp.fraction : null;
      if (prevF != null && curF != null && !isRealQuotaRebound(prevF, curF)) {
        // 旧版 0.2% 阈值把服务端正常微抖动误标为重置且清零了后续已耗：直接剔除误标点并自愈
        cleaned = true;
        continue;
      }
      if (Number.isFinite(cp.tsMs)) lastValidReboundMs = Number(cp.tsMs);
    } else if (cleaned && Number(cp?.observedTokens || 0) < Number(nextCps[nextCps.length - 1]?.observedTokens || 0)) {
      // 误标重置后紧跟的截断已耗检查点一并丢弃，避免污染新段
      continue;
    }
    nextCps.push(cp);
  }
  if (cleaned) reboundAtMs = lastValidReboundMs;
  return { checkpoints: nextCps, reboundAtMs, cleaned };
}

export function recordQuotaSampleBatch(
  appDataDir: string,
  email: string,
  entries: Array<{
    bucketId: string;
    groupName: string;
    window: 'weekly' | '5h';
    fraction: number | null;
    resetTimeMs: number | null;
    observedTokens: number;
    observedCost: number;
    observedRequests: number;
  }>,
  switchedSinceLastCheck: boolean,
  nowMs = Date.now()
): Map<string, LocalQuotaSample> {
  const normEmail = normalizeEmail(email);
  const keelDir = join(appDataDir, 'keel');
  const samplePath = join(keelDir, 'quota-samples.json');
  const list = readJsonSafe<LocalQuotaSample[]>(samplePath, []);
  const byId = new Map<string, LocalQuotaSample>();
  for (const item of Array.isArray(list) ? list : []) {
    if (item && typeof item.id === 'string') byId.set(item.id, item);
  }
  if (!normEmail || entries.length === 0) return byId;

  let dirty = false;
  for (const e of entries) {
    if (e.fraction == null || !Number.isFinite(e.fraction)) continue;
    const id = `${normEmail}::${e.bucketId}`;
    const prev = byId.get(id);
    const prevReset = Number.isFinite(prev?.resetTimeMs) ? Number(prev?.resetTimeMs) : null;
    const nextReset = Number.isFinite(e.resetTimeMs) ? Number(e.resetTimeMs) : null;
    const sanitized = sanitizeLegacyFalseRebounds(prev);
    if (sanitized.cleaned) dirty = true;
    const prevCps = sanitized.checkpoints;
    const lastCp = prevCps[prevCps.length - 1];
    const prevFrac = typeof lastCp?.fraction === 'number' && Number.isFinite(lastCp.fraction)
      ? lastCp.fraction
      : (typeof prev?.lastFraction === 'number' && Number.isFinite(prev.lastFraction) ? prev.lastFraction : null);

    const resetShifted = Boolean(
      prevReset && nextReset && Math.abs(nextReset - prevReset) > RESET_SHIFT_TOLERANCE_MS
    ) || Boolean(prevReset && !nextReset && e.fraction >= 0.999);

    let epochId = Number.isInteger(lastCp?.epochId)
      ? Number(lastCp!.epochId)
      : (Number.isInteger(prev?.epochId) ? Number(prev!.epochId) : 1);
    let reboundAtMs = sanitized.reboundAtMs;
    let checkpoints = prevCps;
    let event: QuotaCheckpoint['event'] = prevCps.length ? 'normal' : 'init';

    if (resetShifted) {
      epochId = 1;
      reboundAtMs = null;
      checkpoints = [];
      event = 'reset_time_shift';
    } else if (isRealQuotaRebound(prevFrac, e.fraction)) {
      // 同周期内剩余额度大幅回升（>= 8% 或回满 >= 99% 且涨幅 >= 5%）：仅切分估算纪元，绝不截断展示已耗
      epochId += 1;
      reboundAtMs = nowMs;
      event = 'quota_rebound';
    } else if (switchedSinceLastCheck) {
      epochId += 1;
      event = 'account_switch';
    } else if (lastCp && (e.observedTokens < (lastCp.observedTokens || 0) || e.observedRequests < (lastCp.observedRequests || 0))) {
      epochId += 1;
      event = 'normal';
    }

    const fracDelta = prevFrac == null ? 1 : Math.abs(e.fraction - prevFrac);
    const reqDelta = lastCp ? Math.abs(e.observedRequests - (lastCp.observedRequests || 0)) : 1;
    const ageMs = lastCp?.tsMs ? nowMs - lastCp.tsMs : Infinity;
    const shouldAppend = !lastCp
      || event !== 'normal'
      || fracDelta >= 0.001
      || (reqDelta > 0 && ageMs >= MIN_CHECKPOINT_INTERVAL_MS);

    if (shouldAppend) {
      checkpoints.push({
        tsMs: nowMs,
        fraction: e.fraction,
        resetTimeMs: nextReset,
        observedTokens: e.observedTokens,
        observedCost: Number(e.observedCost.toFixed(4)),
        observedRequests: e.observedRequests,
        epochId,
        event
      });
      if (checkpoints.length > MAX_CHECKPOINTS_PER_BUCKET) {
        checkpoints = compactCheckpoints(checkpoints, MAX_CHECKPOINTS_PER_BUCKET);
      }
      dirty = true;
    }

    const nextSample: LocalQuotaSample = {
      id,
      lastAt: nowMs,
      resetTimeMs: nextReset,
      lastFraction: e.fraction,
      groupName: e.groupName || quotaGroupDisplayTitle('', quotaPoolKeyOf(e.groupName, e.bucketId)),
      bucketId: e.bucketId,
      epochId,
      reboundAtMs: resetShifted ? null : reboundAtMs,
      lastReadyCapTokens: prev?.lastReadyCapTokens ?? null,
      lastReadyCapCostUsd: prev?.lastReadyCapCostUsd ?? null,
      checkpoints
    };
    if (!prev || prev.lastFraction !== nextSample.lastFraction || prev.resetTimeMs !== nextSample.resetTimeMs) dirty = true;
    byId.set(id, nextSample);
  }

  if (dirty) {
    const out = [...byId.values()]
      .sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0))
      .slice(0, MAX_SAVED_BUCKETS);
    try {
      mkdirSync(keelDir, { recursive: true, mode: 0o700 });
      atomicWriteJson(samplePath, out);
    } catch {}
  }
  return byId;
}

export function resolveEffectiveWindowStart(
  windowKind: 'weekly' | '5h',
  resetTimeMs: number | null,
  sampleEntry: LocalQuotaSample | null | undefined,
  nowMs: number
): { cycleStartMs: number; effectiveStartMs: number; resetDetected: boolean; reboundAtMs: number | null } {
  const windowMs = windowKind === 'weekly' ? SEVEN_DAYS_MS : FIVE_HOURS_MS;
  const cycleStartMs = resetTimeMs ? (resetTimeMs - windowMs) : (nowMs - windowMs);
  const rawRebound = Number.isFinite(sampleEntry?.reboundAtMs) ? Number(sampleEntry?.reboundAtMs) : null;
  const sameReset = !resetTimeMs || !sampleEntry?.resetTimeMs
    || Math.abs(resetTimeMs - Number(sampleEntry.resetTimeMs)) <= RESET_SHIFT_TOLERANCE_MS;
  const reboundAtMs = sameReset && rawRebound && rawRebound > cycleStartMs && rawRebound <= nowMs ? rawRebound : null;
  return {
    cycleStartMs,
    // 展示用已耗永远以完整周期起点为准，绝不因中途微抖动或重置事件截断本周期已耗
    effectiveStartMs: cycleStartMs,
    resetDetected: Boolean(reboundAtMs),
    reboundAtMs
  };
}

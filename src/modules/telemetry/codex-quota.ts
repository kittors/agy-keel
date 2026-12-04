import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const TAIL_READ_BYTES = 64 * 1024;
const MAX_FILES_SCAN = 12;
const CACHE_TTL_MS = 30_000;

export interface CodexQuotaWindow {
  remainingPct: number;
  usedPct: number;
  resetTimeMs: number | null;
  windowMinutes: number;
}

export interface CodexQuotaSnapshot {
  available: boolean;
  planType: string;
  fiveH: CodexQuotaWindow | null;
  weekly: CodexQuotaWindow | null;
  fiveHourRemaining: number | null;
  weeklyRemaining: number | null;
  updatedAtMs: number;
}

interface RawLimitBucket {
  used_percent?: number;
  window_minutes?: number;
  resets_at?: number;
}

interface RawRateLimits {
  primary?: RawLimitBucket | null;
  secondary?: RawLimitBucket | null;
  plan_type?: string | null;
}

function normalizeWindow(raw: RawLimitBucket | null | undefined, defaultMinutes: number, nowMs: number): CodexQuotaWindow | null {
  if (!raw || typeof raw.used_percent !== 'number' || !Number.isFinite(raw.used_percent)) return null;
  const resetRaw = typeof raw.resets_at === 'number' && Number.isFinite(raw.resets_at) ? raw.resets_at : null;
  const resetMs = resetRaw ? (resetRaw > 1e12 ? Math.round(resetRaw) : Math.round(resetRaw * 1000)) : null;
  const expired = resetMs !== null && resetMs <= nowMs;
  const used = expired ? 0 : Math.max(0, Math.min(100, Number(raw.used_percent.toFixed(1))));
  const rem = Number(Math.max(0, Math.min(100, 100 - used)).toFixed(1));
  return {
    remainingPct: rem,
    usedPct: used,
    resetTimeMs: expired ? null : resetMs,
    windowMinutes: Number(raw.window_minutes) || defaultMinutes
  };
}

function readTailText(filePath: string, maxBytes = TAIL_READ_BYTES): string {
  let fd: number | undefined;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const len = Math.min(maxBytes, st.size);
    const buf = Buffer.allocUnsafe(len);
    fd = openSync(filePath, 'r');
    const n = readSync(fd, buf, 0, len, st.size - len);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function parseCodexRateLimitLines(rawText: string, nowMs = Date.now()): CodexQuotaSnapshot | null {
  const lines = rawText.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const ln = lines[i];
    if (!ln || !ln.includes('"rate_limits"')) continue;
    try {
      const obj = JSON.parse(ln) as { timestamp?: string; payload?: { rate_limits?: RawRateLimits } };
      const rl = obj?.payload?.rate_limits;
      if (!rl || typeof rl !== 'object') continue;
      const fiveH = normalizeWindow(rl.primary, 300, nowMs);
      const weekly = normalizeWindow(rl.secondary, 10080, nowMs);
      if (!fiveH && !weekly) continue;
      const parsedTs = obj.timestamp ? Date.parse(obj.timestamp) : NaN;
      return {
        available: true,
        planType: typeof rl.plan_type === 'string' ? rl.plan_type : '',
        fiveH,
        weekly,
        fiveHourRemaining: fiveH ? Math.round(fiveH.remainingPct) : null,
        weeklyRemaining: weekly ? Math.round(weekly.remainingPct) : null,
        updatedAtMs: Number.isFinite(parsedTs) ? parsedTs : nowMs
      };
    } catch {}
  }
  return null;
}

function collectRecentCodexFiles(sessionsDir: string): Array<{ full: string; mtimeMs: number }> {
  if (!sessionsDir || !existsSync(sessionsDir)) return [];
  const out: Array<{ full: string; mtimeMs: number }> = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 4) return;
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full, depth + 1);
        else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
          try { out.push({ full, mtimeMs: statSync(full).mtimeMs }); } catch {}
        }
      }
    } catch {}
  };
  walk(sessionsDir, 0);
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out.slice(0, MAX_FILES_SCAN);
}

let cachedCodex: { at: number; dir: string; snap: CodexQuotaSnapshot } | null = null;

export function readLocalCodexQuota(
  codexSessionsDir = join(homedir(), '.codex', 'sessions'),
  nowMs = Date.now(),
  bypassCache = false
): CodexQuotaSnapshot {
  if (!bypassCache && cachedCodex && cachedCodex.dir === codexSessionsDir && nowMs - cachedCodex.at < CACHE_TTL_MS) {
    return cachedCodex.snap;
  }
  const files = collectRecentCodexFiles(codexSessionsDir);
  for (const f of files) {
    const tail = readTailText(f.full);
    if (!tail || !tail.includes('"rate_limits"')) continue;
    const snap = parseCodexRateLimitLines(tail, nowMs);
    if (snap) {
      cachedCodex = { at: nowMs, dir: codexSessionsDir, snap };
      return snap;
    }
  }
  const empty: CodexQuotaSnapshot = {
    available: false,
    planType: '',
    fiveH: null,
    weekly: null,
    fiveHourRemaining: null,
    weeklyRemaining: null,
    updatedAtMs: 0
  };
  cachedCodex = { at: nowMs, dir: codexSessionsDir, snap: empty };
  return empty;
}

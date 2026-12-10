import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ListeningPort, LsFdStats, ProcDetailRecord, ProcessInfo, SwapUsage } from '../../types/memory.ts';

const execFileAsync = promisify(execFile);

export function parseSizeMb(raw: unknown): number {
  const s = String(raw || '').trim().replace(/[+-]$/, '');
  const m = s.match(/^([\d.]+)\s*([KMGTP]?)(?:i?B)?$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return 0;
  const unit = m[2].toUpperCase();
  if (unit === 'T') return Number((val * 1024 * 1024).toFixed(1));
  if (unit === 'G') return Number((val * 1024).toFixed(1));
  if (unit === 'M' || unit === '') return Number(val.toFixed(1));
  if (unit === 'K') return Number((val / 1024).toFixed(1));
  return Number((val / (1024 * 1024)).toFixed(2));
}

export function parseEtimeSec(etime: unknown): number {
  const s = String(etime || '').trim();
  if (!s) return 0;
  let days = 0;
  let rest = s;
  if (s.includes('-')) {
    const [d, r] = s.split('-');
    days = Number.parseInt(d, 10) || 0;
    rest = r || '';
  }
  const parts = rest.split(':').map(n => Number.parseInt(n, 10) || 0);
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1];
  return days * 86400 + (parts[0] || 0);
}

export function parseSwapUsageOutput(text: unknown): SwapUsage {
  const s = String(text || '');
  const total = s.match(/total\s*=\s*([\d.]+[KMGTP]?)/i);
  const used = s.match(/used\s*=\s*([\d.]+[KMGTP]?)/i);
  const free = s.match(/free\s*=\s*([\d.]+[KMGTP]?)/i);
  return {
    total_mb: total ? parseSizeMb(total[1]) : 0,
    used_mb: used ? parseSizeMb(used[1]) : 0,
    free_mb: free ? parseSizeMb(free[1]) : 0
  };
}

export function parseTopMemOutput(text: unknown): Map<number, { mem_mb: number; cmprs_mb: number }> {
  const map = new Map<number, { mem_mb: number; cmprs_mb: number }>();
  let inTable = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inTable) {
      if (/^PID\s+MEM\b/i.test(trimmed)) inTable = true;
      continue;
    }
    if (!trimmed) continue;
    const cols = trimmed.split(/\s+/);
    const pid = Number.parseInt(cols[0], 10);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    map.set(pid, { mem_mb: parseSizeMb(cols[1]), cmprs_mb: parseSizeMb(cols[2]) });
  }
  return map;
}

export function parsePsOutput(text: unknown): ProcessInfo[] {
  const procs: ProcessInfo[] = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m6 = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\S+)\s+(.*)$/);
    const m5 = !m6 ? line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/) : null;
    const m = m6 || m5;
    if (!m) continue;
    const pid = Number.parseInt(m[1], 10);
    const ppid = Number.parseInt(m[2], 10);
    const rssKb = Number.parseInt(m[3], 10);
    const cpuPct = m6 ? Number.parseFloat(m[4]) || 0 : 0;
    const etime = m6 ? m[5] : m[4];
    const args = (m6 ? m[6] : m[5]) || '';
    const rssMb = Number((rssKb / 1024).toFixed(1));
    procs.push({
      pid,
      ppid,
      rss_mb: rssMb,
      mem_mb: rssMb,
      cmprs_mb: 0,
      cpu_pct: Number(cpuPct.toFixed(1)),
      etime,
      age_sec: parseEtimeSec(etime),
      args
    });
  }
  return procs;
}

export function parseListeningLsofOutput(text: unknown): Map<number, ListeningPort[]> {
  const map = new Map<number, Map<number, ListeningPort>>();
  let curPid: number | null = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line) continue;
    const tag = line[0];
    const val = line.slice(1).trim();
    if (tag === 'p') {
      const pid = Number.parseInt(val, 10);
      curPid = Number.isInteger(pid) && pid > 0 ? pid : null;
    } else if (tag === 'n' && curPid !== null) {
      const m = val.match(/^(.+):(\d+)$/);
      if (!m) continue;
      const rawHost = m[1].replace(/^\[|\]$/g, '');
      const port = Number.parseInt(m[2], 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      const isAny = rawHost === '*' || rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '';
      const displayHost = isAny || rawHost === '::1' || rawHost === 'localhost' ? '127.0.0.1' : rawHost;
      if (!map.has(curPid)) map.set(curPid, new Map());
      const byPort = map.get(curPid)!;
      if (!byPort.has(port)) {
        byPort.set(port, {
          host: displayHost,
          rawHost,
          port,
          endpoint: `${displayHost}:${port}`,
          protocol: 'tcp',
          url: ''
        });
      }
    }
  }
  const out = new Map<number, ListeningPort[]>();
  for (const [pid, byPort] of map.entries()) {
    out.set(pid, [...byPort.values()].sort((a, b) => a.port - b.port));
  }
  return out;
}

export function parseLsLsofOutput(text: unknown): LsFdStats {
  let totalFds = 0;
  let closedSockets = 0;
  let brainFds = 0;
  let convDbFds = 0;
  let cliConvFds = 0;
  const dbCounts = new Map<string, number>();

  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line || line.startsWith('COMMAND ')) continue;
    totalFds++;
    if (line.includes('CLOSE_WAIT') || line.includes('(CLOSED)')) closedSockets++;
    if (line.includes('/antigravity/brain/')) brainFds++;
    if (line.includes('/antigravity/conversations/')) {
      convDbFds++;
      const m = line.match(/\/antigravity\/conversations\/([a-zA-Z0-9_-]+\.db)\s*$/);
      if (m && m[1] !== 'conversation_summaries.db') {
        dbCounts.set(m[1], (dbCounts.get(m[1]) || 0) + 1);
      }
    }
    if (line.includes('/antigravity-cli/conversations/')) cliConvFds++;
  }

  let maxDupDb = 0;
  let maxDupDbName = '';
  for (const [name, cnt] of dbCounts.entries()) {
    if (cnt > maxDupDb) { maxDupDb = cnt; maxDupDbName = name; }
  }
  return {
    total_fds: totalFds,
    closed_sockets: closedSockets,
    brain_fds: brainFds,
    conv_db_fds: convDbFds,
    open_conv_db_count: dbCounts.size,
    cli_conv_fds: cliConvFds,
    max_dup_db: maxDupDb,
    max_dup_db_name: maxDupDbName
  };
}

export function countRecentListConvRpmFromTail(tailText: string, nowMs = Date.now()): number {
  if (!tailText) return 0;
  const cutoff = nowMs - 60_000;
  let count = 0;
  for (const line of String(tailText).split(/\r?\n/)) {
    if (!line.includes('ListConversations')) continue;
    const tsMatch = line.match(/(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)/);
    if (!tsMatch) { count++; continue; }
    const ms = Date.parse(tsMatch[1]);
    if (!Number.isFinite(ms) || ms >= cutoff) count++;
  }
  return count;
}

export function sanitizeMetricHistory<T extends { ts?: number; ls_mem_mb?: number; ag_total_mb?: number }>(points: T[] = []): T[] {
  if (points.length < 3) return points;
  const out: T[] = [];
  for (let i = 0; i < points.length; i++) {
    const cur = points[i];
    const curLs = Number(cur?.ls_mem_mb || 0);
    if (i > 0 && i < points.length - 1 && curLs > 0) {
      const prev = points[i - 1];
      const next = points[i + 1];
      const prevLs = Number(prev?.ls_mem_mb || 0);
      const nextLs = Number(next?.ls_mem_mb || 0);
      const dtSpan = Math.abs(Number(next?.ts || 0) - Number(prev?.ts || 0));
      // 识别 macOS top 偶发超时退化为残缺 RSS 造成的单点深 V 假坑（骤降 >45% 后 10 分钟内立刻弹回原位）
      if (prevLs >= 1200 && nextLs >= 1200 && dtSpan <= 600) {
        const baseline = Math.min(prevLs, nextLs);
        if (curLs < baseline * 0.55) continue;
      }
    }
    out.push(cur);
  }
  return out;
}

export function computeGrowthSlopeMbPerHour(history: Array<{ ts?: number; ls_mem_mb?: number }> = []): number {
  const cleaned = sanitizeMetricHistory(
    history.filter(p => Number.isFinite(Number(p?.ts)) && Number.isFinite(Number(p?.ls_mem_mb)) && Number(p?.ls_mem_mb) > 0)
  ).slice(-24);
  if (cleaned.length < 3) return 0;
  // 若最末单点相比前两点中位数突降 >45%（典型采集毛刺），忽略该尾部毛刺防止算出 -14000 MB/时
  const last = cleaned[cleaned.length - 1];
  const prevMed = cleaned.length >= 4
    ? Math.min(Number(cleaned[cleaned.length - 2].ls_mem_mb), Number(cleaned[cleaned.length - 3].ls_mem_mb))
    : Number(cleaned[cleaned.length - 2].ls_mem_mb);
  const usable = (prevMed >= 1200 && Number(last.ls_mem_mb) < prevMed * 0.55)
    ? cleaned.slice(0, -1)
    : cleaned;
  if (usable.length < 3) return 0;
  const first = usable[0];
  const tail = usable[usable.length - 1];
  const hours = (Number(tail.ts) - Number(first.ts)) / 3600;
  if (hours <= 0.05) return 0;
  return Number(((Number(tail.ls_mem_mb) - Number(first.ls_mem_mb)) / hours).toFixed(1));
}

export async function execSafe(cmd: string, args: string[], timeout = 8000, allowNonZeroStdout = false): Promise<string> {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    return stdout || '';
  } catch (err) {
    const e = err as { stdout?: unknown } | null;
    if (allowNonZeroStdout && e && typeof e.stdout === 'string' && e.stdout.length > 0) return e.stdout;
    return '';
  }
}

export async function getProcCwd(pid: number): Promise<string> {
  if (process.platform === 'win32') return '';
  const out = await execSafe('lsof', ['-a', '-d', 'cwd', '-p', String(pid), '-Fn'], 3000, true);
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('n')) return line.slice(1);
  }
  return '';
}

export async function collectProcDetailsBatch(pids: number[] = []): Promise<Map<number, ProcDetailRecord>> {
  const details = new Map<number, ProcDetailRecord>();
  if (process.platform === 'win32') return details;
  const valid = [...new Set(pids.filter(p => Number.isInteger(p) && p > 1))].slice(0, 72);
  if (!valid.length) return details;
  const out = await execSafe('lsof', ['-nP', '-p', valid.join(','), '-a', '-d', 'cwd,0,1,2', '-Fn'], 4000, true);
  let curPid: number | null = null;
  let curFd = '';
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    const tag = line[0];
    const val = line.slice(1);
    if (tag === 'p') {
      const pid = Number.parseInt(val, 10);
      curPid = Number.isInteger(pid) && pid > 0 ? pid : null;
      if (curPid !== null && !details.has(curPid)) details.set(curPid, { cwd: '', convId: '' });
    } else if (tag === 'f') {
      curFd = val;
    } else if (tag === 'n' && curPid !== null) {
      const rec = details.get(curPid)!;
      if (curFd === 'cwd' && val && !rec.cwd) rec.cwd = val;
      if (!rec.convId) {
        const bm = val.match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//);
        if (bm?.[1]) rec.convId = bm[1];
      }
    }
  }
  return details;
}

export function readTailUtf8(filePath: string, maxBytes = 262144): string {
  if (!filePath || !existsSync(filePath)) return '';
  let fd: number | undefined;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const start = Math.max(0, st.size - maxBytes);
    const len = st.size - start;
    const buf = Buffer.allocUnsafe(len);
    fd = openSync(filePath, 'r');
    readSync(fd, buf, 0, len, start);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function listActiveConversations(brainDir: string, windowSec = 900, nowMs = Date.now()): Array<{ id: string; mtimeMs: number }> {
  if (!brainDir || !existsSync(brainDir)) return [];
  const cutoff = nowMs - windowSec * 1000;
  const items: Array<{ id: string; mtimeMs: number }> = [];
  try {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = join(brainDir, entry.name);
      try {
        const st = statSync(full);
        if (st.mtimeMs >= cutoff) items.push({ id: entry.name, mtimeMs: st.mtimeMs });
      } catch {}
    }
  } catch {}
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items;
}

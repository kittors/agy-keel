import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ListeningPort, ProcessInfo, SwapUsage } from '../../types/memory.ts';

const execFileAsync = promisify(execFile);

export function isLanguageServerArgs(args = ''): boolean {
  const s = String(args || '');
  if (s.includes('Antigravity.app/Contents/Resources/bin/language_server --standalone')) return true;
  return /(?:^|[\\/\s"'])language_server(?:_[a-z0-9_-]+)?(?:\.exe)?["']?\s+.*--standalone\b/i.test(s);
}

export function isAntigravityMainArgs(args = '', ppid = 0): boolean {
  const s = String(args || '');
  if (s.includes('Antigravity.app/Contents/MacOS/Antigravity') && ppid === 1) return true;
  if (/--type=|sidecar_sdk|crashpad|Helper|language_server/i.test(s)) return false;
  if (/(?:^|[\\/\s"'])Antigravity\.exe["']?(?:\s|$)/i.test(s)) return true;
  return /(?:^|[\/\s"'])antigravity["']?(?:\s+-|$)/i.test(s) && ppid === 1;
}

export function isAntigravityRendererArgs(args = ''): boolean {
  const s = String(args || '');
  if (s.includes('Antigravity Helper (Renderer)')) return true;
  return /Antigravity(?:\.exe)?/i.test(s) && s.includes('--type=renderer');
}

export function isAntigravityGpuArgs(args = ''): boolean {
  const s = String(args || '');
  return (s.includes('Antigravity Helper') || /Antigravity(?:\.exe)?/i.test(s)) && s.includes('--type=gpu-process');
}

export function isAntigravityHelperArgs(args = ''): boolean {
  const s = String(args || '');
  if (s.includes('Antigravity Helper') || s.includes('Antigravity.app/Contents/')) return true;
  return /Antigravity(?:\.exe)?/i.test(s) && /--type=|crashpad/i.test(s);
}

export function isSidecarLoaderArgs(args = ''): boolean {
  return /sidecar_sdk[\\/]register_loader\.js/i.test(String(args || ''));
}

export function isKnownMcpArgs(args = ''): boolean {
  return /agy-fast[\\/]dist[\\/]mcp-server\.mjs|external-agent-mcp\.mjs|magpie mcp artifacts/i.test(String(args || ''));
}

export function isProtectedSystemProcArgs(args = ''): boolean {
  const s = String(args || '').trim();
  if (!s) return true;
  return (
    isLanguageServerArgs(s)
    || isAntigravityHelperArgs(s)
    || isAntigravityMainArgs(s, 1)
    || isSidecarLoaderArgs(s)
    || isKnownMcpArgs(s)
    || /^\/(?:System|usr\/libexec|usr\/sbin|sbin|Applications)\//.test(s)
    || /^["']?[A-Za-z]:[\\/]Windows[\\/]/i.test(s)
  );
}

function formatAgeSecToEtime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const days = Math.floor(total / 86400);
  const hrs = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}-${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function parseWindowsCreationDateMs(raw: unknown): number {
  const s = String(raw || '').trim();
  if (!s) return Number.NaN;
  const m = /\/Date\((\d+)\)\//.exec(s);
  if (m) return Number(m[1]);
  return Date.parse(s);
}

export function parseWindowsProcessJson(rawText: string, nowMs = Date.now()): ProcessInfo[] {
  const s = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!s) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(s); } catch { return []; }
  const rawList = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && 'procs' in parsed
      ? (Array.isArray((parsed as { procs?: unknown }).procs) ? (parsed as { procs: unknown[] }).procs : [(parsed as { procs?: unknown }).procs])
      : [parsed]);

  const out: ProcessInfo[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const pid = Number(rec.ProcessId);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const ppid = Math.max(0, Number(rec.ParentProcessId) || 0);
    const wsBytes = Math.max(0, Number(rec.WorkingSetSize) || 0);
    const rssMb = Number((wsBytes / (1024 * 1024)).toFixed(1));
    const createdMs = parseWindowsCreationDateMs(rec.CreationDate);
    const ageSec = Number.isFinite(createdMs) ? Math.max(0, Math.floor((nowMs - createdMs) / 1000)) : 0;
    const args = String(rec.CommandLine || rec.ExecutablePath || rec.Name || '').trim();
    if (!args) continue;
    out.push({
      pid,
      ppid,
      rss_mb: rssMb,
      mem_mb: rssMb,
      cmprs_mb: 0,
      cpu_pct: 0,
      etime: formatAgeSecToEtime(ageSec),
      age_sec: ageSec,
      args
    });
  }
  return out;
}

export function parseWindowsPageFileJson(rawText: string): SwapUsage {
  const s = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!s) return { total_mb: 0, used_mb: 0, free_mb: 0 };
  let parsed: unknown;
  try { parsed = JSON.parse(s); } catch { return { total_mb: 0, used_mb: 0, free_mb: 0 }; }
  const raw = parsed && typeof parsed === 'object' && 'pagefile' in parsed
    ? (parsed as { pagefile?: unknown }).pagefile
    : parsed;
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  let totalMb = 0;
  let usedMb = 0;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    totalMb += Math.max(0, Number(rec.AllocatedBaseSize) || 0);
    usedMb += Math.max(0, Number(rec.CurrentUsage) || 0);
  }
  const freeMb = Math.max(0, totalMb - usedMb);
  return {
    total_mb: Number(totalMb.toFixed(1)),
    used_mb: Number(usedMb.toFixed(1)),
    free_mb: Number(freeMb.toFixed(1))
  };
}

export function parseWindowsNetstatOutput(text: unknown): Map<number, ListeningPort[]> {
  const map = new Map<number, Map<number, ListeningPort>>();
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = /^(?:TCP|TCPv6)\s+(\S+):(\d+)\s+(\S+)\s+(\S+)\s+(\d+)$/i.exec(trimmed);
    if (!m) continue;
    const foreignAddr = m[3];
    const state = m[4];
    const isWildcardZeroForeign = foreignAddr === '0.0.0.0:0' || foreignAddr === '[::]:0' || foreignAddr === '*:0';
    const isKnownListenState = /^(?:LISTENING|侦听|正在傾聽|ABHÖREN|ÉCOUTE|ESCUCHANDO)$/i.test(state);
    // 非 UTF-8 中文/多语言 Windows 下 netstat 的本地化状态词（如 GBK「侦听」）可能被解码为替换字符；
    // 只有监听套接字的远端地址为 0.0.0.0:0 / [::]:0，借此兼顾所有系统语言与代码页。
    if (!isKnownListenState && !isWildcardZeroForeign) continue;
    const rawHost = m[1].replace(/^\[|\]$/g, '');
    const port = Number.parseInt(m[2], 10);
    const pid = Number.parseInt(m[5], 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(pid) || pid <= 0) continue;
    const isAny = rawHost === '*' || rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '';
    const displayHost = isAny || rawHost === '::1' || rawHost === 'localhost' ? '127.0.0.1' : rawHost;
    if (!map.has(pid)) map.set(pid, new Map());
    const byPort = map.get(pid)!;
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
  const out = new Map<number, ListeningPort[]>();
  for (const [pid, byPort] of map.entries()) {
    out.set(pid, [...byPort.values()].sort((a, b) => a.port - b.port));
  }
  return out;
}

async function execWinSafe(cmd: string, args: string[], timeout = 8000): Promise<string> {
  try {
    const { stdout } = await execFileAsync(cmd, args, {
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true
    });
    return stdout || '';
  } catch {
    return '';
  }
}

export async function collectWindowsSystemData(): Promise<{
  procs: ProcessInfo[];
  swap: SwapUsage;
  listeningMap: Map<number, ListeningPort[]>;
}> {
  const psScript = [
    'try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}',
    '$p = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Select-Object ProcessId,ParentProcessId,WorkingSetSize,CreationDate,Name,ExecutablePath,CommandLine)',
    '$pf = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue | Select-Object AllocatedBaseSize,CurrentUsage)',
    '@{ procs = $p; pagefile = $pf } | ConvertTo-Json -Depth 3 -Compress'
  ].join('; ');
  const [psJson, tcp4Out, tcp6Out] = await Promise.all([
    execWinSafe('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], 10000),
    execWinSafe('netstat.exe', ['-ano', '-p', 'tcp'], 5000),
    execWinSafe('netstat.exe', ['-ano', '-p', 'tcpv6'], 5000)
  ]);
  return {
    procs: parseWindowsProcessJson(psJson),
    swap: parseWindowsPageFileJson(psJson),
    listeningMap: parseWindowsNetstatOutput(`${tcp4Out}\n${tcp6Out}`)
  };
}

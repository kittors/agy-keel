import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { KEEL_DATA_DIR } from './paths.ts';

const execFileAsync = promisify(execFile);

const POLLUTING_EXACT_ENV_KEYS = new Set([
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ATTACH_CONSOLE',
  'ELECTRON_ENABLE_LOGGING',
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_USE_ENV_PROXY',
  'PORT'
]);

const POLLUTING_ENV_PREFIXES = ['ANTIGRAVITY_', 'AGY_', 'ELECTRON_'];

export function buildCleanHostEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  { gomemlimit, gogc, platform = process.platform }: { gomemlimit: string; gogc: string; platform?: NodeJS.Platform }
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, val] of Object.entries(baseEnv)) {
    if (val === undefined) continue;
    const upper = key.toUpperCase();
    if (POLLUTING_EXACT_ENV_KEYS.has(upper)) continue;
    if (POLLUTING_ENV_PREFIXES.some(prefix => upper.startsWith(prefix))) continue;
    clean[key] = val;
  }
  clean.GOMEMLIMIT = gomemlimit;
  clean.GOGC = gogc;
  if (platform !== 'win32') {
    const curPath = String(clean.PATH || '');
    const sysFallback = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
    clean.PATH = curPath ? `${curPath}:${sysFallback}` : sysFallback;
  }
  return clean;
}

export interface HostProcessInfo {
  pid: number;
  uptimeSec: number;
  appPath: string;
  execPath: string;
  hasRemoteDebugArg: boolean;
}

export function parsePsElapsedSec(raw: string): number {
  const s = String(raw || '').trim();
  if (!s) return Number.POSITIVE_INFINITY;
  let days = 0;
  let rest = s;
  const dashIdx = s.indexOf('-');
  if (dashIdx !== -1) {
    days = Number.parseInt(s.slice(0, dashIdx), 10);
    rest = s.slice(dashIdx + 1);
    if (!Number.isFinite(days) || days < 0) return Number.POSITIVE_INFINITY;
  }
  const parts = rest.split(':').map(p => Number.parseInt(p, 10));
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return Number.POSITIVE_INFINITY;
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1];
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  return Number.POSITIVE_INFINITY;
}

export function parseDarwinHostProcessLine(line: string): HostProcessInfo | null {
  const m = /^\s*(\d+)\s+(\d+)\s+([0-9:-]+)\s+(.+)$/.exec(String(line || ''));
  if (!m) return null;
  const pid = Number.parseInt(m[1], 10);
  if (pid === process.pid) return null;
  const uptimeSec = parsePsElapsedSec(m[3]);
  const cmd = m[4].trim();
  if (
    cmd.includes('/Contents/Frameworks/')
    || cmd.includes('Helper.app')
    || cmd.includes('sidecar_sdk')
    || cmd.includes('--type=')
  ) return null;
  const appMatch = /^(.*?\/[^/]*Antigravity[^/]*\.app)\/Contents\/MacOS\/Antigravity(?:\s+-|$)/.exec(cmd);
  if (!appMatch) return null;
  const appPath = appMatch[1];
  if (appPath.includes('Helper')) return null;
  return {
    pid,
    uptimeSec,
    appPath,
    execPath: `${appPath}/Contents/MacOS/Antigravity`,
    hasRemoteDebugArg: /--remote-debugging-port(?:=|\s|$)/i.test(cmd)
  };
}

export function parseLinuxHostProcessLine(line: string): HostProcessInfo | null {
  const m = /^\s*(\d+)\s+(\d+)\s+([0-9:-]+)\s+(.+)$/.exec(String(line || ''));
  if (!m) return null;
  const pid = Number.parseInt(m[1], 10);
  if (pid === process.pid) return null;
  const uptimeSec = parsePsElapsedSec(m[3]);
  const cmd = m[4].trim();
  if (cmd.includes('--type=') || cmd.includes('language_server') || cmd.includes('sidecar_sdk')) return null;
  const exeMatch = /^(\S*\/antigravity)(?:\s+-|$)/i.exec(cmd);
  if (!exeMatch) return null;
  return {
    pid,
    uptimeSec,
    appPath: exeMatch[1],
    execPath: exeMatch[1],
    hasRemoteDebugArg: /--remote-debugging-port(?:=|\s|$)/i.test(cmd)
  };
}

export async function detectHostProcess(platform = process.platform): Promise<HostProcessInfo | null> {
  if (platform === 'darwin' || platform === 'linux') {
    try {
      const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,etime=,command='], {
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024
      });
      const parser = platform === 'darwin' ? parseDarwinHostProcessLine : parseLinuxHostProcessLine;
      const matches: HostProcessInfo[] = [];
      for (const line of String(stdout || '').split('\n')) {
        const parsed = parser(line);
        if (parsed) matches.push(parsed);
      }
      if (!matches.length) return null;
      matches.sort((a, b) => a.uptimeSec - b.uptimeSec);
      return matches[0];
    } catch {
      return null;
    }
  }
  if (platform === 'win32') {
    try {
      const psScript = 'try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}; Get-CimInstance Win32_Process -Filter "Name=\'Antigravity.exe\'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -notmatch "--type=|sidecar_sdk|crashpad" } | Select-Object ProcessId,ExecutablePath,CommandLine,CreationDate | ConvertTo-Json -Compress';
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 5000, windowsHide: true });
      const raw = JSON.parse(String(stdout || 'null').replace(/^\uFEFF/, '')) as Record<string, unknown> | Array<Record<string, unknown>> | null;
      const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
      const matches: HostProcessInfo[] = [];
      for (const item of list) {
        const pid = Number(item?.ProcessId);
        if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) continue;
        const cmd = String(item.CommandLine || '');
        const exe = String(item.ExecutablePath || '');
        const rawDate = String(item.CreationDate || '');
        const mDate = /\/Date\((\d+)\)\//.exec(rawDate);
        const createdMs = mDate ? Number(mDate[1]) : Date.parse(rawDate);
        const uptimeSec = Number.isFinite(createdMs) ? Math.max(0, Math.floor((Date.now() - createdMs) / 1000)) : 9999;
        matches.push({ pid, uptimeSec, appPath: exe, execPath: exe, hasRemoteDebugArg: /--remote-debugging-port(?:=|\s|$)/i.test(cmd) });
      }
      if (!matches.length) return null;
      matches.sort((a, b) => a.uptimeSec - b.uptimeSec);
      return matches[0];
    } catch {
      return null;
    }
  }
  return null;
}

export function spawnDetachedHostRelaunch(opts: {
  hostProc: HostProcessInfo;
  gomemlimit: string;
  gogc: string;
  platform?: NodeJS.Platform;
  initialDelaySec?: number;
}): { ok: boolean; error?: string } {
  const { hostProc, gomemlimit, gogc, platform = process.platform, initialDelaySec = 0.35 } = opts;
  if (!Number.isInteger(hostProc.pid) || hostProc.pid <= 1) {
    return { ok: false, error: '无效的宿主进程 PID' };
  }
  const cleanEnv = buildCleanHostEnv(process.env, { gomemlimit, gogc, platform });
  const delayArg = String(Math.max(0.05, Math.min(2, Number(initialDelaySec) || 0.35)));
  const logFile = join(KEEL_DATA_DIR, 'relaunch.log');
  if (platform === 'darwin') {
    const appPath = hostProc.appPath && hostProc.appPath.endsWith('.app') && existsSync(hostProc.appPath)
      ? hostProc.appPath
      : '/Applications/Antigravity.app';
    if (!existsSync(appPath)) return { ok: false, error: `未找到应用：${appPath}` };
    const script = [
      'pid="$1"; app="$2"; mem="$3"; gc="$4"; log="$5"; delay="$6"',
      'unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_PATH NODE_USE_ENV_PROXY',
      'exec > "$log" 2>&1',
      'echo "[relaunch] start pid=$pid app=$app delay=$delay"',
      '/bin/sleep "$delay"',
      '/bin/kill -TERM "$pid" 2>/dev/null || true',
      'i=0',
      'while [ "$i" -lt 50 ]; do',
      '  /bin/kill -0 "$pid" 2>/dev/null || break',
      '  /bin/sleep 0.15',
      '  i=$((i + 1))',
      'done',
      'if /bin/kill -0 "$pid" 2>/dev/null; then',
      '  echo "[relaunch] fallback osascript quit"',
      '  /usr/bin/osascript -e \'tell application "Antigravity" to quit\' 2>/dev/null || true',
      '  j=0',
      '  while [ "$j" -lt 25 ]; do',
      '    /bin/kill -0 "$pid" 2>/dev/null || break',
      '    /bin/sleep 0.2',
      '    j=$((j + 1))',
      '  done',
      'fi',
      'if /bin/kill -0 "$pid" 2>/dev/null; then echo "[relaunch] old pid still alive, abort"; exit 1; fi',
      'k=0',
      'while [ "$k" -lt 20 ]; do',
      '  pgrep -f "Antigravity.app/Contents/Resources/bin/language_server --standalone" >/dev/null 2>&1 || break',
      '  /bin/sleep 0.15',
      '  k=$((k + 1))',
      'done',
      '/bin/sleep 0.45',
      'echo "[relaunch] launching with --remote-debugging-port=0"',
      '/usr/bin/open -n -a "$app" --env "GOMEMLIMIT=$mem" --env "GOGC=$gc" --args --remote-debugging-port=0',
      'rc=$?',
      'echo "[relaunch] open exited rc=$rc"',
      'exit $rc'
    ].join('\n');
    const child = spawn('/bin/sh', ['-c', script, 'keel-relaunch', String(hostProc.pid), appPath, gomemlimit, gogc, logFile, delayArg], {
      detached: true,
      stdio: 'ignore',
      env: cleanEnv
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }
  if (platform === 'linux') {
    if (!hostProc.execPath || !existsSync(hostProc.execPath)) return { ok: false, error: '未找到 Antigravity 可执行文件' };
    const script = [
      'pid="$1"; exe="$2"; mem="$3"; gc="$4"',
      'unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_PATH NODE_USE_ENV_PROXY',
      'sleep 0.35',
      'kill -TERM "$pid" 2>/dev/null || true',
      'i=0',
      'while [ "$i" -lt 40 ]; do',
      '  kill -0 "$pid" 2>/dev/null || break',
      '  sleep 0.2',
      '  i=$((i + 1))',
      'done',
      'kill -0 "$pid" 2>/dev/null && exit 1',
      'sleep 0.5',
      'export GOMEMLIMIT="$mem"',
      'export GOGC="$gc"',
      'exec "$exe" --remote-debugging-port=0 >/dev/null 2>&1'
    ].join('\n');
    const child = spawn('/bin/sh', ['-c', script, 'keel-relaunch', String(hostProc.pid), hostProc.execPath, gomemlimit, gogc], {
      detached: true,
      stdio: 'ignore',
      env: cleanEnv
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }
  if (platform === 'win32') {
    if (!hostProc.execPath || !existsSync(hostProc.execPath)) return { ok: false, error: '未找到 Antigravity.exe' };
    const ps = [
      'param([int]$TargetPid, [string]$Exe, [string]$Mem, [string]$Gc)',
      'Remove-Item Env:ELECTRON_RUN_AS_NODE,Env:NODE_OPTIONS,Env:NODE_PATH -ErrorAction SilentlyContinue',
      'Start-Sleep -Milliseconds 350',
      '$p = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue',
      'if ($p) { $null = $p.CloseMainWindow(); if (-not $p.WaitForExit(10000)) { Stop-Process -Id $TargetPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 600 } }',
      'if (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue) { exit 1 }',
      'Start-Sleep -Milliseconds 500',
      '$env:GOMEMLIMIT = $Mem; $env:GOGC = $Gc',
      'Start-Process -FilePath $Exe -ArgumentList "--remote-debugging-port=0"'
    ].join('; ');
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `& { ${ps} } -TargetPid ${hostProc.pid} -Exe '${hostProc.execPath.replace(/'/g, "''")}' -Mem '${gomemlimit.replace(/'/g, "''")}' -Gc '${gogc.replace(/'/g, "''")}'`
    ], { detached: true, stdio: 'ignore', windowsHide: true, env: cleanEnv });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }
  return { ok: false, error: '当前系统不支持自动重拉' };
}

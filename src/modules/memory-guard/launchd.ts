import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  ALERTS_LOG_PATH,
  KEEL_DATA_DIR,
  LAUNCH_AGENT_LABEL,
  LAUNCH_AGENT_PLIST,
  LAUNCH_AGENTS_DIR,
  PLUGIN_ROOT
} from '../../core/paths.ts';

const execFileAsync = promisify(execFile);

function getUid(): number {
  return typeof process.getuid === 'function' ? process.getuid() : 501;
}

export function getLaunchAgentScriptPath(): string {
  return join(KEEL_DATA_DIR, 'keel-maintenance.ts');
}

function buildMaintenanceScript(): string {
  const healerPath = join(PLUGIN_ROOT, 'src', 'modules', 'memory-guard', 'healer.ts');
  const pathsMod = join(PLUGIN_ROOT, 'src', 'core', 'paths.ts');
  const cfgMod = join(PLUGIN_ROOT, 'src', 'core', 'config.ts');
  return `#!/usr/bin/env node
import { createConfigStore } from ${JSON.stringify(cfgMod)};
import { ARCHIVE_BRAIN_DIR, ARCHIVE_CLI_DB_DIR, BRAIN_DIR, CLI_CONVERSATIONS_DIR, LAUNCHER_APP_PATH } from ${JSON.stringify(pathsMod)};
import { archiveIdleBrainPngs, archiveStaleCliDbs, ensureLauncherMemLimit } from ${JSON.stringify(healerPath)};

const cfg = createConfigStore().get();
const archivePaths = { brainDir: BRAIN_DIR, cliConversationsDir: CLI_CONVERSATIONS_DIR, archiveBrainDir: ARCHIVE_BRAIN_DIR, archiveCliDbDir: ARCHIVE_CLI_DB_DIR };
const brains = cfg.memory.autoArchiveIdleBrainPngs ? await archiveIdleBrainPngs(archivePaths, cfg.memory) : [];
const dbs = cfg.memory.autoArchiveStaleCliDbs ? archiveStaleCliDbs(archivePaths, cfg.memory) : [];
const launcher = cfg.memory.autoHealLauncherMemLimit
  ? await ensureLauncherMemLimit({ launcherAppPath: LAUNCHER_APP_PATH }, cfg.memory)
  : null;
console.log(JSON.stringify({ ok: true, archivedBrains: brains.length, archivedCliDbs: dbs.length, launcherHealed: Boolean(launcher?.ok) }));
`;
}

function buildPlistXml({ nodeBin, scriptPath, logPath, intervalSec = 900 }: { nodeBin: string; scriptPath: string; logPath: string; intervalSec?: number }): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCH_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodeBin}</string>
    <string>${scriptPath}</string>
  </array>
  <key>StartInterval</key>
  <integer>${intervalSec}</integer>
  <key>RunAtLoad</key>
  <false/>
  <key>StandardOutPath</key>
  <string>${logPath}</string>
  <key>StandardErrorPath</key>
  <string>${logPath}</string>
</dict>
</plist>
`;
}

export async function getLaunchAgentStatus() {
  if (process.platform !== 'darwin') {
    return { supported: false, installed: false, loaded: false, state: 'unsupported', label: LAUNCH_AGENT_LABEL, intervalSec: 900 };
  }
  const scriptPath = getLaunchAgentScriptPath();
  const installed = existsSync(LAUNCH_AGENT_PLIST) && existsSync(scriptPath);
  let loaded = false;
  let state = 'unloaded';
  let intervalSec = 900;

  if (installed) {
    try {
      const uid = getUid();
      const { stdout } = await execFileAsync('launchctl', ['print', `gui/${uid}/${LAUNCH_AGENT_LABEL}`], { timeout: 5000 });
      loaded = true;
      const m = stdout.match(/state\s*=\s*([^\n]+)/);
      if (m) state = m[1].trim();
    } catch {
      loaded = false;
      state = 'stopped';
    }
    try {
      const text = readFileSync(LAUNCH_AGENT_PLIST, 'utf8');
      const mInt = text.match(/<key>StartInterval<\/key>\s*<integer>(\d+)<\/integer>/);
      if (mInt) intervalSec = Number(mInt[1]);
    } catch {}
  }

  let recentAlerts: string[] = [];
  if (existsSync(ALERTS_LOG_PATH)) {
    try {
      recentAlerts = readFileSync(ALERTS_LOG_PATH, 'utf8').split(/\r?\n/).filter(Boolean).slice(-12).reverse();
    } catch {}
  }

  return { supported: true, installed, loaded, state, intervalSec, label: LAUNCH_AGENT_LABEL, plistPath: LAUNCH_AGENT_PLIST, scriptPath, recentAlerts };
}

export async function setLaunchAgentEnabled(enabled: boolean, intervalSec = 900) {
  if (process.platform !== 'darwin') return { ok: false, error: '仅 macOS 支持 LaunchAgent' };
  const uid = getUid();
  const scriptPath = getLaunchAgentScriptPath();
  const logPath = join(KEEL_DATA_DIR, 'launchd.log');

  try {
    if (enabled) {
      mkdirSync(KEEL_DATA_DIR, { recursive: true, mode: 0o700 });
      mkdirSync(LAUNCH_AGENTS_DIR, { recursive: true, mode: 0o755 });
      writeFileSync(scriptPath, buildMaintenanceScript(), { mode: 0o755 });
      chmodSync(scriptPath, 0o755);
      writeFileSync(LAUNCH_AGENT_PLIST, buildPlistXml({ nodeBin: process.execPath, scriptPath, logPath, intervalSec }), { mode: 0o644 });
      try { await execFileAsync('launchctl', ['bootout', `gui/${uid}/${LAUNCH_AGENT_LABEL}`], { timeout: 4000 }); } catch {}
      await execFileAsync('launchctl', ['bootstrap', `gui/${uid}`, LAUNCH_AGENT_PLIST], { timeout: 8000 });
    } else {
      try { await execFileAsync('launchctl', ['bootout', `gui/${uid}/${LAUNCH_AGENT_LABEL}`], { timeout: 6000 }); } catch {}
    }
    const status = await getLaunchAgentStatus();
    return { ok: true, status };
  } catch (err) {
    const e = err as { stderr?: string; message?: string } | null;
    return { ok: false, error: e?.stderr || e?.message || 'launchctl 操作失败' };
  }
}

export async function runLaunchAgentOnce() {
  const scriptPath = getLaunchAgentScriptPath();
  if (!existsSync(scriptPath)) {
    mkdirSync(KEEL_DATA_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(scriptPath, buildMaintenanceScript(), { mode: 0o755 });
    chmodSync(scriptPath, 0o755);
  }
  try {
    const { stdout } = await execFileAsync(process.execPath, [scriptPath], { timeout: 25000 });
    return { ok: true, output: (stdout || '').trim() };
  } catch (err) {
    const e = err as { stderr?: string; message?: string } | null;
    return { ok: false, error: e?.stderr || e?.message || '巡检脚本执行失败' };
  }
}

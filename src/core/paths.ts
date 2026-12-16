import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const PLUGIN_ROOT = resolve(__dirname, '../..');
export const PLUGIN_ID = 'agy-keel';
export const HOME_DIR = process.env.AGY_KEEL_HOME || homedir();

export const GEMINI_DIR = join(HOME_DIR, '.gemini');
export const ANTIGRAVITY_DIR = process.env.ANTIGRAVITY_USER_DATA_DIR || join(GEMINI_DIR, 'antigravity');
export const ANTIGRAVITY_CLI_DIR = process.env.ANTIGRAVITY_CLI_DATA_DIR || join(GEMINI_DIR, 'antigravity-cli');
export const BRAIN_DIR = join(ANTIGRAVITY_DIR, 'brain');
export const CONVERSATIONS_DIR = join(ANTIGRAVITY_DIR, 'conversations');
export const CLI_CONVERSATIONS_DIR = join(ANTIGRAVITY_CLI_DIR, 'conversations');
export const LOGS_DIR = join(ANTIGRAVITY_DIR, 'logs');
export const SPILLS_DIR = join(ANTIGRAVITY_DIR, 'spills');
export const HOOKS_PATH = join(GEMINI_DIR, 'hooks.json');
export const PLUGINS_DIR = join(GEMINI_DIR, 'config', 'plugins');
export const ARCHIVE_DIR = join(GEMINI_DIR, 'archive');
export const ARCHIVE_BRAIN_DIR = join(ARCHIVE_DIR, 'brain-pngs');
export const LEGACY_AUTO_BRAIN_ARCHIVE_DIR = join(ARCHIVE_DIR, 'auto-brain-frames');
export const ARCHIVE_CLI_DB_DIR = join(ARCHIVE_DIR, 'cli-dbs');

export const KEEL_DATA_DIR = process.env.AGY_KEEL_DATA_DIR || join(ANTIGRAVITY_DIR, 'keel');
export const CONFIG_PATH = join(KEEL_DATA_DIR, 'config.json');
export const METRICS_LOG_PATH = join(KEEL_DATA_DIR, 'metrics.jsonl');
export const ALERTS_LOG_PATH = join(KEEL_DATA_DIR, 'alerts.log');
export const NOTIFY_STATE_PATH = join(KEEL_DATA_DIR, 'notify-state.json');
export const USAGE_DB_PATH = join(KEEL_DATA_DIR, 'usage.sqlite');
export const CUSTOM_CSS_PATH = join(KEEL_DATA_DIR, 'custom.css');
export const CUSTOM_I18N_PATH = join(KEEL_DATA_DIR, 'custom-i18n.json');
export const LEGACY_PASTE_ATTACHMENT_DIR = join(KEEL_DATA_DIR, 'paste-attachments');
// 粘贴附件供会话 Agent 通过 read_file 直接读取，必须避开 ~/.gemini/antigravity/ 受保护系统目录
function resolvePasteAttachmentDir(): string {
  if (process.env.AGY_KEEL_PASTE_DIR) return process.env.AGY_KEEL_PASTE_DIR;
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const sub = process.platform === 'linux' && uid !== null ? `agy-keel-paste-${uid}` : 'agy-keel-paste';
  return join(tmpdir(), sub);
}
export const PASTE_ATTACHMENT_DIR = resolvePasteAttachmentDir();
export const ACTION_LOG_PATH = join(KEEL_DATA_DIR, 'actions.log');
export const CDP_BOOTSTRAP_STATE_PATH = join(KEEL_DATA_DIR, 'cdp-bootstrap.json');

export const LAUNCHER_APP_PATH = join(HOME_DIR, 'Applications', 'Antigravity.app');
export const KEEL_DIRECT_APP_PATH = join(HOME_DIR, 'Applications', 'Antigravity (Keel).app');
export const POWERTOOLS_LAUNCH_SCRIPT_PATH = join(PLUGINS_DIR, 'agy-powertools', 'lib', 'launcher.mjs');
export const LAUNCH_AGENTS_DIR = join(HOME_DIR, 'Library', 'LaunchAgents');
export const LAUNCH_AGENT_LABEL = 'com.kittors.agy-keel';
export const LAUNCH_AGENT_PLIST = join(LAUNCH_AGENTS_DIR, `${LAUNCH_AGENT_LABEL}.plist`);

function buildSupportDirs(): string[] {
  const macDir = join(HOME_DIR, 'Library', 'Application Support', 'Antigravity');
  const winDirs = [
    ...(process.env.APPDATA ? [join(process.env.APPDATA, 'Antigravity')] : []),
    join(HOME_DIR, 'AppData', 'Roaming', 'Antigravity')
  ];
  const linuxDirs = [
    ...(process.env.XDG_CONFIG_HOME ? [join(process.env.XDG_CONFIG_HOME, 'Antigravity')] : []),
    join(HOME_DIR, '.config', 'Antigravity')
  ];
  const ordered = process.platform === 'win32'
    ? [...winDirs, ...linuxDirs, macDir]
    : (process.platform === 'linux' ? [...linuxDirs, macDir, ...winDirs] : [macDir, ...linuxDirs, ...winDirs]);
  return [...new Set(ordered)];
}

export const ANTIGRAVITY_SUPPORT_DIRS = buildSupportDirs();

export function resolveDevToolsPortFile(supportDirs: readonly string[] = ANTIGRAVITY_SUPPORT_DIRS): string {
  const envFile = process.env.ANTIGRAVITY_CDP_PORT_FILE || process.env.AGY_BROWSER_ACTIVE_PORT_FILE;
  if (envFile && existsSync(envFile)) return envFile;
  for (const dir of supportDirs) {
    const candidate = join(dir, 'DevToolsActivePort');
    if (existsSync(candidate)) return candidate;
  }
  return join(supportDirs[0] || join(HOME_DIR, '.config', 'Antigravity'), 'DevToolsActivePort');
}

export function ensureKeelDirs(): void {
  for (const dir of [KEEL_DATA_DIR, ARCHIVE_DIR, ARCHIVE_BRAIN_DIR, ARCHIVE_CLI_DB_DIR]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

export interface ExternalConversationDir {
  dir: string;
  source: string;
}

function dirHasSqliteDb(dir: string): boolean {
  try {
    return readdirSync(dir).some(f => f.endsWith('.db'));
  } catch {
    return false;
  }
}

function collectNestedConvDirs(root: string, source: string, maxDepth: number, out: ExternalConversationDir[]): void {
  if (!root || !existsSync(root)) return;
  const walk = (cur: string, depth: number): void => {
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const next = join(cur, e.name);
      if (e.name === 'conversations') {
        if (dirHasSqliteDb(next)) out.push({ dir: next, source });
        continue;
      }
      if (depth < maxDepth && !['node_modules', '.git', 'brain', 'archive', 'sandbox', 'Cache'].includes(e.name)) {
        walk(next, depth + 1);
      }
    }
  };
  walk(root, 0);
}

/**
 * 自动发现本机第三方工具以隔离数据目录运行的 Antigravity 会话库（如 T3 Code / Orca / 自定义 --app-data-dir），
 * 使同一 Google 账号在本机通过第三方 harness 消耗的 Token 与费用一并纳入统计与额度估算。
 */
export function discoverExternalConversationDirs(
  homeDir: string = HOME_DIR,
  excludeDirs: readonly string[] = [CONVERSATIONS_DIR, CLI_CONVERSATIONS_DIR]
): ExternalConversationDir[] {
  const found: ExternalConversationDir[] = [];
  const excluded = new Set(excludeDirs.filter(Boolean).map(d => resolve(d)));
  const seen = new Set<string>();

  collectNestedConvDirs(join(homeDir, '.t3', 'userdata', 'providers', 'antigravity'), 't3-acp', 3, found);
  for (const base of [
    join(homeDir, 'Library', 'Application Support', 'orca', 'antigravity-chat'),
    ...(process.env.APPDATA ? [join(process.env.APPDATA, 'orca', 'antigravity-chat')] : []),
    join(homeDir, '.config', 'orca', 'antigravity-chat')
  ]) {
    collectNestedConvDirs(base, 'orca-acp', 2, found);
  }

  const gemDir = join(homeDir, '.gemini');
  if (existsSync(gemDir)) {
    try {
      for (const e of readdirSync(gemDir, { withFileTypes: true })) {
        if (!e.isDirectory() || !e.name.startsWith('antigravity-') || e.name === 'antigravity-browser-profile') continue;
        const conv = join(gemDir, e.name, 'conversations');
        if (existsSync(conv) && dirHasSqliteDb(conv)) found.push({ dir: conv, source: 'ext-acp' });
      }
    } catch {}
  }

  const customEnv = (process.env.AGY_KEEL_EXTRA_CONVERSATION_DIRS || '').trim();
  if (customEnv) {
    for (const raw of customEnv.split(delimiter).flatMap(s => s.split(','))) {
      const p = raw.trim();
      if (p && existsSync(p)) found.push({ dir: p, source: 'ext-custom' });
    }
  }

  return found.filter(item => {
    const abs = resolve(item.dir);
    if (excluded.has(abs) || seen.has(abs)) return false;
    seen.add(abs);
    return true;
  });
}

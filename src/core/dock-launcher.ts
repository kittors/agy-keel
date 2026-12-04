import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { createDirectCdpLauncher } from './launcher.ts';
import { KEEL_DATA_DIR, KEEL_DIRECT_APP_PATH } from './paths.ts';

const execFileAsync = promisify(execFile);

const ORIGINAL_APP_PATH = '/Applications/Antigravity.app';
const ORIGINAL_APP_URL = 'file:///Applications/Antigravity.app/';
const PLIST_BUDDY = '/usr/libexec/PlistBuddy';
const DOCK_BACKUP_PATH = join(KEEL_DATA_DIR, 'dock-backup.plist');

export interface DockAppEntry {
  index: number;
  url: string;
  label: string;
}

export interface DockClassification {
  dockMode: 'keel' | 'original' | 'none';
  keelIndex: number;
  originalIndex: number;
  targetIndex: number;
  currentUrl: string;
}

export interface DockLauncherStatus extends DockClassification {
  supported: boolean;
}

export function appPathToFileUrl(appPath: string): string {
  const normalized = appPath.endsWith('/') ? appPath : `${appPath}/`;
  const encoded = normalized
    .split('/')
    .map(seg => (seg ? encodeURIComponent(seg) : ''))
    .join('/');
  return `file://${encoded}`;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '\'');
}

export function extractPersistentAppEntries(xml: string): DockAppEntry[] {
  const keyIdx = xml.indexOf('<key>persistent-apps</key>');
  if (keyIdx === -1) return [];
  const arrStart = xml.indexOf('<array>', keyIdx);
  if (arrStart === -1) return [];

  const entries: DockAppEntry[] = [];
  const tokenRe = /<\/?(?:array|dict)\b[^>]*>/g;
  tokenRe.lastIndex = arrStart;

  let arrayDepth = 0;
  let dictDepth = 0;
  let itemStart = -1;
  let itemIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(xml)) !== null) {
    const tag = m[0];
    const isClose = tag.startsWith('</');
    const isSelfClose = tag.endsWith('/>');
    if (isSelfClose) continue;

    if (tag.startsWith('<array')) {
      arrayDepth++;
    } else if (tag === '</array>') {
      arrayDepth--;
      if (arrayDepth <= 0) break;
    } else if (tag.startsWith('<dict')) {
      if (arrayDepth === 1 && dictDepth === 0) itemStart = m.index;
      dictDepth++;
    } else if (tag === '</dict>') {
      dictDepth--;
      if (arrayDepth === 1 && dictDepth === 0 && itemStart !== -1) {
        const block = xml.slice(itemStart, m.index + tag.length);
        const urlMatch = /<key>_CFURLString<\/key>\s*<string>([^<]*)<\/string>/.exec(block);
        const labelMatch = /<key>file-label<\/key>\s*<string>([^<]*)<\/string>/.exec(block);
        entries.push({
          index: itemIndex++,
          url: urlMatch ? decodeXmlEntities(urlMatch[1]) : '',
          label: labelMatch ? decodeXmlEntities(labelMatch[1]) : ''
        });
        itemStart = -1;
      }
    }
  }
  return entries;
}

function normalizeUrlForCompare(raw: string): string {
  try {
    return decodeURIComponent(String(raw || '')).replace(/\/+$/, '').toLowerCase();
  } catch {
    return String(raw || '').replace(/\/+$/, '').toLowerCase();
  }
}

export function classifyDockEntries(
  entries: DockAppEntry[],
  keelAppPath = KEEL_DIRECT_APP_PATH
): DockClassification {
  const keelNeedle = normalizeUrlForCompare(`file://${keelAppPath}`);
  const origNeedle = normalizeUrlForCompare(ORIGINAL_APP_URL);
  let keelIndex = -1;
  let originalIndex = -1;

  for (const item of entries) {
    const norm = normalizeUrlForCompare(item.url);
    if (keelIndex === -1 && (norm === keelNeedle || norm.endsWith('/antigravity (keel).app'))) {
      keelIndex = item.index;
    } else if (originalIndex === -1 && (norm === origNeedle || norm.endsWith('/antigravity.app'))) {
      originalIndex = item.index;
    }
  }

  if (keelIndex !== -1) {
    return {
      dockMode: 'keel',
      keelIndex,
      originalIndex,
      targetIndex: keelIndex,
      currentUrl: entries[keelIndex]?.url || ''
    };
  }
  if (originalIndex !== -1) {
    return {
      dockMode: 'original',
      keelIndex: -1,
      originalIndex,
      targetIndex: originalIndex,
      currentUrl: entries[originalIndex]?.url || ''
    };
  }
  return { dockMode: 'none', keelIndex: -1, originalIndex: -1, targetIndex: -1, currentUrl: '' };
}

async function readDockXml(): Promise<string> {
  const { stdout } = await execFileAsync('/bin/sh', [
    '-c',
    '/usr/bin/defaults export com.apple.dock - | /usr/bin/plutil -convert xml1 -o - -'
  ], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 });
  return String(stdout || '');
}

export async function inspectDockLauncherStatus(
  keelAppPath = KEEL_DIRECT_APP_PATH
): Promise<DockLauncherStatus> {
  if (process.platform !== 'darwin') {
    return { supported: false, dockMode: 'none', keelIndex: -1, originalIndex: -1, targetIndex: -1, currentUrl: '' };
  }
  try {
    const xml = await readDockXml();
    const entries = extractPersistentAppEntries(xml);
    return { supported: true, ...classifyDockEntries(entries, keelAppPath) };
  } catch {
    return { supported: true, dockMode: 'none', keelIndex: -1, originalIndex: -1, targetIndex: -1, currentUrl: '' };
  }
}

async function runPlistBuddy(cmd: string, plistPath: string, ignoreErr = false): Promise<void> {
  try {
    await execFileAsync(PLIST_BUDDY, ['-c', cmd, plistPath], { timeout: 4000 });
  } catch (err) {
    if (!ignoreErr) throw err;
  }
}

async function applyDockReplacement(opts: {
  targetIndex: number;
  fileUrl: string;
  label: string;
  appendIfMissing: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const tmpPlist = join(tmpdir(), `keel-dock-${randomUUID()}.plist`);
  try {
    await execFileAsync('/usr/bin/defaults', ['export', 'com.apple.dock', tmpPlist], { timeout: 5000 });
    mkdirSync(KEEL_DATA_DIR, { recursive: true, mode: 0o700 });
    if (!existsSync(DOCK_BACKUP_PATH)) {
      try { copyFileSync(tmpPlist, DOCK_BACKUP_PATH); } catch {}
    }

    let idx = opts.targetIndex;
    if (idx >= 0) {
      await runPlistBuddy(`Delete :persistent-apps:${idx}:tile-data:book`, tmpPlist, true);
      await runPlistBuddy(`Delete :persistent-apps:${idx}:tile-data:bundle-identifier`, tmpPlist, true);
      await runPlistBuddy(`Set :persistent-apps:${idx}:tile-data:file-data:_CFURLString "${opts.fileUrl}"`, tmpPlist);
      await runPlistBuddy(`Set :persistent-apps:${idx}:tile-data:file-data:_CFURLStringType 15`, tmpPlist, true);
      await runPlistBuddy(`Set :persistent-apps:${idx}:tile-data:file-label "${opts.label}"`, tmpPlist);
    } else if (opts.appendIfMissing) {
      const xml = await readDockXml();
      idx = extractPersistentAppEntries(xml).length;
      await runPlistBuddy(`Add :persistent-apps:${idx} dict`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-type string file-tile`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data dict`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data:file-label string "${opts.label}"`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data:file-type integer 41`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data:file-data dict`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data:file-data:_CFURLString string "${opts.fileUrl}"`, tmpPlist);
      await runPlistBuddy(`Add :persistent-apps:${idx}:tile-data:file-data:_CFURLStringType integer 15`, tmpPlist);
    } else {
      return { ok: true };
    }

    await execFileAsync('/usr/bin/plutil', ['-lint', tmpPlist], { timeout: 4000 });
    await execFileAsync('/usr/bin/defaults', ['import', 'com.apple.dock', tmpPlist], { timeout: 5000 });
    await execFileAsync('/usr/bin/killall', ['Dock'], { timeout: 4000 }).catch(() => {});
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '更新 Dock 失败' };
  } finally {
    try { rmSync(tmpPlist, { force: true }); } catch {}
  }
}

export async function switchDockToKeelLauncher({
  gomemlimit = '3072MiB',
  gogc = '50',
  keelAppPath = KEEL_DIRECT_APP_PATH
}: { gomemlimit?: string; gogc?: string; keelAppPath?: string } = {}) {
  if (process.platform !== 'darwin') return { ok: false, error: '仅 macOS 支持 Dock 切换' };
  const created = createDirectCdpLauncher({ appPath: keelAppPath, gomemlimit, gogc });
  if (!created.ok) return { ok: false, error: '生成直启图标失败' };

  const status = await inspectDockLauncherStatus(keelAppPath);
  const targetIndex = status.keelIndex !== -1 ? status.keelIndex : status.originalIndex;
  const res = await applyDockReplacement({
    targetIndex,
    fileUrl: appPathToFileUrl(keelAppPath),
    label: 'Antigravity (Keel)',
    appendIfMissing: true
  });
  return { ...res, dock: await inspectDockLauncherStatus(keelAppPath) };
}

export async function restoreDockToOriginal({
  keelAppPath = KEEL_DIRECT_APP_PATH
}: { keelAppPath?: string } = {}) {
  if (process.platform !== 'darwin') return { ok: false, error: '仅 macOS 支持 Dock 还原' };
  const status = await inspectDockLauncherStatus(keelAppPath);
  if (status.keelIndex === -1) {
    return { ok: true, restored: false, dock: status };
  }
  const res = await applyDockReplacement({
    targetIndex: status.keelIndex,
    fileUrl: ORIGINAL_APP_URL,
    label: 'Antigravity',
    appendIfMissing: false
  });
  return { ...res, restored: res.ok, dock: await inspectDockLauncherStatus(keelAppPath) };
}

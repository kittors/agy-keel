import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { MemoryGuardConfig } from '../../types/config.ts';

const execFileAsync = promisify(execFile);

export function inspectHooksHealth({ hooksPath, pluginsDir }: { hooksPath?: string; pluginsDir?: string } = {}) {
  const issues: string[] = [];
  const checkFile = (filePath: string | undefined, label: string) => {
    if (!filePath || !existsSync(filePath)) return;
    try {
      const raw = readFileSync(filePath, 'utf8');
      if (raw.includes('orca-status') && raw.includes('command -p cat') && raw.includes('&')) {
        issues.push(`${label} 含阻塞型 orca-status 后台 cat & Hook`);
      }
    } catch {}
  };
  checkFile(hooksPath, 'hooks.json');
  if (pluginsDir && existsSync(pluginsDir)) {
    try {
      for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        checkFile(join(pluginsDir, entry.name, 'hooks.json'), `${entry.name}/hooks.json`);
      }
    } catch {}
  }
  return { ok: issues.length === 0, issue: issues.join('；'), issues };
}

export interface LauncherPaths {
  keelAppPath?: string;
  launcherAppPath?: string;
  powertoolsLaunchScriptPath?: string;
}

export function inspectLauncherGuard(
  { keelAppPath, launcherAppPath, powertoolsLaunchScriptPath }: LauncherPaths = {},
  memCfg: Partial<MemoryGuardConfig> = {}
) {
  const desiredMem = String(memCfg?.gomemlimit || '3072MiB');
  const desiredGc = String(memCfg?.gogc || '50');

  for (const appPath of [keelAppPath, launcherAppPath].filter((x): x is string => Boolean(x))) {
    const scriptPath = join(appPath, 'Contents', 'MacOS', 'launch');
    if (!existsSync(scriptPath)) continue;
    try {
      const content = readFileSync(scriptPath, 'utf8');
      const gm = content.match(/GOMEMLIMIT=["']?([^"'\s\n]+)/);
      const gc = content.match(/GOGC=["']?([^"'\s\n]+)/);
      const gomemlimit = gm ? gm[1] : '';
      const gogc = gc ? gc[1] : '';
      const present = Boolean(gomemlimit);
      const synced = present && gomemlimit === desiredMem && (!gogc || gogc === desiredGc);
      return {
        kind: 'app-script',
        present,
        synced,
        status: present ? (synced ? 'ok' : 'out-of-sync') : 'missing-gomemlimit',
        gomemlimit,
        gogc,
        path: scriptPath
      };
    } catch {}
  }

  if (powertoolsLaunchScriptPath && existsSync(powertoolsLaunchScriptPath)) {
    try {
      const text = readFileSync(powertoolsLaunchScriptPath, 'utf8');
      const hasGuard = text.includes('GOMEMLIMIT') && text.includes('buildMacMemoryGuardEnv');
      const mMem = text.match(/DEFAULT_LS_GOMEMLIMIT\s*=\s*['"]([^'"]+)['"]/);
      const mGc = text.match(/DEFAULT_LS_GOGC\s*=\s*['"]([^'"]+)['"]/);
      const gomemlimit = mMem ? mMem[1] : '';
      const gogc = mGc ? mGc[1] : '';
      const synced = hasGuard && gomemlimit === desiredMem && gogc === desiredGc;
      return {
        kind: 'powertools-launcher',
        present: hasGuard,
        synced,
        status: hasGuard ? (synced ? 'ok' : 'out-of-sync') : 'missing-gomemlimit',
        gomemlimit,
        gogc,
        path: powertoolsLaunchScriptPath
      };
    } catch {}
  }

  return { kind: 'none', present: false, synced: false, status: 'missing', gomemlimit: '', gogc: '', path: '' };
}

export async function ensureLauncherMemLimit(paths: LauncherPaths = {}, memCfg: Partial<MemoryGuardConfig> = {}) {
  const gomemlimit = String(memCfg?.gomemlimit || '3072MiB');
  const gogc = String(memCfg?.gogc || '50');
  const status = inspectLauncherGuard(paths, memCfg);

  if (status.kind === 'app-script' && status.path && existsSync(status.path)) {
    const original = readFileSync(status.path, 'utf8');
    let updated = original;
    if (/export\s+GOMEMLIMIT=/m.test(updated)) {
      updated = updated.replace(/export\s+GOMEMLIMIT=.*$/m, `export GOMEMLIMIT="${gomemlimit}"`);
    } else {
      updated = updated.replace(/^(#!.*\n)/, `$1export GOMEMLIMIT="${gomemlimit}"\n`);
    }
    if (/export\s+GOGC=/m.test(updated)) {
      updated = updated.replace(/export\s+GOGC=.*$/m, `export GOGC="${gogc}"`);
    } else {
      updated = updated.replace(/^(export\s+GOMEMLIMIT=.*\n)/m, `$1export GOGC="${gogc}"\n`);
    }
    if (updated !== original) writeFileSync(status.path, updated, { mode: 0o755 });
    return { ok: true, healed: updated !== original, gomemlimit, gogc, path: status.path };
  }

  if (status.kind === 'powertools-launcher' && status.path && existsSync(status.path)) {
    const original = readFileSync(status.path, 'utf8');
    if (original.includes('buildMacMemoryGuardEnv')) {
      const updated = original
        .replace(/const DEFAULT_LS_GOMEMLIMIT = ['"][^'"]+['"];/, `const DEFAULT_LS_GOMEMLIMIT = '${gomemlimit}';`)
        .replace(/const DEFAULT_LS_GOGC = ['"][^'"]+['"];/, `const DEFAULT_LS_GOGC = '${gogc}';`);
      if (updated === original) return { ok: true, healed: false, gomemlimit, gogc, path: status.path };
      writeFileSync(`${status.path}.pre-keel.bak`, original, 'utf8');
      writeFileSync(status.path, updated, 'utf8');
      try {
        await execFileAsync(process.execPath, [status.path, '--dry-run'], { timeout: 8000 });
        return { ok: true, healed: true, gomemlimit, gogc, path: status.path };
      } catch (err) {
        try { writeFileSync(status.path, original, 'utf8'); } catch {}
        return { ok: false, healed: false, error: err instanceof Error ? err.message : 'verify-failed-reverted' };
      }
    }
  }

  return { ok: false, healed: false, reason: 'launcher_not_found' };
}

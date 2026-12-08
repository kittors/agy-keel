import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const LOCK_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);

export function isDirLockError(err: unknown): boolean {
  const code = String((err as { code?: unknown } | null)?.code || '').toUpperCase();
  if (LOCK_CODES.has(code)) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(?:EPERM|EBUSY|EACCES)\b/i.test(msg);
}

function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* short fallback wait */ }
  }
}

function copyFileWithRetry(src: string, dest: string, retries = 4): void {
  mkdirSync(dirname(dest), { recursive: true });
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      copyFileSync(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      if (!isDirLockError(err) || i === retries - 1) throw err;
      sleepSync(70 * (i + 1));
    }
  }
  throw lastErr;
}

export function syncDirInPlace(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  const srcEntries = readdirSync(srcDir, { withFileTypes: true });
  const expected = new Set<string>();

  for (const ent of srcEntries) {
    if (ent.name === '.git') continue;
    expected.add(ent.name);
    const sPath = join(srcDir, ent.name);
    const dPath = join(dstDir, ent.name);
    if (ent.isDirectory()) {
      if (existsSync(dPath) && !lstatSync(dPath).isDirectory()) {
        try { unlinkSync(dPath); } catch {}
      }
      syncDirInPlace(sPath, dPath);
    } else if (ent.isFile()) {
      copyFileWithRetry(sPath, dPath);
    }
  }

  for (const ent of readdirSync(dstDir, { withFileTypes: true })) {
    if (ent.name === '.git' || expected.has(ent.name)) continue;
    const stalePath = join(dstDir, ent.name);
    try {
      rmSync(stalePath, { recursive: true, force: true });
    } catch {
      // 个别被杀软/宿主瞬时锁住的旧文件不阻断更新
    }
  }
}

export function releaseCwdIfInside(targetDir: string): void {
  try {
    const cur = resolve(process.cwd()).toLowerCase();
    const tgt = resolve(targetDir).toLowerCase();
    if (cur === tgt || cur.startsWith(`${tgt}\\`) || cur.startsWith(`${tgt}/`)) {
      process.chdir(tmpdir());
    }
  } catch {}
}

export function triggerDetachedPluginReload(platform: NodeJS.Platform = process.platform): void {
  setTimeout(() => {
    try {
      if (platform === 'win32') {
        const script = [
          'const { execSync } = require("node:child_process");',
          'try { execSync("agy plugin disable agy-keel", { stdio: "ignore", shell: true, windowsHide: true, timeout: 12000 }); } catch {}',
          'setTimeout(() => {',
          '  try { execSync("agy plugin enable agy-keel", { stdio: "ignore", shell: true, windowsHide: true, timeout: 12000 }); } catch {}',
          '  process.exit(0);',
          '}, 1200);'
        ].join(' ');
        const child = spawn(process.execPath, ['-e', script], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          cwd: tmpdir(),
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
        });
        child.unref();
        return;
      }
      const child = spawn('sh', ['-c', 'agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel'], {
        detached: true,
        stdio: 'ignore',
        cwd: tmpdir()
      });
      child.unref();
    } catch {}
  }, 750);
}

export function spawnDeferredWindowsUpdate({
  stageDir,
  newRoot,
  pluginRoot
}: {
  stageDir: string;
  newRoot: string;
  pluginRoot: string;
}): void {
  const script = [
    'const { execSync } = require("node:child_process");',
    'const { cpSync, rmSync } = require("node:fs");',
    `const src = ${JSON.stringify(newRoot)};`,
    `const dst = ${JSON.stringify(pluginRoot)};`,
    `const stage = ${JSON.stringify(stageDir)};`,
    'try { execSync("agy plugin disable agy-keel", { stdio: "ignore", shell: true, windowsHide: true, timeout: 12000 }); } catch {}',
    'setTimeout(() => {',
    '  for (let i = 0; i < 6; i++) {',
    '    try { cpSync(src, dst, { recursive: true, force: true }); break; } catch {',
    '      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);',
    '    }',
    '  }',
    '  try { rmSync(stage, { recursive: true, force: true }); } catch {}',
    '  try { execSync("agy plugin enable agy-keel", { stdio: "ignore", shell: true, windowsHide: true, timeout: 12000 }); } catch {}',
    '  process.exit(0);',
    '}, 1500);'
  ].join('\n');
  setTimeout(() => {
    try {
      const child = spawn(process.execPath, ['-e', script], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        cwd: tmpdir(),
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
      });
      child.unref();
    } catch {}
  }, 600);
}

export interface ReplacePluginDirResult {
  mode: 'atomic' | 'in-place' | 'deferred';
}

export function replacePluginDirectory({
  newRoot,
  pluginRoot,
  stageDir,
  platform = process.platform,
  renameImpl = renameSync,
  spawnDeferred = spawnDeferredWindowsUpdate
}: {
  newRoot: string;
  pluginRoot: string;
  stageDir: string;
  platform?: NodeJS.Platform;
  renameImpl?: typeof renameSync;
  spawnDeferred?: typeof spawnDeferredWindowsUpdate;
}): ReplacePluginDirResult {
  releaseCwdIfInside(pluginRoot);

  // macOS / Linux 优先尝试原子 rename 替换；Windows 直接走免目录重命名的原地安全覆盖
  if (platform !== 'win32') {
    const backupDir = join(dirname(pluginRoot), `.agy-keel-backup-${Date.now()}`);
    let renamed = false;
    try {
      renameImpl(pluginRoot, backupDir);
      renamed = true;
    } catch (renameErr) {
      if (!isDirLockError(renameErr)) throw renameErr;
    }
    if (renamed) {
      try {
        cpSync(newRoot, pluginRoot, { recursive: true });
      } catch (copyErr) {
        try { rmSync(pluginRoot, { recursive: true, force: true }); } catch {}
        try { renameImpl(backupDir, pluginRoot); } catch {}
        throw copyErr;
      }
      try { rmSync(backupDir, { recursive: true, force: true }); } catch {}
      return { mode: 'atomic' };
    }
  }

  // Windows 及目录遇锁降级方案：先拷贝备份，再原地逐文件覆盖并清理陈旧文件（绝不重命名根目录）
  const backupDir = join(stageDir, 'backup-prev');
  if (existsSync(pluginRoot)) {
    try { cpSync(pluginRoot, backupDir, { recursive: true, force: true }); } catch {}
  }
  try {
    syncDirInPlace(newRoot, pluginRoot);
    return { mode: 'in-place' };
  } catch (syncErr) {
    if (existsSync(backupDir)) {
      try { syncDirInPlace(backupDir, pluginRoot); } catch {}
    }
    if (platform === 'win32' && isDirLockError(syncErr)) {
      spawnDeferred({ stageDir, newRoot, pluginRoot });
      return { mode: 'deferred' };
    }
    throw syncErr;
  }
}

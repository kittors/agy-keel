import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { PLUGIN_ROOT } from './paths.ts';
import type { UpdateCheckResult } from './updater.ts';
import { detectInstallMode, parseSha256Sums, verifySha256Buffer } from './updater.ts';

const execFileAsync = promisify(execFile);
const ALLOWED_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com'
]);
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;

export interface UpdateApplyStatus {
  state: 'idle' | 'checking' | 'downloading' | 'verifying' | 'installing' | 'reloading' | 'done' | 'error';
  progress: number;
  version: string;
  messageZh: string;
  messageEn: string;
  error?: string;
}

export function isAllowedReleaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function downloadReleaseBuffer(
  rawUrl: string,
  onProgress?: (pct: number) => void,
  redirectsLeft = 5
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!isAllowedReleaseUrl(rawUrl)) {
      reject(new Error('Blocked untrusted download host'));
      return;
    }
    const req = https.get(
      rawUrl,
      { headers: { 'User-Agent': 'agy-keel-updater/1.0', Accept: 'application/octet-stream,*/*' }, timeout: 45_000 },
      res => {
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) { reject(new Error('Too many redirects')); return; }
          const next = new URL(res.headers.location, rawUrl).toString();
          downloadReleaseBuffer(next, onProgress, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`Download failed (HTTP ${code})`));
          return;
        }
        const total = Number(res.headers['content-length'] || 0);
        const chunks: Buffer[] = [];
        let received = 0;
        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > MAX_DOWNLOAD_BYTES) {
            req.destroy();
            reject(new Error('Archive exceeds 32 MiB safety cap'));
            return;
          }
          chunks.push(chunk);
          if (total > 0 && onProgress) onProgress(Math.min(100, Math.round((received / total) * 100)));
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => { req.destroy(new Error('Download timed out')); });
    req.on('error', reject);
  });
}

function locateExtractedPluginRoot(extractDir: string): string | null {
  if (existsSync(join(extractDir, 'plugin.json')) && existsSync(join(extractDir, 'sidecars/keel/main.ts'))) {
    return extractDir;
  }
  for (const ent of readdirSync(extractDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const sub = join(extractDir, ent.name);
    if (existsSync(join(sub, 'plugin.json')) && existsSync(join(sub, 'sidecars/keel/main.ts'))) return sub;
  }
  return null;
}

function triggerDetachedPluginReload(): void {
  setTimeout(() => {
    try {
      const cmd = process.platform === 'win32'
        ? 'agy plugin disable agy-keel && timeout /t 1 /nobreak >nul && agy plugin enable agy-keel'
        : 'agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel';
      const child = process.platform === 'win32'
        ? spawn('cmd', ['/c', cmd], { detached: true, stdio: 'ignore' })
        : spawn('sh', ['-c', cmd], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch {}
  }, 750);
}

export function createUpdateApplier({
  check,
  pluginRoot = PLUGIN_ROOT
}: {
  check: (opts?: { force?: boolean }) => Promise<UpdateCheckResult>;
  pluginRoot?: string;
}) {
  let status: UpdateApplyStatus = {
    state: 'idle',
    progress: 0,
    version: '',
    messageZh: '',
    messageEn: ''
  };
  let inFlight = false;

  const setStatus = (patch: Partial<UpdateApplyStatus>) => {
    status = { ...status, ...patch };
  };

  async function apply({ force = false }: { force?: boolean } = {}): Promise<UpdateApplyStatus & { ok: boolean; reloaded?: boolean }> {
    if (inFlight) return { ...status, ok: status.state !== 'error' };
    inFlight = true;
    const stageDir = mkdtempSync(join(tmpdir(), 'keel-upd-'));
    try {
      setStatus({ state: 'checking', progress: 8, error: '', messageZh: '正在检查最新版本…', messageEn: 'Checking latest release…' });
      const info = await check({ force: true });
      if (!info.ok || !info.latestVersion) {
        throw new Error(info.error || 'Unable to query latest release');
      }
      if (!info.hasUpdate && !force) {
        setStatus({ state: 'done', progress: 100, version: info.latestVersion, messageZh: `当前 v${info.currentVersion} 已是最新版本`, messageEn: `v${info.currentVersion} is already up to date` });
        return { ...status, ok: true, reloaded: false };
      }

      const mode = detectInstallMode(pluginRoot);
      if (mode === 'symlink-git') {
        setStatus({ state: 'installing', progress: 50, version: info.latestVersion, messageZh: '检测到本地 Git 源码模式，正在拉取最新提交…', messageEn: 'Local Git link detected, pulling latest changes…' });
        const st = await execFileAsync('git', ['status', '--porcelain'], { cwd: pluginRoot, timeout: 8000 });
        if (st.stdout.trim()) {
          throw new Error('Git 工作区有未提交修改，为保护本地代码已暂停覆盖更新 / Working tree has uncommitted changes');
        }
        await execFileAsync('git', ['pull', '--ff-only'], { cwd: pluginRoot, timeout: 25_000 });
        setStatus({ state: 'reloading', progress: 96, version: info.latestVersion, messageZh: `已更新至 v${info.latestVersion}，正在热重载微核…`, messageEn: `Updated to v${info.latestVersion}, reloading microkernel…` });
        triggerDetachedPluginReload();
        return { ...status, ok: true, reloaded: true };
      }

      if (!info.tarballUrl) {
        throw new Error('最新 Release 缺少 .tar.gz 发行包 / Missing .tar.gz release asset');
      }

      setStatus({ state: 'downloading', progress: 20, version: info.latestVersion, messageZh: `正在下载 v${info.latestVersion} 发行包…`, messageEn: `Downloading v${info.latestVersion} archive…` });
      const [tarBuf, sumBuf] = await Promise.all([
        downloadReleaseBuffer(info.tarballUrl, pct => {
          setStatus({ progress: 20 + Math.round(pct * 0.45) });
        }),
        info.checksumUrl ? downloadReleaseBuffer(info.checksumUrl).catch(() => null) : Promise.resolve(null)
      ]);

      setStatus({ state: 'verifying', progress: 72, messageZh: '正在校验 SHA-256 完整性…', messageEn: 'Verifying SHA-256 integrity…' });
      if (sumBuf && info.assetName) {
        const sums = parseSha256Sums(sumBuf.toString('utf8'));
        const expected = sums.get(info.assetName);
        if (expected && !verifySha256Buffer(tarBuf, expected)) {
          throw new Error('SHA-256 校验未通过，已中止安装 / SHA-256 verification failed');
        }
      }

      setStatus({ state: 'installing', progress: 84, messageZh: '正在安全解压并替换插件文件…', messageEn: 'Extracting and installing update…' });
      const tarPath = join(stageDir, 'release.tar.gz');
      const extractDir = join(stageDir, 'extract');
      writeFileSync(tarPath, tarBuf);
      mkdirSafe(extractDir);
      await execFileAsync('tar', ['-xzf', tarPath, '-C', extractDir], { timeout: 25_000 });

      const newRoot = locateExtractedPluginRoot(extractDir);
      if (!newRoot) throw new Error('发行包结构无效，缺少 plugin.json / Invalid release archive layout');
      const manifest = JSON.parse(readFileSync(join(newRoot, 'plugin.json'), 'utf8')) as { version?: string };
      if (!manifest.version) throw new Error('发行包缺少版本号 / Missing version in plugin.json');

      const backupDir = join(dirname(pluginRoot), `.agy-keel-backup-${Date.now()}`);
      renameSync(pluginRoot, backupDir);
      try {
        cpSync(newRoot, pluginRoot, { recursive: true });
      } catch (copyErr) {
        try { rmSync(pluginRoot, { recursive: true, force: true }); } catch {}
        renameSync(backupDir, pluginRoot);
        throw copyErr;
      }
      try { rmSync(backupDir, { recursive: true, force: true }); } catch {}

      setStatus({ state: 'reloading', progress: 98, version: manifest.version, messageZh: `已安装 v${manifest.version}，正在热重载生效…`, messageEn: `Installed v${manifest.version}, hot-reloading…` });
      triggerDetachedPluginReload();
      return { ...status, ok: true, reloaded: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus({ state: 'error', progress: 0, error: msg, messageZh: `更新失败：${msg}`, messageEn: `Update failed: ${msg}` });
      return { ...status, ok: false, reloaded: false };
    } finally {
      inFlight = false;
      try { rmSync(stageDir, { recursive: true, force: true }); } catch {}
    }
  }

  return { apply, getStatus: () => ({ ...status }) };
}

function mkdirSafe(dir: string): void {
  if (!existsSync(dir)) {
    const tmpParent = mkdtempSync(join(dirname(dir), 'x-'));
    renameSync(tmpParent, dir);
  }
}

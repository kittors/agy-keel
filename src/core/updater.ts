import { createHash } from 'node:crypto';
import { requestLocalJson } from './http-client.ts';

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate?: boolean;
  releaseUrl?: string;
  tarballUrl?: string;
  checksumUrl?: string;
  error?: string;
}

export function compareSemver(a: unknown, b: unknown): number {
  const pa = String(a || '0.0.0').replace(/^v/, '').split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/, '').split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

export function verifySha256Buffer(buffer: Buffer | Uint8Array | string, expectedHex: unknown): boolean {
  const actual = createHash('sha256').update(buffer).digest('hex').toLowerCase();
  const expected = String(expectedHex || '').trim().toLowerCase();
  return Boolean(expected && actual === expected);
}

export function parseSha256Sums(text: unknown): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

interface GithubReleasePayload {
  tag_name?: string;
  html_url?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

export function createUpdateChecker(
  { repo = 'kittors/agy-keel', currentVersion = '0.1.0', ttlMs = 15 * 60_000 } = {}
) {
  let cache: { atMs: number; value: UpdateCheckResult | null } = { atMs: 0, value: null };

  async function check({ force = false, nowMs = Date.now() } = {}): Promise<UpdateCheckResult> {
    if (!force && cache.value && nowMs - cache.atMs < ttlMs) return cache.value;
    const res = await requestLocalJson<GithubReleasePayload>({
      url: `https://api.github.com/repos/${repo}/releases/latest`,
      headers: {
        'User-Agent': `agy-keel/${currentVersion}`,
        Accept: 'application/vnd.github+json'
      },
      timeoutMs: 4500
    });

    if (!res.ok || !res.data?.tag_name) {
      const value: UpdateCheckResult = {
        ok: false,
        currentVersion,
        error: res.status === 404 ? '仓库尚未发布正式 Release' : '检查更新暂时不可用'
      };
      cache = { atMs: nowMs, value };
      return value;
    }

    const latestVersion = String(res.data.tag_name).replace(/^v/, '');
    const assets = Array.isArray(res.data.assets) ? res.data.assets : [];
    const tarAsset = assets.find(a => String(a.name || '').endsWith('.tar.gz'));
    const sumAsset = assets.find(a => String(a.name || '') === 'SHA256SUMS.txt');

    const value: UpdateCheckResult = {
      ok: true,
      currentVersion,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      releaseUrl: res.data.html_url || '',
      tarballUrl: tarAsset?.browser_download_url || '',
      checksumUrl: sumAsset?.browser_download_url || ''
    };
    cache = { atMs: nowMs, value };
    return value;
  }

  return { check };
}

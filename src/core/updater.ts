import { createHash } from 'node:crypto';
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { requestLocalJson } from './http-client.ts';
import { PLUGIN_ROOT } from './paths.ts';
import { createUpdateApplier, type UpdateApplyStatus } from './updater-apply.ts';

export type { UpdateApplyStatus };

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate?: boolean;
  releaseName?: string;
  publishedAt?: string;
  releaseNotes?: string;
  releaseNotesZh?: string;
  releaseNotesEn?: string;
  releaseUrl?: string;
  tarballUrl?: string;
  checksumUrl?: string;
  assetName?: string;
  assetSize?: number;
  installMode?: 'managed' | 'symlink-git' | 'symlink';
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

export function splitBilingualReleaseNotes(rawBody: unknown): { zh: string; en: string } {
  const text = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  if (!text) return { zh: '', en: '' };

  const zhTag = text.match(/<!--\s*lang:zh\s*-->([\s\S]*?)<!--\s*\/lang:zh\s*-->/i);
  const enTag = text.match(/<!--\s*lang:en\s*-->([\s\S]*?)<!--\s*\/lang:en\s*-->/i);
  if (zhTag || enTag) {
    const zh = (zhTag?.[1] || '').trim();
    const en = (enTag?.[1] || '').trim();
    return { zh: zh || en || text, en: en || zh || text };
  }

  // 兼容无闭合标签的独占一行 <!-- lang:zh --> ... <!-- lang:en --> 分段格式（忽略行内正文提及）
  const zhMarker = /^[ \t]*<!--\s*lang:zh\s*-->[ \t]*$/im.exec(text);
  const enMarker = /^[ \t]*<!--\s*lang:en\s*-->[ \t]*$/im.exec(text);
  if (zhMarker && enMarker) {
    const stripEnd = (s: string) => s.replace(/<!--\s*\/lang:(?:zh|en)\s*-->/gi, '').trim();
    if (zhMarker.index < enMarker.index) {
      const zh = stripEnd(text.slice(zhMarker.index + zhMarker[0].length, enMarker.index));
      const en = stripEnd(text.slice(enMarker.index + enMarker[0].length));
      return { zh: zh || en || text, en: en || zh || text };
    }
    const en = stripEnd(text.slice(enMarker.index + enMarker[0].length, zhMarker.index));
    const zh = stripEnd(text.slice(zhMarker.index + zhMarker[0].length));
    return { zh: zh || en || text, en: en || zh || text };
  }

  const lines = text.split('\n');
  const enIdx = lines.findIndex(l => /^#{1,2}\s+(?:English|What's\s+New(?:\s*\(EN\))?|Release\s+Notes\s*\(EN\))\s*$/i.test(l.trim()));
  const zhIdx = lines.findIndex(l => /^#{1,2}\s+(?:简体中文|中文|更新内容(?:\s*\(ZH\))?|更新日志)\s*$/i.test(l.trim()));
  if (enIdx !== -1 && zhIdx !== -1) {
    const first = Math.min(enIdx, zhIdx);
    const second = Math.max(enIdx, zhIdx);
    const segA = lines.slice(first + 1, second).join('\n').replace(/^\s*---\s*$/gm, '').trim();
    const segB = lines.slice(second + 1).join('\n').replace(/^\s*---\s*$/gm, '').trim();
    const zh = zhIdx < enIdx ? segA : segB;
    const en = enIdx < zhIdx ? segA : segB;
    return { zh: zh || text, en: en || text };
  }

  const parts = text.split(/\n\s*---+\s*\n/).map(p => p.trim()).filter(Boolean);
  if (parts.length === 2) {
    const cjkRatio = (s: string) => {
      const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
      const lat = (s.match(/[A-Za-z]/g) || []).length;
      return cjk / Math.max(1, cjk + lat);
    };
    const r0 = cjkRatio(parts[0]);
    const r1 = cjkRatio(parts[1]);
    if (r0 >= 0.25 && r1 < 0.08) return { zh: parts[0], en: parts[1] };
    if (r1 >= 0.25 && r0 < 0.08) return { zh: parts[1], en: parts[0] };
  }

  return { zh: text, en: text };
}

export function detectInstallMode(rootDir = PLUGIN_ROOT): 'managed' | 'symlink-git' | 'symlink' {
  try {
    if (existsSync(join(rootDir, '.git'))) return 'symlink-git';
    if (lstatSync(rootDir).isSymbolicLink()) return 'symlink';
  } catch {}
  return 'managed';
}

interface GithubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
}

export function createUpdateChecker(
  { repo = 'kittors/agy-keel', currentVersion = '0.1.0', ttlMs = 15 * 60_000, pluginRoot = PLUGIN_ROOT } = {}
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
      timeoutMs: 6500
    });

    const installMode = detectInstallMode(pluginRoot);
    if (!res.ok || !res.data?.tag_name) {
      const value: UpdateCheckResult = {
        ok: false,
        currentVersion,
        installMode,
        error: res.status === 404 ? '仓库尚未发布正式 Release' : '检查更新暂时不可用'
      };
      cache = { atMs: nowMs, value };
      return value;
    }

    const latestVersion = String(res.data.tag_name).replace(/^v/, '');
    const assets = Array.isArray(res.data.assets) ? res.data.assets : [];
    const tarAsset = assets.find(a => String(a.name || '').endsWith('.tar.gz'));
    const sumAsset = assets.find(a => String(a.name || '') === 'SHA256SUMS.txt');
    const rawBody = String(res.data.body || '').trim();
    const notes = splitBilingualReleaseNotes(rawBody);

    const value: UpdateCheckResult = {
      ok: true,
      currentVersion,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      releaseName: String(res.data.name || res.data.tag_name || `v${latestVersion}`),
      publishedAt: String(res.data.published_at || ''),
      releaseNotes: rawBody,
      releaseNotesZh: notes.zh,
      releaseNotesEn: notes.en,
      releaseUrl: res.data.html_url || '',
      tarballUrl: tarAsset?.browser_download_url || '',
      checksumUrl: sumAsset?.browser_download_url || '',
      assetName: tarAsset?.name || '',
      assetSize: Number(tarAsset?.size || 0),
      installMode
    };
    cache = { atMs: nowMs, value };
    return value;
  }

  const applier = createUpdateApplier({ check, pluginRoot });

  return {
    check,
    apply: applier.apply,
    getStatus: applier.getStatus
  };
}

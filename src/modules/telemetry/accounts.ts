import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteJson } from '../../core/config.ts';

export interface AccountMeta {
  email: string;
  name: string;
  tier: string;
}

export interface AccountTimelineEntry {
  email: string;
  sinceMs: number;
}

export interface AccountDirectory {
  timeline: AccountTimelineEntry[];
  metaMap: Map<string, AccountMeta>;
}

export interface TierInput {
  name?: string;
  id?: string;
  description?: string;
}

export interface SubscriptionIdentity {
  family: string;
  multiplier: number | null;
  style: string;
  label: string;
  id: string;
}

export interface QuotaCheckpoint {
  tsMs?: number;
  fraction?: number;
  resetTimeMs?: number | null;
  observedTokens?: number;
  observedCost?: number;
  observedRequests?: number;
  epochId?: number;
  event?: 'init' | 'normal' | 'reset_time_shift' | 'quota_rebound' | 'account_switch';
}

export interface LocalQuotaSample {
  id: string;
  lastAt?: number;
  resetTimeMs?: number | null;
  lastFraction?: number | null;
  groupName?: string;
  bucketId?: string;
  epochId?: number;
  reboundAtMs?: number | null;
  lastReadyCapTokens?: number | null;
  lastReadyCapCostUsd?: number | null;
  checkpoints?: QuotaCheckpoint[];
}

export interface LiveQuotaBucketInput {
  bucketId?: string;
  window?: string;
  remainingFraction?: number | null;
  resetTimeMs?: number | null;
}

export interface LiveQuotaGroupInput {
  displayName?: string;
  buckets?: LiveQuotaBucketInput[];
}

export const FIVE_HOURS_MS = 5 * 3600_000;
export const SEVEN_DAYS_MS = 7 * 86400_000;

export function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function loadAccountDirectory(appDataDir: string): AccountDirectory {
  const timeline: AccountTimelineEntry[] = [];
  const metaMap = new Map<string, AccountMeta>();
  const ptDir = join(appDataDir, 'plugin_data', 'agy-powertools');
  const keelDir = join(appDataDir, 'keel');

  for (const p of [join(keelDir, 'accounts.json'), join(ptDir, 'accounts.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as { accounts?: unknown[] } | unknown[];
      const list = Array.isArray((parsed as { accounts?: unknown[] })?.accounts)
        ? ((parsed as { accounts: unknown[] }).accounts)
        : (Array.isArray(parsed) ? parsed : []);
      for (const raw of list) {
        const a = raw as Record<string, unknown> | null;
        const email = normalizeEmail(a?.email);
        if (!email || metaMap.has(email)) continue;
        const tierObj = a?.tier as Record<string, unknown> | undefined;
        metaMap.set(email, {
          email,
          name: String(a?.alias || a?.name || '').trim(),
          tier: String(tierObj?.name || tierObj?.id || '').trim()
        });
      }
    } catch {}
  }

  for (const p of [join(keelDir, 'account-timeline.json'), join(ptDir, 'account-timeline.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as unknown;
      if (!Array.isArray(parsed) || !parsed.length) continue;
      for (const raw of parsed) {
        const entry = raw as Record<string, unknown> | null;
        const email = normalizeEmail(entry?.email);
        const sinceMs = Number(entry?.sinceMs);
        if (email && Number.isFinite(sinceMs) && sinceMs >= 0) {
          timeline.push({ email, sinceMs });
          if (!metaMap.has(email)) metaMap.set(email, { email, name: '', tier: '' });
        }
      }
      if (timeline.length) break;
    } catch {}
  }

  for (const qPath of [join(keelDir, 'quota-samples.json'), join(ptDir, 'quota-samples.json')]) {
    try {
      if (!existsSync(qPath)) continue;
      const parsed = JSON.parse(readFileSync(qPath, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        for (const raw of parsed) {
          const s = raw as { id?: unknown } | null;
          if (typeof s?.id === 'string' && s.id.includes('::')) {
            const email = normalizeEmail(s.id.slice(0, s.id.indexOf('::')));
            if (email && !metaMap.has(email)) metaMap.set(email, { email, name: '', tier: '' });
          }
        }
      }
    } catch {}
  }

  timeline.sort((a, b) => a.sinceMs - b.sinceMs);
  return { timeline, metaMap };
}

export function resolveAccountAt(timeline: readonly AccountTimelineEntry[], tsMs: number): string {
  if (!timeline.length || !Number.isFinite(tsMs)) return '';
  let matched = '';
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].sinceMs <= tsMs) matched = timeline[i].email;
    else break;
  }
  return matched;
}

export function subscriptionIdentity(tier: TierInput | null = null): SubscriptionIdentity {
  const name = String(tier?.name || '').trim();
  const id = String(tier?.id || '').trim();
  const values = [name, id, String(tier?.description || '')].join(' ');
  const family = /ultra/i.test(values)
    ? 'ultra'
    : (/\bpro\b/i.test(values)
      ? 'pro'
      : (/plus/i.test(values)
        ? 'plus'
        : (/team|business|enterprise/i.test(values)
          ? 'team'
          : (/free|standard|default/i.test(values) ? 'free' : 'unknown'))));
  const multMatch = family === 'ultra' ? values.match(/(?:\bultra[\s_-]*|\b)(20|5)\s*[x×](?=$|[\W_])/i) : null;
  const multiplier = multMatch ? Number(multMatch[1]) : null;
  const label = family === 'ultra'
    ? (multiplier ? `Google AI Ultra ${multiplier}x` : (name || 'Google AI Ultra'))
    : (name || (family === 'pro' ? 'Google AI Pro' : (family === 'free' ? 'Free' : '未识别方案')));
  return { family, multiplier, style: family === 'ultra' && multiplier ? `ultra${multiplier}` : family, label, id };
}

export function quotaPoolKeyOf(groupName = '', bucketId = ''): string {
  const s = `${groupName} ${bucketId}`.toLowerCase();
  if (/argon/.test(s)) return 'argon';
  if (/claude|gpt|\b3p\b/.test(s)) return 'claude';
  if (/gemini/.test(s)) return 'gemini';
  return 'other';
}

export function quotaGroupDisplayTitle(rawName = '', poolKey = ''): string {
  if (poolKey === 'gemini') return 'Gemini 模型';
  if (poolKey === 'claude') return 'Claude 和 GPT 模型';
  if (poolKey === 'argon') return 'Argon 模型';
  return rawName || '其他模型';
}

export function readLocalQuotaSamples(appDataDir: string): LocalQuotaSample[] {
  const ptDir = join(appDataDir, 'plugin_data', 'agy-powertools');
  const keelDir = join(appDataDir, 'keel');
  for (const p of [join(keelDir, 'quota-samples.json'), join(ptDir, 'quota-samples.json')]) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as unknown;
      if (Array.isArray(parsed) && parsed.length) return parsed as LocalQuotaSample[];
    } catch {}
  }
  return [];
}

export function buildGroupsFromSamplesForAccount(
  acctSamples: readonly LocalQuotaSample[],
  now: number
): { rawGroups: LiveQuotaGroupInput[]; lastAt: number } {
  const latestByBucket = new Map<string, LocalQuotaSample>();
  let lastAt = 0;
  for (const s of acctSamples) {
    const bId = s.id.includes('::') ? s.id.slice(s.id.indexOf('::') + 2) : s.id;
    const prev = latestByBucket.get(bId);
    if (!prev || (Number(s.lastAt) || 0) > (Number(prev.lastAt) || 0)) latestByBucket.set(bId, s);
    if (Number(s.lastAt) > lastAt) lastAt = Number(s.lastAt);
  }
  const byPool = new Map<string, { displayName: string; buckets: LiveQuotaBucketInput[] }>();
  for (const [bId, s] of latestByBucket.entries()) {
    const pool = quotaPoolKeyOf('', bId);
    if (!byPool.has(pool)) byPool.set(pool, { displayName: quotaGroupDisplayTitle('', pool), buckets: [] });
    const lastCp = Array.isArray(s.checkpoints) && s.checkpoints.length ? s.checkpoints[s.checkpoints.length - 1] : null;
    const resetMs = Number.isFinite(s.resetTimeMs) ? Number(s.resetTimeMs) : null;
    const isExpired = resetMs != null && resetMs <= now;
    const frac = isExpired ? 1 : (typeof lastCp?.fraction === 'number' ? lastCp.fraction : null);
    byPool.get(pool)!.buckets.push({
      bucketId: bId,
      window: /weekly/i.test(bId) ? 'weekly' : '5h',
      remainingFraction: frac,
      resetTimeMs: isExpired ? null : resetMs
    });
  }
  if (!byPool.has('claude')) {
    byPool.set('claude', {
      displayName: 'Claude 和 GPT 模型',
      buckets: [
        { bucketId: 'claude-weekly', window: 'weekly', remainingFraction: 1, resetTimeMs: null },
        { bucketId: 'claude-5h', window: '5h', remainingFraction: 1, resetTimeMs: null }
      ]
    });
  }
  return {
    rawGroups: ['gemini', 'claude', 'argon', 'other'].filter(k => byPool.has(k)).map(k => byPool.get(k)!),
    lastAt
  };
}

export function persistReadyQuotaCaps(
  appDataDir: string,
  updates: readonly { id: string; capTokens: number; capCostUsd: number | null }[]
): void {
  if (!updates.length) return;
  const samplePath = join(appDataDir, 'keel', 'quota-samples.json');
  if (!existsSync(samplePath)) return;
  try {
    const list = JSON.parse(readFileSync(samplePath, 'utf8')) as LocalQuotaSample[];
    if (!Array.isArray(list) || !list.length) return;
    const byId = new Map(updates.map(u => [u.id, u]));
    let dirty = false;
    for (const s of list) {
      const u = s?.id ? byId.get(s.id) : undefined;
      if (!u || !Number.isFinite(u.capTokens) || u.capTokens <= 0) continue;
      const prev = Number(s.lastReadyCapTokens || 0);
      if (!prev || Math.abs(u.capTokens - prev) / prev >= 0.02) {
        s.lastReadyCapTokens = Math.round(u.capTokens);
        s.lastReadyCapCostUsd = u.capCostUsd != null && Number.isFinite(u.capCostUsd) ? Number(u.capCostUsd.toFixed(2)) : null;
        dirty = true;
      }
    }
    if (dirty) atomicWriteJson(samplePath, list);
  } catch {}
}

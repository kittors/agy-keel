import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
  fraction?: number;
  observedTokens?: number;
  observedCost?: number;
  observedRequests?: number;
}

export interface LocalQuotaSample {
  id: string;
  lastAt?: number;
  resetTimeMs?: number;
  lastFraction?: number;
  groupName?: string;
  bucketId?: string;
  checkpoints?: QuotaCheckpoint[];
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

  try {
    const qPath = join(ptDir, 'quota-samples.json');
    if (existsSync(qPath)) {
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
    }
  } catch {}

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

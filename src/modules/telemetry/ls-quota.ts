import { requestLocalJson } from '../../core/http-client.ts';
import type { LiveQuotaGroupInput, TierInput } from './accounts.ts';
import type { LiveQuotaInput } from './query-quota.ts';

export interface LsQuotaResult extends LiveQuotaInput {
  available: boolean;
  source: 'live-ls';
  reason?: string;
  fetchedAt: number;
  forceRefreshed?: boolean;
}

interface RawLsBucket {
  bucketId?: string;
  window?: string;
  disabled?: boolean;
  description?: string;
  remainingFraction?: number;
  remaining?: { case?: string; value?: number };
  resetTime?: string | { seconds?: number | string; nanos?: number | string };
  resetTimeMs?: number;
}

interface RawLsGroup {
  displayName?: string;
  buckets?: RawLsBucket[];
}

interface RawUserStatusPayload {
  userStatus?: {
    email?: string;
    name?: string;
    userTier?: { id?: string; name?: string; description?: string };
  };
}

interface RawQuotaSummaryPayload {
  response?: { groups?: RawLsGroup[] };
  groups?: RawLsGroup[];
  quotaGroups?: RawLsGroup[];
  userQuotaSummary?: { groups?: RawLsGroup[] };
}

function readFraction(b: RawLsBucket): number | null {
  const raw = b?.remaining?.case === 'remainingFraction' ? b.remaining.value : b?.remainingFraction;
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : null;
}

function readResetMs(b: RawLsBucket, frac: number | null): number | null {
  if (frac != null && frac >= 1 && b?.description === '') return null;
  if (Number.isFinite(b?.resetTimeMs)) return Number(b.resetTimeMs);
  const rt = b?.resetTime;
  if (rt && typeof rt === 'object' && rt.seconds != null) {
    return Number(rt.seconds) * 1000 + Math.floor((Number(rt.nanos) || 0) / 1e6);
  }
  if (typeof rt === 'string' && rt.trim()) {
    const parsed = Date.parse(rt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function normalizeLsQuotaPayload(
  statusPayload: RawUserStatusPayload | null,
  quotaPayload: RawQuotaSummaryPayload | null,
  nowMs = Date.now(),
  forceRefreshed = false
): LsQuotaResult {
  const us = statusPayload?.userStatus;
  const email = typeof us?.email === 'string' ? us.email.trim() : '';
  const name = typeof us?.name === 'string' ? us.name.trim() : '';
  const userTier: TierInput | null = us?.userTier
    ? {
        id: String(us.userTier.id || ''),
        name: String(us.userTier.name || ''),
        description: String(us.userTier.description || '')
      }
    : null;

  const rawGroups = quotaPayload?.response?.groups
    || quotaPayload?.groups
    || quotaPayload?.quotaGroups
    || quotaPayload?.userQuotaSummary?.groups
    || [];

  const groups: LiveQuotaGroupInput[] = (Array.isArray(rawGroups) ? rawGroups : [])
    .filter((g): g is RawLsGroup => Boolean(g && typeof g === 'object'))
    .map(g => ({
      displayName: String(g.displayName || ''),
      buckets: (Array.isArray(g.buckets) ? g.buckets : [])
        .filter((b): b is RawLsBucket => Boolean(b && b.disabled !== true))
        .map(b => {
          const remainingFraction = readFraction(b);
          const bucketId = String(b.bucketId || '');
          return {
            bucketId,
            window: (b.window === 'weekly' || /weekly/i.test(bucketId)) ? 'weekly' : '5h',
            remainingFraction,
            resetTimeMs: readResetMs(b, remainingFraction)
          };
        })
    }))
    .filter(g => (g.buckets?.length || 0) > 0);

  if (groups.length === 0) {
    return {
      available: false,
      source: 'live-ls',
      reason: email ? 'quota_empty' : 'not_signed_in',
      email,
      name,
      userTier,
      groups: [],
      fetchedAt: nowMs,
      forceRefreshed
    };
  }

  return {
    available: true,
    source: 'live-ls',
    email,
    name,
    userTier,
    groups,
    fetchedAt: nowMs,
    forceRefreshed
  };
}

let cachedLsQuota: LsQuotaResult | null = null;
let lastLsQuotaAtMs = 0;
let lastLsForceAtMs = 0;

export function clearLsQuotaCache(): void {
  cachedLsQuota = null;
  lastLsQuotaAtMs = 0;
  lastLsForceAtMs = 0;
}

export async function fetchLiveQuotaFromLanguageServer({
  forceRefresh = false,
  lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '',
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '',
  nowMs = Date.now()
}: {
  forceRefresh?: boolean;
  lsAddress?: string;
  csrfToken?: string;
  nowMs?: number;
} = {}): Promise<LsQuotaResult> {
  if (!lsAddress || !csrfToken) {
    return { available: false, source: 'live-ls', reason: 'ls_env_missing', groups: [], fetchedAt: nowMs };
  }
  if (!forceRefresh && cachedLsQuota?.available && nowMs - lastLsQuotaAtMs < 15_000) {
    return cachedLsQuota;
  }
  const allowForce = Boolean(forceRefresh) && (nowMs - lastLsForceAtMs >= 30_000);
  const headers = {
    'Content-Type': 'application/json',
    'Connect-Protocol-Version': '1',
    'x-antigravity-csrf-token': csrfToken
  };

  const [statusRes, quotaRes] = await Promise.all([
    requestLocalJson({
      url: `http://${lsAddress}/exa.language_server_pb.LanguageServerService/GetUserStatus`,
      method: 'POST',
      headers,
      body: '{}',
      timeoutMs: 3500
    }),
    requestLocalJson({
      url: `http://${lsAddress}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary`,
      method: 'POST',
      headers,
      body: JSON.stringify({ forceRefresh: allowForce }),
      timeoutMs: 4500
    })
  ]);

  if (!statusRes.ok && !quotaRes.ok) {
    return cachedLsQuota?.available
      ? cachedLsQuota
      : { available: false, source: 'live-ls', reason: 'ls_rpc_failed', groups: [], fetchedAt: nowMs };
  }

  const normalized = normalizeLsQuotaPayload(
    statusRes.ok ? (statusRes.data as RawUserStatusPayload | null) : null,
    quotaRes.ok ? (quotaRes.data as RawQuotaSummaryPayload | null) : null,
    Date.now(),
    allowForce
  );
  if (normalized.available) {
    if (allowForce) lastLsForceAtMs = normalized.fetchedAt;
    cachedLsQuota = normalized;
    lastLsQuotaAtMs = normalized.fetchedAt;
  }
  return normalized;
}

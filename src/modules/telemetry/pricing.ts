import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANTIGRAVITY_DIR } from '../../core/paths.ts';

export interface ModelPricingRate {
  model: string;
  input: number;
  cache: number;
  output: number;
  contextWindow: number;
}

export interface UsageCostInput {
  model?: string;
  role?: string;
  inputTokens?: number;
  cacheReadTokens?: number;
  outputTokens?: number;
}

export const BASELINE_RATES: readonly ModelPricingRate[] = [
  { model: 'gemini-4-carbon', input: 4, cache: 0.2, output: 20, contextWindow: 1000000 },
  { model: 'gemini-4-argon', input: 4, cache: 0.2, output: 20, contextWindow: 1000000 },
  { model: 'gemini-4-neon', input: 3, cache: 0.15, output: 15, contextWindow: 1000000 },
  { model: 'gemini-4-helium', input: 1.5, cache: 0.075, output: 7.5, contextWindow: 1000000 },
  { model: 'gemini-4-hydrogen', input: 1.5, cache: 0.075, output: 7.5, contextWindow: 1000000 },
  { model: 'gemini-3-1-pro', input: 2, cache: 0.2, output: 12, contextWindow: 1000000 },
  { model: 'gemini-3-8-flash', input: 0.5, cache: 0.05, output: 3, contextWindow: 1000000 },
  { model: 'claude-opus-5-5', input: 4, cache: 0.2, output: 20, contextWindow: 1000000 },
  { model: 'claude-sonnet-5-5', input: 2, cache: 0.1, output: 10, contextWindow: 1000000 },
  { model: 'claude-opus-4-6', input: 5, cache: 0.5, output: 25, contextWindow: 200000 },
  { model: 'claude-sonnet-4-6', input: 3, cache: 0.3, output: 15, contextWindow: 200000 }
];

const MODEL_KEY_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'gemini-carbon': 'gemini-4-carbon',
  'gemini-argon': 'gemini-4-argon',
  'gemini-neon': 'gemini-4-neon',
  'gemini-helium': 'gemini-4-helium',
  'gemini-hydrogen': 'gemini-4-hydrogen'
});

const CANONICAL_MODEL_TITLES: Readonly<Record<string, string>> = Object.freeze({
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemini-carbon': 'Gemini 4 Carbon',
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-argon': 'Gemini 4 Argon',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-neon': 'Gemini 4 Neon',
  'gemini-4-helium': 'Gemini Helium',
  'gemini-helium': 'Gemini Helium',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3-1-pro': 'Gemini 3.1 Pro',
  'gemini-3-8-flash': 'Gemini 3.8 Flash',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-4-6': 'Claude Opus 4.6',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6'
});

function stripModelSourcePrefix(raw: string): string {
  return String(raw || '').trim().replace(/^(?:agy-cli|models|google|anthropic|openai)\//i, '').trim();
}

export function canonicalModelDisplayName(modelLabel = ''): string {
  const cleaned = stripModelSourcePrefix(modelLabel)
    .replace(/\s*\((?:XHigh|Extra High|High|Medium|Low|Thinking|CLI)\)\s*$/i, '')
    .trim();
  if (!cleaned) return 'Unknown Model';
  if (/^orchestrator\b/i.test(cleaned)) return cleaned;
  const slug = cleaned.toLowerCase().replace(/\([^)]*\)/g, '').trim().replace(/\.+/g, '-').replace(/\s+/g, '-');
  if (CANONICAL_MODEL_TITLES[slug]) return CANONICAL_MODEL_TITLES[slug];
  for (const [prefix, title] of Object.entries(CANONICAL_MODEL_TITLES)) {
    if (slug.startsWith(`${prefix}-`)) return title;
  }
  if (!/[A-Z]/.test(cleaned) && /[-_]/.test(cleaned)) {
    return cleaned.split(/[-_]+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  return cleaned;
}

export function classifyHealthCellState(requests: number, errors: number, drops: number): 'empty' | 'ok' | 'warn' | 'drop' | 'err' {
  if (requests <= 0) return 'empty';
  const errRate = errors / requests;
  if (errRate >= 0.15 || (errors >= 2 && requests < 5)) return 'err';
  if (errors > 0) return 'warn';
  if (drops > 0) return 'drop';
  return 'ok';
}

export function aggregateCanonicalModelRows(rows: ReadonlyArray<Record<string, unknown>>, limit = 12) {
  const grouped = new Map<string, {
    model: string; requests: number; successCount: number; totalTokens: number;
    inputTokens: number; cacheReadTokens: number; costUsd: number;
    ttftSum: number; ttftCnt: number; timedOut: number; timedMs: number;
  }>();
  for (const r of rows) {
    const canon = canonicalModelDisplayName(String(r.model || ''));
    const cur = grouped.get(canon) || {
      model: canon, requests: 0, successCount: 0, totalTokens: 0,
      inputTokens: 0, cacheReadTokens: 0, costUsd: 0, ttftSum: 0, ttftCnt: 0, timedOut: 0, timedMs: 0
    };
    cur.requests += Number(r.requests) || 0;
    cur.successCount += Number(r.successCount) || 0;
    cur.totalTokens += Number(r.totalTokens) || 0;
    cur.inputTokens += Number(r.inputTokens) || 0;
    cur.cacheReadTokens += Number(r.cacheReadTokens) || 0;
    cur.costUsd += Number(r.costUsd) || 0;
    cur.ttftSum += Number(r.ttftSum) || 0;
    cur.ttftCnt += Number(r.ttftCnt) || 0;
    cur.timedOut += Number(r.timedOut) || 0;
    cur.timedMs += Number(r.timedMs) || 0;
    grouped.set(canon, cur);
  }
  return [...grouped.values()]
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, limit)
    .map(m => {
      const tIn = m.inputTokens + m.cacheReadTokens;
      return {
        model: m.model,
        requests: m.requests,
        successPercent: m.requests > 0 ? Math.round((m.successCount / m.requests) * 100) : 100,
        totalTokens: m.totalTokens,
        cacheHitPercent: tIn > 0 ? Number(((m.cacheReadTokens / tIn) * 100).toFixed(1)) : null,
        costUsd: Number(m.costUsd.toFixed(4)),
        avgTps: m.timedMs > 0 ? Number(((m.timedOut * 1000) / m.timedMs).toFixed(1)) : null,
        avgTtftMs: m.ttftCnt > 0 ? Math.round(m.ttftSum / m.ttftCnt) : null
      };
    });
}

export function normalizePricingKey(modelLabel = '', role = ''): string {
  const raw = stripModelSourcePrefix(modelLabel);
  if (/orchestrator/i.test(raw)) {
    if (role === 'execution' && /^orchestrator\b/i.test(raw)) return 'gemini-4-hydrogen';
    const claude = raw.match(/claude[\s-]*(opus|sonnet|haiku)[\s-]*(\d+)[.-](\d+)/i);
    if (claude) return `claude-${claude[1].toLowerCase()}-${claude[2]}-${claude[3]}`;
    if (/hydrogen/i.test(raw)) return 'gemini-4-hydrogen';
    if (/helium/i.test(raw)) return 'gemini-4-helium';
    if (/neon/i.test(raw)) return 'gemini-4-neon';
    if (/argon/i.test(raw)) return 'gemini-4-argon';
    if (/carbon/i.test(raw)) return 'gemini-4-carbon';
    return role === 'execution' ? 'gemini-4-hydrogen' : 'gemini-4-carbon';
  }
  const slug = raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .trim()
    .replace(/\.+/g, '-')
    .replace(/\s+/g, '-');
  return MODEL_KEY_ALIASES[slug] || slug;
}

export function loadPricingRates(appDataDir = ANTIGRAVITY_DIR): ModelPricingRate[] {
  const merged = BASELINE_RATES.map(r => ({ ...r }));
  const customPaths = [
    join(appDataDir, 'keel', 'pricing.json'),
    join(appDataDir, 'plugin_data', 'agy-powertools', 'pricing.json')
  ];
  for (const p of customPaths) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as { rates?: Array<Record<string, unknown>> };
      if (!Array.isArray(parsed?.rates)) continue;
      for (const r of parsed.rates) {
        if (!r || typeof r.model !== 'string') continue;
        const active = (r.next && typeof r.next === 'object' ? r.next : r) as Record<string, unknown>;
        const rec: ModelPricingRate = {
          model: r.model,
          input: Number(active.input),
          cache: Number(active.cache),
          output: Number(active.output),
          contextWindow: Number(active.contextWindow || r.contextWindow || 1000000)
        };
        if (![rec.input, rec.cache, rec.output].every(Number.isFinite)) continue;
        const idx = merged.findIndex(m => m.model === rec.model);
        if (idx >= 0) merged[idx] = rec;
        else merged.push(rec);
      }
      break;
    } catch {}
  }
  return merged;
}

export function findRateForModel(
  model = '',
  role = '',
  rates: readonly ModelPricingRate[] = BASELINE_RATES
): ModelPricingRate | null {
  const key = normalizePricingKey(model, role);
  if (!key) return null;
  const candidates = [key];
  const unversionedGem = key.replace(/^gemini-\d+(?:-\d+)?-/, 'gemini-');
  if (unversionedGem !== key) candidates.push(unversionedGem);
  const v4Gem = key.startsWith('gemini-') && !/^gemini-\d/.test(key) ? key.replace(/^gemini-/, 'gemini-4-') : '';
  if (v4Gem && !candidates.includes(v4Gem)) candidates.push(v4Gem);
  for (const k of candidates) {
    const exact = rates.find(r => k === r.model);
    if (exact) return exact;
  }
  let rate: ModelPricingRate | null = null;
  for (const k of candidates) {
    for (const cand of rates) {
      if (k.startsWith(`${cand.model}-`) && (!rate || cand.model.length > rate.model.length)) {
        rate = cand;
      }
      const candUnv = cand.model.replace(/^gemini-\d+(?:-\d+)?-/, 'gemini-');
      if (candUnv !== cand.model && (k === candUnv || k.startsWith(`${candUnv}-`)) && (!rate || candUnv.length > rate.model.replace(/^gemini-\d+(?:-\d+)?-/, 'gemini-').length)) {
        rate = cand;
      }
    }
    if (rate) return rate;
  }
  return null;
}

export function backfillMissingCosts(
  db: { prepare(sql: string): { all(): Array<Record<string, unknown>>; run(...params: Array<string | number>): unknown }; exec(sql: string): void } | null,
  rates: readonly ModelPricingRate[] = BASELINE_RATES
): number {
  if (!db) return 0;
  let updated = 0;
  const unpriced = db.prepare(`
    SELECT DISTINCT model, role
    FROM requests
    WHERE (cost_usd IS NULL OR cost_usd <= 0)
      AND (input_tokens + cache_read_tokens + output_tokens) > 0
  `).all();
  if (!unpriced.length) return 0;
  const updStmt = db.prepare(`
    UPDATE requests
    SET cost_usd = (input_tokens * ? + cache_read_tokens * ? + output_tokens * ?) / 1000000.0
    WHERE model = ?
      AND role = ?
      AND (cost_usd IS NULL OR cost_usd <= 0)
      AND (input_tokens + cache_read_tokens + output_tokens) > 0
  `);
  db.exec('BEGIN');
  try {
    for (const row of unpriced) {
      const model = String(row.model || '');
      const role = String(row.role || '');
      const rate = findRateForModel(model, role, rates);
      if (!rate) continue;
      const res = updStmt.run(rate.input, rate.cache, rate.output, model, role) as { changes?: number } | undefined;
      updated += Number(res?.changes || 0);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
  return updated;
}

export function estimateUsageCostUsd(
  { model = '', role = '', inputTokens = 0, cacheReadTokens = 0, outputTokens = 0 }: UsageCostInput,
  rates: readonly ModelPricingRate[] = BASELINE_RATES
): number | null {
  const rate = findRateForModel(model, role, rates);
  if (!rate) return null;
  const cost = (
    (Number(inputTokens) || 0) * rate.input
    + (Number(cacheReadTokens) || 0) * rate.cache
    + (Number(outputTokens) || 0) * rate.output
  ) / 1e6;
  return Number.isFinite(cost) ? cost : null;
}

export function getModelContextWindow(
  model = '',
  role = '',
  rates: readonly ModelPricingRate[] = BASELINE_RATES
): number {
  const rate = findRateForModel(model, role, rates);
  return rate?.contextWindow || 200000;
}

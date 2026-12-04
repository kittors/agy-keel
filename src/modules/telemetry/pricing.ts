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
  { model: 'gemini-4-hydrogen', input: 1.5, cache: 0.075, output: 7.5, contextWindow: 1000000 },
  { model: 'gemini-3-1-pro', input: 2, cache: 0.2, output: 12, contextWindow: 1000000 },
  { model: 'gemini-3-8-flash', input: 0.5, cache: 0.05, output: 3, contextWindow: 1000000 },
  { model: 'claude-opus-5-5', input: 4, cache: 0.2, output: 20, contextWindow: 1000000 },
  { model: 'claude-sonnet-5-5', input: 2, cache: 0.1, output: 10, contextWindow: 1000000 },
  { model: 'claude-opus-4-6', input: 5, cache: 0.5, output: 25, contextWindow: 200000 },
  { model: 'claude-sonnet-4-6', input: 3, cache: 0.3, output: 15, contextWindow: 200000 }
];

export function normalizePricingKey(modelLabel = '', role = ''): string {
  const raw = String(modelLabel || '').trim();
  if (/orchestrator/i.test(raw)) {
    if (role === 'execution' && /^orchestrator\b/i.test(raw)) return 'gemini-4-hydrogen';
    const claude = raw.match(/claude[\s-]*(opus|sonnet|haiku)[\s-]*(\d+)[.-](\d+)/i);
    if (claude) return `claude-${claude[1].toLowerCase()}-${claude[2]}-${claude[3]}`;
    if (/hydrogen/i.test(raw)) return 'gemini-4-hydrogen';
    if (/neon/i.test(raw)) return 'gemini-4-neon';
    if (/argon/i.test(raw)) return 'gemini-4-argon';
    if (/carbon/i.test(raw)) return 'gemini-4-carbon';
    return role === 'execution' ? 'gemini-4-hydrogen' : 'gemini-4-carbon';
  }
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .trim()
    .replace(/\.+/g, '-')
    .replace(/\s+/g, '-');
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
  let rate = rates.find(r => key === r.model) || null;
  if (!rate) {
    for (const cand of rates) {
      if (key.startsWith(`${cand.model}-`) && (!rate || cand.model.length > rate.model.length)) {
        rate = cand;
      }
    }
  }
  return rate;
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

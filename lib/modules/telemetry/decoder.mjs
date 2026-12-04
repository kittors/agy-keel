import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANTIGRAVITY_DIR } from '../../core/paths.mjs';

export const KNOWN_MODEL_ENUMS = new Map([
  [342, 'GPT-OSS 120B (Medium)'],
  [1016, 'Gemini 3.1 Pro (High)'],
  [1026, 'Claude Opus 4.6 (Thinking)'],
  [1035, 'Claude Sonnet 4.6 (Thinking)'],
  [1071, 'Gemini 3.6 Flash (High)'],
  [1132, 'Gemini 3.5 Flash (High)'],
  [1298, 'Gemini 3.7 Flash'],
  [1318, 'Gemini 3.8 Flash'],
  [1319, 'Gemini 3.8 Flash (Medium)'],
  [1320, 'Gemini 3.8 Flash'],
  [1401, 'Claude Opus 5.5 (Medium)'],
  [1402, 'Claude Opus 5.5 (High)'],
  [1417, 'Gemini 4 Argon (High)'],
  [1418, 'Gemini 4 Argon (Medium)'],
  [1419, 'Gemini 4 Argon (Low)'],
  [1427, 'Gemini 4 Carbon (High)'],
  [1437, 'Gemini 4 Carbon (Medium)'],
  [1525, 'Gemini 4 Hydrogen (High)'],
  [1526, 'Gemini 4 Hydrogen (Medium)'],
  [1528, 'Gemini 4 Hydrogen (XHigh)'],
  [1530, 'Gemini 4 Hydrogen (High)'],
  [1532, 'Gemini 4 Neon (High)'],
  [1533, 'Gemini 4 Neon (Medium)'],
  [1535, 'Gemini 4 Neon (XHigh)'],
  [1537, 'Orchestrator (Neon)'],
  [1668, 'Orchestrator (Argon)'],
  [1669, 'Gemini 4 Hydrogen (Orchestrator)']
]);

export const BASELINE_RATES = [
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

const UTF8_DECODER = new TextDecoder('utf-8');
const GEN_TOP_FIELDS = new Set([1, 2, 3, 5]);
const CHAT_FIELDS = new Set([3, 4, 11, 12, 14, 19, 21]);
const CHAT_CTX_FIELDS = new Set([3, 4, 9, 19, 21]);
const START_CTX_FIELDS = new Set([10]);
const CTX_META_FIELDS = new Set([1, 3, 4]);
const CTX_BREAKDOWN_FIELDS = new Set([1]);
const CTX_GROUP_FIELDS = new Set([1, 4, 5]);
const CTX_CHILD_FIELDS = new Set([1, 3]);
const PLANNER_CFG_FIELDS = new Set([60]);
const PLAN_EXEC_FIELDS = new Set([1]);
const USAGE_FIELDS = new Set([2, 3, 5, 9]);
const DURATION_FIELDS = new Set([1, 2]);
const STEP_META_FIELDS = new Set([1, 6, 7, 8, 32]);

export function readProtobufFields(bytes, wantedFields = null) {
  if (!bytes || bytes.length === 0) return new Map();
  const data = bytes instanceof Uint8Array ? bytes : Buffer.from(bytes);
  const result = new Map();
  let offset = 0;

  const readVarint = () => {
    let value = 0n;
    for (let shift = 0n; shift < 70n && offset < data.length; shift += 7n) {
      const byte = data[offset++];
      value |= BigInt(byte & 127) << shift;
      if (!(byte & 128)) return value;
    }
    throw new Error('Invalid protobuf varint');
  };

  while (offset < data.length) {
    const key = Number(readVarint());
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (!fieldNumber) throw new Error('Invalid protobuf field');
    const keep = !wantedFields || wantedFields.has(fieldNumber);
    let value;
    if (wireType === 0) {
      const v = Number(BigInt.asIntN(64, readVarint()));
      if (!keep) continue;
      value = v;
    } else if (wireType === 1 || wireType === 2 || wireType === 5) {
      const len = wireType === 2 ? Number(readVarint()) : wireType === 1 ? 8 : 4;
      if (len < 0 || offset + len > data.length) throw new Error('Truncated protobuf');
      if (keep) value = data.subarray(offset, offset + len);
      offset += len;
      if (!keep) continue;
    } else {
      throw new Error('Unsupported wire type');
    }
    if (!result.has(fieldNumber)) result.set(fieldNumber, []);
    result.get(fieldNumber).push(value);
  }
  return result;
}

export const pbFirst = (map, num, fallback = null) => map.get(num)?.[0] ?? fallback;
export const pbNested = (map, num, wanted = null) => readProtobufFields(pbFirst(map, num), wanted);
export function pbString(map, num) {
  const raw = pbFirst(map, num, null);
  if (!raw || raw.length === 0) return '';
  return UTF8_DECODER.decode(raw);
}

export function pbDurationMs(bytes) {
  if (!bytes || bytes.length === 0) return null;
  const m = readProtobufFields(bytes, DURATION_FIELDS);
  const sec = pbFirst(m, 1, 0);
  const nanos = pbFirst(m, 2, 0);
  const total = sec * 1000 + nanos / 1e6;
  return Number.isFinite(total) ? total : null;
}

export function pbTimestampMs(bytes) {
  const ms = pbDurationMs(bytes);
  return ms !== null && ms > 1e12 ? Math.round(ms) : null;
}

export function decodeContextWindowFromGenRow(bytes, fallbackWindow = 0) {
  if (!bytes || bytes.length === 0) return null;
  try {
    const generation = readProtobufFields(bytes, GEN_TOP_FIELDS);
    const chat = pbNested(generation, 1, CHAT_CTX_FIELDS);
    const usage = pbNested(chat, 4, USAGE_FIELDS);
    const start = pbNested(chat, 9, START_CTX_FIELDS);
    const ctx = pbNested(start, 10, CTX_META_FIELDS);
    const breakdown = pbNested(ctx, 3, CTX_BREAKDOWN_FIELDS);

    const inputTokens = pbFirst(usage, 2, 0) || 0;
    const cacheReadTokens = pbFirst(usage, 5, 0) || 0;
    const hasActual = usage.has(2) || usage.has(5);
    const actualUsed = hasActual ? (inputTokens + cacheReadTokens) : 0;
    const estUsed = pbFirst(ctx, 1, 0) || 0;
    const reportedMax = pbFirst(ctx, 4, 0) || 0;
    const usedTokens = actualUsed > 0 ? actualUsed : estUsed;
    const maxTokens = reportedMax > 0 && usedTokens <= reportedMax
      ? reportedMax
      : (fallbackWindow > 0 && usedTokens <= fallbackWindow ? fallbackWindow : (reportedMax || fallbackWindow || 0));

    const rawGroups = [];
    for (const [index, gBytes] of (breakdown.get(1) || []).entries()) {
      const g = readProtobufFields(gBytes, CTX_GROUP_FIELDS);
      const label = pbString(g, 1);
      const tokens = pbFirst(g, 4, 0) || 0;
      const children = (g.get(5) || []).map(cb => {
        const ch = readProtobufFields(cb, CTX_CHILD_FIELDS);
        return { label: pbString(ch, 1), tokens: pbFirst(ch, 3, 0) || 0 };
      });
      if (label === 'System Prompt') {
        const skills = children.find(c => String(c.label || '').toLowerCase() === 'skills' && c.tokens > 0);
        if (skills) {
          const rest = Math.max(0, tokens - skills.tokens);
          if (rest > 0) rawGroups.push({ key: `group-${index}`, label, tokens: rest, tone: 'active' });
          rawGroups.push({ key: 'skills', label: 'Skills', tokens: skills.tokens, tone: 'active' });
          continue;
        }
      }
      if (tokens > 0) rawGroups.push({ key: `group-${index}`, label: label || `group-${index}`, tokens, tone: 'active' });
    }

    const pct = (n) => (maxTokens > 0 ? Number(((n / maxTokens) * 100).toFixed(1)) : null);
    const groupSum = rawGroups.reduce((s, g) => s + g.tokens, 0);
    // 按服务端真实总输入 Token 使用最大余数法等比例折算各分类，保证加总严格一致
    let categories = [];
    if (groupSum > 0 && usedTokens > 0) {
      const exact = rawGroups.map(g => (usedTokens * g.tokens) / groupSum);
      const floors = exact.map(Math.floor);
      const rem = usedTokens - floors.reduce((a, b) => a + b, 0);
      const order = exact.map((v, i) => ({ i, r: v - floors[i] })).sort((a, b) => b.r - a.r);
      for (let k = 0; k < rem; k++) floors[order[k % order.length].i] += 1;
      categories = rawGroups.map((g, i) => ({
        key: g.key,
        label: g.label,
        tokens: floors[i],
        percent: pct(floors[i]),
        tone: g.tone
      }));
    } else if (usedTokens > 0) {
      categories = [{ key: 'input', label: 'Input Context', tokens: usedTokens, percent: pct(usedTokens), tone: 'active' }];
    }

    const freeTokens = maxTokens > 0 ? Math.max(0, maxTokens - usedTokens) : null;
    if (freeTokens !== null) {
      categories.push({ key: 'free', label: 'Free Space', tokens: freeTokens, percent: pct(freeTokens), tone: 'free' });
    }

    return {
      usedTokens,
      maxTokens: maxTokens || null,
      usedPercent: pct(usedTokens),
      freeTokens,
      freePercent: freeTokens !== null ? pct(freeTokens) : null,
      cacheReadTokens,
      inputTokens,
      categories
    };
  } catch {
    return null;
  }
}

export function decodeStepTimings(bytes) {
  if (!bytes || bytes.length === 0) return null;
  try {
    const mf = readProtobufFields(bytes, STEP_META_FIELDS);
    return {
      createdMs: pbTimestampMs(pbFirst(mf, 1)),
      viewableMs: pbTimestampMs(pbFirst(mf, 6)),
      finishedMs: pbTimestampMs(pbFirst(mf, 7)),
      completedMs: pbTimestampMs(pbFirst(mf, 8)),
      startedMs: pbTimestampMs(pbFirst(mf, 32))
    };
  } catch {
    return null;
  }
}

export function decodeStepMetaStartedMs(bytes) {
  if (!bytes || bytes.length === 0) return null;
  try {
    const mf = readProtobufFields(bytes, STEP_META_FIELDS);
    return pbDurationMs(pbFirst(mf, 32)) ?? pbDurationMs(pbFirst(mf, 1));
  } catch {
    return null;
  }
}

export function decodeGenerationRow(bytes) {
  const generation = readProtobufFields(bytes, GEN_TOP_FIELDS);
  const chat = pbNested(generation, 1, CHAT_FIELDS);
  const plannerConfig = pbNested(generation, 3, PLANNER_CFG_FIELDS);
  const planExecute = pbNested(plannerConfig, 60, PLAN_EXEC_FIELDS);
  const usage = pbNested(chat, 4, USAGE_FIELDS);
  const modelEnum = pbFirst(chat, 3, 0) || null;
  const executionModelEnum = pbFirst(planExecute, 1, 0) || null;
  const modelName = pbString(chat, 21) || pbString(chat, 19) || KNOWN_MODEL_ENUMS.get(modelEnum) || '';
  const role = executionModelEnum ? (modelEnum === executionModelEnum ? 'execution' : 'planner') : '';
  const error = pbString(generation, 5);
  const retries = Math.max(0, Number(pbFirst(chat, 14, 0)) || 0);
  const stepIndices = (generation.get(2) || []).flatMap(val => {
    if (typeof val === 'number') return [val];
    const indices = [];
    let cur = 0;
    let shift = 0;
    for (const byte of val) {
      cur |= (byte & 127) << shift;
      if (byte & 128) shift += 7;
      else {
        indices.push(cur);
        cur = 0;
        shift = 0;
      }
    }
    return indices;
  });
  const createdMs = null;

  const inputTokens = Math.max(0, Number(pbFirst(usage, 2, 0)) || 0);
  const cacheReadTokens = Math.max(0, Number(pbFirst(usage, 5, 0)) || 0);
  const outputTokens = Math.max(0, Number(pbFirst(usage, 3, 0)) || 0);
  const thinkingTokens = Math.max(0, Number(pbFirst(usage, 9, 0)) || 0);
  const ttftMs = pbDurationMs(pbFirst(chat, 11));
  const streamingMs = pbDurationMs(pbFirst(chat, 12));

  // 过滤尾包缓冲瞬间刷出导致的虚高 TPS（streamingMs < 150ms 且输出超过 120 token）
  const isBufferedTail = outputTokens >= 120 && Number.isFinite(streamingMs) && streamingMs > 0 && streamingMs < 150;
  const effectiveDurationMs = isBufferedTail && Number.isFinite(ttftMs) ? (ttftMs + streamingMs) : streamingMs;
  const tps = outputTokens > 0 && Number.isFinite(effectiveDurationMs) && effectiveDurationMs > 0
    ? Number(((outputTokens * 1000) / effectiveDurationMs).toFixed(1))
    : null;

  return {
    modelName,
    role,
    stepIndices,
    error,
    retries,
    createdMs,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    ttftMs: Number.isFinite(ttftMs) ? Math.round(ttftMs) : null,
    streamingMs: Number.isFinite(streamingMs) ? Math.round(streamingMs) : null,
    tps,
    isBufferedTail
  };
}

export function normalizePricingKey(modelLabel = '', role = '') {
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

export function loadPricingRates(appDataDir = ANTIGRAVITY_DIR) {
  const merged = BASELINE_RATES.map(r => ({ ...r }));
  const customPaths = [
    join(appDataDir, 'keel', 'pricing.json'),
    join(appDataDir, 'plugin_data', 'agy-powertools', 'pricing.json')
  ];
  for (const p of customPaths) {
    try {
      if (!existsSync(p)) continue;
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      if (!Array.isArray(parsed?.rates)) continue;
      for (const r of parsed.rates) {
        if (!r || typeof r.model !== 'string') continue;
        const active = r.next || r;
        const rec = {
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

export function findRateForModel(model = '', role = '', rates = BASELINE_RATES) {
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

export function estimateUsageCostUsd({ model = '', role = '', inputTokens = 0, cacheReadTokens = 0, outputTokens = 0 }, rates = BASELINE_RATES) {
  const rate = findRateForModel(model, role, rates);
  if (!rate) return null;
  const cost = (
    (Number(inputTokens) || 0) * rate.input
    + (Number(cacheReadTokens) || 0) * rate.cache
    + (Number(outputTokens) || 0) * rate.output
  ) / 1e6;
  return Number.isFinite(cost) ? cost : null;
}

export function getModelContextWindow(model = '', role = '', rates = BASELINE_RATES) {
  const rate = findRateForModel(model, role, rates);
  return rate?.contextWindow || 200000;
}

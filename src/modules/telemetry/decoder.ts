export {
  BASELINE_RATES,
  backfillMissingCosts,
  estimateUsageCostUsd,
  findRateForModel,
  getModelContextWindow,
  loadPricingRates,
  normalizePricingKey
} from './pricing.ts';
export type { ModelPricingRate, UsageCostInput } from './pricing.ts';

export type PbFieldValue = number | Uint8Array;
export type PbFieldMap = Map<number, PbFieldValue[]>;

export interface DecodedContextCategory {
  key: string;
  label: string;
  tokens: number;
  percent: number | null;
  tone: 'active' | 'free';
}

export interface DecodedContextWindow {
  usedTokens: number;
  maxTokens: number | null;
  usedPercent: number | null;
  freeTokens: number | null;
  freePercent: number | null;
  cacheReadTokens: number;
  inputTokens: number;
  categories: DecodedContextCategory[];
  compactions?: number;
}

export interface DecodedStepTimings {
  createdMs: number | null;
  viewableMs: number | null;
  finishedMs: number | null;
  completedMs: number | null;
  startedMs: number | null;
}

export interface DecodedGenerationRow {
  modelName: string;
  rawModelSlug?: string;
  role: string;
  stepIndices: number[];
  error: string;
  retries: number;
  createdMs: number | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  ttftMs: number | null;
  streamingMs: number | null;
  tps: number | null;
  isBufferedTail: boolean;
}

export const KNOWN_MODEL_ENUMS = new Map<number, string>([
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
  [1559, 'Gemini Helium (XHigh)'],
  [1668, 'Orchestrator (Argon)'],
  [1669, 'Gemini 4 Hydrogen (Orchestrator)']
]);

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

export function readProtobufFields(
  bytes: Uint8Array | Buffer | ArrayBufferView | null | undefined,
  wantedFields: Set<number> | null = null
): PbFieldMap {
  if (!bytes) return new Map();
  const data = bytes instanceof Uint8Array
    ? bytes
    : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.length === 0) return new Map();
  const result: PbFieldMap = new Map();
  let offset = 0;

  const readVarint = (): bigint => {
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
    let value: PbFieldValue | undefined;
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
    if (value === undefined) continue;
    const list = result.get(fieldNumber);
    if (list) list.push(value);
    else result.set(fieldNumber, [value]);
  }
  return result;
}

export function pbFirst(map: PbFieldMap, num: number): PbFieldValue | null;
export function pbFirst<T>(map: PbFieldMap, num: number, fallback: T): PbFieldValue | T;
export function pbFirst<T>(map: PbFieldMap, num: number, fallback?: T): PbFieldValue | T | null {
  const first = map.get(num)?.[0];
  return first !== undefined ? first : (fallback !== undefined ? fallback : null);
}

function pbFirstNum(map: PbFieldMap, num: number, fallback = 0): number {
  const v = pbFirst(map, num, fallback);
  return typeof v === 'number' ? v : fallback;
}

function pbFirstBytes(map: PbFieldMap, num: number): Uint8Array | null {
  const v = pbFirst(map, num, null);
  return v instanceof Uint8Array ? v : null;
}

export function pbNested(map: PbFieldMap, num: number, wanted: Set<number> | null = null): PbFieldMap {
  return readProtobufFields(pbFirstBytes(map, num), wanted);
}

export function pbString(map: PbFieldMap, num: number): string {
  const raw = pbFirstBytes(map, num);
  if (!raw || raw.length === 0) return '';
  return UTF8_DECODER.decode(raw);
}

export function pbDurationMs(bytes: Uint8Array | null | undefined): number | null {
  if (!bytes || bytes.length === 0) return null;
  const m = readProtobufFields(bytes, DURATION_FIELDS);
  const sec = pbFirstNum(m, 1, 0);
  const nanos = pbFirstNum(m, 2, 0);
  const total = sec * 1000 + nanos / 1e6;
  return Number.isFinite(total) ? total : null;
}

export function pbTimestampMs(bytes: Uint8Array | null | undefined): number | null {
  const ms = pbDurationMs(bytes);
  return ms !== null && ms > 1e12 ? Math.round(ms) : null;
}

export function decodeContextWindowFromGenRow(
  bytes: Uint8Array | Buffer | null | undefined,
  fallbackWindow = 0
): DecodedContextWindow | null {
  if (!bytes || bytes.length === 0) return null;
  try {
    const generation = readProtobufFields(bytes, GEN_TOP_FIELDS);
    const chat = pbNested(generation, 1, CHAT_CTX_FIELDS);
    const usage = pbNested(chat, 4, USAGE_FIELDS);
    const start = pbNested(chat, 9, START_CTX_FIELDS);
    const ctx = pbNested(start, 10, CTX_META_FIELDS);
    const breakdown = pbNested(ctx, 3, CTX_BREAKDOWN_FIELDS);

    const inputTokens = pbFirstNum(usage, 2, 0);
    const cacheReadTokens = pbFirstNum(usage, 5, 0);
    const hasActual = usage.has(2) || usage.has(5);
    const actualUsed = hasActual ? (inputTokens + cacheReadTokens) : 0;
    const estUsed = pbFirstNum(ctx, 1, 0);
    const reportedMax = pbFirstNum(ctx, 4, 0);
    const usedTokens = actualUsed > 0 ? actualUsed : estUsed;
    const maxTokens = reportedMax > 0 && usedTokens <= reportedMax
      ? reportedMax
      : (fallbackWindow > 0 && usedTokens <= fallbackWindow ? fallbackWindow : (reportedMax || fallbackWindow || 0));

    const rawGroups: Array<{ key: string; label: string; tokens: number; tone: 'active' | 'free' }> = [];
    for (const [index, gVal] of (breakdown.get(1) || []).entries()) {
      if (!(gVal instanceof Uint8Array)) continue;
      const g = readProtobufFields(gVal, CTX_GROUP_FIELDS);
      const label = pbString(g, 1);
      const tokens = pbFirstNum(g, 4, 0);
      const children = (g.get(5) || []).flatMap(cb => {
        if (!(cb instanceof Uint8Array)) return [];
        const ch = readProtobufFields(cb, CTX_CHILD_FIELDS);
        return [{ label: pbString(ch, 1), tokens: pbFirstNum(ch, 3, 0) }];
      });
      if (label === 'System Prompt') {
        const skills = children.find(c => c.label.toLowerCase() === 'skills' && c.tokens > 0);
        if (skills) {
          const rest = Math.max(0, tokens - skills.tokens);
          if (rest > 0) rawGroups.push({ key: `group-${index}`, label, tokens: rest, tone: 'active' });
          rawGroups.push({ key: 'skills', label: 'Skills', tokens: skills.tokens, tone: 'active' });
          continue;
        }
      }
      if (tokens > 0) rawGroups.push({ key: `group-${index}`, label: label || `group-${index}`, tokens, tone: 'active' });
    }

    const pct = (n: number): number | null => (maxTokens > 0 ? Number(((n / maxTokens) * 100).toFixed(1)) : null);
    const groupSum = rawGroups.reduce((s, g) => s + g.tokens, 0);
    let categories: DecodedContextCategory[] = [];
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

export function decodeStepTimings(bytes: Uint8Array | Buffer | null | undefined): DecodedStepTimings | null {
  if (!bytes || bytes.length === 0) return null;
  try {
    const mf = readProtobufFields(bytes, STEP_META_FIELDS);
    return {
      createdMs: pbTimestampMs(pbFirstBytes(mf, 1)),
      viewableMs: pbTimestampMs(pbFirstBytes(mf, 6)),
      finishedMs: pbTimestampMs(pbFirstBytes(mf, 7)),
      completedMs: pbTimestampMs(pbFirstBytes(mf, 8)),
      startedMs: pbTimestampMs(pbFirstBytes(mf, 32))
    };
  } catch {
    return null;
  }
}

export function decodeStepMetaStartedMs(bytes: Uint8Array | Buffer | null | undefined): number | null {
  if (!bytes || bytes.length === 0) return null;
  try {
    const mf = readProtobufFields(bytes, STEP_META_FIELDS);
    return pbDurationMs(pbFirstBytes(mf, 32)) ?? pbDurationMs(pbFirstBytes(mf, 1));
  } catch {
    return null;
  }
}

export function decodeGenerationRow(bytes: Uint8Array | Buffer): DecodedGenerationRow {
  const generation = readProtobufFields(bytes, GEN_TOP_FIELDS);
  const chat = pbNested(generation, 1, CHAT_FIELDS);
  const plannerConfig = pbNested(generation, 3, PLANNER_CFG_FIELDS);
  const planExecute = pbNested(plannerConfig, 60, PLAN_EXEC_FIELDS);
  const usage = pbNested(chat, 4, USAGE_FIELDS);
  const modelEnum = pbFirstNum(chat, 3, 0) || null;
  const executionModelEnum = pbFirstNum(planExecute, 1, 0) || null;
  const rawModelSlug = pbString(chat, 19);
  const modelName = pbString(chat, 21) || rawModelSlug || (modelEnum ? KNOWN_MODEL_ENUMS.get(modelEnum) : '') || '';
  const role = executionModelEnum ? (modelEnum === executionModelEnum ? 'execution' : 'planner') : '';
  const error = pbString(generation, 5);
  const retries = Math.max(0, pbFirstNum(chat, 14, 0));
  const stepIndices = (generation.get(2) || []).flatMap(val => {
    if (typeof val === 'number') return [val];
    const indices: number[] = [];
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

  const inputTokens = Math.max(0, pbFirstNum(usage, 2, 0));
  const cacheReadTokens = Math.max(0, pbFirstNum(usage, 5, 0));
  const outputTokens = Math.max(0, pbFirstNum(usage, 3, 0));
  const thinkingTokens = Math.max(0, pbFirstNum(usage, 9, 0));
  const ttftMs = pbDurationMs(pbFirstBytes(chat, 11));
  const streamingMs = pbDurationMs(pbFirstBytes(chat, 12));

  // 过滤尾包缓冲瞬间刷出导致的虚高 TPS（streamingMs < 150ms 且输出超过 120 token）
  const isBufferedTail = outputTokens >= 120 && streamingMs !== null && Number.isFinite(streamingMs) && streamingMs > 0 && streamingMs < 150;
  const effectiveDurationMs = isBufferedTail && ttftMs !== null && Number.isFinite(ttftMs)
    ? (ttftMs + streamingMs)
    : streamingMs;
  const tps = outputTokens > 0 && effectiveDurationMs !== null && Number.isFinite(effectiveDurationMs) && effectiveDurationMs > 0
    ? Number(((outputTokens * 1000) / effectiveDurationMs).toFixed(1))
    : null;

  return {
    modelName,
    rawModelSlug,
    role,
    stepIndices,
    error,
    retries,
    createdMs: null,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    ttftMs: ttftMs !== null && Number.isFinite(ttftMs) ? Math.round(ttftMs) : null,
    streamingMs: streamingMs !== null && Number.isFinite(streamingMs) ? Math.round(streamingMs) : null,
    tps,
    isBufferedTail
  };
}

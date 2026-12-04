import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRAIN_DIR } from '../../core/paths.ts';

const MAX_SCAN_FILES = 120;
const MAX_SCAN_BYTES_PER_FILE = 16 * 1024 * 1024;
const MAX_SCAN_TIME_MS = 450;
const CHUNK_BYTES = 64 * 1024;
const SHARED_BUF = Buffer.allocUnsafe(CHUNK_BYTES);

export type SearchHitKind = 'text' | 'code' | 'command';

export interface ConversationSearchHit {
  conversationId: string;
  title: string;
  turnNumber: number;
  stepIndex: number | null;
  role: 'user' | 'assistant' | 'tool';
  kind: SearchHitKind;
  snippet: string;
  updatedAtMs: number;
}

export interface ConversationSearchResult {
  query: string;
  results: ConversationSearchHit[];
  scanned: number;
}

export interface SearchConversationsOptions {
  brainDir?: string;
  limit?: number;
  maxFiles?: number;
}

interface RawSearchStep {
  type?: string;
  step_index?: number;
  content?: unknown;
  tool_calls?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

function buildSnippet(text: string, index: number, queryLen: number): string {
  const start = Math.max(0, index - 44);
  const end = Math.min(text.length, index + queryLen + 76);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function detectMatchInStep(
  step: RawSearchStep,
  lowerQ: string,
  queryLen: number
): { snippet: string; kind: SearchHitKind } | null {
  // 1) 优先匹配终端命令与工具调用参数
  if (Array.isArray(step.tool_calls)) {
    for (const tc of step.tool_calls) {
      const cmd = typeof tc?.args?.CommandLine === 'string' ? tc.args.CommandLine : '';
      if (cmd) {
        const idx = cmd.toLowerCase().indexOf(lowerQ);
        if (idx >= 0) return { snippet: `$ ${buildSnippet(cmd, idx, queryLen)}`, kind: 'command' };
      }
      const argsStr = tc?.args ? JSON.stringify(tc.args) : '';
      const aIdx = argsStr.toLowerCase().indexOf(lowerQ);
      if (aIdx >= 0) {
        return {
          snippet: `${tc.name || 'tool'}: ${buildSnippet(argsStr, aIdx, queryLen)}`,
          kind: tc?.name === 'run_command' ? 'command' : 'code'
        };
      }
    }
  }

  // 2) 匹配正文与代码块（排除 CONTEXT_SUMMARY / ADDITIONAL_METADATA 系统噪音）
  let content = typeof step.content === 'string' ? step.content : '';
  if (!content) return null;
  if (step.type === 'USER_INPUT') {
    content = content
      .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
      .replace(/<\/?USER_REQUEST>/gi, '');
  }
  const idx = content.toLowerCase().indexOf(lowerQ);
  if (idx < 0) return null;

  const before = content.slice(Math.max(0, idx - 600), idx);
  const fenceCount = (before.match(/```/g) || []).length;
  const kind: SearchHitKind = step.type === 'GENERIC'
    ? 'command'
    : (fenceCount % 2 === 1 ? 'code' : 'text');
  return { snippet: buildSnippet(content, idx, queryLen), kind };
}

function scanTranscriptFile(
  filePath: string,
  convId: string,
  mtimeMs: number,
  lowerQ: string,
  queryLen: number
): ConversationSearchHit | null {
  let fd: number | undefined;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return null;
    fd = openSync(filePath, 'r');

    const startOffset = st.size > MAX_SCAN_BYTES_PER_FILE ? (st.size - MAX_SCAN_BYTES_PER_FILE) : 0;
    let pos = startOffset;
    let remainder = '';
    let turn = 0;
    let firstTitle = '';
    let bestHit: ConversationSearchHit | null = null;

    const processLine = (line: string): void => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const isUserHead = trimmed.slice(0, 140).includes('"USER_INPUT"');
      const hasMatch = trimmed.toLowerCase().includes(lowerQ);
      if (!isUserHead && !hasMatch) return;

      let step: RawSearchStep;
      try { step = JSON.parse(trimmed) as RawSearchStep; } catch { return; }
      if (!step || typeof step !== 'object') return;

      if (step.type === 'USER_INPUT') {
        const raw = typeof step.content === 'string' ? step.content : '';
        if (!/^Error: The stream was interrupted/i.test(raw)) {
          turn++;
          if (!firstTitle && raw) firstTitle = cleanTitle(raw);
        }
      }
      if (!hasMatch) return;

      const matched = detectMatchInStep(step, lowerQ, queryLen);
      if (!matched) return;
      // 保留最新轮次的命中，优先命中正文/代码块/命令
      bestHit = {
        conversationId: convId,
        title: firstTitle || convId.slice(0, 12),
        turnNumber: Math.max(1, turn),
        stepIndex: typeof step.step_index === 'number' && Number.isInteger(step.step_index) ? step.step_index : null,
        role: step.type === 'USER_INPUT' ? 'user' : step.type === 'PLANNER_RESPONSE' ? 'assistant' : 'tool',
        kind: matched.kind,
        snippet: matched.snippet,
        updatedAtMs: mtimeMs
      };
    };

    while (pos < st.size) {
      const toRead = Math.min(CHUNK_BYTES, st.size - pos);
      const n = readSync(fd, SHARED_BUF, 0, toRead, pos);
      if (n <= 0) break;
      const chunk = remainder + SHARED_BUF.subarray(0, n).toString('utf8');
      const lines = chunk.split(/\r?\n/);
      remainder = lines.pop() ?? '';
      for (const ln of lines) processLine(ln);
      pos += n;
    }
    if (remainder) processLine(remainder);
    if (bestHit && firstTitle) (bestHit as ConversationSearchHit).title = firstTitle;
    return bestHit;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function searchConversations(
  query: string,
  { brainDir = BRAIN_DIR, limit = 20, maxFiles = MAX_SCAN_FILES }: SearchConversationsOptions = {}
): ConversationSearchResult {
  const q = String(query || '').trim();
  if (q.length < 2 || !brainDir || !existsSync(brainDir)) {
    return { query: q, results: [], scanned: 0 };
  }
  const lowerQ = q.toLowerCase();
  const candidates: Array<{ id: string; path: string; mtimeMs: number }> = [];
  try {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const tp = join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      if (!existsSync(tp)) continue;
      try {
        const st = statSync(tp);
        candidates.push({ id: entry.name, path: tp, mtimeMs: st.mtimeMs });
      } catch {}
    }
  } catch {}

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const results: ConversationSearchHit[] = [];
  let scanned = 0;
  const startedAt = Date.now();

  for (const item of candidates.slice(0, maxFiles)) {
    if (scanned > 0 && Date.now() - startedAt > MAX_SCAN_TIME_MS) break;
    scanned++;
    const hit = scanTranscriptFile(item.path, item.id, item.mtimeMs, lowerQ, q.length);
    if (hit) results.push(hit);
    if (results.length >= limit) break;
  }

  return { query: q, results, scanned };
}

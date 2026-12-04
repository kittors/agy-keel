import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRAIN_DIR } from '../../core/paths.ts';

const MAX_SCAN_FILES = 60;
const MAX_BYTES_PER_FILE = 1024 * 1024;

export interface ConversationSearchHit {
  conversationId: string;
  title: string;
  turnNumber: number;
  role: 'user' | 'assistant' | 'tool';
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

function readBoundedFileHeadAndTail(filePath: string, maxBytes = MAX_BYTES_PER_FILE): string {
  let fd: number | undefined;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    fd = openSync(filePath, 'r');
    if (st.size <= maxBytes) {
      const buf = Buffer.allocUnsafe(st.size);
      const n = readSync(fd, buf, 0, st.size, 0);
      return buf.subarray(0, n).toString('utf8');
    }
    const half = Math.floor(maxBytes / 2);
    const head = Buffer.allocUnsafe(half);
    const tail = Buffer.allocUnsafe(half);
    const n1 = readSync(fd, head, 0, half, 0);
    const n2 = readSync(fd, tail, 0, half, st.size - half);
    return `${head.subarray(0, n1).toString('utf8')}\n${tail.subarray(0, n2).toString('utf8')}`;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

function buildSnippet(text: string, index: number, queryLen: number): string {
  const start = Math.max(0, index - 48);
  const end = Math.min(text.length, index + queryLen + 72);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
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

  for (const item of candidates.slice(0, maxFiles)) {
    scanned++;
    const raw = readBoundedFileHeadAndTail(item.path);
    if (!raw || !raw.toLowerCase().includes(lowerQ)) continue;

    let turn = 0;
    let firstTitle = '';
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let step: { type?: string; content?: unknown };
      try { step = JSON.parse(line) as { type?: string; content?: unknown }; } catch { continue; }
      if (step.type === 'USER_INPUT') {
        turn++;
        if (!firstTitle && typeof step.content === 'string') {
          firstTitle = step.content.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
        }
      }
      const content = typeof step.content === 'string' ? step.content : '';
      const idx = content.toLowerCase().indexOf(lowerQ);
      if (idx >= 0) {
        results.push({
          conversationId: item.id,
          title: firstTitle || item.id.slice(0, 12),
          turnNumber: Math.max(1, turn),
          role: step.type === 'USER_INPUT' ? 'user' : step.type === 'PLANNER_RESPONSE' ? 'assistant' : 'tool',
          snippet: buildSnippet(content, idx, q.length),
          updatedAtMs: item.mtimeMs
        });
        break;
      }
    }
    if (results.length >= limit) break;
  }

  return { query: q, results, scanned };
}

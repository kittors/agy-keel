import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRAIN_DIR } from '../../core/paths.mjs';

const MAX_SCAN_FILES = 60;
const MAX_BYTES_PER_FILE = 1024 * 1024;

function readBoundedFileHeadAndTail(filePath, maxBytes = MAX_BYTES_PER_FILE) {
  let fd;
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

function buildSnippet(text, index, queryLen) {
  const start = Math.max(0, index - 48);
  const end = Math.min(text.length, index + queryLen + 72);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

/**
 * 有界轻量全文检索（P10）：检索对话正文、代码块与工具命令，严格限制扫描字节防止内存峰值。
 */
export function searchConversations(query, { brainDir = BRAIN_DIR, limit = 20, maxFiles = MAX_SCAN_FILES } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2 || !brainDir || !existsSync(brainDir)) {
    return { query: q, results: [], scanned: 0 };
  }
  const lowerQ = q.toLowerCase();
  const candidates = [];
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
  const results = [];
  let scanned = 0;

  for (const item of candidates.slice(0, maxFiles)) {
    scanned++;
    const raw = readBoundedFileHeadAndTail(item.path);
    if (!raw || !raw.toLowerCase().includes(lowerQ)) continue;

    let turn = 0;
    let firstTitle = '';
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let step;
      try { step = JSON.parse(line); } catch { continue; }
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

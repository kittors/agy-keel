import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CUSTOM_CSS_PATH, LEGACY_PASTE_ATTACHMENT_DIR, PASTE_ATTACHMENT_DIR } from '../core/paths.ts';
import { loadFullZhDict, loadFullZhTemplates } from '../modules/workspace/i18n/index.ts';
import { readManagedRulesStatus } from '../modules/workspace/rules-manager.ts';
import { askBtwSideChat, translateText } from '../modules/workspace/translator.ts';
import { readJsonBody, readRawBuffer, sendJson } from './http-utils.ts';
import type { RouteContext } from './types.ts';

const MAX_PASTE_BYTES = 32 * 1024 * 1024;
const MAX_PASTE_FILE_BYTES = 64 * 1024 * 1024;
const MAX_CUSTOM_CSS_BYTES = 64 * 1024;
const ALLOWED_TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'tsv', 'sql', 'log', 'xml', 'yaml', 'yml', 'html']);
let lastPruneMs = 0;

function sanitizeAttachName(rawName: string, fallbackExt = '.bin'): string {
  const base = basename(String(rawName || '').replace(/\\/g, '/').trim());
  const rawExt = extname(base).toLowerCase();
  const safeExt = /^\.[a-z0-9]{1,12}$/.test(rawExt) ? rawExt : fallbackExt;
  const stem = base.slice(0, rawExt ? -rawExt.length : undefined)
    .replace(/[^\w.\-\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'pasted-file';
  return `${stem}${safeExt}`;
}

function pruneOldPasteAttachments(nowMs = Date.now()): void {
  if (nowMs - lastPruneMs < 10 * 60_000) return;
  lastPruneMs = nowMs;
  const cutoff = nowMs - 7 * 24 * 3600_000;
  for (const dir of [PASTE_ATTACHMENT_DIR, LEGACY_PASTE_ATTACHMENT_DIR]) {
    try {
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        try {
          const st = statSync(full);
          if (st.isFile() && st.mtimeMs < cutoff) unlinkSync(full);
        } catch {}
      }
    } catch {}
  }
}

function expandLocalPath(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/')) return join(homedir(), trimmed.slice(2));
  return trimmed;
}

function fmtPasteStamp(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function inspectLocalDirectory(rawPath: string): { ok: true; path: string; name: string; fileUri: string } | { ok: false; error: string } {
  const expanded = expandLocalPath(rawPath);
  if (!expanded) return { ok: false, error: '路径为空' };
  const abs = resolve(expanded);
  if (!existsSync(abs)) return { ok: false, error: '路径不存在' };
  try {
    const st = statSync(abs);
    const dirPath = st.isDirectory() ? abs : dirname(abs);
    if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
      return { ok: false, error: '目标不是有效文件夹' };
    }
    return {
      ok: true,
      path: dirPath,
      name: basename(dirPath) || dirPath,
      fileUri: pathToFileURL(dirPath).toString()
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '无法读取目录信息' };
  }
}

export async function handleUxRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, url, cdpHub } = ctx;
  const method = req.method || 'GET';

  if (method === 'GET' && url.pathname === '/api/ux/rules-status') {
    sendJson(res, 200, { ok: true, rules: readManagedRulesStatus(ctx.configStore.get()) });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/i18n/dict') {
    const cfg = ctx.configStore.get();
    if (!cfg.modules.i18n || cfg.language === 'en-US') {
      sendJson(res, 200, { ok: true, count: 0, dict: {}, templateCount: 0, templates: [] });
      return true;
    }
    const dict = loadFullZhDict();
    const templates = loadFullZhTemplates();
    sendJson(res, 200, {
      ok: true,
      count: Object.keys(dict).length,
      dict,
      templateCount: templates.length,
      templates
    });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/ux/translate') {
    const body = await readJsonBody(req, 32 * 1024);
    const ux = ctx.configStore.get().ux;
    const out = await translateText({
      text: String(body.text || ''),
      targetLang: String(body.targetLang || 'zh-CN'),
      mode: ux.translateMode,
      aiBaseUrl: ux.aiBaseUrl,
      aiModel: ux.aiModel,
      aiApiKey: ux.aiApiKey
    });
    sendJson(res, out.ok ? 200 : 502, out);
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/ux/btw') {
    const body = await readJsonBody(req, 64 * 1024);
    const ux = ctx.configStore.get().ux;
    const rawHist = Array.isArray(body.history) ? body.history : [];
    const history = rawHist
      .filter((h): h is { role: 'user' | 'assistant'; content: string } => Boolean(
        h && typeof h === 'object'
        && ((h as { role?: string }).role === 'user' || (h as { role?: string }).role === 'assistant')
        && typeof (h as { content?: unknown }).content === 'string'
      ));
    const out = await askBtwSideChat({
      question: String(body.question || ''),
      conversationId: String(body.conversationId || ''),
      history,
      aiBaseUrl: ux.aiBaseUrl,
      aiModel: ux.aiModel,
      aiApiKey: ux.aiApiKey
    });
    sendJson(res, out.ok ? 200 : (out.needConfig ? 200 : 502), out);
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/ux/custom-css') {
    let css = '';
    try {
      if (existsSync(CUSTOM_CSS_PATH)) css = readFileSync(CUSTOM_CSS_PATH, 'utf8').slice(0, MAX_CUSTOM_CSS_BYTES);
    } catch {}
    sendJson(res, 200, { ok: true, css, path: CUSTOM_CSS_PATH });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/ux/custom-css') {
    const body = await readJsonBody(req, MAX_CUSTOM_CSS_BYTES + 4096);
    const css = typeof body.css === 'string' ? body.css : '';
    if (Buffer.byteLength(css, 'utf8') > MAX_CUSTOM_CSS_BYTES) {
      sendJson(res, 413, { ok: false, error: '自定义 CSS 超过 64 KB 限制' });
      return true;
    }
    mkdirSync(dirname(CUSTOM_CSS_PATH), { recursive: true, mode: 0o700 });
    writeFileSync(CUSTOM_CSS_PATH, css, { mode: 0o600 });
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, bytes: Buffer.byteLength(css, 'utf8'), path: CUSTOM_CSS_PATH });
    return true;
  }

  if (method === 'POST' && (url.pathname === '/api/ux/paste-attachment' || url.pathname === '/api/paste-attachment')) {
    const body = await readJsonBody(req, MAX_PASTE_BYTES + 16 * 1024);
    const content = typeof body.content === 'string' ? body.content : '';
    if (!content) {
      sendJson(res, 400, { ok: false, error: '粘贴内容为空' });
      return true;
    }
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > MAX_PASTE_BYTES) {
      sendJson(res, 413, { ok: false, error: '粘贴文本超过 32 MiB 上限' });
      return true;
    }
    const rawExt = String(body.ext || 'txt').toLowerCase().replace(/^\./, '');
    const ext = ALLOWED_TEXT_EXTS.has(rawExt) ? rawExt : 'txt';
    mkdirSync(PASTE_ATTACHMENT_DIR, { recursive: true, mode: 0o700 });
    pruneOldPasteAttachments();
    const fileName = `paste-${fmtPasteStamp()}-${randomUUID().slice(0, 6)}.${ext}`;
    const filePath = join(PASTE_ATTACHMENT_DIR, fileName);
    writeFileSync(filePath, content, { mode: 0o600 });
    sendJson(res, 200, { ok: true, path: filePath, name: fileName, fileUrl: pathToFileURL(filePath).toString(), bytes });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/ux/paste-file') {
    let rawBuf: Buffer;
    try {
      rawBuf = await readRawBuffer(req, MAX_PASTE_FILE_BYTES);
    } catch {
      sendJson(res, 413, { ok: false, error: '粘贴文件超过 64 MiB 上限' });
      return true;
    }
    if (!rawBuf.length) {
      sendJson(res, 400, { ok: false, error: '粘贴文件为空' });
      return true;
    }
    const safeName = sanitizeAttachName(url.searchParams.get('name') || 'pasted-file.bin');
    mkdirSync(PASTE_ATTACHMENT_DIR, { recursive: true, mode: 0o700 });
    pruneOldPasteAttachments();
    const fileName = `${fmtPasteStamp()}-${randomUUID().slice(0, 4)}-${safeName}`;
    const filePath = join(PASTE_ATTACHMENT_DIR, fileName);
    writeFileSync(filePath, rawBuf, { mode: 0o600 });
    sendJson(res, 200, { ok: true, path: filePath, name: safeName, fileUrl: pathToFileURL(filePath).toString(), bytes: rawBuf.length });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/ux/inspect-dir') {
    const body = await readJsonBody(req, 16 * 1024);
    const result = inspectLocalDirectory(String(body.path || ''));
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  if (method === 'POST' && (url.pathname === '/api/ux/open-file' || url.pathname === '/api/open-file')) {
    const body = await readJsonBody(req, 16 * 1024);
    const targetPath = expandLocalPath(String(body.path || ''));
    const line = Number.isInteger(Number(body.line)) && Number(body.line) > 0 ? Number(body.line) : null;
    const editor = String(body.editor || 'default');
    if (!targetPath || !existsSync(targetPath)) {
      sendJson(res, 404, { ok: false, error: '文件或目录不存在' });
      return true;
    }
    const safeTarget = line ? `${targetPath}:${line}` : targetPath;
    const [cmd, cmdArgs]: [string, string[]] = editor === 'code'
      ? ['code', ['-g', safeTarget]]
      : editor === 'cursor'
        ? ['cursor', ['-g', safeTarget]]
        : editor === 'finder'
          ? (process.platform === 'darwin' ? ['open', ['-R', targetPath]] : ['xdg-open', [dirname(targetPath)]])
          : (process.platform === 'darwin' ? ['open', [targetPath]] : (process.platform === 'win32' ? ['cmd', ['/c', 'start', '', targetPath]] : ['xdg-open', [targetPath]]));
    execFile(cmd, cmdArgs, { timeout: 4000 }, () => {});
    sendJson(res, 200, { ok: true, path: targetPath, line, editor });
    return true;
  }

  return false;
}

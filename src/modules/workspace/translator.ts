import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRAIN_DIR } from '../../core/paths.ts';
import type { TranslateMode } from '../../types/config.ts';

const MAX_CACHE_ENTRIES = 256;
const MAX_TEXT_CHARS = 4000;
const REQUEST_TIMEOUT_MS = 8000;

const translateCache = new Map<string, string>();

function setCache(key: string, val: string): void {
  if (translateCache.has(key)) translateCache.delete(key);
  translateCache.set(key, val);
  if (translateCache.size > MAX_CACHE_ENTRIES) {
    const oldest = translateCache.keys().next().value;
    if (oldest !== undefined) translateCache.delete(oldest);
  }
}

export function clearTranslateCache(): void {
  translateCache.clear();
}

export interface TranslateRequest {
  text: string;
  targetLang?: string;
  mode?: TranslateMode;
  aiBaseUrl?: string;
  aiModel?: string;
  aiApiKey?: string;
}

export interface TranslateResult {
  ok: boolean;
  translated?: string;
  cached?: boolean;
  provider?: string;
  error?: string;
}

async function callOpenAiCompatible({
  baseUrl,
  model,
  apiKey,
  messages,
  timeoutMs = REQUEST_TIMEOUT_MS
}: {
  baseUrl: string;
  model: string;
  apiKey?: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  timeoutMs?: number;
}): Promise<{ ok: boolean; content?: string; error?: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const endpoint = /\/chat\/completions$/i.test(cleanBase) ? cleanBase : `${cleanBase}/chat/completions`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        temperature: 0.2,
        messages
      }),
      signal: ctrl.signal
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = String(data?.choices?.[0]?.message?.content || '').trim();
    return content ? { ok: true, content } : { ok: false, error: '模型返回为空' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '请求失败' };
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaFreeEndpoint(text: string, targetLang: string): Promise<{ ok: boolean; translated?: string; error?: string }> {
  const tl = targetLang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as unknown[];
    const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
    const out = segments
      .map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return out ? { ok: true, translated: out } : { ok: false, error: '翻译结果为空' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '翻译请求超时' };
  } finally {
    clearTimeout(timer);
  }
}

export async function translateText(req: TranslateRequest): Promise<TranslateResult> {
  const text = String(req.text || '').trim().slice(0, MAX_TEXT_CHARS);
  if (!text) return { ok: false, error: '文本为空' };
  const targetLang = req.targetLang || 'zh-CN';
  const mode: TranslateMode = req.mode === 'custom_ai' && req.aiBaseUrl ? 'custom_ai' : 'free';
  const cacheKey = `${mode}|${targetLang}|${text}`;
  const hit = translateCache.get(cacheKey);
  if (hit !== undefined) return { ok: true, translated: hit, cached: true, provider: mode };

  if (mode === 'custom_ai' && req.aiBaseUrl) {
    const aiRes = await callOpenAiCompatible({
      baseUrl: req.aiBaseUrl,
      model: req.aiModel || 'gpt-4o-mini',
      apiKey: req.aiApiKey,
      messages: [
        {
          role: 'system',
          content: `You are a concise technical translator. Translate the user text accurately into ${targetLang}. Keep code identifiers, file paths, flags, and inline code intact. Return ONLY the translated text.`
        },
        { role: 'user', content: text }
      ]
    });
    if (aiRes.ok && aiRes.content) {
      setCache(cacheKey, aiRes.content);
      return { ok: true, translated: aiRes.content, cached: false, provider: 'custom_ai' };
    }
    return { ok: false, error: aiRes.error || '自定义 AI 翻译失败' };
  }

  const freeRes = await translateViaFreeEndpoint(text, targetLang);
  if (freeRes.ok && freeRes.translated) {
    setCache(cacheKey, freeRes.translated);
    return { ok: true, translated: freeRes.translated, cached: false, provider: 'free' };
  }
  return { ok: false, error: freeRes.error || '免登录翻译失败' };
}

export function extractRecentConversationContext(
  conversationId: string,
  brainDir = BRAIN_DIR,
  maxBytes = 16 * 1024
): string {
  if (!conversationId || !/^[a-zA-Z0-9_-]{4,128}$/.test(conversationId)) return '';
  const logPath = join(brainDir, conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(logPath)) return '';
  let fd: number | undefined;
  try {
    const st = statSync(logPath);
    if (!st.isFile() || st.size === 0) return '';
    const len = Math.min(maxBytes, st.size);
    const buf = Buffer.allocUnsafe(len);
    fd = openSync(logPath, 'r');
    const n = readSync(fd, buf, 0, len, st.size - len);
    const lines = buf.subarray(0, n).toString('utf8').split(/\r?\n/);
    const snippets: string[] = [];
    for (const ln of lines) {
      if (!ln.trim()) continue;
      try {
        const step = JSON.parse(ln) as { type?: string; content?: unknown };
        if (step.type !== 'USER_INPUT' && step.type !== 'PLANNER_RESPONSE') continue;
        const txt = String(step.content || '')
          .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
          .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
          .replace(/<\/?USER_REQUEST>/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 360);
        if (txt) snippets.push(`${step.type === 'USER_INPUT' ? 'User' : 'Assistant'}: ${txt}`);
      } catch {}
    }
    return snippets.slice(-6).join('\n');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export async function askBtwSideChat({
  question,
  conversationId = '',
  history = [],
  aiBaseUrl = '',
  aiModel = '',
  aiApiKey = '',
  brainDir = BRAIN_DIR
}: {
  question: string;
  conversationId?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  aiBaseUrl?: string;
  aiModel?: string;
  aiApiKey?: string;
  brainDir?: string;
}): Promise<{ ok: boolean; answer?: string; needConfig?: boolean; contextSummary?: string; error?: string }> {
  const q = String(question || '').trim().slice(0, 2000);
  if (!q) return { ok: false, error: '问题不能为空' };
  const contextSummary = extractRecentConversationContext(conversationId, brainDir);

  if (!aiBaseUrl.trim()) {
    return {
      ok: false,
      needConfig: true,
      contextSummary,
      error: '尚未配置轻模型端点，可在「Keel 设置 -> 增强」配置 OpenAI 兼容端点，或点击下方在独立分支中提问'
    };
  }

  const sysPrompt = [
    'You are a concise side-chat assistant answering a quick `/btw` question without disturbing the main coding conversation.',
    'Answer in Chinese concisely and accurately.',
    contextSummary ? `\nRecent main conversation context:\n${contextSummary}` : ''
  ].join('\n');

  const msgs: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: sysPrompt },
    ...history.slice(-6).map(h => ({ role: h.role, content: String(h.content || '').slice(0, 1000) })),
    { role: 'user', content: q }
  ];

  const res = await callOpenAiCompatible({
    baseUrl: aiBaseUrl.trim(),
    model: aiModel.trim() || 'gpt-4o-mini',
    apiKey: aiApiKey.trim(),
    messages: msgs,
    timeoutMs: 15_000
  });
  return res.ok ? { ok: true, answer: res.content, contextSummary } : { ok: false, error: res.error, contextSummary };
}

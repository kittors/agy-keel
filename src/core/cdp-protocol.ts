import { existsSync, readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { resolveDevToolsPortFile } from './paths.ts';

export type CdpProbeFailureReason = 'no_port' | 'refused' | 'timeout' | 'http_error' | 'network_error';

export interface CdpProbeResult {
  reachable: boolean;
  targets: CdpTarget[];
  reason?: CdpProbeFailureReason;
}

export interface CdpReachabilityState {
  lastReachable: boolean | null;
  lastGoodPort: number | null;
  consecutiveTransientFails: number;
}

export interface CdpTarget {
  id: string;
  type?: string;
  title?: string;
  url?: string;
  webSocketDebuggerUrl?: string;
}

export interface CdpSessionContext {
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>;
}

const NON_HUB_PATH_RE = /^\/(?:devtools|panel|preload\.js|health|api\/)/i;

export function readDevToolsPort(portFile = resolveDevToolsPortFile()): number | null {
  try {
    if (!existsSync(portFile)) return null;
    const raw = readFileSync(portFile, 'utf8').trim();
    const firstLine = raw.split(/\r?\n/)[0]?.trim() || '';
    const port = Number.parseInt(firstLine, 10);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    return port;
  } catch {
    return null;
  }
}

export function buildPluginSidecarBaseUrl(port: number): string {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
  return `plugin://agy-keel--keel-${port}`;
}

export function isHubPageTarget(target: CdpTarget | null | undefined): boolean {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  try {
    const url = new URL(target.url || '');
    const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!isLoopback) return false;
    if (NON_HUB_PATH_RE.test(url.pathname)) return false;
    if (url.protocol === 'https:') return true;
    return /(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?$/.test(target.title || '');
  } catch {
    return false;
  }
}

export function classifyPageTarget(target: CdpTarget | null | undefined): string {
  const url = String(target?.url || '');
  const title = String(target?.title || '');
  if (isHubPageTarget(target)) return 'antigravity-hub';
  if (/keel/i.test(title) || url.includes('agy-keel')) return 'keel-panel';
  if (/sidecar|plugin:\/\//i.test(url)) return 'plugin-view';
  if (/devtools:\/\//i.test(url)) return 'devtools';
  return 'webview';
}

export function isLocalPreviewTarget(target: CdpTarget | null | undefined): boolean {
  try {
    const u = new URL(String(target?.url || ''));
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

export function isClosableWebviewTarget(target: CdpTarget | null | undefined): boolean {
  if (!target?.id) return false;
  const url = String(target.url || '');
  if (!/^https?:\/\//i.test(url)) return false;
  return classifyPageTarget(target) === 'webview';
}

export async function closeCdpTarget(port: number | null, target: CdpTarget): Promise<boolean> {
  if (!port || !target?.id || !isClosableWebviewTarget(target)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/close/${encodeURIComponent(target.id)}`, { signal: controller.signal });
    if (res.ok) return true;
  } catch {} finally {
    clearTimeout(timer);
  }
  if (!target.webSocketDebuggerUrl) return false;
  try {
    await withCdpSession(target.webSocketDebuggerUrl, async ({ send }) => {
      await send('Target.closeTarget', { targetId: target.id });
    }, 2000);
    return true;
  } catch {
    return false;
  }
}

export async function closeWebviewFromList(
  port: number | null,
  targets: CdpTarget[],
  targetId?: string | null
): Promise<{ ok: boolean; id?: string; title?: string; error?: string }> {
  if (!port || !targetId) return { ok: false, error: '未连接调试通道或目标无效' };
  const target = targets.find(t => t.id === targetId);
  if (!target || !isClosableWebviewTarget(target)) return { ok: false, error: '该页面受保护，仅支持关闭内嵌网页或图片预览页' };
  const closed = await closeCdpTarget(port, target);
  return closed ? { ok: true, id: target.id, title: humanizePageTarget(target) } : { ok: false, error: '关闭页面失败，请稍后重试' };
}

export async function closeIdleExternalFromList(
  port: number | null,
  targets: CdpTarget[],
  { includeLocalPreviews = false } = {}
): Promise<{ ok: boolean; closedCount: number; closedTitles: string[]; error?: string }> {
  if (!port) return { ok: false, closedCount: 0, closedTitles: [], error: '未连接调试通道' };
  const candidates = targets.filter(t => isClosableWebviewTarget(t) && (includeLocalPreviews || !isLocalPreviewTarget(t)));
  const closedTitles: string[] = [];
  for (const t of candidates) if (await closeCdpTarget(port, t)) closedTitles.push(humanizePageTarget(t));
  return { ok: true, closedCount: closedTitles.length, closedTitles };
}

export async function reloadHubPagesFromList(
  port: number | null,
  targets: CdpTarget[]
): Promise<{ ok: boolean; reloadedCount: number; titles: string[]; error?: string }> {
  if (!port) return { ok: false, reloadedCount: 0, titles: [], error: '未连接调试通道' };
  const hubs = targets.filter(isHubPageTarget);
  if (!hubs.length) return { ok: false, reloadedCount: 0, titles: [], error: '未找到 Antigravity 主界面窗口' };
  const titles: string[] = [];
  for (const hub of hubs) {
    if (!hub.webSocketDebuggerUrl) continue;
    try {
      await withCdpSession(hub.webSocketDebuggerUrl, async ({ send }) => {
        await send('Page.reload', { ignoreCache: true });
      }, 3000);
      titles.push(humanizePageTarget(hub));
    } catch {}
  }
  return titles.length > 0
    ? { ok: true, reloadedCount: titles.length, titles }
    : { ok: false, reloadedCount: 0, titles: [], error: '主界面重载超时，请稍后重试' };
}

export function humanizePageTarget(target: { title?: string; url?: string } = {}): string {
  const rawTitle = String(target.title || '').trim();
  const rawUrl = String(target.url || '').trim();
  const probe = rawTitle || rawUrl;

  if (
    /^data:text\/html/i.test(rawUrl)
    || /^data:text\/html/i.test(rawTitle)
    || /^<!doctype\s+html|^<html\b/i.test(rawTitle)
    || /^&lt;!doctype|^&lt;html\b/i.test(rawTitle)
  ) {
    return '内置动态视图';
  }
  const pluginMatch = /^plugin:\/\/([^/?#]+)/i.exec(rawUrl) || /^plugin:\/\/([^/?#]+)/i.exec(rawTitle);
  if (pluginMatch) {
    const slug = pluginMatch[1].replace(/-\d+$/, '').split('--')[0];
    if (slug.includes('keel')) return 'Keel 控制面板';
    if (slug.includes('memory-guard')) return 'Memory Guard 面板';
    if (slug.includes('spotlight')) return 'Session Spotlight 面板';
    if (slug.includes('powertools')) return 'Powertools 面板';
    if (slug.includes('swarm')) return '多代理协作面板';
    return `${slug.replace(/^agy-/, '')} 插件面板`;
  }
  const localMatch = /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost):(\d+)/i.exec(rawUrl)
    || /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost):(\d+)/i.exec(rawTitle);
  if (localMatch && (!rawTitle || /^https?:\/\//i.test(rawTitle) || /^(?:127\.0\.0\.1|localhost):/.test(rawTitle))) {
    return `本地预览 (${localMatch[1]} 端口)`;
  }
  if (/^about:(?:blank|srcdoc)$/i.test(probe) || /^about:(?:blank|srcdoc)$/i.test(rawUrl)) return '空白内嵌页';
  if (/^devtools:\/\//i.test(rawUrl)) return '开发者工具';

  const cleaned = rawTitle
    .replace(/\s*-\s*Outside of Project\s*-\s*Antigravity$/i, '')
    .replace(/\s*-\s*Antigravity$/i, '')
    .replace(/\?token=[^&\s]+/gi, '')
    .trim();
  return cleaned ? cleaned.slice(0, 48) : 'Antigravity 主窗口';
}

function probeCdpTargetsOnce(port: number, timeoutMs: number): Promise<CdpProbeResult> {
  return new Promise<CdpProbeResult>((resolve) => {
    let settled = false;
    const finish = (out: CdpProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path: '/json/list',
        method: 'GET',
        agent: false,
        headers: { Connection: 'close' }
      },
      (res) => {
        const status = res.statusCode || 0;
        const chunks: Buffer[] = [];
        res.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
        res.on('end', () => {
          if (status < 200 || status >= 300) {
            finish({ reachable: false, targets: [], reason: 'http_error' });
            return;
          }
          try {
            const items = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            finish({ reachable: true, targets: Array.isArray(items) ? (items as CdpTarget[]) : [] });
          } catch {
            finish({ reachable: false, targets: [], reason: 'http_error' });
          }
        });
        res.on('error', () => finish({ reachable: false, targets: [], reason: 'network_error' }));
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      finish({ reachable: false, targets: [], reason: 'timeout' });
    });
    req.on('error', (err: NodeJS.ErrnoException) => {
      finish({ reachable: false, targets: [], reason: err?.code === 'ECONNREFUSED' ? 'refused' : 'network_error' });
    });
    req.end();
  });
}

export async function probeCdpTargets(
  port: number | null,
  timeoutMs = 3500
): Promise<CdpProbeResult> {
  if (!port) return { reachable: false, targets: [], reason: 'no_port' };
  const first = await probeCdpTargetsOnce(port, timeoutMs);
  if (first.reachable || first.reason !== 'network_error') return first;
  await new Promise(r => setTimeout(r, 80));
  return probeCdpTargetsOnce(port, timeoutMs);
}

export function applyCdpProbeResult(
  state: CdpReachabilityState,
  port: number | null,
  result: CdpProbeResult,
  transientThreshold = 3
): { changed: boolean; reachable: boolean } {
  const prev = state.lastReachable;
  if (!port) {
    state.consecutiveTransientFails = 0;
    state.lastReachable = false;
    return { changed: prev !== false, reachable: false };
  }
  if (result.reachable) {
    state.consecutiveTransientFails = 0;
    state.lastGoodPort = port;
    state.lastReachable = true;
    return { changed: prev !== true, reachable: true };
  }
  const hadGoodOnSamePort = prev === true && state.lastGoodPort === port;
  const isTransient = result.reason === 'timeout' || result.reason === 'network_error' || result.reason === 'http_error';
  if (hadGoodOnSamePort && isTransient) {
    state.consecutiveTransientFails += 1;
    if (state.consecutiveTransientFails < Math.max(1, transientThreshold)) {
      return { changed: false, reachable: true };
    }
  }
  state.consecutiveTransientFails = 0;
  state.lastReachable = false;
  return { changed: prev !== false, reachable: false };
}

export async function listCdpTargets(port: number | null, timeoutMs = 3500): Promise<CdpTarget[]> {
  const probed = await probeCdpTargets(port, timeoutMs);
  return probed.targets;
}

export async function withCdpSession<T>(
  wsUrl: string,
  handler: (ctx: CdpSessionContext) => Promise<T>,
  timeoutMs = 4500
): Promise<T> {
  if (typeof WebSocket !== 'function') {
    throw new Error('Global WebSocket unavailable in current Node runtime');
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let nextId = 1;
    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    const ws = new WebSocket(wsUrl);

    const finish = (err: Error | null, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const [, p] of pending) p.reject(err || new Error('CDP session closed'));
      pending.clear();
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(value as T);
    };

    const timer = setTimeout(() => finish(new Error(`CDP timeout after ${timeoutMs}ms`)), timeoutMs);

    const send = <R = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) =>
      new Promise<R>((res, rej) => {
        if (settled || ws.readyState !== WebSocket.OPEN) {
          rej(new Error('CDP socket not open'));
          return;
        }
        const id = nextId++;
        pending.set(id, { resolve: res as (v: unknown) => void, reject: rej });
        ws.send(JSON.stringify({ id, method, params }));
      });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data || '{}')) as { id?: number; error?: { message?: string }; result?: unknown };
        if (msg.id && pending.has(msg.id)) {
          const item = pending.get(msg.id)!;
          pending.delete(msg.id);
          if (msg.error) item.reject(new Error(msg.error.message || 'CDP protocol error'));
          else item.resolve(msg.result);
        }
      } catch {}
    });

    ws.addEventListener('error', () => finish(new Error('CDP websocket error')));
    ws.addEventListener('close', () => {
      if (!settled) finish(new Error('CDP closed before completion'));
    });
    ws.addEventListener('open', async () => {
      try {
        const out = await handler({ send });
        finish(null, out);
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

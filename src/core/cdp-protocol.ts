import { existsSync, readFileSync } from 'node:fs';
import { resolveDevToolsPortFile } from './paths.ts';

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
  if (/keel/i.test(title) || url.includes('agy-keel')) return 'keel-panel';
  if (/sidecar|plugin:\/\//i.test(url)) return 'plugin-view';
  if (/devtools:\/\//i.test(url)) return 'devtools';
  if (isHubPageTarget(target)) return 'antigravity-hub';
  return 'webview';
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

export async function probeCdpTargets(
  port: number | null,
  timeoutMs = 2000
): Promise<{ reachable: boolean; targets: CdpTarget[] }> {
  if (!port) return { reachable: false, targets: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal });
    if (!res.ok) return { reachable: false, targets: [] };
    const items = await res.json();
    return { reachable: true, targets: Array.isArray(items) ? (items as CdpTarget[]) : [] };
  } catch {
    return { reachable: false, targets: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function listCdpTargets(port: number | null, timeoutMs = 2000): Promise<CdpTarget[]> {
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

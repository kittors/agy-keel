import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function findSidecarPreloadJs(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter((x): x is string => Boolean(x));
  for (const file of candidates) {
    if (existsSync(file)) {
      try { return readFileSync(file, 'utf8'); } catch {}
    }
  }
  return '';
}

export function safeTokenEquals(a: unknown, b: unknown): boolean {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export function readRawBody(req: IncomingMessage, maxBytes = 256 * 1024): Promise<string> {
  return new Promise((res, rej) => {
    let raw = '';
    req.on('data', chunk => {
      raw += String(chunk);
      if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
        rej(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => res(raw));
    req.on('error', rej);
  });
}

export function readRawBuffer(req: IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        rej(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => res(Buffer.concat(chunks, total)));
    req.on('error', rej);
  });
}

export async function readJsonBody(req: IncomingMessage, maxBytes = 256 * 1024): Promise<Record<string, unknown>> {
  const raw = await readRawBody(req, maxBytes);
  if (!raw.trim()) return {};
  const parsed: unknown = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Private-Network': 'true'
  });
  res.end(body);
}

export function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

export interface WatchParentExitOptions {
  onParentExit?: () => void;
  initialParentPid?: number;
  intervalMs?: number;
  platform?: NodeJS.Platform;
  getPpid?: () => number;
  kill?: (pid: number, signal?: NodeJS.Signals | number) => unknown;
}

export function watchParentExit({
  onParentExit,
  initialParentPid = process.ppid,
  intervalMs = 2000,
  platform = process.platform,
  getPpid = () => process.ppid,
  kill = process.kill
}: WatchParentExitOptions = {}): () => void {
  if (typeof onParentExit !== 'function' || !Number.isInteger(initialParentPid) || initialParentPid <= 1) {
    return () => {};
  }
  let stopped = false;
  const check = () => {
    if (stopped) return;
    let gone = false;
    if (platform !== 'win32') {
      const cur = getPpid();
      if (!Number.isInteger(cur) || cur <= 1 || cur !== initialParentPid) gone = true;
    }
    if (!gone) {
      try { kill(initialParentPid, 0); }
      catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ESRCH') gone = true;
      }
    }
    if (gone) {
      stop();
      onParentExit();
    }
  };
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
  return stop;
}

import http from 'node:http';
import https from 'node:https';
import type { ListeningPort } from '../../types/memory.ts';

const PORT_PROBE_CACHE = new Map<string, { protocol: 'tcp' | 'http' | 'https'; url: string; ts: number }>();
const PORT_PROBE_TTL_MS = 15_000;

function probeSingleHttpPort(host: string, port: number, useHttps = false, method = 'HEAD'): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const mod = useHttps ? https : http;
    const req = mod.request({
      host,
      port,
      path: '/',
      method,
      timeout: 320,
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'Keel-Probe/1.0', Connection: 'close' }
    }, (res) => {
      const ok = Number.isInteger(res.statusCode) && (res.statusCode || 0) >= 100 && (res.statusCode || 0) < 600;
      try { res.destroy(); } catch {}
      try { req.destroy(); } catch {}
      done(ok);
    });
    req.on('timeout', () => { req.destroy(); done(false); });
    req.on('error', () => done(false));
    req.end();
  });
}

export async function probeListeningPorts(entries: ListeningPort[] = [], nowMs = Date.now()): Promise<void> {
  const unique = new Map<string, ListeningPort>();
  for (const e of entries) {
    if (!e || !Number.isInteger(e.port)) continue;
    const key = `${e.host}:${e.port}`;
    if (!unique.has(key)) unique.set(key, e);
  }
  const targets = [...unique.values()].slice(0, 24);
  await Promise.all(targets.map(async (item) => {
    const key = `${item.host}:${item.port}`;
    const cached = PORT_PROBE_CACHE.get(key);
    if (cached && nowMs - cached.ts < PORT_PROBE_TTL_MS) {
      item.protocol = cached.protocol;
      item.url = cached.url;
      return;
    }
    let protocol: 'tcp' | 'http' | 'https' = 'tcp';
    let url = '';
    let isHttp = await probeSingleHttpPort(item.host, item.port, false, 'HEAD');
    if (!isHttp) isHttp = await probeSingleHttpPort(item.host, item.port, false, 'GET');
    if (isHttp) {
      protocol = 'http';
      url = `http://${item.host}:${item.port}`;
    } else if ([443, 8443, 9443].includes(item.port)) {
      const isHttps = await probeSingleHttpPort(item.host, item.port, true, 'HEAD');
      if (isHttps) {
        protocol = 'https';
        url = `https://${item.host}:${item.port}`;
      }
    }
    PORT_PROBE_CACHE.set(key, { protocol, url, ts: nowMs });
    item.protocol = protocol;
    item.url = url;
  }));

  for (const e of entries) {
    const cached = PORT_PROBE_CACHE.get(`${e.host}:${e.port}`);
    if (cached) {
      e.protocol = cached.protocol;
      e.url = cached.url;
    }
  }
}

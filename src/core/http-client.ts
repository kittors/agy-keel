import http from 'node:http';
import https from 'node:https';

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 4, keepAliveMsecs: 15_000 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 4, keepAliveMsecs: 15_000 });

export interface LocalJsonRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer | null;
  timeoutMs?: number;
}

export interface LocalJsonResponse<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  text?: string;
}

export function requestLocalJson<T = Record<string, unknown>>({
  url,
  method = 'GET',
  headers = {},
  body = null,
  timeoutMs = 4000
}: LocalJsonRequest): Promise<LocalJsonResponse<T>> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      resolve({ ok: false, status: 0, data: null });
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;
    const reqHeaders: Record<string, string> = { ...headers };
    let payload: Buffer | null = null;
    if (body !== null && body !== undefined) {
      payload = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
      if (!reqHeaders['Content-Length']) reqHeaders['Content-Length'] = String(payload.length);
    }

    let settled = false;
    const done = (result: LocalJsonResponse<T>) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = mod.request({
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers: reqHeaders,
      agent: isHttps ? httpsAgent : httpAgent,
      timeout: timeoutMs
    }, (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const MAX_BYTES = 4 * 1024 * 1024;
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total <= MAX_BYTES) chunks.push(chunk);
      });
      res.on('end', () => {
        const status = res.statusCode || 0;
        const text = Buffer.concat(chunks).toString('utf8');
        let data: T | null = null;
        try { data = text ? (JSON.parse(text) as T) : null; } catch {}
        done({ ok: status >= 200 && status < 300, status, data, text });
      });
      res.on('error', () => done({ ok: false, status: 0, data: null }));
    });

    req.on('timeout', () => {
      req.destroy();
      done({ ok: false, status: 0, data: null });
    });
    req.on('error', () => done({ ok: false, status: 0, data: null }));

    if (payload) req.write(payload);
    req.end();
  });
}

export function destroyHttpAgents(): void {
  try { httpAgent.destroy(); } catch {}
  try { httpsAgent.destroy(); } catch {}
}

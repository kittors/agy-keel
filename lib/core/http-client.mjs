import http from 'node:http';
import https from 'node:https';

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 4, keepAliveMsecs: 15_000 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 4, keepAliveMsecs: 15_000 });

/**
 * 原生 node:http keep-alive 请求封装，避免本地高频循环使用 global fetch (undici) 引发内存滞留。
 */
export function requestLocalJson({ url, method = 'GET', headers = {}, body = null, timeoutMs = 4000 }) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      resolve({ ok: false, status: 0, data: null });
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;
    const reqHeaders = { ...headers };
    let payload = null;
    if (body !== null && body !== undefined) {
      payload = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
      if (!reqHeaders['Content-Length']) reqHeaders['Content-Length'] = String(payload.length);
    }

    let settled = false;
    const done = (result) => {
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
      const chunks = [];
      let total = 0;
      const MAX_BYTES = 4 * 1024 * 1024;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total <= MAX_BYTES) chunks.push(chunk);
      });
      res.on('end', () => {
        const status = res.statusCode || 0;
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch {}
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

export function destroyHttpAgents() {
  try { httpAgent.destroy(); } catch {}
  try { httpsAgent.destroy(); } catch {}
}

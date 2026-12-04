import { execFile } from 'node:child_process';
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { readConversationSummaryIndex, resolveRootSummary } from '../../core/conv-summary-index.mjs';

const execFileAsync = promisify(execFile);
const PORT_PROBE_CACHE = new Map();
const PORT_PROBE_TTL_MS = 15_000;
const CONV_META_CACHE = new Map();
const CONV_META_TTL_MS = 20_000;

export function parseSizeMb(raw) {
  const s = String(raw || '').trim().replace(/[+-]$/, '');
  const m = s.match(/^([\d.]+)\s*([KMGTP]?)(?:i?B)?$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return 0;
  const unit = m[2].toUpperCase();
  if (unit === 'T') return Number((val * 1024 * 1024).toFixed(1));
  if (unit === 'G') return Number((val * 1024).toFixed(1));
  if (unit === 'M' || unit === '') return Number(val.toFixed(1));
  if (unit === 'K') return Number((val / 1024).toFixed(1));
  return Number((val / (1024 * 1024)).toFixed(2));
}

export function parseEtimeSec(etime) {
  const s = String(etime || '').trim();
  if (!s) return 0;
  let days = 0;
  let rest = s;
  if (s.includes('-')) {
    const [d, r] = s.split('-');
    days = Number.parseInt(d, 10) || 0;
    rest = r || '';
  }
  const parts = rest.split(':').map(n => Number.parseInt(n, 10) || 0);
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1];
  return days * 86400 + (parts[0] || 0);
}

export function parseSwapUsageOutput(text) {
  const s = String(text || '');
  const total = s.match(/total\s*=\s*([\d.]+[KMGTP]?)/i);
  const used = s.match(/used\s*=\s*([\d.]+[KMGTP]?)/i);
  const free = s.match(/free\s*=\s*([\d.]+[KMGTP]?)/i);
  return {
    total_mb: total ? parseSizeMb(total[1]) : 0,
    used_mb: used ? parseSizeMb(used[1]) : 0,
    free_mb: free ? parseSizeMb(free[1]) : 0
  };
}

export function parseTopMemOutput(text) {
  const map = new Map();
  let inTable = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inTable) {
      if (/^PID\s+MEM\b/i.test(trimmed)) inTable = true;
      continue;
    }
    if (!trimmed) continue;
    const cols = trimmed.split(/\s+/);
    const pid = Number.parseInt(cols[0], 10);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    map.set(pid, {
      mem_mb: parseSizeMb(cols[1]),
      cmprs_mb: parseSizeMb(cols[2])
    });
  }
  return map;
}

export function parsePsOutput(text) {
  const procs = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    // 兼容 6 列（pid ppid rss pcpu etime args）与 5 列（pid ppid rss etime args）
    const m6 = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\S+)\s+(.*)$/);
    const m5 = !m6 ? line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/) : null;
    const m = m6 || m5;
    if (!m) continue;
    const pid = Number.parseInt(m[1], 10);
    const ppid = Number.parseInt(m[2], 10);
    const rssKb = Number.parseInt(m[3], 10);
    const cpuPct = m6 ? Number.parseFloat(m[4]) || 0 : 0;
    const etime = m6 ? m[5] : m[4];
    const args = (m6 ? m[6] : m[5]) || '';
    procs.push({
      pid,
      ppid,
      rss_mb: Number((rssKb / 1024).toFixed(1)),
      mem_mb: Number((rssKb / 1024).toFixed(1)),
      cmprs_mb: 0,
      cpu_pct: Number(cpuPct.toFixed(1)),
      etime,
      age_sec: parseEtimeSec(etime),
      args
    });
  }
  return procs;
}

export function parseListeningLsofOutput(text) {
  const map = new Map();
  let curPid = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line) continue;
    const tag = line[0];
    const val = line.slice(1).trim();
    if (tag === 'p') {
      const pid = Number.parseInt(val, 10);
      curPid = Number.isInteger(pid) && pid > 0 ? pid : null;
    } else if (tag === 'n' && curPid !== null) {
      const m = val.match(/^(.+):(\d+)$/);
      if (!m) continue;
      const rawHost = m[1].replace(/^\[|\]$/g, '');
      const port = Number.parseInt(m[2], 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      const isAny = rawHost === '*' || rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '';
      const displayHost = isAny || rawHost === '::1' || rawHost === 'localhost' ? '127.0.0.1' : rawHost;
      if (!map.has(curPid)) map.set(curPid, new Map());
      const byPort = map.get(curPid);
      if (!byPort.has(port)) {
        byPort.set(port, {
          host: displayHost,
          rawHost,
          port,
          endpoint: `${displayHost}:${port}`,
          protocol: 'tcp',
          url: ''
        });
      }
    }
  }
  const out = new Map();
  for (const [pid, byPort] of map.entries()) {
    out.set(pid, [...byPort.values()].sort((a, b) => a.port - b.port));
  }
  return out;
}

function probeSingleHttpPort(host, port, useHttps = false, method = 'HEAD') {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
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
      const ok = Number.isInteger(res.statusCode) && res.statusCode >= 100 && res.statusCode < 600;
      try { res.destroy(); } catch {}
      try { req.destroy(); } catch {}
      done(ok);
    });
    req.on('timeout', () => { req.destroy(); done(false); });
    req.on('error', () => done(false));
    req.end();
  });
}

export async function probeListeningPorts(entries = [], nowMs = Date.now()) {
  const unique = new Map();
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
    let protocol = 'tcp';
    let url = '';
    let isHttp = await probeSingleHttpPort(item.host, item.port, false, 'HEAD');
    if (!isHttp) {
      isHttp = await probeSingleHttpPort(item.host, item.port, false, 'GET');
    }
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
  // 应用缓存结果给所有共享同一 host:port 的引用
  for (const e of entries) {
    const cached = PORT_PROBE_CACHE.get(`${e.host}:${e.port}`);
    if (cached) {
      e.protocol = cached.protocol;
      e.url = cached.url;
    }
  }
}

export function parseLsLsofOutput(text) {
  let totalFds = 0;
  let closedSockets = 0;
  let brainFds = 0;
  let convDbFds = 0;
  let cliConvFds = 0;
  const dbCounts = new Map();

  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line || line.startsWith('COMMAND ')) continue;
    totalFds++;
    if (line.includes('CLOSE_WAIT') || line.includes('(CLOSED)')) closedSockets++;
    if (line.includes('/antigravity/brain/')) brainFds++;
    if (line.includes('/antigravity/conversations/')) {
      convDbFds++;
      // 仅统计单个会话主库 .db（行尾结束，排除 SQLite 正常伴生的 .db-wal / .db-shm 与全局汇总库）
      const m = line.match(/\/antigravity\/conversations\/([a-zA-Z0-9_-]+\.db)\s*$/);
      if (m && m[1] !== 'conversation_summaries.db') {
        dbCounts.set(m[1], (dbCounts.get(m[1]) || 0) + 1);
      }
    }
    if (line.includes('/antigravity-cli/conversations/')) cliConvFds++;
  }

  let maxDupDb = 0;
  let maxDupDbName = '';
  for (const [name, cnt] of dbCounts.entries()) {
    if (cnt > maxDupDb) {
      maxDupDb = cnt;
      maxDupDbName = name;
    }
  }
  return {
    total_fds: totalFds,
    closed_sockets: closedSockets,
    brain_fds: brainFds,
    conv_db_fds: convDbFds,
    cli_conv_fds: cliConvFds,
    max_dup_db: maxDupDb,
    max_dup_db_name: maxDupDbName
  };
}

export function countRecentListConvRpmFromTail(tailText, nowMs = Date.now()) {
  if (!tailText) return 0;
  const cutoff = nowMs - 60_000;
  let count = 0;
  for (const line of String(tailText).split(/\r?\n/)) {
    if (!line.includes('ListConversations')) continue;
    const tsMatch = line.match(/(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)/);
    if (!tsMatch) {
      count++;
      continue;
    }
    const ms = Date.parse(tsMatch[1]);
    if (!Number.isFinite(ms) || ms >= cutoff) count++;
  }
  return count;
}

export function computeGrowthSlopeMbPerHour(history = []) {
  const valid = history
    .filter(p => Number.isFinite(Number(p?.ts)) && Number.isFinite(Number(p?.ls_mem_mb)))
    .slice(-24);
  if (valid.length < 3) return 0;
  const first = valid[0];
  const last = valid[valid.length - 1];
  const hours = (last.ts - first.ts) / 3600;
  if (hours <= 0.05) return 0;
  return Number(((last.ls_mem_mb - first.ls_mem_mb) / hours).toFixed(1));
}

async function execSafe(cmd, args, timeout = 8000, allowNonZeroStdout = false) {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 });
    return stdout || '';
  } catch (err) {
    if (allowNonZeroStdout && err && typeof err.stdout === 'string' && err.stdout.length > 0) {
      return err.stdout;
    }
    return '';
  }
}

async function getProcCwd(pid) {
  const out = await execSafe('lsof', ['-a', '-d', 'cwd', '-p', String(pid), '-Fn'], 3000, true);
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('n')) return line.slice(1);
  }
  return '';
}

export function readTailUtf8(filePath, maxBytes = 262144) {
  if (!filePath || !existsSync(filePath)) return '';
  let fd;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const start = Math.max(0, st.size - maxBytes);
    const len = st.size - start;
    const buf = Buffer.allocUnsafe(len);
    fd = openSync(filePath, 'r');
    readSync(fd, buf, 0, len, start);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function listActiveConversations(brainDir, windowSec = 900, nowMs = Date.now()) {
  if (!brainDir || !existsSync(brainDir)) return [];
  const cutoff = nowMs - windowSec * 1000;
  const items = [];
  try {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = join(brainDir, entry.name);
      try {
        const st = statSync(full);
        if (st.mtimeMs >= cutoff) {
          items.push({ id: entry.name, mtimeMs: st.mtimeMs });
        }
      } catch {}
    }
  } catch {}
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items;
}

const SERVICE_GROUP_DEFS = {
  web: { key: 'web', label: '开发与接口服务', short_label: '开发服务', order: 1 },
  data: { key: 'data', label: '数据与容器服务', short_label: '数据服务', order: 2 },
  build: { key: 'build', label: '编译与测试任务', short_label: '编译测试', order: 3 },
  ai: { key: 'ai', label: 'AI 模型与浏览器', short_label: 'AI / 浏览器', order: 4 },
  bg: { key: 'bg', label: '后台与终端任务', short_label: '后台任务', order: 5 }
};

export function resolveServiceGroupMeta(category = '', ports = []) {
  const cat = String(category || '').trim();
  const hasHttp = Array.isArray(ports) && ports.some(p => p?.protocol === 'http' || p?.protocol === 'https');
  const hasPort = Array.isArray(ports) && ports.length > 0;
  if (cat === '数据服务' || cat === '容器服务') return SERVICE_GROUP_DEFS.data;
  if (cat === '本地模型' || cat === '浏览器任务') return SERVICE_GROUP_DEFS.ai;
  if (cat === '编译测试' && !hasHttp) return SERVICE_GROUP_DEFS.build;
  if (hasHttp || cat === '开发服务' || cat === '后端服务' || cat === '网关代理' || cat === '本地服务' || hasPort) {
    return SERVICE_GROUP_DEFS.web;
  }
  return SERVICE_GROUP_DEFS.bg;
}

export function groupItemsByServiceCategory(items = []) {
  const catMap = new Map();
  for (const item of items || []) {
    const meta = SERVICE_GROUP_DEFS[item.service_group] || resolveServiceGroupMeta(item.category, item.ports);
    if (!catMap.has(meta.key)) {
      catMap.set(meta.key, {
        key: meta.key,
        label: meta.label,
        short_label: meta.short_label,
        order: meta.order,
        count: 0,
        port_count: 0,
        total_mb: 0,
        items: []
      });
    }
    const c = catMap.get(meta.key);
    c.items.push(item);
    c.count += 1;
    c.port_count += (item.ports && item.ports.length) || 0;
    c.total_mb = Number((c.total_mb + Number(item.mem_mb || 0)).toFixed(1));
  }
  return [...catMap.values()].sort((a, b) => (a.order - b.order) || (b.port_count - a.port_count) || (b.total_mb - a.total_mb));
}

export function extractProjectHint(args, cwd = '') {
  const m = /\/([^/\s]+)\/node_modules\b/i.exec(String(args || ''));
  if (m && m[1] && !/^\.|@/.test(m[1])) return m[1];
  const cleanCwd = String(cwd || '').replace(/\/+$/, '');
  if (cleanCwd && cleanCwd !== '/' && !/^\/(?:Users|home|tmp|var|private\/tmp)$/.test(cleanCwd)) {
    const base = basename(cleanCwd);
    if (base && !base.startsWith('.')) return base;
  }
  return '';
}

export function classifySessionTask(args = '', cwd = '', ports = []) {
  const s = String(args || '').trim();
  const lower = s.toLowerCase();
  const proj = extractProjectHint(s, cwd);
  const portHint = ports.length > 0 ? ` · 监听 :${ports[0].port}` : '';
  const hasHttp = ports.some(p => p.protocol === 'http' || p.protocol === 'https');

  if (/mlx[-_]?audio|mlx[-_]?lm|mlx[-_]?vlm|\bmlx\b|whisper|kokoro|qwen.*tts|fish[-_]?speech/i.test(s)) {
    return { name: '本地 AI 模型推理 (MLX)', category: '本地模型', icon: 'cpu', runtime: 'python', runtime_label: 'Python', summary: `本地模型推理进程${portHint}` };
  }
  if (/\b(ollama|llama-server|vllm|torch|transformers|diffusers)\b/i.test(s)) {
    const isPy = /\bpython\d*|torch|transformers|diffusers|vllm/i.test(s);
    return { name: '本地 AI 模型推理', category: '本地模型', icon: 'cpu', runtime: isPy ? 'python' : 'cpp', runtime_label: isPy ? 'Python' : 'AI 引擎', summary: `模型推理服务${portHint}` };
  }
  if (/\bnext(?:\s+dev|\s+start|\/dist\/bin\/next)\b/i.test(s)) {
    return { name: proj ? `Next.js 服务（${proj}）` : 'Next.js 开发服务', category: '开发服务', icon: 'compass', runtime: 'next', runtime_label: 'Next.js', summary: `前端应用服务${portHint}` };
  }
  if (/\bvite\b|@vitejs|vitest/i.test(s)) {
    const isTest = /\bvitest\b/i.test(s);
    return { name: proj ? `${isTest ? 'Vitest 测试' : '前端开发服务'}（${proj}）` : (isTest ? 'Vitest 测试' : '前端开发服务'), category: isTest ? '编译测试' : '开发服务', icon: 'compass', runtime: 'vite', runtime_label: 'Vite', summary: `${isTest ? '前端单测任务' : 'Vite 前端热更新开发服务器'}${portHint}` };
  }
  if (/\bnuxt\b|webpack-dev-server|astro\s+dev|svelte-kit|remix\s+dev/i.test(s)) {
    return { name: proj ? `前端开发服务（${proj}）` : '前端开发服务', category: '开发服务', icon: 'compass', runtime: 'node', runtime_label: 'Node.js', summary: `前端开发服务器${portHint}` };
  }
  if (/\bpostgres(?:ql)?\b|\bpostmaster\b/i.test(s)) {
    return { name: 'PostgreSQL 数据库', category: '数据服务', icon: 'layers', runtime: 'postgres', runtime_label: 'PostgreSQL', summary: `关系型数据库服务${portHint}` };
  }
  if (/\bredis-server\b/i.test(s)) {
    return { name: 'Redis 缓存服务', category: '数据服务', icon: 'layers', runtime: 'redis', runtime_label: 'Redis', summary: `内存键值存储服务${portHint}` };
  }
  if (/\bmysqld\b|\bmariadbd\b/i.test(s)) {
    return { name: 'MySQL 数据库', category: '数据服务', icon: 'layers', runtime: 'mysql', runtime_label: 'MySQL', summary: `关系型数据库服务${portHint}` };
  }
  if (/\bnginx\b/i.test(s)) {
    return { name: 'Nginx 代理服务', category: '网关代理', icon: 'compass', runtime: 'nginx', runtime_label: 'Nginx', summary: `反向代理 / 静态网关${portHint}` };
  }
  if (/\bdocker\b|\bcontainerd\b|\bpodman\b/i.test(s)) {
    return { name: proj ? `Docker 容器任务（${proj}）` : 'Docker 容器任务', category: '容器服务', icon: 'layers', runtime: 'docker', runtime_label: 'Docker', summary: `容器运行时任务${portHint}` };
  }
  if (/(?:golang\.org\/toolchain|\/go\/pkg\/tool)\/.*\/(?:compile|link)\b|\bgo\s+(?:test|build|run|vet)\b|\/go-build\d+\//i.test(s)) {
    const isTest = /\bgo\s+test\b|\.test\b/i.test(s);
    const isRun = /\bgo\s+run\b/i.test(s) || hasHttp || ports.length > 0;
    const action = isRun ? 'Go 服务' : (isTest ? 'Go 测试' : 'Go 编译与测试');
    return { name: proj ? `${action}（${proj}）` : action, category: isRun ? '后端服务' : '编译测试', icon: 'layers', runtime: 'go', runtime_label: 'Go', summary: `${isTest ? '正在执行 Go 单元测试 / 竞态校验' : (isRun ? 'Go 后端服务进程' : 'Go 工具链编译构建')}${portHint}` };
  }
  if (/\b(java|javaw)\b|\bgradle\b|\bmvn\b/i.test(s)) {
    const jar = /([^/\s]+\.jar)\b/i.exec(s)?.[1];
    const hint = jar || proj;
    const isBuild = /\b(gradle|mvn)\b/i.test(s);
    return { name: hint ? `Java ${isBuild ? '构建' : '服务'}（${hint}）` : 'Java 服务进程', category: isBuild ? '编译测试' : '后端服务', icon: 'layers', runtime: 'java', runtime_label: 'Java', summary: `${isBuild ? 'Java 项目构建任务' : 'JVM 后端应用进程'}${portHint}` };
  }
  if (/\b(cargo|rustc)\b/i.test(s)) {
    return { name: proj ? `Rust 任务（${proj}）` : 'Rust 编译与运行', category: '编译测试', icon: 'layers', runtime: 'rust', runtime_label: 'Rust', summary: `Cargo / Rustc 任务${portHint}` };
  }
  if (/\b(swift|swiftc|xcodebuild)\b/i.test(s)) {
    return { name: proj ? `Swift 构建（${proj}）` : 'Swift / Xcode 任务', category: '编译测试', icon: 'layers', runtime: 'swift', runtime_label: 'Swift', summary: `Swift 编译构建任务${portHint}` };
  }
  if (/\b(clang|gcc|g\+\+|cmake|ninja|make)\b/i.test(s)) {
    const tool = /\b(clang|gcc|g\+\+|cmake|ninja|make)\b/i.exec(s)?.[1] || '构建';
    return { name: proj ? `${tool} 构建（${proj}）` : `代码编译（${tool}）`, category: '编译测试', icon: 'layers', runtime: 'cpp', runtime_label: 'C/C++', summary: `原生代码构建流水线${portHint}` };
  }
  if (/\b(playwright|chromium|chrome-headless|puppeteer)\b/i.test(s)) {
    return { name: '自动化浏览器任务', category: '浏览器任务', icon: 'compass', runtime: 'browser', runtime_label: 'Browser', summary: `无头/自动化浏览器实例${portHint}` };
  }
  if (/\bpython\d*(?:\.\d+)?\b|\buv\s+run\b|\buvicorn\b|\bgunicorn\b|\bflask\b|\bpytest\b/i.test(s)) {
    const script = /([^/\s]+\.py)\b/i.exec(s)?.[1];
    const isHttpServer = /http\.server|uvicorn|gunicorn|fastapi|flask|manage\.py\s+runserver|serve\.py/i.test(s) || hasHttp;
    const hint = script || proj;
    return {
      name: hint ? `Python ${isHttpServer ? '服务' : '任务'}（${hint}）` : (isHttpServer ? 'Python HTTP 服务' : 'Python 后台任务'),
      category: isHttpServer ? '后端服务' : 'Python 任务',
      icon: 'activity',
      runtime: 'python',
      runtime_label: 'Python',
      summary: `${isHttpServer ? 'Python Web / HTTP 服务' : (/\bpytest\b/i.test(s) ? 'Python 单元测试' : 'Python 脚本进程')}${portHint}`
    };
  }
  if (/\bbun\b/i.test(s)) {
    const script = /([^/\s]+\.(?:ts|tsx|js|mjs))\b/i.exec(s)?.[1];
    const hint = script || proj;
    return { name: hint ? `Bun ${ports.length ? '服务' : '任务'}（${hint}）` : 'Bun 运行时任务', category: ports.length ? '开发服务' : '后台任务', icon: 'activity', runtime: 'bun', runtime_label: 'Bun', summary: `Bun 运行时进程${portHint}` };
  }
  if (/\bdeno\b/i.test(s)) {
    const hint = /([^/\s]+\.(?:ts|js))\b/i.exec(s)?.[1] || proj;
    return { name: hint ? `Deno ${ports.length ? '服务' : '任务'}（${hint}）` : 'Deno 运行时任务', category: ports.length ? '开发服务' : '后台任务', icon: 'activity', runtime: 'deno', runtime_label: 'Deno', summary: `Deno 运行时进程${portHint}` };
  }
  if (/\b(tsc|tsx|ts-node|esbuild|swc)\b/i.test(s)) {
    const tool = /\b(tsc|tsx|ts-node|esbuild|swc)\b/i.exec(s)?.[1] || 'TS';
    return { name: proj ? `TypeScript（${proj}）` : `TypeScript 任务（${tool}）`, category: '编译测试', icon: 'layers', runtime: 'ts', runtime_label: 'TypeScript', summary: `TypeScript 编译/运行任务${portHint}` };
  }
  if (/\b(ruby|rails|bundle)\b/i.test(s)) {
    return { name: proj ? `Ruby 服务（${proj}）` : 'Ruby 后台任务', category: '后端服务', icon: 'activity', runtime: 'ruby', runtime_label: 'Ruby', summary: `Ruby 运行时进程${portHint}` };
  }
  if (/\bphp\b/i.test(s)) {
    return { name: proj ? `PHP 服务（${proj}）` : 'PHP 后台任务', category: '后端服务', icon: 'activity', runtime: 'php', runtime_label: 'PHP', summary: `PHP 运行时进程${portHint}` };
  }
  if (/\b(node|pnpm|npm|yarn)\b/i.test(s)) {
    const script = /([^/\s]+\.(?:mjs|cjs|js|ts))\b/i.exec(s)?.[1];
    const hint = script || proj;
    return {
      name: hint ? `Node ${ports.length ? '服务' : '任务'}（${hint}）` : (ports.length ? 'Node.js 本地服务' : 'Node 后台任务'),
      category: ports.length ? '开发服务' : 'Node 任务',
      icon: 'activity',
      runtime: 'node',
      runtime_label: 'Node.js',
      summary: `${hasHttp ? 'Node.js HTTP 服务' : 'Node.js 脚本 / 构建任务'}${portHint}`
    };
  }
  if (/\b(ffmpeg|ffprobe|sox)\b/i.test(s)) {
    return { name: '音视频处理 (ffmpeg)', category: '媒体处理', icon: 'activity', runtime: 'generic', runtime_label: 'Media', summary: '音视频转码与处理任务' };
  }
  const firstBin = basename((s.split(/\s+/)[0] || '').replace(/^[(-]+|[)]+$/g, ''));
  if (!firstBin || /^(?:sh|zsh|bash|fish)$/.test(lower.split(/\s+/)[0] || '')) {
    const cleanCmd = s.replace(/^(?:\/bin\/|\/usr\/bin\/)?(?:sh|zsh|bash|fish)\s+(?:-[lc]+\s+)?/, '').trim();
    return {
      name: cleanCmd ? `终端命令（${cleanCmd.slice(0, 28)}）` : '终端命令任务',
      category: '终端任务',
      icon: 'activity',
      runtime: 'shell',
      runtime_label: 'Shell',
      summary: cleanCmd ? cleanCmd.slice(0, 72) : 'Shell 子进程'
    };
  }
  // 识别用户编译出的本地 Go 二进制或其他语言服务（例如 ./server、./plume）
  if (ports.length > 0 && /\/(?:go|plume|server|api|gateway|backend)\b/i.test(s)) {
    return { name: proj ? `${firstBin} 服务（${proj}）` : `${firstBin} 服务`, category: '后端服务', icon: 'layers', runtime: 'go', runtime_label: 'Go', summary: `本地编译服务进程${portHint}` };
  }
  return {
    name: proj ? `${firstBin.slice(0, 22)}（${proj}）` : `后台任务（${firstBin.slice(0, 24)}）`,
    category: ports.length ? '本地服务' : '会话任务',
    icon: 'activity',
    runtime: 'generic',
    runtime_label: firstBin.slice(0, 14) || 'Process',
    summary: ports.length ? `监听端口服务${portHint}` : `运行中进程（${firstBin.slice(0, 24)}）`
  };
}

function isPureShellWrapper(args = '') {
  const first = basename((String(args || '').trim().split(/\s+/)[0] || '').replace(/^[(-]+|[)]+$/g, '')).toLowerCase();
  return /^(?:sh|zsh|bash|fish|env)$/.test(first);
}

async function collectProcDetailsBatch(pids = []) {
  const details = new Map();
  const valid = [...new Set(pids.filter(p => Number.isInteger(p) && p > 1))].slice(0, 72);
  if (!valid.length) return details;
  // lsof 只要遇到单个短命子进程已退出就会返回非零退出码，必须保留部分 stdout
  const out = await execSafe('lsof', ['-nP', '-p', valid.join(','), '-a', '-d', 'cwd,0,1,2', '-Fn'], 4000, true);
  let curPid = null;
  let curFd = '';
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    const tag = line[0];
    const val = line.slice(1);
    if (tag === 'p') {
      const pid = Number.parseInt(val, 10);
      curPid = Number.isInteger(pid) && pid > 0 ? pid : null;
      if (curPid !== null && !details.has(curPid)) details.set(curPid, { cwd: '', convId: '' });
    } else if (tag === 'f') {
      curFd = val;
    } else if (tag === 'n' && curPid !== null) {
      const rec = details.get(curPid);
      if (curFd === 'cwd' && val && !rec.cwd) rec.cwd = val;
      if (!rec.convId) {
        const bm = val.match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//);
        if (bm?.[1]) rec.convId = bm[1];
      }
    }
  }
  return details;
}

function isMeaningfulCwd(p = '') {
  const s = String(p || '').trim().replace(/\/+$/, '');
  if (!s || s === '/' || s === '/tmp' || s === '/private/tmp' || s.startsWith('/var/folders/')) return false;
  return true;
}

function buildProcLineageContext(proc, procByPid, procDetailsMap, stopPids) {
  const argsList = [];
  let effectiveCwd = '';
  let directConvId = '';
  let cur = proc;
  const seen = new Set();
  for (let depth = 0; depth < 8 && cur && !seen.has(cur.pid); depth++) {
    seen.add(cur.pid);
    if (stopPids.has(cur.pid)) break;
    const args = String(cur.args || '').trim();
    if (args) argsList.push(args);
    const det = procDetailsMap?.get?.(cur.pid);
    if (!effectiveCwd && det?.cwd && isMeaningfulCwd(det.cwd)) {
      effectiveCwd = det.cwd.replace(/\/+$/, '');
    }
    if (!directConvId) {
      if (det?.convId) {
        directConvId = det.convId;
      } else {
        const cm = args.match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//);
        if (cm?.[1]) directConvId = cm[1];
      }
    }
    cur = procByPid.get(cur.ppid) || null;
  }
  if (!effectiveCwd) {
    const own = procDetailsMap?.get?.(proc.pid)?.cwd || '';
    if (own) effectiveCwd = own.replace(/\/+$/, '');
  }
  return {
    effectiveCwd,
    directConvId,
    chainArgs: argsList.join(' \n ')
  };
}

function readConversationWorkspaces(brainDir, convId, nowMs) {
  const cached = CONV_META_CACHE.get(convId);
  if (cached && nowMs - cached.ts < CONV_META_TTL_MS) return cached;
  const workspaces = new Set();
  const taskSnippets = [];
  const convDir = brainDir && join(brainDir, convId);
  if (convDir && existsSync(convDir)) {
    const tp = join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
    const tail = readTailUtf8(tp, 98304);
    if (tail) {
      const wsRe = /"(?:workspaceUris|file:\/\/|Cwd|Path)":\s*\[?\s*"(?:file:\/\/)?(\/Users\/[^"\s,\]}]+)/gi;
      let m;
      while ((m = wsRe.exec(tail)) !== null) {
        const dir = m[1].replace(/\/[^/]+\.[a-zA-Z0-9]{1,8}$/, '');
        if (dir.length > 10) workspaces.add(dir);
      }
      const cmdRe = /"CommandLine":\s*"([^"]{4,220})"/g;
      while ((m = cmdRe.exec(tail)) !== null) {
        taskSnippets.push(m[1].replace(/\\"/g, '"').replace(/\\n/g, ' '));
      }
    }
    const tasksDir = join(convDir, '.system_generated', 'tasks');
    if (existsSync(tasksDir)) {
      try {
        for (const f of readdirSync(tasksDir)) {
          if (f.endsWith('.log')) taskSnippets.push(f.replace(/\.log$/, ''));
        }
      } catch {}
    }
  }
  const res = { ts: nowMs, workspaces: [...workspaces].slice(0, 12), taskSnippets: taskSnippets.slice(-16) };
  CONV_META_CACHE.set(convId, res);
  if (CONV_META_CACHE.size > 64) CONV_META_CACHE.delete(CONV_META_CACHE.keys().next().value);
  return res;
}

const EXCLUDED_APP_OR_SYSTEM_RE = /(?:^\/(?:System|usr\/libexec|usr\/sbin|sbin)\/|^\/Applications\/|\/Applications\/[^/\s]+\.app\/Contents\/|Antigravity\.app\/Contents\/|Antigravity Helper|sidecar_sdk\/register_loader\.js|agy-fast\/dist\/mcp-server\.mjs|external-agent-mcp\.mjs|magpie mcp|\/Library\/(?:PrivilegedHelperTools|Application Support|Frameworks|Containers)\/|\b(?:com\.apple\.|ControlCenter|rapportd|sharingd|mDNSResponder|WindowServer|launchd|CloudDocs|Dropbox|WeChat|QQ|Feishu|Lark|Clash|mihomo|Tailscale|OrbStack|Raycast|Magpie|iShot)\b)/i;

export function isValidProjectWorkspacePath(raw = '') {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean || !clean.startsWith('/')) return false;
  if (clean === '/' || clean === '/tmp' || clean === '/private/tmp') return false;
  if (/^\/(?:System|Library|Applications|usr|bin|sbin|var|private\/var|etc|opt\/homebrew)\b/i.test(clean)) return false;
  if (/\/(?:\.orca|orca\/workspaces|\.gemini|\.Trash|Library\/Containers|Library\/Application Support|node_modules)\b/i.test(clean)) return false;
  // 排除用户家目录根路径本身（例如 /Users/foo 只有 2 个非空段），至少需要进入下一层项目目录
  const segs = clean.split('/').filter(Boolean);
  if (segs[0] === 'Users' && segs.length < 3) return false;
  if (segs[0] === 'home' && segs.length < 3) return false;
  if (segs.length < 2) return false;
  return true;
}

export function isSystemOrDesktopAppProc(args = '') {
  const s = String(args || '').trim();
  if (!s) return true;
  return EXCLUDED_APP_OR_SYSTEM_RE.test(s);
}

export function collectProjectWorkspaces(summaryIndex = null, sessions = []) {
  const byPath = new Map();
  const addWorkspace = (rawPath, projectName = '', updatedAtMs = 0) => {
    if (!isValidProjectWorkspacePath(rawPath)) return;
    const path = String(rawPath).trim().replace(/\/+$/, '');
    const key = path.toLowerCase();
    const resolvedName = String(projectName || '').trim() || basename(path);
    const existing = byPath.get(key);
    if (!existing) {
      byPath.set(key, {
        path,
        pathLow: key,
        projectName: resolvedName,
        updatedAtMs: Number(updatedAtMs || 0)
      });
    } else {
      if (!existing.projectName && resolvedName) existing.projectName = resolvedName;
      if (Number(updatedAtMs || 0) > existing.updatedAtMs) {
        existing.updatedAtMs = Number(updatedAtMs || 0);
        if (projectName) existing.projectName = String(projectName).trim();
      }
    }
  };

  for (const s of sessions || []) {
    if (!s) continue;
    const paths = [
      ...(Array.isArray(s.workspacePaths) ? s.workspacePaths : []),
      ...(s.workspace ? [s.workspace] : [])
    ];
    for (const wp of paths) addWorkspace(wp, s.projectName || '', s.updatedAtMs || 0);
  }
  if (summaryIndex && summaryIndex.size > 0) {
    for (const rec of summaryIndex.values()) {
      if (!rec) continue;
      for (const wp of rec.workspacePaths || []) {
        addWorkspace(wp, rec.projectName || '', rec.updatedAtMs || 0);
      }
    }
  }
  // 路径越深越优先匹配，防止父目录吞掉子项目
  return [...byPath.values()].sort((a, b) => (b.path.length - a.path.length) || (b.updatedAtMs - a.updatedAtMs));
}

function matchWorkspaceForProc(cwd = '', args = '', projectWorkspaces = []) {
  if (!Array.isArray(projectWorkspaces) || !projectWorkspaces.length) return null;
  const cleanCwd = isMeaningfulCwd(cwd) ? String(cwd).trim().replace(/\/+$/, '') : '';
  const cwdLow = cleanCwd.toLowerCase();
  const argsLow = String(args || '').toLowerCase();
  if (cwdLow) {
    for (const ws of projectWorkspaces) {
      if (cwdLow === ws.pathLow || cwdLow.startsWith(`${ws.pathLow}/`)) {
        return ws;
      }
    }
  }
  if (argsLow) {
    for (const ws of projectWorkspaces) {
      if (ws.pathLow.length >= 10 && (argsLow.includes(`${ws.pathLow}/`) || argsLow.includes(`${ws.pathLow} `) || argsLow.endsWith(ws.pathLow))) {
        return ws;
      }
    }
  }
  return null;
}

function isOrcaOnlyRecord(workspacePaths = []) {
  return Array.isArray(workspacePaths)
    && workspacePaths.length > 0
    && workspacePaths.every(w => /\/(?:\.orca|orca\/workspaces)\b/i.test(String(w || '')));
}

function buildCandidateSessions(sessions = [], summaryIndex = null) {
  const merged = new Map();
  for (const s of sessions || []) {
    if (!s?.id) continue;
    const sum = summaryIndex?.get?.(s.id) || null;
    const rootSum = sum?.parentId ? resolveRootSummary(summaryIndex, s.id) : sum;
    const targetId = rootSum?.id || s.id;
    const ws = [
      ...(Array.isArray(s.workspacePaths) ? s.workspacePaths : []),
      ...(s.workspace ? [String(s.workspace)] : []),
      ...(Array.isArray(rootSum?.workspacePaths) ? rootSum.workspacePaths : [])
    ].map(w => String(w || '').replace(/\/+$/, '')).filter(Boolean);
    if (isOrcaOnlyRecord(ws)) continue;
    merged.set(targetId, {
      id: targetId,
      title: String(rootSum?.title || s.title || targetId.slice(0, 12)).trim(),
      status: s.status || 'idle',
      projectName: String(rootSum?.projectName || s.projectName || '').trim(),
      workspacePaths: [...new Set(ws)],
      updatedAtMs: Math.max(Number(s.updatedAtMs || 0), Number(rootSum?.updatedAtMs || 0))
    });
  }
  if (summaryIndex && summaryIndex.size > 0) {
    let added = 0;
    for (const rec of summaryIndex.values()) {
      if (rec.parentId || merged.has(rec.id)) continue;
      if (isOrcaOnlyRecord(rec.workspacePaths)) continue;
      merged.set(rec.id, {
        id: rec.id,
        title: rec.title || rec.id.slice(0, 12),
        status: rec.status === 'CASCADE_RUN_STATUS_RUNNING' ? 'running' : 'idle',
        projectName: rec.projectName || '',
        workspacePaths: rec.workspacePaths || [],
        updatedAtMs: rec.updatedAtMs || 0
      });
      added += 1;
      if (added >= 80) break;
    }
  }
  return [...merged.values()];
}

function resolveTaskConversation({
  rawArgs = '',
  chainArgs = '',
  effectiveCwd = '',
  directConvId = '',
  candidates = [],
  summaryIndex = null,
  brainDir = '',
  nowMs = Date.now()
}) {
  const byId = new Map(candidates.map(s => [s.id, s]));
  const attach = (s) => ({
    conversation_id: s.id,
    conversation_title: s.title || s.id.slice(0, 12),
    conversation_status: s.status || 'idle',
    project_name: s.projectName || ''
  });

  // L1. 直接从自身/祖先句柄或命令行命中 brain/<convId>（若为子代理则自动上溯主会话）
  const cmdConv = chainArgs.match(/\/antigravity\/brain\/([a-zA-Z0-9_-]{6,128})\//)?.[1] || '';
  const hitId = directConvId || cmdConv;
  if (hitId) {
    const rootSum = resolveRootSummary(summaryIndex, hitId);
    const rootId = rootSum?.id || hitId;
    if (byId.has(rootId)) return attach(byId.get(rootId));
    if (rootSum) {
      return {
        conversation_id: rootSum.id,
        conversation_title: rootSum.title || `会话 ${rootSum.id.slice(0, 8)}`,
        conversation_status: rootSum.status === 'CASCADE_RUN_STATUS_RUNNING' ? 'running' : 'idle',
        project_name: rootSum.projectName || ''
      };
    }
    return { conversation_id: hitId, conversation_title: `会话 ${hitId.slice(0, 8)}`, conversation_status: 'idle', project_name: '' };
  }

  // L2/L3/L4. 基于权威工作区路径 + 祖先链命令片段 + 活跃态加权综合归属
  const cleanCwd = isMeaningfulCwd(effectiveCwd) ? effectiveCwd.replace(/\/+$/, '') : '';
  const cleanCwdLow = cleanCwd.toLowerCase();
  const hayArgs = `${rawArgs}\n${chainArgs}`;
  const hayArgsLow = hayArgs.toLowerCase();
  const rawTrim = String(rawArgs || '').trim();
  let best = null;
  let bestScore = 0;

  for (const s of candidates) {
    let score = 0;
    const isRunning = s.status === 'running' || s.status === 'waiting';
    const meta = brainDir ? readConversationWorkspaces(brainDir, s.id, nowMs) : { workspaces: [], taskSnippets: [] };
    const allWs = [...new Set([...(s.workspacePaths || []), ...(meta.workspaces || [])])];

    // 权威工作区路径匹配（精确匹配或子目录）
    if (cleanCwd) {
      for (const ws of allWs) {
        const normWs = String(ws || '').replace(/\/+$/, '');
        if (!normWs) continue;
        const normLow = normWs.toLowerCase();
        if (cleanCwdLow === normLow || cleanCwdLow.startsWith(normLow + '/')) {
          score = Math.max(score, 82 + Math.min(18, Math.floor(normWs.length / 4)));
        } else if (normLow.startsWith(cleanCwdLow + '/') && cleanCwd.split('/').length >= 4) {
          score = Math.max(score, 62);
        }
      }
    }

    // 命令行里显式包含会话工作区路径或项目名
    for (const ws of allWs) {
      const normWs = String(ws || '').replace(/\/+$/, '');
      if (normWs.length > 10 && hayArgsLow.includes(normWs.toLowerCase())) {
        score = Math.max(score, 78);
      }
    }
    if (s.projectName && s.projectName.length >= 2) {
      const pn = s.projectName.toLowerCase();
      if (cleanCwdLow && (cleanCwdLow.endsWith('/' + pn) || cleanCwdLow.includes('/' + pn + '/'))) {
        score = Math.max(score, 70);
      } else if (hayArgsLow.includes('/' + pn + '/') || hayArgsLow.includes('/' + pn + ' ')) {
        score = Math.max(score, 52);
      }
    }

    // 最近命令片段精确命中（覆盖 `gh pr checks`、`make check`、`go test` 等祖先/自身命令）
    for (const snip of meta.taskSnippets) {
      const sTrim = String(snip || '').trim();
      if (sTrim.length < 8) continue;
      if (rawTrim.length >= 10 && sTrim.includes(rawTrim.slice(0, 36))) {
        score = Math.max(score, 98);
      } else if (hayArgs.includes(sTrim.slice(0, 32))) {
        score = Math.max(score, 96);
      }
    }

    if (score > 0) {
      if (isRunning) score += 35;
      if (score > bestScore || (score === bestScore && (s.updatedAtMs || 0) > (best?.updatedAtMs || 0))) {
        best = s;
        bestScore = score;
      }
    }
  }

  if (best && bestScore >= 48) return attach(best);

  // L5. 兜底提取项目目录名（避免丢失项目上下文）
  let fallbackProj = '';
  if (cleanCwd) {
    const devMatch = cleanCwd.match(/\/(?:Developer|Projects|Workspace|repos|code|src)\/(?:[^/]+\/)*([^/]+)$/i);
    if (devMatch?.[1]) fallbackProj = devMatch[1];
  }
  return { conversation_id: '', conversation_title: '', conversation_status: '', project_name: fallbackProj };
}

export function extractSessionTasks(procs = [], {
  lsPid = null,
  agMainPid = null,
  knownPids = new Set(),
  selfPid = process.pid,
  minDisplayMb = 15,
  listeningMap = null,
  procDetailsMap = null,
  sessions = [],
  summaryIndex = null,
  projectWorkspaces = null,
  includeDetachedProjectServices = true,
  brainDir = '',
  nowMs = Date.now()
} = {}) {
  const procByPid = new Map();
  const childrenMap = new Map();
  for (const p of procs) {
    procByPid.set(p.pid, p);
    if (!childrenMap.has(p.ppid)) childrenMap.set(p.ppid, []);
    childrenMap.get(p.ppid).push(p);
  }
  const stopPids = new Set([lsPid, agMainPid, 1].filter(id => Number.isInteger(id) && id > 0));
  const candidates = buildCandidateSessions(sessions, summaryIndex);
  const workspaces = Array.isArray(projectWorkspaces)
    ? projectWorkspaces
    : collectProjectWorkspaces(summaryIndex, sessions);

  const selfSubtree = new Set();
  if (selfPid) {
    const q = [selfPid];
    while (q.length > 0) {
      const id = q.shift();
      if (selfSubtree.has(id)) continue;
      selfSubtree.add(id);
      for (const ch of childrenMap.get(id) || []) q.push(ch.pid);
    }
  }

  const visited = new Set();
  const rawTasks = [];
  const extraHelpers = [];
  const roots = [lsPid, agMainPid].filter(id => Number.isInteger(id) && id > 1);
  const queue = [];

  for (const rootId of roots) {
    visited.add(rootId);
    for (const ch of childrenMap.get(rootId) || []) {
      queue.push({ proc: ch, underLs: rootId === lsPid });
    }
  }

  while (queue.length > 0) {
    const { proc, underLs } = queue.shift();
    if (!proc || visited.has(proc.pid) || selfSubtree.has(proc.pid)) continue;
    visited.add(proc.pid);

    const args = String(proc.args || '').trim();
    if (!args || args === '<defunct>' || /^\(<defunct>\)$/.test(args)) continue;
    const isKnown = knownPids.has(proc.pid);
    const isAntigravityHelper = args.includes('Antigravity Helper') || args.includes('Antigravity.app/Contents/');
    const isMcpOrSidecar = args.includes('sidecar_sdk/register_loader.js')
      || args.includes('agy-fast/dist/mcp-server.mjs')
      || args.includes('external-agent-mcp.mjs')
      || args.includes('magpie mcp artifacts');

    if (isKnown || isMcpOrSidecar) continue;

    if (isAntigravityHelper) {
      extraHelpers.push(proc);
    } else {
      rawTasks.push({ proc, underLs, source: 'session-tree', matchedWorkspace: null });
    }

    for (const ch of childrenMap.get(proc.pid) || []) {
      queue.push({ proc: ch, underLs: underLs || proc.pid === lsPid });
    }
  }

  // 补充扫描脱离进程树（如 IsDaemon / nohup 托管到 ppid=1）但命中已知 Antigravity 项目目录的运行中监听服务
  const detachedTasks = [];
  if (includeDetachedProjectServices && listeningMap && listeningMap.size > 0 && workspaces.length > 0) {
    for (const [pid, ports] of listeningMap.entries()) {
      if (!Array.isArray(ports) || !ports.length) continue;
      if (visited.has(pid) || knownPids.has(pid) || selfSubtree.has(pid)) continue;
      const proc = procByPid.get(pid);
      if (!proc) continue;
      if (isSystemOrDesktopAppProc(proc.args)) continue;
      const ownCwd = procDetailsMap?.get?.(pid)?.cwd || '';
      const matchedWs = matchWorkspaceForProc(ownCwd, proc.args, workspaces);
      if (!matchedWs) continue;
      detachedTasks.push({ proc, underLs: false, source: 'project-service', matchedWorkspace: matchedWs });
    }
  }

  const rawPidSet = new Set(rawTasks.map(x => x.proc.pid));
  const parentHasLiveChild = new Set();
  for (const x of rawTasks) {
    if (rawPidSet.has(x.proc.ppid)) parentHasLiveChild.add(x.proc.ppid);
  }

  const treeTotalMb = Number(rawTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const detachedTotalMb = Number(detachedTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const totalMb = Number((treeTotalMb + detachedTotalMb).toFixed(1));
  const extraHelperMb = Number(extraHelpers.reduce((sum, p) => sum + Number(p.mem_mb || 0), 0).toFixed(1));

  // 有监听端口的会话服务哪怕只有 1 MB 也必须展示；无端口纯空壳 shell 且已有实际子进程时折叠掉避免噪声
  const filteredTree = rawTasks.filter(({ proc }) => {
    const ports = listeningMap?.get?.(proc.pid) || [];
    if (ports.length > 0) return true;
    if (isPureShellWrapper(proc.args) && parentHasLiveChild.has(proc.pid)) return false;
    return Number(proc.mem_mb || 0) >= minDisplayMb;
  });

  const combinedTasks = [...filteredTree, ...detachedTasks];
  const projectServicePids = [];

  const items = combinedTasks
    .map(({ proc, underLs, source, matchedWorkspace }) => {
      const ports = listeningMap?.get?.(proc.pid) || [];
      const lineage = source === 'project-service'
        ? {
            effectiveCwd: (procDetailsMap?.get?.(proc.pid)?.cwd || matchedWorkspace?.path || '').replace(/\/+$/, ''),
            directConvId: procDetailsMap?.get?.(proc.pid)?.convId || '',
            chainArgs: String(proc.args || '').trim()
          }
        : buildProcLineageContext(proc, procByPid, procDetailsMap, stopPids);
      const meta = classifySessionTask(proc.args, lineage.effectiveCwd, ports);
      const svcGrp = resolveServiceGroupMeta(meta.category, ports);
      const conv = resolveTaskConversation({
        rawArgs: proc.args,
        chainArgs: lineage.chainArgs,
        effectiveCwd: lineage.effectiveCwd,
        directConvId: lineage.directConvId,
        candidates,
        summaryIndex,
        brainDir,
        nowMs
      });
      const resolvedProjectName = conv.project_name || matchedWorkspace?.projectName || '';
      if (source === 'project-service') projectServicePids.push(proc.pid);
      return {
        pid: proc.pid,
        ppid: proc.ppid,
        source,
        name: meta.name,
        summary: meta.summary,
        category: meta.category,
        service_group: svcGrp.key,
        service_group_label: svcGrp.label,
        service_group_short: svcGrp.short_label,
        icon: meta.icon,
        runtime: meta.runtime,
        runtime_label: meta.runtime_label,
        cmd: String(proc.args || '').slice(0, 480),
        cwd: lineage.effectiveCwd || '',
        matched_workspace: matchedWorkspace?.path || '',
        ports,
        cpu_pct: proc.cpu_pct || 0,
        mem_mb: proc.mem_mb,
        cmprs_mb: proc.cmprs_mb || 0,
        rss_mb: proc.rss_mb || 0,
        etime: proc.etime,
        age_sec: proc.age_sec || 0,
        stoppable: Boolean(underLs || source === 'project-service'),
        ...conv,
        project_name: resolvedProjectName
      };
    })
    .sort((a, b) => (b.ports.length - a.ports.length) || (b.mem_mb - a.mem_mb));

  const limitedItems = items.slice(0, 36);
  const groupMap = new Map();
  for (const item of limitedItems) {
    const key = item.conversation_id
      ? `conv:${item.conversation_id}`
      : (item.project_name ? `proj:${item.project_name}` : '__other__');
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        conversation_id: item.conversation_id || '',
        title: item.conversation_id
          ? item.conversation_title
          : (item.project_name ? `${item.project_name} 本地服务` : '其他会话派生任务'),
        status: item.conversation_status || '',
        project_name: item.project_name || '',
        count: 0,
        port_count: 0,
        total_mb: 0,
        items: []
      });
    }
    const g = groupMap.get(key);
    g.items.push(item);
    g.count += 1;
    g.port_count += item.ports.length;
    g.total_mb = Number((g.total_mb + Number(item.mem_mb || 0)).toFixed(1));
  }
  const groups = [...groupMap.values()].map(g => ({
    ...g,
    categories: groupItemsByServiceCategory(g.items)
  })).sort((a, b) => {
    if (Boolean(a.conversation_id) !== Boolean(b.conversation_id)) return a.conversation_id ? -1 : 1;
    const aAct = a.status === 'running' || a.status === 'waiting' ? 1 : 0;
    const bAct = b.status === 'running' || b.status === 'waiting' ? 1 : 0;
    if (aAct !== bAct) return bAct - aAct;
    if (a.port_count !== b.port_count) return b.port_count - a.port_count;
    return b.total_mb - a.total_mb;
  });

  // 聚合四级「项目 -> 会话 -> 服务分类 -> 具体服务」树结构，无项目的独立会话归入「独立会话」分区
  const projectMap = new Map();
  for (const g of groups) {
    const isProj = Boolean(g.project_name);
    const isStandalone = !isProj && Boolean(g.conversation_id);
    const pKey = isProj ? `proj:${g.project_name}` : (isStandalone ? '__standalone__' : '__other__');
    if (!projectMap.has(pKey)) {
      const sampleWs = g.items.find(it => it.matched_workspace)?.matched_workspace
        || g.items.find(it => it.cwd)?.cwd
        || '';
      projectMap.set(pKey, {
        key: pKey,
        project_name: isProj ? g.project_name : (isStandalone ? '独立会话' : '其他派生任务'),
        is_project: isProj,
        workspace_path: isProj ? sampleWs : '',
        active_sessions: 0,
        session_count: 0,
        count: 0,
        port_count: 0,
        stoppable_count: 0,
        total_mb: 0,
        sessions: []
      });
    }
    const pg = projectMap.get(pKey);
    pg.sessions.push(g);
    pg.session_count += 1;
    if (g.status === 'running' || g.status === 'waiting') pg.active_sessions += 1;
    pg.count += g.count;
    pg.port_count += g.port_count;
    pg.stoppable_count += g.items.filter(it => it.stoppable !== false).length;
    pg.total_mb = Number((pg.total_mb + Number(g.total_mb || 0)).toFixed(1));
  }
  const projectGroups = [...projectMap.values()].sort((a, b) => {
    if (a.is_project !== b.is_project) return a.is_project ? -1 : 1;
    if ((a.active_sessions > 0) !== (b.active_sessions > 0)) return a.active_sessions > 0 ? -1 : 1;
    if (a.port_count !== b.port_count) return b.port_count - a.port_count;
    return b.total_mb - a.total_mb;
  });

  const listeningCount = limitedItems.reduce((sum, it) => sum + it.ports.length, 0);
  const maxMb = Number(limitedItems.reduce((m, it) => Math.max(m, Number(it.mem_mb || 0)), 0).toFixed(1));
  return {
    total_count: rawTasks.length + detachedTasks.length,
    count: limitedItems.length,
    listening_count: listeningCount,
    total_mb: totalMb,
    tree_total_mb: treeTotalMb,
    max_mb: maxMb,
    items: limitedItems,
    groups,
    project_groups: projectGroups,
    project_service_pids: projectServicePids,
    extra_helper_mb: extraHelperMb
  };
}

export function classifySidecarName(cwd, pid) {
  const s = String(cwd || '');
  if (!s) return `sidecar-${pid}`;
  if (s.includes('agy-keel')) return 'agy-keel';
  if (s.includes('agy-memory-guard')) return 'agy-memory-guard';
  if (s.includes('agy-session-spotlight')) return 'agy-session-spotlight';
  if (s.includes('agy-powertools')) return 'agy-powertools/inspector';
  if (s.includes('swarm_board')) return 'swarm/swarm_board';
  return basename(s) || `sidecar-${pid}`;
}

export function humanizeSidecarName(name) {
  const n = String(name || '');
  if (n === 'agy-keel') return 'Keel 微核（本插件）';
  if (n === 'agy-memory-guard') return 'Memory Guard';
  if (n === 'agy-session-spotlight') return 'Session Spotlight';
  if (n === 'agy-powertools/inspector') return 'Powertools 服务';
  if (n === 'swarm/swarm_board') return 'Swarm 协作面板';
  return n;
}

export function evaluateHealth(snap, memCfg = {}, selfMemWarnMb = 120) {
  const warnings = [];
  const criticals = [];
  const alertDetails = [];
  const addAlert = (level, title, detail, actionLabel, actionTarget, extra = null) => {
    if (level === 'critical') criticals.push(title);
    else warnings.push(title);
    alertDetails.push({ level, title, detail, actionLabel, actionTarget, ...(extra || {}) });
  };
  const ls = snap.language_server;

  const lsMemWarn = Number(memCfg.lsMemWarnMb || 3200);
  const lsMemCrit = Number(memCfg.lsMemCritMb || 4500);
  const lsFdsWarn = Number(memCfg.lsFdsWarn || 3000);
  const lsFdsCrit = Number(memCfg.lsFdsCrit || 4500);
  const closedWarn = Number(memCfg.closedSocketsWarn || 30);
  const closedCrit = Number(memCfg.closedSocketsCrit || 80);
  const dupDbWarn = Number(memCfg.dupDbWarn || 6);
  const rpcWarn = Number(memCfg.rpcListConvRpmWarn || 30);
  const rendererWarn = Number(memCfg.rendererMemWarnMb || 2400);
  const sidecarWarn = Number(memCfg.sidecarMemWarnMb || 260);
  const swapWarn = Number(memCfg.swapUsedWarnMb || 8192);
  const taskWarn = Number(memCfg.taskMemWarnMb || 2500);
  const taskCrit = Number(memCfg.taskMemCritMb || 6000);

  if (ls) {
    if (ls.mem_mb >= lsMemCrit) {
      addAlert('critical', `核心引擎内存过高（${Math.round(ls.mem_mb)} MB）`, `已超过 ${lsMemCrit} MB 高危线，建议先执行页面内存释放或在设置中配置核心引擎限额。`, '配置限额', 'settings-memory', { actionType: 'settings', actionCat: 'memory' });
    } else if (ls.mem_mb >= lsMemWarn) {
      addAlert('warn', `核心引擎内存偏高（${Math.round(ls.mem_mb)} MB）`, `已超过 ${lsMemWarn} MB 预警线，持续增长时可先归档闲置会话或释放页面堆。`, '查看进程', 'processes', { actionType: 'tab', actionPart: 'ls' });
    }
    if (ls.total_fds >= lsFdsCrit) {
      addAlert('critical', `引擎文件打开数接近上限（${ls.total_fds} / 10,240）`, '已打开文件数逼近系统上限，容易引发保存失败或断连，建议立即归档闲置会话。', '立即归档', 'maintain', { actionType: 'maintain' });
    } else if (ls.total_fds >= lsFdsWarn) {
      addAlert('warn', `引擎打开文件数偏高（${ls.total_fds} 个）`, '历史会话与记录库打开较多，可直接执行无损归档降低打开数。', '立即归档', 'maintain', { actionType: 'maintain' });
    }
    if (ls.closed_sockets >= closedCrit) {
      addAlert('critical', `有 ${ls.closed_sockets} 个滞留连接未释放`, '网络或本地管道连接长期处于待关闭状态，建议排查并重启空闲插件服务。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
    } else if (ls.closed_sockets >= closedWarn) {
      addAlert('warn', `有 ${ls.closed_sockets} 个滞留连接`, '部分本地连接尚未完全回收，持续增加时可前往进程页排查。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
    }
    if (ls.max_dup_db >= dupDbWarn) {
      addAlert('warn', `同一会话主库被重复打开 ${ls.max_dup_db} 次`, `核心引擎对同一个会话主库同时持有 ${ls.max_dup_db} 个连接，建议立即归档闲置会话释放空间。`, '立即归档', 'maintain', { actionType: 'maintain' });
    }
  }

  if (snap.rpc_listconv_rpm >= rpcWarn) {
    addAlert('warn', `后台会话列表刷新偏频繁（${snap.rpc_listconv_rpm} 次/分）`, '短时间内重复拉取会话列表会推高引擎负载，可检查是否有多个侧边插件在同时轮询。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
  }
  if ((snap.renderers?.max_mb || 0) >= rendererWarn) {
    addAlert('warn', `单个界面窗口内存偏高（${Math.round(snap.renderers.max_mb)} MB）`, '长对话页面积累了较多 DOM 与缓存，可点击下方「释放页面内存」温和回收。', '查看窗口', 'processes', { actionType: 'tab', actionPart: 'ren' });
  }
  for (const s of snap.sidecars || []) {
    const threshold = s.isSelf ? selfMemWarnMb : sidecarWarn;
    if (s.mem_mb >= threshold) {
      const label = humanizeSidecarName(s.name);
      if (s.isSelf) {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可在设置页按需关闭暂不使用的模块以降低占用。`, '打开设置', 'settings-modules', { actionType: 'settings', actionCat: 'modules' });
      } else {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可直接重启该后台服务回收内存，不影响当前对话。`, '重启释放', 'processes', { actionType: 'restart-sidecar', actionPid: s.pid, actionPart: 'sc' });
      }
    }
  }
  if ((snap.swap?.used_mb || 0) >= swapWarn) {
    addAlert('warn', `系统虚拟内存占用偏高（${Math.round(snap.swap.used_mb)} MB）`, '物理内存吃紧导致系统写入较多磁盘交换区，建议关闭空闲窗口或重启高占插件。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
  }
  if (snap.hooks_health && !snap.hooks_health.ok) {
    addAlert('warn', snap.hooks_health.issue, '检测到异常的 Hook 配置，建议前往设置页检查。', '打开设置', 'settings-memory', { actionType: 'settings', actionCat: 'memory' });
  }

  const taskTotal = Number(snap.session_tasks?.tree_total_mb ?? snap.session_tasks?.total_mb ?? 0);
  const topTask = snap.session_tasks?.items?.[0];
  const fmtMb = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`);
  if (taskTotal >= taskCrit) {
    const lead = topTask ? `${topTask.name}（${fmtMb(topTask.mem_mb)}）` : fmtMb(taskTotal);
    addAlert('critical', `会话后台任务内存过高（共 ${fmtMb(taskTotal)}）`, `最高占用项：${lead}，可在进程页终止不再需要的构建或服务子进程。`, '查看任务', 'processes', { actionType: 'tab', actionPart: 'task' });
  } else if (taskTotal >= taskWarn) {
    const lead = topTask ? `${topTask.name}（${fmtMb(topTask.mem_mb)}）` : fmtMb(taskTotal);
    addAlert('warn', `会话后台任务内存偏高（共 ${fmtMb(taskTotal)}）`, `最高占用项：${lead}，如任务已结束可前往进程页清理。`, '查看任务', 'processes', { actionType: 'tab', actionPart: 'task' });
  }

  const status = criticals.length > 0 ? 'CRITICAL' : (warnings.length > 0 ? 'WARN' : 'HEALTHY');
  return { status, warnings, criticals, alert_details: alertDetails };
}

export async function collectSystemSnapshot({
  brainDir,
  lsLogPath,
  memCfg = {},
  selfMemWarnMb = 120,
  inspectHooksHealth,
  inspectLauncherGuard,
  getSpotlightSnapshot = null,
  currentPid = process.pid
} = {}) {
  const isMac = process.platform === 'darwin';
  const [psOut, topOut, swapOut, listenOut] = await Promise.all([
    execSafe('ps', ['-axo', 'pid=,ppid=,rss=,pcpu=,etime=,args='], 8000),
    isMac ? execSafe('top', ['-l', '1', '-stats', 'pid,mem,cmprs'], 10000) : Promise.resolve(''),
    isMac ? execSafe('sysctl', ['-n', 'vm.swapusage'], 5000) : Promise.resolve(''),
    execSafe('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], 4000, true)
  ]);

  const procs = parsePsOutput(psOut);
  const topMap = parseTopMemOutput(topOut);
  const swap = parseSwapUsageOutput(swapOut);
  const listeningMap = parseListeningLsofOutput(listenOut);

  let lsProc = null;
  let agMain = null;
  const renderers = [];
  const gpuProcs = [];
  const rawSidecars = [];
  const mcps = [];

  for (const p of procs) {
    const t = topMap.get(p.pid);
    p.mem_mb = t ? t.mem_mb : p.rss_mb;
    p.cmprs_mb = t ? t.cmprs_mb : 0;

    if (p.args.includes('Antigravity.app/Contents/Resources/bin/language_server --standalone')) {
      lsProc = p;
    } else if (p.args.includes('Antigravity.app/Contents/MacOS/Antigravity') && p.ppid === 1) {
      agMain = p;
    } else if (p.args.includes('Antigravity Helper (Renderer)')) {
      renderers.push(p);
    } else if (p.args.includes('Antigravity Helper') && p.args.includes('--type=gpu-process')) {
      gpuProcs.push(p);
    } else if (p.args.includes('sidecar_sdk/register_loader.js') || p.pid === currentPid) {
      rawSidecars.push(p);
    } else if (
      p.args.includes('agy-fast/dist/mcp-server.mjs')
      || p.args.includes('external-agent-mcp.mjs')
      || p.args.includes('magpie mcp artifacts')
    ) {
      mcps.push({
        pid: p.pid,
        ppid: p.ppid,
        mem_mb: p.mem_mb,
        rss_mb: p.rss_mb,
        etime: p.etime,
        cmd: p.args.slice(0, 90)
      });
    }
  }

  const sidecars = await Promise.all(
    rawSidecars.map(async p => {
      const cwd = p.pid === currentPid ? process.cwd() : await getProcCwd(p.pid);
      const name = p.pid === currentPid ? 'agy-keel' : classifySidecarName(cwd, p.pid);
      const isSelf = p.pid === currentPid || name === 'agy-keel';
      const isOrphan = p.ppid === 1 && !isSelf;
      const restartable = !isSelf && !isOrphan && lsProc !== null && p.ppid === lsProc.pid;
      const ports = listeningMap.get(p.pid) || [];
      return {
        pid: p.pid,
        ppid: p.ppid,
        name,
        label: humanizeSidecarName(name),
        cwd,
        ports,
        cpu_pct: p.cpu_pct || 0,
        mem_mb: p.mem_mb,
        rss_mb: p.rss_mb,
        cmprs_mb: p.cmprs_mb,
        etime: p.etime,
        age_sec: p.age_sec,
        isSelf,
        isOrphan,
        restartable
      };
    })
  );
  sidecars.sort((a, b) => b.mem_mb - a.mem_mb);

  let lsFds = { total_fds: 0, closed_sockets: 0, brain_fds: 0, conv_db_fds: 0, cli_conv_fds: 0, max_dup_db: 0, max_dup_db_name: '' };
  let lsHasGomemlimit = false;
  let lsGomemlimitVal = '';

  if (lsProc) {
    const [lsofOut, envOut] = await Promise.all([
      execSafe('lsof', ['-nP', '-p', String(lsProc.pid)], 12000),
      execSafe('ps', ['eww', '-p', String(lsProc.pid)], 4000)
    ]);
    lsFds = parseLsLsofOutput(lsofOut);
    const gm = envOut.match(/\bGOMEMLIMIT=([^\s]+)/);
    if (gm) {
      lsHasGomemlimit = true;
      lsGomemlimitVal = gm[1];
    }
  }

  const rpcRpm = countRecentListConvRpmFromTail(readTailUtf8(lsLogPath, 262144));
  const activeConvs = listActiveConversations(brainDir, 900);
  const hooksHealth = typeof inspectHooksHealth === 'function' ? inspectHooksHealth() : { ok: true, issue: '', issues: [] };
  const launcherGuard = typeof inspectLauncherGuard === 'function' ? inspectLauncherGuard() : { present: false, status: 'unknown' };

  const knownPids = new Set([
    ...(lsProc ? [lsProc.pid] : []),
    ...(agMain ? [agMain.pid] : []),
    ...renderers.map(p => p.pid),
    ...gpuProcs.map(p => p.pid),
    ...rawSidecars.map(p => p.pid),
    ...mcps.map(p => p.pid)
  ]);

  // 预提取会话子进程及其祖先链 PID + 非系统/非桌面应用的外部监听进程，单次批量查 cwd
  const procByPid = new Map(procs.map(p => [p.pid, p]));
  const appDataDir = brainDir ? dirname(brainDir) : '';
  const summaryIndex = appDataDir ? readConversationSummaryIndex(appDataDir, Date.now(), 320) : null;
  const spotSnap = typeof getSpotlightSnapshot === 'function' ? getSpotlightSnapshot() : null;
  const spotlightSessions = Array.isArray(spotSnap?.sessions) ? spotSnap.sessions : [];
  const projectWorkspaces = collectProjectWorkspaces(summaryIndex, spotlightSessions);

  const preTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid,
    minDisplayMb: 4,
    listeningMap,
    includeDetachedProjectServices: false
  });
  const candidatePidSet = new Set();
  for (const it of preTasks.items) {
    let cur = procByPid.get(it.pid);
    for (let depth = 0; depth < 7 && cur; depth++) {
      if (cur.pid === lsProc?.pid || cur.pid === agMain?.pid || cur.pid <= 1) break;
      candidatePidSet.add(cur.pid);
      cur = procByPid.get(cur.ppid) || null;
    }
  }
  const preTaskPidSet = new Set(preTasks.items.map(it => it.pid));
  const externalListenerCandidates = [];
  if (projectWorkspaces.length > 0) {
    for (const [pid, ports] of listeningMap.entries()) {
      if (!Array.isArray(ports) || !ports.length) continue;
      if (knownPids.has(pid) || preTaskPidSet.has(pid) || pid === currentPid) continue;
      const p = procByPid.get(pid);
      if (!p || isSystemOrDesktopAppProc(p.args)) continue;
      externalListenerCandidates.push(p);
      candidatePidSet.add(pid);
      if (externalListenerCandidates.length >= 40) break;
    }
  }

  const procDetailsMap = await collectProcDetailsBatch([...candidatePidSet]);

  // 仅探测会话任务及命中已知用户项目目录的监听端口，彻底剔除插件 Sidecar 内部通信端口
  const allCandidatePorts = [];
  for (const it of preTasks.items) {
    for (const pt of (it.ports || [])) allCandidatePorts.push(pt);
  }
  for (const p of externalListenerCandidates) {
    const cwd = procDetailsMap.get(p.pid)?.cwd || '';
    if (!matchWorkspaceForProc(cwd, p.args, projectWorkspaces)) continue;
    for (const pt of (listeningMap.get(p.pid) || [])) allCandidatePorts.push(pt);
  }
  await probeListeningPorts(allCandidatePorts);

  const sessionTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid,
    minDisplayMb: 4,
    listeningMap,
    procDetailsMap,
    sessions: spotlightSessions,
    summaryIndex,
    projectWorkspaces,
    includeDetachedProjectServices: true,
    brainDir
  });

  const rendererTotalMb = Number(renderers.reduce((sum, r) => sum + r.mem_mb, 0).toFixed(1));
  const rendererMaxMb = Number(renderers.reduce((max, r) => Math.max(max, r.mem_mb), 0).toFixed(1));
  const gpuTotalMb = Number(gpuProcs.reduce((sum, g) => sum + g.mem_mb, 0).toFixed(1));
  const sidecarTotalMb = Number(sidecars.reduce((sum, s) => sum + s.mem_mb, 0).toFixed(1));
  const mcpTotalMb = Number(mcps.reduce((sum, m) => sum + m.mem_mb, 0).toFixed(1));
  const agMainWithHelpersMb = Number(((agMain ? agMain.mem_mb : 0) + (sessionTasks.extra_helper_mb || 0)).toFixed(1));
  const agCoreMb = Number((
    (lsProc ? lsProc.mem_mb : 0)
    + agMainWithHelpersMb
    + rendererTotalMb
    + gpuTotalMb
    + sidecarTotalMb
    + mcpTotalMb
  ).toFixed(1));
  const agTotalMb = Number((agCoreMb + Number(sessionTasks.tree_total_mb ?? sessionTasks.total_mb ?? 0)).toFixed(1));
  const selfProc = sidecars.find(s => s.isSelf);
  const selfMemMb = selfProc ? selfProc.mem_mb : Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));

  const baseSnap = {
    timestamp: new Date().toISOString(),
    ts: Math.floor(Date.now() / 1000),
    ag_total_mb: agTotalMb,
    ag_core_mb: agCoreMb,
    self_mem_mb: selfMemMb,
    swap,
    language_server: lsProc ? {
      pid: lsProc.pid,
      etime: lsProc.etime,
      age_sec: lsProc.age_sec,
      mem_mb: lsProc.mem_mb,
      cmprs_mb: lsProc.cmprs_mb,
      rss_mb: lsProc.rss_mb,
      has_gomemlimit: lsHasGomemlimit,
      gomemlimit_value: lsGomemlimitVal,
      ...lsFds
    } : null,
    ag_main_mb: agMainWithHelpersMb,
    gpu_mb: gpuTotalMb,
    renderers: { count: renderers.length, total_mb: rendererTotalMb, max_mb: rendererMaxMb },
    sidecars,
    mcps,
    session_tasks: {
      count: sessionTasks.count,
      total_count: sessionTasks.total_count,
      listening_count: sessionTasks.listening_count,
      total_mb: sessionTasks.total_mb,
      tree_total_mb: sessionTasks.tree_total_mb,
      max_mb: sessionTasks.max_mb,
      items: sessionTasks.items,
      groups: sessionTasks.groups,
      project_groups: sessionTasks.project_groups
    },
    rpc_listconv_rpm: rpcRpm,
    active_conversations_15m: activeConvs.length,
    hooks_health: hooksHealth,
    launcher_guard: launcherGuard
  };

  const health = evaluateHealth(baseSnap, memCfg, selfMemWarnMb);
  return {
    ...baseSnap,
    ...health,
    _rawProcs: procs,
    _projectServicePids: sessionTasks.project_service_pids || []
  };
}

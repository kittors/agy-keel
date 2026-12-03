import { execFile } from 'node:child_process';
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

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
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number.parseInt(m[1], 10);
    const ppid = Number.parseInt(m[2], 10);
    const rssKb = Number.parseInt(m[3], 10);
    const etime = m[4];
    const args = m[5] || '';
    procs.push({
      pid,
      ppid,
      rss_mb: Number((rssKb / 1024).toFixed(1)),
      mem_mb: Number((rssKb / 1024).toFixed(1)),
      cmprs_mb: 0,
      etime,
      age_sec: parseEtimeSec(etime),
      args
    });
  }
  return procs;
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

async function execSafe(cmd, args, timeout = 8000) {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 });
    return stdout || '';
  } catch {
    return '';
  }
}

async function getProcCwd(pid) {
  const out = await execSafe('lsof', ['-a', '-d', 'cwd', '-p', String(pid), '-Fn'], 3000);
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

export function extractProjectHint(args) {
  const m = /\/([^/\s]+)\/node_modules\b/i.exec(String(args || ''));
  if (m && m[1] && !/^\.|@/.test(m[1])) return m[1];
  return '';
}

export function classifySessionTask(args = '') {
  const s = String(args || '').trim();
  const lower = s.toLowerCase();
  if (/mlx[-_]?audio|mlx[-_]?lm|mlx[-_]?vlm|\bmlx\b|whisper|kokoro|qwen.*tts|fish[-_]?speech/i.test(s)) {
    return { name: '本地 AI 模型推理 (MLX)', category: '本地模型', icon: 'cpu' };
  }
  if (/\b(ollama|llama-server|vllm|torch|transformers|diffusers)\b/i.test(s)) {
    return { name: '本地 AI 模型推理', category: '本地模型', icon: 'cpu' };
  }
  if (/\bvite\b|@vitejs|next\s+dev|nuxt|webpack-dev-server|astro\s+dev/i.test(s)) {
    const proj = extractProjectHint(s);
    return { name: proj ? `前端开发服务（${proj}）` : '前端开发服务', category: '开发服务', icon: 'compass' };
  }
  if (/(?:golang\.org\/toolchain|\/go\/pkg\/tool)\/.*\/(?:compile|link)\b|\bgo\s+(?:test|build|run)\b/i.test(s)) {
    return { name: 'Go 编译与测试', category: '编译测试', icon: 'layers' };
  }
  if (/\b(cargo|rustc|tsc|esbuild|swc|clang|gcc|swiftc|xcodebuild|gradle|mvn)\b/i.test(s)) {
    const tool = /\b(cargo|rustc|tsc|esbuild|swc|clang|gcc|swiftc|xcodebuild|gradle|mvn)\b/i.exec(s)?.[1] || '编译器';
    return { name: `代码编译（${tool}）`, category: '编译测试', icon: 'layers' };
  }
  if (/\b(ffmpeg|ffprobe|sox)\b/i.test(s)) {
    return { name: '音视频处理 (ffmpeg)', category: '媒体处理', icon: 'activity' };
  }
  if (/\b(playwright|chromium|chrome-headless|puppeteer)\b/i.test(s)) {
    return { name: '自动化浏览器任务', category: '浏览器任务', icon: 'compass' };
  }
  if (/\bpython\d*(?:\.\d+)?\b|\buv\s+run\b/i.test(s)) {
    const script = /([^/\s]+\.py)\b/i.exec(s)?.[1];
    return { name: script ? `Python 任务（${script}）` : 'Python 后台任务', category: 'Python 任务', icon: 'activity' };
  }
  if (/\b(node|bun|deno|pnpm|npm|yarn)\b/i.test(s)) {
    const proj = extractProjectHint(s);
    const script = /([^/\s]+\.(?:mjs|cjs|js|ts))\b/i.exec(s)?.[1];
    const hint = proj || script;
    return { name: hint ? `Node 任务（${hint}）` : 'Node 后台任务', category: 'Node 任务', icon: 'activity' };
  }
  const firstBin = basename((s.split(/\s+/)[0] || '').replace(/^[(-]+|[)]+$/g, ''));
  if (!firstBin || /^(?:sh|zsh|bash|fish)$/.test(lower)) {
    return { name: '终端命令任务', category: '终端任务', icon: 'activity' };
  }
  return { name: `后台任务（${firstBin.slice(0, 24)}）`, category: '会话任务', icon: 'activity' };
}

export function extractSessionTasks(procs = [], {
  lsPid = null,
  agMainPid = null,
  knownPids = new Set(),
  selfPid = process.pid,
  minDisplayMb = 15
} = {}) {
  const childrenMap = new Map();
  for (const p of procs) {
    if (!childrenMap.has(p.ppid)) childrenMap.set(p.ppid, []);
    childrenMap.get(p.ppid).push(p);
  }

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

    const args = String(proc.args || '');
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
      rawTasks.push({ proc, underLs });
    }

    for (const ch of childrenMap.get(proc.pid) || []) {
      queue.push({ proc: ch, underLs: underLs || proc.pid === lsPid });
    }
  }

  const totalMb = Number(rawTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const extraHelperMb = Number(extraHelpers.reduce((sum, p) => sum + Number(p.mem_mb || 0), 0).toFixed(1));
  const items = rawTasks
    .filter(x => Number(x.proc.mem_mb || 0) >= minDisplayMb)
    .map(({ proc, underLs }) => {
      const meta = classifySessionTask(proc.args);
      return {
        pid: proc.pid,
        ppid: proc.ppid,
        name: meta.name,
        category: meta.category,
        icon: meta.icon,
        mem_mb: proc.mem_mb,
        cmprs_mb: proc.cmprs_mb || 0,
        rss_mb: proc.rss_mb || 0,
        etime: proc.etime,
        age_sec: proc.age_sec || 0,
        stoppable: Boolean(underLs)
      };
    })
    .sort((a, b) => b.mem_mb - a.mem_mb);

  const maxMb = Number(items.reduce((m, it) => Math.max(m, Number(it.mem_mb || 0)), 0).toFixed(1));
  return {
    total_count: rawTasks.length,
    count: items.length,
    total_mb: totalMb,
    max_mb: maxMb,
    items: items.slice(0, 20),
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

  const taskTotal = Number(snap.session_tasks?.total_mb || 0);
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
  currentPid = process.pid
} = {}) {
  const isMac = process.platform === 'darwin';
  const [psOut, topOut, swapOut] = await Promise.all([
    execSafe('ps', ['-axo', 'pid=,ppid=,rss=,etime=,args='], 8000),
    isMac ? execSafe('top', ['-l', '1', '-stats', 'pid,mem,cmprs'], 10000) : Promise.resolve(''),
    isMac ? execSafe('sysctl', ['-n', 'vm.swapusage'], 5000) : Promise.resolve('')
  ]);

  const procs = parsePsOutput(psOut);
  const topMap = parseTopMemOutput(topOut);
  const swap = parseSwapUsageOutput(swapOut);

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
      return {
        pid: p.pid,
        ppid: p.ppid,
        name,
        label: humanizeSidecarName(name),
        cwd,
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

  const sessionTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid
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
  const agTotalMb = Number((agCoreMb + sessionTasks.total_mb).toFixed(1));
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
      total_mb: sessionTasks.total_mb,
      max_mb: sessionTasks.max_mb,
      items: sessionTasks.items
    },
    rpc_listconv_rpm: rpcRpm,
    active_conversations_15m: activeConvs.length,
    hooks_health: hooksHealth,
    launcher_guard: launcherGuard
  };

  const health = evaluateHealth(baseSnap, memCfg, selfMemWarnMb);
  return { ...baseSnap, ...health, _rawProcs: procs };
}

import { basename } from 'node:path';
import type {
  ListeningPort,
  ServiceCategoryGroup,
  ServiceGroupDef,
  ServiceGroupKey,
  SessionTaskItem
} from '../../types/memory.ts';

const SERVICE_GROUP_DEFS: Record<ServiceGroupKey, ServiceGroupDef> = {
  web: { key: 'web', label: '开发与接口服务', short_label: '开发服务', order: 1 },
  data: { key: 'data', label: '数据与容器服务', short_label: '数据服务', order: 2 },
  build: { key: 'build', label: '编译与测试任务', short_label: '编译测试', order: 3 },
  ai: { key: 'ai', label: 'AI 模型与浏览器', short_label: 'AI / 浏览器', order: 4 },
  bg: { key: 'bg', label: '后台与终端任务', short_label: '后台任务', order: 5 }
};

export function resolveServiceGroupMeta(category = '', ports: ListeningPort[] = []): ServiceGroupDef {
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

export function groupItemsByServiceCategory(items: SessionTaskItem[] = []): ServiceCategoryGroup[] {
  const catMap = new Map<ServiceGroupKey, ServiceCategoryGroup>();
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
    const c = catMap.get(meta.key)!;
    c.items.push(item);
    c.count += 1;
    c.port_count += (item.ports && item.ports.length) || 0;
    c.total_mb = Number((c.total_mb + Number(item.mem_mb || 0)).toFixed(1));
  }
  return [...catMap.values()].sort((a, b) => (a.order - b.order) || (b.port_count - a.port_count) || (b.total_mb - a.total_mb));
}

export function extractProjectHint(args: string, cwd = ''): string {
  const m = /[\\/]([^\\/\s]+)[\\/]node_modules\b/i.exec(String(args || ''));
  if (m && m[1] && !/^\.|@/.test(m[1])) return m[1];
  const cleanCwd = String(cwd || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (cleanCwd && cleanCwd !== '/' && !/^(?:\/(?:Users|home|tmp|var|private\/tmp)|[A-Za-z]:(?:\/Users)?)$/i.test(cleanCwd)) {
    const base = cleanCwd.split('/').pop() || basename(cleanCwd);
    if (base && !base.startsWith('.')) return base;
  }
  return '';
}

export interface TaskClassification {
  name: string;
  category: string;
  icon: string;
  runtime: string;
  runtime_label: string;
  summary: string;
}

export function classifySessionTask(args = '', cwd = '', ports: ListeningPort[] = []): TaskClassification {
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
    const hint = /([^/\s]+\.(?:ts|tsx|js|mjs))\b/i.exec(s)?.[1] || proj;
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
    const hint = /([^/\s]+\.(?:mjs|cjs|js|ts))\b/i.exec(s)?.[1] || proj;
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

export function isPureShellWrapper(args = ''): boolean {
  const first = basename((String(args || '').trim().split(/\s+/)[0] || '').replace(/^[(-]+|[)]+$/g, '')).toLowerCase();
  return /^(?:sh|zsh|bash|fish|env)$/.test(first);
}

export function classifySidecarName(cwd: string, pid: number): string {
  const s = String(cwd || '');
  if (!s) return `sidecar-${pid}`;
  if (s.includes('agy-keel')) return 'agy-keel';
  if (s.includes('agy-memory-guard')) return 'agy-memory-guard';
  if (s.includes('agy-session-spotlight')) return 'agy-session-spotlight';
  if (s.includes('agy-powertools')) return 'agy-powertools/inspector';
  if (s.includes('swarm_board')) return 'swarm/swarm_board';
  return basename(s) || `sidecar-${pid}`;
}

export function humanizeSidecarName(name: string): string {
  const n = String(name || '');
  if (n === 'agy-keel') return 'Keel 微核（本插件）';
  if (n === 'agy-memory-guard') return 'Memory Guard';
  if (n === 'agy-session-spotlight') return 'Session Spotlight';
  if (n === 'agy-powertools/inspector') return 'Powertools 服务';
  if (n === 'swarm/swarm_board') return 'Swarm 协作面板';
  return n;
}

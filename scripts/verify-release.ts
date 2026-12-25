import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeConfig } from '../src/core/config.ts';
import {
  buildClientInjectionBundle,
  buildRemoteClientSlice,
  CLIENT_REMOTE_SLICE_PARTS
} from '../src/modules/workspace/enhancer-manifest.ts';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_TS_LINES = 400;

function toPosixRel(filePath: string): string {
  return relative(ROOT, filePath).replace(/\\/g, '/');
}

interface WalkResult {
  tsFiles: string[];
  jsFiles: string[];
}

function walkRepoFiles(dir: string, out: WalkResult = { tsFiles: [], jsFiles: [] }): WalkResult {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkRepoFiles(full, out);
    else if (entry.isFile()) {
      if (entry.name.endsWith('.ts')) out.tsFiles.push(full);
      else if (/\.(?:mjs|cjs|js)$/.test(entry.name)) out.jsFiles.push(full);
    }
  }
  return out;
}

const errors: string[] = [];

// 1. 校验三处清单版本号一致与 sidecar 入口指向 TS
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version?: string };
const plugin = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8')) as { version?: string };
const sidecar = JSON.parse(readFileSync(join(ROOT, 'sidecars/keel/sidecar.json'), 'utf8')) as {
  args?: string[];
  env?: { AGY_KEEL_VERSION?: string };
};

if (pkg.version !== plugin.version) {
  errors.push(`Version mismatch: package.json (${pkg.version}) !== plugin.json (${plugin.version})`);
}
if (pkg.version !== sidecar.env?.AGY_KEEL_VERSION) {
  errors.push(`Version mismatch: package.json (${pkg.version}) !== sidecar.json (${sidecar.env?.AGY_KEEL_VERSION})`);
}
if (!Array.isArray(sidecar.args) || sidecar.args[sidecar.args.length - 1] !== 'main.ts') {
  errors.push(`sidecars/keel/sidecar.json args must end with "main.ts", got ${JSON.stringify(sidecar.args)}`);
}

// 2. 全仓 100% 纯 TypeScript 红线（0 手写 JS/MJS + 每个 .ts <= 400 行 + 无本地硬编码路径）
const { tsFiles, jsFiles } = walkRepoFiles(ROOT);
if (jsFiles.length > 0) {
  for (const f of jsFiles) {
    errors.push(`Forbidden JS/MJS source file found (pure TypeScript required): ${relative(ROOT, f)}`);
  }
}

const forbiddenPathRe = /\/Users\/[a-zA-Z0-9._-]+\//;
let maxLineCount = 0;
let maxLineFile = '';
for (const file of tsFiles) {
  const rel = toPosixRel(file);
  const src = readFileSync(file, 'utf8');
  const lines = src.split('\n').length;
  if (lines > maxLineCount) {
    maxLineCount = lines;
    maxLineFile = rel;
  }
  if (lines > MAX_TS_LINES) {
    errors.push(`File exceeds ${MAX_TS_LINES}-line limit: ${rel} (${lines} lines)`);
  }
  if (!rel.startsWith('test/') && !rel.startsWith('scripts/') && forbiddenPathRe.test(src)) {
    errors.push(`Hardcoded local user path detected in ${rel}`);
  }
}

// 3. 客户端核心微壳体积红线（<= 25 KB）、全包红线（<= 160 KB）与唯一 MutationObserver 门禁
const clientFiles = tsFiles.filter(f => toPosixRel(f).startsWith('src/client/'));
let observerCount = 0;
for (const file of clientFiles) {
  const rel = toPosixRel(file);
  const src = readFileSync(file, 'utf8');
  const matches = src.match(/new\s+MutationObserver\b/g);
  if (matches) observerCount += matches.length;
  if (/border-left\s*:/i.test(src)) {
    errors.push(`Satin no-left-accent-bar violation in ${rel}`);
  }
}
if (observerCount !== 1) {
  errors.push(`Expected exactly 1 MutationObserver across src/client, found ${observerCount}`);
}

const fullCfg = normalizeConfig({
  modules: {
    memoryGuard: true,
    spotlight: true,
    telemetry: true,
    composerIndicators: true,
    workspaceUx: true,
    i18n: true
  },
  language: 'zh-CN'
});
const fullBundle = buildClientInjectionBundle({
  config: fullCfg,
  sidecarBaseUrl: 'http://127.0.0.1:4000',
  authToken: 'verify-tok'
});
if (fullBundle.shellBytes > 25 * 1024) {
  errors.push(`Client shell exceeds 25 KB budget: ${fullBundle.shellBytes} bytes`);
}
if (fullBundle.totalBytes > 160 * 1024) {
  errors.push(`Client full bundle exceeds 160 KB budget: ${fullBundle.totalBytes} bytes`);
}
try {
  new Function(fullBundle.code);
} catch (err) {
  errors.push(`Generated client bundle syntax error: ${err instanceof Error ? err.message : String(err)}`);
}

let remoteCount = 0;
let remoteTotalBytes = 0;
for (const name of Object.keys(CLIENT_REMOTE_SLICE_PARTS)) {
  const slice = buildRemoteClientSlice(name);
  if (!slice) { errors.push(`Failed to compile remote slice: ${name}`); continue; }
  remoteCount++;
  remoteTotalBytes += slice.bytes;
  if (slice.bytes > 32 * 1024) {
    errors.push(`Remote slice "${name}" exceeds 32 KB budget: ${slice.bytes} bytes`);
  }
  try {
    new Function(slice.code);
  } catch (err) {
    errors.push(`Remote slice "${name}" syntax error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// 4. UI 样式无左侧厚竖条校验 + 进程页禁止捕获阶段截断点击校验
const uiFiles = tsFiles.filter(f => toPosixRel(f).startsWith('src/ui/'));
for (const file of uiFiles) {
  const rel = toPosixRel(file);
  const src = readFileSync(file, 'utf8');
  if (/border-left\s*:\s*[2-9]px/i.test(src)) {
    errors.push(`Satin no-left-accent-bar violation in ${rel}`);
  }
  if (rel.startsWith('src/ui/aux-panel/') && /addEventListener\(\s*["']click["'][^)]*,\s*true\s*\)/.test(src)) {
    errors.push(`Forbidden capture-phase click blocker found in ${rel}`);
  }
}

// 5. 必选文件存在性校验
const requiredFiles = [
  'LICENSE',
  'README.md',
  'README_ZH.md',
  'hooks.json',
  'tsconfig.json',
  'assets/logo.svg',
  'install.sh',
  'uninstall.sh',
  'install.ps1',
  'uninstall.ps1',
  'skills/keel/SKILL.md',
  'sidecars/keel/main.ts'
];
for (const req of requiredFiles) {
  if (!existsSync(join(ROOT, req))) errors.push(`Missing required file: ${req}`);
}

if (errors.length > 0) {
  console.error('[verify] FAILED:\n' + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(
  `[verify] OK · v${pkg.version} · ${tsFiles.length} TS files (max ${maxLineCount}L in ${maxLineFile}) · shell=${fullBundle.shellBytes}B · inline=${fullBundle.totalBytes}B · remote=${remoteCount} (${remoteTotalBytes}B) · observers=${observerCount}`
);

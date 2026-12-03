import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function walkCodeFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkCodeFiles(full, out);
    else if (entry.isFile() && /\.(?:mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const errors = [];

// 1. 校验三处清单版本号一致
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const plugin = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8'));
const sidecar = JSON.parse(readFileSync(join(ROOT, 'sidecars/keel/sidecar.json'), 'utf8'));

if (pkg.version !== plugin.version) {
  errors.push(`Version mismatch: package.json (${pkg.version}) !== plugin.json (${plugin.version})`);
}
if (pkg.version !== sidecar.env?.AGY_KEEL_VERSION) {
  errors.push(`Version mismatch: package.json (${pkg.version}) !== sidecar.json (${sidecar.env?.AGY_KEEL_VERSION})`);
}

// 2. 校验所有 JS/MJS 语法与无硬编码本地用户路径
const files = walkCodeFiles(ROOT);
const forbiddenPathRe = /\/Users\/[a-zA-Z0-9._-]+\//;
for (const file of files) {
  const rel = relative(ROOT, file);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`Syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
  }
  const src = readFileSync(file, 'utf8');
  if (!rel.startsWith('test/') && !rel.startsWith('scripts/') && forbiddenPathRe.test(src)) {
    errors.push(`Hardcoded local user path detected in ${rel}`);
  }
}

// 3. 客户端核心微壳体积红线门禁（<= 25 KB）与唯一 MutationObserver 门禁
const shellPath = join(ROOT, 'lib/client/keel-shell.js');
const shellBytes = statSync(shellPath).size;
if (shellBytes > 25 * 1024) {
  errors.push(`Client shell exceeds 25 KB budget: ${shellBytes} bytes`);
}
const clientFiles = readdirSync(join(ROOT, 'lib/client')).filter(f => f.endsWith('.js'));
let observerCount = 0;
for (const f of clientFiles) {
  const src = readFileSync(join(ROOT, 'lib/client', f), 'utf8');
  const matches = src.match(/new\s+MutationObserver\b/g);
  if (matches) observerCount += matches.length;
  if (/border-left\s*:/i.test(src)) {
    errors.push(`Satin no-left-accent-bar violation in lib/client/${f}`);
  }
}
if (observerCount !== 1) {
  errors.push(`Expected exactly 1 MutationObserver across client bundle, found ${observerCount}`);
}

// 4. UI 样式无 AI 病左侧竖条校验
for (const f of ['lib/ui/foundation.mjs', 'lib/ui/aux-panel.mjs', 'lib/ui/settings-view.mjs']) {
  const src = readFileSync(join(ROOT, f), 'utf8');
  if (/border-left\s*:\s*[2-9]px/i.test(src)) {
    errors.push(`Satin no-left-accent-bar violation in ${f}`);
  }
}

// 5. 必选文件存在性校验
for (const req of ['LICENSE', 'README.md', 'README_ZH.md', 'assets/logo.svg', 'install.sh', 'uninstall.sh', 'skills/keel/SKILL.md']) {
  if (!existsSync(join(ROOT, req))) errors.push(`Missing required file: ${req}`);
}

if (errors.length > 0) {
  console.error('[verify] FAILED:\n' + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(`[verify] OK · v${pkg.version} · ${files.length} JS/MJS files · shell=${shellBytes}B · observers=${observerCount}`);

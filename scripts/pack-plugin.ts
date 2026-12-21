import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
const version = pkg.version;
const tag = `v${version}`;
const distDir = join(ROOT, 'dist');
const stageName = `agy-keel-${tag}`;
const stageDir = join(distDir, stageName);

rmSync(distDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

const INCLUDE = [
  'LICENSE',
  'README.md',
  'README_ZH.md',
  'package.json',
  'plugin.json',
  'hooks.json',
  'tsconfig.json',
  'install.sh',
  'uninstall.sh',
  'install.ps1',
  'uninstall.ps1',
  'assets',
  'src',
  'sidecars',
  'skills'
];

for (const item of INCLUDE) {
  cpSync(join(ROOT, item), join(stageDir, item), { recursive: true });
}

const tarName = `${stageName}.tar.gz`;
const zipName = `${stageName}.zip`;
const tarPath = join(distDir, tarName);
const zipPath = join(distDir, zipName);

execFileSync('tar', ['-czf', tarName, stageName], { cwd: distDir, windowsHide: true });
if (process.platform === 'win32') {
  const psCmd = `Compress-Archive -Path '${stageName.replace(/'/g, "''")}' -DestinationPath '${zipName.replace(/'/g, "''")}' -Force`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
    cwd: distDir,
    windowsHide: true
  });
} else {
  execFileSync('zip', ['-rq', zipPath, stageName], { cwd: distDir });
}
rmSync(stageDir, { recursive: true, force: true });

function sha256(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

const sums = [
  `${sha256(tarPath)}  ${tarName}`,
  `${sha256(zipPath)}  ${zipName}`
].join('\n') + '\n';
writeFileSync(join(distDir, 'SHA256SUMS.txt'), sums);

console.log(`[pack] Built ${tarName}, ${zipName}, SHA256SUMS.txt`);

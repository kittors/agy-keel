import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEEL_DIRECT_APP_PATH } from './paths.mjs';

export function inspectDirectCdpLauncher(appPath = KEEL_DIRECT_APP_PATH) {
  return {
    supported: process.platform === 'darwin',
    installed: process.platform === 'darwin' && existsSync(join(appPath, 'Contents', 'MacOS', 'launch')),
    appPath
  };
}

/**
 * 在 ~/Applications 生成免改动原版签名的 Antigravity (Keel).app 直启图标（P37）
 * 双击即自动带 --remote-debugging-port=0 启动 Antigravity，且附带 GOMEMLIMIT/GOGC 保护
 */
export function createDirectCdpLauncher({
  appPath = KEEL_DIRECT_APP_PATH,
  gomemlimit = '3072MiB',
  gogc = '50'
} = {}) {
  if (process.platform !== 'darwin') {
    return { ok: false, reason: 'macos_only' };
  }
  const contentsDir = join(appPath, 'Contents');
  const macosDir = join(contentsDir, 'MacOS');
  mkdirSync(macosDir, { recursive: true, mode: 0o755 });

  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIdentifier</key>
  <string>com.kittors.agy-keel.launcher</string>
  <key>CFBundleName</key>
  <string>Antigravity (Keel)</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;

  const script = `#!/bin/sh
export GOMEMLIMIT="${gomemlimit}"
export GOGC="${gogc}"
exec open -a "/Applications/Antigravity.app" --args --remote-debugging-port=0 "$@"
`;

  writeFileSync(join(contentsDir, 'Info.plist'), infoPlist, { mode: 0o644 });
  const binPath = join(macosDir, 'launch');
  writeFileSync(binPath, script, { mode: 0o755 });
  chmodSync(binPath, 0o755);

  return { ok: true, appPath };
}

export function removeDirectCdpLauncher(appPath = KEEL_DIRECT_APP_PATH) {
  if (existsSync(appPath)) {
    rmSync(appPath, { recursive: true, force: true });
  }
  return { ok: true, appPath };
}

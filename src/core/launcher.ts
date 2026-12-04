import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEEL_DIRECT_APP_PATH } from './paths.ts';

const HOST_APP_ICON_PATH = '/Applications/Antigravity.app/Contents/Resources/icon.icns';

export function inspectDirectCdpLauncher(appPath = KEEL_DIRECT_APP_PATH) {
  return {
    supported: process.platform === 'darwin',
    installed: process.platform === 'darwin' && existsSync(join(appPath, 'Contents', 'MacOS', 'launch')),
    appPath
  };
}

export function createDirectCdpLauncher({
  appPath = KEEL_DIRECT_APP_PATH,
  gomemlimit = '3072MiB',
  gogc = '50'
}: { appPath?: string; gomemlimit?: string; gogc?: string } = {}) {
  if (process.platform !== 'darwin') {
    return { ok: false, reason: 'macos_only' };
  }
  const contentsDir = join(appPath, 'Contents');
  const macosDir = join(contentsDir, 'MacOS');
  const resourcesDir = join(contentsDir, 'Resources');
  mkdirSync(macosDir, { recursive: true, mode: 0o755 });
  mkdirSync(resourcesDir, { recursive: true, mode: 0o755 });
  let hasIcon = false;
  try {
    if (existsSync(HOST_APP_ICON_PATH)) {
      copyFileSync(HOST_APP_ICON_PATH, join(resourcesDir, 'icon.icns'));
      hasIcon = true;
    }
  } catch {}

  const iconEntry = hasIcon ? '  <key>CFBundleIconFile</key>\n  <string>icon.icns</string>\n' : '';
  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>launch</string>
${iconEntry}  <key>CFBundleIdentifier</key>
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
unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_PATH NODE_USE_ENV_PROXY
export GOMEMLIMIT="${gomemlimit}"
export GOGC="${gogc}"
exec /usr/bin/open -a "/Applications/Antigravity.app" --env "GOMEMLIMIT=${gomemlimit}" --env "GOGC=${gogc}" --args --remote-debugging-port=0 "$@"
`;

  writeFileSync(join(contentsDir, 'Info.plist'), infoPlist, { mode: 0o644 });
  const binPath = join(macosDir, 'launch');
  writeFileSync(binPath, script, { mode: 0o755 });
  chmodSync(binPath, 0o755);

  return { ok: true, appPath };
}

export function removeDirectCdpLauncher(appPath = KEEL_DIRECT_APP_PATH) {
  if (existsSync(appPath)) rmSync(appPath, { recursive: true, force: true });
  return { ok: true, appPath };
}

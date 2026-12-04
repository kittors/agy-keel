import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCliMain, startKeelMicrokernel, watchParentExit } from '../../src/server/main.ts';

export { startKeelMicrokernel, watchParentExit };

const isEntrypoint = (() => {
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url));
    const argPath = realpathSync(resolve(process.argv[1] || ''));
    return process.platform === 'win32'
      ? selfPath.toLowerCase() === argPath.toLowerCase()
      : selfPath === argPath;
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  runCliMain();
}

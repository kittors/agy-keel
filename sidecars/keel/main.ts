import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCliMain, startKeelMicrokernel, watchParentExit } from '../../src/server/main.ts';

export { startKeelMicrokernel, watchParentExit };

const isEntrypoint = (() => {
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1] || ''));
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  runCliMain();
}

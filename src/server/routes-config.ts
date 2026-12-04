import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportConfigBundle, parseImportedConfigBundle } from '../core/config.ts';
import {
  createDirectCdpLauncher,
  inspectDirectCdpLauncher,
  removeDirectCdpLauncher
} from '../core/launcher.ts';
import { PASTE_ATTACHMENT_DIR } from '../core/paths.ts';
import { buildRemoteClientSlice } from '../modules/workspace/enhancer-manifest.ts';
import { readJsonBody, readRawBody, sendHtml, sendJson } from './http-utils.ts';
import type { RouteContext } from './types.ts';

export async function handleConfigAndSystemRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, url, version, authToken, configStore, registry, cdpHub, updateChecker } = ctx;
  const method = req.method || 'GET';

  if (method === 'GET' && url.pathname === '/') {
    if (url.searchParams.get('view') === 'settings') {
      const { renderSettingsViewHtml } = await import('../ui/settings/index.ts');
      sendHtml(res, renderSettingsViewHtml({ authToken, version, embedded: true }));
      return true;
    }
    const tab = url.searchParams.get('tab') || 'usage';
    const { renderAuxPanelHtml } = await import('../ui/aux-panel/index.ts');
    sendHtml(res, renderAuxPanelHtml({ authToken, version, initialTab: tab }));
    return true;
  }

  if (method === 'GET' && url.pathname === '/settings') {
    const embedded = url.searchParams.get('embedded') === '1';
    const { renderSettingsViewHtml } = await import('../ui/settings/index.ts');
    sendHtml(res, renderSettingsViewHtml({ authToken, version, embedded }));
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/client/slice') {
    const name = String(url.searchParams.get('name') || '').trim();
    const slice = name ? buildRemoteClientSlice(name) : null;
    if (!slice) {
      sendJson(res, 404, { ok: false, error: 'Unknown slice' });
      return true;
    }
    sendJson(res, 200, { ok: true, name: slice.name, hash: slice.hash, bytes: slice.bytes, code: slice.code });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/state') {
    const memMod = ctx.getMemoryGuard();
    const spMod = ctx.getSpotlight();
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const memorySnap = memMod
      ? (forceRefresh ? await memMod.refresh().catch(() => memMod.getSnapshot()) : memMod.getSnapshot())
      : null;
    sendJson(res, 200, {
      version,
      config: configStore.get(),
      modules: registry.stats(),
      cdp: cdpHub.getStatus(),
      memory: memorySnap,
      history: memMod?.getHistory() || [],
      spotlight: spMod?.getSnapshot() || null
    });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config') {
    const patch = await readJsonBody(req);
    const config = configStore.update(patch);
    await registry.reconcile(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/config/export') {
    sendJson(res, 200, exportConfigBundle(configStore.get(), version));
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config/import') {
    const raw = await readRawBody(req, 131072);
    const imported = parseImportedConfigBundle(raw);
    const config = configStore.save(imported);
    await registry.reconcile(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/config/reset') {
    const config = configStore.reset();
    await registry.reconcile(config);
    cdpHub.syncClientBundle(false).catch(() => {});
    sendJson(res, 200, { ok: true, config, modules: registry.stats() });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/launcher') {
    sendJson(res, 200, inspectDirectCdpLauncher());
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/launcher') {
    const body = await readJsonBody(req);
    const cfg = configStore.get();
    if (body.action === 'remove') removeDirectCdpLauncher();
    else createDirectCdpLauncher({ gomemlimit: cfg.memory.gomemlimit, gogc: cfg.memory.gogc });
    sendJson(res, 200, { ok: true, launcher: inspectDirectCdpLauncher() });
    return true;
  }

  if (method === 'GET' && url.pathname === '/api/updates/check') {
    const force = url.searchParams.get('force') === '1';
    sendJson(res, 200, await updateChecker.check({ force }));
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/open-url') {
    const body = await readJsonBody(req);
    const rawUrl = String(body.url || '').trim();
    if (!/^https?:\/\/[^\s"'<>]{3,512}$/i.test(rawUrl)) {
      sendJson(res, 400, { ok: false, error: '无效的 HTTP/HTTPS 地址' });
      return true;
    }
    const opener = process.platform === 'darwin' ? 'open' : (process.platform === 'win32' ? 'cmd' : 'xdg-open');
    const args = process.platform === 'win32' ? ['/c', 'start', '', rawUrl] : [rawUrl];
    execFile(opener, args, { timeout: 4000 }, () => {});
    sendJson(res, 200, { ok: true, url: rawUrl });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/open-file') {
    const body = await readJsonBody(req);
    const targetPath = String(body.path || '').trim();
    const line = Number.isInteger(Number(body.line)) && Number(body.line) > 0 ? Number(body.line) : null;
    const editor = String(body.editor || 'default');
    if (!targetPath || !existsSync(targetPath)) {
      sendJson(res, 404, { ok: false, error: '文件不存在' });
      return true;
    }
    const safeTarget = line ? `${targetPath}:${line}` : targetPath;
    const [cmd, cmdArgs]: [string, string[]] = editor === 'code'
      ? ['code', ['-g', safeTarget]]
      : editor === 'cursor'
        ? ['cursor', ['-g', safeTarget]]
        : editor === 'finder'
          ? ['open', ['-R', targetPath]]
          : ['open', [targetPath]];
    execFile(cmd, cmdArgs, { timeout: 4000 }, () => {});
    sendJson(res, 200, { ok: true, path: targetPath, editor });
    return true;
  }

  if (method === 'POST' && url.pathname === '/api/paste-attachment') {
    const body = await readJsonBody(req, 4 * 1024 * 1024);
    const content = String(body.content || '');
    if (!content) {
      sendJson(res, 400, { ok: false, error: 'Empty content' });
      return true;
    }
    mkdirSync(PASTE_ATTACHMENT_DIR, { recursive: true, mode: 0o700 });
    const filePath = join(PASTE_ATTACHMENT_DIR, `paste-${Date.now()}-${randomUUID().slice(0, 8)}.txt`);
    writeFileSync(filePath, content, { mode: 0o600 });
    sendJson(res, 200, { ok: true, path: filePath, bytes: Buffer.byteLength(content, 'utf8') });
    return true;
  }

  return false;
}

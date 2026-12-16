import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { CUSTOM_CSS_PATH, PLUGIN_ROOT } from '../../core/paths.ts';
import { shouldEnableZhI18n } from '../../core/config-defaults.ts';
import type { KeelConfig } from '../../types/config.ts';
import type { MemorySnapshot } from '../../types/memory.ts';
import { loadMergedZhDict } from './i18n-zh.ts';

export const CLIENT_SRC_DIR = join(PLUGIN_ROOT, 'src', 'client');

export const CLIENT_SHELL_PARTS = ['shell/styles.ts', 'shell/drawer.ts', 'shell/core.ts'] as const;

export const CLIENT_INLINE_SLICE_PARTS: Record<string, readonly string[]> = {
  spotlight: [
    'spotlight/styles.ts',
    'spotlight/state.ts',
    'spotlight/utils.ts',
    'spotlight/host-store.ts',
    'spotlight/sidebar-dom.ts',
    'spotlight/row-sync.ts',
    'spotlight/hover-card.ts',
    'spotlight/index.ts'
  ],
  composer: ['composer/styles.ts', 'composer/popovers.ts', 'composer/index.ts'],
  i18n: ['i18n/index.ts']
};

export const CLIENT_REMOTE_SLICE_PARTS: Record<string, readonly string[]> = {
  'spotlight-dock': ['spotlight/dock-styles.ts', 'spotlight/dock-item.ts', 'spotlight/dock.ts'],
  'spotlight-filter': ['spotlight/filter-styles.ts', 'spotlight/filter-data.ts', 'spotlight/filter-render.ts', 'spotlight/filter-bar.ts'],
  ux: ['ux/index.ts'],
  'ux-file-menu': ['ux/file-menu.ts'],
  'ux-input': ['ux/image-compress.ts', 'ux/input-helpers.ts'],
  'ux-folder-drop': ['ux/folder-drop.ts'],
  'ux-session-actions': ['ux/session-actions.ts'],
  'ux-auto-approve': ['ux/auto-approve.ts'],
  'ux-translate': ['ux/thinking-translate.ts'],
  'ux-btw': ['ux/btw-sidechat.ts'],
  'ux-overview-progress': ['ux/overview-progress-css.ts', 'ux/overview-progress-render.ts', 'ux/overview-progress.ts'],
  'ux-sidebar-quota': ['ux/sidebar-quota-css.ts', 'ux/sidebar-quota-data.ts', 'ux/sidebar-quota-popover.ts', 'ux/sidebar-quota.ts'],
  'i18n-settings': ['i18n/dict-settings.ts'],
  'i18n-ext': ['i18n/dict-ext.ts', 'i18n/rules-ext.ts']
};

export const CLIENT_SLICE_PARTS: Record<string, readonly string[]> = {
  ...CLIENT_INLINE_SLICE_PARTS,
  ...CLIENT_REMOTE_SLICE_PARTS
};

const compiledCache = new Map<string, string>();
const hashOnlyCache = new Map<string, string>();
let compiledEvictTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleCompiledEvict(): void {
  if (compiledEvictTimer) clearTimeout(compiledEvictTimer);
  compiledEvictTimer = setTimeout(() => {
    compiledEvictTimer = null;
    compiledCache.clear();
  }, 90_000);
  compiledEvictTimer.unref?.();
}

export function compactClientSource(src: string): string {
  const lines = String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map(line => {
      const t = line.trim();
      if (!t || t.startsWith('//')) return '';
      if (
        /^(?:(?:--)?[a-z-]+\s*:\s*[^`]+;|\.[a-z0-9_-]+.*[\{\}]|\[data-.*[\{\}]|#[a-z0-9_-]+.*[\{\}]|html\.dark.*[\{\}]|@media\b.*[\{\}]|@keyframes\b.*[\{\}])$/i.test(t)
        && !/\b(?:function|return|const|let|var|if|for|while|new|await|async)\b/.test(t)
        && !/=>/.test(t)
      ) {
        return t
          .replace(/([a-z0-9_-])\s*:\s+/gi, '$1:')
          .replace(/\s*,\s*/g, ',')
          .replace(/\s*\{\s*/g, '{')
          .replace(/\s*\}\s*/g, '}')
          .replace(/\s*;\s*/g, ';')
          .replace(/\s*!important/g, '!important')
          .replace(/\s+/g, ' ');
      }
      return t;
    })
    .filter(Boolean);
  const out: string[] = [];
  for (const line of lines) {
    const isCssDecl = /^(?:--)?[a-z-]+:[^`]+;$/.test(line) && !/\b(?:return|const|let|var|case|default)\b/.test(line);
    const prev = out.length > 0 ? out[out.length - 1] : '';
    const prevIsCss = (/^[.\[#@]|^html\.dark/.test(prev) && prev.endsWith('{'))
      || (/^(?:--)?[a-z-]+:[^`]+;$/.test(prev) && !/\b(?:return|const|let|var|case|default)\b/.test(prev));
    if ((isCssDecl || line === '}') && prevIsCss) out[out.length - 1] += line;
    else if (/^(?:[.\[#@]|html\.dark)[^{`]+,$/.test(prev) && /^(?:[.\[#a-z*]|html\.dark)/i.test(line)) out[out.length - 1] += line;
    else out.push(line);
  }
  return out.join('\n');
}

function tightenCodeSegment(seg: string): string {
  return seg
    .replace(/[ \t]+/g, ' ')
    .replace(/ ([.,;)\]}])/g, '$1')
    .replace(/([(\[{,;]) /g, '$1')
    .replace(/ (===|!==|==|!=|<=|>=|=>|&&|\|\||\?\?|\+=|-=|=) /g, '$1')
    .replace(/ \{/g, '{')
    .replace(/\} /g, '}')
    .replace(/ \n/g, '\n')
    .replace(/\n /g, '\n');
}

function collapseStripWhitespace(code: string): string {
  let out = '';
  let buf = '';
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;

  const flush = (): void => {
    if (!buf) return;
    out += tightenCodeSegment(buf);
    buf = '';
  };

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (inSingle || inDouble || inTemplate) {
      out += ch;
      if (ch === '\\') escaped = true;
      else if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === '`') inTemplate = false;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      flush();
      if (ch === "'") inSingle = true;
      else if (ch === '"') inDouble = true;
      else inTemplate = true;
      out += ch;
      continue;
    }
    buf += ch;
  }
  flush();
  return out;
}

export function transpileClientPart(tsSource: string): string {
  const stripped = stripTypeScriptTypes(tsSource, { mode: 'strip' });
  const noMod = stripped
    .replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '')
    .replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, '');
  return collapseStripWhitespace(noMod);
}

export function assembleClientGroup(relPaths: readonly string[], { wrapIife = true, compact = true } = {}): string {
  const cacheKey = `${relPaths.join('|')}::${wrapIife ? 1 : 0}::${compact ? 1 : 0}`;
  const hit = compiledCache.get(cacheKey);
  if (hit !== undefined) return hit;

  const parts: string[] = [];
  for (const rel of relPaths) {
    const full = join(CLIENT_SRC_DIR, rel);
    if (!existsSync(full)) continue;
    const raw = readFileSync(full, 'utf8');
    parts.push(transpileClientPart(raw));
  }
  const combined = parts.join('\n');
  const wrapped = wrapIife ? `(function () {\n${combined}\n})();` : combined;
  const result = compact ? compactClientSource(wrapped) : wrapped;
  compiledCache.set(cacheKey, result);
  scheduleCompiledEvict();
  return result;
}

export function buildRemoteClientSlice(name: string): { name: string; hash: string; code: string; bytes: number } | null {
  const parts = CLIENT_REMOTE_SLICE_PARTS[name];
  if (!parts || parts.length === 0) return null;
  const code = assembleClientGroup(parts, { wrapIife: true, compact: true });
  const hash = createHash('sha256').update(name).update(code).digest('hex').slice(0, 12);
  return { name, hash, code, bytes: Buffer.byteLength(code, 'utf8') };
}

export function clearClientBundleCache(): void {
  if (compiledEvictTimer) { clearTimeout(compiledEvictTimer); compiledEvictTimer = null; }
  compiledCache.clear();
  hashOnlyCache.clear();
}

function readCustomCssIfEnabled(cfg: KeelConfig | undefined): string {
  if (!cfg?.ux?.customCssEnabled) return '';
  try {
    if (!existsSync(CUSTOM_CSS_PATH)) return '';
    return readFileSync(CUSTOM_CSS_PATH, 'utf8').slice(0, 64 * 1024);
  } catch {
    return '';
  }
}

export function buildClientInjectionBundle({
  config,
  sidecarBaseUrl,
  pluginBaseUrl = '',
  authToken,
  pluginVersion = '0.1.0',
  spotlightSnapshot = null,
  memorySnapshot = null,
  quotaSnapshot = null,
  lazyCode = false
}: {
  config: KeelConfig;
  sidecarBaseUrl: string;
  pluginBaseUrl?: string;
  authToken: string;
  pluginVersion?: string;
  spotlightSnapshot?: unknown;
  memorySnapshot?: MemorySnapshot | null;
  quotaSnapshot?: unknown;
  lazyCode?: boolean;
}) {
  const activeSlices: string[] = [];
  if (config?.modules?.spotlight && config?.spotlight?.syncNativeSidebar !== false) {
    activeSlices.push('spotlight', 'spotlight-filter');
    if (config?.spotlight?.showActiveDock !== false) activeSlices.push('spotlight-dock');
  }
  if (config?.modules?.composerIndicators) activeSlices.push('composer');
  if (config?.modules?.workspaceUx) {
    activeSlices.push('ux');
    if (config?.ux?.fileContextMenu !== false) activeSlices.push('ux-file-menu');
    if (config?.ux?.sshPasteParse !== false || config?.ux?.pasteCollapse || config?.ux?.fileLinkPaste || config?.ux?.imageBatchToPath || config?.ux?.imageCompress) activeSlices.push('ux-input');
    if (config?.ux?.folderDropProject !== false) activeSlices.push('ux-folder-drop');
    if (config?.ux?.responseBranch !== false || config?.ux?.messageEdit !== false) activeSlices.push('ux-session-actions');
    if (config?.ux?.autoApprovePermission) activeSlices.push('ux-auto-approve');
    if (config?.ux?.thinkingTranslate) activeSlices.push('ux-translate');
    if (config?.ux?.btwSideChat !== false) activeSlices.push('ux-btw');
    if (config?.ux?.overviewTaskProgress !== false) activeSlices.push('ux-overview-progress');
  }
  if ((config?.modules?.workspaceUx || config?.modules?.spotlight) && config?.ux?.sidebarQuotaRing !== false) {
    activeSlices.push('ux-sidebar-quota');
  }
  if (shouldEnableZhI18n(config)) {
    activeSlices.push('i18n', 'i18n-settings', 'i18n-ext');
  }

  const inlineSlices = activeSlices.filter(s => s in CLIENT_INLINE_SLICE_PARTS);
  const remoteSliceNames = activeSlices.filter(s => s in CLIENT_REMOTE_SLICE_PARTS);
  const customCss = readCustomCssIfEnabled(config);
  const metaKey = `${pluginVersion}|${sidecarBaseUrl}|${authToken}|${inlineSlices.join(',')}|${customCss}`;

  let shellSource = '';
  let sliceSources: string[] = [];
  const loadSources = (): void => {
    if (shellSource) return;
    shellSource = assembleClientGroup(CLIENT_SHELL_PARTS, { wrapIife: true, compact: true });
    sliceSources = inlineSlices.map(s => assembleClientGroup(CLIENT_INLINE_SLICE_PARTS[s], { wrapIife: true, compact: true }));
  };

  let hash = lazyCode ? (hashOnlyCache.get(metaKey) || '') : '';
  if (!hash) {
    loadSources();
    hash = createHash('sha256')
      .update(pluginVersion)
      .update(String(sidecarBaseUrl || ''))
      .update(String(authToken || ''))
      .update(shellSource)
      .update(sliceSources.join('\n'))
      .update(JSON.stringify(inlineSlices))
      .update(customCss)
      .digest('hex')
      .slice(0, 16);
    if (hashOnlyCache.size > 8) hashOnlyCache.clear();
    hashOnlyCache.set(metaKey, hash);
  }

  const remoteSlices = remoteSliceNames.map(name => {
    const built = buildRemoteClientSlice(name)!;
    return {
      name,
      hash: `${pluginVersion}:${built.hash}`,
      getCode: () => buildRemoteClientSlice(name)?.code || ''
    };
  });

  const statePatch = {
    config,
    spotlight: spotlightSnapshot,
    quota: quotaSnapshot,
    memory: memorySnapshot ? {
      status: memorySnapshot.status,
      ag_total_mb: memorySnapshot.ag_total_mb,
      self_mem_mb: memorySnapshot.self_mem_mb
    } : null
  };

  const buildCode = (): string => {
    loadSources();
    const dict = inlineSlices.includes('i18n') ? loadMergedZhDict() : null;
    const bootstrapConfig = {
      version: pluginVersion,
      baseUrl: sidecarBaseUrl,
      pluginBaseUrl: pluginBaseUrl || sidecarBaseUrl,
      token: authToken,
      activeSlices,
      config,
      customCss,
      i18nDict: dict,
      hash
    };
    return `(function(){\nconst __BOOT__=${JSON.stringify(bootstrapConfig)};\nconst __INITIAL_STATE__=${JSON.stringify(statePatch)};\n${shellSource}\n${sliceSources.join('\n')}\nwindow.__AGY_KEEL__?.boot?.(__BOOT__,__INITIAL_STATE__);\n})();`;
  };

  const code = lazyCode ? '' : buildCode();

  return {
    hash,
    activeSlices,
    inlineSlices,
    remoteSlices,
    shellBytes: lazyCode ? 0 : Buffer.byteLength(shellSource, 'utf8'),
    totalBytes: lazyCode ? 0 : Buffer.byteLength(code, 'utf8'),
    statePatch,
    code,
    getCode: buildCode
  };
}

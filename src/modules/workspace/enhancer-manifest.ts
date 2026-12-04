import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { CUSTOM_CSS_PATH, PLUGIN_ROOT } from '../../core/paths.ts';
import type { KeelConfig } from '../../types/config.ts';
import type { MemorySnapshot } from '../../types/memory.ts';
import { loadMergedZhDict } from './i18n-zh.ts';

export const CLIENT_SRC_DIR = join(PLUGIN_ROOT, 'src', 'client');

export const CLIENT_SHELL_PARTS = ['shell/styles.ts', 'shell/drawer.ts', 'shell/core.ts'] as const;

export const CLIENT_SLICE_PARTS: Record<string, readonly string[]> = {
  spotlight: [
    'spotlight/styles.ts',
    'spotlight/state.ts',
    'spotlight/utils.ts',
    'spotlight/sidebar-dom.ts',
    'spotlight/row-sync.ts',
    'spotlight/dock.ts',
    'spotlight/hover-card.ts',
    'spotlight/index.ts'
  ],
  composer: ['composer/styles.ts', 'composer/popovers.ts', 'composer/index.ts'],
  ux: ['ux/index.ts'],
  i18n: ['i18n/index.ts']
};

const compiledCache = new Map<string, string>();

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
  return result;
}

export function clearClientBundleCache(): void {
  compiledCache.clear();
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
  quotaSnapshot = null
}: {
  config: KeelConfig;
  sidecarBaseUrl: string;
  pluginBaseUrl?: string;
  authToken: string;
  pluginVersion?: string;
  spotlightSnapshot?: unknown;
  memorySnapshot?: MemorySnapshot | null;
  quotaSnapshot?: unknown;
}) {
  const shellSource = assembleClientGroup(CLIENT_SHELL_PARTS, { wrapIife: true, compact: true });
  const activeSlices: string[] = [];
  const sliceSources: string[] = [];

  if (config?.modules?.spotlight && config?.spotlight?.syncNativeSidebar !== false) {
    activeSlices.push('spotlight');
    sliceSources.push(assembleClientGroup(CLIENT_SLICE_PARTS.spotlight, { wrapIife: true, compact: true }));
  }
  if (config?.modules?.composerIndicators) {
    activeSlices.push('composer');
    sliceSources.push(assembleClientGroup(CLIENT_SLICE_PARTS.composer, { wrapIife: true, compact: true }));
  }
  if (config?.modules?.workspaceUx) {
    activeSlices.push('ux');
    sliceSources.push(assembleClientGroup(CLIENT_SLICE_PARTS.ux, { wrapIife: true, compact: true }));
  }
  if (config?.modules?.i18n && config?.language !== 'en-US') {
    activeSlices.push('i18n');
    sliceSources.push(assembleClientGroup(CLIENT_SLICE_PARTS.i18n, { wrapIife: true, compact: true }));
  }

  const dict = activeSlices.includes('i18n') ? loadMergedZhDict() : null;
  const customCss = readCustomCssIfEnabled(config);

  const bootstrapConfig = {
    version: pluginVersion,
    baseUrl: sidecarBaseUrl,
    pluginBaseUrl: pluginBaseUrl || sidecarBaseUrl,
    token: authToken,
    activeSlices,
    config,
    customCss,
    i18nDict: dict
  };

  const hash = createHash('sha256')
    .update(pluginVersion)
    .update(String(sidecarBaseUrl || ''))
    .update(String(authToken || ''))
    .update(shellSource)
    .update(sliceSources.join('\n'))
    .update(JSON.stringify(activeSlices))
    .update(customCss)
    .digest('hex')
    .slice(0, 16);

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

  const code = `(function(){
const __BOOT__=${JSON.stringify({ ...bootstrapConfig, hash })};
const __INITIAL_STATE__=${JSON.stringify(statePatch)};
${shellSource}
${sliceSources.join('\n')}
window.__AGY_KEEL__?.boot?.(__BOOT__,__INITIAL_STATE__);
})();`;

  return {
    hash,
    activeSlices,
    shellBytes: Buffer.byteLength(shellSource, 'utf8'),
    totalBytes: Buffer.byteLength(code, 'utf8'),
    statePatch,
    code
  };
}

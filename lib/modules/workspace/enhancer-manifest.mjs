import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CUSTOM_CSS_PATH, PLUGIN_ROOT } from '../../core/paths.mjs';
import { loadMergedZhDict } from './i18n-zh.mjs';

const CLIENT_DIR = join(PLUGIN_ROOT, 'lib', 'client');

function compactClientSource(src) {
  const lines = String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map(line => {
      const t = line.trim();
      if (!t || t.startsWith('//')) return '';
      if (/^(?:(?:--)?[a-z-]+\s*:\s*[^`]+;|\.[a-z0-9_-]+.*[\{\}]|\[data-.*[\{\}]|#[a-z0-9_-]+.*[\{\}]|html\.dark.*[\{\}]|@media\b.*[\{\}]|@keyframes\b.*[\{\}])$/i.test(t) && !/\b(?:function|return|const|let|var|if|for|while|new|await|async)\b/.test(t) && !/=>/.test(t)) {
        return t.replace(/([a-z0-9_-])\s*:\s+/gi, '$1:').replace(/\s*,\s*/g, ',').replace(/\s*\{\s*/g, '{').replace(/\s*\}\s*/g, '}').replace(/\s*;\s*/g, ';').replace(/\s*!important/g, '!important').replace(/\s+/g, ' ');
      }
      return t;
    })
    .filter(Boolean);
  const out = [];
  for (const line of lines) {
    const isCssDecl = /^(?:--)?[a-z-]+:[^`]+;$/.test(line) && !/\b(?:return|const|let|var|case|default)\b/.test(line);
    const prev = out.length > 0 ? out[out.length - 1] : '';
    const prevIsCss = (/^[\.\[#@]|^html\.dark/.test(prev) && prev.endsWith('{')) || (/^(?:--)?[a-z-]+:[^`]+;$/.test(prev) && !/\b(?:return|const|let|var|case|default)\b/.test(prev));
    if ((isCssDecl || line === '}') && prevIsCss) {
      out[out.length - 1] += line;
    } else if (/^(?:[\.\[#@]|html\.dark)[^{`]+,$/.test(prev) && /^(?:[\.\[#a-z*]|html\.dark)/i.test(line)) {
      out[out.length - 1] += line;
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

function readClientFile(name, { compact = false } = {}) {
  const full = join(CLIENT_DIR, name);
  if (!existsSync(full)) return '';
  const raw = readFileSync(full, 'utf8');
  return compact ? compactClientSource(raw) : raw;
}

function readCustomCssIfEnabled(cfg) {
  if (!cfg?.ux?.customCssEnabled) return '';
  try {
    if (!existsSync(CUSTOM_CSS_PATH)) return '';
    return readFileSync(CUSTOM_CSS_PATH, 'utf8').slice(0, 64 * 1024);
  } catch {
    return '';
  }
}

/**
 * 按配置开关动态拼装客户端注入包：
 * - 核心壳 keel-shell.js 严格 < 25 KB，仅维持 1 个统一节流 MutationObserver
 * - 未开启的功能模块 0 字节注入到 Electron Renderer，绝不浪费渲染器堆内存
 */
export function buildClientInjectionBundle({
  config,
  sidecarBaseUrl,
  pluginBaseUrl = '',
  authToken,
  pluginVersion = '0.1.0',
  spotlightSnapshot = null,
  memorySnapshot = null,
  quotaSnapshot = null
}) {
  const shellSource = readClientFile('keel-shell.js');
  const activeSlices = [];
  const sliceSources = [];

  if (config?.modules?.spotlight && config?.spotlight?.syncNativeSidebar !== false) {
    activeSlices.push('spotlight');
    sliceSources.push(readClientFile('slice-spotlight.js', { compact: true }));
  }
  if (config?.modules?.composerIndicators) {
    activeSlices.push('composer');
    sliceSources.push(readClientFile('slice-composer.js', { compact: true }));
  }
  if (config?.modules?.workspaceUx) {
    activeSlices.push('ux');
    sliceSources.push(readClientFile('slice-ux.js', { compact: true }));
  }
  if (config?.modules?.i18n && config?.language !== 'en-US') {
    activeSlices.push('i18n');
    sliceSources.push(readClientFile('slice-i18n.js', { compact: true }));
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
${compactClientSource(shellSource)}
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

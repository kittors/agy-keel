import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { CONFIG_PATH, KEEL_DATA_DIR } from './paths.mjs';

export const CONFIG_SCHEMA_VERSION = 1;
export const CONFIG_EXPORT_FORMAT = 'agy-keel-config';
export const CONFIG_IMPORT_MAX_BYTES = 128 * 1024;

export const SPOTLIGHT_STYLES = Object.freeze(['pill', 'aurora', 'subtle']);
export const LANGUAGES = Object.freeze(['auto', 'zh-CN', 'en-US']);
export const CURRENCIES = Object.freeze(['USD', 'CNY']);
export const TOKEN_UNITS = Object.freeze(['compact', 'zh']);
export const OVERVIEW_RANGES = Object.freeze(['7d', 'today', '24h', '30d', 'all']);
export const INDICATOR_TONES = Object.freeze(['semantic', 'muted']);
export const BUBBLE_PRESETS = Object.freeze(['accent', 'slate', 'ocean', 'sage', 'sand', 'custom']);
export const GOMEMLIMIT_OPTIONS = Object.freeze(['2048MiB', '2560MiB', '3072MiB', '4096MiB']);
export const GOGC_OPTIONS = Object.freeze(['35', '50', '75', '100']);

export const DEFAULT_CONFIG = Object.freeze({
  // 模块级总开关（关闭即零加载、零注入）
  modules: Object.freeze({
    memoryGuard: true,
    spotlight: true,
    telemetry: true,
    composerIndicators: false,
    workspaceUx: true,
    i18n: false
  }),

  // 通用与自我内存红线
  language: 'zh-CN',
  currency: 'USD',
  tokenUnit: 'compact',
  overviewRange: '7d',
  selfMemWarnMb: 120,
  macAutoCdpHint: true,
  titlebarQuickToggle: true,

  // Memory Guard 配置（M1-M8 完整 1:1 参数）
  memory: Object.freeze({
    preset: 'balanced',
    gomemlimit: '3072MiB',
    gogc: '50',
    lsMemWarnMb: 3200,
    lsMemCritMb: 4500,
    taskMemWarnMb: 2500,
    taskMemCritMb: 6000,
    lsFdsWarn: 3000,
    lsFdsCrit: 4500,
    closedSocketsWarn: 30,
    closedSocketsCrit: 80,
    dupDbWarn: 6,
    rpcListConvRpmWarn: 30,
    rendererMemWarnMb: 2400,
    sidecarMemWarnMb: 260,
    swapUsedWarnMb: 8192,
    brainIdleHours: 6,
    brainPngArchiveThreshold: 250,
    cliDbKeepNewest: 20,
    cliDbMinAgeHours: 48,
    spillsMaxAgeHours: 24,
    orphanMinAgeSec: 300,
    sidecarPollIntervalSec: 300,
    notifyCooldownSec: 3600,
    metricsRetentionDays: 7,
    autoArchiveIdleBrainPngs: true,
    autoArchiveStaleCliDbs: true,
    autoCleanupOrphanSidecars: true,
    autoCleanupOldSpills: true,
    autoHealLauncherMemLimit: true,
    enableNotifications: true
  }),

  // Session Spotlight 配置（S1 完整 1:1 参数，默认纯净胶囊零左侧竖条）
  spotlight: Object.freeze({
    highlightStyle: 'pill',
    showActiveDock: true,
    showDockPopover: true,
    showHoverCard: true,
    showHoverDuration: true,
    showElapsedClock: true,
    showCompletedBadge: true,
    syncNativeSidebar: true
  }),

  // 输入框极简指标与轮次统计（P1-P3, P7-P8）
  composer: Object.freeze({
    contextRing: true,
    speedStats: true,
    quotaRing: false,
    indicatorTone: 'semantic',
    compactIcons: false,
    turnTiming: true,
    subagentSummary: true
  }),

  // 工作区体验与外观（P10-P15, P21-P27, P30）
  ux: Object.freeze({
    compactLayout: true,
    taskbarUnreadBadge: true,
    keepTurnOutline: true,
    keepOverviewOpen: true,
    pinOverviewNarrow: false,
    sidebarProjectLimit: 0,
    responseBranch: true,
    messageEdit: true,
    fileContextMenu: true,
    folderDropProject: true,
    pasteCollapse: false,
    pasteCollapseThreshold: 2000,
    sessionFullTextSearch: true,
    customFont: '',
    customFontWeight: 0,
    userBubbleTint: false,
    userBubblePreset: 'accent',
    userBubbleColor: '#2F75C3',
    userBubbleStrength: 18,
    customCssEnabled: false
  })
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FONT_UNSAFE_RE = /[;{}\\<>\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function asBool(val, fallback) {
  return typeof val === 'boolean' ? val : fallback;
}

function asEnum(val, list, fallback) {
  return list.includes(val) ? val : fallback;
}

export function normalizeConfig(raw = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const m = src.modules && typeof src.modules === 'object' ? src.modules : {};
  const mem = src.memory && typeof src.memory === 'object' ? src.memory : {};
  const sp = src.spotlight && typeof src.spotlight === 'object' ? src.spotlight : {};
  const comp = src.composer && typeof src.composer === 'object' ? src.composer : {};
  const ux = src.ux && typeof src.ux === 'object' ? src.ux : {};

  const customFont = typeof ux.customFont === 'string' && ux.customFont.length <= 128 && !FONT_UNSAFE_RE.test(ux.customFont)
    ? ux.customFont.trim()
    : DEFAULT_CONFIG.ux.customFont;

  const userBubbleColor = typeof ux.userBubbleColor === 'string' && HEX_COLOR_RE.test(ux.userBubbleColor.trim())
    ? ux.userBubbleColor.trim().toUpperCase()
    : DEFAULT_CONFIG.ux.userBubbleColor;

  return {
    modules: {
      memoryGuard: asBool(m.memoryGuard, DEFAULT_CONFIG.modules.memoryGuard),
      spotlight: asBool(m.spotlight, DEFAULT_CONFIG.modules.spotlight),
      telemetry: asBool(m.telemetry, DEFAULT_CONFIG.modules.telemetry),
      composerIndicators: asBool(m.composerIndicators, DEFAULT_CONFIG.modules.composerIndicators),
      workspaceUx: asBool(m.workspaceUx, DEFAULT_CONFIG.modules.workspaceUx),
      i18n: asBool(m.i18n, DEFAULT_CONFIG.modules.i18n)
    },
    language: asEnum(src.language, LANGUAGES, DEFAULT_CONFIG.language),
    currency: asEnum(src.currency, CURRENCIES, DEFAULT_CONFIG.currency),
    tokenUnit: asEnum(src.tokenUnit, TOKEN_UNITS, DEFAULT_CONFIG.tokenUnit),
    overviewRange: asEnum(src.overviewRange, OVERVIEW_RANGES, DEFAULT_CONFIG.overviewRange),
    selfMemWarnMb: clampInt(src.selfMemWarnMb, 64, 512, DEFAULT_CONFIG.selfMemWarnMb),
    macAutoCdpHint: asBool(src.macAutoCdpHint, DEFAULT_CONFIG.macAutoCdpHint),
    titlebarQuickToggle: asBool(src.titlebarQuickToggle, DEFAULT_CONFIG.titlebarQuickToggle),
    memory: {
      preset: asEnum(mem.preset, ['balanced', 'compact', 'custom'], DEFAULT_CONFIG.memory.preset),
      gomemlimit: asEnum(mem.gomemlimit, GOMEMLIMIT_OPTIONS, DEFAULT_CONFIG.memory.gomemlimit),
      gogc: asEnum(String(mem.gogc ?? DEFAULT_CONFIG.memory.gogc), GOGC_OPTIONS, DEFAULT_CONFIG.memory.gogc),
      lsMemWarnMb: clampInt(mem.lsMemWarnMb, 1024, 16384, DEFAULT_CONFIG.memory.lsMemWarnMb),
      lsMemCritMb: clampInt(mem.lsMemCritMb, 1536, 24576, DEFAULT_CONFIG.memory.lsMemCritMb),
      taskMemWarnMb: clampInt(mem.taskMemWarnMb, 512, 16384, DEFAULT_CONFIG.memory.taskMemWarnMb),
      taskMemCritMb: clampInt(mem.taskMemCritMb, 1024, 32768, DEFAULT_CONFIG.memory.taskMemCritMb),
      lsFdsWarn: clampInt(mem.lsFdsWarn, 500, 9000, DEFAULT_CONFIG.memory.lsFdsWarn),
      lsFdsCrit: clampInt(mem.lsFdsCrit, 1000, 10000, DEFAULT_CONFIG.memory.lsFdsCrit),
      closedSocketsWarn: clampInt(mem.closedSocketsWarn, 10, 500, DEFAULT_CONFIG.memory.closedSocketsWarn),
      closedSocketsCrit: clampInt(mem.closedSocketsCrit, 20, 1000, DEFAULT_CONFIG.memory.closedSocketsCrit),
      dupDbWarn: clampInt(mem.dupDbWarn, 2, 50, DEFAULT_CONFIG.memory.dupDbWarn),
      rpcListConvRpmWarn: clampInt(mem.rpcListConvRpmWarn, 5, 200, DEFAULT_CONFIG.memory.rpcListConvRpmWarn),
      rendererMemWarnMb: clampInt(mem.rendererMemWarnMb, 800, 12000, DEFAULT_CONFIG.memory.rendererMemWarnMb),
      sidecarMemWarnMb: clampInt(mem.sidecarMemWarnMb, 80, 2048, DEFAULT_CONFIG.memory.sidecarMemWarnMb),
      swapUsedWarnMb: clampInt(mem.swapUsedWarnMb, 1024, 32768, DEFAULT_CONFIG.memory.swapUsedWarnMb),
      brainIdleHours: clampInt(mem.brainIdleHours, 1, 168, DEFAULT_CONFIG.memory.brainIdleHours),
      brainPngArchiveThreshold: clampInt(mem.brainPngArchiveThreshold, 50, 5000, DEFAULT_CONFIG.memory.brainPngArchiveThreshold),
      cliDbKeepNewest: clampInt(mem.cliDbKeepNewest, 5, 200, DEFAULT_CONFIG.memory.cliDbKeepNewest),
      cliDbMinAgeHours: clampInt(mem.cliDbMinAgeHours, 6, 720, DEFAULT_CONFIG.memory.cliDbMinAgeHours),
      spillsMaxAgeHours: clampInt(mem.spillsMaxAgeHours, 1, 168, DEFAULT_CONFIG.memory.spillsMaxAgeHours),
      orphanMinAgeSec: clampInt(mem.orphanMinAgeSec, 60, 3600, DEFAULT_CONFIG.memory.orphanMinAgeSec),
      sidecarPollIntervalSec: clampInt(mem.sidecarPollIntervalSec, 60, 3600, DEFAULT_CONFIG.memory.sidecarPollIntervalSec),
      notifyCooldownSec: clampInt(mem.notifyCooldownSec, 300, 86400, DEFAULT_CONFIG.memory.notifyCooldownSec),
      metricsRetentionDays: clampInt(mem.metricsRetentionDays, 1, 30, DEFAULT_CONFIG.memory.metricsRetentionDays),
      autoArchiveIdleBrainPngs: asBool(mem.autoArchiveIdleBrainPngs, DEFAULT_CONFIG.memory.autoArchiveIdleBrainPngs),
      autoArchiveStaleCliDbs: asBool(mem.autoArchiveStaleCliDbs, DEFAULT_CONFIG.memory.autoArchiveStaleCliDbs),
      autoCleanupOrphanSidecars: asBool(mem.autoCleanupOrphanSidecars, DEFAULT_CONFIG.memory.autoCleanupOrphanSidecars),
      autoCleanupOldSpills: asBool(mem.autoCleanupOldSpills, DEFAULT_CONFIG.memory.autoCleanupOldSpills),
      autoHealLauncherMemLimit: asBool(mem.autoHealLauncherMemLimit, DEFAULT_CONFIG.memory.autoHealLauncherMemLimit),
      enableNotifications: asBool(mem.enableNotifications, DEFAULT_CONFIG.memory.enableNotifications)
    },
    spotlight: {
      highlightStyle: asEnum(sp.highlightStyle, SPOTLIGHT_STYLES, DEFAULT_CONFIG.spotlight.highlightStyle),
      showActiveDock: asBool(sp.showActiveDock, DEFAULT_CONFIG.spotlight.showActiveDock),
      showDockPopover: asBool(sp.showDockPopover, DEFAULT_CONFIG.spotlight.showDockPopover),
      showHoverCard: asBool(sp.showHoverCard, DEFAULT_CONFIG.spotlight.showHoverCard),
      showHoverDuration: asBool(sp.showHoverDuration, DEFAULT_CONFIG.spotlight.showHoverDuration),
      showElapsedClock: asBool(sp.showElapsedClock, DEFAULT_CONFIG.spotlight.showElapsedClock),
      showCompletedBadge: asBool(sp.showCompletedBadge, DEFAULT_CONFIG.spotlight.showCompletedBadge),
      syncNativeSidebar: asBool(sp.syncNativeSidebar, DEFAULT_CONFIG.spotlight.syncNativeSidebar)
    },
    composer: {
      contextRing: asBool(comp.contextRing, DEFAULT_CONFIG.composer.contextRing),
      speedStats: asBool(comp.speedStats, DEFAULT_CONFIG.composer.speedStats),
      quotaRing: asBool(comp.quotaRing, DEFAULT_CONFIG.composer.quotaRing),
      indicatorTone: asEnum(comp.indicatorTone, INDICATOR_TONES, DEFAULT_CONFIG.composer.indicatorTone),
      compactIcons: asBool(comp.compactIcons, DEFAULT_CONFIG.composer.compactIcons),
      turnTiming: asBool(comp.turnTiming, DEFAULT_CONFIG.composer.turnTiming),
      subagentSummary: asBool(comp.subagentSummary, DEFAULT_CONFIG.composer.subagentSummary)
    },
    ux: {
      compactLayout: asBool(ux.compactLayout, DEFAULT_CONFIG.ux.compactLayout),
      taskbarUnreadBadge: asBool(ux.taskbarUnreadBadge, DEFAULT_CONFIG.ux.taskbarUnreadBadge),
      keepTurnOutline: asBool(ux.keepTurnOutline, DEFAULT_CONFIG.ux.keepTurnOutline),
      keepOverviewOpen: asBool(ux.keepOverviewOpen, DEFAULT_CONFIG.ux.keepOverviewOpen),
      pinOverviewNarrow: asBool(ux.pinOverviewNarrow, DEFAULT_CONFIG.ux.pinOverviewNarrow),
      sidebarProjectLimit: asEnum(Number(ux.sidebarProjectLimit ?? 0), [0, 1, 2, 3, 4, 5, 10, -1], 0),
      responseBranch: asBool(ux.responseBranch, DEFAULT_CONFIG.ux.responseBranch),
      messageEdit: asBool(ux.messageEdit, DEFAULT_CONFIG.ux.messageEdit),
      fileContextMenu: asBool(ux.fileContextMenu, DEFAULT_CONFIG.ux.fileContextMenu),
      folderDropProject: asBool(ux.folderDropProject, DEFAULT_CONFIG.ux.folderDropProject),
      pasteCollapse: asBool(ux.pasteCollapse, DEFAULT_CONFIG.ux.pasteCollapse),
      pasteCollapseThreshold: clampInt(ux.pasteCollapseThreshold, 500, 32000, DEFAULT_CONFIG.ux.pasteCollapseThreshold),
      sessionFullTextSearch: asBool(ux.sessionFullTextSearch, DEFAULT_CONFIG.ux.sessionFullTextSearch),
      customFont,
      customFontWeight: asEnum(Number(ux.customFontWeight ?? 0), [0, 300, 400, 500, 600, 700], 0),
      userBubbleTint: asBool(ux.userBubbleTint, DEFAULT_CONFIG.ux.userBubbleTint),
      userBubblePreset: asEnum(ux.userBubblePreset, BUBBLE_PRESETS, DEFAULT_CONFIG.ux.userBubblePreset),
      userBubbleColor,
      userBubbleStrength: clampInt(ux.userBubbleStrength, 8, 60, DEFAULT_CONFIG.ux.userBubbleStrength),
      customCssEnabled: asBool(ux.customCssEnabled, DEFAULT_CONFIG.ux.customCssEnabled)
    }
  };
}

export function applyMemoryPreset(preset) {
  if (preset === 'compact') {
    return {
      preset: 'compact',
      gomemlimit: '2048MiB',
      gogc: '35',
      lsMemWarnMb: 2200,
      lsMemCritMb: 3200,
      taskMemWarnMb: 1800,
      taskMemCritMb: 4000,
      brainIdleHours: 3,
      brainPngArchiveThreshold: 120
    };
  }
  return {
    preset: 'balanced',
    gomemlimit: '3072MiB',
    gogc: '50',
    lsMemWarnMb: 3200,
    lsMemCritMb: 4500,
    taskMemWarnMb: 2500,
    taskMemCritMb: 6000,
    brainIdleHours: 6,
    brainPngArchiveThreshold: 250
  };
}

export function deepMergePatch(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const next = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      next[k] = { ...base[k], ...v };
    } else {
      next[k] = v;
    }
  }
  return next;
}

export function atomicWriteJson(filePath, data) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, filePath);
  } finally {
    try { rmSync(tmp, { force: true }); } catch {}
  }
}

export function exportConfigBundle(config, pluginVersion = '0.1.0') {
  return {
    format: CONFIG_EXPORT_FORMAT,
    schemaVersion: CONFIG_SCHEMA_VERSION,
    pluginVersion,
    exportedAt: new Date().toISOString(),
    config: normalizeConfig(config)
  };
}

export function parseImportedConfigBundle(rawPayload) {
  let payload;
  if (typeof rawPayload === 'string') {
    if (Buffer.byteLength(rawPayload, 'utf8') > CONFIG_IMPORT_MAX_BYTES) {
      throw new Error('导入文件超过 128 KB 限制');
    }
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      throw new Error('导入内容不是合法 JSON');
    }
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    if (Buffer.byteLength(JSON.stringify(rawPayload), 'utf8') > CONFIG_IMPORT_MAX_BYTES) {
      throw new Error('导入对象超过 128 KB 限制');
    }
    payload = rawPayload;
  } else {
    throw new Error('无效的配置导入数据');
  }

  if (payload.format !== CONFIG_EXPORT_FORMAT) {
    throw new Error('不支持的配置文件格式');
  }
  if (!Number.isInteger(payload.schemaVersion) || payload.schemaVersion < 1 || payload.schemaVersion > CONFIG_SCHEMA_VERSION) {
    throw new Error('不支持的配置文件版本');
  }
  if (!payload.config || typeof payload.config !== 'object' || Array.isArray(payload.config)) {
    throw new Error('缺少有效的 config 配置体');
  }
  return normalizeConfig(payload.config);
}

export function createConfigStore({ configPath = CONFIG_PATH, dataDir = KEEL_DATA_DIR } = {}) {
  let current = null;
  const listeners = new Set();

  function load() {
    try {
      if (existsSync(configPath)) {
        const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
        current = normalizeConfig(parsed);
        return current;
      }
    } catch {}
    current = normalizeConfig({});
    return current;
  }

  function get() {
    return current || load();
  }

  function save(nextConfig) {
    const normalized = normalizeConfig(nextConfig);
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    atomicWriteJson(configPath, normalized);
    current = normalized;
    for (const fn of listeners) {
      try { fn(current); } catch {}
    }
    return current;
  }

  function update(patch) {
    const merged = deepMergePatch(get(), patch);
    return save(merged);
  }

  function reset() {
    return save(DEFAULT_CONFIG);
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return {
    configPath,
    get,
    load,
    save,
    update,
    reset,
    onChange
  };
}

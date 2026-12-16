import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ConfigExportBundle, ConfigStore, KeelConfig } from '../types/config.ts';
import {
  BUBBLE_PRESETS,
  CONFIG_EXPORT_FORMAT,
  CONFIG_IMPORT_MAX_BYTES,
  CONFIG_SCHEMA_VERSION,
  CURRENCIES,
  DEFAULT_CONFIG,
  GOGC_OPTIONS,
  GOMEMLIMIT_OPTIONS,
  INDICATOR_TONES,
  LANGUAGES,
  MEMORY_PRESETS,
  OVERVIEW_RANGES,
  SPOTLIGHT_STYLES,
  TOKEN_UNITS,
  TRANSLATE_MODES,
  applyMemoryPreset,
  shouldEnableZhI18n
} from './config-defaults.ts';
import { CONFIG_PATH, KEEL_DATA_DIR } from './paths.ts';

export {
  BUBBLE_PRESETS,
  CONFIG_EXPORT_FORMAT,
  CONFIG_IMPORT_MAX_BYTES,
  CONFIG_SCHEMA_VERSION,
  CURRENCIES,
  DEFAULT_CONFIG,
  GOGC_OPTIONS,
  GOMEMLIMIT_OPTIONS,
  INDICATOR_TONES,
  LANGUAGES,
  OVERVIEW_RANGES,
  SPOTLIGHT_STYLES,
  TOKEN_UNITS,
  applyMemoryPreset,
  shouldEnableZhI18n
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FONT_UNSAFE_RE = /[;{}\\<>\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function asBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function asEnum<T>(val: unknown, list: readonly T[], fallback: T): T {
  return list.includes(val as T) ? (val as T) : fallback;
}

export function normalizeConfig(raw: unknown = {}): KeelConfig {
  const src = asRecord(raw);
  const m = asRecord(src.modules);
  const mem = asRecord(src.memory);
  const sp = asRecord(src.spotlight);
  const comp = asRecord(src.composer);
  const ux = asRecord(src.ux);

  const customFont = typeof ux.customFont === 'string' && ux.customFont.length <= 128 && !FONT_UNSAFE_RE.test(ux.customFont)
    ? ux.customFont.trim()
    : DEFAULT_CONFIG.ux.customFont;

  const userBubbleColor = typeof ux.userBubbleColor === 'string' && HEX_COLOR_RE.test(ux.userBubbleColor.trim())
    ? ux.userBubbleColor.trim().toUpperCase()
    : DEFAULT_CONFIG.ux.userBubbleColor;

  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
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
    autoRelaunchWithCdp: asBool(src.autoRelaunchWithCdp, DEFAULT_CONFIG.autoRelaunchWithCdp),
    macAutoCdpHint: asBool(src.macAutoCdpHint, DEFAULT_CONFIG.macAutoCdpHint),
    titlebarQuickToggle: asBool(src.titlebarQuickToggle, DEFAULT_CONFIG.titlebarQuickToggle),
    memory: {
      preset: asEnum(mem.preset, MEMORY_PRESETS, DEFAULT_CONFIG.memory.preset),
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
      codexQuotaRing: asBool(comp.codexQuotaRing, DEFAULT_CONFIG.composer.codexQuotaRing),
      indicatorTone: asEnum(comp.indicatorTone, INDICATOR_TONES, DEFAULT_CONFIG.composer.indicatorTone),
      compactIcons: asBool(comp.compactIcons, DEFAULT_CONFIG.composer.compactIcons),
      turnTiming: asBool(comp.turnTiming, DEFAULT_CONFIG.composer.turnTiming),
      subagentSummary: asBool(comp.subagentSummary, DEFAULT_CONFIG.composer.subagentSummary)
    },
    ux: {
      compactLayout: asBool(ux.compactLayout, DEFAULT_CONFIG.ux.compactLayout),
      longChatRenderTrim: asBool(ux.longChatRenderTrim, DEFAULT_CONFIG.ux.longChatRenderTrim),
      taskbarUnreadBadge: asBool(ux.taskbarUnreadBadge, DEFAULT_CONFIG.ux.taskbarUnreadBadge),
      keepTurnOutline: asBool(ux.keepTurnOutline, DEFAULT_CONFIG.ux.keepTurnOutline),
      keepOverviewOpen: asBool(ux.keepOverviewOpen, DEFAULT_CONFIG.ux.keepOverviewOpen),
      overviewTaskProgress: asBool(ux.overviewTaskProgress, DEFAULT_CONFIG.ux.overviewTaskProgress),
      sidebarQuotaRing: asBool(ux.sidebarQuotaRing, DEFAULT_CONFIG.ux.sidebarQuotaRing),
      pinOverviewNarrow: asBool(ux.pinOverviewNarrow, DEFAULT_CONFIG.ux.pinOverviewNarrow),
      sidebarProjectLimit: asEnum(Number(ux.sidebarProjectLimit ?? 0), [0, 1, 2, 3, 4, 5, 10, -1], 0),
      responseBranch: asBool(ux.responseBranch, DEFAULT_CONFIG.ux.responseBranch),
      messageEdit: asBool(ux.messageEdit, DEFAULT_CONFIG.ux.messageEdit),
      autoApprovePermission: asBool(ux.autoApprovePermission, DEFAULT_CONFIG.ux.autoApprovePermission),
      builtinSessionRules: asBool(ux.builtinSessionRules, DEFAULT_CONFIG.ux.builtinSessionRules),
      stageProgressRule: asBool(ux.stageProgressRule, DEFAULT_CONFIG.ux.stageProgressRule),
      parallelReadRule: asBool(ux.parallelReadRule, DEFAULT_CONFIG.ux.parallelReadRule),
      fileContextMenu: asBool(ux.fileContextMenu, DEFAULT_CONFIG.ux.fileContextMenu),
      folderDropProject: asBool(ux.folderDropProject, DEFAULT_CONFIG.ux.folderDropProject),
      folderDropPinTop: asBool(ux.folderDropPinTop, DEFAULT_CONFIG.ux.folderDropPinTop),
      sshPasteParse: asBool(ux.sshPasteParse, DEFAULT_CONFIG.ux.sshPasteParse),
      pasteCollapse: asBool(ux.pasteCollapse, DEFAULT_CONFIG.ux.pasteCollapse),
      pasteCollapseThreshold: clampInt(ux.pasteCollapseThreshold, 500, 32000, DEFAULT_CONFIG.ux.pasteCollapseThreshold),
      fileLinkPaste: asBool(ux.fileLinkPaste, DEFAULT_CONFIG.ux.fileLinkPaste),
      fileLinkMaxMb: clampInt(ux.fileLinkMaxMb, 1, 32, DEFAULT_CONFIG.ux.fileLinkMaxMb),
      imageBatchToPath: asBool(ux.imageBatchToPath, DEFAULT_CONFIG.ux.imageBatchToPath),
      imageBatchThreshold: clampInt(ux.imageBatchThreshold, 2, 50, DEFAULT_CONFIG.ux.imageBatchThreshold),
      imageCompress: asBool(ux.imageCompress, DEFAULT_CONFIG.ux.imageCompress),
      imageCompressQuality: clampInt(ux.imageCompressQuality, 55, 95, DEFAULT_CONFIG.ux.imageCompressQuality),
      sessionFullTextSearch: asBool(ux.sessionFullTextSearch, DEFAULT_CONFIG.ux.sessionFullTextSearch),
      thinkingTranslate: asBool(ux.thinkingTranslate, DEFAULT_CONFIG.ux.thinkingTranslate),
      translateMode: asEnum(ux.translateMode, TRANSLATE_MODES, DEFAULT_CONFIG.ux.translateMode),
      btwSideChat: asBool(ux.btwSideChat, DEFAULT_CONFIG.ux.btwSideChat),
      aiBaseUrl: typeof ux.aiBaseUrl === 'string' && ux.aiBaseUrl.length <= 256 ? ux.aiBaseUrl.trim() : '',
      aiModel: typeof ux.aiModel === 'string' && ux.aiModel.length <= 128 ? ux.aiModel.trim() : '',
      aiApiKey: typeof ux.aiApiKey === 'string' && ux.aiApiKey.length <= 256 ? ux.aiApiKey.trim() : '',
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

export function deepMergePatch<T extends Record<string, unknown>>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const next: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const bv = base[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && bv && typeof bv === 'object' && !Array.isArray(bv)) {
      next[k] = { ...(bv as Record<string, unknown>), ...(v as Record<string, unknown>) };
    } else {
      next[k] = v;
    }
  }
  return next as T;
}

export function atomicWriteJson(filePath: string, data: unknown): void {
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

export function exportConfigBundle(config: unknown, pluginVersion = '0.1.0'): ConfigExportBundle {
  const safe = normalizeConfig(config);
  // 导出配置时自动脱敏 API 密钥，防止意外泄漏
  safe.ux.aiApiKey = '';
  return {
    format: CONFIG_EXPORT_FORMAT,
    schemaVersion: CONFIG_SCHEMA_VERSION,
    pluginVersion,
    exportedAt: new Date().toISOString(),
    config: safe
  };
}

export function parseImportedConfigBundle(rawPayload: unknown): KeelConfig {
  let payload: Record<string, unknown>;
  if (typeof rawPayload === 'string') {
    if (Buffer.byteLength(rawPayload, 'utf8') > CONFIG_IMPORT_MAX_BYTES) {
      throw new Error('导入文件超过 128 KB 限制');
    }
    try {
      payload = asRecord(JSON.parse(rawPayload));
    } catch {
      throw new Error('导入内容不是合法 JSON');
    }
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    if (Buffer.byteLength(JSON.stringify(rawPayload), 'utf8') > CONFIG_IMPORT_MAX_BYTES) {
      throw new Error('导入对象超过 128 KB 限制');
    }
    payload = rawPayload as Record<string, unknown>;
  } else {
    throw new Error('无效的配置导入数据');
  }

  if (payload.format !== CONFIG_EXPORT_FORMAT) throw new Error('不支持的配置文件格式');
  const sv = payload.schemaVersion;
  if (typeof sv !== 'number' || !Number.isInteger(sv) || sv < 1 || sv > CONFIG_SCHEMA_VERSION) {
    throw new Error('不支持的配置文件版本');
  }
  if (!payload.config || typeof payload.config !== 'object' || Array.isArray(payload.config)) {
    throw new Error('缺少有效的 config 配置体');
  }
  return normalizeConfig(payload.config);
}

export function createConfigStore(
  { configPath = CONFIG_PATH, dataDir = KEEL_DATA_DIR }: { configPath?: string; dataDir?: string } = {}
): ConfigStore {
  let current: KeelConfig | null = null;
  const listeners = new Set<(cfg: KeelConfig) => void>();

  function migrateLegacyDiskConfig(raw: unknown): { config: KeelConfig; migrated: boolean } {
    const src = asRecord(raw);
    const prevVer = typeof src.schemaVersion === 'number' && Number.isInteger(src.schemaVersion) ? src.schemaVersion : 1;
    const normalized = normalizeConfig(src);
    if (prevVer >= CONFIG_SCHEMA_VERSION) {
      return { config: normalized, migrated: false };
    }
    // v1 -> v2 一次性平滑升级：早期默认关闭或历史残留关闭的核心模块自动开启，之后严格尊重用户手动关闭
    const upgraded: KeelConfig = {
      ...normalized,
      schemaVersion: CONFIG_SCHEMA_VERSION,
      modules: {
        memoryGuard: true,
        spotlight: true,
        telemetry: true,
        composerIndicators: true,
        workspaceUx: true,
        i18n: true
      }
    };
    return { config: upgraded, migrated: true };
  }

  function load(): KeelConfig {
    try {
      if (existsSync(configPath)) {
        const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
        const { config, migrated } = migrateLegacyDiskConfig(parsed);
        current = config;
        if (migrated) {
          try {
            mkdirSync(dataDir, { recursive: true, mode: 0o700 });
            atomicWriteJson(configPath, current);
          } catch {}
        }
        return current;
      }
    } catch {}
    current = normalizeConfig({});
    return current;
  }

  function get(): KeelConfig {
    return current || load();
  }

  function save(nextConfig: unknown): KeelConfig {
    const normalized = normalizeConfig(nextConfig);
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    atomicWriteJson(configPath, normalized);
    current = normalized;
    for (const fn of listeners) {
      try { fn(current); } catch {}
    }
    return current;
  }

  function update(patch: Record<string, unknown>): KeelConfig {
    const merged = deepMergePatch(get() as unknown as Record<string, unknown>, patch);
    return save(merged);
  }

  function reset(): KeelConfig {
    return save(DEFAULT_CONFIG);
  }

  function onChange(fn: (cfg: KeelConfig) => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  return { configPath, get, load, save, update, reset, onChange };
}

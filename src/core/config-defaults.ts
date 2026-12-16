import type {
  BubblePreset,
  GoGcOption,
  GoMemLimitOption,
  IndicatorTone,
  KeelConfig,
  KeelCurrency,
  KeelLanguage,
  MemoryPreset,
  OverviewRange,
  SpotlightStyle,
  TokenUnit,
  TranslateMode
} from '../types/config.ts';

export const CONFIG_SCHEMA_VERSION = 2;
export const CONFIG_EXPORT_FORMAT = 'agy-keel-config';
export const CONFIG_IMPORT_MAX_BYTES = 128 * 1024;

export const SPOTLIGHT_STYLES: readonly SpotlightStyle[] = Object.freeze(['pill', 'aurora', 'subtle']);
export const LANGUAGES: readonly KeelLanguage[] = Object.freeze(['auto', 'zh-CN', 'en-US']);
export const CURRENCIES: readonly KeelCurrency[] = Object.freeze(['USD', 'CNY']);
export const TOKEN_UNITS: readonly TokenUnit[] = Object.freeze(['compact', 'zh']);
export const OVERVIEW_RANGES: readonly OverviewRange[] = Object.freeze(['7d', 'week', 'today', '24h', 'month', '30d', 'all']);
export const INDICATOR_TONES: readonly IndicatorTone[] = Object.freeze(['semantic', 'muted']);
export const TRANSLATE_MODES: readonly TranslateMode[] = Object.freeze(['free', 'custom_ai']);
export const BUBBLE_PRESETS: readonly BubblePreset[] = Object.freeze(['accent', 'slate', 'ocean', 'sage', 'sand', 'custom']);
export const GOMEMLIMIT_OPTIONS: readonly GoMemLimitOption[] = Object.freeze(['2048MiB', '2560MiB', '3072MiB', '4096MiB']);
export const GOGC_OPTIONS: readonly GoGcOption[] = Object.freeze(['35', '50', '75', '100']);
export const MEMORY_PRESETS: readonly MemoryPreset[] = Object.freeze(['balanced', 'compact', 'custom']);

export const DEFAULT_CONFIG: KeelConfig = Object.freeze({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  modules: Object.freeze({
    memoryGuard: true,
    spotlight: true,
    telemetry: true,
    composerIndicators: true,
    workspaceUx: true,
    i18n: true
  }),
  language: 'auto',
  currency: 'USD',
  tokenUnit: 'compact',
  overviewRange: 'today',
  selfMemWarnMb: 120,
  autoRelaunchWithCdp: true,
  macAutoCdpHint: true,
  titlebarQuickToggle: true,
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
  composer: Object.freeze({
    contextRing: true,
    speedStats: true,
    quotaRing: false,
    codexQuotaRing: false,
    indicatorTone: 'semantic',
    compactIcons: false,
    turnTiming: true,
    subagentSummary: true
  }),
  ux: Object.freeze({
    compactLayout: true,
    longChatRenderTrim: true,
    taskbarUnreadBadge: true,
    keepTurnOutline: true,
    keepOverviewOpen: true,
    overviewTaskProgress: true,
    sidebarQuotaRing: true,
    pinOverviewNarrow: false,
    sidebarProjectLimit: 0,
    responseBranch: true,
    messageEdit: true,
    autoApprovePermission: false,
    builtinSessionRules: false,
    stageProgressRule: true,
    parallelReadRule: true,
    fileContextMenu: true,
    folderDropProject: true,
    folderDropPinTop: false,
    sshPasteParse: true,
    pasteCollapse: true,
    pasteCollapseThreshold: 2000,
    fileLinkPaste: true,
    fileLinkMaxMb: 2,
    imageBatchToPath: false,
    imageBatchThreshold: 9,
    imageCompress: true,
    imageCompressQuality: 85,
    sessionFullTextSearch: true,
    thinkingTranslate: false,
    translateMode: 'free',
    btwSideChat: true,
    aiBaseUrl: '',
    aiModel: '',
    aiApiKey: '',
    customFont: '',
    customFontWeight: 0,
    userBubbleTint: false,
    userBubblePreset: 'accent',
    userBubbleColor: '#2F75C3',
    userBubbleStrength: 18,
    customCssEnabled: false
  })
});

export function shouldEnableZhI18n(
  config: Pick<KeelConfig, 'modules' | 'language'> | null | undefined
): boolean {
  return Boolean(config?.modules?.i18n && config.language !== 'en-US');
}

export function applyMemoryPreset(preset: unknown): Record<string, unknown> {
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

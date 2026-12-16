export type SpotlightStyle = 'pill' | 'aurora' | 'subtle';
export type KeelLanguage = 'auto' | 'zh-CN' | 'en-US';
export type KeelCurrency = 'USD' | 'CNY';
export type TokenUnit = 'compact' | 'zh';
export type OverviewRange = '7d' | 'week' | 'today' | '24h' | 'month' | '30d' | 'all';
export type IndicatorTone = 'semantic' | 'muted';
export type TranslateMode = 'free' | 'custom_ai';
export type BubblePreset = 'accent' | 'slate' | 'ocean' | 'sage' | 'sand' | 'custom';
export type GoMemLimitOption = '2048MiB' | '2560MiB' | '3072MiB' | '4096MiB';
export type GoGcOption = '35' | '50' | '75' | '100';
export type MemoryPreset = 'balanced' | 'compact' | 'custom';

export interface KeelModuleToggles {
  memoryGuard: boolean;
  spotlight: boolean;
  telemetry: boolean;
  composerIndicators: boolean;
  workspaceUx: boolean;
  i18n: boolean;
}

export interface MemoryGuardConfig {
  preset: MemoryPreset;
  gomemlimit: GoMemLimitOption;
  gogc: GoGcOption;
  lsMemWarnMb: number;
  lsMemCritMb: number;
  taskMemWarnMb: number;
  taskMemCritMb: number;
  lsFdsWarn: number;
  lsFdsCrit: number;
  closedSocketsWarn: number;
  closedSocketsCrit: number;
  dupDbWarn: number;
  rpcListConvRpmWarn: number;
  rendererMemWarnMb: number;
  sidecarMemWarnMb: number;
  swapUsedWarnMb: number;
  brainIdleHours: number;
  brainPngArchiveThreshold: number;
  cliDbKeepNewest: number;
  cliDbMinAgeHours: number;
  spillsMaxAgeHours: number;
  orphanMinAgeSec: number;
  sidecarPollIntervalSec: number;
  notifyCooldownSec: number;
  metricsRetentionDays: number;
  autoArchiveIdleBrainPngs: boolean;
  autoArchiveStaleCliDbs: boolean;
  autoCleanupOrphanSidecars: boolean;
  autoCleanupOldSpills: boolean;
  autoHealLauncherMemLimit: boolean;
  enableNotifications: boolean;
}

export interface SpotlightConfig {
  highlightStyle: SpotlightStyle;
  showActiveDock: boolean;
  showDockPopover: boolean;
  showHoverCard: boolean;
  showHoverDuration: boolean;
  showElapsedClock: boolean;
  showCompletedBadge: boolean;
  syncNativeSidebar: boolean;
}

export interface ComposerConfig {
  contextRing: boolean;
  speedStats: boolean;
  quotaRing: boolean;
  codexQuotaRing: boolean;
  indicatorTone: IndicatorTone;
  compactIcons: boolean;
  turnTiming: boolean;
  subagentSummary: boolean;
}

export interface WorkspaceUxConfig {
  compactLayout: boolean;
  longChatRenderTrim: boolean;
  taskbarUnreadBadge: boolean;
  keepTurnOutline: boolean;
  keepOverviewOpen: boolean;
  overviewTaskProgress: boolean;
  sidebarQuotaRing: boolean;
  pinOverviewNarrow: boolean;
  sidebarProjectLimit: number;
  responseBranch: boolean;
  messageEdit: boolean;
  autoApprovePermission: boolean;
  builtinSessionRules: boolean;
  stageProgressRule: boolean;
  parallelReadRule: boolean;
  fileContextMenu: boolean;
  folderDropProject: boolean;
  folderDropPinTop: boolean;
  sshPasteParse: boolean;
  pasteCollapse: boolean;
  pasteCollapseThreshold: number;
  fileLinkPaste: boolean;
  fileLinkMaxMb: number;
  imageBatchToPath: boolean;
  imageBatchThreshold: number;
  imageCompress: boolean;
  imageCompressQuality: number;
  sessionFullTextSearch: boolean;
  thinkingTranslate: boolean;
  translateMode: TranslateMode;
  btwSideChat: boolean;
  aiBaseUrl: string;
  aiModel: string;
  aiApiKey: string;
  customFont: string;
  customFontWeight: number;
  userBubbleTint: boolean;
  userBubblePreset: BubblePreset;
  userBubbleColor: string;
  userBubbleStrength: number;
  customCssEnabled: boolean;
}

export interface KeelConfig {
  schemaVersion: number;
  modules: KeelModuleToggles;
  language: KeelLanguage;
  currency: KeelCurrency;
  tokenUnit: TokenUnit;
  overviewRange: OverviewRange;
  selfMemWarnMb: number;
  autoRelaunchWithCdp: boolean;
  macAutoCdpHint: boolean;
  titlebarQuickToggle: boolean;
  memory: MemoryGuardConfig;
  spotlight: SpotlightConfig;
  composer: ComposerConfig;
  ux: WorkspaceUxConfig;
}

export interface ConfigExportBundle {
  format: string;
  schemaVersion: number;
  pluginVersion: string;
  exportedAt: string;
  config: KeelConfig;
}

export interface ConfigStore {
  configPath: string;
  get(): KeelConfig;
  load(): KeelConfig;
  save(nextConfig: unknown): KeelConfig;
  update(patch: Record<string, unknown>): KeelConfig;
  reset(): KeelConfig;
  onChange(fn: (cfg: KeelConfig) => void): () => void;
}

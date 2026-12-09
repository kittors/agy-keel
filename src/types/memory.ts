export type ServiceGroupKey = 'web' | 'data' | 'build' | 'ai' | 'bg';

export interface ProcessInfo {
  pid: number;
  ppid: number;
  rss_mb: number;
  mem_mb: number;
  cmprs_mb: number;
  cpu_pct?: number;
  etime?: string;
  age_sec?: number;
  args: string;
}

export interface ListeningPort {
  host: string;
  rawHost?: string;
  port: number;
  endpoint: string;
  protocol: 'tcp' | 'http' | 'https';
  url: string;
}

export interface ServiceGroupDef {
  key: ServiceGroupKey;
  label: string;
  short_label: string;
  order: number;
}

export interface SessionTaskItem {
  pid: number;
  ppid: number;
  source: 'session-tree' | 'project-service';
  name: string;
  summary: string;
  category: string;
  service_group: ServiceGroupKey;
  service_group_label: string;
  service_group_short: string;
  icon: string;
  runtime: string;
  runtime_label: string;
  cmd: string;
  cwd: string;
  matched_workspace: string;
  ports: ListeningPort[];
  cpu_pct: number;
  mem_mb: number;
  cmprs_mb: number;
  rss_mb: number;
  etime: string;
  age_sec: number;
  stoppable: boolean;
  conversation_id: string;
  conversation_title: string;
  conversation_status: string;
  project_name: string;
  worker_count?: number;
  worker_pids?: number[];
}

export interface ServiceCategoryGroup {
  key: ServiceGroupKey;
  label: string;
  short_label: string;
  order: number;
  count: number;
  port_count: number;
  total_mb: number;
  items: SessionTaskItem[];
}

export interface SessionTaskGroup {
  conversation_id: string;
  title: string;
  status: string;
  project_name: string;
  count: number;
  port_count: number;
  total_mb: number;
  items: SessionTaskItem[];
  categories: ServiceCategoryGroup[];
}

export interface ProjectTaskGroup {
  key: string;
  project_name: string;
  is_project: boolean;
  workspace_path: string;
  active_sessions: number;
  session_count: number;
  count: number;
  port_count: number;
  stoppable_count: number;
  total_mb: number;
  sessions: SessionTaskGroup[];
}

export interface SessionTasksResult {
  total_count: number;
  count: number;
  listening_count: number;
  total_mb: number;
  tree_total_mb: number;
  max_mb: number;
  items: SessionTaskItem[];
  groups: SessionTaskGroup[];
  project_groups: ProjectTaskGroup[];
  project_service_pids: number[];
  extra_helper_mb: number;
}

export interface ConversationSummaryRecord {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  workspacePaths: string[];
  parentId: string;
  status: string;
  updatedAtMs: number;
}

export interface ProjectWorkspaceEntry {
  path: string;
  pathLow: string;
  projectName: string;
  updatedAtMs: number;
}

export interface ProcDetailRecord {
  cwd: string;
  convId: string;
}

export interface SwapUsage {
  total_mb: number;
  used_mb: number;
  free_mb: number;
}

export interface SystemMemoryInfo {
  total_mb: number;
  free_mb: number;
}

export type MemoryPressureLevel = 'normal' | 'elevated' | 'high';
export type MemoryPartTone = 'normal' | 'warn' | 'crit';

export interface MemoryPressureInfo {
  level: MemoryPressureLevel;
  label: string;
  app_ratio: number;
  app_pct: number;
  sys_total_mb: number;
  sys_total_gb: number;
  warn_mb: number;
  crit_mb: number;
  swap_warn_mb: number;
  swap_elevated: boolean;
  swap_boosted: boolean;
  reason: string;
  part_tones: {
    ls: MemoryPartTone;
    ren: MemoryPartTone;
    gpu: MemoryPartTone;
    sc: MemoryPartTone;
    task: MemoryPartTone;
  };
}

export interface QuickReclaimSummary {
  closable_webviews: number;
  duplicate_webviews: number;
  render_cache_mb: number;
  hot_sidecar: { pid: number; name: string; label: string; mem_mb: number } | null;
  high_tasks: { count: number; total_mb: number } | null;
  archivable_disk: { brain_count: number; cli_db_count: number; total_mb: number } | null;
}

export interface LsFdStats {
  total_fds: number;
  closed_sockets: number;
  brain_fds: number;
  conv_db_fds: number;
  open_conv_db_count?: number;
  cli_conv_fds: number;
  max_dup_db: number;
  max_dup_db_name: string;
}

export interface SidecarProcessInfo {
  pid: number;
  ppid: number;
  name: string;
  label: string;
  cwd: string;
  ports: ListeningPort[];
  cpu_pct: number;
  mem_mb: number;
  rss_mb: number;
  cmprs_mb: number;
  etime: string;
  age_sec: number;
  isSelf: boolean;
  isOrphan: boolean;
  restartable: boolean;
}

export interface HealthAlertMetric {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'crit';
}

export interface HealthAlertSubItem {
  title: string;
  meta: string;
  sub?: string;
  tone?: 'warn' | 'crit';
}

export interface HealthAlertSecondaryAction {
  label: string;
  actionType: string;
  actionTarget?: string;
  actionCat?: string;
  actionPart?: string;
}

export interface HealthAlertDetail {
  level: 'warn' | 'critical';
  title: string;
  detail: string;
  actionLabel: string;
  actionTarget: string;
  actionType?: string;
  actionPart?: string;
  actionCat?: string;
  actionPid?: number;
  metrics?: HealthAlertMetric[];
  items?: HealthAlertSubItem[];
  secondaryAction?: HealthAlertSecondaryAction;
}

export interface MemorySnapshot {
  timestamp: string;
  ts: number;
  ag_total_mb: number;
  ag_core_mb: number;
  self_mem_mb: number;
  mem_source?: 'footprint' | 'cached_footprint' | 'rss';
  sys_mem?: SystemMemoryInfo;
  swap: SwapUsage;
  language_server: (LsFdStats & {
    pid: number;
    etime: string;
    age_sec: number;
    mem_mb: number;
    cmprs_mb: number;
    rss_mb: number;
    has_gomemlimit: boolean;
    gomemlimit_value: string;
  }) | null;
  ag_main_mb: number;
  gpu_mb: number;
  renderers: { count: number; total_mb: number; max_mb: number };
  sidecars: SidecarProcessInfo[];
  mcps: Array<{ pid: number; ppid: number; mem_mb: number; rss_mb: number; etime: string; cmd: string }>;
  session_tasks: Omit<SessionTasksResult, 'project_service_pids' | 'extra_helper_mb'>;
  rpc_listconv_rpm: number;
  active_conversations_15m: number;
  hooks_health: { ok: boolean; issue: string; issues: string[] };
  launcher_guard: Record<string, unknown>;
  status: 'HEALTHY' | 'WARN' | 'CRITICAL';
  warnings: string[];
  criticals: string[];
  alert_details: HealthAlertDetail[];
  mem_pressure?: MemoryPressureInfo;
  quick_reclaim?: QuickReclaimSummary;
  growth_mb_per_hour?: number;
  renderer_pages?: Record<string, unknown>;
  closable_webviews?: {
    count: number;
    duplicate_count: number;
    external_count: number;
    local_count: number;
    titles: string[];
  };
  _rawProcs?: ProcessInfo[];
  _projectServicePids?: number[];
}

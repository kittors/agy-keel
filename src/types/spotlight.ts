export type SpotlightStatus = 'running' | 'waiting' | 'cancelling' | 'completed' | 'idle';

export interface SpotlightSessionTelemetry {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheHitRate: number;
  costUsd: number;
  avgSpeedTps: number;
  ttftMs: number | null;
  reqCount: number;
  modelName: string;
  contextUsedTokens: number;
  contextLimitTokens: number;
}

export interface SpotlightSessionRecord {
  id: string;
  title: string;
  status: SpotlightStatus;
  runStateSource?: 'transcript' | 'api' | 'summary' | 'fallback';
  activityKind?: 'main' | 'background' | 'subagent' | 'waiting' | '';
  stageLabel?: string;
  projectId?: string;
  projectName?: string;
  workspace?: string;
  workspacePaths?: string[];
  modelName?: string;
  turnCount?: number;
  activeTurnStartedAtMs?: number | null;
  pausedElapsedMs?: number | null;
  waitStartedAtMs?: number | null;
  pausedDurationMs?: number;
  lastTurnDurationMs?: number | null;
  completedAtMs?: number | null;
  updatedAtMs: number;
  telemetry?: SpotlightSessionTelemetry | null;
}

export interface SpotlightSnapshot {
  ts: number;
  runningCount: number;
  waitingCount: number;
  completedCount: number;
  sessions: SpotlightSessionRecord[];
}

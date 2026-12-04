export interface ContextBreakdownCategory {
  key: string;
  label: string;
  tokens: number;
  pct: number;
  color: string;
}

export interface ContextWindowDetail {
  usedTokens: number;
  limitTokens: number;
  pct: number;
  compactions: number;
  cacheReadTokens: number;
  freshInputTokens: number;
  categories: ContextBreakdownCategory[];
}

export interface DecodedTelemetryStep {
  idx: number;
  tsMs: number;
  model: string;
  account: string;
  status: 'ok' | 'error' | 'retry';
  errorMsg: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  latencyMs: number;
  ttftMs: number;
  streamingMs: number;
  speedTps: number;
  costUsd: number;
  toolCalls: number;
  contextLimitTokens: number;
  contextBreakdown: Record<string, number> | null;
  isCompaction: boolean;
  isSubagent: boolean;
  parentConvId: string;
}

export interface ClientBundleResult {
  hash: string;
  code: string;
  shellBytes: number;
  totalBytes: number;
  activeSlices: string[];
}

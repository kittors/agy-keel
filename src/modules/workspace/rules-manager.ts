import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { KeelConfig } from '../../types/config.ts';

export const MANAGED_RULE_MARKER = '<!-- managed-by: agy-keel -->';
export const DEFAULT_RULES_DIR = join(homedir(), '.gemini', 'config', 'rules');
export const DEFAULT_MANAGED_RULE_FILE = join(DEFAULT_RULES_DIR, 'keel-session-rules.md');

export interface ManagedRulesStatus {
  active: boolean;
  filePath: string;
  stageProgress: boolean;
  parallelRead: boolean;
  hasAgyFast: boolean;
  bytes: number;
}

export function detectAgyFastInstalled(pluginsDir = join(homedir(), '.gemini', 'config', 'plugins')): boolean {
  try {
    return existsSync(join(pluginsDir, 'agy-fast', 'plugin.json'));
  } catch {
    return false;
  }
}

export function buildKeelManagedRulesContent({
  stageProgress,
  parallelRead,
  hasAgyFast = false
}: {
  stageProgress: boolean;
  parallelRead: boolean;
  hasAgyFast?: boolean;
}): string {
  const sections: string[] = [
    '---',
    'trigger: always_on',
    '---',
    MANAGED_RULE_MARKER,
    '# Keel Built-in Session Rules',
    ''
  ];

  if (stageProgress) {
    sections.push(
      '## Stage Progress Reporting',
      '- On multi-step coding, debugging, or research tasks, report concise stage progress at meaningful transitions (what was just finished and what comes next) in 1 to 2 sentences.',
      '- Keep updates concrete and factual; never emit empty progress turns without accompanying tool calls or conclusions.',
      ''
    );
  }

  if (parallelRead) {
    sections.push(
      '## Parallel Search and File Reading',
      '- Batch independent read-only lookups, searches, and ranged file reads into the same turn instead of serial round-trips.',
      hasAgyFast
        ? '- When `agy-fast` tools are available, prefer its batched search/outline/check tools together with parallel `read_file` calls.'
        : '- Combine independent search queries and file reads in parallel to reduce latency and turn count.',
      ''
    );
  }

  return sections.join('\n');
}

export function syncManagedSessionRules(
  config: KeelConfig,
  opts: { ruleFilePath?: string; pluginsDir?: string } = {}
): ManagedRulesStatus {
  const filePath = opts.ruleFilePath || DEFAULT_MANAGED_RULE_FILE;
  const hasAgyFast = detectAgyFastInstalled(opts.pluginsDir);
  const ux = config.ux;
  const enabled = Boolean(config.modules.workspaceUx && ux.builtinSessionRules);
  const stageProgress = enabled && Boolean(ux.stageProgressRule);
  const parallelRead = enabled && Boolean(ux.parallelReadRule);
  const shouldExist = enabled && (stageProgress || parallelRead);

  if (!shouldExist) {
    try {
      if (existsSync(filePath)) {
        const current = readFileSync(filePath, 'utf8');
        if (current.includes(MANAGED_RULE_MARKER)) {
          rmSync(filePath, { force: true });
        }
      }
    } catch {}
    return { active: false, filePath, stageProgress: false, parallelRead: false, hasAgyFast, bytes: 0 };
  }

  const content = buildKeelManagedRulesContent({ stageProgress, parallelRead, hasAgyFast });
  const bytes = Buffer.byteLength(content, 'utf8');
  try {
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
    const prev = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
    if (prev !== content) {
      writeFileSync(filePath, content, { mode: 0o600 });
    }
  } catch {}

  return { active: true, filePath, stageProgress, parallelRead, hasAgyFast, bytes };
}

export function readManagedRulesStatus(
  config: KeelConfig,
  opts: { ruleFilePath?: string; pluginsDir?: string } = {}
): ManagedRulesStatus {
  const filePath = opts.ruleFilePath || DEFAULT_MANAGED_RULE_FILE;
  const hasAgyFast = detectAgyFastInstalled(opts.pluginsDir);
  let active = false;
  let bytes = 0;
  try {
    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8');
      if (content.includes(MANAGED_RULE_MARKER)) {
        active = true;
        bytes = Buffer.byteLength(content, 'utf8');
      }
    }
  } catch {}
  return {
    active,
    filePath,
    stageProgress: active && Boolean(config.ux.stageProgressRule),
    parallelRead: active && Boolean(config.ux.parallelReadRule),
    hasAgyFast,
    bytes
  };
}

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GEMINI_DIR, PLUGIN_ROOT, PLUGINS_DIR } from '../../core/paths.ts';
import type { KeelConfig } from '../../types/config.ts';

export const MANAGED_RULE_MARKER = '<!-- managed-by: agy-keel -->';
export const DEFAULT_RULES_DIR = join(GEMINI_DIR, 'config', 'rules');
export const DEFAULT_MANAGED_RULE_FILE = join(DEFAULT_RULES_DIR, 'keel-session-rules.md');

export interface ManagedRulesStatus {
  active: boolean;
  filePath: string;
  stageProgress: boolean;
  parallelRead: boolean;
  hasAgyFast: boolean;
  hookReady: boolean;
  bytes: number;
  preview: string;
}

export function detectAgyFastInstalled(pluginsDir = PLUGINS_DIR): boolean {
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
      '## Stage Progress Reporting (Codex-Style Visible Commentary)',
      '- MANDATORY on any task requiring 2+ tool calls (coding, debugging, research, or verification): output a concise **visible assistant message** directly to the user alongside your tool calls — never hide stage updates solely inside collapsed thinking blocks or `update_focus`/`update_steps` pills.',
      '- Follow this concrete cadence in the user\'s language:',
      '  1. **Before your first tool batch**: write 1 concise sentence stating what you are about to inspect or execute.',
      '  2. **At every stage transition** (investigation -> editing, editing -> testing/verification, or pivoting after a key finding): write 1-2 factual sentences alongside the next tool call summarizing what was just confirmed/completed and what comes next.',
      '- Keep updates concrete (mention key files, root causes, or commands) and concise. Skip commentary only on trivial single-lookup or pure Q&A replies.',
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

export function buildSessionRuleHookReminder({
  stageProgress,
  parallelRead,
  hasAgyFast = false
}: {
  stageProgress: boolean;
  parallelRead: boolean;
  hasAgyFast?: boolean;
}): string {
  const parts: string[] = [];
  if (stageProgress) {
    parts.push(
      'Stage Progress Reporting (MANDATORY on tasks with 2+ tool calls): emit a concise 1-2 sentence visible assistant message in the user\'s language alongside your first tool batch (stating entry point) and at each major stage transition (what was just finished/found and what comes next) — do NOT put progress updates only inside hidden thinking blocks or `update_focus` pills.'
    );
  }
  if (parallelRead) {
    parts.push(
      hasAgyFast
        ? 'Parallel Reading: batch independent searches/checks with `agy-fast` and parallel `read_file` calls in the same turn.'
        : 'Parallel Reading: batch independent read-only searches and file reads in the same turn.'
    );
  }
  return parts.length ? `[Keel Active Session Rules]\n- ${parts.join('\n- ')}` : '';
}

export function syncManagedSessionRules(
  config: KeelConfig,
  opts: { ruleFilePath?: string; pluginsDir?: string } = {}
): ManagedRulesStatus {
  const filePath = opts.ruleFilePath || DEFAULT_MANAGED_RULE_FILE;
  const hasAgyFast = detectAgyFastInstalled(opts.pluginsDir);
  const hookReady = existsSync(join(PLUGIN_ROOT, 'hooks.json'));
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
    return { active: false, filePath, stageProgress: false, parallelRead: false, hasAgyFast, hookReady, bytes: 0, preview: '' };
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

  return { active: true, filePath, stageProgress, parallelRead, hasAgyFast, hookReady, bytes, preview: content };
}

export function readManagedRulesStatus(
  config: KeelConfig,
  opts: { ruleFilePath?: string; pluginsDir?: string } = {}
): ManagedRulesStatus {
  const filePath = opts.ruleFilePath || DEFAULT_MANAGED_RULE_FILE;
  const hasAgyFast = detectAgyFastInstalled(opts.pluginsDir);
  const hookReady = existsSync(join(PLUGIN_ROOT, 'hooks.json'));
  let active = false;
  let bytes = 0;
  let preview = '';
  try {
    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8');
      if (content.includes(MANAGED_RULE_MARKER)) {
        active = true;
        bytes = Buffer.byteLength(content, 'utf8');
        preview = content;
      }
    }
  } catch {}
  return {
    active,
    filePath,
    stageProgress: active && Boolean(config.ux.stageProgressRule),
    parallelRead: active && Boolean(config.ux.parallelReadRule),
    hasAgyFast,
    hookReady,
    bytes,
    preview
  };
}

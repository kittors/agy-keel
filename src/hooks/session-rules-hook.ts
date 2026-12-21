import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_PATH, KEEL_DATA_DIR, PLUGINS_DIR } from '../core/paths.ts';
import { buildSessionRuleHookReminder, detectAgyFastInstalled } from '../modules/workspace/rules-manager.ts';

export interface PreInvocationHookInput {
  conversationId?: string;
  invocationNum?: number;
  initialNumSteps?: number;
  lastUserInput?: string;
  hookEventName?: string;
}

export interface HookInjectOutput {
  injectSteps?: Array<{ systemMessage: { systemMessage: string } }>;
}

interface HookConvRecord {
  lastStep: number;
  ruleSig: string;
  updatedAt: number;
}

type HookStateMap = Record<string, HookConvRecord>;

const REFRESH_STEP_INTERVAL = 24;
const MAX_TRACKED_CONVS = 48;
export const DEFAULT_HOOK_STATE_PATH = join(KEEL_DATA_DIR, 'rule-hook-state.json');

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function saveStateSafe(filePath: string, state: HookStateMap): void {
  try {
    const entries = Object.entries(state)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, MAX_TRACKED_CONVS);
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
    writeFileSync(filePath, `${JSON.stringify(Object.fromEntries(entries))}\n`, { mode: 0o600 });
  } catch {}
}

export function evaluateSessionRulesHook(
  input: PreInvocationHookInput,
  opts: {
    configPath?: string;
    statePath?: string;
    pluginsDir?: string;
    nowMs?: number;
    refreshIntervalSteps?: number;
  } = {}
): HookInjectOutput {
  const invocationNum = Number(input?.invocationNum ?? 1);
  // 仅在每个用户请求的第 1 次模型调用前稀疏评估，绝不在工具循环中间插入系统消息破坏 Prompt Cache
  if (invocationNum > 1) return {};

  const configPath = opts.configPath || CONFIG_PATH;
  const rawCfg = readJsonSafe<{
    modules?: { workspaceUx?: boolean };
    ux?: { builtinSessionRules?: boolean; stageProgressRule?: boolean; parallelReadRule?: boolean };
  } | null>(configPath, null);

  if (!rawCfg || rawCfg.modules?.workspaceUx === false) return {};
  const ux = rawCfg.ux;
  if (!ux?.builtinSessionRules) return {};
  const stageProgress = ux.stageProgressRule !== false;
  const parallelRead = ux.parallelReadRule !== false;
  if (!stageProgress && !parallelRead) return {};

  const hasAgyFast = detectAgyFastInstalled(opts.pluginsDir || PLUGINS_DIR);
  const reminder = buildSessionRuleHookReminder({ stageProgress, parallelRead, hasAgyFast });
  if (!reminder) return {};

  const convId = String(input?.conversationId || '').trim();
  const initialSteps = Math.max(0, Math.floor(Number(input?.initialNumSteps) || 0));
  const ruleSig = `${stageProgress ? 'S' : ''}${parallelRead ? 'P' : ''}${hasAgyFast ? 'F' : ''}:v2`;
  const statePath = opts.statePath || DEFAULT_HOOK_STATE_PATH;
  const nowMs = opts.nowMs ?? Date.now();
  const interval = Math.max(4, opts.refreshIntervalSteps ?? REFRESH_STEP_INTERVAL);

  const state: HookStateMap = convId ? readJsonSafe<HookStateMap>(statePath, {}) : {};
  const prev = convId ? state[convId] : undefined;

  // 新会话起点（initialNumSteps === 0）已通过 <user_rules> 完整载入托管规则，记录基线不重复注入
  if (initialSteps === 0 && !prev) {
    if (convId) {
      state[convId] = { lastStep: 0, ruleSig, updatedAt: nowMs };
      saveStateSafe(statePath, state);
    }
    return {};
  }

  // 触发注入：1) 老会话热激活（从未按当前规则签名注入过）或 2) 长对话达到稀疏保活步数间隔
  const needsHotActivate = !prev || prev.ruleSig !== ruleSig;
  const needsLongRefresh = prev ? (initialSteps - prev.lastStep) >= interval : false;
  if (!needsHotActivate && !needsLongRefresh) return {};

  if (convId) {
    state[convId] = { lastStep: initialSteps, ruleSig, updatedAt: nowMs };
    saveStateSafe(statePath, state);
  }

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: reminder
        }
      }
    ]
  };
}

function runCli(): void {
  let raw = '';
  try {
    raw = readFileSync(0, 'utf8').trim();
  } catch {
    process.stdout.write('{}\n');
    return;
  }
  try {
    const input = raw ? (JSON.parse(raw) as PreInvocationHookInput) : {};
    const out = evaluateSessionRulesHook(input);
    process.stdout.write(`${JSON.stringify(out)}\n`);
  } catch {
    process.stdout.write('{}\n');
  }
}

function isDirectEntry(): boolean {
  if (!process.argv[1]) return false;
  const samePath = (a: string, b: string) =>
    process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  try {
    return samePath(realpathSync(resolve(process.argv[1])), realpathSync(fileURLToPath(import.meta.url)));
  } catch {
    return samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url));
  }
}

if (isDirectEntry()) runCli();

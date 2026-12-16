import { basename } from 'node:path';
import { parseIsoMs } from './transcript-parser.ts';

const CREATED_AT_RE = /(?:^|[\s\n])Created At:\s*(\S+)/i;
const COMPLETED_AT_RE = /(?:^|[\s\n])Completed At:\s*(\S+)/i;
const EXIT_ERR_RE = /Command exited with code ([1-9]\d*)/i;

export type ProgressItemCategory = 'read' | 'edit' | 'search' | 'command' | 'subagent' | 'web' | 'ask' | 'think' | 'other';
export type ProgressStepStatus = 'running' | 'waiting' | 'done' | 'error';

export interface TaskPlanStep {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'skipped' | 'failed';
}

export interface RawToolCall {
  name?: string;
  args?: Record<string, unknown>;
}

export interface RawTranscriptStep {
  type?: string;
  status?: string;
  step_index?: number;
  created_at?: string;
  content?: unknown;
  thinking?: unknown;
  tool_calls?: RawToolCall[];
}

export function unwrapVal(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const s = raw.trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    try { return JSON.parse(s); } catch { return s; }
  }
  return s;
}

export function unwrapStr(raw: unknown): string {
  const v = unwrapVal(raw);
  return typeof v === 'string' ? v.trim() : '';
}

export function cleanPrompt(raw: unknown): string {
  return String(raw || '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function shortPathName(p: string): string {
  const norm = p.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!norm) return '';
  return basename(norm) || norm;
}

export function describeToolAction(
  call: RawToolCall,
  isEn: boolean
): { category: ProgressItemCategory; verb: string; target: string; detail: string } {
  const name = String(call?.name || '');
  const args = call?.args || {};
  const summary = unwrapStr(args.toolSummary);

  if (/^ask_question$/i.test(name)) {
    const qs = unwrapVal(args.questions);
    const firstQ = Array.isArray(qs) && qs[0] && typeof qs[0] === 'object' ? String((qs[0] as Record<string, unknown>).question || '') : '';
    return {
      category: 'ask',
      verb: isEn ? 'Waiting' : '等待确认',
      target: (firstQ || (isEn ? 'User input' : '等待你的回复')).slice(0, 48),
      detail: firstQ || ''
    };
  }
  if (/read_file|read_slices|quick_outline/i.test(name)) {
    const p = unwrapStr(args.Path || args.path);
    const paths = unwrapVal(args.paths);
    const start = unwrapVal(args.StartLine);
    const end = unwrapVal(args.EndLine);
    const range = start && end ? `:${start}-${end}` : '';
    if (p) return { category: 'read', verb: isEn ? 'Read' : '读取', target: `${shortPathName(p)}${range}`, detail: `${p}${range}` };
    if (Array.isArray(paths) && paths.length > 0) {
      const first = shortPathName(String(paths[0] || ''));
      const tgt = paths.length > 1 ? `${first} +${paths.length - 1}` : first;
      return { category: 'read', verb: isEn ? 'Outline' : '大纲', target: tgt, detail: summary || tgt };
    }
    return { category: 'read', verb: isEn ? 'Read' : '读取', target: summary || name, detail: summary };
  }
  if (/edit_file|write_file|apply_edits/i.test(name)) {
    const p = unwrapStr(args.Path || args.path);
    const edits = unwrapVal(args.edits);
    const verb = /write_file/i.test(name) ? (isEn ? 'Write' : '写入') : (isEn ? 'Edit' : '修改');
    if (p) return { category: 'edit', verb, target: shortPathName(p), detail: p };
    if (Array.isArray(edits) && edits.length > 0) {
      const firstPath = String((edits[0] as Record<string, unknown>)?.path || '');
      const first = shortPathName(firstPath);
      const tgt = edits.length > 1
        ? (isEn ? `${first || 'files'} (${edits.length})` : `${first || '文件'} 等 ${edits.length} 处`)
        : (first || summary);
      return { category: 'edit', verb, target: tgt, detail: summary || firstPath };
    }
    return { category: 'edit', verb, target: summary || name, detail: summary };
  }
  if (/batch_search|grep|search_web|find_by_name|list_dir/i.test(name)) {
    if (/search_web/i.test(name)) {
      const q = unwrapStr(args.query);
      return { category: 'web', verb: isEn ? 'Web' : '网页检索', target: q.slice(0, 44) || (isEn ? 'Search' : '搜索'), detail: q };
    }
    const qs = unwrapVal(args.queries);
    const firstPat = Array.isArray(qs) && qs[0] && typeof qs[0] === 'object' ? String((qs[0] as Record<string, unknown>).pattern || '') : '';
    const qStr = unwrapStr(args.Query || args.pattern || firstPat);
    const tgt = summary || (Array.isArray(qs) && qs.length > 1
      ? (isEn ? `${qs.length} queries` : `并行 ${qs.length} 项`)
      : qStr.slice(0, 40));
    return { category: 'search', verb: isEn ? 'Search' : '检索', target: tgt || name, detail: qStr || summary };
  }
  if (/run_command|run_checks|manage_task/i.test(name)) {
    const cmd = unwrapStr(args.CommandLine);
    const cmds = unwrapVal(args.commands);
    const act = unwrapStr(args.Action);
    const tgt = summary
      || (Array.isArray(cmds) && cmds.length > 0 ? (isEn ? `${cmds.length} checks` : `${cmds.length} 项检查`) : '')
      || (cmd ? cmd.replace(/\s+/g, ' ').slice(0, 42) : '')
      || (act ? `task:${act}` : name);
    return { category: 'command', verb: isEn ? 'Run' : '执行', target: tgt, detail: cmd || summary };
  }
  if (/invoke_subagent|send_message|manage_subagents|run_workflow|swarm/i.test(name)) {
    const role = unwrapStr(args.Role || args.Description || args.TypeName || args.action);
    const labelMap: Record<string, [string, string]> = {
      send_message: ['Message agent', '通知子代理'],
      invoke_subagent: ['Subagent', '派发子代理'],
      manage_subagents: ['Manage agents', '管理子代理'],
      run_workflow: ['Workflow', '执行工作流'],
      swarm: ['Swarm', '协同分派']
    };
    const [enFb, zhFb] = labelMap[name.toLowerCase()] || ['Agent', '子代理'];
    const verb = /^send_message$/i.test(name) ? (isEn ? 'Notify' : '协作') : (isEn ? 'Agent' : '子代理');
    return { category: 'subagent', verb, target: (role || summary || (isEn ? enFb : zhFb)).slice(0, 42), detail: role || summary };
  }
  const cleanName = name.replace(/^mcp_[^_]+_/, '').slice(0, 32);
  return { category: 'other', verb: isEn ? 'Call' : '调用', target: (summary || cleanName || 'tool').slice(0, 42), detail: summary || name };
}

export function parseGenericTiming(step: RawTranscriptStep): { createdMs: number | null; completedMs: number | null; isError: boolean } {
  const head = typeof step.content === 'string' ? step.content.slice(0, 420) : '';
  const createdMs = parseIsoMs(head.match(CREATED_AT_RE)?.[1]?.trim()) ?? parseIsoMs(step.created_at);
  const completedMs = parseIsoMs(head.match(COMPLETED_AT_RE)?.[1]?.trim()) ?? parseIsoMs(step.created_at);
  const st = String(step.status || '').toUpperCase();
  const isError = st === 'ERROR' || st === 'FAILED' || EXIT_ERR_RE.test(head);
  return { createdMs, completedMs, isError };
}

export function parsePlanStepsArg(raw: unknown): TaskPlanStep[] | null {
  const arr = unwrapVal(raw);
  if (!Array.isArray(arr)) return null;
  const out: TaskPlanStep[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title || '').trim();
    const status = String(rec.status || 'pending').trim();
    if (!title) continue;
    const safeStatus = (['pending', 'in_progress', 'done', 'skipped', 'failed'].includes(status) ? status : 'pending') as TaskPlanStep['status'];
    out.push({ title: title.slice(0, 96), status: safeStatus });
  }
  return out;
}

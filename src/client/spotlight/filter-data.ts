import type { SpotlightDockFilter, SpotlightSession } from './state.ts';

export const STANDALONE_PROJECT_KEY = '__standalone__';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTSIDE_PROJECT_RE = /^outside[\s-]+of[\s-]+project$/i;

export interface HostProjectEntry {
  id: string;
  name: string;
}

export interface ProjectGroupedSessions {
  projectKey: string;
  projectName: string;
  isStandalone: boolean;
  sessions: SpotlightSession[];
}

interface RawHostSummaryItem {
  summary?: string;
  status?: number | string;
  notFullyIdle?: boolean;
  hasRunningSubagents?: boolean;
  hasActiveChildren?: boolean;
  waitingSteps?: unknown[];
  backgroundTaskCount?: number;
  archived?: boolean;
  deleted?: boolean;
  lastUserInputTime?: unknown;
  createdTime?: unknown;
  lastModifiedTime?: unknown;
  annotations?: { title?: string; sideQuestionCascadeIds?: string[] };
  trajectoryMetadata?: { parentConversationId?: string; rootConversationId?: string; nestingDepth?: number; projectId?: string };
  workspaces?: Array<{ workspaceFolderAbsoluteUri?: string; gitRootAbsoluteUri?: string }>;
}

function parseProtoMs(ts: unknown): number | null {
  if (ts == null) return null;
  if (typeof ts === 'number') return Number.isFinite(ts) && ts > 1e11 ? ts : null;
  if (typeof ts === 'string') {
    const s = ts.trim();
    const n = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
    return Number.isFinite(n) && n > 1e11 ? n : null;
  }
  if (typeof ts === 'object') {
    const r = ts as { seconds?: number | string | bigint; nanos?: number | string };
    const sec = r.seconds != null ? Number(r.seconds) : Number.NaN;
    if (Number.isFinite(sec) && sec > 1e8) return Math.floor(sec * 1000 + (Number(r.nanos) || 0) / 1e6);
  }
  return null;
}

function folderNameFromUri(uri: unknown): string {
  const s = String(uri || '').trim();
  if (!s) return '';
  try {
    const seg = decodeURIComponent(s).replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || '';
    return seg && !UUID_RE.test(seg) ? seg : '';
  } catch { return ''; }
}

const cleanProjName = (raw: string): string => {
  const s = raw.trim();
  return !s || OUTSIDE_PROJECT_RE.test(s) || UUID_RE.test(s) ? '' : s;
};
const cleanTitle = (raw: string): string => raw.replace(/[\s✓✔✅]+$/u, '').trim();
const statusPriority = (st: string): number => (st === 'waiting' ? 0 : st === 'running' ? 1 : st === 'cancelling' ? 2 : st === 'completed' ? 3 : 4);

export function extractHostCatalogSessions(
  summaries: unknown,
  projects: HostProjectEntry[],
  overlayById: Map<string, SpotlightSession>,
  nowMs: number
): { sessions: SpotlightSession[]; projectOrder: Map<string, number> } {
  const pNames = new Map<string, string>();
  const projectOrder = new Map<string, number>();
  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    if (!p?.id || OUTSIDE_PROJECT_RE.test(String(p.id))) continue;
    const nm = cleanProjName(String(p.name || ''));
    if (nm) { pNames.set(p.id, nm); projectOrder.set(p.id, i); }
  }
  const merged = new Map<string, SpotlightSession>();
  for (const [id, ov] of overlayById.entries()) {
    const op = ov.projectId && !OUTSIDE_PROJECT_RE.test(ov.projectId) ? ov.projectId : '';
    const pid = cleanProjName(op) || (op && pNames.has(op)) ? op : '';
    const pn = (op && pNames.get(op)) || cleanProjName(ov.projectName || '') || cleanProjName(op);
    merged.set(id, { ...ov, title: cleanTitle(ov.title || '') || ov.title, projectId: pid, projectName: pn });
  }
  if (summaries && typeof summaries === 'object') {
    const entries: Array<[string, RawHostSummaryItem]> = summaries instanceof Map ? [...summaries.entries()] : Object.entries(summaries as Record<string, RawHostSummaryItem>);
    const skip = new Set<string>();
    for (const [, raw] of entries) {
      const sq = raw?.annotations?.sideQuestionCascadeIds;
      if (Array.isArray(sq)) for (const sid of sq) if (typeof sid === 'string' && sid) skip.add(sid);
    }
    for (const [id, raw] of entries) {
      if (!id || !raw || typeof raw !== 'object' || skip.has(id) || raw.archived || raw.deleted) continue;
      const meta = raw.trajectoryMetadata;
      if (meta?.parentConversationId || Number(meta?.nestingDepth || 0) > 0 || (meta?.rootConversationId && meta.rootConversationId !== id)) continue;
      const rp = String(meta?.projectId || '').trim();
      const ws = folderNameFromUri(raw.workspaces?.[0]?.workspaceFolderAbsoluteUri || raw.workspaces?.[0]?.gitRootAbsoluteUri);
      const mn = (rp && !OUTSIDE_PROJECT_RE.test(rp) && pNames.get(rp)) || cleanProjName(rp) || ws;
      const title = cleanTitle(String(raw.annotations?.title || raw.summary || ''));
      const mod = parseProtoMs(raw.lastModifiedTime) || parseProtoMs(raw.createdTime) || 0;
      const stMs = parseProtoMs(raw.lastUserInputTime) || parseProtoMs(raw.createdTime);
      const ex = merged.get(id);
      if (ex) {
        if (!ex.projectName && mn) ex.projectName = mn;
        if (!ex.projectId && rp && !OUTSIDE_PROJECT_RE.test(rp)) ex.projectId = rp;
        if ((!ex.title || ex.title === id || ex.title === id.slice(0, 12)) && title) ex.title = title;
        if (!ex.updatedAtMs && mod) ex.updatedAtMs = mod;
        continue;
      }
      if (!title && !mod) continue;
      const w = Array.isArray(raw.waitingSteps) && raw.waitingSteps.length > 0;
      const r = raw.status === 2 || raw.status === 'CASCADE_RUN_STATUS_RUNNING' || raw.status === 'RUN_STATE_RUNNING' || Boolean(raw.hasRunningSubagents || raw.hasActiveChildren || raw.notFullyIdle);
      merged.set(id, {
        id, title: title || id.slice(0, 12), projectId: OUTSIDE_PROJECT_RE.test(rp) ? '' : rp, projectName: mn,
        status: w ? 'waiting' : (r ? 'running' : 'idle'), activityKind: w ? 'waiting' : (r ? 'main' : 'idle'),
        activeTurnStartedAtMs: r || w ? (stMs || nowMs) : null, backgroundTasks: Number(raw.backgroundTaskCount || 0),
        subagents: raw.hasRunningSubagents ? 1 : 0, updatedAtMs: mod, lastActivityAtMs: mod
      });
    }
  }
  return { sessions: [...merged.values()], projectOrder };
}

export function groupSessionsByProject({
  sessions,
  filter,
  query,
  projectOrder,
  standaloneLabel,
  maxItems = 120
}: {
  sessions: SpotlightSession[];
  filter: SpotlightDockFilter;
  query: string;
  projectOrder: Map<string, number>;
  standaloneLabel: string;
  maxItems?: number;
}): { groups: ProjectGroupedSessions[]; totalMatched: number } {
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered: SpotlightSession[] = [];
  for (const s of sessions) {
    if (!s?.id) continue;
    if (filter === 'todo' && s.status !== 'waiting' && s.status !== 'completed') continue;
    if (filter === 'running' && s.status !== 'running' && s.status !== 'cancelling') continue;
    if (tokens.length) {
      const hay = `${s.title || ''} ${s.projectName || ''} ${s.currentStage || s.stage || ''}`.toLowerCase();
      if (!tokens.every(tok => hay.includes(tok))) continue;
    }
    filtered.push(s);
  }
  const tsOf = (x?: SpotlightSession) => Number(x?.completedAtMs || x?.activeTurnStartedAtMs || x?.updatedAtMs || x?.lastActivityAtMs || 0);
  filtered.sort((a, b) => (statusPriority(a.status) - statusPriority(b.status)) || (tsOf(b) - tsOf(a)) || a.id.localeCompare(b.id));
  const map = new Map<string, ProjectGroupedSessions>();
  for (const s of filtered.slice(0, maxItems)) {
    const pName = cleanProjName(s.projectName || '');
    const isStandalone = !pName;
    const key = isStandalone ? STANDALONE_PROJECT_KEY : (s.projectId && projectOrder.has(s.projectId) ? s.projectId : `name:${pName.toLowerCase()}`);
    let grp = map.get(key);
    if (!grp) map.set(key, grp = { projectKey: key, projectName: isStandalone ? standaloneLabel : pName, isStandalone, sessions: [] });
    grp.sessions.push(s);
  }
  const groups = [...map.values()].sort((a, b) => {
    if (a.isStandalone !== b.isStandalone) return a.isStandalone ? 1 : -1;
    const pd = Math.min(...a.sessions.map(s => statusPriority(s.status))) - Math.min(...b.sessions.map(s => statusPriority(s.status)));
    if (pd) return pd;
    const od = (projectOrder.get(a.projectKey) ?? 9999) - (projectOrder.get(b.projectKey) ?? 9999);
    return od || (tsOf(b.sessions[0]) - tsOf(a.sessions[0]));
  });
  return { groups, totalMatched: filtered.length };
}

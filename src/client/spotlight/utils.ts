import type { SpotlightSession } from './state.ts';
import { spRt } from './state.ts';

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPAQUE_HEX_ID_RE = /^[0-9a-f]{24,}$/i;

export function spClampMs(ms: unknown): number {
  const n = Number(ms);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function spFormatCompact(ms: unknown): string {
  const totalSec = Math.floor(spClampMs(ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function spFormatHuman(ms: unknown, isEn: boolean): string {
  const totalSec = Math.floor(spClampMs(ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return isEn ? `${h}h ${m}m ${s}s` : `${h} 小时 ${m} 分 ${s} 秒`;
  if (m > 0) return isEn ? `${m}m ${s}s` : `${m} 分 ${s} 秒`;
  return isEn ? `${s}s` : `${s} 秒`;
}

export function spFormatClock(tsMs: unknown, nowMs: number): string {
  const ts = Number(tsMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const now = new Date(nowMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function spFormatTokens(val: unknown, unit: string): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (unit === 'zh') {
    if (n >= 1e8) return `${(n / 1e8).toFixed(2).replace(/\.00$/, '')} 亿`;
    if (n >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, '')} 万`;
    return String(Math.round(n));
  }
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

export function spFormatCost(usd: unknown, currency: string, hasTokens: boolean): string {
  if (usd === null || usd === undefined || usd === '') return '—';
  const raw = Number(usd);
  if (!Number.isFinite(raw) || raw < 0) return '—';
  const isCny = currency === 'CNY';
  const n = isCny ? raw * 7.22 : raw;
  const sym = isCny ? '¥' : '$';
  if (n === 0) return hasTokens ? `${sym}0.00` : '—';
  if (n < 0.01) return `${sym}${n.toFixed(4)}`;
  if (n < 10) return `${sym}${n.toFixed(2)}`;
  return `${sym}${n.toFixed(1)}`;
}

export function spFormatTtft(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}ms`;
}

export function spShortModelLabel(name: unknown): string {
  const raw = String(name || '').trim();
  if (!raw) return '';
  return raw.replace(/\s*\((?:XHigh|Extra High|High|Medium|Low|Thinking)\)\s*$/i, '').trim();
}

export function spFormatAgo(tsMs: unknown, nowMs: number, isEn: boolean): string {
  const ts = Number(tsMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (sec < 60) return isEn ? 'now' : '刚刚';
  const min = Math.floor(sec / 60);
  if (min < 60) return isEn ? `${min}m` : `${min}分前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return isEn ? `${hr}h` : `${hr}时前`;
  const d = Math.floor(hr / 24);
  return isEn ? `${d}d` : `${d}天前`;
}

export function spFormatReadableProject(session: SpotlightSession | null | undefined): string {
  const candidate = String(session?.projectName || session?.projectId || '').trim();
  if (!candidate || UUID_LIKE_RE.test(candidate) || OPAQUE_HEX_ID_RE.test(candidate) || /^outside[\s-]+of[\s-]+project$/i.test(candidate)) return '';
  return candidate;
}

export function spIsInteractiveEl(el: Element | null, root: Element | null): boolean {
  for (let cur = el; cur && cur !== root; cur = cur.parentElement) {
    const tag = String(cur.tagName || '').toUpperCase();
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
    if (cur.getAttribute?.('role') === 'button') return true;
  }
  return false;
}

export function spCopyText(isEn: boolean) {
  return {
    running: isEn ? 'Running' : '执行中',
    background: isEn ? 'Background' : '后台任务',
    waiting: isEn ? 'Waiting' : '待询问',
    cancelling: isEn ? 'Stopping' : '停止中',
    completed: isEn ? 'Completed' : '已完成',
    idle: isEn ? 'Idle' : '已完成',
    dockTitle: isEn ? 'Active' : '活跃会话',
    dockPopoverTip: isEn ? 'Click to jump' : '点击跳转',
    tabAll: isEn ? 'All' : '全部',
    tabTodo: isEn ? 'Todo' : '待办',
    tabRunning: isEn ? 'Running' : '运行',
    markAllRead: isEn ? 'Read all' : '全部已读',
    markReadTip: isEn ? 'Mark as read' : '标记已读',
    emptyAll: isEn ? 'No active or pending sessions' : '当前暂无运行或待办会话',
    emptyTodo: isEn ? 'All caught up' : '所有待办均已处理',
    emptyRunning: isEn ? 'No running sessions' : '当前没有运行中的会话',
    recentHint: isEn ? 'Recent' : '最近活动',
    activeLabel: isEn ? 'Elapsed' : '已执行',
    pausedLabel: isEn ? 'Paused' : '已暂停',
    lastLabel: isEn ? 'Last turn' : '上次耗时',
    totalTokensLabel: isEn ? 'Tokens' : '总 Token',
    cacheHitLabel: isEn ? 'Cache Hit' : '缓存命中',
    costLabel: isEn ? 'Est. Cost' : '估算费用',
    avgSpeedLabel: isEn ? 'Avg Speed' : '平均速度',
    inOutSub: (inp: string, out: string) => (isEn ? `In ${inp} · Out ${out}` : `入 ${inp} · 出 ${out}`),
    cacheReadSub: (val: string) => (isEn ? `Cached ${val}` : `缓存 ${val}`),
    reqSub: (n: number) => (isEn ? `${n} reqs` : `${n} 次请求`),
    ttftSub: (val: string) => `TTFT ${val}`,
    pendingTelemetry: isEn ? 'Waiting for first response telemetry…' : '等待首轮响应统计 Token 与吞吐速度…',
    startedAt: isEn ? 'Started' : '开始于',
    updatedAt: isEn ? 'Updated' : '更新于',
    bgFallbackStage: isEn ? 'Waiting for background task' : '等待后台任务完成',
    turnSummary: (turn: number) => (isEn ? `Turn ${turn || 1}` : `第 ${turn || 1} 轮`)
  };
}

function parseOpaqueRgb(bgStr: string): string {
  const trimmed = String(bgStr || '').trim();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return '';
  const m = trimmed.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (m) {
    let alpha = 1;
    if (m[4] !== undefined) alpha = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (!Number.isFinite(alpha) || alpha < 0.92) return '';
    return `rgb(${Math.round(Number(m[1]))}, ${Math.round(Number(m[2]))}, ${Math.round(Number(m[3]))})`;
  }
  try {
    if (!spRt.colorProbeCtx) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      spRt.colorProbeCtx = canvas.getContext('2d', { willReadFrequently: true }) || null;
    }
    if (spRt.colorProbeCtx) {
      spRt.colorProbeCtx.clearRect(0, 0, 1, 1);
      spRt.colorProbeCtx.fillStyle = 'rgba(0, 0, 0, 0)';
      spRt.colorProbeCtx.fillStyle = trimmed;
      spRt.colorProbeCtx.fillRect(0, 0, 1, 1);
      const data = spRt.colorProbeCtx.getImageData(0, 0, 1, 1).data;
      if (data[3] >= 235) return `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
    }
  } catch {}
  return '';
}

export function spSyncOpaqueSidebarBase(sampleRow: Element | null, force = false): void {
  const rootEl = document.documentElement;
  const rootCs = getComputedStyle(rootEl);
  const bodyBg = document.body ? (getComputedStyle(document.body)?.backgroundColor || '') : '';
  const themeKey = [
    rootEl.className,
    rootEl.dataset.theme || '',
    document.body?.className || '',
    rootCs.colorScheme || '',
    rootCs.getPropertyValue('--sidebar').trim(),
    rootCs.getPropertyValue('--background').trim(),
    bodyBg
  ].join('|');
  const nowMs = Date.now();
  const themeChanged = Boolean(spRt.lastThemeKey && themeKey !== spRt.lastThemeKey);
  if (!force && !themeChanged && spRt.lastOpaqueBaseSyncMs > 0 && nowMs - spRt.lastOpaqueBaseSyncMs < 1500) return;
  spRt.lastThemeKey = themeKey;
  spRt.lastOpaqueBaseSyncMs = nowMs;

  let cur: Element | null = sampleRow?.parentElement || document.querySelector('[data-testid="sidebar"], aside, nav') || document.body;
  let resolved = '';
  while (cur) {
    const bg = getComputedStyle(cur)?.backgroundColor || '';
    const opaque = parseOpaqueRgb(bg);
    if (opaque) { resolved = opaque; break; }
    cur = cur.parentElement;
  }
  if (!resolved) {
    const isDark = rootEl.classList.contains('dark') || rootEl.dataset.theme === 'dark' || document.body?.classList?.contains('dark') || rootCs.colorScheme === 'dark';
    resolved = isDark ? '#18191d' : '#f7f7f8';
  }
  if (rootEl.style.getPropertyValue('--agy-sp-opaque-base').trim() !== resolved) {
    rootEl.style.setProperty('--agy-sp-opaque-base', resolved);
  }
  if (themeChanged) {
    setTimeout(() => { if (!spRt.destroyed) spSyncOpaqueSidebarBase(null, true); }, 260);
  }
}

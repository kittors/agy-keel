import type { HealthAlertDetail, HealthAlertMetric, HealthAlertSubItem, MemorySnapshot } from '../../types/memory.ts';

export interface FdHotspotSummaryItem {
  conversationId: string;
  pngCount: number;
  sizeMb: number;
  idleHours: number;
  meetsThreshold: boolean;
  eligible: boolean;
}

export interface FdHotspotsSummary {
  brainHotspots: FdHotspotSummaryItem[];
  eligibleBrainCount: number;
  eligibleBrainPngCount?: number;
  eligibleBrainMb?: number;
  cliDbCount?: number;
  cliTotalMb?: number;
  staleCliDbsCount: number;
  staleCliDbsMb: number;
}

export interface EvaluateHealthExtras {
  hotspots?: FdHotspotsSummary | null;
  convSummaryMap?: Map<string, { title?: string; projectName?: string }> | null;
  rendererPages?: { pages?: Array<{ title?: string; kind?: string; usedMb?: number; domNodes?: number }> } | null;
}

export function fmtAlertMb(mb: number): string {
  const v = Number(mb) || 0;
  return v >= 1024 ? `${(v / 1024).toFixed(2)} GB` : `${Math.round(v)} MB`;
}

export function fmtAlertInt(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US');
}

export function fmtIdleHours(hours: number): string {
  const h = Number(hours) || 0;
  if (h >= 24) return `闲置 ${(h / 24).toFixed(1).replace(/\.0$/, '')} 天`;
  if (h >= 1) return `闲置 ${h.toFixed(1).replace(/\.0$/, '')} 小时`;
  return `闲置 ${Math.max(1, Math.round(h * 60))} 分钟`;
}

export function fmtEtimeShort(etime: string): string {
  const s = String(etime || '').trim();
  if (!s) return '--';
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(s);
  if (!m) return s;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${mins} 分`;
  return `${Math.max(1, mins)} 分钟`;
}

export function resolveConvLabel(
  cid: string,
  convSummaryMap?: Map<string, { title?: string; projectName?: string }> | null
): { title: string; projectName: string } {
  const rec = convSummaryMap?.get(cid);
  const rawTitle = String(rec?.title || '').trim();
  const projectName = String(rec?.projectName || '').trim();
  return { title: rawTitle || `会话 ${cid.slice(0, 8)}`, projectName };
}

export function buildLsMemMetrics(
  ls: NonNullable<MemorySnapshot['language_server']>,
  isCrit: boolean,
  activeLimitMb: number,
  growth: number
): HealthAlertMetric[] {
  const metrics: HealthAlertMetric[] = [
    { label: '当前占用', value: fmtAlertMb(ls.mem_mb), tone: isCrit ? 'crit' : 'warn' },
    { label: '物理 RSS', value: fmtAlertMb(ls.rss_mb) }
  ];
  if ((ls.cmprs_mb || 0) >= 8) metrics.push({ label: '压缩内存', value: fmtAlertMb(ls.cmprs_mb) });
  if ((ls.open_conv_db_count || 0) >= 10) {
    metrics.push({ label: '常驻库', value: `${ls.open_conv_db_count} 个`, tone: (ls.open_conv_db_count || 0) >= 100 ? 'warn' : undefined });
  }
  metrics.push({
    label: '启动上限',
    value: activeLimitMb > 0 ? `${(activeLimitMb / 1024).toFixed(1).replace(/\.0$/, '')} GB` : '未配置',
    tone: activeLimitMb > 0 ? 'ok' : 'warn'
  });
  if (Number.isFinite(growth)) {
    const g = Math.round(growth);
    metrics.push({
      label: '内存增速',
      value: Math.abs(g) < 10 ? '走势平稳' : `${g > 0 ? '+' : ''}${g} MB/时`,
      tone: g >= 300 ? 'warn' : undefined
    });
  }
  if (ls.etime) metrics.push({ label: '运行时长', value: fmtEtimeShort(ls.etime) });
  return metrics;
}

export function buildFdAlertPayload(
  ls: NonNullable<MemorySnapshot['language_server']>,
  isCrit: boolean,
  lsFdsWarn: number,
  hotspots: FdHotspotsSummary | null,
  convSummaryMap: EvaluateHealthExtras['convSummaryMap']
): { detail: string; actionLabel: string; extra: Partial<HealthAlertDetail> } {
  const brainFds = ls.brain_fds || 0;
  const convDbFds = ls.conv_db_fds || 0;
  const openDbCount = ls.open_conv_db_count || 0;
  const cliFds = ls.cli_conv_fds || 0;
  const otherFds = Math.max(0, ls.total_fds - brainFds - convDbFds - cliFds);
  const metrics: HealthAlertMetric[] = [
    { label: '总打开数', value: `${fmtAlertInt(ls.total_fds)} / 10,240`, tone: isCrit ? 'crit' : 'warn' },
    { label: '会话目录', value: fmtAlertInt(brainFds), tone: brainFds >= 1200 ? 'warn' : undefined },
    { label: '记录库', value: openDbCount > 0 ? `${fmtAlertInt(convDbFds)} (${openDbCount}库)` : fmtAlertInt(convDbFds), tone: convDbFds >= 800 ? 'warn' : undefined }
  ];
  if (cliFds > 0) metrics.push({ label: 'CLI 库', value: fmtAlertInt(cliFds) });
  metrics.push({ label: '其他连接/管道', value: fmtAlertInt(otherFds) });

  const dbSummary = openDbCount > 0 ? `（含 ${openDbCount} 个常驻历史库与 ${fmtAlertInt(brainFds)} 个目录句柄）` : '';
  let detail = isCrit
    ? `核心引擎已打开 ${fmtAlertInt(ls.total_fds)} 个句柄逼近系统上限${dbSummary}，当前活跃任务可继续运行，空闲时重开应用可清空历史句柄。`
    : `核心引擎持有 ${fmtAlertInt(ls.total_fds)} 个句柄${dbSummary}；当前任务不受影响，空闲时重开应用可彻底释放已打开句柄。`;
  const items: HealthAlertSubItem[] = [];
  let hasArchivable = false;

  if (hotspots) {
    const eligibleList = hotspots.brainHotspots.filter(h => h.eligible);
    const eligibleMb = hotspots.eligibleBrainMb ?? eligibleList.reduce((sum, h) => sum + h.sizeMb, 0);
    const eligiblePngs = hotspots.eligibleBrainPngCount ?? eligibleList.reduce((sum, h) => sum + h.pngCount, 0);
    hasArchivable = hotspots.eligibleBrainCount > 0 || hotspots.staleCliDbsCount > 0;
    if (hotspots.eligibleBrainCount > 0) {
      metrics.push({ label: '可归档省磁盘', value: `${hotspots.eligibleBrainCount} 会话 · ${fmtAlertMb(eligibleMb)}`, tone: 'ok' });
    }
    if (hotspots.staleCliDbsCount > 0) {
      metrics.push({ label: '陈旧 CLI 库', value: `${hotspots.staleCliDbsCount} 个 · ${fmtAlertMb(hotspots.staleCliDbsMb)}`, tone: 'ok' });
    }
    if (hasArchivable) {
      const parts: string[] = [];
      if (hotspots.eligibleBrainCount > 0) {
        parts.push(`${hotspots.eligibleBrainCount} 个闲置高图会话（${fmtAlertInt(eligiblePngs)} 张 · ${fmtAlertMb(eligibleMb)}）`);
      }
      if (hotspots.staleCliDbsCount > 0) {
        parts.push(`${hotspots.staleCliDbsCount} 个陈旧 CLI 库（${fmtAlertMb(hotspots.staleCliDbsMb)}）`);
      }
      detail = `当前打开句柄已达预警线（${fmtAlertInt(lsFdsWarn)}）${dbSummary}，另检出 ${parts.join('与 ')} 可前往设置归档省磁盘；空闲时重开应用可清空历史句柄。`;
    } else {
      detail = `当前打开句柄已达预警线（${fmtAlertInt(lsFdsWarn)}）${dbSummary}；当前任务不受影响，空闲时重开应用即可清空历史句柄。`;
    }
    const ranked = [...hotspots.brainHotspots].sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return b.sizeMb - a.sizeMb || b.pngCount - a.pngCount;
    });
    for (const h of ranked.slice(0, 3)) {
      const { title, projectName } = resolveConvLabel(h.conversationId, convSummaryMap);
      const statusTag = h.eligible ? '可归档省磁盘' : (h.meetsThreshold ? '近期活跃' : '持续观察');
      items.push({
        title,
        meta: `${fmtAlertInt(h.pngCount)} 张 · ${fmtAlertMb(h.sizeMb)}`,
        sub: `${projectName ? `${projectName} · ` : ''}${fmtIdleHours(h.idleHours)} · ${statusTag}`,
        tone: h.eligible ? 'warn' : undefined
      });
    }
  }

  return {
    detail,
    actionLabel: hasArchivable ? '归档省磁盘' : '查看热点',
    extra: {
      actionType: 'settings',
      actionCat: 'memory',
      metrics,
      items: items.length > 0 ? items : undefined,
      secondaryAction: { label: '查看进程', actionType: 'tab', actionTarget: 'processes', actionPart: 'ls' }
    }
  };
}

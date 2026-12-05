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
): { detail: string; extra: Partial<HealthAlertDetail> } {
  const brainFds = ls.brain_fds || 0;
  const convDbFds = ls.conv_db_fds || 0;
  const cliFds = ls.cli_conv_fds || 0;
  const otherFds = Math.max(0, ls.total_fds - brainFds - convDbFds - cliFds);
  const metrics: HealthAlertMetric[] = [
    { label: '总打开数', value: `${fmtAlertInt(ls.total_fds)} / 10,240`, tone: isCrit ? 'crit' : 'warn' },
    { label: '会话目录', value: fmtAlertInt(brainFds), tone: brainFds >= 1200 ? 'warn' : undefined },
    { label: '记录库', value: fmtAlertInt(convDbFds), tone: convDbFds >= 800 ? 'warn' : undefined }
  ];
  if (cliFds > 0) metrics.push({ label: 'CLI 库', value: fmtAlertInt(cliFds) });
  metrics.push({ label: '其他连接/管道', value: fmtAlertInt(otherFds) });

  let detail = isCrit
    ? '已打开文件数逼近系统上限，容易引发保存失败或断连，建议立即归档闲置会话。'
    : '历史会话与记录库打开较多，可直接执行无损归档降低打开数。';
  const items: HealthAlertSubItem[] = [];

  if (hotspots) {
    const eligibleList = hotspots.brainHotspots.filter(h => h.eligible);
    const eligibleMb = hotspots.eligibleBrainMb ?? eligibleList.reduce((sum, h) => sum + h.sizeMb, 0);
    const eligiblePngs = hotspots.eligibleBrainPngCount ?? eligibleList.reduce((sum, h) => sum + h.pngCount, 0);
    if (hotspots.eligibleBrainCount > 0) {
      metrics.push({ label: '可无损归档', value: `${hotspots.eligibleBrainCount} 会话 · ${fmtAlertMb(eligibleMb)}`, tone: 'ok' });
    }
    if (hotspots.staleCliDbsCount > 0) {
      metrics.push({ label: '陈旧 CLI 库', value: `${hotspots.staleCliDbsCount} 个 · ${fmtAlertMb(hotspots.staleCliDbsMb)}`, tone: 'ok' });
    }
    if (hotspots.eligibleBrainCount > 0 || hotspots.staleCliDbsCount > 0) {
      const parts: string[] = [];
      if (hotspots.eligibleBrainCount > 0) {
        parts.push(`${hotspots.eligibleBrainCount} 个闲置高图会话（${fmtAlertInt(eligiblePngs)} 张 · ${fmtAlertMb(eligibleMb)}）`);
      }
      if (hotspots.staleCliDbsCount > 0) {
        parts.push(`${hotspots.staleCliDbsCount} 个陈旧 CLI 库（${fmtAlertMb(hotspots.staleCliDbsMb)}）`);
      }
      detail = `当前打开句柄已达预警线（${fmtAlertInt(lsFdsWarn)}）。已检出 ${parts.join('与 ')}，可直接无损归档降低句柄压力。`;
    } else {
      detail = `当前打开句柄已达预警线（${fmtAlertInt(lsFdsWarn)}），主要分布在会话目录与记录库；暂未发现满足自动归档条件的闲置大图会话，可前往设置页按需手动归档。`;
    }
    const ranked = [...hotspots.brainHotspots].sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return b.sizeMb - a.sizeMb || b.pngCount - a.pngCount;
    });
    for (const h of ranked.slice(0, 3)) {
      const { title, projectName } = resolveConvLabel(h.conversationId, convSummaryMap);
      const statusTag = h.eligible ? '可无损归档' : (h.meetsThreshold ? '近期活跃' : '持续观察');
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
    extra: {
      actionType: 'maintain',
      metrics,
      items: items.length > 0 ? items : undefined,
      secondaryAction: { label: '全部热点', actionType: 'settings', actionTarget: 'settings-memory', actionCat: 'memory' }
    }
  };
}

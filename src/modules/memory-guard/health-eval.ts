import type { MemoryGuardConfig } from '../../types/config.ts';
import type {
  HealthAlertDetail,
  HealthAlertMetric,
  HealthAlertSubItem,
  MemoryPressureInfo,
  MemorySnapshot,
  QuickReclaimSummary
} from '../../types/memory.ts';
import {
  buildFdAlertPayload,
  buildLsMemMetrics,
  fmtAlertInt,
  fmtAlertMb,
  fmtEtimeShort,
  resolveConvLabel,
  type EvaluateHealthExtras,
  type FdHotspotSummaryItem,
  type FdHotspotsSummary
} from './health-alert-format.ts';
import {
  buildQuickReclaimSummary,
  computeAdaptiveMemoryThresholds,
  evaluateMemoryPressure
} from './mem-pressure.ts';
import { humanizeSidecarName } from './task-classifier.ts';

export type { EvaluateHealthExtras, FdHotspotSummaryItem, FdHotspotsSummary };

function parseLimitMb(raw: unknown): number {
  const m = /^(\d+(?:\.\d+)?)\s*(MiB|GiB|MB|GB)$/i.exec(String(raw || '').trim());
  if (!m) return 0;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return /g/i.test(m[2]) ? Math.round(val * 1024) : Math.round(val);
}

export function evaluateHealth(
  snap: Partial<MemorySnapshot>,
  memCfg: Partial<MemoryGuardConfig> = {},
  selfMemWarnMb = 120,
  extras: EvaluateHealthExtras = {}
): {
  status: 'HEALTHY' | 'WARN' | 'CRITICAL';
  warnings: string[];
  criticals: string[];
  alert_details: HealthAlertDetail[];
  mem_pressure: MemoryPressureInfo;
  quick_reclaim: QuickReclaimSummary;
} {
  const warnings: string[] = [];
  const criticals: string[] = [];
  const alertEntries: Array<{ weight: number; detail: HealthAlertDetail }> = [];
  const addAlert = (
    level: 'warn' | 'critical',
    title: string,
    detail: string,
    actionLabel: string,
    actionTarget: string,
    extra: Partial<HealthAlertDetail> | null = null,
    weight = 0
  ) => {
    if (level === 'critical') criticals.push(title);
    else warnings.push(title);
    alertEntries.push({
      weight: (level === 'critical' ? 100_000 : 0) + weight,
      detail: { level, title, detail, actionLabel, actionTarget, ...(extra || {}) }
    });
  };

  const ls = snap.language_server;
  const hotspots = extras.hotspots || null;
  const convSummaryMap = extras.convSummaryMap || null;
  const rendererPages = extras.rendererPages || (snap.renderer_pages as EvaluateHealthExtras['rendererPages']) || null;
  const memPressure = evaluateMemoryPressure(snap, memCfg, selfMemWarnMb);
  const quickReclaim = buildQuickReclaimSummary(snap, hotspots, memCfg);

  const hasSysMem = Number.isFinite(Number(snap.sys_mem?.total_mb)) && Number(snap.sys_mem?.total_mb) >= 2048;
  const adaptive = hasSysMem ? computeAdaptiveMemoryThresholds(snap.sys_mem?.total_mb, memCfg) : null;
  const isLargeRam = Boolean(adaptive && adaptive.ramScale > 1.05);

  const baseLsWarn = Number(memCfg.lsMemWarnMb || 3200);
  const baseLsCrit = Number(memCfg.lsMemCritMb || 4500);
  const lsMemWarn = isLargeRam ? Math.max(baseLsWarn, Math.round(adaptive!.warnMb * 0.62)) : baseLsWarn;
  const lsMemCrit = isLargeRam ? Math.max(baseLsCrit, Math.round(adaptive!.critMb * 0.68)) : baseLsCrit;
  const lsFdsWarn = Number(memCfg.lsFdsWarn || 3000);
  const lsFdsCrit = Number(memCfg.lsFdsCrit || 4500);
  const closedWarn = Number(memCfg.closedSocketsWarn || 30);
  const closedCrit = Number(memCfg.closedSocketsCrit || 80);
  const dupDbWarn = Number(memCfg.dupDbWarn || 6);
  const rpcWarn = Number(memCfg.rpcListConvRpmWarn || 30);
  const baseRenWarn = Number(memCfg.rendererMemWarnMb || 2400);
  const rendererWarn = isLargeRam ? Math.max(baseRenWarn, Math.round(adaptive!.warnMb * 0.36)) : baseRenWarn;
  const sidecarWarn = Number(memCfg.sidecarMemWarnMb || 260);
  const baseSwapWarn = Number(memCfg.swapUsedWarnMb || 8192);
  const swapWarn = adaptive ? Math.max(baseSwapWarn, adaptive.swapWarnMb) : baseSwapWarn;
  const baseTaskWarn = Number(memCfg.taskMemWarnMb || 2500);
  const baseTaskCrit = Number(memCfg.taskMemCritMb || 6000);
  const taskWarn = isLargeRam ? Math.max(baseTaskWarn, Math.round(adaptive!.warnMb * 0.42)) : baseTaskWarn;
  const taskCrit = isLargeRam ? Math.max(baseTaskCrit, Math.round(adaptive!.critMb * 0.6)) : baseTaskCrit;

  if (ls) {
    const activeLimitMb = ls.has_gomemlimit ? parseLimitMb(ls.gomemlimit_value) : 0;
    const cfgLimitMb = parseLimitMb(memCfg.gomemlimit || '3072MiB');
    const growth = Number(snap.growth_mb_per_hour);
    const isFalling = Number.isFinite(growth) && growth <= 0;
    const isSteady = !Number.isFinite(growth) || growth <= 120;
    const withinActiveLimitAndCooling = activeLimitMb > 0
      && ls.mem_mb < activeLimitMb * 0.85
      && (isFalling || ls.mem_mb < activeLimitMb * 0.72);
    // GOMEMLIMIT 仅约束 Go 堆，稳态下叠加不可避免的 SQLite C/CGO 缓存（~500-700 MB）属限额正常稳态，避免对已控稳的 2 GB 引擎误报逼重启
    const effLsWarn = activeLimitMb > 0 && isSteady
      ? Math.max(lsMemWarn, Math.round(activeLimitMb + Math.max(700, activeLimitMb * 0.35)))
      : lsMemWarn;
    const effLsCrit = activeLimitMb > 0 && isSteady
      ? Math.max(lsMemCrit, Math.round(activeLimitMb * 1.45 + 600))
      : lsMemCrit;
    const limitMismatchHint = activeLimitMb > 0 && cfgLimitMb > 0 && activeLimitMb !== cfgLimitMb
      ? ` 当前进程沿用旧限额 ${(activeLimitMb / 1024).toFixed(1).replace(/\.0$/, '')} GB，下次重开应用后自动生效新限额 ${(cfgLimitMb / 1024).toFixed(1).replace(/\.0$/, '')} GB。`
      : (!ls.has_gomemlimit ? ' 当前核心引擎未注入启动器内存上限，可前往设置调整限额，下次重开应用自动生效。' : '');

    if (ls.mem_mb >= effLsCrit || (ls.mem_mb >= effLsWarn && !withinActiveLimitAndCooling)) {
      const isCrit = ls.mem_mb >= effLsCrit;
      const estFreeGb = Math.max(0.5, (ls.mem_mb - 600) / 1024).toFixed(1).replace(/\.0$/, '');
      const dbHint = (ls.open_conv_db_count || 0) >= 20 ? ` 并常驻打开 ${ls.open_conv_db_count} 个历史库` : '';
      addAlert(
        isCrit ? 'critical' : 'warn',
        isCrit ? `核心引擎内存过高（${Math.round(ls.mem_mb)} MB）` : `核心引擎内存偏高（${Math.round(ls.mem_mb)} MB）`,
        `Go 堆与 SQLite C 堆已累积 ${fmtAlertMb(ls.mem_mb)}${dbHint}，当前活跃任务可继续正常运行；空闲时自行重开应用可回落约 ${estFreeGb} GB。${limitMismatchHint}`,
        '查看进程',
        'processes',
        {
          actionType: 'tab',
          actionPart: 'ls',
          metrics: buildLsMemMetrics(ls, isCrit, activeLimitMb, growth),
          secondaryAction: { label: '调整限额', actionType: 'settings', actionTarget: 'settings-memory', actionCat: 'memory' }
        },
        Math.round(ls.mem_mb)
      );
    }

    if (ls.total_fds >= lsFdsWarn) {
      const isCrit = ls.total_fds >= lsFdsCrit;
      const fdPayload = buildFdAlertPayload(ls, isCrit, lsFdsWarn, hotspots, convSummaryMap);
      addAlert(
        isCrit ? 'critical' : 'warn',
        isCrit ? `引擎文件打开数接近上限（${ls.total_fds} / 10,240）` : `引擎打开文件数偏高（${ls.total_fds} 个）`,
        fdPayload.detail,
        fdPayload.actionLabel,
        'settings-memory',
        fdPayload.extra
      );
    }

    if (ls.closed_sockets >= closedWarn) {
      const isCrit = ls.closed_sockets >= closedCrit;
      addAlert(
        isCrit ? 'critical' : 'warn',
        isCrit ? `有 ${ls.closed_sockets} 个滞留连接未释放` : `有 ${ls.closed_sockets} 个滞留连接`,
        isCrit
          ? '网络或本地管道连接长期处于待关闭状态，建议排查并重启空闲插件服务。'
          : '部分本地连接尚未完全回收，持续增加时可前往进程页排查。',
        '查看进程',
        'processes',
        {
          actionType: 'tab',
          actionPart: 'sc',
          metrics: [
            { label: '滞留连接', value: `${ls.closed_sockets} 个`, tone: isCrit ? 'crit' : 'warn' },
            { label: '总打开数', value: fmtAlertInt(ls.total_fds) }
          ]
        }
      );
    }

    if (ls.max_dup_db >= dupDbWarn) {
      const rawName = String(ls.max_dup_db_name || '').trim();
      const cid = rawName.replace(/\.db$/i, '');
      const dupItems: HealthAlertSubItem[] = [];
      if (cid) {
        const { title, projectName } = resolveConvLabel(cid, convSummaryMap);
        dupItems.push({
          title,
          meta: `重复持有 ${ls.max_dup_db} 个连接`,
          sub: projectName ? `${projectName} · ${rawName}` : rawName,
          tone: 'warn'
        });
      }
      addAlert(
        'warn',
        `同一会话主库被重复打开 ${ls.max_dup_db} 次`,
        `核心引擎对同一个会话主库同时持有 ${ls.max_dup_db} 个连接，不影响当前任务执行，空闲时重开应用可彻底释放重复句柄与 SQLite 缓存。`,
        '查看进程',
        'processes',
        {
          actionType: 'tab',
          actionPart: 'ls',
          metrics: [
            { label: '重复句柄', value: `${ls.max_dup_db} 个`, tone: 'warn' },
            { label: '记录库句柄', value: fmtAlertInt(ls.conv_db_fds || 0) }
          ],
          items: dupItems.length > 0 ? dupItems : undefined,
          secondaryAction: { label: '全部热点', actionType: 'settings', actionTarget: 'settings-memory', actionCat: 'memory' }
        }
      );
    }
  }

  if ((snap.rpc_listconv_rpm || 0) >= rpcWarn) {
    addAlert('warn', `后台会话列表刷新偏频繁（${snap.rpc_listconv_rpm} 次/分）`, '短时间内重复拉取会话列表会推高引擎负载，可检查是否有多个侧边插件在同时轮询。', '查看进程', 'processes', {
      actionType: 'tab',
      actionPart: 'sc',
      metrics: [
        { label: '刷新频率', value: `${snap.rpc_listconv_rpm} 次/分`, tone: 'warn' },
        { label: '预警阈值', value: `${rpcWarn} 次/分` },
        { label: '插件服务', value: `${(snap.sidecars || []).length} 个` }
      ]
    });
  }

  const renTotalMb = Number(snap.renderers?.total_mb || 0);
  const renMaxMb = Number(snap.renderers?.max_mb || 0);
  const gpuMb = Number(snap.gpu_mb || 0);
  const closable = snap.closable_webviews;
  const closableCount = Number(closable?.count || 0);
  const dupWebviews = Number(closable?.duplicate_count || 0);
  const renGpuTotalMb = renTotalMb + gpuMb;

  if (renMaxMb >= rendererWarn || (renTotalMb >= rendererWarn && closableCount >= 1) || closableCount >= 3 || dupWebviews >= 1) {
    const canSilentPurge = closableCount >= 1;
    const topPages = [...(rendererPages?.pages || [])]
      .filter(p => Number(p.usedMb || 0) > 0)
      .sort((a, b) => Number(b.usedMb || 0) - Number(a.usedMb || 0))
      .slice(0, 3)
      .map<HealthAlertSubItem>(p => ({
        title: String(p.title || '界面窗口').trim(),
        meta: `${Math.round(Number(p.usedMb || 0))} MB 堆`,
        sub: p.domNodes ? `DOM ${fmtAlertInt(p.domNodes)} 节点` : undefined,
        tone: Number(p.usedMb || 0) >= 180 ? 'warn' : undefined
      }));
    const zombieItems: HealthAlertSubItem[] = topPages.length > 0
      ? topPages
      : (closable?.titles || []).slice(0, 3).map(t => ({
          title: t,
          meta: '可安全清理',
          sub: '后台驻留网页/预览页 · 不断任务',
          tone: 'warn'
        }));
    const renMetrics: HealthAlertMetric[] = [
      { label: '界面进程', value: fmtAlertMb(renTotalMb || renMaxMb), tone: 'warn' },
      { label: '单窗最高', value: fmtAlertMb(renMaxMb) }
    ];
    if (gpuMb >= 256) renMetrics.push({ label: '图形显存', value: fmtAlertMb(gpuMb), tone: gpuMb >= 1024 ? 'warn' : undefined });
    if (closableCount > 0) renMetrics.push({ label: '可清后台页', value: `${closableCount} 个`, tone: 'ok' });
    if (dupWebviews > 0) renMetrics.push({ label: '重复副本', value: `${dupWebviews} 个`, tone: 'warn' });

    const title = canSilentPurge
      ? `界面与后台网页内存偏高（${fmtAlertMb(renTotalMb || renMaxMb)} · ${closableCount} 个可清）`
      : `单个界面窗口内存偏高（${Math.round(renMaxMb)} MB）`;
    const detail = canSilentPurge
      ? `后台挂着 ${closableCount} 个内嵌网页/预览页${dupWebviews > 0 ? `（含 ${dupWebviews} 个重复副本）` : ''}并推高渲染与 GPU 显存，点击「无感释放」可直接销毁后台网页并做压力清扫（不刷新主界面、不重启应用、任务零中断）。`
      : '长对话累积了大量 Blink/Skia 渲染与解码图片缓存（普通 GC 无法回收），重载主界面可立降数百 MB 且不断后台任务。';
    addAlert(
      'warn',
      title,
      detail,
      canSilentPurge ? '无感释放' : '重载界面释放',
      canSilentPurge ? 'purge-silent' : 'reload-hub',
      {
        actionType: canSilentPurge ? 'purge-silent' : 'reload-hub',
        actionPart: 'ren',
        metrics: renMetrics,
        items: zombieItems.length > 0 ? zombieItems : undefined,
        secondaryAction: { label: '查看页面', actionType: 'tab', actionTarget: 'processes', actionPart: 'ren' }
      },
      Math.round(renGpuTotalMb + closableCount * 350)
    );
  }

  for (const s of snap.sidecars || []) {
    const threshold = s.isSelf ? selfMemWarnMb : sidecarWarn;
    if (s.mem_mb >= threshold) {
      const label = humanizeSidecarName(s.name);
      const scMetrics: HealthAlertMetric[] = [
        { label: '当前占用', value: fmtAlertMb(s.mem_mb), tone: 'warn' },
        { label: '预警阈值', value: `${threshold} MB` },
        { label: 'PID', value: String(s.pid) }
      ];
      if (s.etime) scMetrics.push({ label: '运行时长', value: fmtEtimeShort(s.etime) });
      if (s.isSelf) {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可在设置页按需关闭暂不使用的模块以降低占用。`, '打开设置', 'settings-modules', { actionType: 'settings', actionCat: 'modules', metrics: scMetrics });
      } else {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可直接重启该后台服务回收内存，不影响当前对话。`, '重启释放', 'processes', { actionType: 'restart-sidecar', actionPid: s.pid, actionPart: 'sc', metrics: scMetrics });
      }
    }
  }

  if ((snap.swap?.used_mb || 0) >= swapWarn) {
    const hasZombies = closableCount >= 1;
    const preferReload = !hasZombies && renTotalMb >= 1200;
    const swapActType = hasZombies ? 'purge-silent' : (preferReload ? 'reload-hub' : 'tab');
    const swapActLabel = hasZombies ? '无感释放' : (preferReload ? '重载界面' : '查看进程');
    addAlert('warn', `系统虚拟内存占用偏高（${Math.round(snap.swap?.used_mb || 0)} MB）`, hasZombies ? `物理内存吃紧并写入较多磁盘交换区，可先无感清理后台 ${closableCount} 个网页并做压力清扫（不刷新主界面、任务零中断）。` : (preferReload ? '物理内存吃紧导致系统写入较多磁盘交换区，可重载主界面清空渲染缓存（不断后台任务），或前往进程页清理闲置子进程。' : '物理内存吃紧导致系统写入较多磁盘交换区，可前往进程页清理闲置子进程；待任务全部空闲时重开应用可彻底回落。'), swapActLabel, swapActType === 'tab' ? 'processes' : swapActType, {
      actionType: swapActType,
      actionPart: 'sc',
      metrics: [
        { label: '已用交换', value: fmtAlertMb(snap.swap?.used_mb || 0), tone: 'warn' },
        { label: '总交换区', value: fmtAlertMb(snap.swap?.total_mb || 0) },
        { label: '应用总占', value: fmtAlertMb(snap.ag_total_mb || 0) }
      ]
    }, 500);
  }

  if (snap.hooks_health && !snap.hooks_health.ok) {
    addAlert('warn', snap.hooks_health.issue, '检测到异常的 Hook 配置，建议前往设置页检查。', '打开设置', 'settings-memory', { actionType: 'settings', actionCat: 'memory' });
  }

  const taskTotal = Number(snap.session_tasks?.tree_total_mb ?? snap.session_tasks?.total_mb ?? 0);
  const taskList = [...(snap.session_tasks?.items || [])].sort((a, b) => (Number(b.mem_mb) || 0) - (Number(a.mem_mb) || 0));
  const topTask = taskList[0];
  if (taskTotal >= taskWarn) {
    const isCrit = taskTotal >= taskCrit;
    const lead = topTask ? `${topTask.name}（${fmtAlertMb(topTask.mem_mb)}）` : fmtAlertMb(taskTotal);
    const taskItems: HealthAlertSubItem[] = taskList.slice(0, 3).map(it => ({
      title: it.name,
      meta: fmtAlertMb(it.mem_mb),
      sub: `${it.project_name || '会话子进程'} · PID ${it.pid}`,
      tone: it.mem_mb >= 1024 ? 'crit' : 'warn'
    }));
    addAlert(
      isCrit ? 'critical' : 'warn',
      isCrit ? `会话后台任务内存过高（共 ${fmtAlertMb(taskTotal)}）` : `会话后台任务内存偏高（共 ${fmtAlertMb(taskTotal)}）`,
      isCrit ? `最高占用项：${lead}，可在进程页终止不再需要的构建或服务子进程。` : `最高占用项：${lead}，如任务已结束可前往进程页清理。`,
      '查看任务',
      'processes',
      {
        actionType: 'tab',
        actionPart: 'task',
        metrics: [
          { label: '任务总占', value: fmtAlertMb(taskTotal), tone: isCrit ? 'crit' : 'warn' },
          { label: '运行任务', value: `${snap.session_tasks?.count || taskList.length} 个` }
        ],
        items: taskItems.length > 0 ? taskItems : undefined
      }
    );
  }

  alertEntries.sort((a, b) => b.weight - a.weight);
  const alertDetails = alertEntries.map(e => e.detail);
  const pressureCritical = hasSysMem && memPressure.level === 'high';
  const pressureWarn = hasSysMem && memPressure.level === 'elevated';
  const status = (criticals.length > 0 || pressureCritical)
    ? 'CRITICAL'
    : ((warnings.length > 0 || pressureWarn) ? 'WARN' : 'HEALTHY');
  return {
    status,
    warnings,
    criticals,
    alert_details: alertDetails,
    mem_pressure: memPressure,
    quick_reclaim: quickReclaim
  };
}

import type { MemoryGuardConfig } from '../../types/config.ts';
import type { HealthAlertDetail, MemorySnapshot } from '../../types/memory.ts';
import { humanizeSidecarName } from './task-classifier.ts';

export function evaluateHealth(
  snap: Partial<MemorySnapshot>,
  memCfg: Partial<MemoryGuardConfig> = {},
  selfMemWarnMb = 120
): { status: 'HEALTHY' | 'WARN' | 'CRITICAL'; warnings: string[]; criticals: string[]; alert_details: HealthAlertDetail[] } {
  const warnings: string[] = [];
  const criticals: string[] = [];
  const alertDetails: HealthAlertDetail[] = [];
  const addAlert = (
    level: 'warn' | 'critical',
    title: string,
    detail: string,
    actionLabel: string,
    actionTarget: string,
    extra: Partial<HealthAlertDetail> | null = null
  ) => {
    if (level === 'critical') criticals.push(title);
    else warnings.push(title);
    alertDetails.push({ level, title, detail, actionLabel, actionTarget, ...(extra || {}) });
  };

  const ls = snap.language_server;
  const lsMemWarn = Number(memCfg.lsMemWarnMb || 3200);
  const lsMemCrit = Number(memCfg.lsMemCritMb || 4500);
  const lsFdsWarn = Number(memCfg.lsFdsWarn || 3000);
  const lsFdsCrit = Number(memCfg.lsFdsCrit || 4500);
  const closedWarn = Number(memCfg.closedSocketsWarn || 30);
  const closedCrit = Number(memCfg.closedSocketsCrit || 80);
  const dupDbWarn = Number(memCfg.dupDbWarn || 6);
  const rpcWarn = Number(memCfg.rpcListConvRpmWarn || 30);
  const rendererWarn = Number(memCfg.rendererMemWarnMb || 2400);
  const sidecarWarn = Number(memCfg.sidecarMemWarnMb || 260);
  const swapWarn = Number(memCfg.swapUsedWarnMb || 8192);
  const taskWarn = Number(memCfg.taskMemWarnMb || 2500);
  const taskCrit = Number(memCfg.taskMemCritMb || 6000);

  if (ls) {
    if (ls.mem_mb >= lsMemCrit) {
      addAlert('critical', `核心引擎内存过高（${Math.round(ls.mem_mb)} MB）`, `已超过 ${lsMemCrit} MB 高危线，建议先执行页面内存释放或在设置中配置核心引擎限额。`, '配置限额', 'settings-memory', { actionType: 'settings', actionCat: 'memory' });
    } else if (ls.mem_mb >= lsMemWarn) {
      addAlert('warn', `核心引擎内存偏高（${Math.round(ls.mem_mb)} MB）`, `已超过 ${lsMemWarn} MB 预警线，持续增长时可先归档闲置会话或释放页面堆。`, '查看进程', 'processes', { actionType: 'tab', actionPart: 'ls' });
    }
    if (ls.total_fds >= lsFdsCrit) {
      addAlert('critical', `引擎文件打开数接近上限（${ls.total_fds} / 10,240）`, '已打开文件数逼近系统上限，容易引发保存失败或断连，建议立即归档闲置会话。', '立即归档', 'maintain', { actionType: 'maintain' });
    } else if (ls.total_fds >= lsFdsWarn) {
      addAlert('warn', `引擎打开文件数偏高（${ls.total_fds} 个）`, '历史会话与记录库打开较多，可直接执行无损归档降低打开数。', '立即归档', 'maintain', { actionType: 'maintain' });
    }
    if (ls.closed_sockets >= closedCrit) {
      addAlert('critical', `有 ${ls.closed_sockets} 个滞留连接未释放`, '网络或本地管道连接长期处于待关闭状态，建议排查并重启空闲插件服务。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
    } else if (ls.closed_sockets >= closedWarn) {
      addAlert('warn', `有 ${ls.closed_sockets} 个滞留连接`, '部分本地连接尚未完全回收，持续增加时可前往进程页排查。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
    }
    if (ls.max_dup_db >= dupDbWarn) {
      addAlert('warn', `同一会话主库被重复打开 ${ls.max_dup_db} 次`, `核心引擎对同一个会话主库同时持有 ${ls.max_dup_db} 个连接，建议立即归档闲置会话释放空间。`, '立即归档', 'maintain', { actionType: 'maintain' });
    }
  }

  if ((snap.rpc_listconv_rpm || 0) >= rpcWarn) {
    addAlert('warn', `后台会话列表刷新偏频繁（${snap.rpc_listconv_rpm} 次/分）`, '短时间内重复拉取会话列表会推高引擎负载，可检查是否有多个侧边插件在同时轮询。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
  }
  if ((snap.renderers?.max_mb || 0) >= rendererWarn) {
    addAlert('warn', `单个界面窗口内存偏高（${Math.round(snap.renderers?.max_mb || 0)} MB）`, '长对话页面积累了较多 DOM 与缓存，可点击下方「释放页面内存」温和回收。', '查看窗口', 'processes', { actionType: 'tab', actionPart: 'ren' });
  }
  for (const s of snap.sidecars || []) {
    const threshold = s.isSelf ? selfMemWarnMb : sidecarWarn;
    if (s.mem_mb >= threshold) {
      const label = humanizeSidecarName(s.name);
      if (s.isSelf) {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可在设置页按需关闭暂不使用的模块以降低占用。`, '打开设置', 'settings-modules', { actionType: 'settings', actionCat: 'modules' });
      } else {
        addAlert('warn', `${label}内存偏高（${Math.round(s.mem_mb)} MB）`, `超过 ${threshold} MB 预警线，可直接重启该后台服务回收内存，不影响当前对话。`, '重启释放', 'processes', { actionType: 'restart-sidecar', actionPid: s.pid, actionPart: 'sc' });
      }
    }
  }
  if ((snap.swap?.used_mb || 0) >= swapWarn) {
    addAlert('warn', `系统虚拟内存占用偏高（${Math.round(snap.swap?.used_mb || 0)} MB）`, '物理内存吃紧导致系统写入较多磁盘交换区，建议关闭空闲窗口或重启高占插件。', '查看进程', 'processes', { actionType: 'tab', actionPart: 'sc' });
  }
  if (snap.hooks_health && !snap.hooks_health.ok) {
    addAlert('warn', snap.hooks_health.issue, '检测到异常的 Hook 配置，建议前往设置页检查。', '打开设置', 'settings-memory', { actionType: 'settings', actionCat: 'memory' });
  }

  const taskTotal = Number(snap.session_tasks?.tree_total_mb ?? snap.session_tasks?.total_mb ?? 0);
  const topTask = snap.session_tasks?.items?.[0];
  const fmtMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`);
  if (taskTotal >= taskCrit) {
    const lead = topTask ? `${topTask.name}（${fmtMb(topTask.mem_mb)}）` : fmtMb(taskTotal);
    addAlert('critical', `会话后台任务内存过高（共 ${fmtMb(taskTotal)}）`, `最高占用项：${lead}，可在进程页终止不再需要的构建或服务子进程。`, '查看任务', 'processes', { actionType: 'tab', actionPart: 'task' });
  } else if (taskTotal >= taskWarn) {
    const lead = topTask ? `${topTask.name}（${fmtMb(topTask.mem_mb)}）` : fmtMb(taskTotal);
    addAlert('warn', `会话后台任务内存偏高（共 ${fmtMb(taskTotal)}）`, `最高占用项：${lead}，如任务已结束可前往进程页清理。`, '查看任务', 'processes', { actionType: 'tab', actionPart: 'task' });
  }

  const status = criticals.length > 0 ? 'CRITICAL' : (warnings.length > 0 ? 'WARN' : 'HEALTHY');
  return { status, warnings, criticals, alert_details: alertDetails };
}

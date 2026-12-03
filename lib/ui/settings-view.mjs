import { escapeHtml } from '../core/format.mjs';
import { renderFoundationCss, renderHostThemeSyncScript, renderIcon, renderLoader } from './foundation.mjs';

export function renderSettingsViewHtml({ authToken = '', version = '0.1.0', embedded = false } = {}) {
  const icons = {
    arrowLeft: renderIcon('arrowLeft', 15),
    shield: renderIcon('shield', 18),
    cpu: renderIcon('cpu', 18),
    archive: renderIcon('archive', 15),
    folder: renderIcon('folder', 15),
    check: renderIcon('check', 14)
  };
  const loaderArc = renderLoader('arc', 'xs');

  const clientScript = [
    '(function () {',
    '  const TOKEN = ' + JSON.stringify(authToken) + ' || new URLSearchParams(location.search).get("token") || "";',
    '  const ICONS = ' + JSON.stringify(icons) + ';',
    '  const LOADER_ARC = ' + JSON.stringify(loaderArc) + ';',
    '  let cfg = null;',
    '  let modStats = {};',
    '  let archives = { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } };',
    '  let hotspots = { brainHotspots: [], cliDbCount: 0, staleCliDbsCount: 0, staleCliDbsMb: 0 };',
    '  let launcher = { supported: false, installed: false };',
    '  let launchd = { supported: false, installed: false, loaded: false, recentAlerts: [] };',
    '',
    '  function headers(extra) {',
    '    return Object.assign(TOKEN ? { "x-keel-token": TOKEN, "x-sidecar-token": TOKEN } : {}, extra || {});',
    '  }',
    '  async function api(path, opts) {',
    '    opts = opts || {};',
    '    const res = await fetch(path, Object.assign({}, opts, { headers: headers(opts.headers) }));',
    '    return res.json();',
    '  }',
    '  function esc(s) {',
    '    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");',
    '  }',
    '  function flashSaved(msg) {',
    '    const el = document.getElementById("save-toast");',
    '    if (!el) return;',
    '    el.textContent = msg || "已保存并即时生效";',
    '    el.classList.add("show");',
    '    clearTimeout(el._t);',
    '    el._t = setTimeout(function () { el.classList.remove("show"); }, 2400);',
    '  }',
    '  function syncAllSegs() {',
    '    document.querySelectorAll(".sn-seg").forEach(function (seg) {',
    '      const thumb = seg.querySelector(".sn-thumb");',
    '      const btns = Array.from(seg.querySelectorAll("button"));',
    '      if (!thumb || !btns.length) return;',
    '      const idx = Math.max(0, btns.findIndex(function (b) { return b.getAttribute("aria-selected") === "true"; }));',
    '      const w = Math.max(1, (seg.clientWidth - 4) / btns.length);',
    '      thumb.style.width = w + "px";',
    '      thumb.style.transform = "translateX(" + (idx * w) + "px)";',
    '    });',
    '  }',
    '  async function patchConfig(patch) {',
    '    const res = await api("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });',
    '    if (res.ok) { cfg = res.config; modStats = res.modules || modStats; flashSaved(); render(); }',
    '  }',
    '  function switchHtml(path, checked, aria) {',
    '    return \'<label class="sn-switch" aria-label="\' + esc(aria) + \'"><input type="checkbox" data-toggle="\' + path + \'"\' + (checked ? " checked" : "") + \'/><span class="sn-track"><span class="sn-knob"></span></span></label>\';',
    '  }',
    '  function segHtml(group, current, options) {',
    '    return \'<div class="sn-seg" role="tablist"><span class="sn-thumb" aria-hidden="true"></span>\' + options.map(function (pair) {',
    '      const on = String(current) === String(pair[0]);',
    '      return \'<button type="button" role="tab" data-seg="\' + group + \'" data-val="\' + pair[0] + \'" aria-selected="\' + (on ? "true" : "false") + \'">\' + pair[1] + "</button>";',
    '    }).join("") + "</div>";',
    '  }',
    '  function numPairHtml(k1, v1, k2, v2, unit) {',
    '    return \'<div class="st-row-right"><input class="sn-input st-num-in" type="number" data-num="\' + k1 + \'" value="\' + v1 + \'" aria-label="预警阈值" /><span class="st-unit">/</span><input class="sn-input st-num-in" type="number" data-num="\' + k2 + \'" value="\' + v2 + \'" aria-label="高危阈值" /><span class="st-unit" style="min-width:28px;">\' + unit + "</span></div>";',
    '  }',
    '  function rowHtml(titleHtml, subText, rightHtml) {',
    '    return \'<div class="st-row"><div class="st-row-main"><div class="st-row-title">\' + titleHtml + \'</div><div class="st-row-sub">\' + subText + \'</div></div><div class="st-row-right">\' + rightHtml + "</div></div>";',
    '  }',
    '  function sectionHtml(title, desc, bodyHtml) {',
    '    return \'<section class="st-sec"><div class="st-sec-hd"><h2 class="st-sec-title">\' + title + \'</h2>\' + (desc ? \'<span class="st-sec-desc">\' + desc + "</span>" : "") + \'</div><div class="st-group">\' + bodyHtml + "</div></section>";',
    '  }',
    '',
    '  function render() {',
    '    const root = document.getElementById("settings-root");',
    '    if (!root || !cfg) return;',
    '    const m = cfg.modules, mem = cfg.memory, sp = cfg.spotlight, comp = cfg.composer, ux = cfg.ux;',
    '    function modTag(key) {',
    '      return (modStats[key] && modStats[key].loaded) ? \'<span class="st-pill is-ok">运行中</span>\' : \'<span class="st-pill">0 KB 未加载</span>\';',
    '    }',
    '',
    '    const isBalanced = mem.preset === "balanced" || (mem.gomemlimit === "3072MiB" && String(mem.gogc) === "50");',
    '    const isCompact = mem.preset === "compact" || (mem.gomemlimit === "2048MiB" && String(mem.gogc) === "35");',
    '    const presetSection =',
    '      \'<section class="st-sec"><div class="st-sec-hd"><h2 class="st-sec-title">保护强度</h2><span class="st-sec-desc">当前上限 \' + esc(mem.gomemlimit) + " · GOGC " + esc(mem.gogc) + \'</span></div>\'',
    '      + \'<div class="st-preset-grid" role="radiogroup" aria-label="内存保护强度">\'',
    '      + \'<button type="button" class="sn-card st-preset" role="radio" data-preset="balanced" aria-checked="\' + (isBalanced ? "true" : "false") + \'">\'',
    '      + \'<span class="st-preset-ic">\' + ICONS.shield + \'</span><span class="st-preset-name">平衡守护</span><span class="st-preset-sub">核心引擎上限 3 GB，温和回收，兼顾流畅响应与长时稳定。</span></button>\'',
    '      + \'<button type="button" class="sn-card st-preset" role="radio" data-preset="compact" aria-checked="\' + (isCompact ? "true" : "false") + \'">\'',
    '      + \'<span class="st-preset-ic">\' + ICONS.cpu + \'</span><span class="st-preset-name">紧缩省内存</span><span class="st-preset-sub">核心引擎上限 2 GB，更积极回收，适合 16 GB 等小内存设备。</span></button>\'',
    '      + "</div></section>";',
    '',
    '    const hotspotList = (hotspots && hotspots.brainHotspots) || [];',
    '    const archiveList = (archives && archives.brainArchives) || [];',
    '    const hotspotHtml = hotspotList.length',
    '      ? hotspotList.slice(0, 6).map(function (h) {',
    '          return \'<div class="st-item-row"><span class="st-item-ic">\' + ICONS.folder + \'</span><div class="st-row-main"><div class="st-row-title">\' + esc(h.conversationId.slice(0, 12)) + " · " + h.pngCount + " 张截图（" + h.sizeMb + " MB）</div><div class=\\"st-row-sub\\">已静置 " + h.idleHours + " 小时" + (h.eligible ? " · 满足自动归档条件" : "") + \'</div></div><button type="button" class="sn-btn sn-secondary sn-sm" data-archive-conv="\' + esc(h.conversationId) + \'">立即归档</button></div>\';',
    '        }).join("")',
    '      : \'<div class="st-empty">当前无高密度截图热点会话</div>\';',
    '    const archiveHtml = archiveList.length',
    '      ? archiveList.slice(0, 8).map(function (a) {',
    '          return \'<div class="st-item-row"><span class="st-item-ic">\' + ICONS.archive + \'</span><div class="st-row-main"><div class="st-row-title">\' + esc(a.conversationId.slice(0, 12)) + " · " + a.sizeMb + " MB</div><div class=\\"st-row-sub\\">" + esc(a.name) + \'</div></div><button type="button" class="sn-btn sn-secondary sn-sm" data-restore="\' + esc(a.id) + \'">还原</button></div>\';',
    '        }).join("")',
    '      : \'<div class="st-empty">暂无已归档截图包</div>\';',
    '',
    '    const alertList = (launchd && launchd.recentAlerts) || [];',
    '    const alertsHtml = alertList.length',
    '      ? \'<div class="st-log-box">\' + alertList.slice(0, 8).map(function (ln) { return "<div>" + esc(ln) + "</div>"; }).join("") + "</div>"',
    '      : \'<div class="st-empty">暂无守护告警记录</div>\';',
    '',
    '    const launcherRow = launcher.supported',
    '      ? rowHtml("macOS 直启图标", launcher.installed ? ("已生成：" + esc(launcher.appPath)) : "在 ~/Applications 生成免改签名的直启图标（含调试端口与内存限额）", \'<button id="btn-heal-launcher" type="button" class="sn-btn sn-secondary sn-sm">同步限额</button><button id="btn-launcher" type="button" class="sn-btn sn-secondary sn-sm">\' + (launcher.installed ? "移除图标" : "生成图标") + "</button>")',
    '      : "";',
    '    const launchdRow = launchd.supported',
    '      ? rowHtml("后台定时巡检（LaunchAgent）", launchd.loaded ? ("运行中 · 每 " + Math.round((launchd.intervalSec || 900) / 60) + " 分钟自动巡检") : "关闭面板时仍可在后台周期兜底归档", (launchd.installed ? \'<button id="btn-launchd-run" type="button" class="sn-btn sn-secondary sn-sm">立即巡检</button>\' : "") + \'<button id="btn-launchd-toggle" type="button" class="sn-btn sn-secondary sn-sm">\' + (launchd.loaded ? "停用" : "启用") + "</button>")',
    '      : "";',
    '',
    '    root.innerHTML = [',
    '      presetSection,',
    '      sectionHtml("按需模块注册表", "关闭即零加载、零注入", [',
    '        rowHtml("内存守护（Memory Guard）" + modTag("memoryGuard"), "进程树内存归因、定时自愈、无损归档、温和 V8 GC 与启动器限额", switchHtml("modules.memoryGuard", m.memoryGuard, "内存守护")),',
    '        rowHtml("会话聚光灯（Session Spotlight）" + modTag("spotlight"), "侧栏三态高亮、折叠活跃会话区、防透底与毛玻璃 2×2 遥测卡片", switchHtml("modules.spotlight", m.spotlight, "会话聚光灯")),',
    '        rowHtml("增量 SQLite 用量统计" + modTag("telemetry"), "基于 Node 内置 SQLite 增量聚合桌面与 CLI 用量，堆内存极低", switchHtml("modules.telemetry", m.telemetry, "增量用量统计")),',
    '        rowHtml("输入框内联指标器", "与模型选择器同行显示上下文圆环与吞吐（检测到 Powertools 时自动退避）", switchHtml("modules.composerIndicators", m.composerIndicators, "输入框指标器")),',
    '        rowHtml("工作区体验增强", "紧凑排版、左侧目录保活、消息编辑、文件右键菜单与长文本转附件", switchHtml("modules.workspaceUx", m.workspaceUx, "工作区增强")),',
    '        rowHtml("轻量简体中文界面", "仅翻译高频界面词条，不改动对话正文与代码块", switchHtml("modules.i18n", m.i18n, "轻量中文界面"))',
    '      ].join("")),',
    '      sectionHtml("核心引擎限制与守护阈值", "所有更改即时保存", [',
    '        rowHtml("内存软上限（GOMEMLIMIT）", "超出后后台核心引擎会主动加快回收并归还空闲页", segHtml("memory.gomemlimit", mem.gomemlimit, [["2048MiB", "2 GB"], ["2560MiB", "2.5 GB"], ["3072MiB", "3 GB"], ["4096MiB", "4 GB"]])),',
    '        rowHtml("回收积极度（GOGC）", "数值越小回收越早、内存更省，推荐 50", segHtml("memory.gogc", mem.gogc, [["35", "35"], ["50", "50"], ["75", "75"], ["100", "100"]])),',
    '        rowHtml("核心引擎内存预警 / 高危", "超过预警在顶栏轻提示，超过高危触发系统通知", numPairHtml("memory.lsMemWarnMb", mem.lsMemWarnMb, "memory.lsMemCritMb", mem.lsMemCritMb, "MB")),',
    '        rowHtml("会话派生任务预警 / 高危", "监控编译、测试、本地模型等子任务累计占用", numPairHtml("memory.taskMemWarnMb", mem.taskMemWarnMb, "memory.taskMemCritMb", mem.taskMemCritMb, "MB")),',
    '        rowHtml("打开文件句柄预警 / 高危", "系统软上限 10,240，提前预警防句柄枯竭", numPairHtml("memory.lsFdsWarn", mem.lsFdsWarn, "memory.lsFdsCrit", mem.lsFdsCrit, "FD")),',
    '        rowHtml("闲置截图归档条件（时长 / 数量）", "仅对超过静置时长且截图达标的空闲会话无损压缩", numPairHtml("memory.brainIdleHours", mem.brainIdleHours, "memory.brainPngArchiveThreshold", mem.brainPngArchiveThreshold, "h/张")),',
    '        rowHtml("陈旧 CLI 库归档条件（保留 / 时长）", "保留最新若干库，超出时长无损移至归档目录", numPairHtml("memory.cliDbKeepNewest", mem.cliDbKeepNewest, "memory.cliDbMinAgeHours", mem.cliDbMinAgeHours, "个/h")),',
    '        rowHtml("自动无损归档闲置截图", "压缩至 ~/.gemini/archive/ 并校验完整性，随时可还原", switchHtml("memory.autoArchiveIdleBrainPngs", mem.autoArchiveIdleBrainPngs, "自动归档截图")),',
    '        rowHtml("自动无损归档陈旧 CLI 数据库", "降低长期运行后的 SQLite 文件句柄占用", switchHtml("memory.autoArchiveStaleCliDbs", mem.autoArchiveStaleCliDbs, "自动归档 CLI 库")),',
    '        rowHtml("自动回收孤儿进程与过期大输出", "仅清理脱离主程序的残留服务与超 24 小时 spills", switchHtml("memory.autoCleanupOrphanSidecars", mem.autoCleanupOrphanSidecars, "自动清理孤儿")),',
    '        rowHtml("自动守护启动器内存限额", "更新覆盖后自动恢复 GOMEMLIMIT 与 GOGC", switchHtml("memory.autoHealLauncherMemLimit", mem.autoHealLauncherMemLimit, "守护启动器限额")),',
    '        rowHtml("macOS 高危内存系统通知", "超出阈值时推送通知并自动冷却防打扰", switchHtml("memory.enableNotifications", mem.enableNotifications, "系统通知")),',
    '        launchdRow,',
    '        launcherRow',
    '      ].join("")),',
    '      sectionHtml("会话聚光灯（Session Spotlight）", "1:1 原生侧栏融合", [',
    '        rowHtml("侧栏高亮风格", "柔和胶囊 / 底部流光 / 极简轻描，均无左侧硬竖条", segHtml("spotlight.highlightStyle", sp.highlightStyle, [["pill", "胶囊"], ["aurora", "极光"], ["subtle", "轻描"]])),',
    '        rowHtml("同步增强左侧原生会话列表", "实时三态高亮并自动 15 变量防透底避让操作按钮", switchHtml("spotlight.syncNativeSidebar", sp.syncNativeSidebar, "增强原生侧栏")),',
    '        rowHtml("顶部可折叠活跃会话区", "无边框 32px 原生导航对齐，聚合待问、运行与刚完成会话", switchHtml("spotlight.showActiveDock", sp.showActiveDock, "活跃会话区")),',
    '        rowHtml("折叠态悬停速览浮窗", "折叠后悬停标题行弹出毛玻璃跳转列表", switchHtml("spotlight.showDockPopover", sp.showDockPopover, "折叠态浮窗")),',
    '        rowHtml("行内实时计时与完成标记", "自动隐藏原生相对时间与冲突蓝点，切入查看即消退", switchHtml("spotlight.showElapsedClock", sp.showElapsedClock, "行内计时")),',
    '        rowHtml("保留刚完成会话标记（✓）", "后台任务完成后保留翡翠绿提醒直至点开查看", switchHtml("spotlight.showCompletedBadge", sp.showCompletedBadge, "刚完成标记")),',
    '        rowHtml("悬停毛玻璃 2×2 遥测卡片", "自动压制重叠原生提示，展示总 Token、缓存、费用与均速", switchHtml("spotlight.showHoverCard", sp.showHoverCard, "悬停遥测卡")),',
    '        rowHtml("遥测卡底栏展示耗时与轮次", "展示已执行、等待暂停或上轮耗时与开始时刻", switchHtml("spotlight.showHoverDuration", sp.showHoverDuration, "底栏耗时"))',
    '      ].join("")),',
    '      sectionHtml("计量与工作区偏好", "", [',
    '        rowHtml("币种与 Token 单位", "切换美元 / 人民币与国际 / 中文计数单位", segHtml("currency", cfg.currency, [["USD", "USD"], ["CNY", "CNY"]]) + segHtml("tokenUnit", cfg.tokenUnit, [["compact", "K/M"], ["zh", "万/亿"]])),',
    '        rowHtml("输入框额度双环指示器", "读取本地配额缓存展示 5 小时与周限额", switchHtml("composer.quotaRing", comp.quotaRing, "额度双环")),',
    '        rowHtml("输入框指标仅图标模式", "隐藏文字标签，仅保留紧凑圆环", switchHtml("composer.compactIcons", comp.compactIcons, "仅图标模式")),',
    '        rowHtml("紧凑对话排版", "适度收紧段落间距并保持原生字号", switchHtml("ux.compactLayout", ux.compactLayout, "紧凑排版")),',
    '        rowHtml("窗口未读任务计数", "后台会话完成后在窗口标题栏显示未读数", switchHtml("ux.taskbarUnreadBadge", ux.taskbarUnreadBadge, "未读计数")),',
    '        rowHtml("粘贴长文本自动转附件", "超过 " + ux.pasteCollapseThreshold + " 字符时自动转存本地文件引用", switchHtml("ux.pasteCollapse", ux.pasteCollapse, "长文本转附件"))',
    '      ].join("")),',
    '      sectionHtml("截图热点与无损归档还原", "CLI 已归档 " + ((archives.cliArchive && archives.cliArchive.count) || 0) + " 个", hotspotHtml + archiveHtml),',
    '      sectionHtml("最近守护记录", "本地只读审计", alertsHtml),',
    '      sectionHtml("维护、配置迁移与更新", "Keel v' + escapeHtml(version) + '", [',
    '        \'<div class="st-row"><div class="st-row-main"><div class="st-row-title">配置备份与版本检查</div><div id="update-status" class="st-row-sub">导出或导入 JSON 配置文件，并查询远端最新发布版本</div></div><div class="st-row-right" style="flex-wrap:wrap;justify-content:flex-end;"><button id="btn-check-update" type="button" class="sn-btn sn-secondary sn-sm">检查更新</button><button id="btn-export" type="button" class="sn-btn sn-secondary sn-sm">导出</button><button id="btn-import" type="button" class="sn-btn sn-secondary sn-sm">导入</button><button id="btn-reset" type="button" class="sn-btn sn-danger-soft sn-sm">恢复默认</button></div></div>\'',
    '      ].join(""))',
    '    ].join("");',
    '    bindEvents();',
    '    requestAnimationFrame(syncAllSegs);',
    '  }',
    '',
    '  function bindEvents() {',
    '    document.querySelectorAll("[data-preset]").forEach(function (btn) {',
    '      btn.onclick = function () {',
    '        const preset = btn.getAttribute("data-preset");',
    '        api("/api/memory/preset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preset: preset }) })',
    '          .then(function (r) { if (r.ok) { cfg = r.config; flashSaved(preset === "compact" ? "已切换至紧缩省内存" : "已切换至平衡守护"); render(); } });',
    '      };',
    '    });',
    '    document.querySelectorAll("input[data-toggle]").forEach(function (inp) {',
    '      inp.onchange = function () {',
    '        const path = inp.getAttribute("data-toggle").split(".");',
    '        const patch = path.length === 2 ? { [path[0]]: { [path[1]]: inp.checked } } : { [path[0]]: inp.checked };',
    '        patchConfig(patch);',
    '      };',
    '    });',
    '    document.querySelectorAll("input[data-num]").forEach(function (inp) {',
    '      inp.onchange = function () {',
    '        const parts = inp.getAttribute("data-num").split(".");',
    '        const val = Number(inp.value);',
    '        if (!Number.isFinite(val)) return;',
    '        const patch = parts.length === 2 ? { [parts[0]]: { [parts[1]]: val } } : { [parts[0]]: val };',
    '        patchConfig(patch);',
    '      };',
    '    });',
    '    document.querySelectorAll("button[data-seg]").forEach(function (btn) {',
    '      btn.onclick = function () {',
    '        const group = btn.getAttribute("data-seg");',
    '        const val = btn.getAttribute("data-val");',
    '        const parts = group.split(".");',
    '        const patch = parts.length === 2 ? { [parts[0]]: { [parts[1]]: val } } : { [parts[0]]: val };',
    '        patchConfig(patch);',
    '      };',
    '    });',
    '    const hlBtn = document.getElementById("btn-heal-launcher");',
    '    if (hlBtn) hlBtn.onclick = async function () { const r = await api("/api/memory/heal-launcher", { method: "POST" }); flashSaved(r.ok ? "启动器限额已同步" : (r.error || "未检测到可写入启动器")); };',
    '    const lBtn = document.getElementById("btn-launcher");',
    '    if (lBtn) lBtn.onclick = async function () { const r = await api("/api/launcher", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: launcher.installed ? "remove" : "create" }) }); launcher = r.launcher || launcher; flashSaved(launcher.installed ? "已生成直启图标" : "已移除直启图标"); render(); };',
    '    const ldToggle = document.getElementById("btn-launchd-toggle");',
    '    if (ldToggle) ldToggle.onclick = async function () { const r = await api("/api/memory/launchd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !launchd.loaded }) }); if (r.status) launchd = r.status; flashSaved(r.ok ? (launchd.loaded ? "已启用后台巡检" : "已停用后台巡检") : (r.error || "操作失败")); render(); };',
    '    const ldRun = document.getElementById("btn-launchd-run");',
    '    if (ldRun) ldRun.onclick = async function () { const r = await api("/api/memory/launchd/run", { method: "POST" }); flashSaved(r.ok ? "后台巡检已执行" : (r.error || "执行失败")); };',
    '    document.querySelectorAll("[data-archive-conv]").forEach(function (btn) {',
    '      btn.onclick = async function () { const r = await api("/api/memory/archive-conv", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: btn.getAttribute("data-archive-conv") }) }); flashSaved(r.ok ? "已完成单会话无损归档" : (r.error || "归档失败")); boot(); };',
    '    });',
    '    document.querySelectorAll("[data-restore]").forEach(function (btn) {',
    '      btn.onclick = async function () { const r = await api("/api/memory/restore-archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archiveId: btn.getAttribute("data-restore") }) }); flashSaved(r.ok ? ("已还原 " + r.restoredCount + " 张截图") : (r.error || "还原失败")); };',
    '    });',
    '    const updBtn = document.getElementById("btn-check-update");',
    '    if (updBtn) updBtn.onclick = async function () { const box = document.getElementById("update-status"); if (box) box.textContent = "正在检查 GitHub 最新版本…"; const r = await api("/api/updates/check"); if (box) box.textContent = r.ok ? (r.hasUpdate ? ("发现新版本 v" + r.latestVersion + "（当前 v" + r.currentVersion + "）") : ("当前 v" + r.currentVersion + " 已是最新")) : (r.error || "暂未查询到远端发布"); };',
    '    const expBtn = document.getElementById("btn-export");',
    '    if (expBtn) expBtn.onclick = async function () { const bundle = await api("/api/config/export"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" })); a.download = "agy-keel-config.json"; a.click(); flashSaved("已导出配置"); };',
    '    const impBtn = document.getElementById("btn-import");',
    '    if (impBtn) impBtn.onclick = function () { const i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json"; i.onchange = async function () { const f = i.files && i.files[0]; if (!f) return; const r = await api("/api/config/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: await f.text() }); if (r.ok) { cfg = r.config; flashSaved("已导入并应用配置"); render(); } else flashSaved(r.error || "导入失败"); }; i.click(); };',
    '    const rstBtn = document.getElementById("btn-reset");',
    '    if (rstBtn) rstBtn.onclick = async function () {',
    '      if (rstBtn.dataset.armed !== "1") {',
    '        rstBtn.dataset.armed = "1"; rstBtn.textContent = "确认恢复";',
    '        setTimeout(function () { rstBtn.dataset.armed = "0"; rstBtn.textContent = "恢复默认"; }, 3000);',
    '        return;',
    '      }',
    '      rstBtn.dataset.armed = "0"; rstBtn.textContent = "恢复默认";',
    '      const r = await api("/api/config/reset", { method: "POST" });',
    '      if (r.ok) { cfg = r.config; modStats = r.modules || modStats; flashSaved("已恢复默认配置"); render(); }',
    '    };',
    '  }',
    '',
    '  const backBtn = document.getElementById("btn-back-panel");',
    '  if (backBtn) backBtn.onclick = function (e) {',
    '    const theme = new URLSearchParams(location.search).get("theme");',
    '    if (theme) { e.preventDefault(); location.href = "/?token=" + encodeURIComponent(TOKEN) + "&theme=" + encodeURIComponent(theme); }',
    '  };',
    '  window.addEventListener("resize", syncAllSegs);',
    '',
    '  async function boot() {',
    '    const res = await Promise.all([api("/api/state"), api("/api/memory/archives"), api("/api/memory/hotspots"), api("/api/launcher"), api("/api/memory/launchd")]);',
    '    cfg = res[0].config; modStats = res[0].modules || {}; archives = res[1] || archives; hotspots = res[2] || hotspots; launcher = res[3] || launcher; launchd = res[4] || launchd;',
    '    render();',
    '  }',
    '  void boot();',
    '})();'
  ].join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Keel 设置</title>
  <script src="/preload.js"></script>
  <style>
    ${renderFoundationCss()}
    @layer satin {
      html, body { height: 100%; overflow: hidden; overscroll-behavior-y: none; }
      .st-scroll { height: 100dvh; overflow-y: auto; padding: ${embedded ? '24px 28px 48px' : '16px 20px 40px'}; }
      .st-wrap { max-width: 660px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; animation: mg-pane-in 200ms var(--sn-ease-out-strong); }
      .st-head { display: flex; align-items: flex-start; gap: 10px; }
      .st-title { font: 600 22px/28px var(--sn-sans); letter-spacing: -.015em; color: var(--sn-label); margin: 0; }
      .st-lead { margin-top: 4px; font: 400 13px/20px var(--sn-sans); color: var(--sn-label3); }

      /* 外置分节标题 + 无套壳 12px 圆角分组表面 */
      .st-sec { display: flex; flex-direction: column; gap: 10px; }
      .st-sec-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 2px; }
      .st-sec-title { font: 600 14px/20px var(--sn-sans); color: var(--sn-label); margin: 0; }
      .st-sec-desc { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }

      /* Antigravity 原生淡冰蓝双选模式卡片 */
      .st-preset-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .st-preset { all: unset; box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: var(--sn-r-lg); background: var(--sn-raised); box-shadow: inset 0 0 0 1px var(--sn-line-control); cursor: pointer; text-align: left; transition: transform 110ms var(--sn-ease-out), background-color 160ms var(--sn-ease-out), box-shadow 160ms var(--sn-ease-out); }
      @media (hover: hover) { .st-preset:hover:not([aria-checked="true"]) { background: var(--sn-sunken); box-shadow: inset 0 0 0 1px var(--sn-line-control-hover); } }
      .st-preset:active { transform: scale(.985); }
      .st-preset[aria-checked="true"] { background: var(--sn-accent-tint); box-shadow: inset 0 0 0 1.5px var(--sn-accent-line); }
      .st-preset-ic { color: var(--sn-label2); transition: color 160ms var(--sn-ease-out); }
      .st-preset[aria-checked="true"] .st-preset-ic { color: var(--sn-accent); }
      .st-preset-name { font: 600 14px/20px var(--sn-sans); color: var(--sn-label); }
      .st-preset-sub { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      .st-group { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow); padding: 4px 16px; }
      .st-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; min-height: 56px; }
      .st-row + .st-row { border-top: 1px solid var(--sn-line); }
      .st-row-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
      .st-row-title { font: 500 13px/20px var(--sn-sans); color: var(--sn-label); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .st-row-sub { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .st-row-right { flex: none; display: inline-flex; align-items: center; gap: 8px; }
      .st-num-in { width: 68px; height: 28px; text-align: right; }
      .st-unit { font: 400 12px/16px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .st-pill { padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 11px/16px var(--sn-sans); }
      .st-pill.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }

      /* 热点与归档无套壳子列表行 */
      .st-item-row { display: flex; align-items: center; gap: 10px; padding: 10px 0; }
      .st-item-row + .st-item-row { border-top: 1px solid var(--sn-line); }
      .st-item-ic { width: 28px; height: 28px; border-radius: var(--sn-r-md); background: var(--sn-badge-bg); box-shadow: inset 0 0 0 1px var(--sn-badge-line); color: var(--sn-label2); display: grid; place-items: center; flex: none; }
      .st-empty { padding: 12px 0; font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }
      .st-log-box { display: flex; flex-direction: column; gap: 4px; font: 400 11px/1.5 var(--sn-mono); color: var(--sn-label2); padding: 10px 0; max-height: 168px; overflow: auto; }

      #save-toast { position: fixed; right: 20px; bottom: 20px; z-index: 40; padding: 6px 14px; border-radius: var(--sn-r-full); background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow); font: 500 12px/16px var(--sn-sans); opacity: 0; transform: translateY(8px); pointer-events: none; transition: opacity 160ms var(--sn-ease-out), transform 180ms var(--sn-ease-out-strong); }
      #save-toast.show { opacity: 1; transform: none; }

      @media (max-width: 560px) {
        .st-scroll { padding: 16px 14px 32px; }
        .st-preset-grid { grid-template-columns: 1fr; }
        .st-row { flex-wrap: wrap; gap: 10px; }
      }
    }
  </style>
</head>
<body>
  <div class="st-scroll">
    <div class="st-wrap">
      <header class="st-head">
        ${embedded ? '' : `<a id="btn-back-panel" class="sn-btn sn-ghost sn-ibtn" href="/?token=${encodeURIComponent(authToken)}" aria-label="返回面板" style="margin-top:2px;">${icons.arrowLeft}</a>`}
        <div>
          <h1 class="st-title">Keel</h1>
          <p class="st-lead">按需加载的 Antigravity 统一微核：内存守护、会话聚光灯、增量 SQLite 用量与工作区增强，关闭模块即零占用。</p>
        </div>
      </header>
      <main id="settings-root" style="display:flex;flex-direction:column;gap:20px;"></main>
    </div>
  </div>
  <div id="save-toast" role="status" aria-live="polite"></div>
  <script>${renderHostThemeSyncScript()}\n${clientScript}</script>
</body>
</html>`;
}

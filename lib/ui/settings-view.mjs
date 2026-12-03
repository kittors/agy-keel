import { escapeHtml } from '../core/format.mjs';
import { renderFoundationCss, renderHostThemeSyncScript, renderIcon, renderLoader } from './foundation.mjs';

export function renderSettingsViewHtml({ authToken = '', version = '0.1.0', embedded = false } = {}) {
  const icons = {
    arrowLeft: renderIcon('arrowLeft', 15),
    shield: renderIcon('shield', 18),
    cpu: renderIcon('cpu', 18),
    archive: renderIcon('archive', 15),
    folder: renderIcon('folder', 15),
    chevronDown: renderIcon('chevronDown', 14),
    check: renderIcon('check', 14)
  };
  const loaderArc = renderLoader('arc', 'xs');

  const clientScript = [
    '(function () {',
    '  const TOKEN = ' + JSON.stringify(authToken) + ' || new URLSearchParams(location.search).get("token") || "";',
    '  const ICONS = ' + JSON.stringify(icons) + ';',
    '  const LOADER_ARC = ' + JSON.stringify(loaderArc) + ';',
    '  const INIT_CAT = new URLSearchParams(location.search).get("cat") || "modules";',
    '  let activeCat = ["modules", "memory", "spotlight", "prefs"].indexOf(INIT_CAT) !== -1 ? INIT_CAT : "modules";',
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
    '  function fmtMb(v) {',
    '    const n = Number(v);',
    '    if (!Number.isFinite(n)) return "--";',
    '    return n >= 1024 ? ((n / 1024).toFixed(2) + " GB") : (Math.round(n) + " MB");',
    '  }',
    '  function fmtLimitGb(raw) {',
    '    const m = /^(\\d+(?:\\.\\d+)?)\\s*MiB$/i.exec(String(raw || "").trim());',
    '    if (!m) return String(raw || "3 GB");',
    '    const gb = Number(m[1]) / 1024;',
    '    return (Number.isInteger(gb) ? gb : Number(gb.toFixed(1))) + " GB";',
    '  }',
    '  function fmtLogLine(raw) {',
    '    const m = /^\\[([^\\]]+)\\]\\s*\\[([A-Z]+)\\]\\s*(.*)$/.exec(String(raw || "").trim());',
    '    if (!m) return { time: "", level: "INFO", msg: String(raw || "") };',
    '    const dt = new Date(m[1]);',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    const time = Number.isNaN(dt.getTime()) ? m[1] : (pad(dt.getMonth() + 1) + "-" + pad(dt.getDate()) + " " + pad(dt.getHours()) + ":" + pad(dt.getMinutes()) + ":" + pad(dt.getSeconds()));',
    '    return { time: time, level: m[2], msg: m[3] };',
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
    '      const active = seg.querySelector("button[aria-selected=\\"true\\"]") || seg.querySelector("button");',
    '      if (!thumb || !active || active.offsetWidth <= 0) return;',
    '      thumb.style.width = active.offsetWidth + "px";',
    '      thumb.style.transform = "translateX(" + active.offsetLeft + "px)";',
    '    });',
    '  }',
    '  async function patchConfig(patch, opts) {',
    '    const needRender = !opts || opts.rerender !== false;',
    '    const res = await api("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });',
    '    if (res.ok) {',
    '      cfg = res.config;',
    '      modStats = res.modules || modStats;',
    '      flashSaved();',
    '      if (needRender) render();',
    '    } else if (!needRender) {',
    '      render();',
    '    }',
    '  }',
    '  function switchHtml(path, checked, aria, disabled) {',
    '    return \'<label class="sn-switch" aria-label="\' + esc(aria) + \'"><input type="checkbox" data-toggle="\' + path + \'"\' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + \'/><span class="sn-track"><span class="sn-knob"></span></span></label>\';',
    '  }',
    '  function segHtml(group, current, options) {',
    '    return \'<div class="sn-seg" role="tablist"><span class="sn-thumb" aria-hidden="true"></span>\' + options.map(function (pair) {',
    '      const on = String(current) === String(pair[0]);',
    '      return \'<button type="button" role="tab" data-seg="\' + group + \'" data-val="\' + pair[0] + \'" aria-selected="\' + (on ? "true" : "false") + \'">\' + pair[1] + "</button>";',
    '    }).join("") + "</div>";',
    '  }',
    '  function unitFieldHtml(key, val, unit, aria) {',
    '    return \'<label class="st-unit-field"><input class="sn-input st-unit-inp" type="number" data-num="\' + key + \'" value="\' + val + \'" aria-label="\' + esc(aria) + \'" /><span>\' + esc(unit) + "</span></label>";',
    '  }',
    '  function pairFieldsHtml(k1, v1, u1, a1, k2, v2, u2, a2) {',
    '    return \'<div class="st-pair-fields">\' + unitFieldHtml(k1, v1, u1, a1) + unitFieldHtml(k2, v2, u2, a2) + "</div>";',
    '  }',
    '  function rowHtml(titleHtml, subText, rightHtml, disabled) {',
    '    return \'<div class="st-row\' + (disabled ? " is-disabled" : "") + \'"><div class="st-row-main"><div class="st-row-title">\' + titleHtml + \'</div><div class="st-row-sub">\' + subText + \'</div></div><div class="st-row-right">\' + rightHtml + "</div></div>";',
    '  }',
    '  function sectionHtml(cat, title, desc, bodyHtml) {',
    '    const hide = activeCat !== cat;',
    '    return \'<section class="st-sec" data-cat="\' + cat + \'"\' + (hide ? " hidden" : "") + \'><div class="st-sec-hd"><h2 class="st-sec-title">\' + title + \'</h2>\' + (desc ? \'<span class="st-sec-desc">\' + desc + "</span>" : "") + \'</div><div class="st-group">\' + bodyHtml + "</div></section>";',
    '  }',
    '',
    '  function render() {',
    '    const root = document.getElementById("settings-root");',
    '    if (!root || !cfg) return;',
    '    const m = cfg.modules, mem = cfg.memory, sp = cfg.spotlight, comp = cfg.composer, ux = cfg.ux;',
    '',
    '    function engineTag(key) {',
    '      return (modStats[key] && modStats[key].loaded) ? \'<span class="st-pill is-ok">运行中</span>\' : \'<span class="st-pill">0 KB 未加载</span>\';',
    '    }',
    '    function sliceTag(enabled) {',
    '      return enabled ? \'<span class="st-pill is-ok">已启用</span>\' : \'<span class="st-pill">未启用</span>\';',
    '    }',
    '',
    '    const isBalanced = mem.preset === "balanced" || (mem.gomemlimit === "3072MiB" && String(mem.gogc) === "50");',
    '    const isCompact = mem.preset === "compact" || (mem.gomemlimit === "2048MiB" && String(mem.gogc) === "35");',
    '    const hidePreset = activeCat !== "memory";',
    '    const presetSection =',
    '      \'<section class="st-sec" data-cat="memory"\' + (hidePreset ? " hidden" : "") + \'><div class="st-sec-hd"><h2 class="st-sec-title">保护强度</h2><span class="st-sec-desc">当前上限 \' + fmtLimitGb(mem.gomemlimit) + " · 回收系数 " + esc(mem.gogc) + \'</span></div>\'',
    '      + \'<div class="st-preset-grid" role="radiogroup" aria-label="内存保护强度">\'',
    '      + \'<button type="button" class="sn-card st-preset" role="radio" data-preset="balanced" aria-checked="\' + (isBalanced ? "true" : "false") + \'">\'',
    '      + \'<span class="st-preset-ic">\' + ICONS.shield + \'</span><span class="st-preset-name">平衡守护</span><span class="st-preset-sub">核心引擎上限 3 GB，温和回收，兼顾流畅响应与长时稳定。</span></button>\'',
    '      + \'<button type="button" class="sn-card st-preset" role="radio" data-preset="compact" aria-checked="\' + (isCompact ? "true" : "false") + \'">\'',
    '      + \'<span class="st-preset-ic">\' + ICONS.cpu + \'</span><span class="st-preset-name">紧缩省内存</span><span class="st-preset-sub">核心引擎上限 2 GB，更积极回收，适合 16 GB 等小内存设备。</span></button>\'',
    '      + "</div></section>";',
    '',
    '    const spPreviewStyle = sp.highlightStyle || "pill";',
    '    const spotlightPreview =',
    '      \'<div class="st-sp-preview" data-style="\' + esc(spPreviewStyle) + \'">\'',
    '      + \'<span class="st-sp-sample is-run"><i class="st-sp-dot"></i><span>代码重构与验证</span><b>03:18</b></span>\'',
    '      + \'<span class="st-sp-sample is-wait"><i class="st-sp-dot"></i><span>等待确认变更</span><b>00:42</b></span>\'',
    '      + \'<span class="st-sp-sample is-done"><i class="st-sp-dot"></i><span>接口性能排查</span><b>✓ 04:10</b></span>\'',
    '      + "</div>";',
    '',
    '    const hotspotList = (hotspots && hotspots.brainHotspots) || [];',
    '    const archiveList = (archives && archives.brainArchives) || [];',
    '    const hotspotHtml =',
    '      \'<div class="st-sub-hd"><span>待归档截图热点</span><span>\' + (hotspotList.length > 6 ? ("共 " + hotspotList.length + " 个 · 仅示前 6") : (hotspotList.length + " 个会话")) + "</span></div>"',
    '      + (hotspotList.length',
    '        ? hotspotList.slice(0, 6).map(function (h) {',
    '            return \'<div class="st-item-row"><span class="st-item-ic">\' + ICONS.folder + \'</span><div class="st-row-main"><div class="st-row-title">会话 \' + esc(h.conversationId.slice(0, 8)) + " · " + h.pngCount + " 张截图 (" + fmtMb(h.sizeMb) + ")</div><div class=\\"st-row-sub\\">已静置 " + h.idleHours + " 小时" + (h.eligible ? " · 达到自动归档条件" : "") + \'</div></div><button type="button" class="sn-btn sn-soft sn-sm" data-archive-conv="\' + esc(h.conversationId) + \'">立即归档</button></div>\';',
    '          }).join("")',
    '        : \'<div class="st-empty">当前无高密度截图热点会话</div>\');',
    '',
    '    const archiveHtml =',
    '      \'<div class="st-sub-hd" style="margin-top:6px;"><span>已归档历史包</span><span>\' + archiveList.length + " 个截图包 · CLI " + ((archives.cliArchive && archives.cliArchive.count) || 0) + " 个</span></div>"',
    '      + (archiveList.length',
    '        ? archiveList.slice(0, 8).map(function (a) {',
    '            return \'<div class="st-item-row"><span class="st-item-ic">\' + ICONS.archive + \'</span><div class="st-row-main"><div class="st-row-title">会话 \' + esc(a.conversationId.slice(0, 8)) + " · " + fmtMb(a.sizeMb) + \'</div><div class="st-row-sub st-ellipsis">\' + esc(a.name) + \'</div></div><button type="button" class="sn-btn sn-soft sn-sm" data-restore="\' + esc(a.id) + \'">还原</button></div>\';',
    '          }).join("")',
    '        : \'<div class="st-empty">暂无已归档截图包</div>\');',
    '',
    '    const alertList = (launchd && launchd.recentAlerts) || [];',
    '    const alertsHtml = alertList.length',
    '      ? \'<div class="st-log-wrap"><div class="st-log-box">\' + alertList.slice(0, 10).map(function (ln) {',
    '          const p = fmtLogLine(ln);',
    '          const lvCls = p.level === "CRITICAL" ? "is-crit" : (p.level === "WARN" ? "is-warn" : "is-ok");',
    '          return \'<div class="st-log-row"><span class="st-log-tm">\' + esc(p.time) + \'</span><span class="st-log-lv \' + lvCls + \'">\' + esc(p.level) + \'</span><span class="st-log-msg">\' + esc(p.msg) + "</span></div>";',
    '        }).join("") + \'</div><div class="st-log-fade" aria-hidden="true"></div></div>\'',
    '      : \'<div class="st-empty">暂无守护告警记录</div>\';',
    '',
    '    const launcherRow = launcher.supported',
    '      ? rowHtml("macOS 直启图标", launcher.installed ? ("已配置：" + esc(launcher.appPath)) : "在 ~/Applications 生成免改签名的直启图标（携带调试端口与内存限额）", \'<button id="btn-heal-launcher" type="button" class="sn-btn sn-soft sn-sm">同步限额</button><button id="btn-launcher" type="button" class="sn-btn sn-soft sn-sm">\' + (launcher.installed ? "移除图标" : "生成图标") + "</button>")',
    '      : "";',
    '    const launchdRow = launchd.supported',
    '      ? rowHtml("后台定时巡检 (LaunchAgent)", launchd.loaded ? ("运行中 · 每 " + Math.round((launchd.intervalSec || 900) / 60) + " 分钟自动巡检") : "关闭面板时仍可在后台周期兜底归档", (launchd.installed ? \'<button id="btn-launchd-run" type="button" class="sn-btn sn-soft sn-sm">立即巡检</button>\' : "") + \'<button id="btn-launchd-toggle" type="button" class="sn-btn sn-soft sn-sm">\' + (launchd.loaded ? "停用" : "启用") + "</button>")',
    '      : "";',
    '',
    '    const compOff = !m.composerIndicators;',
    '    const prevFoldOpen = Boolean(root.querySelector(".st-fold[open]"));',
    '    const hideThresholds = activeCat !== "memory";',
    '    const thresholdDetails =',
    '      \'<section class="st-sec" data-cat="memory"\' + (hideThresholds ? " hidden" : "") + \'><details class="st-fold"\' + (prevFoldOpen ? " open" : "") + \'>\'',
    '      + \'<summary class="st-fold-sum"><span>高级预警与归档阈值</span><span class="st-fold-right"><span>自定义数值阈值</span>\' + ICONS.chevronDown + "</span></summary>"',
    '      + \'<div class="st-fold-body">\'',
    '      + rowHtml("核心引擎内存 (预警 / 高危)", "超过预警在面板轻提示，超过高危触发系统通知", pairFieldsHtml("memory.lsMemWarnMb", mem.lsMemWarnMb, "MB", "核心引擎预警内存", "memory.lsMemCritMb", mem.lsMemCritMb, "MB", "核心引擎高危内存"))',
    '      + rowHtml("会话派生任务 (预警 / 高危)", "监控编译、测试、本地模型等子任务累计占用", pairFieldsHtml("memory.taskMemWarnMb", mem.taskMemWarnMb, "MB", "派生任务预警内存", "memory.taskMemCritMb", mem.taskMemCritMb, "MB", "派生任务高危内存"))',
    '      + rowHtml("打开文件数 (预警 / 高危)", "系统软上限 10,240，提前预警防文件句柄枯竭", pairFieldsHtml("memory.lsFdsWarn", mem.lsFdsWarn, "个", "文件数预警阈值", "memory.lsFdsCrit", mem.lsFdsCrit, "个", "文件数高危阈值"))',
    '      + rowHtml("闲置截图归档条件", "仅对超过静置时长且截图达标的空闲会话无损打包", pairFieldsHtml("memory.brainIdleHours", mem.brainIdleHours, "小时", "截图静置小时数", "memory.brainPngArchiveThreshold", mem.brainPngArchiveThreshold, "张", "截图触发数量"))',
    '      + rowHtml("陈旧 CLI 库归档条件", "保留最新若干库，超出时长无损移至归档目录", pairFieldsHtml("memory.cliDbKeepNewest", mem.cliDbKeepNewest, "个", "保留最新 CLI 库数量", "memory.cliDbMinAgeHours", mem.cliDbMinAgeHours, "小时", "归档最小静置小时"))',
    '      + "</div></details></section>";',
    '',
    '    root.innerHTML = [',
    '      presetSection,',
    '      sectionHtml("modules", "按需模块注册表", "关闭即零加载、零注入", [',
    '        rowHtml("内存守护 (Memory Guard)" + engineTag("memoryGuard"), "进程树内存归因、定时自愈、无损归档、温和 V8 GC 与启动器限额", switchHtml("modules.memoryGuard", m.memoryGuard, "内存守护")),',
    '        rowHtml("会话聚光灯 (Session Spotlight)" + engineTag("spotlight"), "左侧原生会话栏三态高亮、可折叠活跃区与毛玻璃 2×2 悬停遥测卡", switchHtml("modules.spotlight", m.spotlight, "会话聚光灯")),',
    '        rowHtml("增量 SQLite 用量统计" + engineTag("telemetry"), "基于 Node 内置 SQLite 增量聚合桌面与 CLI 消耗，内存开销极低", switchHtml("modules.telemetry", m.telemetry, "增量用量统计")),',
    '        rowHtml("输入框内联指标器" + sliceTag(m.composerIndicators), "与模型选择器同行显示上下文占用与吞吐（检测到 Powertools 自动退避）", switchHtml("modules.composerIndicators", m.composerIndicators, "输入框指标器")),',
    '        rowHtml("工作区体验增强" + sliceTag(m.workspaceUx), "紧凑对话排版、窗口未读任务计数与长文本粘贴自动转附件", switchHtml("modules.workspaceUx", m.workspaceUx, "工作区增强")),',
    '        rowHtml("轻量简体中文界面" + sliceTag(m.i18n), "仅润色高频界面词条，不改动对话正文与代码块", switchHtml("modules.i18n", m.i18n, "轻量中文界面"))',
    '      ].join("")),',
    '      sectionHtml("memory", "核心引擎限额", "修改后自动同步启动器", [',
    '        rowHtml("内存软上限 (GOMEMLIMIT)", "超出上限后核心引擎主动加快内存回收并归还空闲页", segHtml("memory.gomemlimit", mem.gomemlimit, [["2048MiB", "2 GB"], ["2560MiB", "2.5 GB"], ["3072MiB", "3 GB"], ["4096MiB", "4 GB"]])),',
    '        rowHtml("回收积极度 (GOGC)", "数值越小回收越早、内存占用越省，默认推荐 50", segHtml("memory.gogc", mem.gogc, [["35", "35"], ["50", "50"], ["75", "75"], ["100", "100"]])),',
    '        launcherRow',
    '      ].join("")),',
    '      sectionHtml("memory", "自动防护与系统守护", "全程不中断活跃会话", [',
    '        rowHtml("自动无损归档闲置截图", "压缩至 ~/.gemini/archive/ 并校验完整性，随时可还原", switchHtml("memory.autoArchiveIdleBrainPngs", mem.autoArchiveIdleBrainPngs, "自动归档截图")),',
    '        rowHtml("自动无损归档陈旧 CLI 库", "降低长期运行后的 SQLite 文件打开数", switchHtml("memory.autoArchiveStaleCliDbs", mem.autoArchiveStaleCliDbs, "自动归档 CLI 库")),',
    '        rowHtml("自动回收孤儿进程与大输出", "仅清理脱离主程序的残留服务与超 24 小时临时大输出", switchHtml("memory.autoCleanupOrphanSidecars", mem.autoCleanupOrphanSidecars, "自动清理孤儿")),',
    '        rowHtml("自动守护启动器内存限额", "客户端升级覆盖后自动恢复 GOMEMLIMIT 与 GOGC 参数", switchHtml("memory.autoHealLauncherMemLimit", mem.autoHealLauncherMemLimit, "守护启动器限额")),',
    '        rowHtml("高危内存桌面通知", "超出高危阈值时推送 macOS 通知并自动冷却防打扰", switchHtml("memory.enableNotifications", mem.enableNotifications, "系统通知")),',
    '        launchdRow',
    '      ].join("")),',
    '      thresholdDetails,',
    '      sectionHtml("spotlight", "会话聚光灯 (Session Spotlight)", "原生侧栏实时状态感知", [',
    '        rowHtml("侧栏高亮风格", "选择运行、等待与刚完成会话在左侧栏中的视觉呈现方式", segHtml("spotlight.highlightStyle", sp.highlightStyle, [["pill", "胶囊"], ["aurora", "极光"], ["subtle", "轻描"]])),',
    '        \'<div class="st-preview-wrap">\' + spotlightPreview + "</div>",',
    '        rowHtml("增强左侧原生会话列表", "为运行中、等待确认与刚完成会话提供三态柔和底色与悬停避让", switchHtml("spotlight.syncNativeSidebar", sp.syncNativeSidebar, "增强原生侧栏")),',
    '        rowHtml("顶部可折叠活跃会话区", "在左侧栏顶部聚合所有进行中与刚完成会话，点击直达切换", switchHtml("spotlight.showActiveDock", sp.showActiveDock, "活跃会话区")),',
    '        rowHtml("折叠态悬停速览浮窗", "活跃区收起时悬停标题行弹出毛玻璃快速跳转清单", switchHtml("spotlight.showDockPopover", sp.showDockPopover, "折叠态浮窗")),',
    '        rowHtml("行内实时计时与完成标记", "实时显示运行耗时并自动避让原生未读点，点开查看后自动消退", switchHtml("spotlight.showElapsedClock", sp.showElapsedClock, "行内计时")),',
    '        rowHtml("保留刚完成会话标记 (✓)", "后台任务完成后保留翡翠绿勾选提示直至切入查看", switchHtml("spotlight.showCompletedBadge", sp.showCompletedBadge, "刚完成标记")),',
    '        rowHtml("悬停毛玻璃 2×2 遥测卡", "悬停会话时展示总 Token、缓存命中率、参考费用与平均速度", switchHtml("spotlight.showHoverCard", sp.showHoverCard, "悬停遥测卡")),',
    '        rowHtml("遥测卡底栏耗时与轮次", "补充展示已执行时长、等待暂停或上轮总耗时与开始时间", switchHtml("spotlight.showHoverDuration", sp.showHoverDuration, "底栏耗时"))',
    '      ].join("")),',
    '      sectionHtml("prefs", "计量与工作区偏好", "修改后即时同步界面", [',
    '        rowHtml("计价币种与计数单位", "自定义面板和遥测卡中的金额币种与 Token 缩写方式", segHtml("currency", cfg.currency, [["USD", "USD"], ["CNY", "CNY"]]) + segHtml("tokenUnit", cfg.tokenUnit, [["compact", "K/M"], ["zh", "万/亿"]])),',
    '        rowHtml("输入框额度双环指示器", compOff ? "需先在「按需模块注册表」开启输入框内联指标器" : "读取本地配额缓存展示 5 小时与周额度进度", switchHtml("composer.quotaRing", comp.quotaRing, "额度双环", compOff), compOff),',
    '        rowHtml("输入框指标仅图标模式", compOff ? "需先在「按需模块注册表」开启输入框内联指标器" : "隐藏文字标签，仅保留紧凑进度圆环", switchHtml("composer.compactIcons", comp.compactIcons, "仅图标模式", compOff), compOff),',
    '        rowHtml("紧凑对话排版", "适度收紧对话消息纵向留白，保持原生阅读字号", switchHtml("ux.compactLayout", ux.compactLayout, "紧凑排版")),',
    '        rowHtml("窗口未读任务计数", "后台会话完成后在窗口标题栏实时展示未读完成数", switchHtml("ux.taskbarUnreadBadge", ux.taskbarUnreadBadge, "未读计数")),',
    '        rowHtml("粘贴长文本自动转附件", "超过 " + ux.pasteCollapseThreshold + " 字符时自动转存为本地文件引用", switchHtml("ux.pasteCollapse", ux.pasteCollapse, "长文本转附件"))',
    '      ].join("")),',
    '      sectionHtml("memory", "缓存热点与无损归档", "所有归档均可随时无损还原", hotspotHtml + archiveHtml),',
    '      sectionHtml("memory", "最近守护记录", "本地时间 · 只读审计", alertsHtml),',
    '      sectionHtml("prefs", "维护、备份与版本", "Keel v' + escapeHtml(version) + '", [',
    '        \'<div class="st-maint-bar"><div class="st-maint-left"><button id="btn-check-update" type="button" class="sn-btn sn-soft sn-sm">检查更新</button><button id="btn-export" type="button" class="sn-btn sn-soft sn-sm">导出配置</button><button id="btn-import" type="button" class="sn-btn sn-soft sn-sm">导入配置</button></div><button id="btn-reset" type="button" class="sn-btn sn-danger-soft sn-sm">恢复默认</button></div>\'',
    '        + \'<div id="update-status" class="st-maint-sub">支持导出或导入 JSON 配置，并可检测 GitHub 最新版本</div>\'',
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
    '        patchConfig(patch, { rerender: path[0] === "modules" });',
    '      };',
    '    });',
    '    document.querySelectorAll("input[data-num]").forEach(function (inp) {',
    '      inp.onchange = function () {',
    '        const parts = inp.getAttribute("data-num").split(".");',
    '        const val = Number(inp.value);',
    '        if (!Number.isFinite(val)) return;',
    '        const patch = parts.length === 2 ? { [parts[0]]: { [parts[1]]: val } } : { [parts[0]]: val };',
    '        patchConfig(patch, { rerender: false });',
    '      };',
    '    });',
    '    document.querySelectorAll("button[data-seg]").forEach(function (btn) {',
    '      btn.onclick = function () {',
    '        const group = btn.getAttribute("data-seg");',
    '        const val = btn.getAttribute("data-val");',
    '        const seg = btn.closest(".sn-seg");',
    '        if (seg) {',
    '          seg.querySelectorAll("button[data-seg]").forEach(function (b) {',
    '            b.setAttribute("aria-selected", String(b === btn));',
    '          });',
    '          syncAllSegs();',
    '        }',
    '        if (group === "spotlight.highlightStyle") {',
    '          const pv = document.querySelector(".st-sp-preview");',
    '          if (pv) pv.setAttribute("data-style", val);',
    '        }',
    '        const parts = group.split(".");',
    '        const patch = parts.length === 2 ? { [parts[0]]: { [parts[1]]: val } } : { [parts[0]]: val };',
    '        patchConfig(patch, { rerender: group === "memory.gomemlimit" || group === "memory.gogc" });',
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
    '  /* 顶部吸顶分类切换（自动复位滚动高度至顶部） */',
    '  const stScrollEl = document.getElementById("st-scroll");',
    '  const stTopbarEl = document.getElementById("st-topbar");',
    '  function syncTopbarBlur() {',
    '    if (stTopbarEl && stScrollEl) stTopbarEl.classList.toggle("is-scrolled", stScrollEl.scrollTop > 4);',
    '  }',
    '  if (stScrollEl) stScrollEl.addEventListener("scroll", syncTopbarBlur, { passive: true });',
    '  function syncCatTabSelected() {',
    '    document.querySelectorAll("#cat-nav button[data-cat-tab]").forEach(function (x) {',
    '      x.setAttribute("aria-selected", String(x.getAttribute("data-cat-tab") === activeCat));',
    '    });',
    '  }',
    '  syncCatTabSelected();',
    '  document.querySelectorAll("#cat-nav button[data-cat-tab]").forEach(function (b) {',
    '    b.onclick = function () {',
    '      const next = b.getAttribute("data-cat-tab") || "modules";',
    '      if (next === activeCat) return;',
    '      activeCat = next;',
    '      syncCatTabSelected();',
    '      if (stScrollEl) stScrollEl.scrollTop = 0;',
    '      syncTopbarBlur();',
    '      syncAllSegs();',
    '      render();',
    '      const rootEl = document.getElementById("settings-root");',
    '      if (rootEl) { rootEl.classList.remove("is-entering"); void rootEl.offsetWidth; rootEl.classList.add("is-entering"); }',
    '    };',
    '  });',
    '  const backBtn = document.getElementById("btn-back-panel");',
    '  if (backBtn) {',
    '    const theme = new URLSearchParams(location.search).get("theme");',
    '    if (theme) backBtn.href = "/?token=" + encodeURIComponent(TOKEN) + "&theme=" + encodeURIComponent(theme);',
    '  }',
    '  window.addEventListener("message", function (ev) {',
    '    const cat = ev && ev.data && ev.data.type === "agy-keel-set-cat" ? ev.data.cat : "";',
    '    if (cat && ["modules", "memory", "spotlight", "prefs"].indexOf(cat) !== -1 && cat !== activeCat) {',
    '      activeCat = cat; syncCatTabSelected(); if (stScrollEl) stScrollEl.scrollTop = 0; syncTopbarBlur(); syncAllSegs(); render();',
    '    }',
    '  });',
    '  window.addEventListener("resize", syncAllSegs);',
    '',
    '  async function boot() {',
    '    const res = await Promise.all([api("/api/state"), api("/api/memory/archives"), api("/api/memory/hotspots"), api("/api/launcher"), api("/api/memory/launchd")]);',
    '    cfg = res[0].config; modStats = res[0].modules || {}; archives = res[1] || archives; hotspots = res[2] || hotspots; launcher = res[3] || launcher; launchd = res[4] || launchd;',
    '    render();',
    '  }',
    '  requestAnimationFrame(syncAllSegs);',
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
      .st-shell { position: relative; height: 100dvh; overflow: hidden; background: var(--sn-canvas); }

      /* 全宽悬浮高斯模糊吸顶标题与分类导航栏 */
      .st-topbar {
        position: absolute; top: 0; left: 0; right: 0; z-index: 20;
        background: var(--sn-glass-head);
        -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
        border-bottom: 1px solid var(--sn-line);
        padding: ${embedded ? '14px 28px 12px' : '12px 20px 10px'};
        transition: box-shadow 180ms var(--sn-ease-out);
      }
      .st-topbar.is-scrolled { box-shadow: 0 4px 16px rgba(15, 23, 42, .035); }
      .st-topbar-in { max-width: 660px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
      .st-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .st-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .st-title { font: 600 19px/24px var(--sn-sans); letter-spacing: -.018em; color: var(--sn-label); margin: 0; }
      .st-ver-badge { padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; }
      .st-lead { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      .st-scroll { height: 100%; overflow-y: auto; scrollbar-gutter: stable; padding: ${embedded ? '100px 28px 48px' : '96px 20px 44px'}; }
      .st-wrap { max-width: 660px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; animation: mg-pane-in 200ms var(--sn-ease-out-strong); }

      /* 分组标题 + 瓷白单层容器 */
      .st-sec { display: flex; flex-direction: column; gap: 8px; }
      .st-sec-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 2px; }
      .st-sec-title { font: 600 13px/18px var(--sn-sans); color: var(--sn-label2); margin: 0; }
      .st-sec-desc { font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }

      /* 双选强度卡片 */
      .st-preset-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .st-preset {
        all: unset; box-sizing: border-box;
        display: flex; flex-direction: column; gap: 6px; padding: 14px 16px;
        border-radius: var(--sn-r-lg); background: var(--sn-raised);
        box-shadow: var(--sn-card-shadow); cursor: pointer; text-align: left;
        transition: transform 110ms var(--sn-ease-out), background-color 150ms var(--sn-ease-out), box-shadow 150ms var(--sn-ease-out);
      }
      @media (hover: hover) { .st-preset:hover:not([aria-checked="true"]) { background: var(--sn-fill-hover-solid); } }
      .st-preset:active { transform: scale(.985); }
      .st-preset[aria-checked="true"] { background: var(--sn-accent-tint); box-shadow: inset 0 0 0 1.5px var(--sn-accent-line); }
      .st-preset-ic { color: var(--sn-label2); transition: color 150ms var(--sn-ease-out); }
      .st-preset[aria-checked="true"] .st-preset-ic { color: var(--sn-accent); }
      .st-preset-name { font: 600 13.5px/19px var(--sn-sans); color: var(--sn-label); }
      .st-preset-sub { font: 400 12px/17px var(--sn-sans); color: var(--sn-label3); }

      .st-group { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); padding: 4px 16px; }
      .st-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; min-height: 54px; transition: opacity 150ms var(--sn-ease-out); }
      .st-row.is-disabled { opacity: .52; }
      .st-row + .st-row { border-top: 1px solid var(--sn-line); }
      .st-row-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
      .st-row-title { font: 500 13px/19px var(--sn-sans); color: var(--sn-label); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .st-row-sub { font: 400 11.5px/17px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .st-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .st-row-right { flex: none; display: inline-flex; align-items: center; gap: 8px; }
      .st-pill { padding: 1px 7px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10.5px/16px var(--sn-sans); }
      .st-pill.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }

      /* 独立内嵌单位输入框组合（统一 94px 固定宽度，五行垂线笔直对齐） */
      .st-pair-fields { display: inline-flex; align-items: center; gap: 8px; }
      .st-unit-field {
        display: inline-flex; align-items: center; justify-content: space-between;
        width: 94px; height: 28px; padding: 0 8px; gap: 4px;
        border-radius: 7px; background: var(--sn-sunken);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        transition: box-shadow 140ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out);
      }
      .st-unit-field:focus-within { background: var(--sn-raised); box-shadow: inset 0 0 0 1.5px var(--sn-accent); }
      .st-unit-field input.st-unit-inp {
        all: unset; flex: 1; min-width: 0; text-align: right; height: 26px; background: transparent; box-shadow: none;
        font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label);
        appearance: textfield; -moz-appearance: textfield;
      }
      .st-unit-field input::-webkit-outer-spin-button, .st-unit-field input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      .st-unit-field span { font: 400 11px/1 var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }

      /* 可折叠高级阈值卡片 */
      .st-fold { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); overflow: hidden; }
      .st-fold-sum {
        list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 13px 16px; cursor: pointer; user-select: none;
        font: 500 13px/18px var(--sn-sans); color: var(--sn-label);
      }
      .st-fold-sum::-webkit-details-marker { display: none; }
      .st-fold-right { display: inline-flex; align-items: center; gap: 6px; font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); }
      .st-fold-right .sn-ic { transition: transform 180ms var(--sn-ease-out); }
      .st-fold[open] .st-fold-right .sn-ic { transform: rotate(180deg); }
      .st-fold-body { padding: 0 16px 4px; border-top: 1px solid var(--sn-line); }

      /* 聚光灯风格实时迷你预览 */
      .st-preview-wrap { padding: 6px 0 12px; border-top: 1px solid var(--sn-line); }
      .st-sp-preview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .st-sp-sample {
        position: relative; display: flex; align-items: center; gap: 6px;
        height: 30px; padding: 0 9px; border-radius: 8px;
        font: 500 11px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
        color: var(--sn-label); overflow: hidden;
      }
      .st-sp-sample > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .st-sp-sample > b { font-weight: 500; font-size: 10.5px; flex: none; }
      .st-sp-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
      .st-sp-sample.is-run .st-sp-dot { background: var(--sn-viz-1); }
      .st-sp-sample.is-run > b { color: var(--sn-viz-1); }
      .st-sp-sample.is-wait .st-sp-dot { background: var(--sn-viz-5); }
      .st-sp-sample.is-wait > b { color: var(--sn-warning); }
      .st-sp-sample.is-done .st-sp-dot { background: var(--sn-viz-4); }
      .st-sp-sample.is-done > b { color: var(--sn-success); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-run { background: color-mix(in srgb, var(--sn-viz-1) 11%, transparent); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-wait { background: color-mix(in srgb, var(--sn-viz-5) 13%, transparent); }
      .st-sp-preview[data-style="pill"] .st-sp-sample.is-done { background: color-mix(in srgb, var(--sn-viz-4) 11%, transparent); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample { background: var(--sn-canvas); box-shadow: inset 0 -2px 0 var(--sn-line); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-run { box-shadow: inset 0 -2px 0 var(--sn-viz-1); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-wait { box-shadow: inset 0 -2px 0 var(--sn-viz-5); }
      .st-sp-preview[data-style="aurora"] .st-sp-sample.is-done { box-shadow: inset 0 -2px 0 var(--sn-viz-4); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample { background: transparent; box-shadow: inset 0 0 0 1px var(--sn-line); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-run { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-1) 42%, transparent); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-wait { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-5) 45%, transparent); }
      .st-sp-preview[data-style="subtle"] .st-sp-sample.is-done { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-viz-4) 42%, transparent); }

      /* 热点与归档子标题与纯净裸图标列表行 */
      .st-sub-hd { display: flex; align-items: center; justify-content: space-between; padding: 10px 0 4px; font: 600 11.5px/16px var(--sn-sans); color: var(--sn-label3); }
      .st-item-row { display: flex; align-items: center; gap: 10px; padding: 9px 0; }
      .st-item-row + .st-item-row { border-top: 1px solid var(--sn-line); }
      .st-item-ic { width: 20px; height: 20px; color: var(--sn-label3); display: grid; place-items: center; flex: none; }
      .st-empty { padding: 10px 0 12px; font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      /* 本地时间彩色分级日志 + 底部渐隐 */
      .st-log-wrap { position: relative; padding: 8px 0; }
      .st-log-box { display: flex; flex-direction: column; gap: 6px; max-height: 176px; overflow-y: auto; padding-bottom: 18px; }
      .st-log-fade { position: absolute; left: 0; right: 0; bottom: 0; height: 28px; pointer-events: none; background: linear-gradient(to bottom, transparent, var(--sn-raised)); }
      .st-log-row { display: grid; grid-template-columns: 96px 52px minmax(0, 1fr); align-items: baseline; gap: 8px; font: 400 11.5px/17px var(--sn-sans); }
      .st-log-tm { font: 400 11px/16px var(--sn-mono); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .st-log-lv { display: inline-flex; justify-content: center; padding: 1px 5px; border-radius: 4px; font: 600 10px/14px var(--sn-mono); background: var(--sn-pill-bg); color: var(--sn-label2); }
      .st-log-lv.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .st-log-lv.is-crit { background: var(--sn-danger-bg); color: var(--sn-danger-ink); }
      .st-log-lv.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }
      .st-log-msg { color: var(--sn-label2); min-width: 0; word-break: break-word; }

      /* 维护区安全隔离布局 */
      .st-maint-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 0 6px; flex-wrap: wrap; }
      .st-maint-left { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .st-maint-sub { padding-bottom: 12px; font: 400 11.5px/16px var(--sn-sans); color: var(--sn-label3); }

      @keyframes st-stage-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }
      #settings-root.is-entering { animation: st-stage-in 210ms var(--sn-ease-out-strong); }
      @media (prefers-reduced-motion: reduce) { #settings-root.is-entering { animation: none; } }

      #save-toast {
        position: fixed; right: 20px; bottom: 20px; z-index: 40;
        padding: 7px 14px; border-radius: var(--sn-r-full);
        background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow);
        font: 500 12px/16px var(--sn-sans); opacity: 0; transform: translateY(8px); pointer-events: none;
        transition: opacity 160ms var(--sn-ease-out), transform 180ms var(--sn-ease-out-strong);
      }
      #save-toast.show { opacity: 1; transform: none; }

      @media (max-width: 560px) {
        .st-topbar { padding: 12px 14px 10px; }
        .st-scroll { padding: 14px 14px 36px; }
        .st-preset-grid, .st-sp-preview { grid-template-columns: 1fr; }
        .st-row { flex-wrap: wrap; gap: 10px; }
        .st-log-row { grid-template-columns: 86px 48px minmax(0, 1fr); }
      }
    }
  </style>
</head>
<body>
  <div class="st-shell">
    <header id="st-topbar" class="st-topbar">
      <div class="st-topbar-in">
        <div class="st-head">
          <div class="st-head-left">
            ${embedded ? '' : `<a id="btn-back-panel" class="sn-btn sn-ghost sn-ibtn" href="/?token=${encodeURIComponent(authToken)}" aria-label="返回面板" title="返回面板">${icons.arrowLeft}</a>`}
            <h1 class="st-title">Keel</h1>
            <span class="st-ver-badge">v${escapeHtml(version)}</span>
          </div>
          <div id="cat-nav" class="sn-seg keel-seg-sm" role="tablist" aria-label="设置分类筛选">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-cat-tab="modules" aria-selected="true">模块</button>
            <button type="button" role="tab" data-cat-tab="memory" aria-selected="false">守护</button>
            <button type="button" role="tab" data-cat-tab="spotlight" aria-selected="false">聚光灯</button>
            <button type="button" role="tab" data-cat-tab="prefs" aria-selected="false">偏好</button>
          </div>
        </div>
        <p class="st-lead">按需加载的 Antigravity 统一微核：内存守护、会话聚光灯、增量用量与工作区增强，关闭即零占用。</p>
      </div>
    </header>

    <div id="st-scroll" class="st-scroll">
      <div class="st-wrap">
        <main id="settings-root" style="display:flex;flex-direction:column;gap:16px;">
          <!-- 首屏静态骨架屏，消除数据返回前的空白闪帧 -->
          <div class="st-group" style="padding:16px;display:flex;flex-direction:column;gap:12px;">
            <div class="sn-sk" style="height:16px;width:120px;"></div>
            <div class="sn-sk" style="height:42px;width:100%;"></div>
            <div class="sn-sk" style="height:42px;width:100%;"></div>
          </div>
          <div class="st-group" style="padding:16px;display:flex;flex-direction:column;gap:12px;">
            <div class="sn-sk" style="height:16px;width:140px;"></div>
            <div class="sn-sk" style="height:36px;width:100%;"></div>
            <div class="sn-sk" style="height:36px;width:100%;"></div>
          </div>
        </main>
      </div>
    </div>
  </div>
  <div id="save-toast" role="status" aria-live="polite"></div>
  <script>${renderHostThemeSyncScript()}\n${clientScript}</script>
</body>
</html>`;
}

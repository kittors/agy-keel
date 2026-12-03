import { escapeHtml } from '../core/format.mjs';
import { renderFoundationCss, renderHostThemeSyncScript, SOLAR_ICONS } from './foundation.mjs';

export function renderSettingsViewHtml({ authToken = '', version = '0.1.0', embedded = false } = {}) {
  const clientScript = [
    '(function () {',
    '  const TOKEN = ' + JSON.stringify(authToken) + ';',
    '  let cfg = null;',
    '  let modStats = {};',
    '  let archives = { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } };',
    '  let launcher = { supported: false, installed: false };',
    '',
    '  function headers(extra) {',
    '    return Object.assign(TOKEN ? { "x-keel-token": TOKEN } : {}, extra || {});',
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
    '    const el = document.getElementById("save-pill");',
    '    if (!el) return;',
    '    el.textContent = msg || "已保存并即时生效";',
    '    el.style.display = "inline-flex";',
    '    clearTimeout(el._t);',
    '    el._t = setTimeout(function () { el.style.display = "none"; }, 2400);',
    '  }',
    '  async function patchConfig(patch) {',
    '    const res = await api("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });',
    '    if (res.ok) { cfg = res.config; modStats = res.modules || modStats; flashSaved(); render(); }',
    '  }',
    '  function toggleHtml(id, checked) {',
    '    return \'<button type="button" role="switch" class="keel-switch" data-toggle="\' + id + \'" aria-checked="\' + (checked ? "true" : "false") + \'"><span class="keel-switch-thumb"></span></button>\';',
    '  }',
    '  function segHtml(group, current, options) {',
    '    return \'<div class="keel-seg">\' + options.map(function (pair) {',
    '      return \'<button type="button" class="keel-seg-btn\' + (String(current) === String(pair[0]) ? " active" : "") + \'" data-seg="\' + group + \'" data-val="\' + pair[0] + \'">\' + pair[1] + "</button>";',
    '    }).join("") + "</div>";',
    '  }',
    '  function rowItem(labelHtml, desc, controlHtml) {',
    '    return \'<div class="keel-item"><div><div class="keel-item-label">\' + labelHtml + \'</div><div class="keel-item-desc">\' + desc + "</div></div>" + controlHtml + "</div>";',
    '  }',
    '',
    '  function render() {',
    '    const root = document.getElementById("settings-root");',
    '    if (!root || !cfg) return;',
    '    const m = cfg.modules, mem = cfg.memory, sp = cfg.spotlight, comp = cfg.composer, ux = cfg.ux;',
    '    function modBadge(key) {',
    '      return (modStats[key] && modStats[key].loaded) ? \'<span class="keel-badge ok">运行中</span>\' : \'<span class="keel-badge">0 KB 未加载</span>\';',
    '    }',
    '    const archiveHtml = (archives.brainArchives && archives.brainArchives.length)',
    '      ? archives.brainArchives.slice(0, 6).map(function (a) {',
    '          return rowItem(esc(a.conversationId.slice(0, 12)) + " · " + a.sizeMb + " MB", esc(a.name), \'<button class="keel-btn keel-btn-sm" data-restore="\' + esc(a.id) + \'">还原</button>\');',
    '        }).join("")',
    '      : \'<div class="keel-muted" style="padding:6px 0;">暂无已归档截图包</div>\';',
    '',
    '    const launcherRow = launcher.supported',
    '      ? rowItem("macOS 直启图标（自带调试端口与内存限额）", launcher.installed ? ("已生成：" + esc(launcher.appPath)) : "在 ~/Applications 生成免改原版签名的直启图标", \'<button id="btn-launcher" class="keel-btn keel-btn-sm">\' + (launcher.installed ? "移除图标" : "一键生成") + "</button>")',
    '      : "";',
    '',
    '    root.innerHTML = [',
    '      \'<section class="keel-card"><h2 class="keel-sec-title"><span>按需模块注册表</span><span class="keel-muted">关闭即彻底释放内存</span></h2>\',',
    '      rowItem("内存守护（Memory Guard） " + modBadge("memoryGuard"), "全进程树内存归因、FD/RPC 风暴监控、无损归档、温和 V8 GC 与启动器限额", toggleHtml("modules.memoryGuard", m.memoryGuard)),',
    '      rowItem("会话聚光灯（Session Spotlight） " + modBadge("spotlight"), "侧栏三态高亮、可折叠活跃会话坞与 2×2 悬停遥测卡", toggleHtml("modules.spotlight", m.spotlight)),',
    '      rowItem("增量 SQLite 用量统计 " + modBadge("telemetry"), "基于 Node 原生 SQLite 增量聚合桌面与 CLI 用量，常驻堆内存低于 10 MB", toggleHtml("modules.telemetry", m.telemetry)),',
    '      rowItem("输入框极简指标器", "上下文圆环、吞吐速度码表、TTFT 与子智能体摘要", toggleHtml("modules.composerIndicators", m.composerIndicators)),',
    '      rowItem("工作区体验与外观增强", "紧凑排版、左侧大纲保活、未读提醒、长文本粘贴转附件与自定义样式", toggleHtml("modules.workspaceUx", m.workspaceUx)),',
    '      rowItem("轻量简体中文界面", "仅加载高频界面词典（小于 18 KB），绝不触碰聊天正文与代码块", toggleHtml("modules.i18n", m.i18n)),',
    '      "</section>",',
    '      \'<section class="keel-card"><h2 class="keel-sec-title"><span>内存守护与系统启动</span></h2>\',',
    '      rowItem("守护预设", "16 GB 内存设备推荐「紧凑」，32 GB+ 推荐「平衡」", segHtml("memory.preset", mem.preset, [["balanced", "平衡"], ["compact", "紧凑"]])),',
    '      rowItem("核心引擎上限（GOMEMLIMIT）", "限制 Go 运行时堆内存并积极归还给 macOS", segHtml("memory.gomemlimit", mem.gomemlimit, [["2048MiB", "2G"], ["2560MiB", "2.5G"], ["3072MiB", "3G"], ["4096MiB", "4G"]])),',
    '      rowItem("垃圾回收积极度（GOGC）", "数值越低回收越勤快，默认 50", segHtml("memory.gogc", mem.gogc, [["35", "35"], ["50", "50"], ["75", "75"], ["100", "100"]])),',
    '      rowItem("自动无损归档闲置截图与陈旧 CLI 库", "归档至 ~/.gemini/archive/，随时可无损还原", toggleHtml("memory.autoArchiveIdleBrainPngs", mem.autoArchiveIdleBrainPngs)),',
    '      rowItem("自动清理孤儿 Sidecar 进程", "仅清理脱离主引擎的 PPID=1 残留插件进程", toggleHtml("memory.autoCleanupOrphanSidecars", mem.autoCleanupOrphanSidecars)),',
    '      launcherRow,',
    '      "</section>",',
    '      \'<section class="keel-card"><h2 class="keel-sec-title"><span>聚光灯、计量与界面体验</span></h2>\',',
    '      rowItem("侧栏高亮风格", "纯净胶囊 / 轻极光 / 轻描底色，统一无左侧竖条", segHtml("spotlight.highlightStyle", sp.highlightStyle, [["pill", "胶囊"], ["aurora", "极光"], ["subtle", "轻描"]])),',
    '      rowItem("侧栏可折叠活跃会话坞", "顶部聚合运行中与待确认会话，空闲自动隐藏", toggleHtml("spotlight.showActiveDock", sp.showActiveDock)),',
    '      rowItem("悬停 2×2 遥测卡片", "展示总 Token、缓存命中率、预估费用与平均速度", toggleHtml("spotlight.showHoverCard", sp.showHoverCard)),',
    '      rowItem("显示币种与 Token 单位", "切换美元/人民币与国际/中文计数单位", \'<div style="display:flex;gap:6px;">\' + segHtml("currency", cfg.currency, [["USD", "USD"], ["CNY", "CNY"]]) + segHtml("tokenUnit", cfg.tokenUnit, [["compact", "K/M"], ["zh", "万/亿"]]) + "</div>"),',
    '      rowItem("紧凑排版", "收紧行高与段落间距，保留原生字号", toggleHtml("ux.compactLayout", ux.compactLayout)),',
    '      rowItem("窄屏保活左侧会话目录与未读标题提醒", "后台完成时在窗口标题展示 (N) 未读数", toggleHtml("ux.taskbarUnreadBadge", ux.taskbarUnreadBadge)),',
    '      rowItem("粘贴长文本自动转为附件（超过 " + ux.pasteCollapseThreshold + " 字）", "避免巨型日志撑爆输入框，保存于 keel 私有目录", toggleHtml("ux.pasteCollapse", ux.pasteCollapse)),',
    '      rowItem("输入框指标仅图标模式", "进一步精简输入框底部占用宽度", toggleHtml("composer.compactIcons", comp.compactIcons)),',
    '      "</section>",',
    '      \'<section class="keel-card"><h2 class="keel-sec-title"><span>无损归档还原（CLI 库已归档 \' + ((archives.cliArchive && archives.cliArchive.count) || 0) + " 个）</span></h2>" + archiveHtml + "</section>",',
    '      \'<section class="keel-card"><h2 class="keel-sec-title"><span>配置迁移与重置</span></h2><div style="display:flex;gap:8px;flex-wrap:wrap;"><button id="btn-export" class="keel-btn keel-btn-sm">导出配置 JSON</button><button id="btn-import" class="keel-btn keel-btn-sm">导入配置 JSON</button><button id="btn-reset" class="keel-btn keel-btn-danger keel-btn-sm">恢复默认设置</button></div></section>\'',
    '    ].join("");',
    '    bindEvents();',
    '  }',
    '',
    '  function bindEvents() {',
    '    document.querySelectorAll("[data-toggle]").forEach(function (btn) {',
    '      btn.addEventListener("click", function () {',
    '        const path = btn.getAttribute("data-toggle").split(".");',
    '        const cur = btn.getAttribute("aria-checked") === "true";',
    '        const patch = path.length === 2 ? { [path[0]]: { [path[1]]: !cur } } : { [path[0]]: !cur };',
    '        patchConfig(patch);',
    '      });',
    '    });',
    '    document.querySelectorAll("[data-seg]").forEach(function (btn) {',
    '      btn.addEventListener("click", function () {',
    '        const group = btn.getAttribute("data-seg");',
    '        const val = btn.getAttribute("data-val");',
    '        if (group === "memory.preset") {',
    '          api("/api/memory/preset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preset: val }) })',
    '            .then(function (r) { if (r.ok) { cfg = r.config; flashSaved("已应用预设"); render(); } });',
    '          return;',
    '        }',
    '        const parts = group.split(".");',
    '        const patch = parts.length === 2 ? { [parts[0]]: { [parts[1]]: val } } : { [parts[0]]: val };',
    '        patchConfig(patch);',
    '      });',
    '    });',
    '    const lBtn = document.getElementById("btn-launcher");',
    '    if (lBtn) lBtn.addEventListener("click", async function () {',
    '      const res = await api("/api/launcher", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: launcher.installed ? "remove" : "create" }) });',
    '      launcher = res.launcher || launcher;',
    '      flashSaved(launcher.installed ? "已生成直启图标" : "已移除直启图标");',
    '      render();',
    '    });',
    '    document.querySelectorAll("[data-restore]").forEach(function (btn) {',
    '      btn.addEventListener("click", async function () {',
    '        const id = btn.getAttribute("data-restore");',
    '        const res = await api("/api/memory/restore-archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archiveId: id }) });',
    '        flashSaved(res.ok ? ("已还原 " + res.restoredCount + " 张截图") : (res.error || "还原失败"));',
    '      });',
    '    });',
    '    const expBtn = document.getElementById("btn-export");',
    '    if (expBtn) expBtn.addEventListener("click", async function () {',
    '      const bundle = await api("/api/config/export");',
    '      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });',
    '      const a = document.createElement("a");',
    '      a.href = URL.createObjectURL(blob);',
    '      a.download = "agy-keel-config.json";',
    '      a.click();',
    '      flashSaved("已导出配置");',
    '    });',
    '    const impBtn = document.getElementById("btn-import");',
    '    if (impBtn) impBtn.addEventListener("click", function () {',
    '      const input = document.createElement("input");',
    '      input.type = "file";',
    '      input.accept = ".json,application/json";',
    '      input.onchange = async function () {',
    '        const file = input.files && input.files[0];',
    '        if (!file) return;',
    '        const text = await file.text();',
    '        const res = await api("/api/config/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: text });',
    '        if (res.ok) { cfg = res.config; flashSaved("已导入并应用配置"); render(); }',
    '        else { flashSaved(res.error || "导入失败"); }',
    '      };',
    '      input.click();',
    '    });',
    '    const rstBtn = document.getElementById("btn-reset");',
    '    if (rstBtn) rstBtn.addEventListener("click", async function () {',
    '      const res = await api("/api/config/reset", { method: "POST" });',
    '      if (res.ok) { cfg = res.config; modStats = res.modules || modStats; flashSaved("已恢复默认配置"); render(); }',
    '    });',
    '  }',
    '',
    '  async function boot() {',
    '    const res = await Promise.all([api("/api/state"), api("/api/memory/archives"), api("/api/launcher")]);',
    '    cfg = res[0].config;',
    '    modStats = res[0].modules || {};',
    '    archives = res[1] || archives;',
    '    launcher = res[2] || launcher;',
    '    render();',
    '  }',
    '  boot();',
    '})();'
  ].join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Keel 设置</title>
  <style>
    ${renderFoundationCss()}
    .keel-settings-wrap { max-width:720px; margin:0 auto; padding:${embedded ? '16px 20px 28px' : '14px 16px 28px'}; display:flex; flex-direction:column; gap:14px; }
    .keel-sec-title { font-size:13px; font-weight:600; margin:0 0 10px; display:flex; align-items:center; justify-content:space-between; }
    .keel-item { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 0; border-top:1px solid var(--keel-border); }
    .keel-item:first-of-type { border-top:0; padding-top:2px; }
    .keel-item:last-of-type { padding-bottom:2px; }
    .keel-item-label { font-size:13px; font-weight:500; }
    .keel-item-desc { font-size:11px; color:var(--keel-text-3); margin-top:2px; }
  </style>
</head>
<body>
  <div class="keel-settings-wrap">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <div style="display:flex;align-items:center;gap:8px;">
        ${embedded ? '' : `<a class="keel-icon-btn" href="/?token=${encodeURIComponent(authToken)}" aria-label="返回面板">${SOLAR_ICONS.arrowLeft}</a>`}
        <div>
          <h1 style="font-size:16px;font-weight:700;margin:0;">Keel 设置</h1>
          <div class="keel-muted">v${escapeHtml(version)} · 单进程微核 · 关闭模块即 0 内存加载与 0 字节注入</div>
        </div>
      </div>
      <span id="save-pill" class="keel-badge ok" style="display:none;">已保存</span>
    </div>
    <div id="settings-root" class="keel-muted">正在加载配置…</div>
  </div>
  <script>${renderHostThemeSyncScript()}\n${clientScript}</script>
</body>
</html>`;
}

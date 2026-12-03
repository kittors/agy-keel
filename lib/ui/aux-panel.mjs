import { escapeHtml } from '../core/format.mjs';
import { renderFoundationCss, renderHostThemeSyncScript, renderIcon, renderLoader } from './foundation.mjs';

export function renderAuxPanelHtml({ authToken = '', version = '0.1.0', initialTab = 'monitor' } = {}) {
  const safeTab = ['monitor', 'processes', 'spotlight', 'usage'].includes(initialTab) ? initialTab : 'monitor';
  const icons = {
    refresh: renderIcon('refresh', 15),
    settings: renderIcon('settings', 15),
    check: renderIcon('check', 14),
    cpu: renderIcon('cpu', 15),
    plug: renderIcon('plug', 15),
    monitor: renderIcon('monitor', 15),
    layers: renderIcon('layers', 15),
    blocks: renderIcon('blocks', 15),
    compass: renderIcon('compass', 15),
    activity: renderIcon('activity', 15),
    folder: renderIcon('folder', 15),
    search: renderIcon('search', 14),
    bolt: renderIcon('bolt', 14),
    chart: renderIcon('chart', 16),
    chevronRight: renderIcon('chevronRight', 13),
    chevronLeft: renderIcon('chevronLeft', 13),
    sortArrow: renderIcon('sortArrow', 11),
    emptyActivity: renderIcon('activity', 22),
    emptyMonitor: renderIcon('monitor', 22),
    emptyChart: renderIcon('chart', 22)
  };
  const loaderArc = renderLoader('arc', 'xs');
  const loaderMatrix = renderLoader('matrix', 'xs');

  const clientBoot = JSON.stringify({
    token: authToken,
    version,
    initialTab: safeTab,
    icons,
    loaderArc,
    loaderMatrix
  });

  const clientScript = [
    '(function () {',
    '  const BOOT = ' + clientBoot + ';',
    '  const TOKEN = BOOT.token || new URLSearchParams(location.search).get("token") || "";',
    '  const ICONS = BOOT.icons;',
    '  const NBSP = "\\u00a0";',
    '  const FD_SOFT_LIMIT = 10240;',
    '',
    '  let activeTab = BOOT.initialTab;',
    '  let usageRange = "7d";',
    '  let onlyCacheDrop = false;',
    '  let reqPage = 1;',
    '  let modelSortKey = "totalTokens";',
    '  let modelSortDir = "desc";',
    '  let searchQuery = "";',
    '  let searchTimer = null;',
    '  let pollInFlight = false;',
    '  let pollTimer = null;',
    '  let cached = { memory: null, history: [], spotlight: null, usage: null, requests: null, searchHits: null, config: null, moduleStats: null, heaps: null };',
    '  const tweenValues = new Map();',
    '',
    '  function el(id) { return document.getElementById(id); }',
    '  function headers(isJson) {',
    '    const h = {};',
    '    if (TOKEN) { h["x-keel-token"] = TOKEN; h["x-sidecar-token"] = TOKEN; }',
    '    if (isJson) h["Content-Type"] = "application/json";',
    '    return h;',
    '  }',
    '  async function api(path, opts) {',
    '    opts = opts || {};',
    '    const isPost = opts.method === "POST";',
    '    const res = await fetch(path, Object.assign({}, opts, { headers: Object.assign(headers(isPost), opts.headers || {}) }));',
    '    const data = await res.json().catch(function () { return {}; });',
    '    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));',
    '    return data;',
    '  }',
    '  function esc(s) {',
    '    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");',
    '  }',
    '  function fmtMb(v) {',
    '    const n = Number(v);',
    '    if (!Number.isFinite(n)) return "--";',
    '    return n >= 1024 ? (n / 1024).toFixed(2) + NBSP + "GB" : Math.round(n) + NBSP + "MB";',
    '  }',
    '  function fmtInt(v) { return Number.isFinite(Number(v)) ? Number(v).toLocaleString("en-US") : "--"; }',
    '  function fmtTok(n) {',
    '    const v = Number(n) || 0;',
    '    const unit = (cached.config && cached.config.tokenUnit) || "compact";',
    '    if (unit === "zh") {',
    '      if (v >= 1e8) return (v / 1e8).toFixed(2).replace(/\\.00$/, "") + " 亿";',
    '      if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\\.0$/, "") + " 万";',
    '      return String(Math.round(v));',
    '    }',
    '    if (v >= 1e9) return (v / 1e9).toFixed(2).replace(/\\.00$/, "") + "B";',
    '    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\\.00$/, "").replace(/(\\.\\d)0$/, "$1") + "M";',
    '    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\\.0$/, "") + "K";',
    '    return String(Math.round(v));',
    '  }',
    '  function fmtCost(usd) {',
    '    if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return "—";',
    '    const cny = cached.config && cached.config.currency === "CNY";',
    '    const val = cny ? Number(usd) * 7.22 : Number(usd);',
    '    const sym = cny ? "¥" : "$";',
    '    if (val === 0) return sym + "0.00";',
    '    if (val < 0.01) return sym + val.toFixed(4);',
    '    if (val < 10) return sym + val.toFixed(2);',
    '    return sym + val.toFixed(1);',
    '  }',
    '  function fmtClock(sec) {',
    '    const s = Math.max(0, Math.floor(Number(sec) || 0));',
    '    const h = Math.floor(s / 3600);',
    '    const m = Math.floor((s % 3600) / 60);',
    '    const r = s % 60;',
    '    if (h > 0) return h + ":" + String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");',
    '    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");',
    '  }',
    '  function fmtTtft(ms) {',
    '    const n = Number(ms);',
    '    if (!Number.isFinite(n) || n <= 0) return "--";',
    '    return n >= 1000 ? (n / 1000).toFixed(1) + "s" : Math.round(n) + "ms";',
    '  }',
    '  function fmtTimeSec(ts) {',
    '    const d = ts ? new Date(ts * 1000) : new Date();',
    '    if (Number.isNaN(d.getTime())) return "--:--";',
    '    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");',
    '  }',
    '  function fmtUptime(raw) {',
    '    const s = String(raw || "").trim();',
    '    if (!s) return "运行中";',
    '    const mDay = /^(\\d+)-(\\d+):(\\d+)/.exec(s);',
    '    if (mDay) return "已运行 " + mDay[1] + NBSP + "天 " + Number(mDay[2]) + NBSP + "小时";',
    '    const parts = s.split(":").map(Number);',
    '    if (parts.length === 3 && parts.every(Number.isFinite)) {',
    '      return parts[0] > 0 ? ("已运行 " + parts[0] + NBSP + "小时 " + parts[1] + NBSP + "分") : ("已运行 " + parts[1] + NBSP + "分钟");',
    '    }',
    '    if (parts.length === 2 && parts.every(Number.isFinite)) {',
    '      return parts[0] > 0 ? ("已运行 " + parts[0] + NBSP + "分钟") : "刚刚启动";',
    '    }',
    '    return "已运行 " + s;',
    '  }',
    '  function shortModel(name) {',
    '    return String(name || "").replace(/\\s*\\((?:XHigh|Extra High|High|Medium|Low|Thinking)\\)\\s*$/i, "").trim();',
    '  }',
    '',
    '  /* —— 数字缓出滚变（Tween） —— */',
    '  function animateValue(node, key, targetVal, formatter) {',
    '    if (!node) return;',
    '    const next = Number(targetVal);',
    '    if (!Number.isFinite(next)) { node.textContent = "--"; return; }',
    '    const prev = tweenValues.get(key);',
    '    tweenValues.set(key, next);',
    '    if (prev === undefined || Math.abs(next - prev) < 0.5) { node.textContent = formatter(next); return; }',
    '    const start = performance.now();',
    '    const dur = 360;',
    '    function step(now) {',
    '      const t = Math.min(1, (now - start) / dur);',
    '      const eased = 1 - Math.pow(1 - t, 3);',
    '      node.textContent = formatter(prev + (next - prev) * eased);',
    '      if (t < 1 && tweenValues.get(key) === next) requestAnimationFrame(step);',
    '    }',
    '    requestAnimationFrame(step);',
    '  }',
    '  function showDelta(mb) {',
    '    if (!Number.isFinite(mb) || mb <= 0.5) return;',
    '    const b = el("hero-delta");',
    '    if (!b) return;',
    '    b.hidden = false;',
    '    b.textContent = "-" + fmtMb(mb);',
    '    b.style.animation = "none";',
    '    void b.offsetWidth;',
    '    b.style.animation = "";',
    '    setTimeout(function () { b.hidden = true; }, 2700);',
    '  }',
    '',
    '  /* —— Satin 浮动黑色 Tooltip —— */',
    '  const tipEl = el("keel-tip");',
    '  let tipTimer = null;',
    '  function showTip(target) {',
    '    const text = target && target.dataset && target.dataset.tip;',
    '    if (!text || !tipEl) return;',
    '    const r = target.getBoundingClientRect();',
    '    if (r.width < 1 || r.height < 1) return;',
    '    tipEl.textContent = text;',
    '    tipEl.classList.add("sn-on");',
    '    const tr = tipEl.getBoundingClientRect();',
    '    const left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2));',
    '    const top = (r.bottom + 6 + tr.height <= window.innerHeight) ? (r.bottom + 6) : Math.max(8, r.top - tr.height - 6);',
    '    tipEl.style.left = left + "px";',
    '    tipEl.style.top = top + "px";',
    '  }',
    '  function hideTip() { clearTimeout(tipTimer); if (tipEl) tipEl.classList.remove("sn-on"); }',
    '  document.addEventListener("pointerenter", function (e) {',
    '    const t = e.target && e.target.closest && e.target.closest("[data-tip]");',
    '    if (!t) return;',
    '    clearTimeout(tipTimer);',
    '    const delay = t.dataset.tipFast ? 90 : 380;',
    '    tipTimer = setTimeout(function () { showTip(t); }, delay);',
    '  }, true);',
    '  document.addEventListener("pointerleave", function (e) { if (e.target && e.target.closest && e.target.closest("[data-tip]")) hideTip(); }, true);',
    '  document.addEventListener("pointerdown", hideTip);',
    '',
    '  /* —— Satin 三态按钮执行器与 3 秒软红二次确认 —— */',
    '  function triggerShake(btn) {',
    '    if (!btn) return;',
    '    btn.classList.remove("mg-shake");',
    '    void btn.offsetWidth;',
    '    btn.classList.add("mg-shake");',
    '    setTimeout(function () { btn.classList.remove("mg-shake"); }, 380);',
    '  }',
    '  async function runButtonAction(btn, fn) {',
    '    if (!btn || btn.classList.contains("sn-busy")) return;',
    '    const okTxt = btn.querySelector(".mg-ok-txt");',
    '    const defaultOk = okTxt ? (okTxt.dataset.default || okTxt.textContent) : "";',
    '    if (okTxt && !okTxt.dataset.default) okTxt.dataset.default = defaultOk;',
    '    btn.classList.remove("sn-ok", "mg-shake");',
    '    btn.classList.add("sn-busy");',
    '    const startedAt = performance.now();',
    '    try {',
    '      const outcome = await fn();',
    '      const remain = Math.max(0, 520 - (performance.now() - startedAt));',
    '      if (remain > 0) await new Promise(function (r) { setTimeout(r, remain); });',
    '      btn.classList.remove("sn-busy");',
    '      if (outcome === false) { triggerShake(btn); return; }',
    '      if (okTxt) okTxt.textContent = typeof outcome === "string" && outcome ? outcome : defaultOk;',
    '      btn.classList.add("sn-ok");',
    '      setTimeout(function () { btn.classList.remove("sn-ok"); }, 1600);',
    '    } catch (_e) {',
    '      const remain = Math.max(0, 320 - (performance.now() - startedAt));',
    '      if (remain > 0) await new Promise(function (r) { setTimeout(r, remain); });',
    '      btn.classList.remove("sn-busy");',
    '      triggerShake(btn);',
    '    }',
    '  }',
    '  function bindConfirmAction(btn, idleLabel, confirmLabel, onConfirm) {',
    '    let timer = null;',
    '    btn.onclick = async function () {',
    '      if (btn.dataset.armed !== "1") {',
    '        btn.dataset.armed = "1";',
    '        btn.classList.remove("sn-secondary");',
    '        btn.classList.add("sn-danger-soft");',
    '        btn.querySelector(".sn-txt").textContent = confirmLabel;',
    '        clearTimeout(timer);',
    '        timer = setTimeout(function () {',
    '          btn.dataset.armed = "0";',
    '          btn.classList.remove("sn-danger-soft");',
    '          btn.classList.add("sn-secondary");',
    '          btn.querySelector(".sn-txt").textContent = idleLabel;',
    '        }, 3000);',
    '        return;',
    '      }',
    '      clearTimeout(timer);',
    '      btn.dataset.armed = "0";',
    '      btn.classList.remove("sn-danger-soft");',
    '      btn.classList.add("sn-secondary");',
    '      btn.querySelector(".sn-txt").textContent = idleLabel;',
    '      await runButtonAction(btn, onConfirm);',
    '    };',
    '  }',
    '',
    '  /* —— 通用弹簧滑块同步 —— */',
    '  function syncSegThumb(segEl) {',
    '    if (!segEl) return;',
    '    const thumb = segEl.querySelector(".sn-thumb");',
    '    const btns = Array.from(segEl.querySelectorAll("button"));',
    '    if (!thumb || !btns.length) return;',
    '    const idx = Math.max(0, btns.findIndex(function (b) { return b.getAttribute("aria-selected") === "true"; }));',
    '    const w = Math.max(1, (segEl.clientWidth - 4) / btns.length);',
    '    thumb.style.width = w + "px";',
    '    thumb.style.transform = "translateX(" + (idx * w) + "px)";',
    '  }',
    '',
    '  function switchTab(next, highlightPart) {',
    '    activeTab = next;',
    '    const navSeg = el("nav-seg");',
    '    if (navSeg) {',
    '      navSeg.querySelectorAll("button[data-tab]").forEach(function (b) {',
    '        b.setAttribute("aria-selected", String(b.dataset.tab === next));',
    '      });',
    '      syncSegThumb(navSeg);',
    '    }',
    '    ["monitor", "processes", "spotlight", "usage"].forEach(function (name) {',
    '      const pane = el("pane-" + name);',
    '      if (!pane) return;',
    '      pane.hidden = name !== next;',
    '      if (name === next) {',
    '        pane.classList.remove("is-entering");',
    '        void pane.offsetWidth;',
    '        pane.classList.add("is-entering");',
    '      }',
    '    });',
    '    void loadTabExtras(next).then(function () {',
    '      renderActivePane();',
    '      if (highlightPart && next === "processes") {',
    '        requestAnimationFrame(function () {',
    '          const target = document.querySelector("#pane-processes [data-part=\\"" + highlightPart + "\\"]");',
    '          if (target) {',
    '            target.scrollIntoView({ behavior: "smooth", block: "nearest" });',
    '            target.classList.remove("is-flash");',
    '            void target.offsetWidth;',
    '            target.classList.add("is-flash");',
    '          }',
    '        });',
    '      }',
    '    });',
    '  }',
    '',
    '  /* —— 交互式历史趋势双曲线图（鼠标追踪竖线 + 浮动黑胶囊微卡） —— */',
    '  function renderTrendChart(history) {',
    '    const box = el("chart-box");',
    '    const readout = el("chart-readout");',
    '    if (!box) return;',
    '    if (!Array.isArray(history) || history.length < 2) {',
    '      if (readout) readout.textContent = "等待采样";',
    '      box.innerHTML = \'<div class="mg-empty" style="padding:12px 0;">\' + ICONS.emptyActivity + "<span>累计 2 次采样后自动绘制趋势</span></div>";',
    '      return;',
    '    }',
    '    const w = 320, h = 88, padX = 4, padY = 12;',
    '    const mems = history.map(function (p) { return Number(p.ls_mem_mb) || 0; });',
    '    const fds = history.map(function (p) { return Number(p.ls_fds) || 0; });',
    '    const maxMem = Math.max.apply(null, [512].concat(mems));',
    '    const maxFd = Math.max.apply(null, [500].concat(fds));',
    '    const minMem = Math.min.apply(null, mems);',
    '    const minFd = Math.min.apply(null, fds);',
    '    const spanMem = Math.max(128, maxMem - minMem * 0.72);',
    '    const spanFd = Math.max(200, maxFd - minFd * 0.72);',
    '    const baseMem = Math.max(0, maxMem - spanMem);',
    '    const baseFd = Math.max(0, maxFd - spanFd);',
    '    const pts = history.map(function (p, i) {',
    '      const x = padX + (i / Math.max(1, history.length - 1)) * (w - padX * 2);',
    '      const yMem = h - padY - ((mems[i] - baseMem) / spanMem) * (h - padY * 2);',
    '      const yFd = h - padY - ((fds[i] - baseFd) / spanFd) * (h - padY * 2);',
    '      return { x: x, yMem: yMem, yFd: yFd, mem: mems[i], fd: fds[i], ts: p.ts };',
    '    });',
    '    const memLine = pts.map(function (p) { return p.x.toFixed(1) + "," + p.yMem.toFixed(1); }).join(" ");',
    '    const fdLine = pts.map(function (p) { return p.x.toFixed(1) + "," + p.yFd.toFixed(1); }).join(" ");',
    '    const last = pts[pts.length - 1];',
    '    if (readout) readout.textContent = "峰值 " + fmtMb(maxMem) + " · " + fmtInt(maxFd) + NBSP + "句柄";',
    '    box.innerHTML =',
    '      \'<svg id="trend-svg" viewBox="0 0 \' + w + " " + h + \'" preserveAspectRatio="none">\'',
    '      + \'<line x1="0" y1="\' + (h / 2) + \'" x2="\' + w + \'" y2="\' + (h / 2) + \'" stroke="var(--sn-line)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<polyline fill="none" stroke="var(--sn-viz-3)" stroke-width="1.5" stroke-dasharray="3.5 3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="\' + fdLine + \'"/>\'',
    '      + \'<polyline fill="none" stroke="var(--sn-viz-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="\' + memLine + \'"/>\'',
    '      + \'<line id="chart-guide" x1="\' + last.x.toFixed(1) + \'" y1="4" x2="\' + last.x.toFixed(1) + \'" y2="\' + (h - 4) + \'" stroke="var(--sn-accent-line)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/>\'',
    '      + \'<circle id="dot-fd" cx="\' + last.x.toFixed(1) + \'" cy="\' + last.yFd.toFixed(1) + \'" r="3" fill="var(--sn-viz-3)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0"/>\'',
    '      + \'<circle id="dot-mem" cx="\' + last.x.toFixed(1) + \'" cy="\' + last.yMem.toFixed(1) + \'" r="3.8" fill="var(--sn-viz-1)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0"/>\'',
    '      + "</svg><div id=\\"chart-pop\\" class=\\"mg-chart-pop\\"></div>";',
    '    const svg = el("trend-svg"), guide = el("chart-guide"), dotMem = el("dot-mem"), dotFd = el("dot-fd"), pop = el("chart-pop");',
    '    svg.addEventListener("pointermove", function (e) {',
    '      const rect = svg.getBoundingClientRect();',
    '      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));',
    '      const pt = pts[Math.round(ratio * (pts.length - 1))];',
    '      guide.setAttribute("x1", pt.x.toFixed(1)); guide.setAttribute("x2", pt.x.toFixed(1)); guide.setAttribute("opacity", "1");',
    '      dotMem.setAttribute("cx", pt.x.toFixed(1)); dotMem.setAttribute("cy", pt.yMem.toFixed(1)); dotMem.setAttribute("opacity", "1");',
    '      dotFd.setAttribute("cx", pt.x.toFixed(1)); dotFd.setAttribute("cy", pt.yFd.toFixed(1)); dotFd.setAttribute("opacity", "1");',
    '      pop.textContent = fmtTimeSec(pt.ts) + " · " + fmtMb(pt.mem) + " · " + fmtInt(pt.fd) + NBSP + "句柄";',
    '      pop.classList.add("is-on");',
    '      const pxX = (pt.x / w) * rect.width;',
    '      const popW = pop.offsetWidth || 140;',
    '      const left = Math.max(2, Math.min(rect.width - popW - 2, pxX - popW / 2));',
    '      pop.style.transform = "translate3d(" + left.toFixed(1) + "px, 0px, 0)";',
    '    });',
    '    svg.addEventListener("pointerleave", function () {',
    '      guide.setAttribute("opacity", "0"); dotMem.setAttribute("opacity", "0"); dotFd.setAttribute("opacity", "0"); pop.classList.remove("is-on");',
    '    });',
    '  }',
    '',
    '  /* —— 页签 1：监控 —— */',
    '  function renderMonitor() {',
    '    const s = cached.memory;',
    '    const dot = el("status-dot");',
    '    if (dot) {',
    '      const st = (s && s.status) || "HEALTHY";',
    '      dot.dataset.status = st;',
    '      dot.hidden = !(st === "WARN" || st === "CRITICAL");',
    '      dot.dataset.tip = st === "CRITICAL" ? "内存占用过高" : "内存占用偏高";',
    '    }',
    '    if (!s) return;',
    '    const alertBox = el("alert-box");',
    '    const allAlerts = (s.criticals || []).concat(s.warnings || []);',
    '    if (alertBox) {',
    '      if (allAlerts.length) {',
    '        alertBox.hidden = false;',
    '        alertBox.dataset.level = (s.criticals && s.criticals.length) ? "CRITICAL" : "WARN";',
    '        alertBox.innerHTML = allAlerts.map(function (m) { return "<div>" + esc(m) + "</div>"; }).join("");',
    '      } else {',
    '        alertBox.hidden = true;',
    '      }',
    '    }',
    '    const ls = s.language_server;',
    '    const lsMb = Number((ls && ls.mem_mb) || 0);',
    '    const renMb = Number((s.renderers && s.renderers.total_mb) || 0);',
    '    const gpuMb = Number(s.gpu_mb || 0) + Number(s.ag_main_mb || 0);',
    '    const scMb = (s.sidecars || []).reduce(function (sum, x) { return sum + (Number(x.mem_mb) || 0); }, 0);',
    '    const taskInfo = s.session_tasks || { count: 0, total_mb: 0, items: [] };',
    '    const taskMb = Number(taskInfo.total_mb || 0);',
    '    const coreMb = Number(s.ag_core_mb || (lsMb + renMb + gpuMb + scMb));',
    '',
    '    animateValue(el("hero-total"), "total", s.ag_total_mb, fmtMb);',
    '    el("hero-swap").textContent = "虚拟内存 " + fmtMb(s.swap && s.swap.used_mb) + " / " + fmtMb(s.swap && s.swap.total_mb);',
    '    el("hero-active").textContent = taskMb >= 20 ? ("本体 " + fmtMb(coreMb)) : ("本体 " + fmtMb(coreMb));',
    '',
    '    const showTasks = taskMb >= 20 || (taskInfo.items && taskInfo.items.length > 0);',
    '    const parts = { ls: lsMb, ren: renMb, gpu: gpuMb, sc: scMb, task: showTasks ? taskMb : 0 };',
    '    const sumParts = Math.max(1, lsMb + renMb + gpuMb + scMb + parts.task);',
    '    const memBar = el("mem-bar");',
    '    ["ls", "ren", "gpu", "sc", "task"].forEach(function (key) {',
    '      const piece = memBar && memBar.querySelector("[data-part=\\"" + key + "\\"]");',
    '      if (!piece) return;',
    '      if (key === "task") { piece.hidden = !showTasks; if (!showTasks) return; }',
    '      piece.style.flex = Math.max(3, Math.round((parts[key] / sumParts) * 100)) + " 1 0%";',
    '    });',
    '    el("leg-ls").textContent = fmtMb(lsMb);',
    '    el("leg-ren").textContent = fmtMb(renMb);',
    '    el("leg-gpu").textContent = fmtMb(gpuMb);',
    '    el("leg-sc").textContent = fmtMb(scMb);',
    '    const taskLeg = el("leg-task-row");',
    '    if (taskLeg) {',
    '      taskLeg.hidden = !showTasks;',
    '      if (showTasks) {',
    '        const nT = taskInfo.count || (taskInfo.items ? taskInfo.items.length : 0);',
    '        el("leg-task-name").textContent = nT > 0 ? ("会话派生任务（" + nT + NBSP + "项）") : "会话派生任务";',
    '        el("leg-task").textContent = fmtMb(taskMb);',
    '      }',
    '    }',
    '',
    '    const slope = s.growth_mb_per_hour;',
    '    const slopeN = (slope === null || slope === undefined) ? null : Math.round(Number(slope));',
    '    const slopeTxt = slopeN === null || !Number.isFinite(slopeN) ? "趋势采集中" : (Math.abs(slopeN) < 5 ? "走势平稳" : ((slopeN > 0 ? "+" : "") + slopeN + NBSP + "MB/时"));',
    '    if (ls) animateValue(el("m-ls-val"), "ls", ls.mem_mb, fmtMb);',
    '    else el("m-ls-val").textContent = "未运行";',
    '    el("m-ls-sub").textContent = ls ? (slopeTxt + " · " + fmtUptime(ls.etime)) : "未检测到核心进程";',
    '    const limEl = el("m-ls-limit");',
    '    if (ls && ls.has_gomemlimit) { limEl.className = "mg-metric-sub-right tone-ok"; limEl.textContent = "上限 " + (ls.gomemlimit_value || "已生效"); }',
    '    else { limEl.className = "mg-metric-sub-right tone-warn"; limEl.textContent = "未设限额"; }',
    '',
    '    const totalFds = Number((ls && ls.total_fds) || 0);',
    '    const fdRatio = Math.max(0.02, Math.min(1, totalFds / FD_SOFT_LIMIT));',
    '    const fdBar = el("m-fd-bar");',
    '    fdBar.style.transform = "scaleX(" + fdRatio.toFixed(4) + ")";',
    '    fdBar.dataset.tone = fdRatio >= 0.75 ? "crit" : (fdRatio >= 0.5 ? "warn" : "");',
    '    if (ls) animateValue(el("m-fd-val"), "fds", totalFds, function (v) { return fmtInt(Math.round(v)) + " / " + fmtInt(FD_SOFT_LIMIT); });',
    '    else el("m-fd-val").textContent = "--";',
    '    el("m-fd-sub").textContent = ls ? ("会话 " + (ls.brain_fds || 0) + " · 数据库 " + (ls.conv_db_fds || 0)) : "--";',
    '    const closedN = Number((ls && ls.closed_sockets) || 0);',
    '    const clEl = el("m-fd-closed");',
    '    if (closedN > 0) { clEl.textContent = "滞留连接 " + closedN; clEl.className = "mg-metric-sub-right " + (closedN >= 50 ? "tone-crit" : "tone-warn"); }',
    '    else { clEl.textContent = "无连接滞留"; clEl.className = "mg-metric-sub-right"; }',
    '',
    '    const loadedMods = Object.values(cached.moduleStats || {}).filter(function (x) { return x.loaded; }).length;',
    '    el("m-self-val").textContent = fmtMb(s.self_mem_mb);',
    '    el("m-rpc-sub").textContent = "刷新 " + (s.rpc_listconv_rpm || 0) + " 次/分 · " + loadedMods + " 模块按需加载";',
    '    renderTrendChart(cached.history);',
    '  }',
    '',
    '  /* —— 页签 2：进程（零套壳苹果原生分组列表 + 4 列垂直对齐 + Solar 图标徽标 + 3 秒软红二次确认） —— */',
    '  function buildProcRow(opts) {',
    '    const r = document.createElement("div");',
    '    r.className = "mg-proc-row";',
    '    if (opts.part) r.dataset.part = opts.part;',
    '    const ratio = Math.max(0.06, Math.min(1, Number(opts.ratio || 0)));',
    '    r.innerHTML =',
    '      \'<span class="mg-ic-badge">\' + (ICONS[opts.icon] || ICONS.plug) + "</span>"',
    '      + \'<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>\'',
    '      + \'<div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill\' + (opts.isTask ? " is-task" : "") + \'"></span></span></div>\'',
    '      + \'<div class="mg-row-act"></div>\';',
    '    const tEl = r.querySelector(".mg-row-title");',
    '    tEl.textContent = opts.title || "";',
    '    if (opts.warn) tEl.classList.add("tone-warn");',
    '    r.querySelector(".mg-row-sub").textContent = opts.sub || "";',
    '    r.querySelector(".mg-mem").textContent = opts.memText || "--";',
    '    r.querySelector(".mg-mini-fill").style.transform = "scaleX(" + ratio.toFixed(3) + ")";',
    '    const act = r.querySelector(".mg-row-act");',
    '    if (opts.button) act.appendChild(opts.button);',
    '    else if (opts.staticLabel) {',
    '      const st = document.createElement("span");',
    '      st.className = "mg-row-static";',
    '      st.textContent = opts.staticLabel;',
    '      act.appendChild(st);',
    '    }',
    '    return r;',
    '  }',
    '',
    '  function renderProcesses() {',
    '    const s = cached.memory;',
    '    if (!s) return;',
    '    const ls = s.language_server;',
    '    const lsMb = Number((ls && ls.mem_mb) || 0);',
    '    const renMb = Number((s.renderers && s.renderers.total_mb) || 0);',
    '    const gpuMb = Number(s.gpu_mb || 0) + Number(s.ag_main_mb || 0);',
    '    const scMb = (s.sidecars || []).reduce(function (sum, x) { return sum + (Number(x.mem_mb) || 0); }, 0);',
    '    const coreMb = Number(s.ag_core_mb || (lsMb + renMb + gpuMb + scMb));',
    '    const totalMb = Math.max(1, Number(s.ag_total_mb || coreMb));',
    '',
    '    // 1. 会话派生任务（无高占用子任务时干净隐藏，绝不留空盒子）',
    '    const taskGroup = el("task-group"), taskList = el("task-list");',
    '    const taskItems = (s.session_tasks && s.session_tasks.items) || [];',
    '    if (taskItems.length > 0) {',
    '      taskGroup.hidden = false;',
    '      el("task-summary").textContent = taskItems.length + NBSP + "项 · 共 " + fmtMb(s.session_tasks.total_mb);',
    '      taskList.textContent = "";',
    '      const maxTask = Math.max.apply(null, [64].concat(taskItems.map(function (t) { return Number(t.mem_mb || 0); })));',
    '      taskItems.slice(0, 10).forEach(function (t) {',
    '        let btn = null;',
    '        if (t.stoppable !== false) {',
    '          btn = document.createElement("button");',
    '          btn.type = "button";',
    '          btn.className = "sn-btn sn-secondary sn-sm";',
    '          btn.innerHTML = \'<span class="sn-txt">停止</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '          bindConfirmAction(btn, "停止", "确认", async function () {',
    '            const res = await api("/api/memory/terminate-task", { method: "POST", body: JSON.stringify({ pid: t.pid }) });',
    '            if (!res.ok) return false;',
    '            setTimeout(function () { void poll(true); }, 1000);',
    '          });',
    '        }',
    '        taskList.appendChild(buildProcRow({',
    '          part: "task", icon: "activity", isTask: true,',
    '          title: t.name || "会话派生任务", warn: Number(t.mem_mb || 0) >= 2048,',
    '          sub: (t.category || "会话任务") + " · " + fmtUptime(t.etime),',
    '          memText: fmtMb(t.mem_mb), ratio: Number(t.mem_mb || 0) / maxTask, button: btn',
    '        }));',
    '      });',
    '    } else {',
    '      taskGroup.hidden = true;',
    '      taskList.textContent = "";',
    '    }',
    '',
    '    // 2. 核心与后台服务（单层圆角无套壳容器 + 细缩进 1px 分割线）',
    '    const procList = el("proc-list");',
    '    procList.textContent = "";',
    '    const items = [];',
    '    if (ls) items.push({ part: "ls", icon: "cpu", title: "核心引擎", sub: fmtUptime(ls.etime), mem: lsMb, staticLabel: "受保护" });',
    '    items.push({ part: "ren", icon: "monitor", title: "界面窗口（" + ((s.renderers && s.renderers.count) || 0) + " 个）", sub: "单窗口最高 " + fmtMb(s.renderers && s.renderers.max_mb), mem: renMb });',
    '    items.push({ part: "gpu", icon: "layers", title: "图形渲染与主程序", sub: "图形 " + fmtMb(s.gpu_mb) + " · 主程序 " + fmtMb(s.ag_main_mb), mem: gpuMb });',
    '    (s.sidecars || []).forEach(function (sc) {',
    '      items.push({ part: "sc", icon: "plug", title: sc.label || sc.displayName || sc.name, warn: Boolean(sc.isOrphan), sub: "PID " + sc.pid + " · " + fmtUptime(sc.etime), mem: sc.mem_mb, restartable: !sc.isSelf, pid: sc.pid, staticLabel: sc.isSelf ? "本插件" : "" });',
    '    });',
    '    el("proc-summary").textContent = items.length + NBSP + "项 · 共 " + fmtMb(coreMb);',
    '    items.forEach(function (it) {',
    '      let btn = null;',
    '      if (it.restartable) {',
    '        btn = document.createElement("button");',
    '        btn.type = "button";',
    '        btn.className = "sn-btn sn-secondary sn-sm";',
    '        btn.innerHTML = \'<span class="sn-txt">重启</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '        bindConfirmAction(btn, "重启", "确认", async function () {',
    '          const res = await api("/api/memory/restart-sidecar", { method: "POST", body: JSON.stringify({ pid: it.pid }) });',
    '          if (!res.ok) return false;',
    '          setTimeout(function () { void poll(true); }, 1400);',
    '        });',
    '      }',
    '      procList.appendChild(buildProcRow({',
    '        part: it.part, icon: it.icon, title: it.title, warn: it.warn, sub: it.sub,',
    '        memText: fmtMb(it.mem), ratio: Number(it.mem || 0) / totalMb, button: btn, staticLabel: it.staticLabel',
    '      }));',
    '    });',
    '',
    '    // 3. 打开的页面内存（带人话分类图标与单页 V8 GC 三态微动效）',
    '    const heaps = cached.heaps || { available: false, pages: [], totalUsedMb: 0 };',
    '    const pages = heaps.pages || [];',
    '    el("heap-summary").textContent = heaps.available ? (pages.length + NBSP + "页 · 已用 " + fmtMb(heaps.totalUsedMb)) : "未连接调试通道";',
    '    const hList = el("heap-list");',
    '    hList.textContent = "";',
    '    if (!heaps.available || !pages.length) {',
    '      hList.innerHTML = \'<div class="mg-empty">\' + ICONS.emptyMonitor + "<span>连接远程调试端口后可查看并温和释放各页面内存</span></div>";',
    '      return;',
    '    }',
    '    const maxHeap = Math.max.apply(null, [32].concat(pages.map(function (p) { return Number(p.usedMb || 0); })));',
    '    pages.slice(0, 10).forEach(function (p) {',
    '      const btn = document.createElement("button");',
    '      btn.type = "button";',
    '      btn.className = "sn-btn sn-secondary sn-sm";',
    '      btn.innerHTML = \'<span class="sn-txt">释放</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '      btn.onclick = function () {',
    '        runButtonAction(btn, async function () {',
    '          const res = await api("/api/memory/gc", { method: "POST", body: JSON.stringify({ targetId: p.id }) });',
    '          if (!res.ok) return false;',
    '          void poll(true);',
    '        });',
    '      };',
    '      const iconName = p.kind === "antigravity-hub" ? "monitor" : (p.kind === "plugin-view" || p.kind === "keel-panel" ? "blocks" : "compass");',
    '      const kindLbl = p.kind === "antigravity-hub" ? "主窗口" : (p.kind === "plugin-view" || p.kind === "keel-panel" ? "插件面板" : "内嵌视图");',
    '      hList.appendChild(buildProcRow({',
    '        icon: iconName,',
    '        title: p.title || "应用页面",',
    '        sub: kindLbl + " · DOM " + fmtInt(p.nodes || 0) + " · 分配 " + fmtMb(p.totalMb || 0),',
    '        memText: fmtMb(p.usedMb || 0),',
    '        ratio: Number(p.usedMb || 0) / maxHeap,',
    '        button: btn',
    '      }));',
    '    });',
    '  }',
    '',
    '  /* —— 页签 3：聚光灯（无套壳清爽分组列表 + 搜索框 + 风格滑块 + 点击直达） —— */',
    '  function renderSpotlight() {',
    '    const sp = cached.spotlight || { counts: { active: 0, waiting: 0, completed: 0 }, sessions: [] };',
    '    const styleSeg = el("sp-style-seg");',
    '    const curStyle = (cached.config && cached.config.spotlight && cached.config.spotlight.highlightStyle) || "pill";',
    '    if (styleSeg) {',
    '      styleSeg.querySelectorAll("button[data-sp-style]").forEach(function (b) {',
    '        b.setAttribute("aria-selected", String(b.dataset.spStyle === curStyle));',
    '      });',
    '      syncSegThumb(styleSeg);',
    '    }',
    '    const listEl = el("sp-list");',
    '    const hdTitle = el("sp-group-title");',
    '    const hdMeta = el("sp-group-meta");',
    '    if (!listEl) return;',
    '',
    '    if (searchQuery.trim() && Array.isArray(cached.searchHits)) {',
    '      hdTitle.textContent = "全文检索结果";',
    '      hdMeta.textContent = cached.searchHits.length + NBSP + "条匹配";',
    '      listEl.textContent = "";',
    '      if (!cached.searchHits.length) {',
    '        listEl.innerHTML = \'<div class="mg-empty">\' + ICONS.emptyActivity + "<span>未找到包含 “" + esc(searchQuery) + "” 的会话记录</span></div>";',
    '        return;',
    '      }',
    '      cached.searchHits.slice(0, 14).forEach(function (hit) {',
    '        const btn = document.createElement("button");',
    '        btn.type = "button";',
    '        btn.className = "keel-sp-row";',
    '        btn.innerHTML =',
    '          \'<span class="mg-ic-badge">\' + ICONS.search + "</span>"',
    '          + \'<div class="mg-row-main"><div class="mg-row-title">\' + esc(hit.title || hit.id) + \'</div><div class="mg-row-sub">\' + esc(hit.snippet || "") + "</div></div>"',
    '          + \'<span class="keel-sp-arrow">\' + ICONS.chevronRight + "</span>";',
    '        btn.onclick = function () { void api("/api/spotlight/focus", { method: "POST", body: JSON.stringify({ id: hit.id }) }); };',
    '        listEl.appendChild(btn);',
    '      });',
    '      return;',
    '    }',
    '',
    '    hdTitle.textContent = "实时活跃与近期会话";',
    '    const c = sp.counts || {};',
    '    hdMeta.innerHTML =',
    '      \'<span class="keel-dot-pill is-run"><i></i>\' + (c.active || 0) + " 运行</span>"',
    '      + (c.waiting ? \'<span class="keel-dot-pill is-wait"><i></i>\' + c.waiting + " 等待</span>" : "")',
    '      + \'<span class="keel-dot-pill is-done"><i></i>\' + (c.completed || 0) + " 完成</span>";',
    '    listEl.textContent = "";',
    '    const sessions = (sp.sessions || []).slice(0, 14);',
    '    if (!sessions.length) {',
    '      listEl.innerHTML = \'<div class="mg-empty">\' + ICONS.emptyActivity + "<span>当前无近期会话记录</span></div>";',
    '      return;',
    '    }',
    '    sessions.forEach(function (s) {',
    '      const t = s.telemetry || {};',
    '      const btn = document.createElement("button");',
    '      btn.type = "button";',
    '      btn.className = "keel-sp-row";',
    '      btn.dataset.status = s.status;',
    '      const metaParts = [];',
    '      if (t.modelName || s.model) metaParts.push(shortModel(t.modelName || s.model));',
    '      if (t.totalTokens) metaParts.push(fmtTok(t.totalTokens));',
    '      if (typeof t.cacheHitPercent === "number") metaParts.push("缓存 " + t.cacheHitPercent + "%");',
    '      if (typeof t.avgTps === "number" && t.avgTps > 0) metaParts.push(t.avgTps + " tok/s");',
    '      const rightTop = s.status === "completed" ? ("✓ " + fmtClock(s.elapsedSec)) : (s.status === "running" || s.status === "waiting" ? fmtClock(s.elapsedSec) : fmtCost(t.costUsd));',
    '      const rightSub = (s.status === "running" || s.status === "waiting" || s.status === "completed") ? fmtCost(t.costUsd) : (t.requestCount ? (t.requestCount + " 次") : "");',
    '      btn.innerHTML =',
    '        \'<span class="keel-sp-ico" data-status="\' + esc(s.status) + \'"><i></i></span>\'',
    '        + \'<div class="mg-row-main"><div class="mg-row-title">\' + esc(s.title) + \'</div><div class="mg-row-sub">\' + esc(metaParts.join(" · ") || s.stage || "点击跳转会话") + "</div></div>"',
    '        + \'<div class="keel-sp-right"><span class="keel-sp-val" data-status="\' + esc(s.status) + \'">\' + esc(rightTop) + \'</span><span class="keel-sp-cost">\' + esc(rightSub) + "</span></div>"',
    '        + \'<span class="keel-sp-arrow">\' + ICONS.chevronRight + "</span>";',
    '      btn.onclick = function () { void api("/api/spotlight/focus", { method: "POST", body: JSON.stringify({ id: s.id }) }); };',
    '      listEl.appendChild(btn);',
    '    });',
    '  }',
    '',
    '  /* —— 页签 4：用量（一体化 2×2 指标盘 + 交互热力图 + Satin 标准可排序紧凑表格 + 贴底分页栏） —— */',
    '  function renderUsage() {',
    '    const rangeSeg = el("usage-range-seg");',
    '    if (rangeSeg) {',
    '      rangeSeg.querySelectorAll("button[data-range]").forEach(function (b) {',
    '        b.setAttribute("aria-selected", String(b.dataset.range === usageRange));',
    '      });',
    '      syncSegThumb(rangeSeg);',
    '    }',
    '    const u = cached.usage;',
    '    const body = el("usage-content");',
    '    if (!body) return;',
    '    if (!u || !u.available) {',
    '      body.innerHTML = \'<div class="mg-card"><div class="mg-empty">\' + ICONS.emptyChart + "<span>增量 SQLite 用量模块未开启或尚无请求记录</span></div></div>";',
    '      return;',
    '    }',
    '    const t = u.totals || {};',
    '    const p50 = el("usage-p50");',
    '    if (p50) p50.textContent = "P50 首字 " + fmtTtft(t.ttftP50Ms != null ? t.ttftP50Ms : t.p50TtftMs);',
    '',
    '    // 1. 一体化发丝分割线 2×2 指标盘（告别 4 个零碎小框）',
    '    const cacheGood = typeof t.cacheHitPercent === "number" && t.cacheHitPercent >= 70;',
    '    const tpsGood = typeof t.avgTps === "number" && t.avgTps >= 80;',
    '    const kpiHtml =',
    '      \'<div class="keel-kpi-grid">\'',
    '      + \'<div class="keel-kpi-cell"><div class="keel-kpi-label">总 Token</div><div class="keel-kpi-val">\' + fmtTok(t.totalTokens) + \'</div><div class="keel-kpi-sub">\' + fmtInt(t.requests || 0) + " 次请求 · " + (t.conversations || 0) + " 会话</div></div>"',
    '      + \'<div class="keel-kpi-cell"><div class="keel-kpi-label">缓存命中率</div><div class="keel-kpi-val\' + (cacheGood ? " tone-ok" : "") + \'">\' + (t.cacheHitPercent != null ? t.cacheHitPercent + "%" : "—") + \'</div><div class="keel-kpi-sub\' + ((t.cacheDrops || 0) > 0 ? " tone-warn" : "") + \'">异常掉缓存 \' + (t.cacheDrops || 0) + " 次</div></div>"',
    '      + \'<div class="keel-kpi-cell"><div class="keel-kpi-label">参考费用</div><div class="keel-kpi-val">\' + fmtCost(t.costUsd) + \'</div><div class="keel-kpi-sub">桌面与 CLI 合并统计</div></div>\'',
    '      + \'<div class="keel-kpi-cell"><div class="keel-kpi-label">平均吞吐</div><div class="keel-kpi-val\' + (tpsGood ? " tone-ok" : "") + \'">\' + (t.avgTps ? (t.avgTps + " tok/s") : "—") + \'</div><div class="keel-kpi-sub">P90 首字 \' + fmtTtft(t.ttftP90Ms != null ? t.ttftP90Ms : t.p90TtftMs) + "</div></div>"',
    '      + "</div>";',
    '',
    '    // 2. 26 周交互热力图',
    '    const hm = u.heatmap || [];',
    '    const maxDayTok = Math.max.apply(null, [1].concat(hm.map(function (d) { return d.totalTokens || 0; })));',
    '    const hmCells = hm.slice(-156).map(function (d) {',
    '      const lv = d.totalTokens <= 0 ? 0 : Math.min(4, Math.ceil((d.totalTokens / maxDayTok) * 4));',
    '      return \'<span class="keel-hm-cell" data-lv="\' + lv + \'" data-tip-fast="1" data-tip="\' + esc(d.day + " · " + fmtTok(d.totalTokens) + " · " + d.requests + " 次请求") + \'"></span>\';',
    '    }).join("");',
    '    const hmHtml = hm.length',
    '      ? \'<div class="mg-group"><div class="mg-group-hd"><span class="mg-group-title">活跃热力图</span><span class="mg-group-meta">近 \' + hm.slice(-156).length + \' 天活动密度</span></div><div class="mg-card" style="padding:12px 14px;"><div class="keel-heatmap">\' + hmCells + "</div></div></div>"',
    '      : "";',
    '',
    '    // 3. Satin 标准可排序紧凑模型对比表格',
    '    const byModel = (u.byModel || []).slice().sort(function (a, b) {',
    '      const va = Number(a[modelSortKey]) || 0;',
    '      const vb = Number(b[modelSortKey]) || 0;',
    '      return modelSortDir === "desc" ? (vb - va) : (va - vb);',
    '    });',
    '    const maxModTok = Math.max.apply(null, [1].concat(byModel.map(function (m) { return Number(m.totalTokens) || 0; })));',
    '    function sortTh(key, label) {',
    '      const on = modelSortKey === key;',
    '      const cls = "sn-sort" + (on ? (" sn-on" + (modelSortDir === "desc" ? " sn-desc" : "")) : "");',
    '      return \'<th class="sn-r"><button type="button" class="sn-item \' + cls + \'" data-sort-model="\' + key + \'"><span>\' + label + "</span>" + ICONS.sortArrow + "</button></th>";',
    '    }',
    '    const modelRows = byModel.length',
    '      ? byModel.map(function (m) {',
    '          const pct = Math.max(4, Math.round(((Number(m.totalTokens) || 0) / maxModTok) * 100));',
    '          return "<tr>"',
    '            + \'<td><div class="keel-tbl-model"><b>\' + esc(shortModel(m.model)) + \'</b><span class="keel-tbl-bar"><i style="width:\' + pct + \'%;"></i></span></div></td>\'',
    '            + \'<td class="sn-r sn-num">\' + fmtTok(m.totalTokens) + "</td>"',
    '            + \'<td class="sn-r sn-num\' + (m.cacheHitPercent >= 70 ? " tone-ok" : "") + \'">\' + (m.cacheHitPercent != null ? m.cacheHitPercent + "%" : "—") + "</td>"',
    '            + \'<td class="sn-r sn-num">\' + fmtCost(m.costUsd) + "</td></tr>";',
    '        }).join("")',
    '      : \'<tr class="sn-tbl-empty"><td colspan="4"><div class="sn-tbl-none"><span class="sn-art">\' + ICONS.chart + "</span><b>暂无模型统计</b><span>产生对话请求后自动归类对比</span></div></td></tr>";',
    '    const modelTblHtml =',
    '      \'<div class="mg-group"><div class="mg-group-hd"><span class="mg-group-title">模型分布</span><span class="mg-group-meta">\' + byModel.length + NBSP + "个模型 · 点击表头排序</span></div>"',
    '      + \'<div class="sn-tbl-wrap sn-compact"><div class="sn-tbl-sc"><table class="sn-tbl"><thead><tr><th>模型</th>\' + sortTh("totalTokens", "Token") + sortTh("cacheHitPercent", "缓存") + sortTh("costUsd", "费用") + "</tr></thead><tbody>" + modelRows + "</tbody></table></div></div></div>";',
    '',
    '    // 4. Satin 标准紧凑请求流水表格 + 贴底分页栏 .sn-tbl-foot',
    '    const reqData = cached.requests || { total: 0, page: reqPage, pageSize: 10, items: [] };',
    '    const reqItems = reqData.items || [];',
    '    const totalPages = Math.max(1, Math.ceil((reqData.total || 0) / (reqData.pageSize || 10)));',
    '    const reqRows = reqItems.length',
    '      ? reqItems.map(function (r) {',
    '          const dt = new Date(r.ts_ms);',
    '          const tm = Number.isNaN(dt.getTime()) ? "" : (String(dt.getHours()).padStart(2, "0") + ":" + String(dt.getMinutes()).padStart(2, "0"));',
    '          const dropTag = r.cache_drop ? \'<span class="keel-drop-tag">掉缓存</span>\' : "";',
    '          const speedTxt = r.tps ? (Number(r.tps).toFixed(0) + "/s") : "—";',
    '          return "<tr>"',
    '            + \'<td><div class="keel-req-main"><span>\' + esc(shortModel(r.model)) + "</span>" + dropTag + \'</div><div class="keel-req-sub">\' + esc(tm + " · " + (r.source || "desktop")) + "</div></td>"',
    '            + \'<td class="sn-r sn-num">\' + fmtTok(r.input_tokens) + \'<div class="keel-req-sub">缓 \' + fmtTok(r.cache_read_tokens) + "</div></td>"',
    '            + \'<td class="sn-r sn-num">\' + fmtTok(r.output_tokens) + \'<div class="keel-req-sub">\' + esc(speedTxt) + "</div></td>"',
    '            + \'<td class="sn-r sn-num">\' + fmtCost(r.cost_usd) + "</td></tr>";',
    '        }).join("")',
    '      : \'<tr class="sn-tbl-empty"><td colspan="4"><div class="sn-tbl-none"><span class="sn-art">\' + ICONS.activity + "</span><b>" + (onlyCacheDrop ? "无异常掉缓存请求" : "暂无请求记录") + "</b></div></td></tr>";',
    '    const reqTblHtml =',
    '      \'<div class="mg-group"><div class="mg-group-hd"><span class="mg-group-title">近期请求流水</span><button type="button" id="btn-drop-filter" class="sn-btn sn-sm \' + (onlyCacheDrop ? "sn-primary" : "sn-secondary") + \'">仅看掉缓存</button></div>\'',
    '      + \'<div class="sn-tbl-wrap sn-compact"><div class="sn-tbl-sc"><table class="sn-tbl"><thead><tr><th>模型</th><th class="sn-r">入 / 缓</th><th class="sn-r">出 / 速</th><th class="sn-r">费用</th></tr></thead><tbody>\' + reqRows + "</tbody></table></div>"',
    '      + \'<div class="sn-tbl-foot"><span>共 \' + fmtInt(reqData.total || 0) + \' 条 · 第 \' + reqPage + " / " + totalPages + \' 页</span><span class="keel-tbl-pager"><button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" id="btn-req-prev"\' + (reqPage <= 1 ? " disabled" : "") + ">" + ICONS.chevronLeft + \'</button><button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" id="btn-req-next"\' + (reqPage >= totalPages ? " disabled" : "") + ">" + ICONS.chevronRight + "</button></span></div></div></div>";',
    '',
    '    body.innerHTML = kpiHtml + hmHtml + modelTblHtml + reqTblHtml;',
    '    body.querySelectorAll("[data-sort-model]").forEach(function (btn) {',
    '      btn.onclick = function () {',
    '        const k = btn.dataset.sortModel;',
    '        if (modelSortKey === k) modelSortDir = modelSortDir === "desc" ? "asc" : "desc";',
    '        else { modelSortKey = k; modelSortDir = "desc"; }',
    '        renderUsage();',
    '      };',
    '    });',
    '    const dropBtn = el("btn-drop-filter");',
    '    if (dropBtn) dropBtn.onclick = function () { onlyCacheDrop = !onlyCacheDrop; reqPage = 1; void loadTabExtras("usage").then(renderUsage); };',
    '    const prevBtn = el("btn-req-prev");',
    '    if (prevBtn) prevBtn.onclick = function () { if (reqPage > 1) { reqPage--; void loadTabExtras("usage").then(renderUsage); } };',
    '    const nextBtn = el("btn-req-next");',
    '    if (nextBtn) nextBtn.onclick = function () { if (reqPage < totalPages) { reqPage++; void loadTabExtras("usage").then(renderUsage); } };',
    '  }',
    '',
    '  function renderActivePane() {',
    '    renderMonitor();',
    '    if (activeTab === "processes") renderProcesses();',
    '    else if (activeTab === "spotlight") renderSpotlight();',
    '    else if (activeTab === "usage") renderUsage();',
    '  }',
    '',
    '  async function loadTabExtras(tab) {',
    '    if (tab === "processes") {',
    '      cached.heaps = await api("/api/memory/heaps").catch(function () { return cached.heaps; });',
    '    } else if (tab === "usage") {',
    '      const res = await Promise.all([',
    '        api("/api/usage?range=" + encodeURIComponent(usageRange)).catch(function () { return cached.usage; }),',
    '        api("/api/usage/requests?page=" + reqPage + "&pageSize=10&onlyCacheDrop=" + (onlyCacheDrop ? "1" : "0")).catch(function () { return cached.requests; })',
    '      ]);',
    '      cached.usage = res[0];',
    '      cached.requests = res[1];',
    '    }',
    '  }',
    '',
    '  function scheduleNext() {',
    '    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }',
    '    if (document.hidden) return;',
    '    pollTimer = setTimeout(function () { void poll(false); }, 10000);',
    '  }',
    '',
    '  async function poll(force) {',
    '    if (pollInFlight) return;',
    '    pollInFlight = true;',
    '    const refBtn = el("btn-refresh");',
    '    if (force && refBtn) refBtn.classList.add("is-spinning");',
    '    try {',
    '      const state = await api("/api/state");',
    '      cached.config = state.config;',
    '      cached.moduleStats = state.modules;',
    '      cached.memory = state.memory;',
    '      cached.history = state.history || [];',
    '      cached.spotlight = state.spotlight;',
    '      await loadTabExtras(activeTab);',
    '      renderActivePane();',
    '    } catch (_e) {} finally {',
    '      pollInFlight = false;',
    '      if (refBtn) refBtn.classList.remove("is-spinning");',
    '      scheduleNext();',
    '    }',
    '  }',
    '',
    '  /* —— 事件绑定 —— */',
    '  const navSeg = el("nav-seg");',
    '  if (navSeg) {',
    '    navSeg.querySelectorAll("button[data-tab]").forEach(function (b) {',
    '      b.onclick = function () { switchTab(b.dataset.tab); };',
    '    });',
    '  }',
    '  const memBar = el("mem-bar"), memLegend = el("mem-legend");',
    '  function setPartHover(part) {',
    '    if (part) { memBar.dataset.hover = part; memLegend.dataset.hover = part; }',
    '    else { delete memBar.dataset.hover; delete memLegend.dataset.hover; }',
    '  }',
    '  [memBar, memLegend].forEach(function (c) {',
    '    if (!c) return;',
    '    c.addEventListener("pointerover", function (e) { const it = e.target && e.target.closest && e.target.closest("[data-part]"); if (it) setPartHover(it.dataset.part); });',
    '    c.addEventListener("pointerleave", function () { setPartHover(""); });',
    '    c.addEventListener("click", function (e) { const it = e.target && e.target.closest && e.target.closest("[data-part]"); if (it) switchTab("processes", it.dataset.part); });',
    '  });',
    '',
    '  const btnGcAll = el("btn-gc-all");',
    '  if (btnGcAll) btnGcAll.onclick = function () {',
    '    runButtonAction(btnGcAll, async function () {',
    '      const res = await api("/api/memory/gc", { method: "POST", body: "{}" });',
    '      if (!res.ok) return false;',
    '      const freed = Number(res.reclaimedMb || res.reclaimedTotalMb || 0);',
    '      showDelta(freed);',
    '      void poll(true);',
    '      return freed >= 1 ? ("已释放 " + fmtMb(freed)) : "内存已紧凑";',
    '    });',
    '  };',
    '  const btnHeal = el("btn-heal-now");',
    '  if (btnHeal) btnHeal.onclick = function () {',
    '    runButtonAction(btnHeal, async function () {',
    '      const res = await api("/api/memory/maintain", { method: "POST", body: "{}" });',
    '      void poll(true);',
    '      const cleaned = ((res.orphansCleaned && res.orphansCleaned.length) || 0) + ((res.brainArchived && res.brainArchived.length) || 0) + ((res.cliArchived && res.cliArchived.archivedCount) || 0);',
    '      return cleaned > 0 ? ("已整理 " + cleaned + NBSP + "项") : "空间很干净";',
    '    });',
    '  };',
    '  const spSearch = el("sp-search");',
    '  if (spSearch) {',
    '    spSearch.addEventListener("input", function () {',
    '      searchQuery = spSearch.value;',
    '      clearTimeout(searchTimer);',
    '      if (!searchQuery.trim()) { cached.searchHits = null; renderSpotlight(); return; }',
    '      searchTimer = setTimeout(async function () {',
    '        const res = await api("/api/search?q=" + encodeURIComponent(searchQuery.trim())).catch(function () { return { results: [] }; });',
    '        cached.searchHits = res.results || [];',
    '        renderSpotlight();',
    '      }, 180);',
    '    });',
    '  }',
    '  const spStyleSeg = el("sp-style-seg");',
    '  if (spStyleSeg) {',
    '    spStyleSeg.querySelectorAll("button[data-sp-style]").forEach(function (b) {',
    '      b.onclick = async function () {',
    '        const style = b.dataset.spStyle;',
    '        const res = await api("/api/config", { method: "POST", body: JSON.stringify({ spotlight: { highlightStyle: style } }) }).catch(function () { return {}; });',
    '        if (res.ok) { cached.config = res.config; renderSpotlight(); }',
    '      };',
    '    });',
    '  }',
    '  const usageRangeSeg = el("usage-range-seg");',
    '  if (usageRangeSeg) {',
    '    usageRangeSeg.querySelectorAll("button[data-range]").forEach(function (b) {',
    '      b.onclick = function () { usageRange = b.dataset.range; reqPage = 1; void loadTabExtras("usage").then(renderUsage); };',
    '    });',
    '  }',
    '  const refBtn = el("btn-refresh");',
    '  if (refBtn) refBtn.onclick = function () { void poll(true); };',
    '  const setBtn = el("btn-settings");',
    '  if (setBtn) setBtn.onclick = function (e) {',
    '    e.preventDefault();',
    '    hideTip();',
    '    if (window.parent && window.parent !== window) {',
    '      try { window.parent.postMessage({ type: "agy-keel-open-settings" }, "*"); } catch (_err) {}',
    '      return;',
    '    }',
    '    const theme = new URLSearchParams(location.search).get("theme");',
    '    location.href = "/settings?token=" + encodeURIComponent(TOKEN) + (theme ? "&theme=" + encodeURIComponent(theme) : "");',
    '  };',
    '  window.addEventListener("resize", function () { syncSegThumb(el("nav-seg")); syncSegThumb(el("sp-style-seg")); syncSegThumb(el("usage-range-seg")); });',
    '  document.addEventListener("visibilitychange", function () { if (!document.hidden) void poll(false); else if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } });',
    '',
    '  switchTab(activeTab);',
    '  requestAnimationFrame(function () { syncSegThumb(el("nav-seg")); });',
    '  void poll(true);',
    '})();'
  ].join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Keel</title>
  <script src="/preload.js"></script>
  <style>
    ${renderFoundationCss()}
    @layer satin {
      html, body { height: 100%; overflow: hidden; overscroll-behavior-y: none; }
      .mg-shell { position: relative; display: flex; flex-direction: column; height: 100dvh; overflow: hidden; background: var(--sn-canvas); }

      /* 顶部导航栏：弹簧滑块 + 仅异常小圆点 + 双工具按钮 */
      .mg-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px 10px; }
      .mg-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .mg-status-dot { width: 6px; height: 6px; border-radius: var(--sn-r-full); background: var(--sn-warning); flex: none; cursor: default; }
      .mg-status-dot[data-status="CRITICAL"] { background: var(--sn-danger); }
      .mg-tools { display: flex; align-items: center; gap: 2px; flex: none; }

      .mg-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 24px; }
      .mg-pane { display: flex; flex-direction: column; gap: 16px; }
      .mg-pane.is-entering { animation: mg-pane-in 210ms var(--sn-ease-out-strong); }

      /* 异常轻提示条（全周柔和轻描边，无 AI 病左侧竖条） */
      .mg-alert { padding: 10px 12px; border-radius: var(--sn-r-lg); background: var(--sn-warning-bg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-warning) 24%, transparent); display: flex; flex-direction: column; gap: 4px; font: 400 12px/18px var(--sn-sans); color: var(--sn-label); }
      .mg-alert[data-level="CRITICAL"] { background: var(--sn-danger-bg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 28%, transparent); }

      /* 单层分组表面（严禁内部套小圆角盒） */
      .mg-card { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow); padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }

      /* 监控总内存主视觉 */
      .mg-hero-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-kicker { font: 500 12px/16px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .mg-swap-note { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-hero-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
      .mg-hero-left { display: inline-flex; align-items: baseline; gap: 8px; min-width: 0; }
      .mg-hero-num { font: 600 28px/32px var(--sn-sans); letter-spacing: -.022em; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-delta-badge { padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-success-bg); color: var(--sn-success); font: 500 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; animation: mg-delta-pop 2.6s var(--sn-ease-out) forwards; }
      .mg-hero-sub { font: 400 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }

      /* 五段冰蓝构成条 + 悬停联动 */
      .mg-bar-wrap { display: flex; flex-direction: column; gap: 10px; }
      .mg-seg-bar { display: flex; align-items: stretch; gap: 2px; height: 8px; width: 100%; }
      .mg-seg-piece { min-width: 6px; border-radius: var(--sn-r-full); cursor: pointer; transition: opacity 160ms var(--sn-ease-out), transform 160ms var(--sn-ease-out-strong); }
      .mg-seg-piece[data-part="ls"] { background: var(--sn-viz-1); }
      .mg-seg-piece[data-part="ren"] { background: var(--sn-viz-2); }
      .mg-seg-piece[data-part="gpu"] { background: var(--sn-viz-3); }
      .mg-seg-piece[data-part="sc"] { background: var(--sn-viz-4); }
      .mg-seg-piece[data-part="task"] { background: var(--sn-viz-5); }
      .mg-seg-bar[data-hover] .mg-seg-piece { opacity: .32; }
      .mg-seg-bar[data-hover="ls"] .mg-seg-piece[data-part="ls"],
      .mg-seg-bar[data-hover="ren"] .mg-seg-piece[data-part="ren"],
      .mg-seg-bar[data-hover="gpu"] .mg-seg-piece[data-part="gpu"],
      .mg-seg-bar[data-hover="sc"] .mg-seg-piece[data-part="sc"],
      .mg-seg-bar[data-hover="task"] .mg-seg-piece[data-part="task"] { opacity: 1; transform: scaleY(1.35); }
      .mg-legend-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; }
      .mg-legend-item { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 6px; margin: 0 -6px; border-radius: var(--sn-r-sm); font: 400 12px/18px var(--sn-sans); color: var(--sn-label2); cursor: pointer; transition: opacity 150ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out); }
      @media (hover: hover) { .mg-legend-item:hover { background: var(--sn-row-hover); color: var(--sn-label); } }
      .mg-legend-item.mg-legend-span { grid-column: 1 / -1; }
      .mg-legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .mg-swatch { width: 7px; height: 7px; border-radius: var(--sn-r-full); flex: none; }
      .mg-swatch.ls { background: var(--sn-viz-1); } .mg-swatch.ren { background: var(--sn-viz-2); } .mg-swatch.gpu { background: var(--sn-viz-3); } .mg-swatch.sc { background: var(--sn-viz-4); } .mg-swatch.task { background: var(--sn-viz-5); }
      .mg-legend-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-legend-val { font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; flex: none; }
      .mg-legend-grid[data-hover] .mg-legend-item { opacity: .42; }
      .mg-legend-grid[data-hover="ls"] .mg-legend-item[data-part="ls"],
      .mg-legend-grid[data-hover="ren"] .mg-legend-item[data-part="ren"],
      .mg-legend-grid[data-hover="gpu"] .mg-legend-item[data-part="gpu"],
      .mg-legend-grid[data-hover="sc"] .mg-legend-item[data-part="sc"],
      .mg-legend-grid[data-hover="task"] .mg-legend-item[data-part="task"] { opacity: 1; color: var(--sn-label); }

      /* 健康指标行（28×28 Solar 图标徽标 + 细分割线） */
      .mg-metrics { display: flex; flex-direction: column; border-top: 1px solid var(--sn-line); padding-top: 4px; }
      .mg-metric-row { display: grid; grid-template-columns: 28px minmax(0, 1fr); align-items: start; gap: 10px; padding: 10px 0; }
      .mg-metric-row + .mg-metric-row { border-top: 1px solid var(--sn-line); }
      .mg-ic-badge { width: 28px; height: 28px; border-radius: var(--sn-r-md); background: var(--sn-badge-bg); box-shadow: inset 0 0 0 1px var(--sn-badge-line); color: var(--sn-label2); display: grid; place-items: center; flex: none; transition: background-color 150ms var(--sn-ease-out), color 150ms var(--sn-ease-out); }
      .mg-metric-content { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .mg-metric-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-metric-name { font: 500 13px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-metric-val { font: 500 13px/18px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-metric-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .mg-metric-sub-left { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-metric-sub-right { flex: none; white-space: nowrap; }
      .mg-meter { height: 4px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; margin: 2px 0; }
      .mg-meter-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-accent); transform-origin: 0 50%; transform: scaleX(0); transition: transform 320ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out); }
      .mg-meter-fill[data-tone="warn"] { background: var(--sn-warning); }
      .mg-meter-fill[data-tone="crit"] { background: var(--sn-danger); }

      /* 交互式历史趋势微图 */
      .mg-chart-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-sec-label { font: 500 13px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-chart-readout { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .mg-chart-box { position: relative; height: 88px; width: 100%; }
      .mg-chart-box svg { display: block; width: 100%; height: 100%; overflow: visible; }
      .mg-chart-pop { position: absolute; top: 0; left: 0; z-index: 5; pointer-events: none; padding: 4px 8px; border-radius: var(--sn-r-sm); background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow); font: 500 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0; transform: translate3d(0, 4px, 0) scale(.96); transition: opacity 130ms var(--sn-ease-out), transform 140ms var(--sn-ease-out-strong); }
      .mg-chart-pop.is-on { opacity: 1; }
      .mg-chart-foot { display: flex; align-items: center; gap: 12px; font: 400 11px/16px var(--sn-sans); color: var(--sn-label3); }
      .mg-chart-key { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
      .mg-line-key { width: 12px; height: 2px; border-radius: var(--sn-r-full); background: var(--sn-viz-1); }
      .mg-line-key.fd { height: 0; border-top: 2px dashed var(--sn-viz-3); border-radius: 0; background: none; }

      .mg-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .mg-actions .sn-btn { width: 100%; height: 34px; }

      /* 外置分组标题 + 单层无套壳列表容器 + 44px 缩进苹果细线 */
      .mg-group { display: flex; flex-direction: column; gap: 8px; }
      .mg-group-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 2px; }
      .mg-group-title { font: 600 12px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .mg-group-meta { display: inline-flex; align-items: center; gap: 6px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-list-card { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow); padding: 6px 8px; }

      /* 进程页四列笔直对齐：[28px 图标] [名称] [58px 内存+微条] [50px 动作] */
      .mg-proc-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) 58px 50px; align-items: center; gap: 8px; padding: 8px; border-radius: var(--sn-r-md); transition: background-color 140ms var(--sn-ease-out); }
      .mg-proc-row + .mg-proc-row, .keel-sp-row + .keel-sp-row { position: relative; }
      .mg-proc-row + .mg-proc-row::before, .keel-sp-row + .keel-sp-row::before { content: ""; position: absolute; left: 44px; right: 8px; top: 0; height: 1px; background: var(--sn-line); pointer-events: none; }
      @media (hover: hover) {
        .mg-proc-row:hover, .keel-sp-row:hover { background: var(--sn-row-hover); }
        .mg-proc-row:hover .mg-ic-badge, .keel-sp-row:hover .mg-ic-badge { background: var(--sn-accent-tint); color: var(--sn-accent); }
      }
      .mg-proc-row.is-flash { animation: mg-row-flash 900ms var(--sn-ease-out); }
      .mg-row-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; text-align: left; }
      .mg-row-title { font: 500 13px/18px var(--sn-sans); color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-sub { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-metric { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
      .mg-mem { font: 500 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-mini-bar { display: block; width: 48px; height: 3px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .mg-mini-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transition: transform 320ms var(--sn-ease-out-strong); }
      .mg-mini-fill.is-task { background: var(--sn-viz-5); }
      .mg-row-act { display: flex; align-items: center; justify-content: flex-end; }
      .mg-row-act .sn-btn { min-width: 50px; padding: 0 10px; }
      .mg-row-static { font: 400 11px/16px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; padding-right: 2px; }

      /* 聚光灯工具行与无套壳列表行 */
      .keel-sp-bar { display: flex; align-items: center; gap: 8px; }
      .keel-search-box { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; }
      .keel-search-box .sn-ic { position: absolute; left: 10px; color: var(--sn-label3); pointer-events: none; }
      .keel-search-box .sn-input { width: 100%; padding-left: 28px; border-radius: var(--sn-r-full); font-weight: 400; }
      .keel-dot-pill { display: inline-flex; align-items: center; gap: 4px; font: 500 11px/16px var(--sn-sans); color: var(--sn-label3); }
      .keel-dot-pill i { width: 5px; height: 5px; border-radius: var(--sn-r-full); background: var(--sn-label3); }
      .keel-dot-pill.is-run i { background: var(--sn-accent); }
      .keel-dot-pill.is-wait i { background: var(--sn-warning); }
      .keel-dot-pill.is-done i { background: var(--sn-success); }
      .keel-sp-row { all: unset; box-sizing: border-box; width: 100%; display: grid; grid-template-columns: 28px minmax(0, 1fr) auto 14px; align-items: center; gap: 8px; padding: 8px; border-radius: var(--sn-r-md); cursor: pointer; transition: background-color 140ms var(--sn-ease-out); }
      .keel-sp-ico { width: 28px; height: 28px; border-radius: var(--sn-r-md); background: var(--sn-badge-bg); box-shadow: inset 0 0 0 1px var(--sn-badge-line); display: grid; place-items: center; flex: none; }
      .keel-sp-ico i { width: 7px; height: 7px; border-radius: var(--sn-r-full); background: var(--sn-label3); }
      .keel-sp-ico[data-status="running"] { background: var(--sn-accent-tint); }
      .keel-sp-ico[data-status="running"] i { background: var(--sn-accent); }
      .keel-sp-ico[data-status="waiting"] { background: var(--sn-warning-bg); }
      .keel-sp-ico[data-status="waiting"] i { background: var(--sn-warning); }
      .keel-sp-ico[data-status="completed"] { background: var(--sn-success-bg); }
      .keel-sp-ico[data-status="completed"] i { background: var(--sn-success); }
      .keel-sp-right { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-variant-numeric: tabular-nums; }
      .keel-sp-val { font: 500 12px/16px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .keel-sp-val[data-status="running"] { color: var(--sn-accent); }
      .keel-sp-val[data-status="waiting"] { color: var(--sn-warning); }
      .keel-sp-val[data-status="completed"] { color: var(--sn-success); }
      .keel-sp-cost { font: 400 11px/14px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .keel-sp-arrow { color: var(--sn-label3); opacity: .45; transition: opacity 140ms var(--sn-ease-out), transform 140ms var(--sn-ease-out); display: grid; place-items: center; }
      @media (hover: hover) { .keel-sp-row:hover .keel-sp-arrow { opacity: 1; transform: translateX(2px); color: var(--sn-label); } }

      /* 用量页：一体化发丝分割线 2×2 指标盘 + 热力图 + Satin 表格内细节 */
      .keel-usage-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .keel-kpi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; border-radius: var(--sn-r-lg); overflow: hidden; box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow); background: var(--sn-line); }
      .keel-kpi-cell { padding: 12px 14px; background: var(--sn-raised); min-width: 0; }
      .keel-kpi-label { font: 500 11px/16px var(--sn-sans); color: var(--sn-label3); }
      .keel-kpi-val { margin-top: 2px; font: 600 17px/24px var(--sn-sans); letter-spacing: -.015em; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .keel-kpi-sub { margin-top: 2px; font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .keel-heatmap { display: grid; grid-template-columns: repeat(26, minmax(0, 1fr)); gap: 2px; }
      .keel-hm-cell { aspect-ratio: 1; border-radius: 2px; background: var(--sn-pill-bg); transition: transform 120ms var(--sn-ease-out); }
      @media (hover: hover) { .keel-hm-cell:hover { transform: scale(1.25); } }
      .keel-hm-cell[data-lv="1"] { background: var(--sn-hm-1); }
      .keel-hm-cell[data-lv="2"] { background: var(--sn-hm-2); }
      .keel-hm-cell[data-lv="3"] { background: var(--sn-hm-3); }
      .keel-hm-cell[data-lv="4"] { background: var(--sn-accent); }
      .keel-tbl-model { display: flex; flex-direction: column; gap: 2px; min-width: 0; max-width: 150px; }
      .keel-tbl-model b { font-weight: 500; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-tbl-bar { display: block; width: 100%; height: 3px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .keel-tbl-bar i { display: block; height: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); }
      .keel-req-main { display: inline-flex; align-items: center; gap: 4px; font-weight: 500; color: var(--sn-label); max-width: 150px; }
      .keel-req-main > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-req-sub { font: 400 11px/15px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .keel-drop-tag { padding: 1px 4px; border-radius: var(--sn-r-xs); background: var(--sn-danger-bg); color: var(--sn-danger-ink); font: 500 11px/14px var(--sn-sans); flex: none; }

      .mg-empty { padding: 20px 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--sn-label3); font: 400 12px/18px var(--sn-sans); }

      @media (min-width: 640px) {
        .mg-head { padding: 14px 20px 10px; max-width: 680px; width: 100%; margin: 0 auto; }
        .mg-body { padding: 4px 20px 28px; }
        .mg-pane { max-width: 640px; margin: 0 auto; width: 100%; }
      }
    }
  </style>
</head>
<body>
  <div class="mg-shell">
    <header class="mg-head">
      <div class="mg-head-left">
        <div id="nav-seg" class="sn-seg" role="tablist" aria-label="Keel 视图切换">
          <span class="sn-thumb" aria-hidden="true"></span>
          <button type="button" role="tab" data-tab="monitor" aria-selected="${safeTab === 'monitor'}">监控</button>
          <button type="button" role="tab" data-tab="processes" aria-selected="${safeTab === 'processes'}">进程</button>
          <button type="button" role="tab" data-tab="spotlight" aria-selected="${safeTab === 'spotlight'}">聚光灯</button>
          <button type="button" role="tab" data-tab="usage" aria-selected="${safeTab === 'usage'}">用量</button>
        </div>
        <span id="status-dot" class="mg-status-dot" data-status="HEALTHY" hidden></span>
      </div>
      <div class="mg-tools">
        <button id="btn-refresh" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="立即刷新" aria-label="立即刷新">${icons.refresh}</button>
        <button id="btn-settings" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="Keel 设置" aria-label="Keel 设置">${icons.settings}</button>
      </div>
    </header>

    <main class="mg-body">
      <!-- 页签 1：监控 -->
      <section id="pane-monitor" class="mg-pane" role="tabpanel"${safeTab !== 'monitor' ? ' hidden' : ''}>
        <div id="alert-box" class="mg-alert" hidden></div>
        <div class="mg-card">
          <div class="mg-hero-top">
            <span class="mg-kicker">应用总内存</span>
            <span id="hero-swap" class="mg-swap-note">虚拟内存 --</span>
          </div>
          <div class="mg-hero-row">
            <div class="mg-hero-left">
              <div id="hero-total" class="mg-hero-num">--&nbsp;MB</div>
              <span id="hero-delta" class="mg-delta-badge" hidden></span>
            </div>
            <div id="hero-active" class="mg-hero-sub">--</div>
          </div>
          <div class="mg-bar-wrap">
            <div id="mem-bar" class="mg-seg-bar" aria-label="内存占用构成">
              <div class="mg-seg-piece" data-part="ls" style="flex: 25 1 0%" data-tip="点击查看核心引擎"></div>
              <div class="mg-seg-piece" data-part="ren" style="flex: 35 1 0%" data-tip="点击查看界面窗口"></div>
              <div class="mg-seg-piece" data-part="gpu" style="flex: 20 1 0%" data-tip="点击查看图形与主程序"></div>
              <div class="mg-seg-piece" data-part="sc" style="flex: 20 1 0%" data-tip="点击查看插件服务"></div>
              <div class="mg-seg-piece" data-part="task" style="flex: 0 1 0%" data-tip="点击查看会话派生任务" hidden></div>
            </div>
            <div id="mem-legend" class="mg-legend-grid">
              <button type="button" class="sn-item mg-legend-item" data-part="ls">
                <span class="mg-legend-left"><span class="mg-swatch ls"></span><span class="mg-legend-name">核心引擎</span></span>
                <span id="leg-ls" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="ren">
                <span class="mg-legend-left"><span class="mg-swatch ren"></span><span class="mg-legend-name">界面窗口</span></span>
                <span id="leg-ren" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="gpu">
                <span class="mg-legend-left"><span class="mg-swatch gpu"></span><span class="mg-legend-name">图形与主程序</span></span>
                <span id="leg-gpu" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="sc">
                <span class="mg-legend-left"><span class="mg-swatch sc"></span><span class="mg-legend-name">插件服务</span></span>
                <span id="leg-sc" class="mg-legend-val">--</span>
              </button>
              <button id="leg-task-row" type="button" class="sn-item mg-legend-item mg-legend-span" data-part="task" hidden>
                <span class="mg-legend-left"><span class="mg-swatch task"></span><span id="leg-task-name" class="mg-legend-name">会话派生任务</span></span>
                <span id="leg-task" class="mg-legend-val">--</span>
              </button>
            </div>
          </div>
          <div class="mg-metrics">
            <div class="mg-metric-row">
              <span class="mg-ic-badge">${icons.cpu}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top"><span class="mg-metric-name">核心引擎</span><span id="m-ls-val" class="mg-metric-val">--</span></div>
                <div class="mg-metric-sub"><span id="m-ls-sub" class="mg-metric-sub-left">--</span><span id="m-ls-limit" class="mg-metric-sub-right">--</span></div>
              </div>
            </div>
            <div class="mg-metric-row">
              <span class="mg-ic-badge">${icons.folder}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top"><span class="mg-metric-name">文件打开数</span><span id="m-fd-val" class="mg-metric-val">--</span></div>
                <div class="mg-meter"><span id="m-fd-bar" class="mg-meter-fill"></span></div>
                <div class="mg-metric-sub"><span id="m-fd-sub" class="mg-metric-sub-left">--</span><span id="m-fd-closed" class="mg-metric-sub-right">--</span></div>
              </div>
            </div>
            <div class="mg-metric-row">
              <span class="mg-ic-badge">${icons.activity}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top"><span class="mg-metric-name">Keel 微核自耗</span><span id="m-self-val" class="mg-metric-val tone-ok">--</span></div>
                <div class="mg-metric-sub"><span id="m-rpc-sub" class="mg-metric-sub-left">--</span><span class="mg-metric-sub-right">v${escapeHtml(version)}</span></div>
              </div>
            </div>
          </div>
        </div>
        <div class="mg-card">
          <div class="mg-chart-head"><span class="mg-sec-label">历史趋势</span><span id="chart-readout" class="mg-chart-readout">--</span></div>
          <div id="chart-box" class="mg-chart-box"></div>
          <div class="mg-chart-foot">
            <span class="mg-chart-key"><span class="mg-line-key"></span>核心引擎内存</span>
            <span class="mg-chart-key"><span class="mg-line-key fd"></span>文件打开数</span>
          </div>
        </div>
        <div class="mg-actions">
          <button id="btn-gc-all" type="button" class="sn-btn sn-primary">
            <span class="sn-txt">释放页面内存</span>
            <span class="mg-busy-layer">${loaderArc}<span>释放中</span></span>
            <span class="mg-ok-layer">${icons.check}<span class="mg-ok-txt">已释放</span></span>
          </button>
          <button id="btn-heal-now" type="button" class="sn-btn sn-secondary">
            <span class="sn-txt">体检并归档</span>
            <span class="mg-busy-layer">${loaderMatrix}<span>体检中</span></span>
            <span class="mg-ok-layer">${icons.check}<span class="mg-ok-txt">已完成</span></span>
          </button>
        </div>
      </section>

      <!-- 页签 2：进程（彻底去套壳：外置分组标题 + 单层圆角分组列表） -->
      <section id="pane-processes" class="mg-pane" role="tabpanel"${safeTab !== 'processes' ? ' hidden' : ''}>
        <div id="task-group" class="mg-group" hidden>
          <div class="mg-group-hd"><span class="mg-group-title">会话派生任务</span><span id="task-summary" class="mg-group-meta">--</span></div>
          <div id="task-list" class="mg-list-card"></div>
        </div>
        <div class="mg-group">
          <div class="mg-group-hd"><span class="mg-group-title">核心与后台服务</span><span id="proc-summary" class="mg-group-meta">--</span></div>
          <div id="proc-list" class="mg-list-card"></div>
        </div>
        <div class="mg-group">
          <div class="mg-group-hd"><span class="mg-group-title">打开的页面内存</span><span id="heap-summary" class="mg-group-meta">--</span></div>
          <div id="heap-list" class="mg-list-card"></div>
        </div>
      </section>

      <!-- 页签 3：聚光灯 -->
      <section id="pane-spotlight" class="mg-pane" role="tabpanel"${safeTab !== 'spotlight' ? ' hidden' : ''}>
        <div class="keel-sp-bar">
          <div class="keel-search-box">
            ${icons.search}
            <input id="sp-search" class="sn-input" type="search" placeholder="检索会话标题或消息片段…" aria-label="检索会话" />
          </div>
          <div id="sp-style-seg" class="sn-seg keel-seg-sm" role="tablist" aria-label="侧栏高亮风格">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-sp-style="pill" aria-selected="true">胶囊</button>
            <button type="button" role="tab" data-sp-style="aurora" aria-selected="false">极光</button>
            <button type="button" role="tab" data-sp-style="subtle" aria-selected="false">轻描</button>
          </div>
        </div>
        <div class="mg-group">
          <div class="mg-group-hd"><span id="sp-group-title" class="mg-group-title">实时活跃与近期会话</span><span id="sp-group-meta" class="mg-group-meta">--</span></div>
          <div id="sp-list" class="mg-list-card"></div>
        </div>
      </section>

      <!-- 页签 4：用量（Satin 紧凑数据表格 + 贴底分页栏） -->
      <section id="pane-usage" class="mg-pane" role="tabpanel"${safeTab !== 'usage' ? ' hidden' : ''}>
        <div class="keel-usage-bar">
          <div id="usage-range-seg" class="sn-seg keel-seg-sm" role="tablist" aria-label="统计范围">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-range="today" aria-selected="false">今日</button>
            <button type="button" role="tab" data-range="7d" aria-selected="true">7 天</button>
            <button type="button" role="tab" data-range="30d" aria-selected="false">30 天</button>
            <button type="button" role="tab" data-range="all" aria-selected="false">全部</button>
          </div>
          <span id="usage-p50" class="mg-group-meta">P50 首字 --</span>
        </div>
        <div id="usage-content" style="display:flex;flex-direction:column;gap:16px;"></div>
      </section>
    </main>

    <div id="keel-tip" class="sn-tip" role="tooltip"></div>
  </div>
  <script>${renderHostThemeSyncScript()}\n${clientScript}</script>
</body>
</html>`;
}

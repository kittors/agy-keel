import { escapeHtml } from '../core/format.mjs';
import {
  MODEL_BRAND_DEFS_SVG,
  MODEL_BRAND_SVGS,
  RUNTIME_LOGO_SVGS,
  renderFoundationCss,
  renderHostThemeSyncScript,
  renderIcon,
  renderLoader
} from './foundation.mjs';

export function renderAuxPanelHtml({ authToken = '', version = '0.1.0', initialTab = 'usage' } = {}) {
  const safeTab = ['usage', 'requests', 'quota', 'monitor', 'processes'].includes(initialTab) ? initialTab : 'usage';
  const icons = {
    refresh: renderIcon('refresh', 15),
    settings: renderIcon('settings', 15),
    check: renderIcon('check', 13),
    cpu: renderIcon('cpu', 16),
    plug: renderIcon('plug', 16),
    monitor: renderIcon('monitor', 16),
    layers: renderIcon('layers', 16),
    blocks: renderIcon('blocks', 16),
    compass: renderIcon('compass', 16),
    activity: renderIcon('activity', 16),
    folder: renderIcon('folder', 16),
    folderSm: renderIcon('folder', 12),
    bolt: renderIcon('bolt', 16),
    chart: renderIcon('chart', 15),
    receipt: renderIcon('receipt', 15),
    layersSm: renderIcon('layers', 13),
    receiptSm: renderIcon('receipt', 13),
    clock: renderIcon('clock', 12),
    blocksSm: renderIcon('blocks', 14),
    user: renderIcon('user', 14),
    calendar: renderIcon('calendar', 14),
    search: renderIcon('search', 14),
    warning: renderIcon('warning', 15),
    filter: renderIcon('filter', 12),
    copy: renderIcon('copy', 12),
    externalLink: renderIcon('externalLink', 12),
    arrowUpRight: renderIcon('arrowUpRight', 13),
    globe: renderIcon('globe', 12),
    terminal: renderIcon('terminal', 13),
    x: renderIcon('x', 12),
    xClose: renderIcon('x', 15),
    chevronRight: renderIcon('chevronRight', 13),
    chevronLeft: renderIcon('chevronLeft', 13),
    chevronDown: renderIcon('chevronDown', 13),
    chevronsLeft: renderIcon('chevronsLeft', 13),
    chevronsRight: renderIcon('chevronsRight', 13),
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
    brands: MODEL_BRAND_SVGS,
    runtimes: RUNTIME_LOGO_SVGS,
    loaderArc,
    loaderMatrix
  });

  const clientScript = [
    '(function () {',
    '  const BOOT = ' + clientBoot + ';',
    '  const TOKEN = BOOT.token || new URLSearchParams(location.search).get("token") || "";',
    '  const ICONS = BOOT.icons;',
    '  const BRANDS = BOOT.brands;',
    '  const RUNTIMES = BOOT.runtimes || {};',
    '  const NBSP = "\\u00a0";',
    '  const FD_SOFT_LIMIT = 10240;',
    '  const RING_COLORS = ["#4672e0", "#c97848", "#4ea678", "#7b72c9", "#569cc8", "#8b95a5"];',
    '  const RANGE_LABELS = { "24h": "24 小时内", today: "今日", "7d": "近 7 天", month: "本月", "30d": "近 30 天", all: "全部", custom: "自定义" };',
    '',
    '  let activeTab = BOOT.initialTab;',
    '  let usageRange = "month";',
    '  let customFromMs = null;',
    '  let customToMs = null;',
    '  let selectedAccount = "all";',
    '  let heatmapMetric = "tokens";',
    '  let reqModel = "";',
    '  let reqStatus = "all";',
    '  let reqSearch = "";',
    '  let reqSearchTimer = null;',
    '  let reqPage = 1;',
    '  let reqPageSize = 20;',
    '  let openReqIds = new Set();',
    '  let reqLastPagerSig = "";',
    '  let reqMounted = false;',
    '  let procScope = "sessions";',
    '  let procSearch = "";',
    '  let openProcPids = new Set();',
    '  let collapsedGroups = new Set();',
    '  let alertExpanded = false;',
    '  let lastAlertSig = "";',
    '  let pollInFlight = false;',
    '  let pollTimer = null;',
    '  let cached = { memory: null, history: [], usage: null, quota: null, requests: null, config: null, moduleStats: null, heaps: null };',
    '  const tweenValues = new Map();',
    '  const thumbMem = { reqSt: null, pg: null, procSc: null, hmM: null };',
    '  let animateReqBody = false;',
    '  let animateProcBody = false;',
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
    '  function brandKeyOf(modelName) {',
    '    const s = String(modelName || "").toLowerCase();',
    '    if (/gemini|gemma|orchestrator|argon|carbon|neon|hydrogen|google/.test(s)) return "gemini";',
    '    if (/claude|anthropic|opus|sonnet|haiku/.test(s)) return "claude";',
    '    if (/gpt|openai|\\bo1\\b|\\bo3\\b|\\bo4\\b|chatgpt|codex/.test(s)) return "openai";',
    '    if (/deepseek/.test(s)) return "deepseek";',
    '    if (/qwen|qwq|tongyi/.test(s)) return "qwen";',
    '    if (/grok|xai/.test(s)) return "grok";',
    '    if (/llama|meta/.test(s)) return "llama";',
    '    if (/mistral|mixtral|codestral|pixtral/.test(s)) return "mistral";',
    '    if (/glm|chatglm|zhipu/.test(s)) return "glm";',
    '    if (/kimi|moonshot/.test(s)) return "kimi";',
    '    return "generic";',
    '  }',
    '  function modelLogoHtml(modelName, cls) {',
    '    const raw = BRANDS[brandKeyOf(modelName)] || BRANDS.generic;',
    '    return cls ? raw.replace("keel-brand-ic", "keel-brand-ic " + cls) : raw;',
    '  }',
    '  function runtimeLogoHtml(rtKey) {',
    '    return RUNTIMES[rtKey] || RUNTIMES.generic || ICONS.activity;',
    '  }',
    '  function copyTextWithFeedback(text, btn, okLabel) {',
    '    const s = String(text || "");',
    '    if (!s) return;',
    '    const done = function () {',
    '      if (!btn) return;',
    '      clearTimeout(btn._cpTimer);',
    '      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;',
    '      btn.classList.add("is-copied");',
    '      btn.innerHTML = ICONS.check + (okLabel ? ("<span>" + esc(okLabel) + "</span>") : "");',
    '      btn._cpTimer = setTimeout(function () {',
    '        btn.classList.remove("is-copied");',
    '        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;',
    '      }, 1400);',
    '    };',
    '    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {',
    '      navigator.clipboard.writeText(s).then(done).catch(function () {',
    '        try {',
    '          const ta = document.createElement("textarea"); ta.value = s; ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;";',
    '          document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done();',
    '        } catch (_e) {}',
    '      });',
    '    } else {',
    '      try {',
    '        const ta = document.createElement("textarea"); ta.value = s; ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;";',
    '        document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done();',
    '      } catch (_e) {}',
    '    }',
    '  }',
    '  function openConversationInHost(convId) {',
    '    if (!convId) return;',
    '    hideTip();',
    '    if (window.parent && window.parent !== window) {',
    '      try { window.parent.postMessage({ type: "agy-keel-open-conversation", id: convId }, "*"); return; } catch (_e) {}',
    '    }',
    '  }',
    '  function openUrlInBuiltInBrowser(url, title) {',
    '    if (!url) return;',
    '    hideTip();',
    '    if (window.parent && window.parent !== window) {',
    '      try { window.parent.postMessage({ type: "agy-keel-open-browser", url: url, title: title || url }, "*"); return; } catch (_e) {}',
    '    }',
    '    window.open(url, "_blank", "noopener");',
    '  }',
    '  function openUrlExternal(url) {',
    '    if (!url) return;',
    '    hideTip();',
    '    api("/api/open-url", { method: "POST", body: JSON.stringify({ url: url }) }).catch(function () { window.open(url, "_blank", "noopener"); });',
    '  }',
    '  function revealPathInFinder(pathStr) {',
    '    if (!pathStr) return;',
    '    hideTip();',
    '    api("/api/open-file", { method: "POST", body: JSON.stringify({ path: pathStr, editor: "finder" }) }).catch(function () {});',
    '  }',
    '  function fmtMb(v) {',
    '    const n = Number(v);',
    '    if (!Number.isFinite(n)) return "--";',
    '    if (n >= 1024) return (n / 1024).toFixed(2) + NBSP + "GB";',
    '    if (n > 0 && n < 1) return n.toFixed(1) + NBSP + "MB";',
    '    return Math.round(n) + NBSP + "MB";',
    '  }',
    '  function fmtMbSplit(v) {',
    '    const n = Number(v);',
    '    if (!Number.isFinite(n)) return { num: "--", unit: "MB" };',
    '    if (n >= 1024) return { num: (n / 1024).toFixed(2), unit: "GB" };',
    '    return { num: String(Math.round(n)), unit: "MB" };',
    '  }',
    '  function fmtLimitGb(raw) {',
    '    const m = /^(\\d+(?:\\.\\d+)?)\\s*MiB$/i.exec(String(raw || "").trim());',
    '    if (!m) return String(raw || "3 GB");',
    '    const gb = Number(m[1]) / 1024;',
    '    return (Number.isInteger(gb) ? gb : Number(gb.toFixed(1))) + NBSP + "GB";',
    '  }',
    '  function fmtInt(v) { return Number.isFinite(Number(v)) ? Number(v).toLocaleString("en-US") : "--"; }',
    '  function fmtCompactCount(n) {',
    '    const v = Number(n) || 0;',
    '    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\\.00$/, "") + "M";',
    '    if (v >= 1e3) return (v / 1e3).toFixed(2).replace(/\\.00$/, "").replace(/(\\.\\d)0$/, "$1") + "K";',
    '    return String(Math.round(v));',
    '  }',
    '  function fmtTok(n) {',
    '    const v = Number(n) || 0;',
    '    const unit = (cached.config && cached.config.tokenUnit) || "compact";',
    '    if (unit === "zh") {',
    '      if (v >= 1e8) return (v / 1e8).toFixed(2).replace(/\\.00$/, "") + " 亿";',
    '      if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\\.0$/, "") + " 万";',
    '      return String(Math.round(v));',
    '    }',
    '    if (v >= 1e9) return (v / 1e9).toFixed(2).replace(/\\.00$/, "").replace(/(\\.\\d)0$/, "$1") + "B";',
    '    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\\.00$/, "").replace(/(\\.\\d)0$/, "$1") + "M";',
    '    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\\.0$/, "") + "K";',
    '    return String(Math.round(v));',
    '  }',
    '  function fmtUsdFixed(n, digits) {',
    '    return Number(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });',
    '  }',
    '  function fmtCost(usd) {',
    '    if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return "--";',
    '    const cny = cached.config && cached.config.currency === "CNY";',
    '    const val = cny ? Number(usd) * 7.22 : Number(usd);',
    '    const sym = cny ? "¥" : "$";',
    '    if (val === 0) return sym + "0.00";',
    '    if (val < 0.01) return sym + val.toFixed(4);',
    '    if (val >= 1000) return sym + fmtUsdFixed(val, 2);',
    '    return sym + val.toFixed(2);',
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
    '  function fmtReqTime(tsMs) {',
    '    const d = new Date(tsMs);',
    '    if (Number.isNaN(d.getTime())) return "--";',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    const now = new Date();',
    '    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();',
    '    return (sameDay ? "" : (pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " ")) + pad(d.getHours()) + ":" + pad(d.getMinutes());',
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
    '  function modelTierOf(name) {',
    '    const m = /\\((XHigh|Extra High|High|Medium|Low|Thinking)\\)\\s*$/i.exec(String(name || ""));',
    '    return m ? m[1] : "";',
    '  }',
    '  function fmtClockTime(ms) {',
    '    if (!ms) return "";',
    '    const d = new Date(ms);',
    '    if (Number.isNaN(d.getTime())) return "";',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    return pad(d.getHours()) + ":" + pad(d.getMinutes());',
    '  }',
    '  function fmtClockSec(ms) {',
    '    if (!ms) return "--";',
    '    const d = new Date(ms);',
    '    if (Number.isNaN(d.getTime())) return "--";',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());',
    '  }',
    '  function fmtRelativeShort(ms) {',
    '    if (!ms) return "";',
    '    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));',
    '    if (diffSec < 60) return "刚刚";',
    '    const mins = Math.floor(diffSec / 60);',
    '    if (mins < 60) return mins + " 分钟前";',
    '    const hrs = Math.floor(mins / 60);',
    '    if (hrs < 24) return hrs + " 小时前";',
    '    const d = new Date(ms);',
    '    return (d.getMonth() + 1) + "/" + d.getDate();',
    '  }',
    '  function fmtResetShort(ms) {',
    '    if (!ms) return "";',
    '    const diff = Math.max(0, ms - Date.now());',
    '    if (diff < 60000) return "即将重置";',
    '    const mins = Math.floor(diff / 60000);',
    '    const hrs = Math.floor(mins / 60);',
    '    const days = Math.floor(hrs / 24);',
    '    if (days > 0) return days + "天" + (hrs % 24) + "小时";',
    '    if (hrs > 0) return hrs + "小时" + (mins % 60) + "分";',
    '    return mins + "分钟";',
    '  }',
    '  function accountLabelOf(key) {',
    '    if (!key || key === "all") return "全部账号";',
    '    if (key === "__unattributed__") return "历史未归属";',
    '    const list = (cached.usage && cached.usage.accounts) || [];',
    '    const hit = list.find(function (a) { return a.key === key; });',
    '    return hit ? (hit.shortLabel || hit.label) : key.split("@")[0];',
    '  }',
    '  function fmtQuotaReset(ms) {',
    '    if (!ms) return "";',
    '    const d = new Date(ms);',
    '    if (Number.isNaN(d.getTime())) return "";',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    return pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());',
    '  }',
    '  function fmtResetCountdown(ms) {',
    '    if (!ms) return "";',
    '    const diff = Math.max(0, ms - Date.now());',
    '    if (diff < 60000) return "即将重置";',
    '    const mins = Math.floor(diff / 60000);',
    '    const hrs = Math.floor(mins / 60);',
    '    const days = Math.floor(hrs / 24);',
    '    if (days > 0) return days + " 天 " + (hrs % 24) + " 小时后重置";',
    '    if (hrs > 0) return hrs + " 小时 " + (mins % 60) + " 分后重置";',
    '    return mins + " 分钟后重置";',
    '  }',
    '  function fmtQuotaCost(usd) {',
    '    const n = Number(usd);',
    '    if (!Number.isFinite(n) || n <= 0) return "-";',
    '    return "$" + fmtUsdFixed(n, 2);',
    '  }',
    '  function openSettingsPage(cat) {',
    '    hideTip();',
    '    const safeCat = typeof cat === "string" && ["modules", "memory", "spotlight", "prefs"].indexOf(cat) !== -1 ? cat : "";',
    '    if (window.parent && window.parent !== window) {',
    '      try { window.parent.postMessage({ type: "agy-keel-open-settings", cat: safeCat }, "*"); } catch (_err) {}',
    '      return;',
    '    }',
    '    const theme = new URLSearchParams(location.search).get("theme");',
    '    location.href = "/settings?token=" + encodeURIComponent(TOKEN) + (theme ? "&theme=" + encodeURIComponent(theme) : "") + (safeCat ? "&cat=" + encodeURIComponent(safeCat) : "");',
    '  }',
    '',
    '  /* —— 平滑数字滚变 —— */',
    '  function animateValue(node, key, targetVal, formatter) {',
    '    if (!node) return;',
    '    const next = Number(targetVal);',
    '    if (!Number.isFinite(next)) { node.textContent = "--"; return; }',
    '    const prev = tweenValues.get(key);',
    '    tweenValues.set(key, next);',
    '    if (prev === undefined || Math.abs(next - prev) < 0.5) { node.textContent = formatter(next); return; }',
    '    const start = performance.now();',
    '    const dur = 340;',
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
    '  /* —— Monotone Cubic Hermite 平滑曲线路径（无任何 SVG 文本变形） —— */',
    '  function buildSmoothSvgPath(pts) {',
    '    const n = pts.length;',
    '    if (!n) return "";',
    '    if (n === 1) return "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1);',
    '    if (n === 2) return "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1) + "L" + pts[1].x.toFixed(1) + "," + pts[1].y.toFixed(1);',
    '    const dx = [], dy = [], m = [];',
    '    for (let i = 0; i < n - 1; i++) { dx[i] = (pts[i + 1].x - pts[i].x) || 1; dy[i] = pts[i + 1].y - pts[i].y; m[i] = dy[i] / dx[i]; }',
    '    const tang = new Array(n).fill(0);',
    '    tang[0] = m[0]; tang[n - 1] = m[n - 2];',
    '    for (let i = 1; i < n - 1; i++) {',
    '      if (m[i - 1] * m[i] <= 0) tang[i] = 0;',
    '      else { const w1 = dx[i - 1] + 2 * dx[i], w2 = 2 * dx[i - 1] + dx[i]; tang[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]); }',
    '    }',
    '    let d = "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1);',
    '    for (let i = 0; i < n - 1; i++) {',
    '      const h = dx[i] / 3;',
    '      d += "C" + (pts[i].x + h).toFixed(1) + "," + (pts[i].y + tang[i] * h).toFixed(1) + "," + (pts[i + 1].x - h).toFixed(1) + "," + (pts[i + 1].y - tang[i + 1] * h).toFixed(1) + "," + pts[i + 1].x.toFixed(1) + "," + pts[i + 1].y.toFixed(1);',
    '    }',
    '    return d;',
    '  }',
    '',
    '  function buildSparklineSvg(values, gradId) {',
    '    const arr = Array.isArray(values) && values.length ? values : [0, 0];',
    '    const w = 240, h = 34, padY = 4;',
    '    const maxV = Math.max.apply(null, [1].concat(arr));',
    '    const pts = arr.map(function (v, i) {',
    '      return { x: (i / Math.max(1, arr.length - 1)) * w, y: h - padY - ((Number(v) || 0) / maxV) * (h - padY * 2) };',
    '    });',
    '    const line = buildSmoothSvgPath(pts);',
    '    const area = line + "L" + w + "," + h + "L0," + h + "Z";',
    '    return \'<svg class="keel-spark" viewBox="0 0 \' + w + " " + h + \'" preserveAspectRatio="none" aria-hidden="true">\'',
    '      + \'<defs><linearGradient id="\' + gradId + \'" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--sn-viz-1)" stop-opacity="0.18"/><stop offset="100%" stop-color="var(--sn-viz-1)" stop-opacity="0"/></linearGradient></defs>\'',
    '      + \'<path d="\' + area + \'" fill="url(#\' + gradId + \')"/>\'',
    '      + \'<path d="\' + line + \'" fill="none" stroke="var(--sn-viz-1)" stroke-width="1.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>\'',
    '      + "</svg>";',
    '  }',
    '',
    '  /* —— 浮动短提示 —— */',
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
    '    tipEl.style.left = left + "px"; tipEl.style.top = top + "px";',
    '  }',
    '  function hideTip() { clearTimeout(tipTimer); if (tipEl) tipEl.classList.remove("sn-on"); }',
    '  document.addEventListener("pointerenter", function (e) {',
    '    const t = e.target && e.target.closest && e.target.closest("[data-tip]");',
    '    if (!t) return;',
    '    clearTimeout(tipTimer);',
    '    tipTimer = setTimeout(function () { showTip(t); }, t.dataset.tipFast ? 80 : 360);',
    '  }, true);',
    '  document.addEventListener("pointerleave", function (e) { if (e.target && e.target.closest && e.target.closest("[data-tip]")) hideTip(); }, true);',
    '  document.addEventListener("pointerdown", hideTip);',
    '',
    '  /* —— 自定义毛玻璃下拉全局闭合 —— */',
    '  function closeAllDropdowns(except) {',
    '    document.querySelectorAll(".keel-dd.is-open").forEach(function (dd) {',
    '      if (dd !== except) dd.classList.remove("is-open");',
    '    });',
    '  }',
    '  document.addEventListener("click", function (e) {',
    '    const btn = e.target && e.target.closest && e.target.closest(".keel-dd-btn");',
    '    if (btn) {',
    '      const dd = btn.closest(".keel-dd");',
    '      const wasOpen = dd.classList.contains("is-open");',
    '      closeAllDropdowns(dd);',
    '      closeDatePicker();',
    '      dd.classList.toggle("is-open", !wasOpen);',
    '      e.stopPropagation();',
    '      return;',
    '    }',
    '    if (!e.target || !e.target.closest || !e.target.closest(".keel-dd")) closeAllDropdowns(null);',
    '    if (dpOpen && (!e.target || !e.target.closest || (!e.target.closest("#keel-dp-panel") && !e.target.closest("[data-open-dp]")))) {',
    '      closeDatePicker();',
    '    }',
    '  });',
    '  document.addEventListener("keydown", function (e) {',
    '    if (e.key === "Escape") {',
    '      closeAllDropdowns(null);',
    '      if (dpOpen) closeDatePicker();',
    '    }',
    '  });',
    '',
    '  /* —— Satin 原生日期范围选择器（宽屏双月并排 + 窄栏清爽单月，支持 24 小时内与自定义起止区间） —— */',
    '  const dpEl = el("keel-dp-panel");',
    '  const DP_WK = ["一", "二", "三", "四", "五", "六", "日"];',
    '  const DP_PRESETS = [["24h", "24 小时内"], ["today", "今日"], ["7d", "近 7 天"], ["month", "本月"], ["30d", "近 30 天"], ["all", "全部"]];',
    '  let dpOpen = false;',
    '  let dpAnchor = null;',
    '  let dpMulti = false;',
    '  let dpView = null;',
    '  let dpMonthsMode = false;',
    '  let dpMvYear = new Date().getFullYear();',
    '  let dpDraftA = null;',
    '  let dpDraftB = null;',
    '  let dpHover = null;',
    '  let dpPresetKey = "";',
    '  let dpSettleTimer = null;',
    '',
    '  function dpToday() {',
    '    const n = new Date();',
    '    return new Date(n.getFullYear(), n.getMonth(), n.getDate());',
    '  }',
    '  function dpAddDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }',
    '  function dpSameDay(a, b) {',
    '    return Boolean(a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate());',
    '  }',
    '  function dpStartOfDayMs(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime(); }',
    '  function dpEndOfDayMs(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime(); }',
    '  function dpFmtShort(d) {',
    '    const t = dpToday();',
    '    return (d.getFullYear() !== t.getFullYear() ? (d.getFullYear() + "/") : "") + (d.getMonth() + 1) + "/" + d.getDate();',
    '  }',
    '  function dpFmtSlash(d) { return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate(); }',
    '  function dpFmtDayTime(ms) {',
    '    const d = new Date(ms);',
    '    const pad = function (n) { return String(n).padStart(2, "0"); };',
    '    return (d.getMonth() + 1) + "/" + d.getDate() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());',
    '  }',
    '  function dpPresetBounds(key) {',
    '    const t = dpToday();',
    '    if (key === "24h") return [dpAddDays(t, -1), t];',
    '    if (key === "today") return [t, t];',
    '    if (key === "7d") return [dpAddDays(t, -6), t];',
    '    if (key === "month") return [new Date(t.getFullYear(), t.getMonth(), 1), t];',
    '    if (key === "30d") return [dpAddDays(t, -29), t];',
    '    return [null, null];',
    '  }',
    '  function buildRangeQueryParams() {',
    '    let q = "range=" + encodeURIComponent(usageRange);',
    '    if (usageRange === "custom" && customFromMs && customToMs) {',
    '      q += "&from=" + encodeURIComponent(String(customFromMs)) + "&to=" + encodeURIComponent(String(customToMs));',
    '    }',
    '    return q;',
    '  }',
    '  function rangeButtonLabel() {',
    '    if (usageRange === "custom" && customFromMs && customToMs) {',
    '      const a = new Date(customFromMs), b = new Date(customToMs);',
    '      return dpSameDay(a, b) ? dpFmtShort(a) : (dpFmtShort(a) + " - " + dpFmtShort(b));',
    '    }',
    '    return RANGE_LABELS[usageRange] || "本月";',
    '  }',
    '  function formatFilterDateSpan(u) {',
    '    if (usageRange === "24h" && u && u.windowStartMs && u.windowEndMs) {',
    '      return dpFmtDayTime(u.windowStartMs) + " - " + dpFmtDayTime(u.windowEndMs);',
    '    }',
    '    if (usageRange === "custom" && customFromMs && customToMs) {',
    '      const a = new Date(customFromMs), b = new Date(customToMs);',
    '      return dpFmtSlash(a) + " - " + dpFmtSlash(b);',
    '    }',
    '    if (u && u.dateStart && u.dateEnd) return u.dateStart + " - " + u.dateEnd;',
    '    return "选择日期";',
    '  }',
    '  function dpMonthOf(offset) { return new Date(dpView.getFullYear(), dpView.getMonth() + offset, 1); }',
    '  function dpBuildGridHtml(first) {',
    '    const start = dpAddDays(first, -((first.getDay() + 6) % 7));',
    '    const html = [];',
    '    for (let i = 0; i < 42; i++) {',
    '      const d = dpAddDays(start, i);',
    '      html.push(\'<button type="button" class="sn-d" data-ts="\' + d.getTime() + \'" data-m="\' + first.getMonth() + \'"><span>\' + d.getDate() + "</span></button>");',
    '    }',
    '    return html.join("");',
    '  }',
    '  function dpBuildPanelDom() {',
    '    if (!dpEl) return;',
    '    dpEl.classList.toggle("is-multi", dpMulti);',
    '    const presetsHtml = \'<div class="sn-pk-presets">\' + DP_PRESETS.map(function (p) {',
    '      return \'<button type="button" data-dp-pre="\' + p[0] + \'" class="\' + (dpPresetKey === p[0] ? "sn-on" : "") + \'">\' + p[1] + "</button>";',
    '    }).join("") + "</div>";',
    '    const wkHtml = \'<div class="sn-cal-wk">\' + DP_WK.map(function (w) { return "<span>" + w + "</span>"; }).join("") + "</div>";',
    '    let calHtml = "";',
    '    if (dpMulti) {',
    '      const panes = [0, 1].map(function (k) {',
    '        const leftNav = k === 0 ? (\'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" data-dp-nav="-1" aria-label="上个月">\' + ICONS.chevronLeft + "</button>") : "<i></i>";',
    '        const rightNav = k === 1 ? (\'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" data-dp-nav="1" aria-label="下个月">\' + ICONS.chevronRight + "</button>") : "<i></i>";',
    '        return \'<div class="sn-cal-pane" data-pane="\' + k + \'">\'',
    '          + \'<div class="sn-cal-ph">\' + leftNav + \'<b class="sn-cal-t" data-cal-t="\' + k + \'"></b>\' + rightNav + "</div>"',
    '          + wkHtml',
    '          + \'<div class="sn-cal-vp"><div class="sn-cal-grid" data-cal-g="\' + k + \'" role="grid">\' + dpBuildGridHtml(dpMonthOf(k)) + "</div></div></div>";',
    '      }).join("");',
    '      calHtml = \'<div class="sn-cal sn-multi"><div class="sn-cal-body">\' + panes + "</div></div>";',
    '    } else {',
    '      calHtml = \'<div class="sn-cal">\'',
    '        + \'<div class="sn-cal-hd">\'',
    '        +   \'<button type="button" class="sn-cal-title" data-dp-mview="1" aria-label="切换月份"><b class="sn-cal-t" data-cal-t="0"></b>\' + ICONS.chevronDown + "</button>"',
    '        +   \'<span class="sn-grow"></span>\'',
    '        +   \'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" data-dp-nav="-1" aria-label="上个月">\' + ICONS.chevronLeft + "</button>"',
    '        +   \'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn" data-dp-nav="1" aria-label="下个月">\' + ICONS.chevronRight + "</button>"',
    '        + "</div>" + wkHtml',
    '        + \'<div class="sn-cal-vp"><div class="sn-cal-grid" data-cal-g="0" role="grid">\' + dpBuildGridHtml(dpMonthOf(0)) + \'</div><div class="sn-cal-mv"></div></div></div>\';',
    '    }',
    '    dpEl.innerHTML =',
    '      \'<div class="sn-pk-range">\' + presetsHtml + calHtml + "</div>"',
    '      + \'<div class="sn-pk-foot">\'',
    '      +   \'<button type="button" class="sn-btn sn-ghost sn-sm" data-dp-reset="1">重置</button>\'',
    '      +   \'<span class="sn-note" data-dp-note="1"></span>\'',
    '      +   \'<span class="sn-grow"></span>\'',
    '      +   \'<button type="button" class="sn-btn sn-primary sn-sm" data-dp-ok="1">确定</button>\'',
    '      + "</div>";',
    '    dpPaint();',
    '  }',
    '  function dpRenderMonthGrid() {',
    '    const mv = dpEl && dpEl.querySelector(".sn-cal-mv");',
    '    if (!mv) return;',
    '    const t = dpToday();',
    '    const items = [];',
    '    for (let m = 0; m < 12; m++) {',
    '      const future = dpMvYear > t.getFullYear() || (dpMvYear === t.getFullYear() && m > t.getMonth());',
    '      const cur = dpMvYear === dpView.getFullYear() && m === dpView.getMonth();',
    '      const nowM = dpMvYear === t.getFullYear() && m === t.getMonth();',
    '      items.push(\'<button type="button" data-dp-pickm="\' + m + \'" class="\' + (cur ? "sn-cur" : "") + (nowM ? " sn-now" : "") + \'"\' + (future ? " disabled" : "") + ">" + (m + 1) + "月</button>");',
    '    }',
    '    mv.innerHTML = items.join("");',
    '  }',
    '  function dpPaint() {',
    '    if (!dpEl) return;',
    '    const cal = dpEl.querySelector(".sn-cal");',
    '    if (!cal) return;',
    '    const today = dpToday();',
    '    const end = dpDraftB || dpHover;',
    '    const lo = dpDraftA && end ? (end < dpDraftA ? end : dpDraftA) : null;',
    '    const hi = dpDraftA && end ? (end < dpDraftA ? dpDraftA : end) : null;',
    '    const band = Boolean(lo && hi && !dpSameDay(lo, hi));',
    '    cal.classList.toggle("sn-pv", Boolean(dpDraftA && !dpDraftB));',
    '    cal.classList.toggle("sn-months", Boolean(!dpMulti && dpMonthsMode));',
    '    const monthsCnt = dpMulti ? 2 : 1;',
    '    for (let k = 0; k < monthsCnt; k++) {',
    '      const mFirst = dpMonthOf(k);',
    '      const titleEl = dpEl.querySelector(\'[data-cal-t="\' + k + \'"]\');',
    '      if (titleEl) {',
    '        titleEl.textContent = (!dpMulti && dpMonthsMode) ? (dpMvYear + "年") : (mFirst.getFullYear() + "年 " + (mFirst.getMonth() + 1) + "月");',
    '      }',
    '      const grid = dpEl.querySelector(\'[data-cal-g="\' + k + \'"]\');',
    '      if (!grid) continue;',
    '      const cells = grid.children;',
    '      for (let i = 0; i < cells.length; i++) {',
    '        const cell = cells[i];',
    '        const d = new Date(Number(cell.dataset.ts));',
    '        const out = d.getMonth() !== Number(cell.dataset.m);',
    '        const live = !(dpMulti && out);',
    '        const dis = d > today;',
    '        const on = live && !dis && (dpSameDay(d, dpDraftA) || dpSameDay(d, dpDraftB));',
    '        const hv = live && !dis && Boolean(dpDraftA && !dpDraftB && dpHover && dpSameDay(d, dpHover) && !dpSameDay(d, dpDraftA));',
    '        let cls = "sn-d";',
    '        if (out) cls += " sn-out";',
    '        if (dpSameDay(d, today)) cls += " sn-today";',
    '        if (dis) cls += " sn-dis";',
    '        if (on) cls += " sn-sel";',
    '        if (hv) cls += " sn-hv";',
    '        if (band && live && !dis) {',
    '          if (d > lo && d < hi) cls += " sn-in";',
    '          if (dpSameDay(d, lo)) cls += " sn-a";',
    '          if (dpSameDay(d, hi)) cls += " sn-b";',
    '        }',
    '        if (cell.className !== cls) cell.className = cls;',
    '        cell.setAttribute("aria-selected", String(on));',
    '      }',
    '    }',
    '    const nextBtn = dpEl.querySelector(\'[data-dp-nav="1"]\');',
    '    if (nextBtn) {',
    '      const rightMonth = dpMonthOf(monthsCnt - 1);',
    '      const atMax = (!dpMulti && dpMonthsMode)',
    '        ? (dpMvYear >= today.getFullYear())',
    '        : (rightMonth.getFullYear() > today.getFullYear() || (rightMonth.getFullYear() === today.getFullYear() && rightMonth.getMonth() >= today.getMonth()));',
    '      nextBtn.disabled = atMax;',
    '    }',
    '    dpEl.querySelectorAll("[data-dp-pre]").forEach(function (b) {',
    '      b.classList.toggle("sn-on", b.dataset.dpPre === dpPresetKey);',
    '    });',
    '    const noteEl = dpEl.querySelector("[data-dp-note]");',
    '    const okBtn = dpEl.querySelector("[data-dp-ok]");',
    '    const rstBtn = dpEl.querySelector("[data-dp-reset]");',
    '    if (noteEl) {',
    '      if (dpDraftA && dpDraftB) {',
    '        const days = Math.round((dpDraftB - dpDraftA) / 86400000) + 1;',
    '        noteEl.textContent = dpFmtShort(dpDraftA) + " – " + dpFmtShort(dpDraftB) + " · " + days + " 天";',
    '        noteEl.classList.remove("sn-pv");',
    '      } else if (dpDraftA && dpHover) {',
    '        const days = Math.round((hi - lo) / 86400000) + 1;',
    '        noteEl.textContent = dpFmtShort(lo) + " – " + dpFmtShort(hi) + " · " + days + " 天";',
    '        noteEl.classList.add("sn-pv");',
    '      } else if (dpDraftA) {',
    '        noteEl.textContent = "请选择结束日期";',
    '        noteEl.classList.add("sn-pv");',
    '      } else {',
    '        noteEl.textContent = dpPresetKey === "all" ? "全部历史数据" : "请选择起止日期";',
    '        noteEl.classList.add("sn-pv");',
    '      }',
    '    }',
    '    if (okBtn) okBtn.disabled = !(dpDraftA && dpDraftB);',
    '    if (rstBtn) rstBtn.disabled = !(dpDraftA || dpPresetKey);',
    '  }',
    '  function dpSettle() {',
    '    const cal = dpEl && dpEl.querySelector(".sn-cal");',
    '    if (!cal) return;',
    '    cal.classList.add("sn-settle");',
    '    clearTimeout(dpSettleTimer);',
    '    dpSettleTimer = setTimeout(function () { cal.classList.remove("sn-settle"); }, 160);',
    '  }',
    '  function dpPopCell(d) {',
    '    if (!dpEl || !d) return;',
    '    const cell = dpEl.querySelector(\'.sn-cal-grid .sn-d[data-ts="\' + d.getTime() + \'"]\');',
    '    if (!cell || cell.classList.contains("sn-out")) return;',
    '    cell.classList.remove("sn-d-pop");',
    '    void cell.offsetWidth;',
    '    cell.classList.add("sn-d-pop");',
    '  }',
    '  function dpSlideToView(nextView, dir) {',
    '    dpView = new Date(nextView.getFullYear(), nextView.getMonth(), 1);',
    '    const monthsCnt = dpMulti ? 2 : 1;',
    '    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;',
    '    for (let k = 0; k < monthsCnt; k++) {',
    '      const oldGrid = dpEl && dpEl.querySelector(\'[data-cal-g="\' + k + \'"]\');',
    '      if (!oldGrid) continue;',
    '      const newGrid = document.createElement("div");',
    '      newGrid.className = "sn-cal-grid";',
    '      newGrid.setAttribute("data-cal-g", String(k));',
    '      newGrid.setAttribute("role", "grid");',
    '      newGrid.innerHTML = dpBuildGridHtml(dpMonthOf(k));',
    '      oldGrid.removeAttribute("data-cal-g");',
    '      oldGrid.after(newGrid);',
    '      if (reduced || !dir || typeof oldGrid.animate !== "function") {',
    '        oldGrid.remove();',
    '      } else {',
    '        const dx = 22 * dir;',
    '        oldGrid.style.pointerEvents = "none";',
    '        oldGrid.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(" + (-dx) + "px)", opacity: 0 }], { duration: 150, easing: "ease-in", fill: "forwards" }).onfinish = function () { oldGrid.remove(); };',
    '        newGrid.animate([{ transform: "translateX(" + dx + "px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "cubic-bezier(.22,1,.36,1)" });',
    '      }',
    '    }',
    '    dpPaint();',
    '  }',
    '  function placeDatePicker() {',
    '    if (!dpEl || !dpOpen || !dpAnchor) return;',
    '    const r = dpAnchor.getBoundingClientRect();',
    '    const pw = dpEl.offsetWidth || (dpMulti ? 656 : 276);',
    '    const ph = dpEl.offsetHeight || 340;',
    '    const vw = window.innerWidth, vh = window.innerHeight;',
    '    let left = Math.max(10, Math.min(vw - pw - 10, r.left));',
    '    let top = r.bottom + 6;',
    '    let up = false;',
    '    if (top + ph > vh - 10 && r.top - ph - 6 >= 54) {',
    '      top = r.top - ph - 6;',
    '      up = true;',
    '    } else if (top + ph > vh - 10) {',
    '      top = Math.max(54, vh - ph - 10);',
    '    }',
    '    dpEl.classList.toggle("is-up", up);',
    '    dpEl.style.left = Math.round(left) + "px";',
    '    dpEl.style.top = Math.round(top) + "px";',
    '  }',
    '  function closeDatePicker() {',
    '    if (!dpEl || !dpOpen) return;',
    '    dpOpen = false;',
    '    dpAnchor = null;',
    '    dpEl.classList.remove("is-open");',
    '    dpEl.setAttribute("aria-hidden", "true");',
    '    document.querySelectorAll(".keel-date-btn.is-active").forEach(function (b) { b.classList.remove("is-active"); });',
    '  }',
    '  function openDatePicker(anchor) {',
    '    if (!dpEl || !anchor) return;',
    '    if (dpOpen && dpAnchor === anchor) { closeDatePicker(); return; }',
    '    closeAllDropdowns(null);',
    '    hideTip(); hideChartTip();',
    '    dpAnchor = anchor;',
    '    dpMulti = window.innerWidth >= 680;',
    '    dpMonthsMode = false;',
    '    dpHover = null;',
    '    const today = dpToday();',
    '    if (usageRange === "custom" && customFromMs && customToMs) {',
    '      const a = new Date(customFromMs), b = new Date(customToMs);',
    '      dpDraftA = new Date(a.getFullYear(), a.getMonth(), a.getDate());',
    '      dpDraftB = new Date(b.getFullYear(), b.getMonth(), b.getDate());',
    '      dpPresetKey = "";',
    '    } else {',
    '      const pair = dpPresetBounds(usageRange);',
    '      dpDraftA = pair[0]; dpDraftB = pair[1];',
    '      dpPresetKey = usageRange;',
    '    }',
    '    const ref = dpDraftB || today;',
    '    dpView = dpMulti ? new Date(ref.getFullYear(), ref.getMonth() - 1, 1) : new Date(ref.getFullYear(), ref.getMonth(), 1);',
    '    dpMvYear = dpView.getFullYear();',
    '    dpBuildPanelDom();',
    '    dpOpen = true;',
    '    dpEl.setAttribute("aria-hidden", "false");',
    '    document.querySelectorAll(".keel-date-btn.is-active").forEach(function (b) { b.classList.remove("is-active"); });',
    '    if (anchor.classList && anchor.classList.contains("keel-date-btn")) anchor.classList.add("is-active");',
    '    placeDatePicker();',
    '    requestAnimationFrame(function () { if (dpOpen) dpEl.classList.add("is-open"); });',
    '  }',
    '  if (dpEl) {',
    '    dpEl.addEventListener("click", function (e) {',
    '      e.stopPropagation();',
    '      const pre = e.target && e.target.closest && e.target.closest("[data-dp-pre]");',
    '      if (pre) {',
    '        const key = pre.dataset.dpPre;',
    '        const pair = dpPresetBounds(key);',
    '        dpPresetKey = key; dpDraftA = pair[0]; dpDraftB = pair[1]; dpHover = null; dpMonthsMode = false;',
    '        dpSettle();',
    '        if (pair[1]) {',
    '          const targetV = dpMulti ? new Date(pair[1].getFullYear(), pair[1].getMonth() - 1, 1) : new Date(pair[1].getFullYear(), pair[1].getMonth(), 1);',
    '          if (targetV.getTime() !== dpView.getTime()) dpSlideToView(targetV, targetV < dpView ? -1 : 1);',
    '          else dpPaint();',
    '        } else {',
    '          dpPaint();',
    '        }',
    '        usageRange = key; customFromMs = null; customToMs = null; reqPage = 1; openReqIds.clear(); animateReqBody = true;',
    '        setTimeout(function () {',
    '          closeDatePicker();',
    '          void loadTabExtras(activeTab).then(renderActivePane);',
    '        }, 120);',
    '        return;',
    '      }',
    '      const nav = e.target && e.target.closest && e.target.closest("[data-dp-nav]");',
    '      if (nav && !nav.disabled) {',
    '        const step = Number(nav.dataset.dpNav) || 0;',
    '        if (!dpMulti && dpMonthsMode) {',
    '          dpMvYear += step; dpRenderMonthGrid(); dpPaint();',
    '        } else {',
    '          dpSlideToView(dpMonthOf(step), step);',
    '        }',
    '        return;',
    '      }',
    '      if (e.target && e.target.closest && e.target.closest("[data-dp-mview]")) {',
    '        dpMonthsMode = !dpMonthsMode;',
    '        dpMvYear = dpView.getFullYear();',
    '        if (dpMonthsMode) dpRenderMonthGrid();',
    '        dpPaint();',
    '        return;',
    '      }',
    '      const pm = e.target && e.target.closest && e.target.closest("[data-dp-pickm]");',
    '      if (pm && !pm.disabled) {',
    '        const to = new Date(dpMvYear, Number(pm.dataset.dpPickm), 1);',
    '        const dir = to.getTime() === dpView.getTime() ? 0 : (to < dpView ? -1 : 1);',
    '        dpMonthsMode = false;',
    '        if (dir) dpSlideToView(to, dir); else dpPaint();',
    '        return;',
    '      }',
    '      const cell = e.target && e.target.closest && e.target.closest(".sn-cal-grid .sn-d");',
    '      if (cell && !cell.classList.contains("sn-dis") && !(dpMulti && cell.classList.contains("sn-out"))) {',
    '        const picked = new Date(Number(cell.dataset.ts));',
    '        dpPresetKey = "";',
    '        if (!dpDraftA || dpDraftB) { dpDraftA = picked; dpDraftB = null; dpHover = null; }',
    '        else if (picked < dpDraftA) { dpDraftB = dpDraftA; dpDraftA = picked; dpHover = null; dpSettle(); }',
    '        else { dpDraftB = picked; dpHover = null; dpSettle(); }',
    '        dpPaint();',
    '        dpPopCell(picked);',
    '        return;',
    '      }',
    '      if (e.target && e.target.closest && e.target.closest("[data-dp-reset]")) {',
    '        dpSettle(); dpDraftA = null; dpDraftB = null; dpHover = null; dpPresetKey = "";',
    '        dpPaint();',
    '        return;',
    '      }',
    '      if (e.target && e.target.closest && e.target.closest("[data-dp-ok]")) {',
    '        if (!(dpDraftA && dpDraftB)) return;',
    '        usageRange = "custom";',
    '        customFromMs = dpStartOfDayMs(dpDraftA);',
    '        customToMs = dpEndOfDayMs(dpDraftB);',
    '        reqPage = 1; openReqIds.clear(); animateReqBody = true;',
    '        closeDatePicker();',
    '        void loadTabExtras(activeTab).then(renderActivePane);',
    '      }',
    '    });',
    '    dpEl.addEventListener("pointerover", function (e) {',
    '      if (!dpDraftA || dpDraftB) return;',
    '      const cell = e.target && e.target.closest && e.target.closest(".sn-cal-grid .sn-d");',
    '      if (!cell || cell.classList.contains("sn-dis") || (dpMulti && cell.classList.contains("sn-out"))) return;',
    '      const nd = new Date(Number(cell.dataset.ts));',
    '      if (!dpSameDay(nd, dpHover)) { dpHover = nd; dpPaint(); }',
    '    });',
    '    dpEl.addEventListener("pointerleave", function () {',
    '      if (dpDraftA && !dpDraftB && dpHover) { dpHover = null; dpPaint(); }',
    '    });',
    '  }',
    '',
    '  /* —— Satin 三态按钮与软红二次确认 —— */',
    '  function triggerShake(btn) {',
    '    if (!btn) return;',
    '    btn.classList.remove("mg-shake"); void btn.offsetWidth; btn.classList.add("mg-shake");',
    '    setTimeout(function () { btn.classList.remove("mg-shake"); }, 380);',
    '  }',
    '  async function runButtonAction(btn, fn) {',
    '    if (!btn || btn.classList.contains("sn-busy")) return;',
    '    const okTxt = btn.querySelector(".mg-ok-txt");',
    '    const defaultOk = okTxt ? (okTxt.dataset.default || okTxt.textContent) : "";',
    '    if (okTxt && !okTxt.dataset.default) okTxt.dataset.default = defaultOk;',
    '    btn.classList.remove("sn-ok", "mg-shake"); btn.classList.add("sn-busy");',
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
    '      btn.classList.remove("sn-busy"); triggerShake(btn);',
    '    }',
    '  }',
    '  function bindConfirmAction(btn, idleLabel, confirmLabel, onConfirm) {',
    '    let timer = null;',
    '    btn.onclick = async function () {',
    '      if (btn.dataset.armed !== "1") {',
    '        btn.dataset.armed = "1"; btn.classList.remove("sn-soft"); btn.classList.add("sn-danger-soft");',
    '        btn.querySelector(".sn-txt").textContent = confirmLabel;',
    '        clearTimeout(timer);',
    '        timer = setTimeout(function () {',
    '          btn.dataset.armed = "0"; btn.classList.remove("sn-danger-soft"); btn.classList.add("sn-soft");',
    '          btn.querySelector(".sn-txt").textContent = idleLabel;',
    '        }, 3000);',
    '        return;',
    '      }',
    '      clearTimeout(timer); btn.dataset.armed = "0";',
    '      btn.classList.remove("sn-danger-soft"); btn.classList.add("sn-soft");',
    '      btn.querySelector(".sn-txt").textContent = idleLabel;',
    '      await runButtonAction(btn, onConfirm);',
    '    };',
    '  }',
    '',
    '  /* —— 全局顶层视口防撞图表浮窗（position: fixed，永不被卡片/溢出容器/顶栏裁切遮挡） —— */',
    '  function showChartTip(html, anchorRect, opts) {',
    '    const pop = el("keel-ch-tip");',
    '    if (!pop || !anchorRect) return;',
    '    pop.innerHTML = html;',
    '    pop.classList.add("is-on");',
    '    const popW = pop.offsetWidth || 156;',
    '    const popH = pop.offsetHeight || 66;',
    '    const vw = window.innerWidth || 800;',
    '    const vh = window.innerHeight || 600;',
    '    const headH = (el("mg-head") && el("mg-head").offsetHeight) || 54;',
    '    const pad = 10;',
    '    let x = 0, y = 0;',
    '    if (opts && opts.side) {',
    '      x = (anchorRect.right + popW + 14 <= vw - pad) ? (anchorRect.right + 12) : Math.max(pad, anchorRect.left - popW - 12);',
    '      y = Math.max(headH + 6, Math.min(vh - popH - pad, anchorRect.top + (anchorRect.height - popH) / 2));',
    '    } else {',
    '      const cx = anchorRect.left + anchorRect.width / 2;',
    '      x = Math.max(pad, Math.min(vw - popW - pad, cx - popW / 2));',
    '      const aboveY = anchorRect.top - popH - 10;',
    '      y = aboveY >= headH + 6 ? aboveY : Math.min(vh - popH - pad, anchorRect.bottom + 10);',
    '    }',
    '    pop.style.transform = "translate3d(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px, 0)";',
    '  }',
    '  function hideChartTip() {',
    '    const pop = el("keel-ch-tip");',
    '    if (pop) pop.classList.remove("is-on");',
    '  }',
    '',
    '  /* —— 不等宽自适应精确弹簧滑块同步（支持跨重绘记忆起止坐标） —— */',
    '  function syncSegThumb(segEl, noAnim) {',
    '    if (!segEl) return;',
    '    const thumb = segEl.querySelector(".sn-thumb");',
    '    const active = segEl.querySelector("button[aria-selected=\\"true\\"]") || segEl.querySelector("button");',
    '    if (!thumb || !active) return;',
    '    const x = active.offsetLeft;',
    '    const w = active.offsetWidth;',
    '    if (w <= 0) return;',
    '    if (noAnim) thumb.style.transition = "none";',
    '    thumb.style.width = w + "px";',
    '    thumb.style.transform = "translateX(" + x + "px)";',
    '    thumb.classList.add("is-ready");',
    '    if (noAnim) { void thumb.offsetWidth; thumb.style.transition = ""; }',
    '  }',
    '  function syncTrackThumb(containerEl, thumbSel, activeSel, memKey, forceImmediate) {',
    '    if (!containerEl) return;',
    '    const thumb = containerEl.querySelector(thumbSel);',
    '    const active = containerEl.querySelector(activeSel);',
    '    if (!thumb || !active) return;',
    '    const nx = active.offsetLeft;',
    '    const nw = active.offsetWidth;',
    '    if (nw <= 0) return;',
    '    const prev = memKey ? thumbMem[memKey] : null;',
    '    // 已滑向或正处于目标坐标时，避免 forceImmediate 切断正在播放的弹簧滑移动画',
    '    if (forceImmediate && prev && Math.abs(prev.x - nx) <= 0.5 && Math.abs(prev.w - nw) <= 0.5) return;',
    '    if (!forceImmediate && prev && (Math.abs(prev.x - nx) > 0.5 || Math.abs(prev.w - nw) > 0.5)) {',
    '      thumb.style.transition = "none";',
    '      thumb.style.width = prev.w + "px";',
    '      thumb.style.transform = "translateX(" + prev.x + "px)";',
    '      void thumb.offsetWidth;',
    '      thumb.style.transition = "";',
    '      requestAnimationFrame(function () {',
    '        thumb.style.width = nw + "px";',
    '        thumb.style.transform = "translateX(" + nx + "px)";',
    '      });',
    '    } else {',
    '      if (forceImmediate || !prev) thumb.style.transition = "none";',
    '      thumb.style.width = nw + "px";',
    '      thumb.style.transform = "translateX(" + nx + "px)";',
    '      thumb.classList.add("is-ready");',
    '      if (forceImmediate || !prev) { void thumb.offsetWidth; thumb.style.transition = ""; }',
    '    }',
    '    thumb.classList.add("is-ready");',
    '    if (memKey) thumbMem[memKey] = { x: nx, w: nw };',
    '  }',
    '',
    '  function switchTab(next, highlightPart, syncUrl) {',
    '    if (["usage", "requests", "quota", "monitor", "processes"].indexOf(next) === -1) next = "usage";',
    '    activeTab = next;',
    '    closeAllDropdowns(null);',
    '    hideChartTip();',
    '    if (syncUrl !== false && window.history && history.replaceState) {',
    '      try {',
    '        const u = new URL(location.href);',
    '        u.searchParams.set("tab", next);',
    '        history.replaceState(null, "", u.pathname + u.search);',
    '      } catch (_e) {}',
    '    }',
    '    const navSeg = el("nav-seg");',
    '    if (navSeg) {',
    '      navSeg.querySelectorAll("button[data-tab]").forEach(function (b) {',
    '        b.setAttribute("aria-selected", String(b.dataset.tab === next));',
    '      });',
    '      syncSegThumb(navSeg);',
    '    }',
    '    ["monitor", "processes", "usage", "quota", "requests"].forEach(function (name) {',
    '      const pane = el("pane-" + name);',
    '      if (!pane) return;',
    '      pane.hidden = name !== next;',
    '      if (name === next) { pane.classList.remove("is-entering"); void pane.offsetWidth; pane.classList.add("is-entering"); }',
    '    });',
    '    const scroller = el("mg-body");',
    '    if (scroller) {',
    '      scroller.classList.toggle("is-table-view", next === "requests");',
    '      scroller.scrollTop = 0;',
    '    }',
    '    updateHeaderScrollState();',
    '    if (next === "processes" && highlightPart) {',
    '      const targetSc = highlightPart === "task" ? "sessions" : "system";',
    '      if (procScope !== targetSc) {',
    '        procScope = targetSc;',
    '        const pSeg = el("proc-scope-seg");',
    '        if (pSeg) {',
    '          pSeg.querySelectorAll("button[data-proc-sc]").forEach(function (b) {',
    '            b.setAttribute("aria-selected", String(b.dataset.procSc === procScope));',
    '          });',
    '        }',
    '      }',
    '    }',
    '    void loadTabExtras(next).then(function () {',
    '      renderActivePane();',
    '      if (highlightPart && next === "processes") {',
    '        requestAnimationFrame(function () {',
    '          const target = document.querySelector("#pane-processes [data-part=\\"" + highlightPart + "\\"]");',
    '          if (target) {',
    '            target.scrollIntoView({ behavior: "smooth", block: "center" });',
    '            target.classList.remove("is-flash"); void target.offsetWidth; target.classList.add("is-flash");',
    '          }',
    '        });',
    '      }',
    '    });',
    '  }',
    '',
    '  /* —— 监控页平滑面积趋势图（HTML 独立 Y 轴刻度，彻底杜绝 SVG 文本拉伸变形） —— */',
    '  function renderTrendChart(history) {',
    '    const box = el("chart-box");',
    '    const yCol = el("chart-axis-y");',
    '    const readout = el("chart-readout");',
    '    const axisX = el("chart-axis-x");',
    '    if (!box) return;',
    '    if (!Array.isArray(history) || history.length < 2) {',
    '      if (readout) readout.textContent = "采集中";',
    '      if (yCol) yCol.innerHTML = "";',
    '      if (axisX) axisX.innerHTML = "";',
    '      box.innerHTML = \'<div class="mg-empty" style="padding:16px 0;">\' + ICONS.emptyActivity + "<span>累计 2 次采样后自动绘制平滑趋势</span></div>";',
    '      return;',
    '    }',
    '    const w = 320, h = 104, padT = 8, padB = 6;',
    '    const ph = h - padT - padB;',
    '    const mems = history.map(function (p) { return Number(p.ls_mem_mb) || 0; });',
    '    const fds = history.map(function (p) { return Number(p.ls_fds) || 0; });',
    '    const rawMaxMem = Math.max.apply(null, mems);',
    '    const rawMinMem = Math.min.apply(null, mems);',
    '    const memPad = Math.max(128, (rawMaxMem - rawMinMem) * 0.25);',
    '    const topMem = Math.ceil((rawMaxMem + memPad) / 128) * 128;',
    '    const baseMem = Math.max(0, Math.floor((rawMinMem - memPad * 0.8) / 128) * 128);',
    '    const spanMem = Math.max(256, topMem - baseMem);',
    '    const rawMaxFd = Math.max.apply(null, [200].concat(fds));',
    '    const rawMinFd = Math.min.apply(null, fds);',
    '    const spanFd = Math.max(300, (rawMaxFd - rawMinFd) * 1.45);',
    '    const baseFd = Math.max(0, rawMaxFd - spanFd * 0.92);',
    '',
    '    const pts = history.map(function (p, i) {',
    '      const x = (i / Math.max(1, history.length - 1)) * w;',
    '      const yMem = padT + ph - ((mems[i] - baseMem) / spanMem) * ph;',
    '      const yFd = padT + ph - Math.max(0.05, Math.min(0.95, (fds[i] - baseFd) / spanFd)) * ph;',
    '      return { x: x, y: yMem, yFd: yFd, mem: mems[i], fd: fds[i], ts: p.ts };',
    '    });',
    '    const memPath = buildSmoothSvgPath(pts);',
    '    const fdPath = buildSmoothSvgPath(pts.map(function (p) { return { x: p.x, y: p.yFd }; }));',
    '    const last = pts[pts.length - 1], first = pts[0];',
    '    const areaPath = memPath + "L" + last.x.toFixed(1) + "," + (padT + ph).toFixed(1) + "L" + first.x.toFixed(1) + "," + (padT + ph).toFixed(1) + "Z";',
    '',
    '    if (readout) readout.textContent = "峰值 " + fmtMb(rawMaxMem) + " · " + fmtInt(rawMaxFd) + NBSP + "文件";',
    '    if (yCol) yCol.innerHTML = "<span>" + fmtMb(baseMem + spanMem) + "</span><span>" + fmtMb(baseMem + spanMem / 2) + "</span><span>" + fmtMb(baseMem) + "</span>";',
    '    if (axisX) {',
    '      const midPt = history[Math.floor((history.length - 1) / 2)];',
    '      axisX.innerHTML = "<span>" + fmtTimeSec(history[0].ts) + "</span><span>" + fmtTimeSec(midPt.ts) + "</span><span>" + fmtTimeSec(history[history.length - 1].ts) + "</span>";',
    '    }',
    '',
    '    box.innerHTML =',
    '      \'<svg id="trend-svg" viewBox="0 0 \' + w + " " + h + \'" preserveAspectRatio="none">\'',
    '      + \'<defs><linearGradient id="keel-area-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--sn-viz-1)" stop-opacity="0.18"/><stop offset="100%" stop-color="var(--sn-viz-1)" stop-opacity="0"/></linearGradient></defs>\'',
    '      + \'<line x1="0" y1="\' + padT + \'" x2="\' + w + \'" y2="\' + padT + \'" stroke="var(--sn-line)" stroke-width="1" stroke-dasharray="2.5 3" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<line x1="0" y1="\' + (padT + ph / 2) + \'" x2="\' + w + \'" y2="\' + (padT + ph / 2) + \'" stroke="var(--sn-line)" stroke-width="1" stroke-dasharray="2.5 3" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<line x1="0" y1="\' + (padT + ph) + \'" x2="\' + w + \'" y2="\' + (padT + ph) + \'" stroke="var(--sn-line)" stroke-width="1" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<path d="\' + areaPath + \'" fill="url(#keel-area-grad)"/>\'',
    '      + \'<path d="\' + fdPath + \'" fill="none" stroke="var(--sn-viz-3)" stroke-width="1.35" stroke-dasharray="3 3" stroke-linecap="round" opacity=".8" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<path d="\' + memPath + \'" fill="none" stroke="var(--sn-viz-1)" stroke-width="1.85" stroke-linecap="round" vector-effect="non-scaling-stroke"/>\'',
    '      + \'<line id="chart-guide" x1="\' + last.x.toFixed(1) + \'" y1="\' + padT + \'" x2="\' + last.x.toFixed(1) + \'" y2="\' + (padT + ph) + \'" stroke="var(--sn-accent-line)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/>\'',
    '      + "</svg><span id=\\"dot-mem\\" class=\\"keel-chart-dot is-mem\\"></span><span id=\\"dot-fd\\" class=\\"keel-chart-dot is-fd\\"></span>";',
    '',
    '    const svg = el("trend-svg"), guide = el("chart-guide"), dotMem = el("dot-mem"), dotFd = el("dot-fd");',
    '    svg.addEventListener("pointermove", function (e) {',
    '      const rect = svg.getBoundingClientRect();',
    '      const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));',
    '      const pt = pts[Math.round(rel * (pts.length - 1))];',
    '      guide.setAttribute("x1", pt.x.toFixed(1)); guide.setAttribute("x2", pt.x.toFixed(1)); guide.setAttribute("opacity", "1");',
    '      const pxX = (pt.x / w) * rect.width;',
    '      const pxY = (pt.y / h) * rect.height;',
    '      dotMem.style.left = pxX.toFixed(1) + "px"; dotMem.style.top = pxY.toFixed(1) + "px"; dotMem.classList.add("is-on");',
    '      dotFd.style.left = pxX.toFixed(1) + "px"; dotFd.style.top = ((pt.yFd / h) * rect.height).toFixed(1) + "px"; dotFd.classList.add("is-on");',
    '      const html =',
    '        \'<div class="sn-ch-tip-hd">\' + fmtTimeSec(pt.ts) + "</div>"',
    '        + \'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name"><span class="sn-ch-tip-dot" style="background:var(--sn-viz-1)"></span>核心引擎</span><span class="sn-ch-tip-val">\' + fmtMb(pt.mem) + "</span></div>"',
    '        + \'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name"><span class="sn-ch-tip-dot" style="background:var(--sn-viz-3)"></span>打开文件</span><span class="sn-ch-tip-val">\' + fmtInt(pt.fd) + "</span></div>";',
    '      showChartTip(html, { left: rect.left + pxX, right: rect.left + pxX, top: rect.top + pxY, bottom: rect.top + pxY, width: 0, height: 0 }, { side: true });',
    '    });',
    '    svg.addEventListener("pointerleave", function () {',
    '      guide.setAttribute("opacity", "0"); dotMem.classList.remove("is-on"); dotFd.classList.remove("is-on"); hideChartTip();',
    '    });',
    '  }',
    '',
    '  /* —— 页签 1：监控 —— */',
    '  function renderMonitor() {',
    '    const s = cached.memory;',
    '    const tabDot = el("tab-alert-dot");',
    '    if (tabDot) {',
    '      const st = (s && s.status) || "HEALTHY";',
    '      const nextHidden = !(st === "WARN" || st === "CRITICAL");',
    '      const changed = tabDot.hidden !== nextHidden;',
    '      tabDot.dataset.status = st;',
    '      tabDot.hidden = nextHidden;',
    '      if (changed) requestAnimationFrame(function () { syncSegThumb(el("nav-seg"), true); });',
    '    }',
    '    if (!s) return;',
    '',
    '    const alertCard = el("alert-card");',
    '    const rawDetails = Array.isArray(s.alert_details) && s.alert_details.length',
    '      ? s.alert_details',
    '      : (s.criticals || []).map(function (t) { return { level: "critical", title: t, detail: "", actionLabel: "去进程页", actionTarget: "processes" }; })',
    '          .concat((s.warnings || []).map(function (t) { return { level: "warn", title: t, detail: "", actionLabel: "去进程页", actionTarget: "processes" }; }));',
    '    if (alertCard) {',
    '      if (rawDetails.length) {',
    '        alertCard.hidden = false;',
    '        alertCard.dataset.level = rawDetails.some(function (a) { return a.level === "critical"; }) ? "CRITICAL" : "WARN";',
    '        alertCard.classList.toggle("is-open", alertExpanded);',
    '        const toggleBtn = el("alert-toggle");',
    '        if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(alertExpanded));',
    '        el("alert-text").textContent = alertExpanded ? ("运行提醒（共 " + rawDetails.length + " 项）") : rawDetails[0].title;',
    '        el("alert-more").textContent = alertExpanded ? "收起" : (rawDetails.length > 1 ? ("共 " + rawDetails.length + " 项") : "详情");',
    '        const listEl = el("alert-list");',
    '        if (listEl) {',
    '          const sig = JSON.stringify(rawDetails);',
    '          if (sig !== lastAlertSig) {',
    '            lastAlertSig = sig;',
    '            listEl.innerHTML = rawDetails.map(function (item) {',
    '              const actType = item.actionType || (String(item.actionTarget || "").indexOf("settings") === 0 ? "settings" : (item.actionTarget === "maintain" ? "maintain" : "tab"));',
    '              const act = item.actionLabel',
    '                ? \'<button type="button" class="sn-btn sn-soft sn-sm mg-alert-act" data-alert-type="\' + esc(actType) + \'" data-alert-target="\' + esc(item.actionTarget || "processes") + \'" data-alert-part="\' + esc(item.actionPart || "sc") + \'" data-alert-cat="\' + esc(item.actionCat || "") + \'" data-alert-pid="\' + esc(item.actionPid || "") + \'"><span class="sn-txt">\' + esc(item.actionLabel) + \'</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + \'<span class="mg-ok-txt">已完成</span></span></button>\'',
    '                : "";',
    '              return \'<div class="mg-alert-item" data-level="\' + (item.level === "critical" ? "CRITICAL" : "WARN") + \'">\'',
    '                + \'<div class="mg-alert-item-body"><div class="mg-alert-item-t">\' + esc(item.title) + "</div>"',
    '                + (item.detail ? \'<div class="mg-alert-item-d">\' + esc(item.detail) + "</div>" : "")',
    '                + "</div>" + act + "</div>";',
    '            }).join("");',
    '          }',
    '        }',
    '      } else {',
    '        alertCard.hidden = true;',
    '        alertExpanded = false;',
    '        lastAlertSig = "";',
    '      }',
    '    }',
    '',
    '    const ls = s.language_server;',
    '    const lsMb = Number((ls && ls.mem_mb) || 0);',
    '    const renMb = Number((s.renderers && s.renderers.total_mb) || 0);',
    '    const gpuMb = Number(s.gpu_mb || 0) + Number(s.ag_main_mb || 0);',
    '    const scMb = (s.sidecars || []).reduce(function (sum, x) { return sum + (Number(x.mem_mb) || 0); }, 0);',
    '    const taskInfo = s.session_tasks || { count: 0, total_mb: 0, items: [] };',
    '    const taskMb = Number(taskInfo.total_mb || 0);',
    '    const procCount = (ls ? 1 : 0) + 2 + (s.sidecars ? s.sidecars.length : 0);',
    '',
    '    const splitTotal = fmtMbSplit(s.ag_total_mb);',
    '    animateValue(el("hero-total-num"), "total", s.ag_total_mb, function (v) { return fmtMbSplit(v).num; });',
    '    el("hero-total-unit").textContent = splitTotal.unit;',
    '    el("hero-swap").textContent = "虚拟内存 " + fmtMb(s.swap && s.swap.used_mb) + " / " + fmtMb(s.swap && s.swap.total_mb);',
    '    el("hero-active").textContent = taskMb >= 20 ? ("含派生任务 " + fmtMb(taskMb)) : (procCount + NBSP + "项服务运行中");',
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
    '        el("leg-task-name").textContent = nT > 0 ? ("派生任务 (" + nT + ")") : "派生任务";',
    '        el("leg-task").textContent = fmtMb(taskMb);',
    '      }',
    '    }',
    '',
    '    const slope = s.growth_mb_per_hour;',
    '    const slopeN = (slope === null || slope === undefined) ? null : Math.round(Number(slope));',
    '    const slopeTxt = slopeN === null || !Number.isFinite(slopeN) ? "采集中" : (Math.abs(slopeN) < 10 ? "走势平稳" : ((slopeN > 0 ? "+" : "") + slopeN + NBSP + "MB/时"));',
    '    const slopeEl = el("m-ls-val");',
    '    if (slopeEl) {',
    '      slopeEl.textContent = ls ? slopeTxt : "未运行";',
    '      slopeEl.className = "mg-metric-val" + (slopeN !== null && slopeN >= 300 ? " tone-warn" : (slopeN !== null && Math.abs(slopeN) < 10 ? " tone-ok" : ""));',
    '    }',
    '    el("m-ls-sub").textContent = ls ? fmtUptime(ls.etime) : "未检测到核心进程";',
    '    const limBtn = el("m-ls-limit");',
    '    if (limBtn) {',
    '      if (ls && ls.has_gomemlimit) { limBtn.className = "sn-item mg-limit-link tone-ok"; limBtn.textContent = "上限 " + fmtLimitGb(ls.gomemlimit_value) + " ›"; }',
    '      else { limBtn.className = "sn-item mg-limit-link tone-warn"; limBtn.textContent = "配置限额 ›"; }',
    '    }',
    '',
    '    const totalFds = Number((ls && ls.total_fds) || 0);',
    '    const fdRatio = Math.max(0.02, Math.min(1, totalFds / FD_SOFT_LIMIT));',
    '    const fdBar = el("m-fd-bar");',
    '    fdBar.style.transform = "scaleX(" + fdRatio.toFixed(4) + ")";',
    '    fdBar.dataset.tone = fdRatio >= 0.75 ? "crit" : (fdRatio >= 0.5 ? "warn" : "");',
    '    if (ls) animateValue(el("m-fd-val"), "fds", totalFds, function (v) { return fmtInt(Math.round(v)) + " / " + fmtInt(FD_SOFT_LIMIT); });',
    '    else el("m-fd-val").textContent = "--";',
    '    el("m-fd-sub").textContent = ls ? ("会话 " + (ls.brain_fds || 0) + " · 记录库 " + (ls.conv_db_fds || 0)) : "--";',
    '    const closedN = Number((ls && ls.closed_sockets) || 0);',
    '    const clEl = el("m-fd-closed");',
    '    if (closedN > 0) { clEl.textContent = "滞留连接 " + closedN; clEl.className = "mg-metric-sub-right " + (closedN >= 50 ? "tone-crit" : "tone-warn"); }',
    '    else { clEl.textContent = "无连接滞留"; clEl.className = "mg-metric-sub-right"; }',
    '',
    '    const loadedMods = Object.values(cached.moduleStats || {}).filter(function (x) { return x.loaded; }).length;',
    '    const selfEl = el("m-self-val");',
    '    if (selfEl) {',
    '      selfEl.textContent = fmtMb(s.self_mem_mb);',
    '      selfEl.className = "mg-metric-val " + (Number(s.self_mem_mb || 0) >= 120 ? "tone-warn" : "tone-ok");',
    '    }',
    '    el("m-rpc-sub").textContent = "后台刷新 " + (s.rpc_listconv_rpm || 0) + " 次/分 · " + loadedMods + " 引擎已加载";',
    '    renderTrendChart(cached.history);',
    '  }',
    '',
    '  /* —— 页签 2：进程（纯净裸线性图标，零 AI 方框底色与边框） —— */',
    '  function buildProcRow(opts) {',
    '    const r = document.createElement("div");',
    '    r.className = "mg-proc-row" + (opts.compact3 ? " is-core" : "") + (opts.warn ? " is-warn" : "");',
    '    if (opts.part) r.dataset.part = opts.part;',
    '    const ratio = Math.max(0.05, Math.min(1, Number(opts.ratio || 0)));',
    '    const barColor = opts.barColor ? ("background:" + opts.barColor + ";") : "";',
    '    const rightHtml = opts.compact3 ? "" : \'<div class="mg-row-act"></div>\';',
    '    r.innerHTML =',
    '      \'<span class="mg-ic-naked\' + (opts.warn ? " tone-warn" : "") + \'">\' + (ICONS[opts.icon] || ICONS.plug) + "</span>"',
    '      + \'<div class="mg-row-main"><div class="mg-row-title-line"><span class="mg-row-title"></span>\' + (opts.tag ? \'<span class="mg-row-tag\' + (opts.warn ? " is-warn" : "") + \'">\' + esc(opts.tag) + "</span>" : "") + \'</div><div class="mg-row-sub"></div></div>\'',
    '      + \'<div class="mg-row-metric"><span class="mg-mem\' + (opts.warn ? " tone-warn" : "") + \'"></span><span class="mg-mini-bar"><span class="mg-mini-fill" style="\' + barColor + \'"></span></span></div>\'',
    '      + rightHtml;',
    '    r.querySelector(".mg-row-title").textContent = opts.title || "";',
    '    r.querySelector(".mg-row-sub").textContent = opts.sub || "";',
    '    r.querySelector(".mg-mem").textContent = opts.memText || "--";',
    '    r.querySelector(".mg-mini-fill").style.transform = "scaleX(" + ratio.toFixed(3) + ")";',
    '    if (!opts.compact3) {',
    '      const act = r.querySelector(".mg-row-act");',
    '      if (opts.button) act.appendChild(opts.button);',
    '      else if (opts.staticLabel) {',
    '        const st = document.createElement("span"); st.className = "mg-row-pill"; st.textContent = opts.staticLabel; act.appendChild(st);',
    '      }',
    '    }',
    '    return r;',
    '  }',
    '',
    '  function buildPortsBarHtml(ports, title) {',
    '    if (!Array.isArray(ports) || !ports.length) return "";',
    '    return \'<div class="keel-port-row">\' + ports.map(function (pt) {',
    '      const isHttp = pt.protocol === "http" || pt.protocol === "https";',
    '      if (isHttp && pt.url) {',
    '        return \'<span class="keel-port-chip is-http">\'',
    '          + \'<button type="button" class="sn-item keel-port-open" data-open-builtin="\' + esc(pt.url) + \'" data-open-title="\' + esc(title || pt.url) + \'" data-tip="在内置浏览器中打开预览">\' + ICONS.globe + "<span>" + esc(pt.url.replace(/^https?:\\/\\//, "")) + "</span></button>"',
    '          + \'<button type="button" class="sn-item keel-port-ic" data-open-ext="\' + esc(pt.url) + \'" data-tip="在外部浏览器打开" aria-label="在外部浏览器打开">\' + ICONS.externalLink + "</button>"',
    '          + \'<button type="button" class="sn-item keel-port-ic" data-copy-val="\' + esc(pt.url) + \'" data-tip="复制链接" aria-label="复制链接">\' + ICONS.copy + "</button>"',
    '          + "</span>";',
    '      }',
    '      const ep = pt.endpoint || ("127.0.0.1:" + pt.port);',
    '      return \'<button type="button" class="sn-item keel-port-chip is-tcp" data-copy-val="\' + esc(ep) + \'" data-copy-lbl="已复制" data-tip="点击复制 \' + esc(ep) + \'">\'',
    '        + \'<span class="keel-port-dot"></span><span>:\' + esc(String(pt.port)) + "</span>" + ICONS.copy + "</button>";',
    '    }).join("") + "</div>";',
    '  }',
    '  function buildTaskItemEl(t, maxTask) {',
    '    const isOpen = openProcPids.has(t.pid);',
    '    const isHigh = Number(t.mem_mb || 0) >= 1536;',
    '    const item = document.createElement("div");',
    '    item.className = "keel-pt-item" + (isOpen ? " is-open" : "");',
    '    item.dataset.part = "task";',
    '    item.dataset.pid = String(t.pid);',
    '    const cpuTxt = Number(t.cpu_pct || 0) >= 0.5 ? ("CPU " + Number(t.cpu_pct).toFixed(0) + "% · ") : "";',
    '    const subLine = (t.summary || t.category || "会话任务") + " · " + cpuTxt + fmtUptime(t.etime);',
    '    const portsHtml = buildPortsBarHtml(t.ports, t.name);',
    '    const ratio = Math.max(0.03, Math.min(1, Number(t.mem_mb || 0) / Math.max(1, maxTask)));',
    '    const head = document.createElement("div");',
    '    head.className = "keel-pt-main";',
    '    head.innerHTML =',
    '      \'<span class="keel-pt-logo" title="\' + esc(t.runtime_label || "进程") + \'">\' + runtimeLogoHtml(t.runtime) + "</span>"',
    '      + \'<div class="keel-pt-body">\'',
    '      +   \'<div class="mg-row-title-line">\'',
    '      +     \'<span class="mg-row-title">\' + esc(t.name || "会话派生任务") + "</span>"',
    '      +     (t.runtime_label ? (\'<span class="keel-rt-tag">\' + esc(t.runtime_label) + "</span>") : "")',
    '      +     (isHigh ? \'<span class="mg-row-tag is-warn">偏高</span>\' : "")',
    '      +     \'<span class="keel-pt-chev">\' + ICONS.chevronRight + "</span>"',
    '      +   "</div>"',
    '      +   \'<div class="mg-row-sub">\' + esc(subLine) + "</div>"',
    '      +   portsHtml',
    '      + "</div>"',
    '      + \'<div class="mg-row-metric"><span class="mg-mem\' + (isHigh ? " tone-warn" : "") + \'">\' + esc(fmtMb(t.mem_mb)) + \'</span><span class="mg-mini-bar"><span class="mg-mini-fill" style="transform:scaleX(\' + ratio.toFixed(3) + \');background:\' + (isHigh ? "var(--sn-viz-5)" : "var(--sn-viz-1)") + \'"></span></span></div>\'',
    '      + \'<div class="mg-row-act"></div>\';',
    '    const actSlot = head.querySelector(".mg-row-act");',
    '    if (t.stoppable !== false && actSlot) {',
    '      const btn = document.createElement("button"); btn.type = "button"; btn.className = "sn-btn sn-soft sn-sm";',
    '      btn.innerHTML = \'<span class="sn-txt">停止</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '      bindConfirmAction(btn, "停止", "确认", async function () {',
    '        const res = await api("/api/memory/terminate-task", { method: "POST", body: JSON.stringify({ pid: t.pid }) });',
    '        if (!res.ok) return false;',
    '        openProcPids.delete(t.pid);',
    '        setTimeout(function () { void poll(true); }, 900);',
    '      });',
    '      btn.addEventListener("click", function (ev) { ev.stopPropagation(); }, true);',
    '      actSlot.appendChild(btn);',
    '    } else if (actSlot) {',
    '      const pill = document.createElement("span"); pill.className = "mg-row-pill"; pill.textContent = "只读"; actSlot.appendChild(pill);',
    '    }',
    '    const detail = document.createElement("div");',
    '    detail.className = "keel-pt-detail";',
    '    const portsDetail = (t.ports && t.ports.length)',
    '      ? t.ports.map(function (pt) { return pt.url || pt.endpoint || (":" + pt.port); }).join("  ·  ")',
    '      : "无监听端口";',
    '    detail.innerHTML =',
    '      \'<div class="keel-pt-detail-in">\'',
    '      +   \'<div class="keel-pt-cmd-box">\'',
    '      +     \'<div class="keel-pt-cmd-hd"><span>启动命令</span><button type="button" class="sn-item keel-mini-act" data-copy-val="\' + esc(t.cmd || t.name) + \'" data-copy-lbl="已复制">\' + ICONS.copy + "<span>复制</span></button></div>"',
    '      +     \'<code class="keel-pt-cmd">\' + esc(t.cmd || "(无命令行信息)") + "</code>"',
    '      +   "</div>"',
    '      +   (t.cwd ? (',
    '            \'<div class="keel-pt-cwd-row"><span class="keel-pt-k">工作目录</span><span class="keel-pt-cwd" title="\' + esc(t.cwd) + \'">\' + esc(t.cwd) + \'</span>\'',
    '            + \'<span class="keel-pt-cwd-acts"><button type="button" class="sn-item keel-mini-act" data-copy-val="\' + esc(t.cwd) + \'" data-copy-lbl="已复制">\' + ICONS.copy + \'<span>复制</span></button><button type="button" class="sn-item keel-mini-act" data-reveal-path="\' + esc(t.cwd) + \'">\' + ICONS.folder + "<span>访达</span></button></span></div>"',
    '          ) : "")',
    '      +   \'<div class="keel-pt-meta-grid">\'',
    '      +     \'<div><span>PID / PPID</span><b>\' + t.pid + " / " + t.ppid + "</b></div>"',
    '      +     \'<div><span>CPU 占用</span><b>\' + Number(t.cpu_pct || 0).toFixed(1) + "%</b></div>"',
    '      +     \'<div><span>物理 / 压缩</span><b>\' + esc(fmtMb(t.mem_mb)) + " / " + esc(fmtMb(t.cmprs_mb || 0)) + "</b></div>"',
    '      +     \'<div><span>监听地址</span><b>\' + esc(portsDetail) + "</b></div>"',
    '      +   "</div>"',
    '      + "</div>";',
    '    head.addEventListener("click", function (ev) {',
    '      if (ev.target && ev.target.closest && ev.target.closest("button, a")) return;',
    '      if (openProcPids.has(t.pid)) { openProcPids.delete(t.pid); item.classList.remove("is-open"); }',
    '      else { openProcPids.add(t.pid); item.classList.add("is-open"); }',
    '    });',
    '    item.appendChild(head);',
    '    item.appendChild(detail);',
    '    return item;',
    '  }',
    '  function setProcScope(next, animate) {',
    '    if (["sessions", "ports", "system"].indexOf(next) === -1) next = "sessions";',
    '    if (next === procScope) return;',
    '    procScope = next;',
    '    animateProcBody = animate !== false;',
    '    const seg = el("proc-scope-seg");',
    '    if (seg) {',
    '      seg.querySelectorAll("button[data-proc-sc]").forEach(function (x) {',
    '        x.setAttribute("aria-selected", String(x.dataset.procSc === procScope));',
    '      });',
    '      syncTrackThumb(seg, ".sn-thumb", "button[aria-selected=\\"true\\"]", "procSc", animate === false);',
    '    }',
    '    renderProcesses();',
    '  }',
    '  const CAT_DEFS = {',
    '    web: { key: "web", label: "开发与接口服务", shortLabel: "开发服务", order: 1 },',
    '    data: { key: "data", label: "数据与容器服务", shortLabel: "数据服务", order: 2 },',
    '    build: { key: "build", label: "编译与测试任务", shortLabel: "编译测试", order: 3 },',
    '    ai: { key: "ai", label: "AI 模型与浏览器", shortLabel: "AI / 浏览器", order: 4 },',
    '    bg: { key: "bg", label: "后台与终端任务", shortLabel: "后台任务", order: 5 }',
    '  };',
    '  function resolveClientCat(t) {',
    '    if (t && t.service_group && CAT_DEFS[t.service_group]) return CAT_DEFS[t.service_group];',
    '    const cat = String((t && t.category) || "").trim();',
    '    const ports = (t && t.ports) || [];',
    '    const hasHttp = ports.some(function (p) { return p && (p.protocol === "http" || p.protocol === "https"); });',
    '    if (cat === "数据服务" || cat === "容器服务") return CAT_DEFS.data;',
    '    if (cat === "本地模型" || cat === "浏览器任务") return CAT_DEFS.ai;',
    '    if (cat === "编译测试" && !hasHttp) return CAT_DEFS.build;',
    '    if (hasHttp || cat === "开发服务" || cat === "后端服务" || cat === "网关代理" || cat === "本地服务" || ports.length > 0) return CAT_DEFS.web;',
    '    return CAT_DEFS.bg;',
    '  }',
    '  function groupItemsByCat(items) {',
    '    const map = new Map();',
    '    (items || []).forEach(function (t) {',
    '      const def = resolveClientCat(t);',
    '      if (!map.has(def.key)) {',
    '        map.set(def.key, {',
    '          key: def.key,',
    '          label: t.service_group_label || def.label,',
    '          short_label: t.service_group_short || def.shortLabel,',
    '          order: def.order,',
    '          count: 0,',
    '          port_count: 0,',
    '          total_mb: 0,',
    '          items: []',
    '        });',
    '      }',
    '      const c = map.get(def.key);',
    '      c.items.push(t);',
    '      c.count += 1;',
    '      c.port_count += (t.ports && t.ports.length) || 0;',
    '      c.total_mb += Number(t.mem_mb || 0);',
    '    });',
    '    return Array.from(map.values()).sort(function (a, b) {',
    '      return (a.order - b.order) || (b.port_count - a.port_count) || (b.total_mb - a.total_mb);',
    '    });',
    '  }',
    '  function createBatchStopBtn(pids, idleLabel, confirmLabel, extraCls) {',
    '    const btn = document.createElement("button");',
    '    btn.type = "button";',
    '    btn.className = "sn-btn sn-sm " + (extraCls || "sn-soft");',
    '    btn.innerHTML = \'<span class="sn-txt">\' + esc(idleLabel) + \'</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '    bindConfirmAction(btn, idleLabel, confirmLabel, async function () {',
    '      const res = await api("/api/memory/terminate-tasks", { method: "POST", body: JSON.stringify({ pids: pids }) });',
    '      if (!res.ok) return false;',
    '      pids.forEach(function (pid) { openProcPids.delete(pid); });',
    '      setTimeout(function () { void poll(true); }, 900);',
    '    });',
    '    btn.addEventListener("click", function (ev) { ev.stopPropagation(); }, true);',
    '    return btn;',
    '  }',
    '  function buildSessionGroupCard(g, maxTask) {',
    '    const gKey = g.conversation_id ? ("conv:" + g.conversation_id) : (g.project_name ? ("proj:" + g.project_name) : "__other__");',
    '    const isCollapsed = collapsedGroups.has(gKey);',
    '    const categories = (Array.isArray(g.categories) && g.categories.length) ? g.categories : groupItemsByCat(g.items);',
    '    const showCatHeaders = categories.length > 1 || (categories.length === 1 && categories[0].count > 1);',
    '    const card = document.createElement("div");',
    '    card.className = "keel-sg-card" + (isCollapsed ? " is-collapsed" : "");',
    '    const hd = document.createElement("div");',
    '    hd.className = "keel-sg-hd";',
    '    const dotCls = g.status === "running" ? "is-run" : (g.status === "waiting" ? "is-wait" : (g.status === "completed" ? "is-done" : ""));',
    '    const titleHtml = g.conversation_id',
    '      ? \'<button type="button" class="sn-item keel-sg-title-btn" data-open-conv="\' + esc(g.conversation_id) + \'" data-tip="点击进入对应会话"><span class="keel-sg-dot \' + dotCls + \'"></span><span class="keel-sg-name">\' + esc(g.title) + "</span>" + ICONS.arrowUpRight + "</button>"',
    '      : \'<span class="keel-sg-title-static"><span class="keel-sg-dot \' + dotCls + \'"></span><span class="keel-sg-name">\' + esc(g.title) + "</span></span>";',
    '    const catSummaryHtml = showCatHeaders',
    '      ? \'<div class="keel-sg-catbar">\' + categories.map(function (c) {',
    '          return \'<span class="keel-sg-catsum"><i class="keel-cat-dot tone-\' + esc(c.key) + \'" aria-hidden="true"></i>\' + esc(c.count + " " + (c.short_label || c.label)) + "</span>";',
    '        }).join(\'<span class="keel-sg-sep" aria-hidden="true">·</span>\') + "</div>"',
    '      : "";',
    '    const statParts = [];',
    '    if (!showCatHeaders) statParts.push(g.count + " 项");',
    '    if (g.port_count > 0) statParts.push(g.port_count + " 端口");',
    '    statParts.push(fmtMb(g.total_mb));',
    '    hd.innerHTML =',
    '      \'<div class="keel-sg-left">\' + titleHtml + catSummaryHtml + "</div>"',
    '      + \'<div class="keel-sg-right"><span class="keel-sg-meta">\' + esc(statParts.join(" · ")) + \'</span><span class="keel-sg-stop-slot"></span>\'',
    '      + \'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn keel-sg-fold" aria-label="折叠或展开会话" aria-expanded="\' + String(!isCollapsed) + \'">\' + ICONS.chevronDown + "</button></div>";',
    '',
    '    const stoppablePids = g.items.filter(function (x) { return x.stoppable !== false; }).map(function (x) { return x.pid; });',
    '    const stopSlot = hd.querySelector(".keel-sg-stop-slot");',
    '    if (stoppablePids.length > 1 && stopSlot) {',
    '      stopSlot.appendChild(createBatchStopBtn(stoppablePids, "全部停止", "确认停止", "sn-soft"));',
    '    }',
    '    const foldBtn = hd.querySelector(".keel-sg-fold");',
    '    const toggleSessionFold = function () {',
    '      if (collapsedGroups.has(gKey)) { collapsedGroups.delete(gKey); card.classList.remove("is-collapsed"); if (foldBtn) foldBtn.setAttribute("aria-expanded", "true"); }',
    '      else { collapsedGroups.add(gKey); card.classList.add("is-collapsed"); if (foldBtn) foldBtn.setAttribute("aria-expanded", "false"); }',
    '    };',
    '    if (foldBtn) foldBtn.onclick = function (ev) { ev.stopPropagation(); toggleSessionFold(); };',
    '    hd.addEventListener("click", function (ev) {',
    '      if (ev.target && ev.target.closest && ev.target.closest("button, a")) return;',
    '      toggleSessionFold();',
    '    });',
    '    const drawer = document.createElement("div"); drawer.className = "keel-sg-drawer";',
    '    const inner = document.createElement("div"); inner.className = "keel-sg-drawer-in";',
    '    const listBox = document.createElement("div"); listBox.className = "keel-sg-list" + (showCatHeaders ? " has-cats" : "");',
    '    if (!showCatHeaders) {',
    '      g.items.forEach(function (t) { listBox.appendChild(buildTaskItemEl(t, maxTask)); });',
    '    } else {',
    '      categories.forEach(function (cat) {',
    '        const cKey = "cat:" + gKey + ":" + cat.key;',
    '        const isCatCollapsed = collapsedGroups.has(cKey);',
    '        const cSec = document.createElement("div");',
    '        cSec.className = "keel-cat-sec" + (isCatCollapsed ? " is-collapsed" : "");',
    '        const cHd = document.createElement("div");',
    '        cHd.className = "keel-cat-hd";',
    '        const cMetaParts = [];',
    '        if (cat.port_count > 0) cMetaParts.push(cat.port_count + " 端口");',
    '        cMetaParts.push(fmtMb(cat.total_mb));',
    '        cHd.innerHTML =',
    '          \'<button type="button" class="sn-item keel-cat-toggle" aria-expanded="\' + String(!isCatCollapsed) + \'">\'',
    '          +   \'<span class="keel-cat-chev">\' + ICONS.chevronDown + "</span>"',
    '          +   \'<span class="keel-cat-dot tone-\' + esc(cat.key) + \'" aria-hidden="true"></span>\'',
    '          +   \'<span class="keel-cat-name">\' + esc(cat.label) + "</span>"',
    '          +   \'<span class="keel-cat-cnt">\' + cat.count + "</span>"',
    '          + "</button>"',
    '          + \'<div class="keel-cat-right"><span class="keel-cat-meta">\' + esc(cMetaParts.join(" · ")) + \'</span><span class="keel-cat-stop-slot"></span></div>\';',
    '        const catStopPids = cat.items.filter(function (x) { return x.stoppable !== false; }).map(function (x) { return x.pid; });',
    '        const cStopSlot = cHd.querySelector(".keel-cat-stop-slot");',
    '        if (catStopPids.length > 1 && categories.length > 1 && cStopSlot) {',
    '          cStopSlot.appendChild(createBatchStopBtn(catStopPids, "停此类", "确认", "sn-ghost keel-cat-stop"));',
    '        }',
    '        const cToggle = cHd.querySelector(".keel-cat-toggle");',
    '        if (cToggle) {',
    '          cToggle.onclick = function () {',
    '            if (collapsedGroups.has(cKey)) { collapsedGroups.delete(cKey); cSec.classList.remove("is-collapsed"); cToggle.setAttribute("aria-expanded", "true"); }',
    '            else { collapsedGroups.add(cKey); cSec.classList.add("is-collapsed"); cToggle.setAttribute("aria-expanded", "false"); }',
    '          };',
    '        }',
    '        const cDrawer = document.createElement("div"); cDrawer.className = "keel-cat-drawer";',
    '        const cInner = document.createElement("div"); cInner.className = "keel-cat-drawer-in";',
    '        const cItems = document.createElement("div"); cItems.className = "keel-cat-items";',
    '        cat.items.forEach(function (t) { cItems.appendChild(buildTaskItemEl(t, maxTask)); });',
    '        cInner.appendChild(cItems); cDrawer.appendChild(cInner);',
    '        cSec.appendChild(cHd); cSec.appendChild(cDrawer);',
    '        listBox.appendChild(cSec);',
    '      });',
    '    }',
    '    inner.appendChild(listBox); drawer.appendChild(inner);',
    '    card.appendChild(hd); card.appendChild(drawer);',
    '    return card;',
    '  }',
    '  function normalizeProjectGroups(st) {',
    '    if (Array.isArray(st.project_groups) && st.project_groups.length) return st.project_groups;',
    '    const rawItems = st.items || [];',
    '    const rawGroups = (Array.isArray(st.groups) && st.groups.length)',
    '      ? st.groups',
    '      : (rawItems.length ? [{ conversation_id: "", title: "会话派生任务", status: "", project_name: "", count: rawItems.length, port_count: st.listening_count || 0, total_mb: st.total_mb || 0, items: rawItems }] : []);',
    '    const pMap = new Map();',
    '    rawGroups.forEach(function (g) {',
    '      const isProj = Boolean(g.project_name);',
    '      const isStandalone = !isProj && Boolean(g.conversation_id);',
    '      const key = isProj ? ("proj:" + g.project_name) : (isStandalone ? "__standalone__" : "__other__");',
    '      if (!pMap.has(key)) {',
    '        pMap.set(key, {',
    '          key: key,',
    '          project_name: isProj ? g.project_name : (isStandalone ? "独立会话" : "其他派生任务"),',
    '          is_project: isProj,',
    '          workspace_path: "",',
    '          active_sessions: 0,',
    '          session_count: 0,',
    '          count: 0,',
    '          port_count: 0,',
    '          total_mb: 0,',
    '          sessions: []',
    '        });',
    '      }',
    '      const pg = pMap.get(key);',
    '      pg.sessions.push(g);',
    '      pg.session_count += 1;',
    '      if (g.status === "running" || g.status === "waiting") pg.active_sessions += 1;',
    '      pg.count += Number(g.count || (g.items && g.items.length) || 0);',
    '      pg.port_count += Number(g.port_count || 0);',
    '      pg.total_mb += Number(g.total_mb || 0);',
    '    });',
    '    return Array.from(pMap.values());',
    '  }',
    '  function renderProcesses() {',
    '    const s = cached.memory;',
    '    if (!s) return;',
    '    const pane = el("pane-processes");',
    '    if (pane && pane.querySelector(\'[data-armed="1"]\')) return;',
    '    const ls = s.language_server;',
    '    const lsMb = Number((ls && ls.mem_mb) || 0);',
    '    const renMb = Number((s.renderers && s.renderers.total_mb) || 0);',
    '    const gpuMb = Number(s.gpu_mb || 0) + Number(s.ag_main_mb || 0);',
    '    const sidecars = s.sidecars || [];',
    '    const scMb = sidecars.reduce(function (sum, x) { return sum + (Number(x.mem_mb) || 0); }, 0);',
    '    const coreOnlyMb = lsMb + renMb + gpuMb;',
    '    const maxCoreMb = Math.max(128, lsMb, renMb, gpuMb);',
    '    const maxScMb = Math.max(64, sidecars.reduce(function (mx, x) { return Math.max(mx, Number(x.mem_mb || 0)); }, 0));',
    '',
    '    const st = s.session_tasks || { items: [], groups: [], project_groups: [], total_mb: 0, listening_count: 0 };',
    '    const rawItems = st.items || [];',
    '    const rawProjectGroups = normalizeProjectGroups(st);',
    '    const totalPortCount = Number(st.listening_count || 0);',
    '    const q = procSearch.trim().toLowerCase();',
    '    const matchTask = function (t, gTitle, gProj) {',
    '      if (procScope === "ports" && !(t.ports && t.ports.length)) return false;',
    '      if (!q) return true;',
    '      const hay = [t.name, t.summary, t.category, t.service_group_label, t.service_group_short, t.runtime_label, t.cmd, t.cwd, gTitle, gProj, (t.ports || []).map(function (p) { return p.url || p.endpoint || p.port; }).join(" ")].join(" ").toLowerCase();',
    '      return hay.indexOf(q) !== -1;',
    '    };',
    '',
    '    const scopeSeg = el("proc-scope-seg");',
    '    if (scopeSeg) {',
    '      const bSess = scopeSeg.querySelector(\'[data-proc-sc="sessions"]\');',
    '      const bPorts = scopeSeg.querySelector(\'[data-proc-sc="ports"]\');',
    '      if (bSess) bSess.textContent = "会话服务" + (rawItems.length > 0 ? (" " + rawItems.length) : "");',
    '      if (bPorts) bPorts.textContent = "端口服务" + (totalPortCount > 0 ? (" " + totalPortCount) : "");',
    '      scopeSeg.querySelectorAll("button[data-proc-sc]").forEach(function (b) {',
    '        b.setAttribute("aria-selected", String(b.dataset.procSc === procScope));',
    '      });',
    '      requestAnimationFrame(function () { syncTrackThumb(scopeSeg, ".sn-thumb", "button[aria-selected=\\"true\\"]", "procSc", true); });',
    '    }',
    '',
    '    const showSessions = procScope === "sessions" || procScope === "ports";',
    '    const showSystem = procScope === "system";',
    '    const sgWrap = el("proc-session-groups");',
    '    if (sgWrap) {',
    '      sgWrap.textContent = "";',
    '      if (!showSessions) {',
    '        sgWrap.hidden = true;',
    '      } else {',
    '        sgWrap.hidden = false;',
    '        const maxTask = Math.max.apply(null, [64].concat(rawItems.map(function (t) { return Number(t.mem_mb || 0); })));',
    '        const filteredProjects = rawProjectGroups.map(function (pg) {',
    '          const matchedSessions = (pg.sessions || []).map(function (g) {',
    '            const matchedItems = (g.items || []).filter(function (t) { return matchTask(t, g.title, pg.project_name); });',
    '            if (!matchedItems.length) return null;',
    '            return Object.assign({}, g, {',
    '              items: matchedItems,',
    '              categories: groupItemsByCat(matchedItems),',
    '              count: matchedItems.length,',
    '              port_count: matchedItems.reduce(function (a, x) { return a + ((x.ports && x.ports.length) || 0); }, 0),',
    '              total_mb: matchedItems.reduce(function (a, x) { return a + (Number(x.mem_mb) || 0); }, 0)',
    '            });',
    '          }).filter(Boolean);',
    '          if (!matchedSessions.length) return null;',
    '          return Object.assign({}, pg, {',
    '            sessions: matchedSessions,',
    '            session_count: matchedSessions.length,',
    '            active_sessions: matchedSessions.filter(function (x) { return x.status === "running" || x.status === "waiting"; }).length,',
    '            count: matchedSessions.reduce(function (a, x) { return a + x.count; }, 0),',
    '            port_count: matchedSessions.reduce(function (a, x) { return a + x.port_count; }, 0),',
    '            total_mb: matchedSessions.reduce(function (a, x) { return a + x.total_mb; }, 0)',
    '          });',
    '        }).filter(Boolean);',
    '',
    '        if (filteredProjects.length > 0) {',
    '          filteredProjects.forEach(function (pg) {',
    '            const pKey = "pg:" + (pg.key || pg.project_name || "__other__");',
    '            const isProjCollapsed = collapsedGroups.has(pKey);',
    '            const sec = document.createElement("section");',
    '            sec.className = "keel-proj-sec" + (isProjCollapsed ? " is-collapsed" : "");',
    '            const hd = document.createElement("div");',
    '            hd.className = "keel-proj-hd";',
    '            const iconHtml = pg.is_project ? ICONS.folderSm : ICONS.terminal;',
    '            const liveHtml = pg.active_sessions > 0 ? \'<span class="keel-proj-live"><i aria-hidden="true"></i>运行中</span>\' : "";',
    '            const dirBtnHtml = (pg.is_project && pg.workspace_path)',
    '              ? \'<button type="button" class="sn-item keel-proj-dir" data-reveal-path="\' + esc(pg.workspace_path) + \'" data-tip="在访达中打开项目目录" aria-label="在访达中打开项目目录">\' + ICONS.externalLink + "</button>"',
    '              : "";',
    '            const metaParts = [];',
    '            if (pg.session_count > 1) metaParts.push(pg.session_count + " 会话");',
    '            metaParts.push(pg.count + " 服务");',
    '            if (pg.port_count > 0) metaParts.push(pg.port_count + " 端口");',
    '            metaParts.push(fmtMb(pg.total_mb));',
    '            hd.innerHTML =',
    '              \'<div class="keel-proj-left">\'',
    '              +   \'<span class="keel-proj-ic">\' + iconHtml + "</span>"',
    '              +   \'<span class="keel-proj-name">\' + esc(pg.project_name) + "</span>"',
    '              +   liveHtml',
    '              +   dirBtnHtml',
    '              + "</div>"',
    '              + \'<div class="keel-proj-right">\'',
    '              +   \'<span class="keel-proj-meta">\' + esc(metaParts.join(" · ")) + "</span>"',
    '              +   \'<span class="keel-proj-stop-slot"></span>\'',
    '              +   \'<button type="button" class="sn-btn sn-ghost sn-sm sn-ibtn keel-proj-fold" aria-label="折叠或展开项目" aria-expanded="\' + String(!isProjCollapsed) + \'">\' + ICONS.chevronDown + "</button>"',
    '              + "</div>";',
    '            const projStopPids = [];',
    '            pg.sessions.forEach(function (g) {',
    '              (g.items || []).forEach(function (x) { if (x.stoppable !== false) projStopPids.push(x.pid); });',
    '            });',
    '            const pStopSlot = hd.querySelector(".keel-proj-stop-slot");',
    '            if (pg.session_count > 1 && projStopPids.length > 1 && pStopSlot) {',
    '              pStopSlot.appendChild(createBatchStopBtn(projStopPids, "停止全部", "确认停止", "sn-ghost keel-proj-stop"));',
    '            }',
    '            const pFold = hd.querySelector(".keel-proj-fold");',
    '            const toggleProjFold = function () {',
    '              if (collapsedGroups.has(pKey)) { collapsedGroups.delete(pKey); sec.classList.remove("is-collapsed"); if (pFold) pFold.setAttribute("aria-expanded", "true"); }',
    '              else { collapsedGroups.add(pKey); sec.classList.add("is-collapsed"); if (pFold) pFold.setAttribute("aria-expanded", "false"); }',
    '            };',
    '            if (pFold) pFold.onclick = function (ev) { ev.stopPropagation(); toggleProjFold(); };',
    '            hd.addEventListener("click", function (ev) {',
    '              if (ev.target && ev.target.closest && ev.target.closest("button, a")) return;',
    '              toggleProjFold();',
    '            });',
    '            const pDrawer = document.createElement("div"); pDrawer.className = "keel-proj-drawer";',
    '            const pInner = document.createElement("div"); pInner.className = "keel-proj-drawer-in";',
    '            const sList = document.createElement("div"); sList.className = "keel-proj-sessions";',
    '            pg.sessions.forEach(function (g) { sList.appendChild(buildSessionGroupCard(g, maxTask)); });',
    '            pInner.appendChild(sList); pDrawer.appendChild(pInner);',
    '            sec.appendChild(hd); sec.appendChild(pDrawer);',
    '            sgWrap.appendChild(sec);',
    '          });',
    '        } else {',
    '          const hasNonPortSessions = !q && procScope === "ports" && rawItems.length > 0;',
    '          const emptyTitle = q',
    '            ? "没有匹配筛选条件的会话进程或端口服务"',
    '            : (procScope === "ports" ? "当前没有监听端口的会话服务" : "暂无运行中的会话服务");',
    '          const emptyHint = q',
    '            ? "尝试更换项目名、会话标题、语言或端口号关键词"',
    '            : (hasNonPortSessions',
    '                ? ("当前有 " + rawItems.length + " 个运行中的会话任务，均未监听本地端口")',
    '                : "当任意会话执行命令、构建测试或启动本地开发服务时，将按项目与会话实时归类显示");',
    '          const emptyAction = !q',
    '            ? (hasNonPortSessions',
    '                ? \'<button type="button" class="sn-btn sn-soft sn-sm" data-switch-proc-sc="sessions">查看会话服务</button>\'',
    '                : \'<button type="button" class="sn-btn sn-soft sn-sm" data-switch-proc-sc="system">查看系统进程</button>\')',
    '            : "";',
    '          sgWrap.innerHTML =',
    '            \'<div class="mg-card"><div class="keel-proc-empty">\'',
    '            + ICONS.emptyActivity',
    '            + \'<div class="keel-proc-empty-title">\' + esc(emptyTitle) + "</div>"',
    '            + \'<div class="keel-proc-empty-sub">\' + esc(emptyHint) + "</div>"',
    '            + emptyAction',
    '            + "</div></div>";',
    '        }',
    '      }',
    '    }',
    '',
    '    const coreSec = el("proc-core-group"), scSec = el("proc-sidecar-group"), heapSec = el("proc-heap-group"), sysEmpty = el("proc-sys-empty");',
    '    const allCoreItems = [];',
    '    if (ls) allCoreItems.push({ part: "ls", icon: "cpu", barColor: "var(--sn-viz-1)", title: "核心引擎", tag: "受保护", sub: fmtUptime(ls.etime), mem: lsMb });',
    '    allCoreItems.push({ part: "ren", icon: "monitor", barColor: "var(--sn-viz-2)", title: "界面窗口 (" + ((s.renderers && s.renderers.count) || 0) + " 个)", sub: "单窗口最高 " + fmtMb(s.renderers && s.renderers.max_mb), mem: renMb });',
    '    allCoreItems.push({ part: "gpu", icon: "layers", barColor: "var(--sn-viz-3)", title: "图形渲染与主程序", sub: "图形 " + fmtMb(s.gpu_mb) + " · 主程序 " + fmtMb(s.ag_main_mb), mem: gpuMb });',
    '    const filteredCoreItems = !q ? allCoreItems : allCoreItems.filter(function (it) {',
    '      return [it.title, it.sub, it.tag, "系统核心"].join(" ").toLowerCase().indexOf(q) !== -1;',
    '    });',
    '    const filteredCoreMb = filteredCoreItems.reduce(function (sum, it) { return sum + (Number(it.mem) || 0); }, 0);',
    '    const coreList = el("core-list"); coreList.textContent = "";',
    '    el("core-summary").textContent = filteredCoreItems.length + NBSP + "项 · " + fmtMb(filteredCoreMb);',
    '    filteredCoreItems.forEach(function (it) {',
    '      coreList.appendChild(buildProcRow({ compact3: true, part: it.part, icon: it.icon, barColor: it.barColor, title: it.title, tag: it.tag, sub: it.sub, memText: fmtMb(it.mem), ratio: it.mem / maxCoreMb }));',
    '    });',
    '    if (coreSec) coreSec.hidden = !showSystem || (Boolean(q) && !filteredCoreItems.length);',
    '',
    '    const filteredSidecars = sidecars.filter(function (sc) {',
    '      if (!q) return true;',
    '      const hay = [sc.label, sc.name, sc.cwd, sc.pid, "插件后台"].join(" ").toLowerCase();',
    '      return hay.indexOf(q) !== -1;',
    '    });',
    '    const filteredScMb = filteredSidecars.reduce(function (sum, x) { return sum + (Number(x.mem_mb) || 0); }, 0);',
    '    if (scSec) scSec.hidden = !showSystem || (Boolean(q) && !filteredSidecars.length);',
    '    const scList = el("sidecar-list"); scList.textContent = "";',
    '    el("sidecar-summary").textContent = filteredSidecars.length + NBSP + "项 · " + fmtMb(filteredScMb);',
    '    const sidecarWarnMb = Number((cached.config && cached.config.memory && cached.config.memory.sidecarWarnMb) || 260);',
    '    if (!filteredSidecars.length) {',
    '      scList.innerHTML = \'<div class="mg-empty">\' + ICONS.emptyActivity + "<span>当前无插件后台服务</span></div>";',
    '    } else {',
    '      filteredSidecars.forEach(function (sc) {',
    '        const isHigh = Boolean(sc.isOrphan) || Number(sc.mem_mb || 0) >= sidecarWarnMb;',
    '        let btn = null;',
    '        if (!sc.isSelf) {',
    '          btn = document.createElement("button"); btn.type = "button"; btn.className = "sn-btn sn-soft sn-sm";',
    '          btn.innerHTML = \'<span class="sn-txt">重启</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '          bindConfirmAction(btn, "重启", "确认", async function () {',
    '            const res = await api("/api/memory/restart-sidecar", { method: "POST", body: JSON.stringify({ pid: sc.pid }) });',
    '            if (!res.ok) return false;',
    '            setTimeout(function () { void poll(true); }, 1400);',
    '          });',
    '        }',
    '        const rowEl = buildProcRow({',
    '          part: "sc", icon: sc.isSelf ? "bolt" : "plug", barColor: isHigh ? "var(--sn-viz-5)" : "var(--sn-viz-1)",',
    '          title: sc.label || sc.displayName || sc.name, warn: isHigh, tag: sc.isOrphan ? "残留" : (isHigh ? "偏高" : ""),',
    '          sub: "PID " + sc.pid + " · " + fmtUptime(sc.etime), memText: fmtMb(sc.mem_mb), ratio: Number(sc.mem_mb || 0) / maxScMb,',
    '          button: btn, staticLabel: sc.isSelf ? "当前" : ""',
    '        });',
    '        scList.appendChild(rowEl);',
    '      });',
    '    }',
    '    if (animateProcBody) {',
    '      animateProcBody = false;',
    '      const stage = el("proc-stage");',
    '      if (stage) { stage.classList.remove("is-entering"); void stage.offsetWidth; stage.classList.add("is-entering"); }',
    '    }',
    '',
    '    const heaps = cached.heaps || { available: false, pages: [], totalUsedMb: 0 };',
    '    const rawPages = (heaps.pages || []).slice().sort(function (a, b) {',
    '      return (Number(b.jsHeapUsedMb != null ? b.jsHeapUsedMb : b.usedMb) || 0) - (Number(a.jsHeapUsedMb != null ? a.jsHeapUsedMb : a.usedMb) || 0);',
    '    });',
    '    const mergedPages = [], bucketMap = new Map();',
    '    rawPages.forEach(function (p) {',
    '      const title = p.displayTitle || p.title || "应用页面";',
    '      const usedMb = Number(p.jsHeapUsedMb != null ? p.jsHeapUsedMb : p.usedMb) || 0;',
    '      const totalMb = Number(p.jsHeapTotalMb != null ? p.jsHeapTotalMb : p.totalMb) || 0;',
    '      const nodes = Number(p.domNodes != null ? p.domNodes : p.nodes) || 0;',
    '      const key = (title === "内置动态视图" && usedMb < 3) ? "__blank_webview__" : p.id;',
    '      if (bucketMap.has(key)) {',
    '        const ex = bucketMap.get(key); ex.count += 1; ex.usedMb += usedMb; ex.totalMb += totalMb; ex.nodes += nodes;',
    '      } else {',
    '        const item = { id: p.id, kind: p.kind, title: title, usedMb: usedMb, totalMb: totalMb, nodes: nodes, count: 1 };',
    '        bucketMap.set(key, item); mergedPages.push(item);',
    '      }',
    '    });',
    '    const filteredPages = !q ? mergedPages : mergedPages.filter(function (p) {',
    '      const kindLbl = p.kind === "antigravity-hub" ? "主窗口" : (p.kind === "plugin-view" || p.kind === "keel-panel" ? "面板" : "内嵌");',
    '      return [p.title, kindLbl, p.kind, "渲染窗口 堆"].join(" ").toLowerCase().indexOf(q) !== -1;',
    '    });',
    '    const filteredPageCount = filteredPages.reduce(function (sum, p) { return sum + (p.count || 1); }, 0);',
    '    const filteredHeapMb = filteredPages.reduce(function (sum, p) { return sum + (Number(p.usedMb) || 0); }, 0);',
    '    if (heapSec) heapSec.hidden = !showSystem || (Boolean(q) && !filteredPages.length);',
    '    if (sysEmpty) {',
    '      const noSysMatch = showSystem && Boolean(q) && !filteredCoreItems.length && !filteredSidecars.length && !filteredPages.length;',
    '      sysEmpty.hidden = !noSysMatch;',
    '    }',
    '    el("heap-summary").textContent = heaps.available ? (filteredPageCount + NBSP + "页 · 已用 " + fmtMb(q ? filteredHeapMb : heaps.totalUsedMb)) : "未连接调试通道";',
    '    const hList = el("heap-list"); hList.textContent = "";',
    '    if (!heaps.available || !filteredPages.length) {',
    '      hList.innerHTML = \'<div class="mg-empty">\' + ICONS.emptyMonitor + "<span>连接本地调试端口后可查看并温和释放各页面堆内存</span></div>";',
    '      return;',
    '    }',
    '    const maxHeap = Math.max.apply(null, [16].concat(filteredPages.map(function (p) { return p.usedMb; })));',
    '    filteredPages.slice(0, 8).forEach(function (p) {',
    '      const btn = document.createElement("button"); btn.type = "button"; btn.className = "sn-btn sn-soft sn-sm"; btn.disabled = p.usedMb < 0.5;',
    '      btn.innerHTML = \'<span class="sn-txt">释放</span><span class="mg-busy-layer">\' + BOOT.loaderArc + \'</span><span class="mg-ok-layer">\' + ICONS.check + "</span>";',
    '      btn.onclick = function () {',
    '        runButtonAction(btn, async function () {',
    '          const res = await api("/api/memory/gc", { method: "POST", body: JSON.stringify({ targetId: p.id }) });',
    '          if (!res.ok) return false;',
    '          void poll(true);',
    '        });',
    '      };',
    '      const iconName = p.kind === "antigravity-hub" ? "monitor" : (p.kind === "plugin-view" || p.kind === "keel-panel" ? "blocks" : "compass");',
    '      const kindLbl = p.kind === "antigravity-hub" ? "主窗口" : (p.kind === "plugin-view" || p.kind === "keel-panel" ? "面板" : "内嵌");',
    '      const domStr = p.nodes >= 1000 ? ((p.nodes / 1000).toFixed(1).replace(/\\.0$/, "") + "K") : String(p.nodes);',
    '      hList.appendChild(buildProcRow({',
    '        icon: iconName, barColor: "var(--sn-viz-2)",',
    '        title: p.title + (p.count > 1 ? (" ×" + p.count) : ""),',
    '        sub: kindLbl + " · " + domStr + " DOM · 堆 " + Math.round(p.totalMb) + " MB",',
    '        memText: fmtMb(p.usedMb), ratio: p.usedMb / maxHeap, button: btn',
    '      }));',
    '    });',
    '  }',
    '',
    '  /* —— 共用筛选栏（时间范围下拉 + 账号切换下拉 + 可点击自定义日期区间，全局联动用量与请求） —— */',
    '  function buildFilterBarHtml(prefix, u, showDate) {',
    '    const rangeOpts = [["24h", "24 小时内"], ["today", "今日"], ["7d", "近 7 天"], ["month", "本月"], ["30d", "近 30 天"], ["all", "全部"]];',
    '    const rangeMenu = rangeOpts.map(function (pair) {',
    '      return \'<button type="button" class="sn-item keel-dd-opt" data-pick-range="\' + pair[0] + \'" aria-selected="\' + String(usageRange === pair[0]) + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">\' + pair[1] + "</span></button>";',
    '    }).join("")',
    '      + \'<div class="keel-dd-sep" role="separator"></div>\'',
    '      + \'<button type="button" class="sn-item keel-dd-opt" data-open-dp="menu" aria-selected="\' + String(usageRange === "custom") + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">自定义日期…</span></button>\';',
    '',
    '    const accounts = (u && u.accounts) || [];',
    '    const acctMenu = \'<button type="button" class="sn-item keel-dd-opt" data-pick-account="all" aria-selected="\' + String(selectedAccount === "all") + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">全部账号</span></button>\'',
    '      + accounts.map(function (a) {',
    '          return \'<button type="button" class="sn-item keel-dd-opt" data-pick-account="\' + esc(a.key) + \'" aria-selected="\' + String(selectedAccount === a.key) + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">\' + esc(a.label) + \'</span><span class="keel-dd-opt-cnt">\' + fmtCompactCount(a.requests) + "</span></button>";',
    '        }).join("");',
    '',
    '    const dateSpanTxt = showDate ? formatFilterDateSpan(u) : "";',
    '    const dateBtn = showDate',
    '      ? \'<button type="button" class="sn-item keel-date-btn\' + (usageRange === "custom" ? " is-custom" : "") + \'" data-open-dp="date" data-tip="点击自定义日期范围">\' + esc(dateSpanTxt) + "</button>"',
    '      : "";',
    '    return \'<div class="keel-filter-row" id="\' + prefix + \'-filters">\'',
    '      + \'<div class="keel-dd"><button type="button" class="sn-item keel-dd-btn">\' + ICONS.calendar + \'<span class="keel-dd-lbl">\' + esc(rangeButtonLabel()) + "</span>" + ICONS.chevronDown + \'</button><div class="keel-dd-menu">\' + rangeMenu + "</div></div>"',
    '      + \'<div class="keel-dd"><button type="button" class="sn-item keel-dd-btn">\' + ICONS.user + \'<span class="keel-dd-lbl">\' + esc(accountLabelOf(selectedAccount)) + "</span>" + ICONS.chevronDown + \'</button><div class="keel-dd-menu">\' + acctMenu + "</div></div>"',
    '      + dateBtn + "</div>";',
    '  }',
    '',
    '  function bindGlobalFilterEvents(root) {',
    '    if (!root) return;',
    '    root.querySelectorAll("[data-pick-range]").forEach(function (b) {',
    '      b.onclick = function () {',
    '        usageRange = b.dataset.pickRange; customFromMs = null; customToMs = null; reqPage = 1; openReqIds.clear(); animateReqBody = true;',
    '        closeAllDropdowns(null); closeDatePicker();',
    '        setTimeout(function () { void loadTabExtras(activeTab).then(renderActivePane); }, 110);',
    '      };',
    '    });',
    '    root.querySelectorAll("[data-open-dp]").forEach(function (b) {',
    '      b.onclick = function (e) {',
    '        e.stopPropagation();',
    '        const mode = b.getAttribute("data-open-dp");',
    '        const anchor = mode === "menu" ? (b.closest(".keel-dd") && b.closest(".keel-dd").querySelector(".keel-dd-btn")) || b : b;',
    '        openDatePicker(anchor);',
    '      };',
    '    });',
    '    root.querySelectorAll("[data-pick-account]").forEach(function (b) {',
    '      b.onclick = function () {',
    '        selectedAccount = b.dataset.pickAccount; reqPage = 1; openReqIds.clear(); animateReqBody = true;',
    '        closeAllDropdowns(null);',
    '        setTimeout(function () { void loadTabExtras(activeTab).then(renderActivePane); }, 110);',
    '      };',
    '    });',
    '  }',
    '',
    '  /* —— 双环形分布卡（内置纯净官方模型 SVG Logo，点击直达请求事件过滤） —— */',
    '  function buildDonutDistCard(title, valueKey, centerVal, centerSub, models) {',
    '    const R = 42, C = 2 * Math.PI * R;',
    '    const top = (models || []).slice(0, 6);',
    '    const sum = Math.max(0.0001, top.reduce(function (a, m) { return a + (Number(m[valueKey]) || 0); }, 0));',
    '    let off = 0;',
    '    const segs = top.map(function (m, idx) {',
    '      const v = Number(m[valueKey]) || 0;',
    '      if (v <= 0) return "";',
    '      const frac = v / sum;',
    '      const gap = top.length > 1 ? 2 : 0;',
    '      const len = Math.max(2, frac * C - gap);',
    '      const cur = off;',
    '      off += frac * C;',
    '      return \'<circle class="keel-ring-seg" data-drill-model="\' + esc(m.model) + \'" cx="54" cy="54" r="\' + R + \'" fill="none" stroke="\' + RING_COLORS[idx % RING_COLORS.length] + \'" stroke-width="9" stroke-dasharray="\' + len.toFixed(1) + " " + C.toFixed(1) + \'" stroke-dashoffset="\' + (-cur).toFixed(1) + \'" transform="rotate(-90 54 54)"/>\';',
    '    }).join("");',
    '',
    '    const rows = top.length',
    '      ? top.map(function (m, idx) {',
    '          const v = Number(m[valueKey]) || 0;',
    '          const pct = sum > 0 ? ((v / sum) * 100).toFixed(1) : "0.0";',
    '          const valStr = valueKey === "costUsd" ? fmtCost(v) : fmtTok(v);',
    '          return \'<button type="button" class="sn-item keel-dist-row" data-drill-model="\' + esc(m.model) + \'">\'',
    '            + \'<span class="keel-dist-m"><i class="keel-dist-dot" style="background:\' + RING_COLORS[idx % RING_COLORS.length] + \'"></i>\' + modelLogoHtml(m.model, "is-sm") + \'<span class="keel-dist-name">\' + esc(shortModel(m.model)) + "</span></span>"',
    '            + \'<span class="keel-dist-val">\' + valStr + \'</span><span class="keel-dist-pct">\' + pct + "%</span></button>";',
    '        }).join("")',
    '      : \'<div class="keel-dist-empty">暂无分布数据</div>\';',
    '',
    '    const midCls = String(centerVal || "").length >= 7 ? " is-tight" : "";',
    '    return \'<div class="mg-card keel-dist-card"><div class="mg-sec-label">\' + title + \'</div><div class="keel-dist-body">\'',
    '      + \'<div class="keel-ring-box"><svg viewBox="0 0 108 108"><circle cx="54" cy="54" r="\' + R + \'" fill="none" stroke="var(--sn-hm-0)" stroke-width="9"/>\' + segs + \'</svg><div class="keel-ring-mid"><b class="\' + midCls + \'">\' + esc(centerVal) + "</b><span>" + esc(centerSub) + "</span></div></div>"',
    '      + \'<div class="keel-dist-list">\' + rows + "</div></div></div>";',
    '  }',
    '',
    '  /* —— 页签 3：用量概览（3 联 Sparkline KPI + 53×7 三维热力图 + 模型健康时间线 + 双环形分布） —— */',
    '  function renderUsage() {',
    '    const u = cached.usage;',
    '    const body = el("usage-content");',
    '    if (!body) return;',
    '    if (!u || !u.available) {',
    '      body.innerHTML = \'<div class="mg-card"><div class="mg-empty">\' + ICONS.emptyChart + "<span>增量 SQLite 用量模块未开启或尚无请求记录</span></div></div>";',
    '      return;',
    '    }',
    '    const t = u.totals || {};',
    '    const sp = u.sparkline || [];',
    '    const filterBar = buildFilterBarHtml("usage", u, true);',
    '',
    '    /* 1. 三联 KPI 卡片（纯白微冰蓝渐层 + 裸图标 + 高清平滑火花线） */',
    '    const errTxt = (t.errorCount || 0) > 0 ? (\'<span class="keel-dot-stat is-err"><i></i>\' + fmtInt(t.errorCount) + " 错误</span>") : "";',
    '    const kpiHtml =',
    '      \'<div class="keel-kpi-3">\'',
    '      + \'<div class="mg-card keel-kpi-card"><div class="keel-kpi-hd"><span>请求次数</span><span class="keel-kpi-ic">\' + ICONS.activity + \'</span></div>\'',
    '      +   \'<div class="keel-kpi-big">\' + fmtCompactCount(t.requests || 0) + "</div>"',
    '      +   \'<div class="keel-kpi-lines"><div class="keel-kpi-line"><span class="keel-dot-stat is-ok"><i></i>\' + fmtInt(t.successCount || 0) + " 成功</span>" + errTxt + "</div>"',
    '      +   \'<div class="keel-kpi-line">\' + fmtInt(t.retryCount || 0) + " 重试 · " + (t.conversations || 0) + " 会话</div></div>"',
    '      +   buildSparklineSvg(sp.map(function (x) { return x.requests; }), "sp-req") + "</div>"',
    '',
    '      + \'<div class="mg-card keel-kpi-card"><div class="keel-kpi-hd"><span>累计 Token</span><span class="keel-kpi-ic">\' + ICONS.layers + \'</span></div>\'',
    '      +   \'<div class="keel-kpi-big">\' + fmtTok(t.totalTokens) + "</div>"',
    '      +   \'<div class="keel-kpi-lines"><div class="keel-kpi-line">\' + fmtTok((t.inputTokens || 0) + (t.cacheReadTokens || 0)) + " 输入 / " + fmtTok(t.outputTokens || 0) + " 输出</div>"',
    '      +   \'<div class="keel-kpi-line">缓存命中 <b class="tone-ok">\' + (t.cacheHitPercent != null ? (t.cacheHitPercent + "%") : "--") + "</b> (" + fmtTok(t.cacheReadTokens || 0) + ")</div></div>"',
    '      +   buildSparklineSvg(sp.map(function (x) { return x.tokens; }), "sp-tok") + "</div>"',
    '',
    '      + \'<div class="mg-card keel-kpi-card"><div class="keel-kpi-hd"><span>参考费用</span><span class="keel-kpi-ic">\' + ICONS.receipt + \'</span></div>\'',
    '      +   \'<div class="keel-kpi-big">\' + fmtCost(t.costUsd) + "</div>"',
    '      +   \'<div class="keel-kpi-lines"><div class="keel-kpi-line">单次均价 \' + fmtCost(t.avgCostUsd) + "</div>"',
    '      +   \'<div class="keel-kpi-line">\' + (t.avgTps ? (t.avgTps + " tok/s") : "均速 --") + " · 首字 " + fmtTtft(t.ttftP50Ms) + "</div></div>"',
    '      +   buildSparklineSvg(sp.map(function (x) { return x.costUsd; }), "sp-cost") + "</div>"',
    '      + "</div>";',
    '',
    '    /* 2. 53×7 高密满铺三维用量热力图（Token | 请求 | 费用） */',
    '    const gh = u.gridHeatmap || { cells: [], axisLabels: [] };',
    '    const cells = gh.cells || [];',
    '    const mKey = heatmapMetric === "requests" ? "requests" : (heatmapMetric === "cost" ? "costUsd" : "tokens");',
    '    const vals = cells.map(function (c) { return Number(c[mKey]) || 0; });',
    '    const nonZero = vals.filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });',
    '    const p95 = nonZero.length ? nonZero[Math.min(nonZero.length - 1, Math.floor(nonZero.length * 0.92))] : 1;',
    '    const hmCellsHtml = cells.map(function (c, i) {',
    '      const v = Number(c[mKey]) || 0;',
    '      const lv = v <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((Math.sqrt(v) / Math.sqrt(Math.max(1e-6, p95))) * 4)));',
    '      return \'<span class="keel-hm-sq" data-lv="\' + lv + \'" data-hi="\' + i + \'"></span>\';',
    '    }).join("");',
    '    const hmAxisHtml = (gh.axisLabels || []).map(function (lb) { return "<span>" + esc(lb) + "</span>"; }).join("");',
    '    const hmHtml =',
    '      \'<div class="mg-card keel-hm-card"><div class="keel-card-hd"><span class="mg-sec-label">用量热力图</span>\'',
    '      + \'<div id="hm-metric-seg" class="sn-seg keel-seg-sm" role="tablist" aria-label="热力图维度"><span class="sn-thumb" aria-hidden="true"></span>\'',
    '      + \'<button type="button" role="tab" data-hm-m="tokens" aria-selected="\' + String(heatmapMetric === "tokens") + \'">Token</button>\'',
    '      + \'<button type="button" role="tab" data-hm-m="requests" aria-selected="\' + String(heatmapMetric === "requests") + \'">请求</button>\'',
    '      + \'<button type="button" role="tab" data-hm-m="cost" aria-selected="\' + String(heatmapMetric === "cost") + \'">费用</button></div></div>\'',
    '      + \'<div id="keel-hm-wrap" class="keel-hm-wrap"><div class="keel-hm-stage"><div id="keel-hm-grid" class="keel-hm-grid">\' + hmCellsHtml + \'</div><div class="keel-hm-axis">\' + hmAxisHtml + "</div></div></div></div>";',
    '',
    '    /* 3. 模型健康时间线（带官方品牌 SVG Logo + 32 格连续健康条） */',
    '    const mhList = u.modelHealth || [];',
    '    const overallPct = (t.requests || 0) > 0 ? Number((((t.successCount || 0) / t.requests) * 100).toFixed(1)) : 100;',
    '    const mhRows = mhList.map(function (mh, mi) {',
    '      const rail = (mh.cells || []).map(function (c, ci) {',
    '        return \'<span class="keel-hl-sq" data-st="\' + c.state + \'" data-mi="\' + mi + \'" data-ci="\' + ci + \'"></span>\';',
    '      }).join("");',
    '      return \'<div class="keel-hl-row"><button type="button" class="sn-item keel-hl-model" data-drill-model="\' + esc(mh.model) + \'">\' + modelLogoHtml(mh.model, "is-sm") + \'<span>\' + esc(shortModel(mh.model)) + \'</span></button><div class="keel-hl-rail">\' + rail + \'</div><span class="keel-hl-pct">\' + mh.healthPercent + "%</span></div>";',
    '    }).join("");',
    '    const mhHtml = mhList.length',
    '      ? \'<div class="mg-card"><div class="keel-card-hd"><span class="mg-sec-label">模型健康时间线</span><span class="mg-chart-readout">\' + overallPct + "% 成功</span></div><div class=\\"keel-hl-list\\">" + mhRows + "</div></div>"',
    '      : "";',
    '',
    '    /* 4. 双环形分布卡（Token 分布 + 费用分布） */',
    '    const distHtml = \'<div class="keel-dist-grid">\'',
    '      + buildDonutDistCard("Token 分布", "totalTokens", fmtTok(t.totalTokens), "Token", u.byModel)',
    '      + buildDonutDistCard("费用分布", "costUsd", fmtCost(t.costUsd), (cached.config && cached.config.currency === "CNY") ? "费用 (CNY)" : "费用 (USD)", u.byModel)',
    '      + "</div>";',
    '',
    '    body.innerHTML = filterBar + kpiHtml + hmHtml + mhHtml + distHtml;',
    '    bindGlobalFilterEvents(body);',
    '    requestAnimationFrame(function () { syncTrackThumb(el("hm-metric-seg"), ".sn-thumb", "button[aria-selected=\\"true\\"]", "hmM", true); });',
    '',
    '    const hmSeg = el("hm-metric-seg");',
    '    if (hmSeg) {',
    '      hmSeg.querySelectorAll("button[data-hm-m]").forEach(function (b) {',
    '        b.onclick = function () {',
    '          heatmapMetric = b.dataset.hmM;',
    '          hmSeg.querySelectorAll("button[data-hm-m]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });',
    '          syncTrackThumb(hmSeg, ".sn-thumb", "button[aria-selected=\\"true\\"]", "hmM", false);',
    '          const nextKey = heatmapMetric === "requests" ? "requests" : (heatmapMetric === "cost" ? "costUsd" : "tokens");',
    '          const nextVals = cells.map(function (c) { return Number(c[nextKey]) || 0; });',
    '          const nz = nextVals.filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });',
    '          const np95 = nz.length ? nz[Math.min(nz.length - 1, Math.floor(nz.length * 0.92))] : 1;',
    '          const gridEl = el("keel-hm-grid");',
    '          if (gridEl) {',
    '            gridEl.querySelectorAll(".keel-hm-sq").forEach(function (sq, idx) {',
    '              const v = nextVals[idx] || 0;',
    '              const lv = v <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((Math.sqrt(v) / Math.sqrt(Math.max(1e-6, np95))) * 4)));',
    '              sq.dataset.lv = String(lv);',
    '            });',
    '          }',
    '        };',
    '      });',
    '    }',
    '    const hmWrap = el("keel-hm-wrap");',
    '    if (hmWrap) {',
    '      hmWrap.addEventListener("scroll", hideChartTip, { passive: true });',
    '      requestAnimationFrame(function () { if (hmWrap.scrollWidth > hmWrap.clientWidth + 4) hmWrap.scrollLeft = hmWrap.scrollWidth; });',
    '    }',
    '    const hmGrid = el("keel-hm-grid");',
    '    if (hmGrid) {',
    '      hmGrid.addEventListener("pointerover", function (e) {',
    '        const sq = e.target && e.target.closest && e.target.closest(".keel-hm-sq");',
    '        if (!sq) return;',
    '        const item = cells[Number(sq.dataset.hi)];',
    '        if (!item) return;',
    '        const html =',
    '          \'<div class="sn-ch-tip-hd">\' + esc(item.label) + "</div>"',
    '          + \'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name"><span class="sn-ch-tip-dot" style="background:var(--sn-viz-1)"></span>Token</span><span class="sn-ch-tip-val">\' + fmtTok(item.tokens) + "</span></div>"',
    '          + \'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name">请求 / 费用</span><span class="sn-ch-tip-val">\' + item.requests + " 次 · " + fmtCost(item.costUsd) + "</span></div>";',
    '        showChartTip(html, sq.getBoundingClientRect());',
    '      });',
    '      hmGrid.addEventListener("pointerleave", hideChartTip);',
    '    }',
    '    body.querySelectorAll(".keel-hl-rail").forEach(function (railEl) {',
    '      railEl.addEventListener("pointerover", function (e) {',
    '        const sq = e.target && e.target.closest && e.target.closest(".keel-hl-sq");',
    '        if (!sq) return;',
    '        const mh = mhList[Number(sq.dataset.mi)];',
    '        const c = mh && mh.cells && mh.cells[Number(sq.dataset.ci)];',
    '        if (!c) return;',
    '        const stColor = c.state === "err" ? "var(--sn-hl-err)" : (c.state === "drop" ? "var(--sn-hl-drop)" : (c.state === "ok" ? "var(--sn-hl-ok)" : "var(--sn-label3)"));',
    '        const stNote = c.errors ? (c.errors + " 错误") : (c.drops ? (c.drops + " 掉缓存") : "全部正常");',
    '        const html =',
    '          \'<div class="sn-ch-tip-hd">\' + esc(c.label) + "</div>"',
    '          + \'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name"><span class="sn-ch-tip-dot" style="background:\' + stColor + \'"></span>请求</span><span class="sn-ch-tip-val">\' + c.requests + " 次</span></div>"',
    '          + (c.requests > 0 ? (\'<div class="sn-ch-tip-row"><span class="sn-ch-tip-name">状态</span><span class="sn-ch-tip-val">\' + esc(stNote) + "</span></div>") : "");',
    '        showChartTip(html, sq.getBoundingClientRect());',
    '      });',
    '      railEl.addEventListener("pointerleave", hideChartTip);',
    '    });',
    '    body.querySelectorAll("[data-drill-model]").forEach(function (node) {',
    '      node.onclick = function () {',
    '        reqModel = node.getAttribute("data-drill-model") || "";',
    '        reqPage = 1; openReqIds.clear();',
    '        switchTab("requests");',
    '      };',
    '    });',
    '  }',
    '',
    '  /* —— 页签 5：Satin 视口锁定三段式专业请求表格（持久化骨架 + 局部 Diff 更新 + 对称固定页码槽位，彻底消除翻页抖动与二次抽搐） —— */',
    '  function buildPagerNumbers(cur, total) {',
    '    if (total <= 6) {',
    '      const arr = []; for (let i = 1; i <= total; i++) arr.push(i); return arr;',
    '    }',
    '    if (cur <= 3) return [1, 2, 3, 4, "…", total];',
    '    if (cur >= total - 2) return [1, "…", total - 3, total - 2, total - 1, total];',
    '    return [1, "…", cur - 1, cur, cur + 1, "…", total];',
    '  }',
    '  function bindRequestRowToggles(tbody) {',
    '    if (!tbody) return;',
    '    tbody.querySelectorAll("tr[data-req-id]").forEach(function (tr) {',
    '      tr.onclick = function () {',
    '        const id = tr.getAttribute("data-req-id");',
    '        const detailRow = tbody.querySelector(\'tr[data-detail-for="\' + CSS.escape(id) + \'"]\');',
    '        if (!detailRow) return;',
    '        if (openReqIds.has(id)) {',
    '          openReqIds.delete(id); tr.classList.remove("sn-detail-open"); detailRow.classList.remove("sn-open");',
    '          setTimeout(function () { if (!openReqIds.has(id)) detailRow.hidden = true; }, 220);',
    '        } else {',
    '          openReqIds.add(id); tr.classList.add("sn-detail-open"); detailRow.hidden = false;',
    '          requestAnimationFrame(function () { detailRow.classList.add("sn-open"); });',
    '        }',
    '      };',
    '    });',
    '  }',
    '  function navigateReqPage(nextPage, totalPages) {',
    '    const p = Math.max(1, Math.min(totalPages, Number(nextPage) || 1));',
    '    if (p === reqPage) return;',
    '    reqPage = p; openReqIds.clear(); animateReqBody = true;',
    '    const pgNav = el("keel-pg-nav");',
    '    if (pgNav) {',
    '      const targetBtn = pgNav.querySelector(\'[data-goto-page="\' + reqPage + \'"]\');',
    '      if (targetBtn) {',
    '        pgNav.querySelectorAll(".keel-pg-num").forEach(function (x) { x.classList.toggle("is-cur", x === targetBtn); });',
    '        syncTrackThumb(pgNav, ".keel-pg-thumb", ".keel-pg-num.is-cur", "pg", false);',
    '      }',
    '      const pb = el("btn-req-prev"), nb = el("btn-req-next");',
    '      if (pb) pb.disabled = reqPage <= 1;',
    '      if (nb) nb.disabled = reqPage >= totalPages;',
    '    }',
    '    const tb = el("req-tbody");',
    '    if (tb) tb.classList.add("is-loading");',
    '    const sc = el("req-tbl-sc");',
    '    if (sc) sc.scrollTop = 0;',
    '    void loadTabExtras("requests").then(renderRequests);',
    '  }',
    '  function renderRequests() {',
    '    const body = el("requests-content");',
    '    if (!body) return;',
    '    const u = cached.usage || { accounts: [], totals: {} };',
    '    const ut = u.totals || {};',
    '    const reqData = cached.requests || { total: 0, page: reqPage, pageSize: reqPageSize, items: [], models: [] };',
    '    const reqItems = reqData.items || [];',
    '    const allModels = reqData.models || ((u.byModel || []).map(function (m) { return m.model; }));',
    '    const dropCount = Number(ut.cacheDrops || 0);',
    '    const errCount = Number(ut.errorCount || 0);',
    '    const curSize = Number(reqData.pageSize || reqPageSize || 20);',
    '    const totalCnt = Number(reqData.total || 0);',
    '    const totalPages = Math.max(1, Math.ceil(totalCnt / curSize));',
    '    if (reqPage > totalPages) reqPage = totalPages;',
    '    const fromIdx = totalCnt > 0 ? ((reqPage - 1) * curSize + 1) : 0;',
    '    const toIdx = Math.min(totalCnt, reqPage * curSize);',
    '    const okRate = (ut.requests || 0) > 0 ? (((ut.successCount || 0) / ut.requests) * 100).toFixed(1) + "%" : "100%";',
    '',
    '    const summaryInner =',
    '      \'<span>请求 <b>\' + fmtCompactCount(ut.requests || 0) + "</b></span>"',
    '      + \'<span>成功率 <b>\' + okRate + "</b></span>"',
    '      + \'<span>总 Token <b>\' + fmtTok(ut.totalTokens || 0) + "</b></span>"',
    '      + \'<span>费用 <b>\' + fmtCost(ut.costUsd || 0) + "</b></span>"',
    '      + \'<span>缓存命中 <b class="tone-ok">\' + (ut.cacheHitPercent != null ? (ut.cacheHitPercent + "%") : "--") + "</b></span>";',
    '',
    '    const modelMenu = \'<button type="button" class="sn-item keel-dd-opt" data-pick-model="" aria-selected="\' + String(!reqModel) + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">全部模型</span></button>\'',
    '      + allModels.map(function (m) {',
    '          return \'<button type="button" class="sn-item keel-dd-opt" data-pick-model="\' + esc(m) + \'" aria-selected="\' + String(reqModel === m) + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + "</span>" + modelLogoHtml(m, "is-sm") + \'<span class="keel-dd-opt-txt">\' + esc(shortModel(m)) + "</span></button>";',
    '        }).join("");',
    '    const sizeMenu = [20, 50, 100].map(function (sz) {',
    '      return \'<button type="button" class="sn-item keel-dd-opt" data-pick-size="\' + sz + \'" aria-selected="\' + String(curSize === sz) + \'"><span class="keel-dd-opt-chk">\' + ICONS.check + \'</span><span class="keel-dd-opt-txt">\' + sz + " 条/页</span></button>";',
    '    }).join("");',
    '',
    '    const rowsHtml = reqItems.length',
    '      ? reqItems.map(function (r) {',
    '          const totIn = (Number(r.input_tokens) || 0) + (Number(r.cache_read_tokens) || 0);',
    '          const totR = totIn + (Number(r.output_tokens) || 0);',
    '          const hitPct = totIn > 0 ? Math.round(((Number(r.cache_read_tokens) || 0) / totIn) * 100) : null;',
    '          const isDrop = Boolean(r.cache_drop) || (totIn >= 8000 && hitPct !== null && hitPct < 15);',
    '          const isErr = Boolean(r.error_msg);',
    '          const isOpen = openReqIds.has(r.id);',
    '          const hitCls = isDrop ? "tone-crit" : (hitPct !== null && hitPct >= 70 ? "tone-ok" : "");',
    '          const speedTxt = r.tps ? (Number(r.tps).toFixed(0) + "/s") : "--";',
    '          const tier = modelTierOf(r.model);',
    '          const tierTag = tier ? \'<span class="keel-tier-chip">\' + esc(tier) + "</span>" : "";',
    '          const acctShort = r.account_email ? r.account_email.split("@")[0] : "本地";',
    '          const stBadge = isErr',
    '            ? \'<span class="keel-st-badge is-err"><i></i>失败</span>\'',
    '            : (isDrop ? \'<span class="keel-st-badge is-warn"><i></i>掉缓存</span>\' : \'<span class="keel-st-badge is-ok"><i></i>成功</span>\');',
    '          return \'<tr class="sn-row-click\' + ((isDrop || isErr) ? " sn-row-drop" : "") + (isOpen ? " sn-detail-open" : "") + \'" data-req-id="\' + esc(r.id) + \'">\'',
    '            + \'<td class="keel-col-chev"><span class="keel-row-chev">\' + ICONS.chevronRight + "</span></td>"',
    '            + \'<td class="sn-num keel-col-time"><div class="keel-req-v">\' + esc(fmtClockSec(r.ts_ms)) + \'</div><div class="keel-req-sub">\' + esc(fmtRelativeShort(r.ts_ms)) + "</div></td>"',
    '            + \'<td><div class="keel-req-mcell">\' + modelLogoHtml(r.model, "is-sm") + \'<div class="keel-req-mtxt"><div class="keel-req-main"><span class="keel-req-name">\' + esc(shortModel(r.model)) + "</span>" + tierTag + \'</div><div class="keel-req-sub">\' + esc(r.source === "cli" ? "CLI" : "桌面端") + "</div></div></div></td>"',
    '            + \'<td class="keel-col-acct keel-col-wide"><div class="keel-req-acct" title="\' + esc(r.account_email || "未归属账号") + \'">\' + esc(acctShort) + "</div></td>"',
    '            + \'<td class="sn-r sn-num"><div class="keel-req-v">\' + fmtTok(totR) + \'</div><div class="keel-req-sub \' + hitCls + \'">\' + (hitPct !== null ? ("缓 " + hitPct + "%") : "--") + "</div></td>"',
    '            + \'<td class="sn-r sn-num keel-col-wide"><div class="keel-req-v">\' + fmtTok(r.output_tokens) + \'</div><div class="keel-req-sub">\' + esc(speedTxt) + "</div></td>"',
    '            + \'<td class="sn-r sn-num"><div class="keel-req-v">\' + fmtCost(r.cost_usd) + \'</div><div class="keel-req-sub keel-only-narrow">\' + esc(speedTxt) + "</div></td>"',
    '            + \'<td class="sn-r keel-col-st keel-col-wide">\' + stBadge + "</td></tr>"',
    '            + \'<tr class="sn-tbl-detail\' + (isOpen ? " sn-open" : "") + \'" data-detail-for="\' + esc(r.id) + \'"\' + (isOpen ? "" : " hidden") + \'><td colspan="8"><div class="sn-tbl-detail-bd"><div class="sn-tbl-detail-in"><div class="keel-req-detail-grid">\'',
    '            + \'<div><span>新输入</span><b>\' + fmtTok(r.input_tokens) + "</b></div>"',
    '            + \'<div><span>缓存读取</span><b class="\' + hitCls + \'">\' + fmtTok(r.cache_read_tokens) + "</b></div>"',
    '            + \'<div><span>输出</span><b>\' + fmtTok(r.output_tokens) + "</b></div>"',
    '            + \'<div><span>首字延迟</span><b>\' + fmtTtft(r.ttft_ms) + "</b></div>"',
    '            + \'<div><span>生成速度</span><b>\' + esc(speedTxt) + "</b></div>"',
    '            + \'<div><span>归属账号</span><b>\' + esc(r.account_email || "未归属") + "</b></div>"',
    '            + "</div>" + (r.error_msg ? (\'<div class="keel-req-err">\' + esc(r.error_msg) + "</div>") : "") + "</div></div></td></tr>";',
    '        }).join("")',
    '      : \'<tr class="sn-tbl-empty"><td colspan="8"><div class="sn-tbl-none">\' + ICONS.emptyActivity + "<b>暂无匹配的请求记录</b></div></td></tr>";',
    '',
    '    if (!reqMounted || !el("req-tbody")) {',
    '      reqMounted = true;',
    '      reqLastPagerSig = "";',
    '      body.innerHTML =',
    '        \'<div class="keel-req-head">\'',
    '        + \'<div id="req-summary" class="keel-req-summary"></div>\'',
    '        + \'<div class="keel-req-bar">\'',
    '        +   \'<div id="req-status-seg" class="sn-seg keel-seg-sm" role="tablist" aria-label="请求状态筛选"><span class="sn-thumb" aria-hidden="true"></span>\'',
    '        +     \'<button type="button" role="tab" data-req-st="all" aria-selected="true">全部</button>\'',
    '        +     \'<button type="button" role="tab" data-req-st="drop" aria-selected="false">掉缓存</button>\'',
    '        +     \'<button type="button" role="tab" data-req-st="error" aria-selected="false">失败</button>\'',
    '        +   "</div>"',
    '        +   \'<div id="req-global-filters" style="display:contents;"></div>\'',
    '        +   \'<div id="req-model-dd" class="keel-dd"><button type="button" class="sn-item keel-dd-btn" id="req-model-btn"></button><div class="keel-dd-menu" id="req-model-menu"></div></div>\'',
    '        +   \'<div class="keel-search-wrap">\' + ICONS.search + \'<input id="req-search-in" class="sn-input keel-search-in" type="search" placeholder="搜索模型 / 账号…" aria-label="筛选请求"/></div>\'',
    '        + "</div></div>"',
    '        + \'<div class="keel-tbl-board sn-compact">\'',
    '        +   \'<div id="req-tbl-sc" class="keel-tbl-sc"><table class="sn-tbl"><thead><tr>\'',
    '        +     \'<th class="keel-col-chev"></th><th class="keel-col-time">时间</th><th>模型</th><th class="keel-col-wide">账号</th><th class="sn-r">Token / 缓存</th><th class="sn-r keel-col-wide">输出 / 速</th><th class="sn-r">费用</th><th class="sn-r keel-col-st keel-col-wide">状态</th>\'',
    '        +   \'</tr></thead><tbody id="req-tbody"></tbody></table></div>\'',
    '        +   \'<div class="keel-tbl-foot">\'',
    '        +     \'<div class="keel-foot-left"><span id="req-foot-cnt" class="keel-foot-cnt"></span>\'',
    '        +       \'<div class="keel-dd keel-size-dd"><button type="button" class="sn-item keel-dd-btn keel-size-btn" id="req-size-btn"></button><div class="keel-dd-menu is-up" id="req-size-menu"></div></div>\'',
    '        +     "</div>"',
    '        +     \'<div id="keel-pg-nav" class="keel-pg-nav"><span class="keel-pg-thumb" aria-hidden="true"></span>\'',
    '        +       \'<button type="button" class="sn-item keel-pg-arrow" id="btn-req-prev" aria-label="上一页">\' + ICONS.chevronLeft + "</button>"',
    '        +       \'<span id="keel-pg-slots" class="keel-pg-slots"></span>\'',
    '        +       \'<button type="button" class="sn-item keel-pg-arrow" id="btn-req-next" aria-label="下一页">\' + ICONS.chevronRight + "</button>"',
    '        +     "</div>"',
    '        +   "</div></div>";',
    '',
    '      const reqStSeg = el("req-status-seg");',
    '      if (reqStSeg) {',
    '        reqStSeg.querySelectorAll("button[data-req-st]").forEach(function (b) {',
    '          b.onclick = function () {',
    '            const nextSt = b.dataset.reqSt || "all";',
    '            if (nextSt === reqStatus) return;',
    '            reqStatus = nextSt; reqPage = 1; openReqIds.clear(); animateReqBody = true;',
    '            reqStSeg.querySelectorAll("button[data-req-st]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });',
    '            syncTrackThumb(reqStSeg, ".sn-thumb", "button[aria-selected=\\"true\\"]", "reqSt", false);',
    '            void loadTabExtras("requests").then(renderRequests);',
    '          };',
    '        });',
    '      }',
    '      const searchIn = el("req-search-in");',
    '      if (searchIn) {',
    '        searchIn.value = reqSearch;',
    '        searchIn.oninput = function () {',
    '          reqSearch = searchIn.value; reqPage = 1; animateReqBody = true;',
    '          clearTimeout(reqSearchTimer);',
    '          reqSearchTimer = setTimeout(function () { void loadTabExtras("requests").then(renderRequests); }, 220);',
    '        };',
    '      }',
    '      const pgNavEl = el("keel-pg-nav");',
    '      if (pgNavEl) {',
    '        pgNavEl.addEventListener("click", function (ev) {',
    '          const numBtn = ev.target && ev.target.closest && ev.target.closest("[data-goto-page]");',
    '          if (numBtn) { navigateReqPage(Number(numBtn.dataset.gotoPage), Number(pgNavEl.dataset.totalPages || 1)); return; }',
    '          const prevHit = ev.target && ev.target.closest && ev.target.closest("#btn-req-prev");',
    '          if (prevHit && !prevHit.disabled) { navigateReqPage(reqPage - 1, Number(pgNavEl.dataset.totalPages || 1)); return; }',
    '          const nextHit = ev.target && ev.target.closest && ev.target.closest("#btn-req-next");',
    '          if (nextHit && !nextHit.disabled) { navigateReqPage(reqPage + 1, Number(pgNavEl.dataset.totalPages || 1)); }',
    '        });',
    '      }',
    '    }',
    '',
    '    const sumEl = el("req-summary"); if (sumEl) sumEl.innerHTML = summaryInner;',
    '    const stSeg = el("req-status-seg");',
    '    if (stSeg) {',
    '      const dropBtn = stSeg.querySelector(\'[data-req-st="drop"]\');',
    '      const errBtn = stSeg.querySelector(\'[data-req-st="error"]\');',
    '      const allBtn = stSeg.querySelector(\'[data-req-st="all"]\');',
    '      if (allBtn) allBtn.setAttribute("aria-selected", String(reqStatus === "all"));',
    '      if (dropBtn) { dropBtn.setAttribute("aria-selected", String(reqStatus === "drop")); dropBtn.classList.toggle("is-warn", reqStatus === "drop"); dropBtn.textContent = "掉缓存" + (dropCount > 0 ? (" " + dropCount) : ""); }',
    '      if (errBtn) { errBtn.setAttribute("aria-selected", String(reqStatus === "error")); errBtn.classList.toggle("is-err", reqStatus === "error"); errBtn.textContent = "失败" + (errCount > 0 ? (" " + errCount) : ""); }',
    '      syncTrackThumb(stSeg, ".sn-thumb", "button[aria-selected=\\"true\\"]", "reqSt", true);',
    '    }',
    '    const gfHost = el("req-global-filters");',
    '    if (gfHost && !gfHost.querySelector(".keel-dd.is-open")) {',
    '      gfHost.innerHTML = buildFilterBarHtml("req", u, false);',
    '      bindGlobalFilterEvents(gfHost);',
    '    }',
    '    const mDd = el("req-model-dd");',
    '    if (mDd && !mDd.classList.contains("is-open")) {',
    '      const mb = el("req-model-btn"), mm = el("req-model-menu");',
    '      if (mb) mb.innerHTML = (reqModel ? modelLogoHtml(reqModel, "is-sm") : ICONS.blocksSm) + \'<span class="keel-dd-lbl">\' + esc(reqModel ? shortModel(reqModel) : "全部模型") + "</span>" + ICONS.chevronDown;',
    '      if (mm) {',
    '        mm.innerHTML = modelMenu;',
    '        mm.querySelectorAll("[data-pick-model]").forEach(function (b) {',
    '          b.onclick = function () {',
    '            reqModel = b.dataset.pickModel || ""; reqPage = 1; openReqIds.clear(); animateReqBody = true; closeAllDropdowns(null);',
    '            void loadTabExtras("requests").then(renderRequests);',
    '          };',
    '        });',
    '      }',
    '    }',
    '    const sBtn = el("req-size-btn"), sMenu = el("req-size-menu");',
    '    if (sBtn) sBtn.innerHTML = "<span>" + curSize + " 条/页</span>" + ICONS.chevronDown;',
    '    if (sMenu && !sMenu.closest(".keel-dd").classList.contains("is-open")) {',
    '      sMenu.innerHTML = sizeMenu;',
    '      sMenu.querySelectorAll("[data-pick-size]").forEach(function (b) {',
    '        b.onclick = function () {',
    '          reqPageSize = Number(b.dataset.pickSize) || 20; reqPage = 1; openReqIds.clear(); animateReqBody = true; closeAllDropdowns(null);',
    '          void loadTabExtras("requests").then(renderRequests);',
    '        };',
    '      });',
    '    }',
    '    const tbody = el("req-tbody");',
    '    if (tbody) {',
    '      tbody.classList.remove("is-loading", "keel-tbody-in");',
    '      tbody.innerHTML = rowsHtml;',
    '      if (animateReqBody) { void tbody.offsetWidth; tbody.classList.add("keel-tbody-in"); }',
    '      bindRequestRowToggles(tbody);',
    '    }',
    '    animateReqBody = false;',
    '    const footCnt = el("req-foot-cnt");',
    '    if (footCnt) footCnt.textContent = totalCnt > 0 ? ("第 " + fromIdx + "–" + toIdx + " 条，共 " + fmtInt(totalCnt) + " 条") : "共 0 条";',
    '',
    '    const pgNav = el("keel-pg-nav"), pgSlots = el("keel-pg-slots");',
    '    if (pgNav && pgSlots) {',
    '      pgNav.dataset.totalPages = String(totalPages);',
    '      const nums = buildPagerNumbers(reqPage, totalPages);',
    '      const sig = nums.join(",");',
    '      const slotsChanged = sig !== reqLastPagerSig;',
    '      if (slotsChanged) {',
    '        reqLastPagerSig = sig;',
    '        pgSlots.innerHTML = nums.map(function (item) {',
    '          if (item === "…") return \'<span class="keel-pg-ellipsis">…</span>\';',
    '          return \'<button type="button" class="sn-item keel-pg-num\' + (item === reqPage ? " is-cur" : "") + \'" data-goto-page="\' + item + \'">\' + item + "</button>";',
    '        }).join("");',
    '      } else {',
    '        pgSlots.querySelectorAll(".keel-pg-num").forEach(function (b) {',
    '          b.classList.toggle("is-cur", Number(b.dataset.gotoPage) === reqPage);',
    '        });',
    '      }',
    '      const prevBtn = el("btn-req-prev"), nextBtn = el("btn-req-next");',
    '      if (prevBtn) prevBtn.disabled = reqPage <= 1;',
    '      if (nextBtn) nextBtn.disabled = reqPage >= totalPages;',
    '      requestAnimationFrame(function () {',
    '        const curBtn = pgNav.querySelector(".keel-pg-num.is-cur");',
    '        const prevPg = thumbMem.pg;',
    '        const needSnap = slotsChanged || !prevPg || !curBtn',
    '          || Math.abs(prevPg.x - curBtn.offsetLeft) > 0.5',
    '          || Math.abs(prevPg.w - curBtn.offsetWidth) > 0.5;',
    '        if (needSnap) syncTrackThumb(pgNav, ".keel-pg-thumb", ".keel-pg-num.is-cur", "pg", true);',
    '      });',
    '    }',
    '  }',
    '',
    '  /* —— 页签 4：高密度账号额度卡片（当前登录账号置顶主角卡 + 历史账号卡片） —— */',
    '  function renderQuotaTrackRow(label, win) {',
    '    if (!win) return "";',
    '    const pct = win.remainingPct != null ? Number(win.remainingPct) : null;',
    '    const pctText = pct != null ? (pct.toFixed(1).replace(/\\.0$/, "") + "%") : "--";',
    '    const frac = win.remainingFraction != null ? Math.max(0, Math.min(1, Number(win.remainingFraction))) : 0;',
    '    const tone = pct == null ? "" : (pct < 10 ? "is-crit" : (pct < 25 ? "is-warn" : "is-ok"));',
    '    const cdShort = fmtResetShort(win.resetTimeMs);',
    '    const resetStr = fmtQuotaReset(win.resetTimeMs);',
    '    const showCost = win.estCapCostUsd != null ? fmtQuotaCost(win.estCapCostUsd) : (win.observedCostUsd > 0 ? fmtQuotaCost(win.observedCostUsd) : "");',
    '    const showTok = win.estCapTokens != null ? fmtTok(win.estCapTokens) : (win.observedTokens > 0 ? fmtTok(win.observedTokens) : "");',
    '    const footLeft = win.observedTokens > 0',
    '      ? ("已耗 " + fmtTok(win.observedTokens) + (win.estCapTokens ? (" · 估算满额 " + fmtTok(win.estCapTokens)) : ""))',
    '      : (pct === 100 ? "满额可用" : "周期统计中");',
    '    const tipParts = [];',
    '    if (win.observedTokens > 0) tipParts.push("本周期已耗 " + fmtTok(win.observedTokens) + (win.observedCostUsd > 0 ? (" · $" + fmtUsdFixed(win.observedCostUsd, 2)) : ""));',
    '    if (win.estCapTokens != null) tipParts.push("估算满额 " + fmtTok(win.estCapTokens) + (win.estCapCostUsd != null ? (" · $" + fmtUsdFixed(win.estCapCostUsd, 2)) : "") + "（基于本机消耗与余量变化估算，仅供走势参考）");',
    '    if (resetStr) tipParts.push("重置时间 " + resetStr);',
    '    const tipAttr = tipParts.length ? (\' data-tip="\' + esc(tipParts.join(" · ")) + \'"\') : "";',
    '    return \'<div class="keel-q-col"\' + tipAttr + \'>\'',
    '      + \'<div class="keel-q-row">\'',
    '      +   \'<span class="keel-q-lbl">\' + esc(label) + "</span>"',
    '      +   \'<span class="keel-q-meta-r">\'',
    '      +     (cdShort ? (\'<span class="keel-q-cd">\' + ICONS.clock + "<span>" + esc(cdShort) + "</span></span>") : "")',
    '      +     (showCost ? (\'<span class="keel-q-cost">\' + esc(showCost) + "</span>") : (showTok ? (\'<span class="keel-q-cost">\' + esc(showTok) + "</span>") : ""))',
    '      +     \'<span class="keel-q-pct \' + tone + \'">\' + esc(pctText) + "</span>"',
    '      +   "</span></div>"',
    '      + \'<div class="keel-q-track"><span class="keel-q-fill \' + tone + \'" style="transform:scaleX(\' + frac.toFixed(4) + \')"></span></div>\'',
    '      + \'<div class="keel-q-foot"><span>\' + esc(footLeft) + \'</span><span class="keel-q-reset">\' + esc(resetStr) + "</span></div>"',
    '      + "</div>";',
    '  }',
    '  function quotaGroupLogoHtml(key) {',
    '    if (key === "claude") return modelLogoHtml("claude", "is-sm") + modelLogoHtml("gpt", "is-sm");',
    '    if (key === "gemini" || key === "argon") return modelLogoHtml("gemini", "is-sm");',
    '    return modelLogoHtml(key, "is-sm");',
    '  }',
    '  function renderAccountQuotaCard(acct, isPrimary) {',
    '    const sub = acct.subscription || {};',
    '    const tierLabel = sub.label && sub.label !== "未识别方案" ? sub.label : "Google AI";',
    '    const cs = acct.cycleStats || {};',
    '    const emailTxt = acct.email || "当前登录账号";',
    '    const chips = [',
    '      \'<span class="keel-qa-chip is-tier">\' + modelLogoHtml("gemini", "is-sm") + "<span>" + esc(tierLabel) + "</span></span>"',
    '    ];',
    '    if (cs.requests > 0) {',
    '      chips.push(\'<span class="keel-qa-chip">本周期 <b>\' + fmtInt(cs.requests) + "</b> 次</span>\");',
    '      chips.push(\'<span class="keel-qa-chip">Token <b>\' + fmtTok(cs.tokens) + "</b></span>\");',
    '      chips.push(\'<span class="keel-qa-chip">成功率 <b class="tone-ok">\' + cs.successRate + "%</b></span>\");',
    '      if (cs.cacheHitPercent != null) chips.push(\'<span class="keel-qa-chip">缓存 <b>\' + cs.cacheHitPercent + "%</b></span>\");',
    '      if (cs.costUsd > 0) chips.push(\'<span class="keel-qa-chip">已耗 <b>\' + fmtCost(cs.costUsd) + "</b></span>\");',
    '    }',
    '    const groupsHtml = (acct.groups || []).map(function (g) {',
    '      return \'<div class="keel-qa-group">\'',
    '        + \'<div class="keel-q-head"><span class="keel-q-logos">\' + quotaGroupLogoHtml(g.key) + \'</span><span class="keel-q-name">\' + esc(g.displayName) + "</span></div>"',
    '        + \'<div class="keel-q-grid">\' + renderQuotaTrackRow("周限额", g.weekly) + renderQuotaTrackRow("5 小时限额", g.fiveH) + "</div>"',
    '        + "</div>";',
    '    }).join("");',
    '    const syncTxt = acct.source === "live-cdp" ? "实时同步" : "本地快照";',
    '    const footTime = acct.fetchedAt ? fmtClockTime(acct.fetchedAt) : "";',
    '    const emailFilterAttr = acct.email && acct.email !== "当前账号" ? esc(acct.email) : "all";',
    '    return \'<div class="mg-card keel-qa-card\' + (isPrimary ? " is-primary" : "") + \'">\'',
    '      + \'<div class="keel-qa-top">\'',
    '      +   \'<div class="keel-qa-id"><span class="keel-qa-email" title="\' + esc(emailTxt) + \'">\' + esc(emailTxt) + "</span>"',
    '      +     (acct.isCurrent ? \'<span class="keel-qa-now"><i></i>当前</span>\' : \'<span class="keel-qa-hist">历史快照</span>\')',
    '      +   "</div>"',
    '      +   \'<span class="keel-q-sync">\' + esc(syncTxt + (footTime ? (" · " + footTime) : "")) + "</span>"',
    '      + "</div>"',
    '      + \'<div class="keel-qa-chips">\' + chips.join("") + "</div>"',
    '      + (groupsHtml ? (\'<div class="keel-qa-groups">\' + groupsHtml + "</div>") : \'<div class="mg-empty"><span>暂无该账号配额窗口记录</span></div>\')',
    '      + \'<div class="keel-qa-foot">\'',
    '      +   (acct.isCurrent ? \'<button type="button" class="sn-btn sn-ghost sn-sm" data-qa-refresh="1">\' + ICONS.refresh + "<span>刷新额度</span></button>" : "")',
    '      +   \'<button type="button" class="sn-btn sn-ghost sn-sm" data-qa-usage="\' + emailFilterAttr + \'">\' + ICONS.chart + "<span>查看用量</span></button>"',
    '      +   \'<button type="button" class="sn-btn sn-ghost sn-sm" data-qa-reqs="\' + emailFilterAttr + \'">\' + ICONS.receiptSm + "<span>查看请求</span></button>"',
    '      + "</div></div>";',
    '  }',
    '  function renderQuota() {',
    '    const body = el("quota-content");',
    '    if (!body) return;',
    '    const q = cached.quota;',
    '    if (!q) {',
    '      body.innerHTML = \'<div class="mg-card"><div class="sn-sk" style="height:160px;"></div></div>\';',
    '      return;',
    '    }',
    '    const accounts = Array.isArray(q.accounts) && q.accounts.length',
    '      ? q.accounts',
    '      : (q.available ? [{ email: q.email || "当前账号", isCurrent: true, source: q.source, subscription: q.subscription, cycleStats: q.cycleStats, groups: q.groups, fetchedAt: q.fetchedAt }] : []);',
    '    if (!accounts.length) {',
    '      body.innerHTML = \'<div class="mg-card"><div class="mg-empty">\' + ICONS.emptyChart + "<span>暂未获取到账号配额数据，请在 Antigravity 登录账号后点击右上角刷新</span></div></div>";',
    '      return;',
    '    }',
    '    const primary = accounts[0];',
    '    const others = accounts.slice(1);',
    '    let html = \'<div class="keel-q-sec-hd"><span class="keel-q-sec-title">当前账号额度</span><span class="keel-q-sync">共 \' + accounts.length + " 个已记录账号</span></div>"',
    '      + renderAccountQuotaCard(primary, true);',
    '    if (others.length) {',
    '      html += \'<div class="keel-q-sec-hd" style="margin-top:4px;"><span class="keel-q-sec-title">其他已记录账号</span><span class="keel-q-sync">历史本地快照</span></div>\'',
    '        + \'<div class="keel-qa-other-grid">\' + others.map(function (a) { return renderAccountQuotaCard(a, false); }).join("") + "</div>";',
    '    }',
    '    body.innerHTML = html;',
    '    body.querySelectorAll("[data-qa-refresh]").forEach(function (btn) {',
    '      btn.onclick = function () { void poll(true); };',
    '    });',
    '    body.querySelectorAll("[data-qa-usage]").forEach(function (btn) {',
    '      btn.onclick = function () { selectedAccount = btn.dataset.qaUsage || "all"; switchTab("usage"); };',
    '    });',
    '    body.querySelectorAll("[data-qa-reqs]").forEach(function (btn) {',
    '      btn.onclick = function () { selectedAccount = btn.dataset.qaReqs || "all"; reqPage = 1; openReqIds.clear(); switchTab("requests"); };',
    '    });',
    '  }',
    '',
    '  function renderActivePane() {',
    '    renderMonitor();',
    '    if (activeTab === "processes") renderProcesses();',
    '    else if (activeTab === "usage") renderUsage();',
    '    else if (activeTab === "quota") renderQuota();',
    '    else if (activeTab === "requests") renderRequests();',
    '  }',
    '',
    '  async function loadTabExtras(tab, force, fromPoll) {',
    '    if (tab === "processes") {',
    '      if (!fromPoll) {',
    '        const [heapsRes, freshState] = await Promise.all([',
    '          api("/api/memory/heaps").catch(function () { return cached.heaps; }),',
    '          api("/api/state?refresh=1").catch(function () { return null; })',
    '        ]);',
    '        cached.heaps = heapsRes;',
    '        if (freshState && freshState.memory) {',
    '          cached.memory = freshState.memory;',
    '          cached.history = freshState.history || cached.history;',
    '        }',
    '      } else {',
    '        cached.heaps = await api("/api/memory/heaps").catch(function () { return cached.heaps; });',
    '      }',
    '    } else if (tab === "usage") {',
    '      cached.usage = await api("/api/usage?" + buildRangeQueryParams() + "&account=" + encodeURIComponent(selectedAccount)).catch(function () { return cached.usage; });',
    '    } else if (tab === "quota") {',
    '      cached.quota = await api("/api/quota" + (force ? "?refresh=1" : "")).catch(function () { return cached.quota; });',
    '    } else if (tab === "requests") {',
    '      const qModel = reqModel ? ("&model=" + encodeURIComponent(reqModel)) : "";',
    '      const qSearch = reqSearch.trim() ? ("&search=" + encodeURIComponent(reqSearch.trim())) : "";',
    '      const rq = buildRangeQueryParams();',
    '      const res = await Promise.all([',
    '        api("/api/usage?" + rq + "&account=" + encodeURIComponent(selectedAccount)).catch(function () { return cached.usage; }),',
    '        api("/api/usage/requests?page=" + reqPage + "&pageSize=" + reqPageSize + "&" + rq + "&account=" + encodeURIComponent(selectedAccount) + "&status=" + encodeURIComponent(reqStatus) + qModel + qSearch).catch(function () { return cached.requests; })',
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
    '      const wantFresh = activeTab === "processes" || (Boolean(force) && activeTab === "monitor");',
    '      const state = await api("/api/state" + (wantFresh ? "?refresh=1" : ""));',
    '      cached.config = state.config;',
    '      cached.moduleStats = state.modules;',
    '      cached.memory = state.memory;',
    '      cached.history = state.history || [];',
    '      await loadTabExtras(activeTab, Boolean(force), true);',
    '      renderActivePane();',
    '    } catch (_e) {} finally {',
    '      pollInFlight = false;',
    '      if (refBtn) refBtn.classList.remove("is-spinning");',
    '      scheduleNext();',
    '    }',
    '  }',
    '',
    '  /* —— 全宽悬浮毛玻璃顶栏滚动感知 —— */',
    '  const headEl = el("mg-head");',
    '  const bodyScrollEl = el("mg-body");',
    '  function updateHeaderScrollState() {',
    '    if (!headEl || !bodyScrollEl) return;',
    '    headEl.classList.toggle("is-scrolled", bodyScrollEl.scrollTop > 4);',
    '  }',
    '  if (bodyScrollEl) bodyScrollEl.addEventListener("scroll", function () { updateHeaderScrollState(); hideChartTip(); }, { passive: true });',
    '',
    '  const navSeg = el("nav-seg");',
    '  if (navSeg) {',
    '    navSeg.querySelectorAll("button[data-tab]").forEach(function (b) {',
    '      b.onclick = function () { switchTab(b.dataset.tab); };',
    '    });',
    '    if (typeof ResizeObserver === "function") {',
    '      try { new ResizeObserver(function () { syncSegThumb(navSeg, true); }).observe(navSeg); } catch (_e) {}',
    '    }',
    '  }',
    '  const alertToggle = el("alert-toggle");',
    '  if (alertToggle) {',
    '    alertToggle.onclick = function () {',
    '      alertExpanded = !alertExpanded;',
    '      renderMonitor();',
    '    };',
    '  }',
    '  const alertListEl = el("alert-list");',
    '  if (alertListEl) {',
    '    alertListEl.addEventListener("click", function (ev) {',
    '      const btn = ev.target && ev.target.closest && ev.target.closest("button[data-alert-type]");',
    '      if (!btn || btn.disabled) return;',
    '      ev.stopPropagation();',
    '      const actType = btn.getAttribute("data-alert-type") || "tab";',
    '      if (actType === "maintain") {',
    '        runButtonAction(btn, async function () {',
    '          const res = await api("/api/memory/maintain", { method: "POST", body: "{}" });',
    '          void poll(true);',
    '          const cleaned = ((res.orphansCleaned && res.orphansCleaned.length) || 0) + ((res.archivedBrains && res.archivedBrains.length) || 0) + ((res.archivedCliDbs && res.archivedCliDbs.length) || 0);',
    '          return cleaned > 0 ? ("已归档 " + cleaned + " 项") : "无需归档";',
    '        });',
    '        return;',
    '      }',
    '      if (actType === "restart-sidecar") {',
    '        const pid = Number(btn.getAttribute("data-alert-pid") || 0);',
    '        if (!pid) { switchTab("processes", "sc"); return; }',
    '        if (btn.dataset.armed !== "1") {',
    '          btn.dataset.armed = "1";',
    '          btn.classList.remove("sn-soft"); btn.classList.add("sn-danger-soft");',
    '          const txt = btn.querySelector(".sn-txt"); if (txt) txt.textContent = "确认重启";',
    '          clearTimeout(btn._armTimer);',
    '          btn._armTimer = setTimeout(function () {',
    '            btn.dataset.armed = "0"; btn.classList.remove("sn-danger-soft"); btn.classList.add("sn-soft");',
    '            const t2 = btn.querySelector(".sn-txt"); if (t2) t2.textContent = "重启释放";',
    '          }, 3200);',
    '          return;',
    '        }',
    '        clearTimeout(btn._armTimer); btn.dataset.armed = "0";',
    '        btn.classList.remove("sn-danger-soft"); btn.classList.add("sn-soft");',
    '        runButtonAction(btn, async function () {',
    '          const res = await api("/api/memory/restart-sidecar", { method: "POST", body: JSON.stringify({ pid: pid }) });',
    '          if (!res.ok) return false;',
    '          setTimeout(function () { void poll(true); }, 1500);',
    '          return "已重启";',
    '        });',
    '        return;',
    '      }',
    '      if (actType === "settings") {',
    '        openSettingsPage(btn.getAttribute("data-alert-cat") || "memory");',
    '        return;',
    '      }',
    '      switchTab("processes", btn.getAttribute("data-alert-part") || "sc");',
    '    });',
    '  }',
    '  const limBtn = el("m-ls-limit");',
    '  if (limBtn) limBtn.onclick = function () { openSettingsPage("memory"); };',
    '',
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
    '      showDelta(freed); void poll(true);',
    '      return freed >= 1 ? ("已释放 " + fmtMb(freed)) : "内存已紧凑";',
    '    });',
    '  };',
    '  const btnHeal = el("btn-heal-now");',
    '  if (btnHeal) btnHeal.onclick = function () {',
    '    runButtonAction(btnHeal, async function () {',
    '      const res = await api("/api/memory/maintain", { method: "POST", body: "{}" });',
    '      void poll(true);',
    '      const cleaned = ((res.orphansCleaned && res.orphansCleaned.length) || 0) + ((res.archivedBrains && res.archivedBrains.length) || 0) + ((res.archivedCliDbs && res.archivedCliDbs.length) || 0);',
    '      return cleaned > 0 ? ("已整理 " + cleaned + NBSP + "项") : "空间很干净";',
    '    });',
    '  };',
    '  const refBtn = el("btn-refresh");',
    '  if (refBtn) refBtn.onclick = function () { void poll(true); };',
    '  const setBtn = el("btn-settings");',
    '  if (setBtn) setBtn.onclick = function (e) { e.preventDefault(); openSettingsPage(); };',
    '  const isDrawerMode = new URLSearchParams(location.search).get("drawer") === "1";',
    '  const closeDrawerBtn = el("btn-close-drawer");',
    '  const closeDrawerSep = el("tools-close-sep");',
    '  function closeHostDrawer() {',
    '    if (window.parent && window.parent !== window) {',
    '      try { window.parent.postMessage({ type: "agy-keel-close-drawer" }, "*"); } catch (_e) {}',
    '    }',
    '  }',
    '  if (isDrawerMode && closeDrawerBtn) {',
    '    closeDrawerBtn.hidden = false;',
    '    if (closeDrawerSep) closeDrawerSep.hidden = false;',
    '    closeDrawerBtn.onclick = function (e) { e.preventDefault(); closeHostDrawer(); };',
    '    document.addEventListener("keydown", function (ev) {',
    '      if (ev.key === "Escape" && !dpOpen && !document.querySelector(".keel-dd.is-open")) closeHostDrawer();',
    '    });',
    '  }',
    '  const procScopeSeg = el("proc-scope-seg");',
    '  if (procScopeSeg) {',
    '    procScopeSeg.querySelectorAll("button[data-proc-sc]").forEach(function (b) {',
    '      b.onclick = function () {',
    '        setProcScope(b.dataset.procSc || "sessions", true);',
    '      };',
    '    });',
    '  }',
    '  const procSearchIn = el("proc-search-in");',
    '  if (procSearchIn) {',
    '    procSearchIn.oninput = function () { procSearch = procSearchIn.value || ""; renderProcesses(); };',
    '  }',
    '  const procPaneEl = el("pane-processes");',
    '  if (procPaneEl) {',
    '    procPaneEl.addEventListener("click", function (ev) {',
    '      const switchBtn = ev.target && ev.target.closest && ev.target.closest("[data-switch-proc-sc]");',
    '      if (switchBtn) { ev.stopPropagation(); setProcScope(switchBtn.getAttribute("data-switch-proc-sc") || "system", true); return; }',
    '      const convBtn = ev.target && ev.target.closest && ev.target.closest("[data-open-conv]");',
    '      if (convBtn) { ev.stopPropagation(); openConversationInHost(convBtn.getAttribute("data-open-conv")); return; }',
    '      const builtInBtn = ev.target && ev.target.closest && ev.target.closest("[data-open-builtin]");',
    '      if (builtInBtn) { ev.stopPropagation(); openUrlInBuiltInBrowser(builtInBtn.getAttribute("data-open-builtin"), builtInBtn.getAttribute("data-open-title")); return; }',
    '      const extBtn = ev.target && ev.target.closest && ev.target.closest("[data-open-ext]");',
    '      if (extBtn) { ev.stopPropagation(); openUrlExternal(extBtn.getAttribute("data-open-ext")); return; }',
    '      const copyBtn = ev.target && ev.target.closest && ev.target.closest("[data-copy-val]");',
    '      if (copyBtn) { ev.stopPropagation(); copyTextWithFeedback(copyBtn.getAttribute("data-copy-val"), copyBtn, copyBtn.getAttribute("data-copy-lbl") || ""); return; }',
    '      const revBtn = ev.target && ev.target.closest && ev.target.closest("[data-reveal-path]");',
    '      if (revBtn) { ev.stopPropagation(); revealPathInFinder(revBtn.getAttribute("data-reveal-path")); }',
    '    });',
    '  }',
    '  window.addEventListener("resize", function () {',
    '    syncSegThumb(el("nav-seg"), true);',
    '    syncTrackThumb(el("hm-metric-seg"), ".sn-thumb", "button[aria-selected=\\"true\\"]", "hmM", true);',
    '    syncTrackThumb(el("req-status-seg"), ".sn-thumb", "button[aria-selected=\\"true\\"]", "reqSt", true);',
    '    syncTrackThumb(el("keel-pg-nav"), ".keel-pg-thumb", ".keel-pg-num.is-cur", "pg", true);',
    '    syncTrackThumb(el("proc-scope-seg"), ".sn-thumb", "button[aria-selected=\\"true\\"]", "procSc", true);',
    '    if (dpOpen) {',
    '      const wantMulti = window.innerWidth >= 680;',
    '      if (wantMulti !== dpMulti) {',
    '        dpMulti = wantMulti; dpMonthsMode = false;',
    '        const ref = dpDraftB || dpToday();',
    '        dpView = dpMulti ? new Date(ref.getFullYear(), ref.getMonth() - 1, 1) : new Date(ref.getFullYear(), ref.getMonth(), 1);',
    '        dpBuildPanelDom();',
    '      }',
    '      placeDatePicker();',
    '    }',
    '  });',
    '  document.addEventListener("visibilitychange", function () { if (!document.hidden) void poll(false); else if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } });',
    '',
    '  switchTab(activeTab, "", false);',
    '  requestAnimationFrame(function () {',
    '    syncSegThumb(el("nav-seg"), true);',
    '    syncTrackThumb(el("proc-scope-seg"), ".sn-thumb", "button[aria-selected=\\"true\\"]", "procSc", true);',
    '  });',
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
      .sn-seg .sn-thumb:not(.is-ready), .keel-pg-nav .keel-pg-thumb:not(.is-ready) { opacity: 0; }
      .mg-shell { position: relative; height: 100dvh; overflow: hidden; background: var(--sn-canvas); }

      /* 全宽悬浮高斯模糊毛玻璃顶栏：滚动内容真正滑过顶栏下方，零居中截断线 */
      .mg-head {
        position: absolute; top: 0; left: 0; right: 0; z-index: 20;
        background: var(--sn-glass-head);
        -webkit-backdrop-filter: blur(22px) saturate(180%);
        backdrop-filter: blur(22px) saturate(180%);
        border-bottom: 1px solid transparent;
        transition: border-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out);
      }
      .mg-head.is-scrolled {
        border-bottom-color: var(--sn-line);
        box-shadow: 0 4px 16px rgba(15, 23, 42, .035);
      }
      [data-theme="dark"] .mg-head.is-scrolled {
        border-bottom-color: rgba(255, 255, 255, .13);
        box-shadow: 0 4px 18px rgba(0, 0, 0, .34);
      }
      .mg-head-in {
        max-width: 1120px; margin: 0 auto; width: 100%; min-height: 52px;
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 16px 11px;
      }
      .mg-tab-dot { width: 5px; height: 5px; border-radius: var(--sn-r-full); background: var(--sn-warning); flex: none; }
      .mg-tab-dot[data-status="CRITICAL"] { background: var(--sn-danger); }
      .mg-tools { display: flex; align-items: center; gap: 2px; flex: none; }
      .mg-tools-sep { width: 1px; height: 14px; background: var(--sn-line); margin: 0 3px; flex: none; }

      .mg-body { height: 100%; overflow-y: auto; padding: 60px 16px 28px; }
      .mg-body.is-table-view { overflow: hidden; display: flex; flex-direction: column; padding: 58px 16px 14px; }
      .mg-pane { max-width: 960px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; gap: 14px; }
      .mg-pane.is-narrow { max-width: 680px; }
      .mg-pane.is-table-pane { max-width: 1120px; flex: 1; min-height: 0; overflow: hidden; gap: 10px; }
      .mg-pane.is-entering, .keel-tab-stage.is-entering { animation: mg-pane-in 210ms var(--sn-ease-out-strong); }
      .keel-tab-stage { display: flex; flex-direction: column; gap: 14px; }

      /* 可展开白话提醒卡片（四边对称留白，无左侧厚竖条） */
      .mg-alert-card {
        border-radius: var(--sn-r-lg);
        background: var(--sn-warning-bg); color: var(--sn-warning);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-warning) 22%, transparent);
        padding: 4px;
      }
      .mg-alert-card[data-level="CRITICAL"] {
        background: var(--sn-danger-bg); color: var(--sn-danger-ink);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 25%, transparent);
      }
      .mg-alert-hd {
        all: unset; box-sizing: border-box; width: 100%;
        display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 8px; cursor: pointer;
        font: 500 12px/17px var(--sn-sans); transition: background-color 130ms var(--sn-ease-out);
      }
      @media (hover: hover) { .mg-alert-hd:hover { background: var(--sn-row-hover); } }
      .mg-alert-txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sn-label); font-weight: 500; }
      .mg-alert-more { font: 500 11px/1 var(--sn-sans); opacity: .88; flex: none; }
      .mg-alert-chev { display: inline-grid; place-items: center; opacity: .72; flex: none; transition: transform 180ms var(--sn-ease-out-strong), opacity 130ms var(--sn-ease-out); }
      .mg-alert-card.is-open .mg-alert-chev { transform: rotate(180deg); opacity: 1; }
      .mg-alert-drawer { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms var(--sn-ease-open), opacity 180ms var(--sn-ease-out); }
      .mg-alert-card.is-open .mg-alert-drawer { grid-template-rows: 1fr; opacity: 1; }
      .mg-alert-drawer-in { min-height: 0; overflow: hidden; }
      .mg-alert-list { display: flex; flex-direction: column; gap: 2px; padding: 4px 2px 2px; border-top: 1px solid color-mix(in srgb, currentColor 14%, transparent); margin-top: 4px; }
      .mg-alert-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 8px; border-radius: 8px; transition: background-color 120ms var(--sn-ease-out); }
      @media (hover: hover) { .mg-alert-item:hover { background: var(--sn-row-hover); } }
      .mg-alert-item-body { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
      .mg-alert-item-t { font: 500 12px/17px var(--sn-sans); color: var(--sn-label); }
      .mg-alert-item-d { font: 400 11px/16px var(--sn-sans); color: var(--sn-label2); }
      .mg-alert-act { flex: none; }

      /* 纯白发丝描边单层卡片 */
      .mg-card {
        background: var(--sn-raised); border-radius: var(--sn-r-lg);
        box-shadow: var(--sn-card-shadow); padding: 14px 16px;
        display: flex; flex-direction: column; gap: 12px;
      }
      .keel-card-hd { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }

      /* 监控总览 */
      .mg-hero-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-kicker { font: 500 12px/16px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .mg-swap-note { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-hero-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: -4px; }
      .mg-hero-left { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; }
      .mg-hero-num { font: 600 30px/34px var(--sn-sans); letter-spacing: -.028em; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-hero-unit { font: 500 13px/20px var(--sn-sans); color: var(--sn-label3); }
      .mg-delta-badge { margin-left: 4px; padding: 2px 7px; border-radius: var(--sn-r-full); background: var(--sn-success-bg); color: var(--sn-success); font: 500 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; animation: mg-delta-pop 2.6s var(--sn-ease-out) forwards; }
      .mg-hero-sub { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }

      .mg-bar-wrap { display: flex; flex-direction: column; gap: 10px; }
      .mg-seg-bar { display: flex; align-items: stretch; gap: 3px; height: 7px; width: 100%; }
      .mg-seg-piece { min-width: 6px; border-radius: var(--sn-r-full); cursor: pointer; transition: opacity 150ms var(--sn-ease-out), transform 160ms var(--sn-ease-out-strong); }
      .mg-seg-piece[data-part="ls"] { background: var(--sn-viz-1); }
      .mg-seg-piece[data-part="ren"] { background: var(--sn-viz-2); }
      .mg-seg-piece[data-part="gpu"] { background: var(--sn-viz-3); }
      .mg-seg-piece[data-part="sc"] { background: var(--sn-viz-4); }
      .mg-seg-piece[data-part="task"] { background: var(--sn-viz-5); }
      .mg-seg-bar[data-hover] .mg-seg-piece { opacity: .28; }
      .mg-seg-bar[data-hover="ls"] .mg-seg-piece[data-part="ls"],
      .mg-seg-bar[data-hover="ren"] .mg-seg-piece[data-part="ren"],
      .mg-seg-bar[data-hover="gpu"] .mg-seg-piece[data-part="gpu"],
      .mg-seg-bar[data-hover="sc"] .mg-seg-piece[data-part="sc"],
      .mg-seg-bar[data-hover="task"] .mg-seg-piece[data-part="task"] { opacity: 1; transform: scaleY(1.32); }

      .mg-legend-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; }
      .mg-legend-item {
        all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 8px; margin: 0 -8px; border-radius: 7px; font: 400 12px/18px var(--sn-sans); color: var(--sn-label2); cursor: pointer;
        transition: opacity 150ms var(--sn-ease-out), background-color 130ms var(--sn-ease-out), color 130ms var(--sn-ease-out);
      }
      @media (hover: hover) { .mg-legend-item:hover { background: var(--sn-row-hover); color: var(--sn-label); } }
      .mg-legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .mg-swatch { width: 7px; height: 7px; border-radius: var(--sn-r-full); flex: none; }
      .mg-swatch.ls { background: var(--sn-viz-1); } .mg-swatch.ren { background: var(--sn-viz-2); } .mg-swatch.gpu { background: var(--sn-viz-3); } .mg-swatch.sc { background: var(--sn-viz-4); } .mg-swatch.task { background: var(--sn-viz-5); }
      .mg-legend-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-legend-val { font-weight: 500; font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; flex: none; }
      .mg-legend-grid[data-hover] .mg-legend-item { opacity: .4; }
      .mg-legend-grid[data-hover="ls"] .mg-legend-item[data-part="ls"],
      .mg-legend-grid[data-hover="ren"] .mg-legend-item[data-part="ren"],
      .mg-legend-grid[data-hover="gpu"] .mg-legend-item[data-part="gpu"],
      .mg-legend-grid[data-hover="sc"] .mg-legend-item[data-part="sc"],
      .mg-legend-grid[data-hover="task"] .mg-legend-item[data-part="task"] { opacity: 1; color: var(--sn-label); }

      /* 纯净裸图标（绝无方框与彩色背景！） */
      .mg-ic-naked {
        width: 20px; height: 20px; display: grid; place-items: center; flex: none;
        color: var(--sn-label3); transition: color 140ms var(--sn-ease-out);
      }
      .mg-health-card { padding: 4px 16px; gap: 0; }
      .mg-metric-row { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: center; gap: 12px; padding: 11px 0; }
      .mg-metric-row + .mg-metric-row { border-top: 1px solid var(--sn-line); }
      @media (hover: hover) { .mg-metric-row:hover .mg-ic-naked, .mg-proc-row:hover .mg-ic-naked { color: var(--sn-label); } }
      .mg-metric-content { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .mg-metric-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-metric-name { font: 500 12.5px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-metric-val { font: 600 12.5px/18px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-metric-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .mg-metric-sub-left { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-metric-sub-right { flex: none; white-space: nowrap; }
      .mg-limit-link { all: unset; cursor: pointer; font: 500 11px/16px var(--sn-sans); white-space: nowrap; padding: 1px 6px; margin-right: -6px; border-radius: 5px; transition: background-color 120ms var(--sn-ease-out); }
      @media (hover: hover) { .mg-limit-link:hover { background: var(--sn-pill-bg); } }
      .mg-meter { height: 4px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; margin: 2px 0; }
      .mg-meter-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transform: scaleX(0); transition: transform 320ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out); }
      .mg-meter-fill[data-tone="warn"] { background: var(--sn-warning); }
      .mg-meter-fill[data-tone="crit"] { background: var(--sn-danger); }

      /* 无文字变形的平滑趋势图布局（左 SVG 曲线 + 右独立 HTML Y 轴刻度） */
      .mg-chart-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .mg-sec-label { font: 600 13px/18px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .mg-chart-readout { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-chart-layout { display: grid; grid-template-columns: minmax(0, 1fr) 48px; gap: 8px; align-items: stretch; }
      .mg-chart-box { position: relative; height: 104px; width: 100%; }
      .mg-chart-box svg { display: block; width: 100%; height: 100%; overflow: visible; }
      .keel-chart-y { display: flex; flex-direction: column; justify-content: space-between; padding: 4px 0; text-align: right; font: 400 10.5px/12px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-chart-dot { position: absolute; width: 7px; height: 7px; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; opacity: 0; border: 1.5px solid var(--sn-raised); transition: opacity 120ms var(--sn-ease-out); }
      .keel-chart-dot.is-mem { background: var(--sn-viz-1); }
      .keel-chart-dot.is-fd { background: var(--sn-viz-3); width: 6px; height: 6px; }
      .keel-chart-dot.is-on { opacity: 1; }
      .keel-axis-x { display: flex; align-items: center; justify-content: space-between; padding-right: 56px; margin-top: -6px; font: 400 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .mg-chart-foot { display: flex; align-items: center; gap: 14px; font: 400 11px/16px var(--sn-sans); color: var(--sn-label3); }
      .mg-chart-key { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
      .mg-line-key { width: 12px; height: 2px; border-radius: var(--sn-r-full); background: var(--sn-viz-1); }
      .mg-line-key.fd { height: 0; border-top: 1.5px dashed var(--sn-viz-3); border-radius: 0; background: none; }

      .mg-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .mg-actions .sn-btn { width: 100%; height: 36px; border-radius: 9px; }

      /* 进程页：零方框图标 + 清晰分组 */
      .mg-group { display: flex; flex-direction: column; gap: 7px; }
      .mg-group-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 2px; }
      .mg-group-title { font: 600 12px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .mg-group-meta { display: inline-flex; align-items: center; gap: 6px; font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .mg-list-card { background: var(--sn-raised); border-radius: var(--sn-r-lg); box-shadow: var(--sn-card-shadow); padding: 6px; }
      .mg-proc-row { display: grid; grid-template-columns: 20px minmax(0, 1fr) 66px 52px; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 6px; transition: background-color 140ms var(--sn-ease-out); }
      .mg-proc-row.is-core { grid-template-columns: 20px minmax(0, 1fr) 74px; }
      .mg-proc-row + .mg-proc-row { position: relative; }
      .mg-proc-row + .mg-proc-row::before { content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px; background: var(--sn-line); pointer-events: none; transition: opacity 120ms var(--sn-ease-out); }
      @media (hover: hover) {
        .mg-proc-row:hover { background: var(--sn-row-hover); }
        .mg-proc-row:hover::before, .mg-proc-row:hover + .mg-proc-row::before { opacity: 0; }
      }
      .mg-proc-row.is-flash { animation: mg-row-flash 950ms var(--sn-ease-out); }
      .mg-row-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; text-align: left; }
      .mg-row-title-line { display: flex; align-items: center; gap: 5px; min-width: 0; }
      .mg-row-title { font: 500 12.5px/18px var(--sn-sans); color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-tag { flex: none; padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/14px var(--sn-sans); }
      .mg-row-tag.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .mg-row-sub { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mg-row-metric { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
      .mg-mem { font: 600 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); white-space: nowrap; }
      .mg-mini-bar { display: block; width: 52px; height: 3px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .mg-mini-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transition: transform 320ms var(--sn-ease-out-strong); }
      .mg-row-act { display: flex; align-items: center; justify-content: flex-end; }
      .mg-row-act .sn-btn { min-width: 48px; padding: 0 9px; }
      .mg-row-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 48px; height: 24px; padding: 0 6px; border-radius: 7px; background: transparent; color: var(--sn-label3); font: 400 11px/1 var(--sn-sans); white-space: nowrap; }

      /* 用量概览：顶部下拉栏 + 3 联 Sparkline KPI + 53×7 高密热力图 + 模型健康时间线 + 双环形分布 */
      .keel-filter-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      .keel-date-btn {
        all: unset; box-sizing: border-box;
        display: inline-flex; align-items: center; height: 28px; padding: 0 9px; border-radius: var(--sn-r-full);
        font: 400 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
        cursor: pointer; user-select: none; white-space: nowrap;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), box-shadow 140ms var(--sn-ease-out), transform 110ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-date-btn:hover { background: var(--sn-pill-bg); color: var(--sn-label); } }
      .keel-date-btn:active { transform: scale(.97); }
      .keel-date-btn.is-active, .keel-date-btn.is-custom { background: var(--sn-pill-bg); color: var(--sn-label); font-weight: 500; }
      .keel-date-btn.is-active { box-shadow: inset 0 0 0 1px var(--sn-line-control); }

      /* Satin 原生日期范围选择器（严格复刻 picker.css：双向微动效、零闪烁实心起止圆、连续范围带与月份速选） */
      .sn-pk-panel {
        position: fixed; z-index: 9998; padding: 12px; border-radius: 16px;
        background: var(--sn-overlay);
        -webkit-backdrop-filter: blur(22px) saturate(180%); backdrop-filter: blur(22px) saturate(180%);
        box-shadow: var(--sn-menu-shadow); color: var(--sn-label);
        transform-origin: top left; opacity: 0; scale: .96; translate: 0 -6px;
        pointer-events: none; visibility: hidden;
        transition: opacity 150ms var(--sn-ease-out), scale 150ms var(--sn-ease-out), translate 150ms var(--sn-ease-out), visibility 0s linear 150ms;
      }
      .sn-pk-panel.is-up { transform-origin: bottom left; translate: 0 6px; }
      .sn-pk-panel.is-open {
        opacity: 1; scale: 1; translate: 0 0; pointer-events: auto; visibility: visible;
        transition: opacity 160ms var(--sn-ease-out), scale 220ms var(--sn-ease-out-strong), translate 220ms var(--sn-ease-out-strong), visibility 0s;
      }
      .sn-pk-range { display: flex; flex-direction: column; gap: 10px; }
      .sn-pk-panel.is-multi .sn-pk-range { flex-direction: row; gap: 12px; }
      .sn-pk-presets {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px;
        padding-bottom: 10px; border-bottom: 1px solid var(--sn-line);
      }
      .sn-pk-panel.is-multi .sn-pk-presets {
        grid-template-columns: 1fr; align-content: start; gap: 2px; width: 102px; flex: none;
        padding-bottom: 0; padding-right: 12px; border-bottom: 0; border-right: 1px solid var(--sn-line);
      }
      .sn-pk-presets button {
        all: unset; box-sizing: border-box; height: 28px; padding: 0 8px; border-radius: 8px;
        display: flex; align-items: center; justify-content: center;
        font: 400 12px/1 var(--sn-sans); color: var(--sn-label2); cursor: pointer; white-space: nowrap;
        transition: background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
      }
      .sn-pk-panel.is-multi .sn-pk-presets button { justify-content: flex-start; height: 30px; padding: 0 10px; font-size: 12.5px; }
      @media (hover: hover) { .sn-pk-presets button:hover { background: var(--sn-row-hover); color: var(--sn-label); } }
      .sn-pk-presets button:active { transform: scale(.96); }
      .sn-pk-presets button.sn-on { background: var(--sn-pill-bg); color: var(--sn-label); font-weight: 500; }

      .sn-cal { width: 252px; user-select: none; }
      .sn-cal.sn-multi { width: auto; }
      .sn-cal-body { display: flex; gap: 20px; }
      .sn-cal-pane { width: 252px; }
      .sn-cal-hd { display: flex; align-items: center; gap: 2px; height: 32px; margin-bottom: 4px; }
      .sn-cal-hd .sn-grow { flex: 1; }
      .sn-cal-ph { display: grid; grid-template-columns: 28px 1fr 28px; align-items: center; height: 32px; margin-bottom: 4px; }
      .sn-cal-ph .sn-cal-t { text-align: center; font: 600 13.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .sn-cal-title {
        all: unset; display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 6px 0 8px; border-radius: 8px;
        font: 600 13.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer; font-variant-numeric: tabular-nums;
        transition: background-color 120ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-cal-title:hover { background: var(--sn-row-hover); } }
      .sn-cal-title .sn-ic { width: 13px; height: 13px; color: var(--sn-label3); transition: transform 200ms var(--sn-ease-out-strong); }
      .sn-cal.sn-months .sn-cal-title .sn-ic { transform: rotate(180deg); }
      .sn-cal-wk {
        display: grid; grid-template-columns: repeat(7, 36px); height: 26px; align-items: center; text-align: center;
        font: 400 11.5px/1 var(--sn-sans); color: var(--sn-label3); transition: opacity 120ms var(--sn-ease-out);
      }
      .sn-cal.sn-months .sn-cal-wk { opacity: 0; }
      .sn-cal-vp { position: relative; height: 216px; overflow: hidden; }
      .sn-cal-grid { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(7, 36px); grid-auto-rows: 36px; }
      .sn-cal-grid .sn-d {
        all: unset; position: relative; isolation: isolate; display: grid; place-items: center;
        font: 400 12.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer; font-variant-numeric: tabular-nums;
      }
      .sn-cal-grid .sn-d::before {
        content: ""; position: absolute; inset: 2px; border-radius: 50%;
        transition: background-color 120ms var(--sn-ease-out), scale 180ms var(--sn-ease-out-strong);
      }
      .sn-cal-grid .sn-d > span { position: relative; }
      @media (hover: hover) { .sn-cal-grid .sn-d:hover:not(.sn-dis)::before { background: var(--sn-pill-bg); } }
      .sn-cal-grid .sn-d.sn-out { color: var(--sn-label3); opacity: .62; }
      .sn-cal.sn-multi .sn-cal-grid .sn-d.sn-out { visibility: hidden; pointer-events: none; }
      .sn-cal-grid .sn-d.sn-today > span::after {
        content: ""; position: absolute; left: 50%; bottom: -5px; width: 3px; height: 3px;
        margin-left: -1.5px; border-radius: 50%; background: currentColor;
      }
      .sn-cal-grid .sn-d.sn-dis { color: var(--sn-label3); opacity: .3; cursor: not-allowed; }
      .sn-cal-grid .sn-d::after {
        content: ""; position: absolute; z-index: -1; left: 0; right: 0; top: 2px; bottom: 2px;
        background: var(--sn-pill-bg); opacity: 0;
      }
      .sn-cal-grid .sn-d.sn-in::after { opacity: 1; }
      .sn-cal-grid .sn-d.sn-a::after { left: 50%; opacity: 1; }
      .sn-cal-grid .sn-d.sn-b::after { right: 50%; opacity: 1; }
      .sn-cal-grid .sn-d.sn-a.sn-b::after { opacity: 0; }
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-in::after,
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-a::after,
      .sn-cal.sn-pv .sn-cal-grid .sn-d.sn-b::after { opacity: .52; }
      .sn-cal.sn-settle .sn-cal-grid .sn-d::after { transition: opacity 120ms var(--sn-ease-out); }
      .sn-cal-grid .sn-d.sn-sel { color: var(--sn-canvas); font-weight: 600; }
      .sn-cal-grid .sn-d.sn-sel::before { box-shadow: inset 0 0 0 20px var(--sn-label); }
      .sn-cal-grid .sn-d.sn-sel.sn-d-pop::before { animation: sn-d-pop 150ms var(--sn-ease-out); }
      .sn-cal-grid .sn-d.sn-hv::before { box-shadow: inset 0 0 0 1.5px var(--sn-label), inset 0 0 0 20px var(--sn-raised); }
      @keyframes sn-d-pop { from { scale: .9; } }
      .sn-cal-mv {
        position: absolute; inset: 0; display: grid; grid-template-columns: repeat(3, 1fr); grid-auto-rows: 1fr; gap: 6px; padding: 4px 0;
        background: var(--sn-raised); opacity: 0; scale: .96; pointer-events: none;
        transition: opacity 120ms var(--sn-ease-out), scale 0s linear 120ms;
      }
      .sn-cal.sn-months .sn-cal-mv {
        opacity: 1; scale: 1; pointer-events: auto;
        transition: opacity 160ms var(--sn-ease-out), scale 220ms var(--sn-ease-out-strong);
      }
      .sn-cal-mv button {
        all: unset; display: grid; place-items: center; border-radius: 8px;
        font: 400 12.5px/1 var(--sn-sans); color: var(--sn-label); cursor: pointer;
        transition: background-color 120ms var(--sn-ease-out), transform 100ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-cal-mv button:hover:not(:disabled) { background: var(--sn-pill-bg); } }
      .sn-cal-mv button.sn-cur { background: var(--sn-accent); color: var(--sn-on-primary); font-weight: 500; }
      .sn-cal-mv button.sn-now { box-shadow: inset 0 0 0 1px var(--sn-line-control); }
      .sn-cal-mv button:disabled { opacity: .32; cursor: not-allowed; }
      .sn-pk-foot {
        display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 10px;
        border-top: 1px solid var(--sn-line);
      }
      .sn-pk-foot .sn-grow { flex: 1; }
      .sn-pk-foot .sn-note {
        font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums;
        color: var(--sn-label2); white-space: nowrap; transition: color 120ms var(--sn-ease-out);
      }
      .sn-pk-foot .sn-note.sn-pv { color: var(--sn-label3); }
      .sn-pk-panel .sn-btn:disabled { opacity: .38; cursor: not-allowed; pointer-events: none; }

      .keel-kpi-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
      .keel-kpi-card { background: var(--sn-kpi-bg); padding: 14px 16px 12px; gap: 6px; }
      .keel-kpi-hd { display: flex; align-items: center; justify-content: space-between; font: 500 12px/16px var(--sn-sans); color: var(--sn-label3); }
      .keel-kpi-ic { color: var(--sn-accent); opacity: .78; display: grid; place-items: center; }
      .keel-kpi-big { font: 600 26px/30px var(--sn-sans); letter-spacing: -.025em; font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .keel-kpi-lines { display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; }
      .keel-kpi-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-kpi-line b { font-weight: 600; }
      .keel-dot-stat { display: inline-flex; align-items: center; gap: 4px; }
      .keel-dot-stat i { width: 5px; height: 5px; border-radius: 50%; flex: none; }
      .keel-dot-stat.is-ok { color: var(--sn-success); } .keel-dot-stat.is-ok i { background: var(--sn-success); }
      .keel-dot-stat.is-err { color: var(--sn-danger); } .keel-dot-stat.is-err i { background: var(--sn-danger); }
      .keel-spark { display: block; width: 100%; height: 34px; margin-top: auto; }

      /* 53×7 高密满铺热力图（严格 1:1 正方形防压扁；窄栏支持平滑横滑停靠最新时段） */
      .keel-hm-wrap { position: relative; overflow-x: auto; scrollbar-width: none; }
      .keel-hm-wrap::-webkit-scrollbar { display: none; }
      .keel-hm-stage { display: flex; flex-direction: column; gap: 7px; width: 100%; min-width: 632px; }
      .keel-hm-grid { display: grid; grid-template-rows: repeat(7, minmax(0, 1fr)); grid-auto-flow: column; grid-auto-columns: minmax(9px, 1fr); gap: 3px; width: 100%; }
      .keel-hm-sq { aspect-ratio: 1 / 1; width: 100%; border-radius: 2.5px; background: var(--sn-hm-0); transition: background-color 260ms var(--sn-ease-out), transform 120ms var(--sn-ease-out); cursor: pointer; }
      .keel-hm-sq[data-lv="1"] { background: var(--sn-hm-1); }
      .keel-hm-sq[data-lv="2"] { background: var(--sn-hm-2); }
      .keel-hm-sq[data-lv="3"] { background: var(--sn-hm-3); }
      .keel-hm-sq[data-lv="4"] { background: var(--sn-hm-4); }
      @media (hover: hover) { .keel-hm-sq:hover { transform: scale(1.2); } }
      .keel-hm-axis { display: flex; align-items: center; justify-content: space-between; font: 400 10.5px/14px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }

      /* 模型健康时间线（宽屏单行等比方格，窄栏自动拆双行独占全宽防挤成条形码） */
      .keel-hl-list { display: flex; flex-direction: column; gap: 10px; }
      .keel-hl-row { display: grid; grid-template-columns: minmax(118px, 158px) minmax(0, 1fr) 38px; align-items: center; gap: 10px; }
      .keel-hl-model { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; min-width: 0; font: 500 12px/18px var(--sn-sans); color: var(--sn-label); cursor: pointer; padding: 2px 4px; margin: -2px -4px; border-radius: 6px; transition: background-color 120ms var(--sn-ease-out); }
      .keel-hl-model span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      @media (hover: hover) { .keel-hl-model:hover { background: var(--sn-row-hover); } }
      .keel-hl-rail { display: grid; grid-template-columns: repeat(32, minmax(0, 1fr)); gap: 3px; align-items: center; }
      .keel-hl-sq { aspect-ratio: 1 / 1; width: 100%; max-height: 15px; border-radius: 3px; background: var(--sn-hl-0); transition: transform 110ms var(--sn-ease-out); cursor: pointer; }
      .keel-hl-sq[data-st="ok"] { background: var(--sn-hl-ok); }
      .keel-hl-sq[data-st="drop"] { background: var(--sn-hl-drop); }
      .keel-hl-sq[data-st="err"] { background: var(--sn-hl-err); }
      .keel-hl-sq[data-st="warn"] { background: var(--sn-hl-drop); }
      @media (hover: hover) { .keel-hl-sq:hover { transform: scale(1.18); } }
      .keel-hl-pct { text-align: right; font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2); }

      /* 双环形分布卡 */
      .keel-dist-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .keel-dist-body { display: grid; grid-template-columns: 108px minmax(0, 1fr); align-items: center; gap: 16px; }
      .keel-ring-box { position: relative; width: 108px; height: 108px; flex: none; }
      .keel-ring-box svg { display: block; width: 100%; height: 100%; }
      .keel-ring-seg { cursor: pointer; transition: opacity 140ms var(--sn-ease-out); }
      @media (hover: hover) { .keel-ring-seg:hover { opacity: .82; } }
      .keel-ring-mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; text-align: center; padding: 12px; }
      .keel-ring-mid b { font: 600 15px/18px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); max-width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-ring-mid b.is-tight { font-size: 12px; }
      .keel-ring-mid span { font: 400 10px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-dist-list { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .keel-dist-row { all: unset; box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr) auto 38px; align-items: center; gap: 8px; padding: 5px 8px; margin: 0 -8px; border-radius: 7px; cursor: pointer; font: 400 12px/18px var(--sn-sans); color: var(--sn-label); transition: background-color 120ms var(--sn-ease-out); }
      @media (hover: hover) { .keel-dist-row:hover { background: var(--sn-row-hover); } }
      .keel-dist-m { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .keel-dist-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
      .keel-dist-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
      .keel-dist-val { font-weight: 500; font-variant-numeric: tabular-nums; color: var(--sn-label); text-align: right; white-space: nowrap; }
      .keel-dist-pct { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--sn-label3); text-align: right; white-space: nowrap; }
      .keel-dist-empty { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); }

      /* 高密度账号额度卡片（当前主角卡 + 历史账号响应卡片） */
      .keel-q-sec-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 2px; }
      .keel-q-sec-title { font: 600 13px/18px var(--sn-sans); color: var(--sn-label); }
      .keel-q-sync { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-qa-card { padding: 16px 18px 12px; gap: 12px; }
      .keel-qa-card.is-primary { background: var(--sn-kpi-bg); }
      .keel-qa-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .keel-qa-id { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
      .keel-qa-email { font: 600 14.5px/20px var(--sn-sans); letter-spacing: -.012em; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-qa-now { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: var(--sn-r-full); background: var(--sn-success-bg); color: var(--sn-success); font: 500 11px/15px var(--sn-sans); flex: none; }
      .keel-qa-now i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
      .keel-qa-hist { padding: 2px 7px; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10.5px/15px var(--sn-sans); flex: none; }
      .keel-qa-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .keel-qa-chip {
        display: inline-flex; align-items: center; gap: 5px;
        height: 24px; padding: 0 8px; border-radius: 6px;
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 400 11.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums; white-space: nowrap;
      }
      .keel-qa-chip b { font-weight: 600; color: var(--sn-label); }
      .keel-qa-chip b.tone-ok { color: var(--sn-success); }
      .keel-qa-chip.is-tier { background: var(--sn-tier-bg); color: var(--sn-tier-fg); font-weight: 600; padding: 0 10px; border-radius: var(--sn-r-full); }
      .keel-qa-groups { display: flex; flex-direction: column; gap: 14px; padding-top: 2px; }
      .keel-qa-group { display: flex; flex-direction: column; gap: 9px; padding-top: 12px; border-top: 1px solid var(--sn-line); }
      .keel-qa-group:first-child { padding-top: 2px; border-top: none; }
      .keel-q-head { display: flex; align-items: center; gap: 7px; }
      .keel-q-logos { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--sn-label); }
      .keel-q-name { font: 600 12.5px/18px var(--sn-sans); color: var(--sn-label); }
      .keel-q-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
      .keel-q-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .keel-q-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .keel-q-lbl { font: 500 12px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-q-meta-r { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; min-width: 0; }
      .keel-q-cd { display: inline-flex; align-items: center; gap: 3px; font: 400 11px/15px var(--sn-sans); color: var(--sn-label3); white-space: nowrap; }
      .keel-q-cost { font: 500 11.5px/15px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-q-pct { font: 600 13px/16px var(--sn-sans); color: var(--sn-label); white-space: nowrap; }
      .keel-q-pct.is-warn { color: var(--sn-warning); }
      .keel-q-pct.is-crit { color: var(--sn-danger); }
      .keel-q-track { height: 6px; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-pill-bg); overflow: hidden; }
      .keel-q-fill { display: block; height: 100%; width: 100%; border-radius: var(--sn-r-full); background: var(--sn-viz-1); transform-origin: 0 50%; transition: transform 340ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out); }
      .keel-q-fill.is-ok { background: var(--sn-success); }
      .keel-q-fill.is-warn { background: var(--sn-warning); }
      .keel-q-fill.is-crit { background: var(--sn-danger); }
      .keel-q-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); }
      .keel-q-reset { flex: none; white-space: nowrap; }
      .keel-qa-foot { display: flex; align-items: center; gap: 4px; padding-top: 8px; border-top: 1px solid var(--sn-line); margin: 0 -6px -2px; }
      .keel-qa-foot .sn-btn { height: 26px; padding: 0 8px; font-size: 11.5px; color: var(--sn-label3); }
      .keel-qa-other-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }

      /* Satin 视口锁定三段式专业请求表格页 */
      .keel-req-head { flex: none; display: flex; flex-direction: column; gap: 8px; }
      .keel-req-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 14px; font: 400 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); padding: 0 2px; }
      .keel-req-summary b { font-weight: 600; color: var(--sn-label); margin-left: 3px; }
      .keel-req-summary b.tone-ok { color: var(--sn-success); }
      .keel-req-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      #req-status-seg button.is-warn[aria-selected="true"] { color: var(--sn-warning); }
      #req-status-seg button.is-err[aria-selected="true"] { color: var(--sn-danger); }
      .keel-tbody-in { animation: keel-tbody-in 170ms var(--sn-ease-out-strong); }
      #req-tbody { transition: opacity 120ms var(--sn-ease-out); }
      #req-tbody.is-loading { opacity: .52; }
      .keel-pg-slots { display: inline-flex; align-items: center; gap: 3px; }

      /* 进程页四级会话归属与服务全景工作台（一级项目 -> 二级会话 -> 三级分类 -> 四级服务） */
      @keyframes keel-live-breathe {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: .48; transform: scale(.86); }
      }
      .keel-proc-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      .keel-sg-stack { display: flex; flex-direction: column; gap: 18px; }
      .keel-proj-sec { display: flex; flex-direction: column; gap: 8px; }
      .keel-proj-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 2px 2px; min-height: 26px; cursor: pointer; user-select: none; border-radius: 7px;
        transition: background-color 140ms var(--sn-ease-out);
      }
      .keel-proj-left { min-width: 0; flex: 1; display: inline-flex; align-items: center; gap: 7px; }
      .keel-proj-ic {
        width: 22px; height: 22px; border-radius: 6px; flex: none;
        display: inline-grid; place-items: center;
        background: var(--sn-pill-bg); color: var(--sn-label2);
      }
      .keel-proj-name { font: 600 13.5px/18px var(--sn-sans); letter-spacing: -.01em; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-proj-live {
        display: inline-flex; align-items: center; gap: 4px; flex: none;
        padding: 1.5px 7px; border-radius: var(--sn-r-full);
        background: var(--sn-accent-tint); color: var(--sn-accent);
        font: 500 10.5px/14px var(--sn-sans);
      }
      .keel-proj-live i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; animation: keel-live-breathe 2.4s ease-in-out infinite; }
      .keel-proj-dir {
        all: unset; box-sizing: border-box; width: 20px; height: 20px; border-radius: 5px;
        display: inline-grid; place-items: center; cursor: pointer; flex: none;
        color: var(--sn-label3); opacity: .45; transition: background-color 130ms, color 130ms, opacity 130ms, transform 120ms;
      }
      @media (hover: hover) {
        .keel-proj-hd:hover .keel-proj-dir { opacity: .82; }
        .keel-proj-dir:hover { background: var(--sn-pill-bg); color: var(--sn-label); opacity: 1; transform: translate(.5px, -.5px); }
      }
      .keel-proj-dir:active { transform: scale(.9); }
      .keel-proj-right { display: inline-flex; align-items: center; gap: 5px; flex: none; }
      .keel-proj-meta { font: 400 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-proj-stop { color: var(--sn-label3); }
      @media (hover: hover) { .keel-proj-stop:hover { color: var(--sn-danger-ink); background: var(--sn-danger-bg); } }
      .keel-proj-fold .sn-ic { transition: transform 220ms var(--sn-ease-out-strong); }
      .keel-proj-sec.is-collapsed .keel-proj-fold .sn-ic { transform: rotate(-90deg); }
      .keel-proj-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 240ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-proj-sec.is-collapsed .keel-proj-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-proj-drawer-in { min-height: 0; overflow: hidden; }
      .keel-proj-sessions { display: flex; flex-direction: column; gap: 8px; }
      .keel-proc-empty { padding: 30px 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--sn-label3); }
      .keel-proc-empty-title { font: 600 13.5px/19px var(--sn-sans); color: var(--sn-label); margin-top: 2px; }
      .keel-proc-empty-sub { font: 400 12px/18px var(--sn-sans); color: var(--sn-label3); max-width: 310px; }
      .keel-proc-empty .sn-btn { margin-top: 6px; }
      .keel-sg-card {
        background: var(--sn-raised); border-radius: var(--sn-r-lg);
        box-shadow: var(--sn-card-shadow); overflow: hidden;
        transition: box-shadow 180ms var(--sn-ease-out);
      }
      .keel-sg-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 10px 10px 14px; border-bottom: 1px solid var(--sn-line);
        cursor: pointer; transition: border-color 180ms var(--sn-ease-out);
      }
      .keel-sg-card.is-collapsed .keel-sg-hd { border-bottom-color: transparent; }
      .keel-sg-left { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
      .keel-sg-title-btn, .keel-sg-title-static {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; max-width: 100%;
        font: 600 13px/18px var(--sn-sans); color: var(--sn-label);
      }
      .keel-sg-title-btn {
        padding: 3px 8px 3px 6px; margin: -3px 0 -3px -6px; border-radius: 7px; cursor: pointer;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-sg-title-btn:hover { background: var(--sn-pill-bg); color: var(--sn-accent); } }
      .keel-sg-title-btn:active { transform: scale(.98); }
      .keel-sg-title-btn .sn-ic { color: var(--sn-label3); opacity: .65; transition: transform 160ms var(--sn-ease-out-strong), opacity 140ms, color 140ms; }
      @media (hover: hover) { .keel-sg-title-btn:hover .sn-ic { opacity: 1; color: var(--sn-accent); transform: translate(1.5px, -1.5px); } }
      .keel-sg-catbar {
        display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        padding-left: 13px; max-width: 100%;
        font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }
      .keel-sg-catsum { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .keel-sg-sep { opacity: .42; }
      .keel-sg-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-sg-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--sn-label3); opacity: .5; }
      .keel-sg-dot.is-run { background: var(--sn-accent); opacity: 1; box-shadow: 0 0 0 3px var(--sn-accent-tint); }
      .keel-sg-dot.is-wait { background: var(--sn-warning); opacity: 1; box-shadow: 0 0 0 3px var(--sn-warning-bg); }
      .keel-sg-dot.is-done { background: var(--sn-success); opacity: 1; }
      .keel-sg-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .keel-sg-meta { font: 400 11px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-sg-fold .sn-ic { transition: transform 220ms var(--sn-ease-out-strong); }
      .keel-sg-card.is-collapsed .keel-sg-fold .sn-ic { transform: rotate(-90deg); }
      .keel-sg-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 240ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-sg-card.is-collapsed .keel-sg-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-sg-drawer-in { min-height: 0; overflow: hidden; }
      .keel-sg-list { padding: 6px; display: flex; flex-direction: column; }
      .keel-sg-list.has-cats { padding: 4px 6px 6px; gap: 2px; }

      /* 会话内服务分类聚合小节（卡片内嵌极简节奏，零多余套娃边框） */
      .keel-cat-sec { position: relative; display: flex; flex-direction: column; }
      .keel-cat-sec + .keel-cat-sec { padding-top: 4px; margin-top: 2px; }
      .keel-cat-sec + .keel-cat-sec::before {
        content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px;
        background: var(--sn-line); pointer-events: none;
      }
      .keel-cat-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 4px 6px 2px 4px; min-height: 28px;
      }
      .keel-cat-toggle {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px;
        padding: 3px 7px 3px 5px; border-radius: 6px; cursor: pointer; min-width: 0;
        transition: background-color 130ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-cat-toggle:hover { background: var(--sn-row-hover); } }
      .keel-cat-toggle:active { transform: scale(.97); }
      .keel-cat-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .72; transition: transform 200ms var(--sn-ease-out-strong), opacity 130ms; }
      .keel-cat-sec.is-collapsed .keel-cat-chev { transform: rotate(-90deg); }
      .keel-cat-toggle:hover .keel-cat-chev { opacity: 1; color: var(--sn-label); }
      .keel-cat-dot { width: 5.5px; height: 5.5px; border-radius: 50%; flex: none; background: var(--sn-label3); }
      .keel-cat-dot.tone-web { background: var(--sn-accent); }
      .keel-cat-dot.tone-data { background: var(--sn-viz-3); }
      .keel-cat-dot.tone-build { background: var(--sn-viz-2); }
      .keel-cat-dot.tone-ai { background: var(--sn-viz-4); }
      .keel-cat-dot.tone-bg { background: var(--sn-label3); }
      .keel-cat-name { font: 600 11.5px/16px var(--sn-sans); color: var(--sn-label2); white-space: nowrap; }
      .keel-cat-cnt {
        padding: 0 5px; min-width: 16px; height: 16px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center;
        background: var(--sn-pill-bg); color: var(--sn-label3);
        font: 500 10.5px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
      }
      .keel-cat-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
      .keel-cat-meta { font: 400 11px/15px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3); white-space: nowrap; }
      .keel-cat-stop { height: 22px; padding: 0 7px; font-size: 11px; color: var(--sn-label3); }
      @media (hover: hover) { .keel-cat-stop:hover { color: var(--sn-danger-ink); background: var(--sn-danger-bg); } }
      .keel-cat-drawer { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 220ms var(--sn-ease-out-strong), opacity 170ms var(--sn-ease-out); }
      .keel-cat-sec.is-collapsed .keel-cat-drawer { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
      .keel-cat-drawer-in { min-height: 0; overflow: hidden; }
      .keel-cat-items { display: flex; flex-direction: column; }

      .keel-pt-item { position: relative; border-radius: 8px; transition: background-color 140ms var(--sn-ease-out); }
      .keel-pt-item + .keel-pt-item::before { content: ""; position: absolute; left: 10px; right: 10px; top: 0; height: 1px; background: var(--sn-line); pointer-events: none; transition: opacity 120ms; }
      @media (hover: hover) {
        .keel-pt-item:hover { background: var(--sn-row-hover); }
        .keel-pt-item:hover::before, .keel-pt-item:hover + .keel-pt-item::before { opacity: 0; }
      }
      .keel-pt-item.is-open { background: var(--sn-row-hover); }
      .keel-pt-item.is-open::before, .keel-pt-item.is-open + .keel-pt-item::before { opacity: 0; }
      .keel-pt-main { display: grid; grid-template-columns: 20px minmax(0, 1fr) 64px minmax(52px, auto); align-items: start; gap: 10px; padding: 9px 10px; cursor: pointer; }
      .keel-pt-main .mg-row-act { justify-self: end; }
      .keel-pt-logo { width: 20px; height: 20px; display: grid; place-items: center; margin-top: 1px; flex: none; }
      .keel-pt-body { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .keel-rt-tag { flex: none; padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/14px var(--sn-sans); }
      .keel-pt-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .5; margin-left: 2px; transition: transform 180ms var(--sn-ease-out-strong), opacity 140ms; }
      .keel-pt-item:hover .keel-pt-chev { opacity: .95; }
      .keel-pt-item.is-open .keel-pt-chev { transform: rotate(90deg); opacity: 1; color: var(--sn-label); }

      /* HTTP 链接胶囊与端口一键复制徽章 */
      .keel-port-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 3px; }
      .keel-port-chip {
        display: inline-flex; align-items: center; height: 22px; border-radius: var(--sn-r-full);
        font: 500 11px/1 var(--sn-mono); font-variant-numeric: tabular-nums;
        transition: background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out), transform 100ms var(--sn-ease-out), box-shadow 140ms;
      }
      .keel-port-chip.is-http {
        background: var(--sn-accent-tint); box-shadow: inset 0 0 0 1px var(--sn-accent-line);
        color: var(--sn-accent); overflow: hidden; padding: 0 2px 0 0;
      }
      .keel-port-open {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 4px;
        height: 22px; padding: 0 7px 0 8px; cursor: pointer; color: inherit;
        transition: background-color 120ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-port-open:hover { background: color-mix(in srgb, var(--sn-accent) 12%, transparent); } }
      .keel-port-open:active { transform: scale(.97); }
      .keel-port-ic {
        all: unset; box-sizing: border-box; width: 20px; height: 18px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center; cursor: pointer; color: var(--sn-label2);
        transition: background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out), transform 100ms;
      }
      @media (hover: hover) { .keel-port-ic:hover { background: color-mix(in srgb, var(--sn-accent) 15%, transparent); color: var(--sn-label); } }
      .keel-port-ic:active { transform: scale(.88); }
      .keel-port-ic.is-copied { color: var(--sn-success); background: var(--sn-success-bg); }
      .keel-port-chip.is-tcp {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px;
        height: 22px; padding: 0 8px; border-radius: var(--sn-r-full); cursor: pointer;
        background: var(--sn-pill-bg); color: var(--sn-label2);
        font: 500 11px/1 var(--sn-mono); font-variant-numeric: tabular-nums;
        transition: background-color 140ms var(--sn-ease-out), color 140ms, transform 100ms;
      }
      @media (hover: hover) { .keel-port-chip.is-tcp:hover { background: var(--sn-pill-hover); color: var(--sn-label); } }
      .keel-port-chip.is-tcp:active { transform: scale(.96); }
      .keel-port-chip.is-tcp.is-copied { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-port-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--sn-success); flex: none; }

      /* 进程平滑详情抽屉 */
      .keel-pt-detail { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms var(--sn-ease-out-strong), opacity 180ms var(--sn-ease-out); }
      .keel-pt-item.is-open .keel-pt-detail { grid-template-rows: 1fr; opacity: 1; }
      .keel-pt-detail-in { min-height: 0; overflow: hidden; padding: 0 10px; display: flex; flex-direction: column; gap: 8px; }
      .keel-pt-item.is-open .keel-pt-detail-in { padding: 2px 10px 10px 40px; }
      .keel-pt-cmd-box { background: var(--sn-detail-bg); border-radius: 8px; box-shadow: inset 0 0 0 1px var(--sn-line); padding: 7px 9px; display: flex; flex-direction: column; gap: 5px; }
      .keel-pt-cmd-hd { display: flex; align-items: center; justify-content: space-between; font: 500 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-pt-cmd { font: 400 11px/16px var(--sn-mono); color: var(--sn-label2); word-break: break-all; white-space: pre-wrap; max-height: 72px; overflow-y: auto; }
      .keel-pt-cwd-row { display: flex; align-items: center; gap: 8px; font: 400 11px/16px var(--sn-sans); min-width: 0; }
      .keel-pt-k { color: var(--sn-label3); flex: none; }
      .keel-pt-cwd { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--sn-mono); color: var(--sn-label2); }
      .keel-pt-cwd-acts { display: inline-flex; align-items: center; gap: 4px; flex: none; }
      .keel-mini-act {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 3px;
        height: 20px; padding: 0 6px; border-radius: 5px; cursor: pointer;
        font: 500 10.5px/1 var(--sn-sans); color: var(--sn-label3); background: var(--sn-pill-bg);
        transition: background-color 120ms, color 120ms, transform 100ms;
      }
      @media (hover: hover) { .keel-mini-act:hover { background: var(--sn-pill-hover); color: var(--sn-label); } }
      .keel-mini-act:active { transform: scale(.94); }
      .keel-mini-act.is-copied { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-pt-meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; }
      .keel-pt-meta-grid > div { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .keel-pt-meta-grid span { font: 400 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-pt-meta-grid b { font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-search-wrap { position: relative; flex: 1; min-width: 140px; display: flex; align-items: center; }
      .keel-search-wrap .sn-ic { position: absolute; left: 9px; color: var(--sn-label3); pointer-events: none; }
      .keel-search-in { width: 100%; padding-left: 28px; border-radius: var(--sn-r-full); }

      /* 撑满剩余高度的完整闭合表格板（内部独立滚动 + thead 吸顶 + 分页永久贴底） */
      .keel-tbl-board {
        flex: 1; min-height: 0; display: flex; flex-direction: column;
        border-radius: var(--sn-r-lg); background: var(--sn-raised);
        box-shadow: var(--sn-card-shadow); overflow: hidden;
      }
      .keel-tbl-sc { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
      .keel-tbl-board .sn-tbl thead th {
        position: sticky; top: 0; z-index: 4;
        background: var(--sn-raised);
        box-shadow: inset 0 -1px 0 var(--sn-line);
      }
      .keel-tbl-foot {
        flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        min-height: 44px; padding: 6px 14px; border-top: 1px solid var(--sn-line);
        background: var(--sn-raised);
        font: 400 12px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label3);
      }
      .keel-foot-left { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
      .keel-foot-cnt { white-space: nowrap; }
      .keel-size-btn { height: 26px; padding: 0 8px 0 10px; font-size: 11.5px; }
      .keel-pg-nav { position: relative; display: inline-flex; align-items: center; gap: 3px; flex: none; }
      .keel-pg-thumb {
        pointer-events: none; position: absolute; top: 0; bottom: 0; left: 0; z-index: 0;
        border-radius: var(--sn-r-full); background: var(--sn-label);
        transition: transform 280ms var(--sn-ease-out-strong), width 260ms var(--sn-ease-out-strong);
      }
      .keel-pg-num, .keel-pg-arrow {
        all: unset; box-sizing: border-box; position: relative; z-index: 1;
        min-width: 28px; height: 28px; padding: 0 7px; border-radius: var(--sn-r-full);
        display: inline-grid; place-items: center; cursor: pointer;
        font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label2);
        transition: background-color 130ms var(--sn-ease-out), color 180ms var(--sn-ease-out), transform 110ms var(--sn-ease-out);
      }
      @media (hover: hover) { .keel-pg-num:hover:not(.is-cur), .keel-pg-arrow:hover:not(:disabled) { background: var(--sn-pill-bg); color: var(--sn-label); } }
      .keel-pg-num:active, .keel-pg-arrow:active:not(:disabled) { transform: scale(.9); }
      .keel-pg-num.is-cur { color: var(--sn-canvas); font-weight: 600; }
      .keel-pg-arrow:disabled { opacity: .32; cursor: default; }
      .keel-pg-ellipsis { min-width: 20px; text-align: center; color: var(--sn-label3); font-size: 12px; user-select: none; }

      .keel-col-chev { width: 28px; padding-left: 10px; padding-right: 2px; }
      .keel-col-time { width: 88px; }
      .keel-col-acct { max-width: 132px; }
      .keel-col-st { width: 80px; }
      .keel-req-acct { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sn-label2); font-size: 12px; }
      .keel-req-mcell { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .keel-req-mtxt { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
      .keel-req-main { display: inline-flex; align-items: center; gap: 5px; font-weight: 500; color: var(--sn-label); max-width: 220px; }
      .keel-req-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .keel-tier-chip { padding: 1px 5px; border-radius: 4px; background: var(--sn-pill-bg); color: var(--sn-label3); font: 500 10px/13px var(--sn-sans); flex: none; }
      .keel-req-v { color: var(--sn-label); font-weight: 500; }
      .keel-req-sub { font: 400 11px/15px var(--sn-sans); color: var(--sn-label3); font-variant-numeric: tabular-nums; }
      .keel-st-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: var(--sn-r-full); font: 500 11px/15px var(--sn-sans); white-space: nowrap; }
      .keel-st-badge i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
      .keel-st-badge.is-ok { background: var(--sn-success-bg); color: var(--sn-success); }
      .keel-st-badge.is-warn { background: var(--sn-warning-bg); color: var(--sn-warning); }
      .keel-st-badge.is-err { background: var(--sn-danger-bg); color: var(--sn-danger-ink); }
      .keel-row-chev { display: inline-grid; place-items: center; color: var(--sn-label3); opacity: .55; transition: transform 180ms var(--sn-ease-out-strong), opacity 140ms var(--sn-ease-out); }
      tr.sn-row-click:hover .keel-row-chev { opacity: 1; }
      tr.sn-detail-open .keel-row-chev { transform: rotate(90deg); opacity: 1; color: var(--sn-label); }
      .keel-req-detail-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 14px; }
      .keel-req-detail-grid > div { display: flex; flex-direction: column; gap: 1px; }
      .keel-req-detail-grid span { font: 400 10.5px/14px var(--sn-sans); color: var(--sn-label3); }
      .keel-req-detail-grid b { font: 500 11.5px/16px var(--sn-sans); font-variant-numeric: tabular-nums; color: var(--sn-label); }
      .keel-req-err { margin-top: 8px; padding: 6px 8px; border-radius: 6px; background: var(--sn-danger-bg); color: var(--sn-danger-ink); font: 400 11px/15px var(--sn-mono); word-break: break-word; }

      .keel-only-narrow { display: none; }

      /* 语义状态色最终兜底 */
      .mg-metric-val.tone-ok, .mg-mem.tone-ok, .keel-kpi-line b.tone-ok, .keel-req-sub.tone-ok, .keel-req-detail-grid b.tone-ok { color: var(--sn-success); }
      .mg-metric-val.tone-warn, .mg-mem.tone-warn, .mg-ic-naked.tone-warn, .keel-req-sub.tone-warn { color: var(--sn-warning); }
      .mg-metric-val.tone-crit, .mg-mem.tone-crit, .keel-req-sub.tone-crit, .keel-req-detail-grid b.tone-crit { color: var(--sn-danger); }

      .mg-empty { padding: 20px 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--sn-label3); font: 400 12px/18px var(--sn-sans); }

      /* 响应式断点：完美适配 380-440px 窄右侧栏 与 720-1200px 宽屏 */
      @media (max-width: 640px) {
        .keel-kpi-3 { grid-template-columns: 1fr; gap: 10px; }
        .keel-dist-grid { grid-template-columns: 1fr; gap: 10px; }
        .keel-dist-body { grid-template-columns: 102px minmax(0, 1fr); gap: 12px; }
        .keel-ring-box { width: 102px; height: 102px; }
        .keel-q-grid { grid-template-columns: 1fr; gap: 14px; }
        .keel-hl-row { grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto; gap: 6px 8px; }
        .keel-hl-model { grid-column: 1; grid-row: 1; }
        .keel-hl-pct { grid-column: 2; grid-row: 1; }
        .keel-hl-rail { grid-column: 1 / -1; grid-row: 2; gap: 2px; }
        .keel-hl-sq { border-radius: 2px; }
        .keel-col-wide { display: none; }
        .keel-col-time { width: 70px; }
        .keel-only-narrow { display: block; }
        .keel-req-main { max-width: 112px; }
        .keel-tier-chip { display: none; }
        .keel-size-dd { display: none; }
        .keel-tbl-foot { padding: 6px 10px; gap: 6px; }
        .keel-proj-hd { gap: 6px; }
        .keel-proj-meta { font-size: 11px; }
        .keel-sg-hd { padding: 9px 8px 9px 12px; }
        .keel-sg-meta { display: none; }
        .keel-cat-hd { padding: 4px 4px 2px 2px; gap: 6px; }
        .keel-cat-meta { font-size: 10.5px; }
        .keel-pt-main { grid-template-columns: 20px minmax(0, 1fr) 56px minmax(46px, auto); gap: 8px; padding: 8px; }
        .keel-pt-item.is-open .keel-pt-detail-in { padding: 2px 8px 10px 10px; }
        .keel-pt-meta-grid { grid-template-columns: 1fr; }
        .mg-tools { gap: 1px; }
        .mg-tools .sn-ibtn { width: 28px; height: 28px; }
        .sn-seg button { padding: 0 8px; font-size: 11.5px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .keel-proj-live i { animation: none; }
      }
      @media (min-width: 640px) {
        .mg-head-in { padding: 12px 24px 12px; }
        .mg-body { padding: 62px 24px 32px; }
        .mg-body.is-table-view { padding: 60px 24px 16px; }
      }
    }
  </style>
</head>
<body>
  ${MODEL_BRAND_DEFS_SVG}
  <div class="mg-shell">
    <header id="mg-head" class="mg-head">
      <div class="mg-head-in">
        <div id="nav-seg" class="sn-seg" role="tablist" aria-label="Keel 视图切换">
          <span class="sn-thumb" aria-hidden="true"></span>
          <button type="button" role="tab" data-tab="usage" aria-selected="${safeTab === 'usage'}">用量</button>
          <button type="button" role="tab" data-tab="requests" aria-selected="${safeTab === 'requests'}">请求</button>
          <button type="button" role="tab" data-tab="quota" aria-selected="${safeTab === 'quota'}">额度</button>
          <button type="button" role="tab" data-tab="monitor" aria-selected="${safeTab === 'monitor'}"><span>监控</span><span id="tab-alert-dot" class="mg-tab-dot" data-status="HEALTHY" hidden aria-hidden="true"></span></button>
          <button type="button" role="tab" data-tab="processes" aria-selected="${safeTab === 'processes'}">进程</button>
        </div>
        <div class="mg-tools">
          <button id="btn-refresh" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="立即刷新" aria-label="立即刷新">${icons.refresh}</button>
          <button id="btn-settings" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="Keel 设置" aria-label="Keel 设置">${icons.settings}</button>
          <span id="tools-close-sep" class="mg-tools-sep" hidden aria-hidden="true"></span>
          <button id="btn-close-drawer" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="关闭面板" aria-label="关闭面板" hidden>${icons.xClose}</button>
        </div>
      </div>
    </header>

    <main id="mg-body" class="mg-body${safeTab === 'requests' ? ' is-table-view' : ''}">
      <!-- 页签 1：监控 -->
      <section id="pane-monitor" class="mg-pane is-narrow" role="tabpanel"${safeTab !== 'monitor' ? ' hidden' : ''}>
        <div id="alert-card" class="mg-alert-card" hidden>
          <button id="alert-toggle" type="button" class="sn-item mg-alert-hd" aria-expanded="false">
            ${icons.warning}
            <span id="alert-text" class="mg-alert-txt"></span>
            <span id="alert-more" class="mg-alert-more"></span>
            <span class="mg-alert-chev">${icons.chevronDown}</span>
          </button>
          <div class="mg-alert-drawer"><div class="mg-alert-drawer-in"><div id="alert-list" class="mg-alert-list"></div></div></div>
        </div>

        <div class="mg-card">
          <div class="mg-hero-top">
            <span class="mg-kicker">应用总内存</span>
            <span id="hero-swap" class="mg-swap-note">虚拟内存 --</span>
          </div>
          <div class="mg-hero-row">
            <div class="mg-hero-left">
              <span id="hero-total-num" class="mg-hero-num">--</span>
              <span id="hero-total-unit" class="mg-hero-unit">MB</span>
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
              <button id="leg-task-row" type="button" class="sn-item mg-legend-item" data-part="task" hidden>
                <span class="mg-legend-left"><span class="mg-swatch task"></span><span id="leg-task-name" class="mg-legend-name">派生任务</span></span>
                <span id="leg-task" class="mg-legend-val">--</span>
              </button>
            </div>
          </div>
        </div>

        <div class="mg-card mg-health-card">
          <div class="mg-metric-row">
            <span class="mg-ic-naked">${icons.cpu}</span>
            <div class="mg-metric-content">
              <div class="mg-metric-top"><span class="mg-metric-name">核心引擎增速</span><span id="m-ls-val" class="mg-metric-val">--</span></div>
              <div class="mg-metric-sub"><span id="m-ls-sub" class="mg-metric-sub-left">--</span><button id="m-ls-limit" type="button" class="sn-item mg-limit-link">--</button></div>
            </div>
          </div>
          <div class="mg-metric-row">
            <span class="mg-ic-naked">${icons.folder}</span>
            <div class="mg-metric-content">
              <div class="mg-metric-top"><span class="mg-metric-name">文件打开数</span><span id="m-fd-val" class="mg-metric-val">--</span></div>
              <div class="mg-meter"><span id="m-fd-bar" class="mg-meter-fill"></span></div>
              <div class="mg-metric-sub"><span id="m-fd-sub" class="mg-metric-sub-left">--</span><span id="m-fd-closed" class="mg-metric-sub-right">--</span></div>
            </div>
          </div>
          <div class="mg-metric-row">
            <span class="mg-ic-naked">${icons.bolt}</span>
            <div class="mg-metric-content">
              <div class="mg-metric-top"><span class="mg-metric-name">Keel 微核开销</span><span id="m-self-val" class="mg-metric-val tone-ok">--</span></div>
              <div class="mg-metric-sub"><span id="m-rpc-sub" class="mg-metric-sub-left">--</span><span class="mg-metric-sub-right">v${escapeHtml(version)}</span></div>
            </div>
          </div>
        </div>

        <div class="mg-card">
          <div class="mg-chart-head"><span class="mg-sec-label">历史趋势</span><span id="chart-readout" class="mg-chart-readout">--</span></div>
          <div class="keel-chart-layout">
            <div id="chart-box" class="mg-chart-box"></div>
            <div id="chart-axis-y" class="keel-chart-y"></div>
          </div>
          <div id="chart-axis-x" class="keel-axis-x"></div>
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

      <!-- 页签 2：会话进程管理工作台（一级项目 -> 二级会话 -> 三级服务/端口 + 系统底层守护） -->
      <section id="pane-processes" class="mg-pane" style="max-width:860px;" role="tabpanel"${safeTab !== 'processes' ? ' hidden' : ''}>
        <div class="keel-proc-bar">
          <div id="proc-scope-seg" class="sn-seg keel-seg-sm" role="tablist" aria-label="进程视图筛选">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-proc-sc="system" aria-selected="false">系统进程</button>
            <button type="button" role="tab" data-proc-sc="sessions" aria-selected="true">会话服务</button>
            <button type="button" role="tab" data-proc-sc="ports" aria-selected="false">端口服务</button>
          </div>
          <div class="keel-search-wrap">${icons.search}<input id="proc-search-in" class="sn-input keel-search-in" type="search" placeholder="搜索项目、会话或端口…" aria-label="筛选进程"/></div>
        </div>
        <div id="proc-stage" class="keel-tab-stage">
          <div id="proc-session-groups" class="keel-sg-stack"></div>
          <div id="proc-core-group" class="mg-group" hidden>
            <div class="mg-group-hd"><span class="mg-group-title">系统核心进程</span><span id="core-summary" class="mg-group-meta">--</span></div>
            <div id="core-list" class="mg-list-card"></div>
          </div>
          <div id="proc-sidecar-group" class="mg-group" hidden>
            <div class="mg-group-hd"><span class="mg-group-title">插件后台服务</span><span id="sidecar-summary" class="mg-group-meta">--</span></div>
            <div id="sidecar-list" class="mg-list-card"></div>
          </div>
          <div id="proc-heap-group" class="mg-group" hidden>
            <div class="mg-group-hd"><span class="mg-group-title">渲染窗口 JS 堆</span><span id="heap-summary" class="mg-group-meta">--</span></div>
            <div id="heap-list" class="mg-list-card"></div>
          </div>
          <div id="proc-sys-empty" class="mg-card" hidden><div class="keel-proc-empty">${icons.emptyActivity}<div class="keel-proc-empty-title">没有匹配筛选条件的系统进程</div><div class="keel-proc-empty-sub">尝试更换进程名、窗口标题或 PID 关键词</div></div></div>
        </div>
      </section>

      <!-- 页签 3：用量概览 -->
      <section id="pane-usage" class="mg-pane" role="tabpanel"${safeTab !== 'usage' ? ' hidden' : ''}>
        <div id="usage-content" style="display:flex;flex-direction:column;gap:14px;"></div>
      </section>

      <!-- 页签 4：模型额度 -->
      <section id="pane-quota" class="mg-pane" role="tabpanel"${safeTab !== 'quota' ? ' hidden' : ''}>
        <div id="quota-content" style="display:flex;flex-direction:column;gap:14px;"></div>
      </section>

      <!-- 页签 5：独立请求表格（视口锁定三段式） -->
      <section id="pane-requests" class="mg-pane is-table-pane" role="tabpanel"${safeTab !== 'requests' ? ' hidden' : ''}>
        <div id="requests-content" style="flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;"></div>
      </section>
    </main>

    <div id="keel-tip" class="sn-tip" role="tooltip"></div>
    <div id="keel-ch-tip" class="sn-ch-tip" aria-hidden="true"></div>
    <div id="keel-dp-panel" class="sn-pk-panel" role="dialog" aria-label="选择日期范围" aria-hidden="true"></div>
  </div>
  <script>${renderHostThemeSyncScript()}\n${clientScript}</script>
</body>
</html>`;
}

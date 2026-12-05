import { escapeHtml } from '../../core/format.ts';
import { MODEL_BRAND_DEFS_SVG } from '../foundation/index.ts';

export interface AuxTemplateParams {
  safeTab: string;
  version: string;
  icons: Record<string, string>;
  loaderArc: string;
  loaderMatrix: string;
  fullCss: string;
  fullScript: string;
}

export function renderAuxPanelTemplate(params: AuxTemplateParams): string {
  const { safeTab, version, icons, loaderArc, loaderMatrix, fullCss, fullScript } = params;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Keel</title>
  <script src="/preload.js"></script>
  <style>
    ${fullCss}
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
          <button id="btn-settings" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="Keel 设置" aria-label="Keel 设置">${icons.settings}<span id="settings-upd-dot" class="mg-upd-dot" hidden aria-hidden="true"></span></button>
          <span id="tools-close-sep" class="mg-tools-sep" hidden aria-hidden="true"></span>
          <button id="btn-close-drawer" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="关闭面板" aria-label="关闭面板" hidden>${icons.xClose}</button>
        </div>
      </div>
    </header>

    <main id="mg-body" class="mg-body${safeTab === 'requests' ? ' is-table-view' : ''}">
      <div id="cdp-banner" class="mg-cdp-banner" hidden>
        <div class="mg-cdp-body">
          <span class="mg-cdp-ic">${icons.warning}</span>
          <div class="mg-cdp-copy">
            <div class="mg-cdp-title">宿主界面增强暂未连接</div>
            <div id="cdp-banner-sub" class="mg-cdp-sub">当前 Antigravity 未开启本地调试端口，下次冷启动将自动恢复。</div>
          </div>
        </div>
        <button id="btn-cdp-relaunch" type="button" class="sn-btn sn-primary sn-sm mg-cdp-btn"><span class="sn-txt">以调试模式重启</span></button>
      </div>
      <section id="pane-monitor" class="mg-pane is-narrow" role="tabpanel"${safeTab !== 'monitor' ? ' hidden' : ''}>
        <div id="monitor-skel" class="keel-tab-stage"></div>
        <div id="monitor-real" class="keel-tab-stage" hidden>
        <div id="alert-card" class="mg-alert-card" hidden>
          <div class="mg-alert-top">
            <button id="alert-toggle" type="button" class="sn-item mg-alert-hd" aria-expanded="false" aria-haspopup="dialog" aria-controls="alert-popover">
              ${icons.warning}
              <span id="alert-text" class="mg-alert-txt"></span>
              <span id="alert-more" class="mg-alert-more"></span>
              <span class="mg-alert-chev">${icons.chevronDown}</span>
            </button>
            <button id="alert-quick-act" type="button" class="sn-btn sn-soft sn-sm mg-alert-quick" hidden>
              <span class="sn-txt">一键瘦身</span>
              <span class="mg-busy-layer">${loaderArc}</span>
              <span class="mg-ok-layer">${icons.check}<span class="mg-ok-txt">已完成</span></span>
            </button>
          </div>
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
          <button id="btn-reload-hub" type="button" class="sn-btn sn-primary" data-tip="关闭后台闲置预览页并重载主界面，清空 Blink/Skia 渲染缓存（不断后台会话与任务）">
            <span class="sn-txt">重载界面释放</span>
            <span class="mg-busy-layer">${loaderArc}<span>重载中</span></span>
            <span class="mg-ok-layer">${icons.check}<span class="mg-ok-txt">已释放</span></span>
          </button>
          <button id="btn-restart-app" type="button" class="sn-btn sn-secondary" data-tip="平滑重启 Antigravity 与核心引擎，释放数 GB 引擎内存与泄漏句柄并生效新限额">
            <span class="sn-txt">重启应用释放</span>
            <span class="mg-busy-layer">${loaderMatrix}<span>重启中</span></span>
            <span class="mg-ok-layer">${icons.check}<span class="mg-ok-txt">重启中</span></span>
          </button>
        </div>
        </div>
      </section>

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
          <div id="proc-skel" class="keel-tab-stage" hidden></div>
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
            <div class="mg-group-hd"><span class="mg-group-title">渲染窗口 JS 堆</span><span style="display:inline-flex;align-items:center;gap:8px;"><span id="heap-summary" class="mg-group-meta">--</span><span id="heap-idle-act"></span></span></div>
            <div id="heap-list" class="mg-list-card"></div>
          </div>
          <div id="proc-sys-empty" class="mg-card" hidden><div class="keel-proc-empty">${icons.emptyActivity}<div class="keel-proc-empty-title">没有匹配筛选条件的系统进程</div><div class="keel-proc-empty-sub">尝试更换进程名、窗口标题或 PID 关键词</div></div></div>
        </div>
      </section>

      <section id="pane-usage" class="mg-pane" role="tabpanel"${safeTab !== 'usage' ? ' hidden' : ''}>
        <div id="usage-content" style="display:flex;flex-direction:column;gap:14px;"></div>
      </section>

      <section id="pane-quota" class="mg-pane" role="tabpanel"${safeTab !== 'quota' ? ' hidden' : ''}>
        <div id="quota-content" style="display:flex;flex-direction:column;gap:14px;"></div>
      </section>

      <section id="pane-requests" class="mg-pane is-table-pane" role="tabpanel"${safeTab !== 'requests' ? ' hidden' : ''}>
        <div id="requests-content" style="flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;"></div>
      </section>
    </main>

    <div id="keel-tip" class="sn-tip" role="tooltip"></div>
    <div id="keel-ch-tip" class="sn-ch-tip" aria-hidden="true"></div>
    <div id="keel-dp-panel" class="sn-pk-panel" role="dialog" aria-label="选择日期范围" aria-hidden="true"></div>
    <div id="alert-popover" class="mg-alert-pop" role="dialog" aria-label="运行提醒详情" aria-hidden="true">
      <div class="mg-alert-pop-hd">
        <span id="alert-pop-dot" class="mg-alert-pop-dot"></span>
        <span id="alert-pop-title" class="mg-alert-pop-title">运行提醒</span>
        <span id="alert-pop-badge" class="mg-alert-pop-badge" hidden></span>
        <button id="alert-pop-close" type="button" class="sn-btn sn-ghost sn-ibtn mg-alert-pop-x" aria-label="关闭提醒详情">${icons.x}</button>
      </div>
      <div id="alert-list" class="mg-alert-list"></div>
    </div>
    <div id="keel-toast" class="keel-toast" role="status" aria-live="polite" aria-hidden="true"></div>
  </div>
  <script>${fullScript}</script>
</body>
</html>`;
}

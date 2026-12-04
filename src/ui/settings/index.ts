import { escapeHtml } from '../../core/format.ts';
import { renderFoundationCss, renderHostThemeSyncScript, renderIcon, renderLoader } from '../foundation/index.ts';
import { renderSettingsClientScript } from './client.ts';
import { renderSettingsCss } from './styles.ts';

export interface SettingsViewOptions {
  authToken?: string;
  version?: string;
  embedded?: boolean;
}

export function renderSettingsViewHtml({
  authToken = '',
  version = '0.1.0',
  embedded = false
}: SettingsViewOptions = {}): string {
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
  const clientScript = renderSettingsClientScript({ authToken, icons, loaderArc, version });

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Keel 设置</title>
  <script src="/preload.js"></script>
  <style>
    ${renderFoundationCss()}
    ${renderSettingsCss(embedded)}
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
            <button type="button" role="tab" data-cat-tab="enhance" aria-selected="false">增强</button>
            <button type="button" role="tab" data-cat-tab="appearance" aria-selected="false">外观</button>
          </div>
        </div>
        <p class="st-lead">按需加载的 Antigravity 统一微核：内存守护、会话聚光灯、增量用量与工作区增强，关闭即零占用。</p>
      </div>
    </header>

    <div id="st-scroll" class="st-scroll">
      <div class="st-wrap">
        <main id="settings-root" style="display:flex;flex-direction:column;gap:16px;">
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

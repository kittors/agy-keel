import {
  MODEL_BRAND_SVGS,
  RUNTIME_LOGO_SVGS,
  renderFoundationCss,
  renderHostThemeSyncScript,
  renderIcon,
  renderLoader
} from '../foundation/index.ts';
import { renderAuxClientBootstrapScript } from './client-bootstrap.ts';
import { renderAuxClientDatePickerScript } from './client-datepicker.ts';
import { renderAuxClientInteractionsScript } from './client-interactions.ts';
import { renderAuxClientMonitorActionsScript } from './client-monitor-actions.ts';
import { renderAuxClientMonitorScript } from './client-monitor.ts';
import { renderAuxClientMotionScript } from './client-motion.ts';
import { renderAuxClientProcessesCardsScript } from './client-processes-cards.ts';
import { renderAuxClientProcessesScript } from './client-processes.ts';
import { renderAuxClientQuotaScript } from './client-quota.ts';
import { renderAuxClientRequestsScript } from './client-requests.ts';
import { renderAuxClientSkeletonsScript } from './client-skeletons.ts';
import { renderAuxClientUsageChartsScript } from './client-usage-charts.ts';
import { renderAuxClientUsageScript } from './client-usage.ts';
import { renderAuxClientUtilsScript } from './client-utils.ts';
import { renderAuxPanelTemplate } from './html-template.ts';
import { renderAuxAnalyticsCss } from './styles-analytics.ts';
import { renderAuxDatePickerCss } from './styles-datepicker.ts';
import { renderAuxLayoutCss } from './styles-layout.ts';
import { renderAuxProcessesCss } from './styles-processes.ts';

export interface AuxPanelOptions {
  authToken?: string;
  version?: string;
  initialTab?: string;
}

export function renderAuxPanelHtml({
  authToken = '',
  version = '0.1.0',
  initialTab = 'usage'
}: AuxPanelOptions = {}): string {
  const safeTab = ['usage', 'requests', 'quota', 'monitor', 'processes'].includes(initialTab) ? initialTab : 'usage';
  const icons: Record<string, string> = {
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
    renderAuxClientUtilsScript(clientBoot),
    renderAuxClientMotionScript(),
    renderAuxClientSkeletonsScript(),
    renderAuxClientInteractionsScript(),
    renderAuxClientDatePickerScript(),
    renderAuxClientMonitorActionsScript(),
    renderAuxClientMonitorScript(),
    renderAuxClientProcessesCardsScript(),
    renderAuxClientProcessesScript(),
    renderAuxClientUsageChartsScript(),
    renderAuxClientUsageScript(),
    renderAuxClientQuotaScript(),
    renderAuxClientRequestsScript(),
    renderAuxClientBootstrapScript(),
    '})();'
  ].join('\n');

  const fullCss = [
    renderFoundationCss(),
    '@layer satin {',
    renderAuxLayoutCss(),
    renderAuxDatePickerCss(),
    renderAuxAnalyticsCss(),
    renderAuxProcessesCss(),
    '}'
  ].join('\n');

  return renderAuxPanelTemplate({
    safeTab,
    version,
    icons,
    loaderArc,
    loaderMatrix,
    fullCss,
    fullScript: `${renderHostThemeSyncScript()}\n${clientScript}`
  });
}

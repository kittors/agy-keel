import { humanizePageTarget } from '../../core/cdp-protocol.ts';

export { humanizePageTarget };

export interface PageTargetMeta {
  title: string;
  kindLabel: string;
  icon: string;
}

export function classifyPageTargetMeta(target: { title?: string; url?: string; kind?: string } = {}): PageTargetMeta {
  const title = humanizePageTarget(target);
  const rawUrl = String(target.url || '');
  const kind = String(target.kind || '').toLowerCase();
  if (/plugin:\/\//i.test(rawUrl) || kind === 'plugin-view' || kind === 'keel-panel') {
    return { title, kindLabel: '插件面板', icon: 'blocks' };
  }
  if (kind === 'antigravity-hub' || /^https:\/\/127\.0\.0\.1:\d+\//.test(rawUrl)) {
    return { title, kindLabel: '主窗口', icon: 'monitor' };
  }
  if (/^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost):(\d+)/i.test(rawUrl)) {
    return { title, kindLabel: '本地预览', icon: 'compass' };
  }
  return { title, kindLabel: '内嵌视图', icon: 'compass' };
}

export function renderHostThemeSyncScript(): string {
  return `
    (function () {
      function parseLum(raw) {
        if (!raw) return null;
        const s = raw.trim();
        let r, g, b;
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
        if (hex) {
          const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
          r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
        } else {
          const m = /rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)/i.exec(s);
          if (!m) return null;
          r = Number(m[1]); g = Number(m[2]); b = Number(m[3]);
        }
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }
      function syncTheme() {
        const urlTheme = new URLSearchParams(location.search).get('theme');
        if (urlTheme === 'light' || urlTheme === 'dark') {
          document.documentElement.dataset.theme = urlTheme;
          return;
        }
        const root = document.documentElement;
        let next = 'light';
        if (root.classList.contains('dark')) next = 'dark';
        else if (root.classList.contains('light')) next = 'light';
        else {
          const bg = getComputedStyle(root).getPropertyValue('--background').trim();
          const lum = parseLum(bg);
          if (lum !== null) next = lum < 0.45 ? 'dark' : 'light';
          else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) next = 'dark';
        }
        if (root.dataset.theme !== next) root.dataset.theme = next;
      }
      syncTheme();
      if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', syncTheme);
      window.addEventListener('message', ev => {
        const msg = ev?.data;
        if (msg && msg.type === 'theme-change' && msg.payload?.cssVariables) {
          for (const [k, v] of Object.entries(msg.payload.cssVariables)) {
            document.documentElement.style.setProperty(k, v);
          }
          setTimeout(syncTheme, 0);
        }
      });
    })();
  `;
}

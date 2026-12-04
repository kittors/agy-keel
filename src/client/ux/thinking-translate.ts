import type { KeelClientBoot } from '../types.d.ts';

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const STYLE_ID = 'agy-keel-translate-css';
  const TRANS_ATTR = 'data-keel-tr-box';
  const DONE_ATTR = 'data-keel-tr-key';

  let inflight = 0;
  const MAX_CONCURRENCY = 2;
  const pendingQueue: Array<{ host: HTMLElement; text: string; key: string }> = [];
  const queuedKeys = new Set<string>();
  const localCache = new Map<string, string>();

  const isMostlyEnglish = (text: string): boolean => {
    const clean = text.replace(/`[^`]+`/g, '').replace(/https?:\/\/\S+/g, '').trim();
    if (clean.length < 24 || clean.length > 3600) return false;
    const latin = (clean.match(/[A-Za-z]/g) || []).length;
    const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
    if (cjk > latin * 0.45) return false;
    return latin >= 18 && (latin / Math.max(1, clean.replace(/\s+/g, '').length)) >= 0.45;
  };

  const renderTranslatedBox = (host: HTMLElement, translated: string, key: string): void => {
    if (!host.isConnected) return;
    host.setAttribute(DONE_ATTR, key);
    let box = host.nextElementSibling as HTMLElement | null;
    if (!box || !box.hasAttribute(TRANS_ATTR)) {
      box = document.createElement('div');
      box.setAttribute(TRANS_ATTR, '1');
      box.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      box.className = 'keel-tr-box';
      host.insertAdjacentElement('afterend', box);
    }
    box.innerHTML = `<span class="keel-tr-badge">译</span><span class="keel-tr-txt">${translated.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`;
  };

  const pumpQueue = (): void => {
    while (inflight < MAX_CONCURRENCY && pendingQueue.length > 0) {
      const job = pendingQueue.shift()!;
      if (!job.host.isConnected) { queuedKeys.delete(job.key); continue; }
      const hit = localCache.get(job.key);
      if (hit) {
        queuedKeys.delete(job.key);
        renderTranslatedBox(job.host, hit, job.key);
        continue;
      }
      inflight++;
      void api.apiFetch<{ ok?: boolean; translated?: string }>('/api/ux/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: job.text, targetLang: 'zh-CN' })
      }).then(res => {
        if (res?.ok && res.translated) {
          if (localCache.size > 200) localCache.clear();
          localCache.set(job.key, res.translated);
          renderTranslatedBox(job.host, res.translated, job.key);
        }
      }).finally(() => {
        inflight = Math.max(0, inflight - 1);
        queuedKeys.delete(job.key);
        pumpQueue();
      });
    }
  };

  const scanThinkingNodes = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.thinkingTranslate) {
      document.querySelectorAll(`[${TRANS_ATTR}]`).forEach(el => el.remove());
      return;
    }
    api.injectStyle(STYLE_ID, `
      .keel-tr-box{margin:4px 0 8px;padding:6px 10px;border-radius:8px;border:1px solid var(--border,rgba(128,128,128,.18));background:color-mix(in srgb,var(--secondary,rgba(128,128,128,.08)) 65%,transparent);color:var(--foreground,#0f172a);font-size:12px;line-height:1.55;display:flex;align-items:flex-start;gap:7px;}
      .keel-tr-badge{flex:none;margin-top:2px;padding:0 5px;border-radius:4px;background:color-mix(in srgb,var(--primary,#2563eb) 14%,transparent);color:var(--primary,#2563eb);font-size:10px;font-weight:600;line-height:16px;}
      .keel-tr-txt{min-width:0;word-break:break-word;opacity:.92;}
    `);

    const containers = document.querySelectorAll<HTMLElement>(
      'main details[open], main [data-testid*="thought"], main [data-testid*="thinking"], main [class*="thought"], main [class*="thinking"], main summary'
    );
    let enqueued = 0;
    for (const root of containers) {
      if (enqueued >= 6) break;
      if (root.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)) continue;
      const targets = root.tagName === 'SUMMARY'
        ? [root]
        : [...root.querySelectorAll<HTMLElement>('p, li, summary')];
      for (const node of targets) {
        if (enqueued >= 6) break;
        if (node.closest('pre, code') || node.querySelector(`[${TRANS_ATTR}]`)) continue;
        const text = (node.textContent || '').trim();
        if (!isMostlyEnglish(text)) continue;
        const key = `${text.length}:${text.slice(0, 64)}`;
        if (node.getAttribute(DONE_ATTR) === key || queuedKeys.has(key)) continue;
        queuedKeys.add(key);
        pendingQueue.push({ host: node, text, key });
        enqueued++;
      }
    }
    if (enqueued > 0) pumpQueue();
  };

  api.registerSlice('ux-translate', {
    init(_a, boot) { scanThinkingNodes(boot); },
    onState(_s, boot) { scanThinkingNodes(boot); },
    onTick(_s, boot) { scanThinkingNodes(boot); },
    dispose() {
      pendingQueue.length = 0;
      queuedKeys.clear();
      document.querySelectorAll(`[${TRANS_ATTR}]`).forEach(el => el.remove());
      document.querySelectorAll(`[${DONE_ATTR}]`).forEach(el => el.removeAttribute(DONE_ATTR));
      api.injectStyle(STYLE_ID, '');
    }
  });
}

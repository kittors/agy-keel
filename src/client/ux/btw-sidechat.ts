import type { KeelClientBoot } from '../types.d.ts';

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const STYLE_ID = 'agy-keel-btw-css';
  const PANEL_ID = 'agy-keel-btw-panel';
  let keyListener: ((e: KeyboardEvent) => void) | null = null;
  let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let busy = false;

  const currentConvId = (): string => {
    const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '');
    return m ? m[1] : '';
  };

  const esc = (s: string): string => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');

  const clearComposerInput = (el: HTMLElement): void => {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, '');
      else el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      try {
        document.execCommand('selectAll', false);
        document.execCommand('delete', false);
      } catch {}
    }
  };

  const renderPanelBody = (statusHtml = ''): void => {
    const body = document.querySelector<HTMLElement>(`#${PANEL_ID} .keel-btw-body`);
    if (!body) return;
    const rows = history.map(m =>
      `<div class="keel-btw-msg is-${m.role}"><div class="keel-btw-bubble">${esc(m.content)}</div></div>`
    ).join('');
    body.innerHTML = (rows || '<div class="keel-btw-empty">输入任意临时支线问题，不影响当前主会话上下文。</div>') + statusHtml;
    body.scrollTop = body.scrollHeight;
  };

  const ensurePanel = (): HTMLElement => {
    api.injectStyle(STYLE_ID, `
      #${PANEL_ID}{position:fixed;right:20px;bottom:84px;z-index:10010;width:380px;max-width:calc(100vw - 32px);max-height:520px;display:flex;flex-direction:column;border-radius:14px;border:1px solid var(--border,rgba(128,128,128,.22));background:var(--popover,var(--background,#fff));color:var(--foreground,#0f172a);box-shadow:0 16px 44px rgba(0,0,0,.18);backdrop-filter:blur(16px);overflow:hidden;font-size:12.5px;}
      #${PANEL_ID} .keel-btw-hd{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid var(--border,rgba(128,128,128,.16));font-weight:600;}
      #${PANEL_ID} .keel-btw-hd-l{display:inline-flex;align-items:center;gap:6px;}
      #${PANEL_ID} .keel-btw-pill{padding:1px 6px;border-radius:999px;font-size:10.5px;background:color-mix(in srgb,var(--primary,#2563eb) 14%,transparent);color:var(--primary,#2563eb);}
      #${PANEL_ID} .keel-btw-acts{display:inline-flex;gap:4px;}
      #${PANEL_ID} .keel-btw-ibtn{border:0;background:transparent;color:var(--muted-foreground,#64748b);padding:3px 7px;border-radius:6px;cursor:pointer;font-size:11.5px;}
      #${PANEL_ID} .keel-btw-ibtn:hover{background:var(--secondary,rgba(128,128,128,.14));color:var(--foreground,#0f172a);}
      #${PANEL_ID} .keel-btw-body{flex:1;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px;min-height:140px;max-height:340px;}
      #${PANEL_ID} .keel-btw-empty{color:var(--muted-foreground,#64748b);font-size:12px;padding:14px 4px;text-align:center;}
      #${PANEL_ID} .keel-btw-msg{display:flex;}
      #${PANEL_ID} .keel-btw-msg.is-user{justify-content:flex-end;}
      #${PANEL_ID} .keel-btw-bubble{max-width:88%;padding:7px 10px;border-radius:10px;line-height:1.5;word-break:break-word;}
      #${PANEL_ID} .keel-btw-msg.is-user .keel-btw-bubble{background:color-mix(in srgb,var(--primary,#2563eb) 14%,transparent);color:var(--foreground,#0f172a);}
      #${PANEL_ID} .keel-btw-msg.is-assistant .keel-btw-bubble{background:var(--secondary,rgba(128,128,128,.1));}
      #${PANEL_ID} .keel-btw-note{padding:8px 10px;border-radius:9px;border:1px solid var(--border,rgba(128,128,128,.2));font-size:11.5px;color:var(--muted-foreground,#64748b);display:flex;flex-direction:column;gap:6px;}
      #${PANEL_ID} .keel-btw-foot{display:flex;gap:6px;padding:8px 10px;border-top:1px solid var(--border,rgba(128,128,128,.16));}
      #${PANEL_ID} .keel-btw-inp{flex:1;min-width:0;padding:6px 9px;border:1px solid var(--border,rgba(128,128,128,.22));border-radius:8px;background:var(--background,#fff);color:var(--foreground,#0f172a);font-size:12px;outline:none;}
      #${PANEL_ID} .keel-btw-inp:focus{border-color:var(--primary,#2563eb);}
      #${PANEL_ID} .keel-btw-send{padding:6px 11px;border:0;border-radius:8px;background:var(--primary,#2563eb);color:var(--primary-foreground,#fff);font-size:12px;font-weight:500;cursor:pointer;}
      #${PANEL_ID} .keel-btw-send:disabled{opacity:.5;cursor:wait;}
    `);
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.setAttribute('data-agy-ext-root', api.EXT_ROOT);
    panel.innerHTML = `
      <div class="keel-btw-hd">
        <span class="keel-btw-hd-l"><span>/btw 支线问答</span><span class="keel-btw-pill">不污染主会话</span></span>
        <span class="keel-btw-acts">
          <button type="button" class="keel-btw-ibtn" data-btw-act="clear">清空</button>
          <button type="button" class="keel-btw-ibtn" data-btw-act="close">关闭</button>
        </span>
      </div>
      <div class="keel-btw-body"></div>
      <div class="keel-btw-foot">
        <input type="text" class="keel-btw-inp" placeholder="继续支线追问…" />
        <button type="button" class="keel-btw-send">发送</button>
      </div>`;
    panel.querySelector('[data-btw-act="clear"]')?.addEventListener('click', () => { history = []; renderPanelBody(); });
    panel.querySelector('[data-btw-act="close"]')?.addEventListener('click', () => { panel?.remove(); });
    const inp = panel.querySelector<HTMLInputElement>('.keel-btw-inp')!;
    const sendBtn = panel.querySelector<HTMLButtonElement>('.keel-btw-send')!;
    const submitFollowup = (): void => {
      const q = inp.value.trim();
      if (!q || busy) return;
      inp.value = '';
      void askQuestion(q);
    };
    sendBtn.addEventListener('click', submitFollowup);
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitFollowup(); }
      else if (e.key === 'Escape') panel?.remove();
    });
    document.body.appendChild(panel);
    return panel;
  };

  const askQuestion = async (question: string): Promise<void> => {
    const panel = ensurePanel();
    const sendBtn = panel.querySelector<HTMLButtonElement>('.keel-btw-send');
    const prevHist = [...history];
    history.push({ role: 'user', content: question });
    busy = true;
    if (sendBtn) sendBtn.disabled = true;
    renderPanelBody('<div class="keel-btw-msg is-assistant"><div class="keel-btw-bubble" style="opacity:.65;">正在思考…</div></div>');

    const res = await api.apiFetch<{ ok?: boolean; answer?: string; needConfig?: boolean; error?: string }>('/api/ux/btw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, conversationId: currentConvId(), history: prevHist })
    });
    busy = false;
    if (sendBtn) sendBtn.disabled = false;

    if (res?.ok && res.answer) {
      history.push({ role: 'assistant', content: res.answer });
      renderPanelBody();
      return;
    }

    const tipHtml = res?.needConfig
      ? '<div class="keel-btw-note"><span>尚未配置轻模型端点，请前往「Keel 设置 · 增强」填写任意 OpenAI 兼容接口（如 Ollama / DeepSeek / OpenAI）。</span><div><button type="button" class="keel-btw-ibtn" data-btw-open-settings="1">打开增强设置</button></div></div>'
      : `<div class="keel-btw-note"><span>${esc(res?.error || '支线问答请求失败')}</span></div>`;
    renderPanelBody(tipHtml);
    panel.querySelector('[data-btw-open-settings]')?.addEventListener('click', () => {
      api.openNativeSettingsToKeel('enhance');
    });
  };

  const bind = (boot: KeelClientBoot | null): void => {
    if (keyListener) { document.removeEventListener('keydown', keyListener, true); keyListener = null; }
    if (!boot?.config?.ux?.btwSideChat) {
      document.getElementById(PANEL_ID)?.remove();
      return;
    }
    keyListener = e => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target || target.closest(`#${PANEL_ID}`)) return;
      const isComposer = Boolean(
        target.closest('[data-testid="agent-input-box"]')
        || target.matches('[aria-label="Message input"], [data-agy-original-aria-label="Message input"]')
      );
      if (!isComposer) return;
      const raw = (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
        ? target.value
        : (target.innerText || target.textContent || '')).trim();
      const m = /^\/btw\s+([\s\S]+)$/i.exec(raw);
      if (!m) return;
      e.preventDefault();
      e.stopPropagation();
      clearComposerInput(target);
      void askQuestion(m[1].trim());
    };
    document.addEventListener('keydown', keyListener, true);
  };

  api.registerSlice('ux-btw', {
    init(_a, boot) { bind(boot); },
    onState(_s, boot) { bind(boot); },
    dispose() {
      if (keyListener) { document.removeEventListener('keydown', keyListener, true); keyListener = null; }
      document.getElementById(PANEL_ID)?.remove();
      api.injectStyle(STYLE_ID, '');
      history = [];
    }
  });
}

import type { KeelClientBoot } from '../types.d.ts';

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const STYLE_ID = 'agy-keel-sess-actions-css';
  const TOAST_ID = 'agy-keel-ux-toast';
  const FORK_ATTR = 'data-keel-fork-btn';
  const EDIT_ATTR = 'data-keel-edit-btn';
  const EDITOR_ATTR = 'data-keel-inline-editor';

  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showHint = (msg: string): void => {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 2400);
  };

  interface HostConvService {
    forkConversation?: (req: Record<string, unknown>) => Promise<Record<string, unknown>>;
    revertToCascadeStep?: (req: Record<string, unknown>) => Promise<unknown>;
    sendUserCascadeMessage?: (req: Record<string, unknown>) => Promise<unknown>;
  }

  const findConvService = (): HostConvService | null => {
    const root = document.getElementById('root') || document.body?.firstElementChild;
    if (!root) return null;
    const fk = Object.keys(root).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
    if (!fk) return null;
    const q: Array<Record<string, unknown>> = [(root as unknown as Record<string, Record<string, unknown>>)[fk]];
    for (let i = 0; i < q.length && i < 1400; i++) {
      const n = q[i];
      if (!n) continue;
      const v = (n.memoizedProps as Record<string, Record<string, unknown>> | undefined)?.value;
      if (v && (typeof v.forkConversation === 'function' || typeof v.revertToCascadeStep === 'function')) {
        return v as HostConvService;
      }
      if (n.child) q.push(n.child as Record<string, unknown>);
      if (n.sibling) q.push(n.sibling as Record<string, unknown>);
    }
    return null;
  };

  const readTurnMetaFromEl = (el: Element): { cascadeId: string; stepIndex: number | null } => {
    let cascadeId = '';
    let stepIndex: number | null = null;
    const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    if (fk) {
      let n: Record<string, unknown> | null = (el as unknown as Record<string, Record<string, unknown>>)[fk] || null;
      for (let depth = 0; n && depth < 18; depth++) {
        const p = n.memoizedProps as Record<string, unknown> | undefined;
        if (p && typeof p === 'object') {
          if (!cascadeId && typeof p.cascadeId === 'string' && p.cascadeId) cascadeId = p.cascadeId;
          if (stepIndex === null) {
            if (typeof p.userStepIndex === 'number' && Number.isInteger(p.userStepIndex)) stepIndex = p.userStepIndex;
            else if (typeof p.stepIndex === 'number' && Number.isInteger(p.stepIndex)) stepIndex = p.stepIndex;
            else if (Array.isArray(p.steps) && p.steps.length > 0) {
              const last = p.steps[p.steps.length - 1] as Record<string, unknown> | undefined;
              const idx = last?.stepIndex ?? last?.index;
              if (typeof idx === 'number' && Number.isInteger(idx)) stepIndex = idx;
            }
          }
        }
        if (cascadeId && stepIndex !== null) break;
        n = (n.return as Record<string, Record<string, unknown>> | null) || null;
      }
    }
    if (!cascadeId) {
      const m = /\/c\/([a-zA-Z0-9_-]{6,64})/.exec(location.pathname || '');
      if (m) cascadeId = m[1];
    }
    return { cascadeId, stepIndex };
  };

  const navigateConv = (id: string): void => {
    const to = `/c/${encodeURIComponent(id)}`;
    const { router } = api.getHostHandles();
    if (router?.navigate) { try { router.navigate({ to }); return; } catch {} }
    try { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); } catch {}
  };

  const extractCleanUserText = (stepEl: Element): string => {
    const clone = stepEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(`[data-agy-ext-root="${api.EXT_ROOT}"], button`).forEach(x => x.remove());
    return (clone.innerText || clone.textContent || '').replace(/(?:just now|\d+[smhd] ago)$/i, '').trim();
  };

  const fillComposerAndSubmit = (text: string, autoSend: boolean): boolean => {
    const box = document.querySelector<HTMLElement>(
      '[data-testid="agent-input-box"] [contenteditable="true"], [aria-label="Message input"], [data-agy-original-aria-label="Message input"], form textarea'
    );
    if (!box) return false;
    box.focus();
    if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement) {
      const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(box, text);
      else box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      try {
        document.execCommand('selectAll', false);
        document.execCommand('insertText', false, text);
      } catch {}
    }
    if (autoSend) {
      setTimeout(() => {
        const sendBtn = document.querySelector<HTMLButtonElement>(
          '[data-testid="agent-input-box"] button[type="submit"], button[aria-label*="Send"], button[aria-label*="发送"]'
        );
        if (sendBtn && !sendBtn.disabled) {
          sendBtn.click();
        } else {
          box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        }
      }, 120);
    }
    return true;
  };

  const triggerFork = async (btn: HTMLButtonElement): Promise<void> => {
    if (btn.disabled) return;
    const meta = readTurnMetaFromEl(btn);
    if (!meta.cascadeId) { showHint('未识别当前会话 ID'); return; }
    const svc = findConvService();
    if (!svc?.forkConversation) { showHint('当前窗口暂未就绪分支接口'); return; }

    btn.disabled = true;
    try {
      const payload: Record<string, unknown> = { cascadeId: meta.cascadeId };
      if (meta.stepIndex !== null) {
        payload.stepIndex = meta.stepIndex;
        payload.forkAtStepIndex = meta.stepIndex;
      }
      const res = await svc.forkConversation(payload);
      const nextId = String(res?.cascadeId || res?.conversationId || res?.forkedCascadeId || (res?.response as Record<string, unknown> | undefined)?.cascadeId || '');
      if (nextId) {
        showHint('已创建分支会话，正在切换');
        navigateConv(nextId);
      } else {
        showHint('已发起分支请求，请在左侧栏查看新会话');
      }
    } catch {
      showHint('创建分支失败，当前版本可能限制从此节点分支');
    } finally {
      btn.disabled = false;
    }
  };

  const openInlineEditor = (stepEl: HTMLElement): void => {
    if (stepEl.parentElement?.querySelector(`[${EDITOR_ATTR}]`)) return;
    const origText = extractCleanUserText(stepEl);
    const meta = readTurnMetaFromEl(stepEl);

    const wrap = document.createElement('div');
    wrap.setAttribute(EDITOR_ATTR, '1');
    wrap.setAttribute('data-agy-ext-root', api.EXT_ROOT);
    wrap.className = 'keel-ed-box';
    wrap.innerHTML = `
      <textarea class="keel-ed-ta" rows="3" spellcheck="false"></textarea>
      <div class="keel-ed-foot">
        <span class="keel-ed-tip">Cmd/Ctrl + Enter 提交重新生成 · Esc 取消</span>
        <div class="keel-ed-acts">
          <button type="button" class="keel-ed-btn" data-ed-act="cancel">取消</button>
          <button type="button" class="keel-ed-btn is-primary" data-ed-act="submit">修改并重新生成</button>
        </div>
      </div>`;
    const ta = wrap.querySelector<HTMLTextAreaElement>('.keel-ed-ta')!;
    ta.value = origText;

    const close = (): void => { wrap.remove(); };
    const submit = async (): Promise<void> => {
      const nextText = ta.value.trim();
      if (!nextText) return;
      const submitBtn = wrap.querySelector<HTMLButtonElement>('[data-ed-act="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const svc = findConvService();
      let reverted = false;
      if (svc?.revertToCascadeStep && meta.cascadeId && meta.stepIndex !== null) {
        try {
          await svc.revertToCascadeStep({ cascadeId: meta.cascadeId, stepIndex: meta.stepIndex });
          reverted = true;
        } catch {}
      }
      close();
      if (reverted) {
        setTimeout(() => {
          fillComposerAndSubmit(nextText, true);
          showHint('已回溯该轮并重新生成');
        }, 260);
      } else {
        fillComposerAndSubmit(nextText, false);
        showHint('已将修改后的消息填入输入框，可按回车发送');
      }
    };

    wrap.querySelector('[data-ed-act="cancel"]')?.addEventListener('click', close);
    wrap.querySelector('[data-ed-act="submit"]')?.addEventListener('click', () => { void submit(); });
    ta.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); }
    });

    stepEl.insertAdjacentElement('afterend', wrap);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  };

  const buildCss = (): string => `
    [${FORK_ATTR}]{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:var(--muted-foreground,#64748b);cursor:pointer;transition:background-color 120ms ease-out,color 120ms ease-out,transform 100ms ease-out;}
    [${FORK_ATTR}]:hover{background:var(--secondary,rgba(128,128,128,.12));color:var(--foreground,#0f172a);}
    [${FORK_ATTR}]:active{transform:scale(.92);}
    [${FORK_ATTR}]:disabled{opacity:.45;cursor:wait;}
    [${EDIT_ATTR}]{display:inline-flex;align-items:center;gap:4px;margin-left:6px;padding:2px 7px;border:0;border-radius:6px;background:transparent;color:var(--muted-foreground,#64748b);font-size:11px;cursor:pointer;opacity:0;transition:opacity 130ms ease-out,background-color 120ms ease-out,color 120ms ease-out;}
    [data-testid="user-input-step"]:hover [${EDIT_ATTR}], [${EDIT_ATTR}]:focus-visible{opacity:1;}
    [${EDIT_ATTR}]:hover{background:var(--secondary,rgba(128,128,128,.14));color:var(--foreground,#0f172a);}
    .keel-ed-box{margin:8px 0 12px;padding:10px;border-radius:12px;border:1px solid var(--border,rgba(128,128,128,.24));background:var(--card,var(--background,#fff));box-shadow:0 8px 24px rgba(0,0,0,.09);}
    .keel-ed-ta{width:100%;min-height:76px;resize:vertical;padding:8px 10px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:8px;background:var(--background,#fff);color:var(--foreground,#0f172a);font:400 13px/1.5 inherit;outline:none;box-sizing:border-box;}
    .keel-ed-ta:focus{border-color:var(--primary,#2563eb);}
    .keel-ed-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;flex-wrap:wrap;}
    .keel-ed-tip{font-size:11px;color:var(--muted-foreground,#64748b);}
    .keel-ed-acts{display:inline-flex;gap:6px;}
    .keel-ed-btn{padding:5px 11px;border:1px solid var(--border,rgba(128,128,128,.22));border-radius:7px;background:transparent;color:var(--foreground,#0f172a);font-size:12px;font-weight:500;cursor:pointer;}
    .keel-ed-btn:hover{background:var(--secondary,rgba(128,128,128,.12));}
    .keel-ed-btn.is-primary{border-color:transparent;background:var(--primary,#2563eb);color:var(--primary-foreground,#fff);}
    .keel-ed-btn.is-primary:hover{filter:brightness(1.06);}
  `;

  const syncDom = (boot: KeelClientBoot | null): void => {
    const ux = boot?.config?.ux;
    if (!ux || (!ux.responseBranch && !ux.messageEdit)) {
      document.querySelectorAll(`[${FORK_ATTR}], [${EDIT_ATTR}], [${EDITOR_ATTR}]`).forEach(el => el.remove());
      return;
    }
    api.injectStyle(STYLE_ID, buildCss());

    // 1) 在回复操作栏挂载「从此处分支」按钮
    if (ux.responseBranch) {
      const bars = [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Good response"], button[aria-label="赞"]')]
        .map(b => b.parentElement)
        .filter((el): el is HTMLElement => Boolean(el));
      for (const bar of bars) {
        if (bar.querySelector(`[${FORK_ATTR}]`)) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute(FORK_ATTR, '1');
        btn.setAttribute('data-agy-ext-root', api.EXT_ROOT);
        btn.setAttribute('aria-label', '从此回复创建分支会话');
        btn.setAttribute('title', '从此回复创建分支会话');
        btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M6 9v6"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>';
        btn.addEventListener('click', e => { e.stopPropagation(); void triggerFork(btn); });
        bar.appendChild(btn);
      }
    } else {
      document.querySelectorAll(`[${FORK_ATTR}]`).forEach(el => el.remove());
    }

    // 2) 在已发用户消息上挂载原位编辑按钮
    if (ux.messageEdit) {
      const steps = document.querySelectorAll<HTMLElement>('[data-testid="user-input-step"]');
      for (const stepEl of steps) {
        if (stepEl.querySelector(`[${EDIT_ATTR}]`)) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute(EDIT_ATTR, '1');
        btn.setAttribute('data-agy-ext-root', api.EXT_ROOT);
        btn.textContent = '编辑';
        btn.title = '原位编辑该消息并重新生成';
        btn.addEventListener('click', e => { e.stopPropagation(); openInlineEditor(stepEl); });
        const copyBtn = stepEl.querySelector<HTMLElement>('button[aria-label="Copy"], button[aria-label="复制"]');
        if (copyBtn?.parentElement) copyBtn.parentElement.appendChild(btn);
        else stepEl.appendChild(btn);
      }
    } else {
      document.querySelectorAll(`[${EDIT_ATTR}], [${EDITOR_ATTR}]`).forEach(el => el.remove());
    }
  };

  api.registerSlice('ux-session-actions', {
    init(_a, boot) { syncDom(boot); },
    onState(_s, boot) { syncDom(boot); },
    onTick(_s, boot) { syncDom(boot); },
    dispose() {
      if (toastTimer) clearTimeout(toastTimer);
      document.querySelectorAll(`[${FORK_ATTR}], [${EDIT_ATTR}], [${EDITOR_ATTR}]`).forEach(el => el.remove());
      api.injectStyle(STYLE_ID, '');
    }
  });
}

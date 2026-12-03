(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const STYLE_ID = 'agy-keel-ux-css';
  const CUSTOM_STYLE_ID = 'agy-keel-custom-css';
  let baseTitle = document.title.replace(/^\(\d+\)\s*/, '');
  let pasteListener = null;

  function buildUxCss(ux = {}) {
    const rules = [];
    if (ux.compactLayout) {
      rules.push(`
        main article, [class*="markdown"], [class*="message-content"] { line-height: 1.46 !important; }
        main article p, [class*="markdown"] p { margin-top: 0.45em !important; margin-bottom: 0.45em !important; }
      `);
    }
    if (ux.keepTurnOutline) {
      rules.push(`.conversation-navigator.invisible { visibility: visible !important; opacity: 0.85 !important; pointer-events: auto !important; }`);
    }
    if (ux.customFont) {
      const weight = ux.customFontWeight ? `font-weight: ${ux.customFontWeight} !important;` : '';
      rules.push(`body { font-family: ${JSON.stringify(ux.customFont)}, -apple-system, BlinkMacSystemFont, sans-serif !important; ${weight} }`);
    }
    if (ux.userBubbleTint) {
      const color = ux.userBubbleColor || '#2F75C3';
      const alpha = Math.max(8, Math.min(60, Number(ux.userBubbleStrength) || 18));
      rules.push(`[data-role="user"], [class*="user-message"] { background: color-mix(in srgb, ${color} ${alpha}%, transparent) !important; border: 1px solid color-mix(in srgb, ${color} ${Math.min(45, alpha + 12)}%, transparent) !important; border-radius: 10px; }`);
    }
    return rules.join('\n');
  }

  function syncTitleBadge(state, boot) {
    if (!boot?.config?.ux?.taskbarUnreadBadge) {
      if (/^\(\d+\)\s*/.test(document.title)) document.title = baseTitle;
      return;
    }
    const clean = document.title.replace(/^\(\d+\)\s*/, '');
    if (clean) baseTitle = clean;
    const completed = Number(state?.spotlight?.counts?.completed || 0);
    const waiting = Number(state?.spotlight?.counts?.waiting || 0);
    const badge = document.hidden ? (completed + waiting) : 0;
    const target = badge > 0 ? `(${badge}) ${baseTitle}` : baseTitle;
    if (document.title !== target) document.title = target;
  }

  function bindPasteGuard(boot) {
    if (pasteListener) {
      document.removeEventListener('paste', pasteListener, true);
      pasteListener = null;
    }
    if (!boot?.config?.ux?.pasteCollapse) return;
    const threshold = Number(boot.config.ux.pasteCollapseThreshold) || 2000;
    pasteListener = async (e) => {
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.length < threshold) return;
      const target = e.target;
      if (!target || (!target.matches('textarea') && !target.isContentEditable)) return;
      const saved = await api.apiFetch('/api/paste-attachment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text })
      });
      if (saved?.ok && saved.path) {
        e.preventDefault();
        const note = `[粘贴长文本附件: ${saved.path}]`;
        document.execCommand?.('insertText', false, note);
      }
    };
    document.addEventListener('paste', pasteListener, true);
  }

  api.registerSlice('ux', {
    init(_api, boot, state) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      api.injectStyle(CUSTOM_STYLE_ID, boot?.customCss || '');
      bindPasteGuard(boot);
      syncTitleBadge(state, boot);
    },
    onState(state, boot) {
      api.injectStyle(STYLE_ID, buildUxCss(boot?.config?.ux));
      syncTitleBadge(state, boot);
    },
    onTick(state, boot) {
      syncTitleBadge(state, boot);
    },
    dispose() {
      if (pasteListener) document.removeEventListener('paste', pasteListener, true);
      pasteListener = null;
      api.injectStyle(STYLE_ID, '');
      api.injectStyle(CUSTOM_STYLE_ID, '');
    }
  });
})();

(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const TARGET_SELECTOR = 'aside button, aside span, nav button, nav span, header button, [role="menuitem"], [role="dialog"] label, [role="dialog"] button, [role="dialog"] h2';

  function translateNodes(dict) {
    if (!dict) return;
    const nodes = document.querySelectorAll(TARGET_SELECTOR);
    for (const el of nodes) {
      if (el.closest('pre, code, article, [class*="markdown"]')) continue;
      if (el.childElementCount > 0) continue;
      const raw = (el.textContent || '').trim();
      if (!raw || raw.length > 80) continue;
      const mapped = dict[raw];
      if (mapped && mapped !== raw) {
        el.setAttribute('data-keel-i18n-orig', raw);
        el.textContent = mapped;
      }
    }
  }

  api.registerSlice('i18n', {
    init(_api, boot) { translateNodes(boot?.i18nDict); },
    onTick(_state, boot) { translateNodes(boot?.i18nDict); },
    dispose() {
      document.querySelectorAll('[data-keel-i18n-orig]').forEach(el => {
        const orig = el.getAttribute('data-keel-i18n-orig');
        if (orig) el.textContent = orig;
        el.removeAttribute('data-keel-i18n-orig');
      });
    }
  });
})();

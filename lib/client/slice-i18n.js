(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE', 'CODE', 'TEXTAREA', 'SVG', 'CANVAS', 'IFRAME', 'PATH']);
  const SKIP_ANCESTOR_SEL = 'pre, code, article, [class*="markdown"], [class*="prose"], [contenteditable="true"], [data-agy-ext-root], a[href^="/c/"]';
  const origTextMap = new Map();
  let mutateTimer = null;

  function translateDynamic(raw, dict) {
    if (dict[raw]) return dict[raw];
    let m;
    if ((m = /^(?:Show|See) all \((\d+)\)$/i.exec(raw))) return `查看全部 (${m[1]})`;
    if ((m = /^(\d+)\s+tasks?\s+running$/i.exec(raw))) return `${m[1]} 个任务运行中`;
    if ((m = /^Thought for\s+(.+)$/i.exec(raw))) return `思考用时 ${m[1]}`;
    if ((m = /^Worked for\s+(.+)$/i.exec(raw))) return `用时 ${m[1]}`;
    return null;
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.closest(SKIP_ANCESTOR_SEL)) return true;
    return false;
  }

  function translateNodes(dict) {
    if (!dict || !document.body) return;

    // 1. 翻译所有安全 UI 文本节点（兼容 Antigravity 2.0 div 侧栏、设置弹窗、菜单、输入框占位 <p>）
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (shouldSkipElement(parent)) return NodeFilter.FILTER_REJECT;
        const val = node.nodeValue;
        if (!val || val.length > 96) return NodeFilter.FILTER_SKIP;
        const trimmed = val.trim();
        if (!trimmed || !/[A-Za-z]/.test(trimmed)) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const hits = [];
    let cur;
    while ((cur = walker.nextNode())) hits.push(cur);

    for (const node of hits) {
      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      const mapped = translateDynamic(trimmed, dict);
      if (mapped && mapped !== trimmed) {
        if (!origTextMap.has(node)) origTextMap.set(node, raw);
        const lead = raw.slice(0, raw.indexOf(trimmed));
        const tail = raw.slice(raw.indexOf(trimmed) + trimmed.length);
        node.nodeValue = `${lead}${mapped}${tail}`;
      }
    }

    // 2. 翻译原生搜索框与输入框 placeholder 属性（如 "Search settings"）
    const inputs = document.querySelectorAll('input[placeholder], textarea[placeholder]');
    for (const el of inputs) {
      if (el.closest('[data-agy-ext-root]')) continue;
      const ph = (el.getAttribute('placeholder') || '').trim();
      if (!ph || !/[A-Za-z]/.test(ph)) continue;
      const mapped = translateDynamic(ph, dict);
      if (mapped && mapped !== ph) {
        if (!el.hasAttribute('data-keel-i18n-ph-orig')) {
          el.setAttribute('data-keel-i18n-ph-orig', ph);
        }
        el.setAttribute('placeholder', mapped);
      }
    }
  }

  function scheduleTranslate() {
    if (mutateTimer) return;
    mutateTimer = setTimeout(() => {
      mutateTimer = null;
      translateNodes(api.getBoot()?.i18nDict);
    }, 120);
  }

  api.registerSlice('i18n', {
    init(_api, boot) {
      api.registerFastMutate?.('i18n', scheduleTranslate);
      translateNodes(boot?.i18nDict);
    },
    onTick(_state, boot) {
      translateNodes(boot?.i18nDict);
    },
    dispose() {
      if (mutateTimer) { clearTimeout(mutateTimer); mutateTimer = null; }
      api.unregisterFastMutate?.('i18n');
      for (const [node, orig] of origTextMap.entries()) {
        try {
          if (node && node.parentNode) node.nodeValue = orig;
        } catch {}
      }
      origTextMap.clear();
      document.querySelectorAll('[data-keel-i18n-ph-orig]').forEach(el => {
        const orig = el.getAttribute('data-keel-i18n-ph-orig');
        if (orig) el.setAttribute('placeholder', orig);
        el.removeAttribute('data-keel-i18n-ph-orig');
      });
    }
  });
})();

import '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE', 'CODE', 'TEXTAREA', 'SVG', 'CANVAS', 'IFRAME', 'PATH']);
  const SKIP_SEL = 'pre,code,article,[class*="markdown"],[class*="prose"],[contenteditable="true"],[data-agy-ext-root],a[href^="/c/"],.xterm,.monaco-editor,.cm-editor,[role="log"],.code-block,.code-line,.line-content,.line-number,.notebook-cell,[data-line-number],[data-line-start],[data-line-tokens],[data-diff-type],[data-file-uri],[data-testid="csv-file-viewer"],[data-testid="code-gutter"],[data-testid="code-gutter-diff"],[data-testid="file-title-name"],[data-testid="file-title-badge"],[data-testid="commentable-content"],[data-testid="agent-message-bubble"],[data-testid="automation-instructions-markdown"],[data-testid="coordinator-card-latest-line"],[data-testid="bottom-terminal-panel-active-shell"]';
  const origMap = new Map<Node, string>();
  const extraDict: Record<string, string> = {};
  let merged: Record<string, string> | null = null;
  let lower: Record<string, string> | null = null;
  let lastRef: Record<string, string> | null | undefined = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let fullFetched = false;
  let fullFetching = false;
  let fetchRetries = 0;
  let pendingTpls: Array<readonly [string, string]> | null = null;

  const norm = (s: string): string => s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim();

  const getDict = (): Record<string, string> | null => {
    const base = api.getBoot()?.i18nDict;
    if (!base && !Object.keys(extraDict).length) return null;
    if (!merged || lastRef !== base) {
      lastRef = base;
      merged = Object.assign({}, extraDict, base || {});
      lower = {};
      for (const k in merged) {
        const nk = norm(k);
        if (nk !== k && !merged[nk]) merged[nk] = merged[k];
        if (nk.includes(' ') && nk.length >= 4) lower[nk.toLowerCase()] = merged[k];
      }
    }
    return merged;
  };

  const lookup = (raw: string, d: Record<string, string>): string | null => {
    const n = norm(raw);
    if (!n) return null;
    const h = d[n] || (n.endsWith('.') ? d[n.slice(0, -1)] : d[`${n}.`]);
    if (h) return h;
    if (lower && n.includes(' ') && n.length >= 4) {
      const l = n.toLowerCase();
      return lower[l] || (l.endsWith('.') ? lower[l.slice(0, -1)] : lower[`${l}.`]) || null;
    }
    return null;
  };

  type I18nRule = [RegExp, (m: RegExpExecArray, tr: (s: string) => string | null, isAttr?: boolean) => string];
  const extraRules: I18nRule[] = [];

  const translate = (raw: string, d: Record<string, string>, isAttr = false): string | null => {
    const exact = lookup(raw, d);
    if (exact) return exact;
    const n = norm(raw);
    const tr = (s: string): string | null => lookup(s, d);
    for (const [re, fn] of extraRules) {
      const m = re.exec(n);
      if (m) {
        const out = fn(m, tr, isAttr);
        if (out) return out;
      }
    }
    return api.matchI18nTemplate ? api.matchI18nTemplate(n, tr, isAttr) : null;
  };

  const trAttr = (el: Element, attr: string, origAttr: string, d: Record<string, string>): void => {
    const val = (el.getAttribute(attr) || '').trim();
    if (!val || val.length > 520 || !/[A-Za-z]/.test(val)) return;
    const mapped = translate(val, d, true);
    if (mapped && mapped !== val) {
      if (!el.hasAttribute(origAttr)) el.setAttribute(origAttr, val);
      el.setAttribute(attr, mapped);
    }
  };

  const isLocaleAllowed = (): boolean => {
    const lang = api.getBoot()?.config?.language;
    if (!lang || lang === 'zh-CN') return true;
    if (lang === 'en-US') return false;
    const navObj = (window as unknown as { navigator?: { language?: string; languages?: readonly string[] } }).navigator;
    const nav = navObj ? (navObj.language || (navObj.languages && navObj.languages[0]) || '') : '';
    return !nav || /^zh(?:[-_]|$)/i.test(nav);
  };

  const run = (d: Record<string, string> | null | undefined): void => {
    if (!d || !document.body || !isLocaleAllowed()) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p || SKIP_TAGS.has(p.tagName) || p.closest(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
        if ((p.getAttribute('style') || '').includes('--syntax-')) return NodeFilter.FILTER_REJECT;
        if (p.parentElement?.querySelector?.(':scope > [data-testid="file-tree-node-icon"]')) return NodeFilter.FILTER_REJECT;
        const v = node.nodeValue;
        if (!v || v.length > 520) return NodeFilter.FILTER_SKIP;
        const t = v.trim();
        return t && /[A-Za-z]/.test(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const hits: Node[] = [];
    for (let c: Node | null; (c = w.nextNode()); ) hits.push(c);
    for (const node of hits) {
      const raw = node.nodeValue || '';
      const t = raw.trim();
      const mapped = translate(t, d);
      if (mapped && mapped !== t) {
        if (!origMap.has(node)) origMap.set(node, raw);
        const i = raw.indexOf(t);
        node.nodeValue = `${raw.slice(0, i)}${mapped}${raw.slice(i + t.length)}`;
      }
    }
    document.querySelectorAll('input[placeholder],textarea[placeholder]').forEach(el => {
      if (el.closest(SKIP_SEL)) return;
      trAttr(el, 'placeholder', 'data-keel-i18n-ph-orig', d);
    });
    document.querySelectorAll('[title],[aria-label]').forEach(el => {
      if (el.closest(SKIP_SEL)) return;
      if (el.hasAttribute('title')) trAttr(el, 'title', 'data-keel-i18n-title-orig', d);
      if (el.hasAttribute('aria-label')) trAttr(el, 'aria-label', 'data-keel-i18n-aria-orig', d);
    });
  };

  const schedule = (): void => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; run(getDict()); }, 40);
  };

  const fetchFullDict = (): void => {
    if (fullFetched || fullFetching || !api.apiFetch || !isLocaleAllowed()) return;
    fullFetching = true;
    api.apiFetch<{ ok?: boolean; dict?: Record<string, string>; templates?: Array<[string, string]> }>('/api/i18n/dict')
      .then(res => {
        fullFetching = false;
        if (res && res.ok && res.dict && typeof res.dict === 'object') {
          fullFetched = true;
          if (Array.isArray(res.templates) && res.templates.length) {
            pendingTpls = res.templates;
            api.setI18nTemplates?.(res.templates);
          }
          api.mergeI18nDict?.(res.dict);
        } else if (fetchRetries++ < 2) {
          setTimeout(fetchFullDict, 1800);
        }
      })
      .catch(() => {
        fullFetching = false;
        if (fetchRetries++ < 2) setTimeout(fetchFullDict, 1800);
      });
  };

  api.mergeI18nDict = (patch: Record<string, string>) => {
    if (!patch || typeof patch !== 'object') return;
    Object.assign(extraDict, patch);
    merged = null;
    schedule();
  };

  api.getPendingI18nTemplates = () => pendingTpls;
  api.triggerI18nSweep = schedule;

  api.addI18nRules = (rules: I18nRule[]) => {
    if (!Array.isArray(rules) || !rules.length) return;
    extraRules.length = 0;
    for (const r of rules) extraRules.push(r);
    schedule();
  };

  const restoreAttr = (attr: string, origAttr: string): void => {
    document.querySelectorAll(`[${origAttr}]`).forEach(el => {
      const orig = el.getAttribute(origAttr);
      if (orig !== null) el.setAttribute(attr, orig);
      el.removeAttribute(origAttr);
    });
  };

  api.registerSlice('i18n', {
    init() {
      api.registerFastMutate?.('i18n', schedule);
      run(getDict());
      fetchFullDict();
    },
    onTick() {
      if (!fullFetched) fetchFullDict();
      run(getDict());
    },
    dispose() {
      if (timer) { clearTimeout(timer); timer = null; }
      api.unregisterFastMutate?.('i18n');
      for (const [node, orig] of origMap) try { if (node.parentNode) node.nodeValue = orig; } catch {}
      origMap.clear();
      restoreAttr('placeholder', 'data-keel-i18n-ph-orig');
      restoreAttr('title', 'data-keel-i18n-title-orig');
      restoreAttr('aria-label', 'data-keel-i18n-aria-orig');
    }
  });
}

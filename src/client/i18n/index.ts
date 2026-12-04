import '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE', 'CODE', 'TEXTAREA', 'SVG', 'CANVAS', 'IFRAME', 'PATH']);
  const SKIP_ANCESTOR_SEL = 'pre, code, article, [class*="markdown"], [class*="prose"], [contenteditable="true"], [data-agy-ext-root], a[href^="/c/"]';
  const origTextMap = new Map<Node, string>();
  const extraDict: Record<string, string> = {};
  let mergedDict: Record<string, string> | null = null;
  let lastBaseRef: Record<string, string> | null | undefined = null;
  let mutateTimer: ReturnType<typeof setTimeout> | null = null;

  const getDict = (): Record<string, string> | null => {
    const base = api.getBoot()?.i18nDict;
    if (!base && !Object.keys(extraDict).length) return null;
    if (!mergedDict || lastBaseRef !== base) {
      lastBaseRef = base;
      mergedDict = Object.assign({}, extraDict, base || {});
    }
    return mergedDict;
  };

  const lookupExact = (raw: string, dict: Record<string, string>): string | null => {
    if (dict[raw]) return dict[raw];
    const noDot = raw.endsWith('.') ? raw.slice(0, -1) : '';
    if (noDot && dict[noDot]) return dict[noDot];
    const withDot = !raw.endsWith('.') ? `${raw}.` : '';
    if (withDot && dict[withDot]) return dict[withDot];
    return null;
  };

  const translateDynamic = (raw: string, dict: Record<string, string>): string | null => {
    const exact = lookupExact(raw, dict);
    if (exact) return exact;
    let m: RegExpExecArray | null;
    if ((m = /^Show\s+(\d+)\s+More$/i.exec(raw))) return `展开其余 ${m[1]} 项`;
    if ((m = /^(?:Show|See)\s+all\s*\((\d+)\)$/i.exec(raw))) return `查看全部 (${m[1]})`;
    if ((m = /^(\d+)\s+tasks?\s+running$/i.exec(raw))) return `${m[1]} 个任务运行中`;
    if ((m = /^Thought for\s+(.+)$/i.exec(raw))) return `思考用时 ${m[1]}`;
    if ((m = /^Worked for\s+(.+)$/i.exec(raw))) return `用时 ${m[1]}`;
    if ((m = /^(\d+)\s+tools?\s+enabled$/i.exec(raw))) return `已启用 ${m[1]} 个工具`;
    if ((m = /^(\d+)\s+tools?\s+disabled$/i.exec(raw))) return `已停用 ${m[1]} 个工具`;
    if ((m = /^(\d+)\s+selected$/i.exec(raw))) return `已选 ${m[1]} 项`;
    if (/^Configure what the agent can do in local and .+ conversations\.?$/i.test(raw)) {
      return '配置智能体在本地和云端会话中可执行的操作。';
    }
    if ((m = /^When toggled on,\s+(.+?)\s+collects usage data to help Google enhance performance and features\.?$/i.exec(raw))) {
      return `开启后，${m[1]} 将收集使用数据以帮助 Google 改进性能与功能。`;
    }
    if ((m = /^Receive product updates, tips, and promotions from Google\s+(.+?)\s+via email\.?$/i.exec(raw))) {
      return `通过邮件接收来自 Google ${m[1]} 的产品更新、使用技巧与活动信息。`;
    }
    if ((m = /^Manage\s+(.+?)\s+(?:desktop|app|application)\s+settings\.?$/i.exec(raw))) {
      return `管理 ${m[1]} 应用设置。`;
    }
    if ((m = /^Choose\s+(.+?)'s Voice$/i.exec(raw))) return `选择 ${m[1]} 的语音`;
    if ((m = /^(.+?)\s+\(experimental\)$/i.exec(raw))) {
      const inner = lookupExact(m[1], dict);
      return `${inner || m[1]}（实验性）`;
    }
    if ((m = /^Organization:\s*(.+)$/i.exec(raw))) return `组织：${m[1]}`;
    if ((m = /^Project ID:\s*(.+)$/i.exec(raw))) return `项目 ID：${m[1]}`;
    if ((m = /^Your plan:\s*(.+)$/i.exec(raw))) return `当前方案：${m[1]}`;
    return null;
  };

  const shouldSkipElement = (el: Element | null): boolean => {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.closest(SKIP_ANCESTOR_SEL)) return true;
    return false;
  };

  const translateNodes = (dict: Record<string, string> | null | undefined): void => {
    if (!dict || !document.body) return;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (shouldSkipElement(parent)) return NodeFilter.FILTER_REJECT;
        const val = node.nodeValue;
        if (!val || val.length > 260) return NodeFilter.FILTER_SKIP;
        const trimmed = val.trim();
        if (!trimmed || !/[A-Za-z]/.test(trimmed)) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const hits: Node[] = [];
    let cur: Node | null;
    while ((cur = walker.nextNode())) hits.push(cur);

    for (const node of hits) {
      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      const mapped = translateDynamic(trimmed, dict);
      if (mapped && mapped !== trimmed) {
        if (!origTextMap.has(node)) origTextMap.set(node, raw);
        const idx = raw.indexOf(trimmed);
        const lead = raw.slice(0, idx);
        const tail = raw.slice(idx + trimmed.length);
        node.nodeValue = `${lead}${mapped}${tail}`;
      }
    }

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
  };

  const scheduleTranslate = (): void => {
    if (mutateTimer) return;
    mutateTimer = setTimeout(() => {
      mutateTimer = null;
      translateNodes(getDict());
    }, 100);
  };

  api.mergeI18nDict = (patch: Record<string, string>) => {
    if (!patch || typeof patch !== 'object') return;
    Object.assign(extraDict, patch);
    mergedDict = null;
    scheduleTranslate();
  };

  api.registerSlice('i18n', {
    init() {
      api.registerFastMutate?.('i18n', scheduleTranslate);
      translateNodes(getDict());
    },
    onTick() {
      translateNodes(getDict());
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
}

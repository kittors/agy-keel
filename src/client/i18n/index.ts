import '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE', 'CODE', 'TEXTAREA', 'SVG', 'CANVAS', 'IFRAME', 'PATH']);
  const SKIP_SEL = 'pre,code,article,[class*="markdown"],[class*="prose"],[contenteditable="true"],[data-agy-ext-root],a[href^="/c/"]';
  const origMap = new Map<Node, string>();
  const extraDict: Record<string, string> = {};
  let merged: Record<string, string> | null = null;
  let lower: Record<string, string> | null = null;
  let lastRef: Record<string, string> | null | undefined = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const getDict = (): Record<string, string> | null => {
    const base = api.getBoot()?.i18nDict;
    if (!base && !Object.keys(extraDict).length) return null;
    if (!merged || lastRef !== base) {
      lastRef = base;
      merged = Object.assign({}, extraDict, base || {});
      lower = {};
      for (const k in merged) if (k.length >= 4) lower[k.toLowerCase()] = merged[k];
    }
    return merged;
  };

  const lookup = (raw: string, d: Record<string, string>): string | null => {
    const n = raw.replace(/\s+/g, ' ');
    const h = d[n] || (n.endsWith('.') ? d[n.slice(0, -1)] : d[`${n}.`]);
    if (h) return h;
    if (lower && n.length >= 4) {
      const l = n.toLowerCase();
      return lower[l] || (l.endsWith('.') ? lower[l.slice(0, -1)] : lower[`${l}.`]) || null;
    }
    return null;
  };

  const RULES: Array<[RegExp, (m: RegExpExecArray, d: Record<string, string>) => string]> = [
    [/^Show\s+(\d+)\s+More$/i, m => `展开其余 ${m[1]} 项`],
    [/^(?:Show|See)\s+all\s*\((\d+)\)$/i, m => `查看全部 (${m[1]})`],
    [/^(\d+)\s+tasks?\s+running$/i, m => `${m[1]} 个任务运行中`],
    [/^(\d+)\s+files?\s+changed$/i, m => `已修改 ${m[1]} 个文件`],
    [/^(\d+)\s+subagents?\s+running$/i, m => `${m[1]} 个子代理运行中`],
    [/^Thought for\s+(.+)$/i, m => `思考用时 ${m[1]}`],
    [/^Worked for\s+(.+)$/i, m => `用时 ${m[1]}`],
    [/^(\d+)\s+tools?\s+(enabled|disabled)$/i, m => `已${m[2][0] === 'e' || m[2][0] === 'E' ? '启用' : '停用'} ${m[1]} 个工具`],
    [/^(\d+)\s+selected$/i, m => `已选 ${m[1]} 项`],
    [/^Small holiday details through\s+(.+)$/i, m => `至 ${m[1]} 的节日小装饰`],
    [/^Configure what the agent can do in local and .+ conversations\.?$/i, () => '配置智能体在本地和云端会话中可执行的操作。'],
    [/^When toggled on,\s+(.+?)\s+collects usage data to help Google enhance performance and features\.?$/i, m => `开启后，${m[1]} 将收集使用数据以帮助 Google 改进性能与功能。`],
    [/^Receive product updates, tips, and promotions from Google\s+(.+?)\s+via email\.?$/i, m => `通过邮件接收来自 Google ${m[1]} 的产品更新、使用技巧与活动信息。`],
    [/^Manage\s+(.+?)\s+(?:desktop|app|application)\s+settings\.?$/i, m => `管理 ${m[1]} 应用设置。`],
    [/^Choose\s+(.+?)'s Voice$/i, m => `选择 ${m[1]} 的语音`],
    [/^(.+?)\s+\(experimental\)$/i, (m, d) => `${lookup(m[1], d) || m[1]}（实验性）`],
    [/^(Organization|Project ID|Your plan):\s*(.+)$/i, m => `${m[1][0] === 'O' ? '组织' : m[1][0] === 'P' ? '项目 ID' : '当前方案'}：${m[2]}`]
  ];

  const translate = (raw: string, d: Record<string, string>): string | null => {
    const exact = lookup(raw, d);
    if (exact) return exact;
    for (const [re, fn] of RULES) {
      const m = re.exec(raw);
      if (m) return fn(m, d);
    }
    return null;
  };

  const run = (d: Record<string, string> | null | undefined): void => {
    if (!d || !document.body) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p || SKIP_TAGS.has(p.tagName) || p.closest(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
        const v = node.nodeValue;
        if (!v || v.length > 260) return NodeFilter.FILTER_SKIP;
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
      if (el.closest('[data-agy-ext-root]')) return;
      const ph = (el.getAttribute('placeholder') || '').trim();
      if (!ph || !/[A-Za-z]/.test(ph)) return;
      const mapped = translate(ph, d);
      if (mapped && mapped !== ph) {
        if (!el.hasAttribute('data-keel-i18n-ph-orig')) el.setAttribute('data-keel-i18n-ph-orig', ph);
        el.setAttribute('placeholder', mapped);
      }
    });
  };

  const schedule = (): void => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; run(getDict()); }, 100);
  };

  api.mergeI18nDict = (patch: Record<string, string>) => {
    if (!patch || typeof patch !== 'object') return;
    Object.assign(extraDict, patch);
    merged = null;
    schedule();
  };

  api.registerSlice('i18n', {
    init() { api.registerFastMutate?.('i18n', schedule); run(getDict()); },
    onTick() { run(getDict()); },
    dispose() {
      if (timer) { clearTimeout(timer); timer = null; }
      api.unregisterFastMutate?.('i18n');
      for (const [node, orig] of origMap) try { if (node.parentNode) node.nodeValue = orig; } catch {}
      origMap.clear();
      document.querySelectorAll('[data-keel-i18n-ph-orig]').forEach(el => {
        const orig = el.getAttribute('data-keel-i18n-ph-orig');
        if (orig) el.setAttribute('placeholder', orig);
        el.removeAttribute('data-keel-i18n-ph-orig');
      });
    }
  });
}

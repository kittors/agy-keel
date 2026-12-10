import type { KeelClientBoot } from '../types.d.ts';

const api = window.__AGY_KEEL__;
if (api) {
  const STYLE_ID = 'agy-keel-folder-drop-css';
  const DROP_TIP_ID = 'agy-keel-drop-overlay';
  const TOAST_ID = 'agy-keel-ux-toast';
  const PIN_STORE_KEY = 'agy-keel-pinned-projects-v1';

  let dragDepth = 0;
  let boundSidebar: HTMLElement | null = null;
  let onEnter: ((e: DragEvent) => void) | null = null;
  let onOver: ((e: DragEvent) => void) | null = null;
  let onLeave: ((e: DragEvent) => void) | null = null;
  let onDrop: ((e: DragEvent) => void) | null = null;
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

  const readPinnedNames = (): string[] => {
    try {
      const raw = JSON.parse(localStorage.getItem(PIN_STORE_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 20) : [];
    } catch {
      return [];
    }
  };

  const recordPinnedName = (name: string): void => {
    if (!name) return;
    const prev = readPinnedNames().filter(x => x !== name);
    prev.unshift(name);
    try { localStorage.setItem(PIN_STORE_KEY, JSON.stringify(prev.slice(0, 20))); } catch {}
  };

  const applyPinnedOrder = (boot: KeelClientBoot | null): void => {
    const enabled = Boolean(boot?.config?.ux?.folderDropPinTop);
    const headers = [...document.querySelectorAll<HTMLElement>('[data-testid="project-header-container"]')];
    if (!headers.length) return;
    const pinned = enabled ? readPinnedNames() : [];
    const pinIdx = new Map(pinned.map((name, i) => [name.toLowerCase(), i]));

    for (const hd of headers) {
      const wrapper = hd.parentElement?.parentElement;
      const listContainer = wrapper?.parentElement;
      if (!wrapper || !listContainer) continue;
      if (!enabled || pinIdx.size === 0) {
        if (wrapper.dataset.keelPinOrder) {
          wrapper.style.order = '';
          delete wrapper.dataset.keelPinOrder;
        }
        continue;
      }
      const label = (hd.textContent || '').trim().toLowerCase();
      const idx = pinIdx.get(label);
      if (idx !== undefined) {
        if (getComputedStyle(listContainer).display !== 'flex') {
          listContainer.style.display = 'flex';
          listContainer.style.flexDirection = 'column';
        }
        wrapper.style.order = String(-100 + idx);
        wrapper.dataset.keelPinOrder = '1';
      } else if (wrapper.dataset.keelPinOrder) {
        wrapper.style.order = '';
        delete wrapper.dataset.keelPinOrder;
      }
    }
  };

  const findCreateProjectFn = (): ((args: Record<string, unknown>) => Promise<unknown>) | null => {
    const root = document.getElementById('root') || document.body?.firstElementChild;
    if (!root) return null;
    const fk = Object.keys(root).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
    if (!fk) return null;
    const q: Array<Record<string, unknown>> = [(root as unknown as Record<string, Record<string, unknown>>)[fk]];
    for (let i = 0; i < q.length && i < 1200; i++) {
      const n = q[i];
      if (!n) continue;
      const v = (n.memoizedProps as Record<string, Record<string, unknown>> | undefined)?.value;
      if (v && typeof v.createMagicProject === 'function') {
        return v.createMagicProject as (args: Record<string, unknown>) => Promise<unknown>;
      }
      if (n.child) q.push(n.child as Record<string, unknown>);
      if (n.sibling) q.push(n.sibling as Record<string, unknown>);
    }
    return null;
  };

  const normalizeUriKey = (uri: string): string => {
    try { return decodeURIComponent(uri).replace(/\/+$/, '').toLowerCase(); }
    catch { return uri.replace(/\/+$/, '').toLowerCase(); }
  };

  const extractDroppedPath = (dt: DataTransfer | null): string => {
    if (!dt) return '';
    const native = (window as unknown as { electronNative?: { getPathForFile?: (f: File) => string } }).electronNative;
    const files = dt.files ? [...dt.files] : [];
    for (const f of files) {
      try {
        const p = native?.getPathForFile?.(f) || (f as File & { path?: string }).path || '';
        if (p) return p;
      } catch {}
    }
    const uriList = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    for (const line of uriList.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith('#')) continue;
      if (/^file:\/\//i.test(s)) {
        const raw = s.replace(/^file:\/\//i, '');
        let dec = raw;
        try { dec = decodeURIComponent(raw); } catch {}
        return dec.replace(/^localhost\//i, '/').replace(/^\/([A-Za-z]:\/)/, '$1');
      }
      if (s.startsWith('/') || /^[A-Za-z]:[\\/]/.test(s)) return s;
    }
    return '';
  };

  const setDropOverlay = (sidebar: HTMLElement, show: boolean): void => {
    let tip = document.getElementById(DROP_TIP_ID);
    if (!show) { tip?.remove(); return; }
    if (!tip) {
      tip = document.createElement('div');
      tip.id = DROP_TIP_ID;
      tip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      tip.textContent = '松开以添加文件夹到侧边栏项目';
      sidebar.style.position = sidebar.style.position || 'relative';
      sidebar.appendChild(tip);
    }
  };

  const handleFolderDrop = async (rawPath: string, boot: KeelClientBoot | null): Promise<void> => {
    const inspected = await api.apiFetch<{ ok?: boolean; path?: string; name?: string; fileUri?: string; error?: string }>(
      '/api/ux/inspect-dir',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: rawPath }) }
    );
    if (!inspected?.ok || !inspected.fileUri || !inspected.name) {
      showHint(inspected?.error || '仅支持拖入本机有效文件夹');
      return;
    }

    const { store, router } = api.getHostHandles();
    const st = (store?.getState?.() || {}) as {
      sidebarProjects?: { projects?: Array<{ id?: string; name?: string; folderUris?: string[] }> };
    };
    const existingList = st.sidebarProjects?.projects || [];
    const targetKey = normalizeUriKey(inspected.fileUri);
    const dup = existingList.find(p =>
      Array.isArray(p.folderUris) && p.folderUris.some(u => normalizeUriKey(u) === targetKey)
    );

    if (dup?.id) {
      if (boot?.config?.ux?.folderDropPinTop) {
        recordPinnedName(dup.name || inspected.name);
        applyPinnedOrder(boot);
      }
      try { router?.navigate?.({ to: '/', search: { project: dup.id } }); } catch {}
      showHint(`项目「${dup.name || inspected.name}」已存在，已直接打开`);
      return;
    }

    const createFn = findCreateProjectFn();
    if (createFn) {
      try {
        await createFn({ name: inspected.name, folderUris: [inspected.fileUri], workspaceUris: [inspected.fileUri] });
        if (boot?.config?.ux?.folderDropPinTop) {
          recordPinnedName(inspected.name);
          setTimeout(() => applyPinnedOrder(boot), 450);
        }
        showHint(`已创建项目「${inspected.name}」`);
        return;
      } catch {}
    }

    try { await navigator.clipboard.writeText(inspected.path || rawPath); } catch {}
    const addBtn = document.querySelector<HTMLElement>('[data-testid="sidebar-add-project-button"]');
    addBtn?.click();
    showHint(`已打开新建项目，目录路径已复制：${inspected.name}`);
  };

  const unbindSidebar = (): void => {
    if (boundSidebar) {
      setDropOverlay(boundSidebar, false);
      if (onEnter) boundSidebar.removeEventListener('dragenter', onEnter, true);
      if (onOver) boundSidebar.removeEventListener('dragover', onOver, true);
      if (onLeave) boundSidebar.removeEventListener('dragleave', onLeave, true);
      if (onDrop) boundSidebar.removeEventListener('drop', onDrop, true);
    }
    boundSidebar = null;
    onEnter = onOver = onLeave = onDrop = null;
    dragDepth = 0;
  };

  const syncBind = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.folderDropProject) {
      unbindSidebar();
      return;
    }
    api.injectStyle(STYLE_ID, `
      #${DROP_TIP_ID}{position:sticky;bottom:10px;margin:8px;padding:10px 12px;border-radius:10px;border:1.5px dashed var(--primary,#2563eb);background:color-mix(in srgb,var(--primary,#2563eb) 10%,var(--background,#fff));color:var(--foreground,#0f172a);font-size:12px;font-weight:500;text-align:center;z-index:50;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.08);}
    `);
    applyPinnedOrder(boot);

    const sidebar = document.querySelector<HTMLElement>('[data-testid="conversation-list-sidebar"]');
    if (!sidebar || sidebar === boundSidebar) return;
    unbindSidebar();
    boundSidebar = sidebar;

    const hasFilePayload = (dt: DataTransfer | null): boolean => Boolean(
      dt && ([...dt.types].includes('Files') || [...dt.types].includes('text/uri-list'))
    );
    onEnter = e => {
      if (!hasFilePayload(e.dataTransfer)) return;
      e.preventDefault();
      dragDepth++;
      setDropOverlay(sidebar, true);
    };
    onOver = e => {
      if (!hasFilePayload(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    onLeave = e => {
      if (!hasFilePayload(e.dataTransfer)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDropOverlay(sidebar, false);
    };
    onDrop = e => {
      if (!hasFilePayload(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      setDropOverlay(sidebar, false);
      const rawPath = extractDroppedPath(e.dataTransfer);
      if (rawPath) void handleFolderDrop(rawPath, api.getBoot());
    };
    sidebar.addEventListener('dragenter', onEnter, true);
    sidebar.addEventListener('dragover', onOver, true);
    sidebar.addEventListener('dragleave', onLeave, true);
    sidebar.addEventListener('drop', onDrop, true);
  };

  api.registerSlice('ux-folder-drop', {
    init(_a, boot) { syncBind(boot); },
    onState(_s, boot) { syncBind(boot); },
    onTick(_s, boot) { syncBind(boot); },
    dispose() {
      unbindSidebar();
      if (toastTimer) clearTimeout(toastTimer);
      api.injectStyle(STYLE_ID, '');
    }
  });
}

/**
 * 真·按需动态模块注册表（LazyModuleRegistry）
 * - 默认关闭的模块既不 dynamic import，也不创建定时器或占用堆缓存
 * - 热开启时才执行 loader() + create()
 * - 热关闭时自动调用 instance.dispose() 释放资源，防止内存残留
 */
export function createModuleRegistry() {
  const definitions = new Map();
  const active = new Map();
  const loadCounts = new Map();

  function register(id, { loader, isEnabled }) {
    if (!id || typeof loader !== 'function' || typeof isEnabled !== 'function') {
      throw new Error(`Invalid module registration: ${id}`);
    }
    definitions.set(id, { id, loader, isEnabled });
  }

  async function reconcile(config, ctx = {}) {
    const summary = { loaded: [], unloaded: [], active: [] };
    for (const [id, def] of definitions) {
      const shouldEnable = Boolean(def.isEnabled(config));
      const existing = active.get(id);

      if (shouldEnable && !existing) {
        const factory = await def.loader();
        const instance = typeof factory === 'function' ? await factory(ctx) : factory;
        active.set(id, instance);
        loadCounts.set(id, (loadCounts.get(id) || 0) + 1);
        if (typeof instance?.start === 'function') {
          await instance.start(config);
        }
        summary.loaded.push(id);
      } else if (!shouldEnable && existing) {
        try {
          if (typeof existing?.dispose === 'function') {
            await existing.dispose();
          }
        } finally {
          active.delete(id);
        }
        summary.unloaded.push(id);
      } else if (shouldEnable && existing && typeof existing?.onConfigChange === 'function') {
        await existing.onConfigChange(config);
      }

      if (active.has(id)) {
        summary.active.push(id);
      }
    }
    return summary;
  }

  function get(id) {
    return active.get(id) || null;
  }

  function isLoaded(id) {
    return active.has(id);
  }

  function stats() {
    const out = {};
    for (const id of definitions.keys()) {
      out[id] = {
        loaded: active.has(id),
        loadCount: loadCounts.get(id) || 0
      };
    }
    return out;
  }

  async function disposeAll() {
    for (const [id, instance] of [...active.entries()].reverse()) {
      try {
        if (typeof instance?.dispose === 'function') {
          await instance.dispose();
        }
      } finally {
        active.delete(id);
      }
    }
  }

  return {
    register,
    reconcile,
    get,
    isLoaded,
    stats,
    disposeAll
  };
}

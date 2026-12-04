import type { KeelConfig } from '../types/config.ts';

export interface ManagedModule {
  start?(config: KeelConfig): void | Promise<void>;
  dispose?(): void | Promise<void>;
  onConfigChange?(config: KeelConfig): void | Promise<void>;
}

export interface ModuleRegistration {
  loader: () => Promise<((ctx: Record<string, unknown>) => ManagedModule | Promise<ManagedModule>) | ManagedModule>;
  isEnabled: (config: KeelConfig) => boolean;
}

export interface ModuleRegistry {
  register(id: string, def: ModuleRegistration): void;
  reconcile(config: KeelConfig, ctx?: Record<string, unknown>): Promise<{ loaded: string[]; unloaded: string[]; active: string[] }>;
  get<T = ManagedModule>(id: string): T | null;
  isLoaded(id: string): boolean;
  stats(): Record<string, { loaded: boolean; loadCount: number }>;
  disposeAll(): Promise<void>;
}

export function createModuleRegistry(): ModuleRegistry {
  const definitions = new Map<string, ModuleRegistration & { id: string }>();
  const active = new Map<string, ManagedModule>();
  const loadCounts = new Map<string, number>();

  function register(id: string, { loader, isEnabled }: ModuleRegistration): void {
    if (!id || typeof loader !== 'function' || typeof isEnabled !== 'function') {
      throw new Error(`Invalid module registration: ${id}`);
    }
    definitions.set(id, { id, loader, isEnabled });
  }

  async function reconcile(config: KeelConfig, ctx: Record<string, unknown> = {}) {
    const summary: { loaded: string[]; unloaded: string[]; active: string[] } = { loaded: [], unloaded: [], active: [] };
    for (const [id, def] of definitions) {
      const shouldEnable = Boolean(def.isEnabled(config));
      const existing = active.get(id);

      if (shouldEnable && !existing) {
        const factory = await def.loader();
        const instance = typeof factory === 'function' ? await factory(ctx) : factory;
        active.set(id, instance);
        loadCounts.set(id, (loadCounts.get(id) || 0) + 1);
        if (typeof instance?.start === 'function') await instance.start(config);
        summary.loaded.push(id);
      } else if (!shouldEnable && existing) {
        try {
          if (typeof existing?.dispose === 'function') await existing.dispose();
        } finally {
          active.delete(id);
        }
        summary.unloaded.push(id);
      } else if (shouldEnable && existing && typeof existing?.onConfigChange === 'function') {
        await existing.onConfigChange(config);
      }

      if (active.has(id)) summary.active.push(id);
    }
    return summary;
  }

  function get<T = ManagedModule>(id: string): T | null {
    return (active.get(id) as T | undefined) ?? null;
  }

  function isLoaded(id: string): boolean {
    return active.has(id);
  }

  function stats(): Record<string, { loaded: boolean; loadCount: number }> {
    const out: Record<string, { loaded: boolean; loadCount: number }> = {};
    for (const id of definitions.keys()) {
      out[id] = { loaded: active.has(id), loadCount: loadCounts.get(id) || 0 };
    }
    return out;
  }

  async function disposeAll(): Promise<void> {
    for (const [id, instance] of [...active.entries()].reverse()) {
      try {
        if (typeof instance?.dispose === 'function') await instance.dispose();
      } finally {
        active.delete(id);
      }
    }
  }

  return { register, reconcile, get, isLoaded, stats, disposeAll };
}

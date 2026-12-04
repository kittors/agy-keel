import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CdpBootstrapController } from '../core/cdp-bootstrap.ts';
import type { SharedCdpHub } from '../core/cdp-hub.ts';
import type { ModuleRegistry } from '../core/registry.ts';
import type { UpdateCheckResult } from '../core/updater.ts';
import type { MemoryGuardModule } from '../modules/memory-guard/service.ts';
import type { SpotlightModule } from '../modules/spotlight/service.ts';
import type { QuotaReader } from '../modules/telemetry/quota.ts';
import type { TelemetryStore } from '../modules/telemetry/store.ts';
import type { ConfigStore } from '../types/config.ts';

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  version: string;
  authToken: string;
  configStore: ConfigStore;
  registry: ModuleRegistry;
  cdpHub: SharedCdpHub;
  cdpBootstrap: CdpBootstrapController;
  quotaReader: QuotaReader;
  updateChecker: { check: (opts?: { force?: boolean }) => Promise<UpdateCheckResult> };
  getMemoryGuard: () => MemoryGuardModule | null;
  getSpotlight: () => SpotlightModule | null;
  getTelemetry: () => TelemetryStore | null;
}

export type RouteHandler = (ctx: RouteContext) => Promise<boolean>;

import type {
  FastMutateCallback,
  HiddenNativeNode,
  HostRouter,
  HostStore,
  KeelClientBoot,
  KeelClientSlice,
  KeelClientState
} from '../types.d.ts';

export const EXT_ROOT = 'agy-keel';
export const BTN_ID = 'agy-keel-titlebar-btn';
export const SETTINGS_NAV_ID = 'settings-nav-item-Keel';
export const SETTINGS_WRAP_ID = 'agy-keel-settings-nav-wrap';
export const SETTINGS_PANEL_ID = 'agy-keel-settings-panel';
export const SIDECAR_ID = 'agy-keel/keel';
export const SIDECAR_URL_SLUG = 'agy-keel--keel';
export const TAB_ID = 'sidecar__' + SIDECAR_ID + '__/';

export interface ShellRuntime {
  slices: Map<string, KeelClientSlice>;
  remoteSliceHashes: Map<string, string>;
  tickHandlers: Set<(state: KeelClientState, boot: KeelClientBoot | null) => void>;
  stateHandlers: Set<(state: KeelClientState, boot: KeelClientBoot | null) => void>;
  fastMutateHandlers: Map<string | FastMutateCallback, FastMutateCallback>;
  cleanupFns: Array<() => void>;
  boot: KeelClientBoot | null;
  state: KeelClientState;
  observer: MutationObserver | null;
  tickTimer: ReturnType<typeof setTimeout> | null;
  disposed: boolean;
  cachedStore: HostStore | null;
  cachedRouter: HostRouter | null;
  settingsActive: boolean;
  pendingOpenSettings: boolean;
  pendingSettingsCat: string;
  hiddenNativeNodes: HiddenNativeNode[];
  scheduleTick: () => void;
}

const prevShell = window.__AGY_KEEL__;
if (prevShell && typeof prevShell.dispose === 'function') {
  try { prevShell.dispose({ preserveSettings: true }); } catch {}
}

const handoff = window.__AGY_KEEL_SETTINGS_HANDOFF__ || null;
if (handoff) delete window.__AGY_KEEL_SETTINGS_HANDOFF__;

const initialSettingsActive = Boolean(
  handoff?.settingsActive && document.querySelector(`[data-testid="${SETTINGS_PANEL_ID}"]`)
);

export const shellRt: ShellRuntime = {
  slices: new Map(),
  remoteSliceHashes: new Map(),
  tickHandlers: new Set(),
  stateHandlers: new Set(),
  fastMutateHandlers: new Map(),
  cleanupFns: [],
  boot: null,
  state: {},
  observer: null,
  tickTimer: null,
  disposed: false,
  cachedStore: null,
  cachedRouter: null,
  settingsActive: initialSettingsActive,
  pendingOpenSettings: false,
  pendingSettingsCat: '',
  hiddenNativeNodes: initialSettingsActive && Array.isArray(handoff?.hiddenNativeNodes) ? handoff.hiddenNativeNodes : [],
  scheduleTick: () => {}
};

export function buildShellCss(): string {
  return (
    `[data-testid="${BTN_ID}"]{position:relative;-webkit-app-region:no-drag;transition:transform 100ms cubic-bezier(0,0,.58,1),background-color 140ms cubic-bezier(0,0,.58,1),color 140ms cubic-bezier(0,0,.58,1);}` +
    `[data-testid="${BTN_ID}"]:active{transform:scale(.91);}` +
    `[data-testid="${BTN_ID}"] .keel-tb-dot{position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:9999px;pointer-events:none;box-shadow:0 0 0 1.5px var(--background,#fff);opacity:0;transform:scale(.6);transition:opacity 150ms cubic-bezier(0,0,.58,1),transform 180ms cubic-bezier(.22,1,.36,1);}` +
    `[data-testid="${BTN_ID}"][data-keel-tone="WARN"] .keel-tb-dot{opacity:1;transform:none;background:#b25000;}` +
    `[data-testid="${BTN_ID}"][data-keel-tone="CRITICAL"] .keel-tb-dot{opacity:1;transform:none;background:#d92d20;}` +
    `.dark [data-testid="${BTN_ID}"][data-keel-tone="WARN"] .keel-tb-dot{background:#ffd60a;}` +
    `.dark [data-testid="${BTN_ID}"][data-keel-tone="CRITICAL"] .keel-tb-dot{background:#ff6961;}` +
    `[data-testid="${SETTINGS_PANEL_ID}"]{width:100%;height:100%;display:flex;flex-direction:column;background:var(--background,#fff);}` +
    `[data-testid="${SETTINGS_PANEL_ID}"] iframe{width:100%;height:100%;border:0;display:block;background:transparent;}` +
    `[data-keel-settings-active="1"] [data-testid^="settings-nav-item-"]:not([data-testid="${SETTINGS_NAV_ID}"]){background:transparent !important;}`
  );
}

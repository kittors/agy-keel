<p align="center">
  <img src="./assets/logo.svg" width="76" height="76" alt="Keel logo" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>Featherweight microkernel suite for Antigravity 2.0: memory &amp; FD leak protection, live session spotlight, incremental SQLite telemetry, and native workspace polish.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="./README_ZH.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/dependencies-0-2f75c3.svg" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/node-%3E%3D22.5-2f75c3.svg" alt="Node.js >= 22.5" />
  <img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/client%20shell-%3C25KB-047857.svg" alt="Client Shell Under 25KB" />
</p>

---

## Why Keel?

Running multiple heavyweight Antigravity plugins side-by-side creates three competing Node sidecars, multiple CDP connections, megabytes of injected renderer scripts, dozens of `MutationObserver` loops, and 350 to 750 MB of wasted RAM.

**Keel** consolidates the essentials into **one featherweight microkernel sidecar** with strict architectural budgets:

| Dimension | Legacy Multi-Plugin / Monolith | Keel (`agy-keel`) |
| :--- | :--- | :--- |
| **Background Processes** | 3 separate Node sidecars + extra MCP process | **1 unified microkernel sidecar** |
| **CDP Connections** | 3 redundant WebSocket polling loops | **1 shared `SharedCdpHub`** |
| **Renderer Injection** | ~1.7 MB eager bundle + 11 `MutationObserver`s | **~8 KB core shell + 1 throttled observer**, disabled features = **0 bytes** |
| **Telemetry Storage** | Full JSON arrays resident in V8 heap | **Built-in `node:sqlite` incremental cursor DB** (constant low heap) |
| **Visual Language** | Heavy WebGL shaders, 3D orbs, nested menus | **Native Antigravity palette + Satin discipline** (zero left accent bars, zero WebGL bloat) |

---

## Core Modules (All Truly Lazy-Loaded)

Every feature module lives behind a dynamic `LazyModuleRegistry`. Turning a module off unloads its timers and injects zero renderer bytes.

1. **Memory Guard**: Full recursive process-tree attribution (separating Antigravity core vs session-spawned child tasks aligned with macOS `phys_footprint`), safe two-step termination for runaway child tasks, `GOMEMLIMIT` / `GOGC` launcher guard, open-FD and RPC storm tracking, lossless archiving & one-click restore (`~/.gemini/archive/`), gentle zero-reload V8 GC, and orphan sidecar cleanup.
2. **Session Spotlight**: Native sidebar three-state highlighting (Brand Blue running with live timer, Amber waiting with paused timer deduction, Emerald recently completed), collapsible active-session dock with one-click jump, and a 2x2 hover telemetry card (Tokens, Cache Hit %, Estimated Cost, Throughput).
3. **Incremental SQLite Telemetry**: Zero-copy Protobuf decoding + `WHERE idx > last_idx` incremental sync across Desktop and `agy` CLI databases into `~/.gemini/antigravity/keel/usage.sqlite`, powering a 53-week heatmap, model breakdown, TTFT P50/P90, short-interval cache-drop detection, and SQL-paginated request explorer.
4. **Minimal Composer & Workspace UX**: Compact context ring and throughput chip, compact reading typography, persistent narrow-screen conversation outline, taskbar unread badge `(N)`, long-paste attachment conversion, custom CSS, bounded full-text conversation search, and optional ultra-light Simplified Chinese UI dictionary (`< 18 KB`).
5. **Native Dual Surfaces**: Unified titlebar quick toggle, native **Settings -> Keel** embedded panel, and macOS direct CDP launcher helper (`~/Applications/Antigravity (Keel).app`).

---

## Installation (Antigravity 2.0)

### Requirements
- **Antigravity 2.0**
- **Node.js `>= 22.5.0`** (uses built-in `node:sqlite`, zero npm runtime dependencies)

### Option 1: Antigravity CLI
```bash
agy plugin install https://github.com/kittors/agy-keel
```

### Option 2: Install Script (Copy or Symlink)
```bash
git clone https://github.com/kittors/agy-keel.git
cd agy-keel

# Copy install into ~/.gemini/config/plugins/agy-keel
sh ./install.sh

# Or symlink install for local development
sh ./install.sh --link
```

### Uninstall
```bash
# Add --keep-config to preserve ~/.gemini/antigravity/keel
sh ./uninstall.sh --keep-config
```

Uninstalling never touches your conversations, archives (`~/.gemini/archive/`), or other plugins.

---

## Development & Verification

```bash
npm run verify      # Manifest sync, syntax, shell < 25 KB & single-observer gate
npm test            # Full unit & end-to-end test suite (node --test)
npm run pack:plugin # Build .tar.gz, .zip, and SHA256SUMS.txt into dist/
npm run preview     # Start local preview server on http://127.0.0.1:4192
```

## License

[MIT](./LICENSE)

<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Keel logo" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>Single-process microkernel suite for Antigravity 2.0 — non-disruptive memory relief, 4-level session process manager, live session spotlight, real-time concurrency &amp; SQLite telemetry, Satin micro-interactions, and SHA-256 verified online updates.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="./README_ZH.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/kittors/agy-keel/actions/workflows/ci.yml"><img src="https://github.com/kittors/agy-keel/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://github.com/kittors/agy-keel/releases"><img src="https://img.shields.io/github/v/release/kittors/agy-keel?display_name=tag&color=2f75c3" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/TypeScript-100%25%20Pure-2f75c3.svg" alt="100% Pure TypeScript" />
  <img src="https://img.shields.io/badge/runtime%20deps-0-2f75c3.svg" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/node-%3E%3D22.18-2f75c3.svg" alt="Node.js >= 22.18" />
  <img src="https://img.shields.io/badge/client%20shell-%3C25KB-047857.svg" alt="Client Shell Under 25KB" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT License" /></a>
</p>

---

## Overview & Engineering Philosophy

Stacking multiple standalone Antigravity plugins typically spawns 3+ Node sidecars, duplicate CDP WebSocket loops, megabytes of eagerly injected renderer scripts, a dozen `MutationObserver` loops, and 350–750 MB of background RAM overhead.

**Keel** replaces that sprawl with **one strictly budgeted microkernel sidecar** built on 100% pure TypeScript with zero third-party runtime dependencies:

| Dimension | Traditional Multi-Plugin Stack | Keel (`agy-keel`) |
| :--- | :--- | :--- |
| **Background Footprint** | 3+ Node sidecars + extra MCP servers (`350–750 MB`) | **1 unified microkernel sidecar** (`--max-old-space-size=48`) |
| **CDP Transport** | Redundant WebSocket polling loops | **1 shared `SharedCdpHub`** with target deduplication |
| **Renderer Injection** | `~1.7 MB` eager bundle + `11` observers | **`< 25 KB` core shell + 1 throttled `MutationObserver`**; disabled modules = **0 bytes** |
| **Telemetry Engine** | In-memory JSON arrays resident in V8 heap | **Built-in `node:sqlite` incremental cursor DB** with constant heap |
| **Motion & Loading UX** | Blank flashes & abrupt layout shifts | **1:1 geometric skeletons** (viewport-synced shimmer, 300ms grace, anti-flash hold) &amp; **Satin `NumberFlow`** odometer motion |
| **Updates & Delivery** | Manual tarballs & opaque changelogs | **One-click SHA-256 verified online updater** with rendered bilingual Markdown release notes &amp; zero-restart hot reload |

### Microkernel Architecture

```text
Antigravity 2.0 Host (Electron / Hub + language_server)
   │  ▲
   │  │  < 25 KB Core Shell + On-Demand Remote Slices (0 B when disabled)
   ▼  │  1 Shared CDP Hub (Heap GC, Memory Purge, Spotlight, UX, Quota)
┌─────────────────────────────────────────────────────────────────────────┐
│                    Keel Single-Process Microkernel                      │
│                (127.0.0.1 ephemeral port + random token)                │
├──────────────────────┬───────────────────────┬──────────────────────────┤
│  LazyModuleRegistry  │   Telemetry & Quota   │   Platform & Delivery    │
│  • Memory Guard      │   • node:sqlite WAL   │   • CDP Cold Bootstrap   │
│  • Session Spotlight │   • Sweep-Line RPM &  │   • Dock Zero-Relaunch   │
│  • Telemetry Store   │     Concurrency Peak  │   • Online Updater       │
│  • Workspace Slices  │   • Multi-Acct Quota  │     (SHA-256 + Rollback) │
│  • Full zh-CN i18n   │   • Codex Local Quota │   • Satin Web UI (6 Tabs)│
└──────────────────────┴───────────────────────┴──────────────────────────┘
```

---

## Core Capabilities (100% Lazy-Loaded)

Every subsystem is managed by `LazyModuleRegistry`. Toggling any module off stops its timers, releases memory, and injects **0 bytes** into Antigravity.

### 1. Non-Disruptive Memory & FD Guard
- **One-click Safe Memory Relief (zero session interruption)**: Directly accessible from the Monitor alert banner, expanded alert cards, and the Core Engine row in Processes. Runs a 5-step safe pipeline without ever touching `language_server` or active conversation tasks:
  1. Gentle Renderer V8 GC (`HeapProfiler.collectGarbage`) + Chromium `Memory.forciblyPurgeMemory` across all windows and webviews.
  2. Lossless archiving of idle `brain/` PNG screenshot hotspots and stale `antigravity-cli` SQLite databases into `~/.gemini/archive/` with tar integrity checks and one-click restore.
  3. Cleanup of orphaned `ppid=1` sidecars and expired large spill files.
  4. Selective graceful restart of runaway third-party managed sidecars exceeding thresholds.
  5. Automatic `GOMEMLIMIT` / `GOGC` launcher limit healing and microkernel heap trimming.
- **Smart limit-aware alerting**: Respects the active running `GOMEMLIMIT` and suppresses noisy false-positive warnings when memory is safely cooling below its ceiling, while surfacing exact `MB` breakdown tooltips on hover.
- **Process-tree attribution**: Aligns with macOS `phys_footprint` across Core Engine (`language_server`), Renderer windows, GPU/Main process, plugin sidecars, and session child tasks.

### 2. 4-Level Session Process & Project Service Workbench
Switch seamlessly across **`System Processes` | `Session Services` | `Port Services`**:
- **`Project -> Session -> Category -> Service` hierarchy**: Aggregates multi-session project work into 5 clear operational categories (`Dev & API Services`, `Data & Container Services`, `Build & Test Tasks`, `AI Models & Browsers`, `Background & Terminal Tasks`) and automatically collapses homogeneous worker pools under the same parent (e.g. Vitest/Jest parallel workers) into a single `×N` card with one-click group stop.
- **Detached local service discovery**: Detects both direct Antigravity child processes and detached `ppid=1` workspace dev servers (`IsDaemon` / `nohup`) while filtering system daemons and desktop apps.
- **Instant preview & 4-stage tactile stop**: Recognizes 22 runtime SVG logos, probes local HTTP/HTTPS endpoints for one-click built-in browser preview or copy, and provides four-stage stop confirmation at **project, session, category, or process** scope (arm pop + 3.2s countdown rail + scope highlight + `Esc`/outside-click cancel + smooth collapse exit + frosted Toast).

### 3. Incremental SQLite Telemetry, Per-Minute Concurrency & Multi-Account Quota
- **Real-time per-minute concurrency & RPM**: Sweep-line interval analysis computes live **1-minute concurrency peak**, **requests per minute (RPM)**, **currently in-flight concurrency**, **5-minute average RPM**, and **period peaks**, displayed live in both **Usage** and **Requests** with `NumberFlow` motion.
- **80ms exact-value tooltips everywhere**: Hover any abbreviated metric (`20.07K`, `5.03B`, `\$2,009.81`, donut centers, model shares, table rows, quota chips, or GB memory readouts) to inspect exact integer counts, token breakdowns (input / cache read / output), and 4-decimal USD + CNY equivalents.
- **Full analytics suite**: Dual-month custom date range picker (`24h`, `Today`, `7d`, `This Month`, `30d`, `All`, `Custom`), 53-week activity heatmap, model health stability rails, TTFT P50/P90, short-interval cache-drop flagging, SQL-paginated request explorer, multi-account quota tracking, and local Codex 5h/weekly quota rings.

### 4. Satin Micro-Interactions & 1:1 Geometric Skeletons
- **Zero blank flashes across all 6 views**: Usage, Requests, Quota, Monitor, Processes (all 3 scopes), and Settings ship with 1:1 geometrically matched skeletons sharing a single viewport-locked shimmer (`background-attachment: fixed`), 300ms fast-response grace window (zero skeleton flicker when fast), anti-flash minimum hold, and 32ms staggered reveal choreography.
- **Satin `NumberFlow` odometer digits**: Only changed digits roll (up on increase, down on decrease), staggering right-to-left from the ones place (`30ms`), with smooth `0px`-width slot insertion/removal, vertical SVG `<feGaussianBlur>` motion blur on hero KPIs, `DOMMatrixReadOnly` mid-flight continuation, automatic SVG filter cleanup, and full `prefers-reduced-motion` support.

### 5. Live Session Spotlight & Minimal Composer Indicators
- **Swarm & virtual-scroll resilient**: Reads host Redux `trajectorySummaries` directly and attributes active Swarm subagent workers back to their coordinator root, ensuring waiting/running sessions never drop out of the collapsible **Active Dock** during sidebar virtual scrolling.
- **Native three-state indicators & 2x2 hover card**: Brand blue (running + live timer), amber (waiting + wait-time deduction), emerald (recently completed `✓`), plus hover token/cache/cost/speed telemetry.
- **Single-row Composer bar**: Native 9-part **Context Window** breakdown popover and frameless `tok/s` **Session Stats** popover (with automatic yield if Powertools is detected).

### 6. Native Workspace Enhancements, Complete zh-CN UI & One-Click Online Updates
- **One-click SHA-256 verified online updater**: Built directly into **Settings -> Appearance -> Online Updates** (with a subtle top-bar badge dot when a new release arrives). Fetches GitHub Releases, renders clean XSS-safe **Markdown release notes** (zero raw Markdown syntax), automatically adapts UI and changelog language (**English / 简体中文**) to the system locale or user preference, verifies `SHA256SUMS.txt`, atomically swaps files with automatic rollback on failure, and hot-reloads Keel with zero Antigravity restart.
- **Comprehensive Antigravity 2.38 zh-CN localization**: High-coverage on-demand dictionaries (`i18n-settings` & `i18n-ext`) with case/whitespace-normalized matching covering General, Application, Appearance, Shortcuts, Notifications, Models, Environments, Browser, Permissions, Automations, and Plugins while strictly excluding chat prose and code blocks.
- **12 on-demand workspace slices**: Collision-free file context menu (VS Code / Cursor with line number, Finder, quote, copy, with `Shift`+Right-Click native passthrough), SSH paste extractor, automatic **long-text & non-image large-file/media (`mp4`/`mov`/`xlsx`/`pdf`/`zip`) to local `file://` link** converter (always keeping native image paste intact with configurable high-clarity compression for >1 MB images to speed up AI vision responses, plus an opt-in >9 batch images to absolute paths toggle) preventing context overflow, drag-and-drop folder project creation, streaming full-text search, in-place message edit & fork, strict-whitelist auto-approve, managed session rules, bilingual thinking translation, `/btw` side-chat, custom font/bubble tint swatches, and live `custom.css`.

---

## Installation & Upgrade

### Prerequisites
- **Antigravity 2.0** (macOS recommended; cross-platform support for Windows & Linux core workflows)
- **Node.js `>= 22.18.0`** (uses native TypeScript type stripping and built-in `node:sqlite`)

### Install

```bash
# Option 1: Official Antigravity CLI (Recommended)
agy plugin install https://github.com/kittors/agy-keel
agy plugin enable agy-keel

# Option 2: Verified Release Archive
# Download agy-keel-v0.4.0.tar.gz and SHA256SUMS.txt from GitHub Releases
sha256sum -c SHA256SUMS.txt
tar -xzf agy-keel-v0.4.0.tar.gz && cd agy-keel-v0.4.0 && sh ./install.sh
agy plugin enable agy-keel

# Option 3: Local Development Symlink
git clone https://github.com/kittors/agy-keel.git && cd agy-keel
sh ./install.sh --link
agy plugin enable agy-keel
```

### Upgrade (Zero Antigravity Restart)
- **In-app one-click update**: Open **Keel Settings -> Appearance -> Online Updates** (or click the version badge / top-bar update dot) and press **Update Now**.
- **CLI hot reload**:
  ```bash
  agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel
  ```

### Automatic CDP Bootstrap & Optional Dock Zero-Relaunch
By default (**Settings -> Keel -> Modules -> Auto-enable debug port on cold start**), Keel detects a fresh cold start without `--remote-debugging-port` (only when zero conversations are active) and relaunches once cleanly with `--remote-debugging-port=0`, `GOMEMLIMIT`, and `GOGC`—without modifying `/Applications/Antigravity.app`. macOS users can also toggle the optional **Dock Zero-Relaunch** launcher in Settings.

---

## Local Data, Security & Privacy

Keel binds exclusively to `127.0.0.1` with a per-session random authentication token. Zero conversation content, prompts, or credentials ever leave your machine. Online update downloads enforce a strict HTTPS GitHub host allowlist and mandatory SHA-256 verification.

| Path | Purpose |
| :--- | :--- |
| `~/.gemini/config/plugins/agy-keel` | Installed plugin directory |
| `~/.gemini/antigravity/keel/config.json` | Module toggles, language, and threshold settings (`0600`) |
| `~/.gemini/antigravity/keel/usage.sqlite` | Incremental SQLite telemetry index (WAL mode) |
| `~/.gemini/antigravity/keel/custom.css` | Optional live workspace stylesheet |
| `~/.gemini/archive/` | Lossless `.tar.gz` screenshot & CLI DB archives (preserved on uninstall) |

---

## Development & Architectural Quality Gates

Every release must pass strict automated gates:

```bash
npm run typecheck   # tsc --noEmit (100% pure TypeScript)
npm run verify      # Version sync, 0 JS files, <= 400 lines/file, shell <= 25 KB, inline <= 160 KB, 1 MutationObserver, 0 Satin violations
npm test            # Full node:test unit & integration suite
npm run pack:plugin # Build distributable .tar.gz, .zip, and SHA256SUMS.txt
```

---

## Uninstall

```bash
sh ./uninstall.sh               # Remove plugin and Keel cache
sh ./uninstall.sh --keep-config # Keep config.json and usage.sqlite for future reinstall
```

Uninstalling never touches Antigravity conversations, lossless archives (`~/.gemini/archive/`), or other plugins.

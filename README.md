<p align="center">
  <img src="./assets/logo.svg" width="76" height="76" alt="Keel logo" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>Featherweight single-process microkernel suite for Antigravity 2.0: 4-level session process manager, memory &amp; FD leak guard, live session spotlight, incremental SQLite telemetry, and native workspace polish.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="./README_ZH.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/kittors/agy-keel/actions/workflows/ci.yml"><img src="https://github.com/kittors/agy-keel/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://github.com/kittors/agy-keel/releases"><img src="https://img.shields.io/github/v/release/kittors/agy-keel?display_name=tag&color=2f75c3" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/TypeScript-100%25-2f75c3.svg" alt="100% Pure TypeScript" />
  <img src="https://img.shields.io/badge/runtime%20deps-0-2f75c3.svg" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/node-%3E%3D22.18-2f75c3.svg" alt="Node.js >= 22.18" />
  <img src="https://img.shields.io/badge/client%20shell-%3C25KB-047857.svg" alt="Client Shell Under 25KB" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT License" /></a>
</p>

---

## Why Keel?

Installing multiple heavyweight Antigravity plugins side-by-side often spawns 3+ separate Node sidecars, redundant CDP WebSocket polling loops, megabytes of injected renderer scripts, a dozen `MutationObserver` loops, and 350 to 750 MB of background RAM overhead.

**Keel** consolidates the daily essentials into **one featherweight microkernel sidecar** with enforced architectural budgets:

| Dimension | Legacy Multi-Plugin / Monolith | Keel (`agy-keel`) |
| :--- | :--- | :--- |
| **Background Processes** | 3 separate Node sidecars + extra MCP process | **1 unified microkernel sidecar** |
| **CDP Connections** | Multiple redundant WebSocket loops | **1 shared `SharedCdpHub`** |
| **Renderer Injection** | ~1.7 MB eager bundle + 11 `MutationObserver`s | **`< 25 KB` core shell + 1 throttled observer**, disabled modules = **0 bytes** |
| **Telemetry Storage** | Full JSON arrays resident in V8 heap | **Built-in `node:sqlite` incremental cursor DB** (constant low heap) |
| **Visual Language** | Heavy shaders, 3D orbs, cluttered chrome | **Native Antigravity palette (Light & Dark)** with calm Satin micro-interactions |

---

## Key Features (100% Lazy-Loaded)

Every feature module lives behind `LazyModuleRegistry`. Turning any module off immediately stops its timers, releases memory, and injects zero bytes into Antigravity.

### 1. 4-Level Session Process & Project Service Manager
Switch between **`System Processes` | `Session Services` | `Port Services`** from the **Processes** tab:
- **Project -> Session -> Category -> Service hierarchy**: Automatically aggregates multiple conversations belonging to the same project, and groups services within each conversation into 5 clear categories (`Dev & API Services`, `Data & Container Services`, `Build & Test Tasks`, `AI Models & Browsers`, `Background & Terminal Tasks`). Single-service sessions stay clean with no extra header wrapper.
- **Detached project service discovery**: Detects both direct Antigravity child processes and detached local dev servers (`IsDaemon` / `nohup` under `ppid=1`) running inside known project workspaces, while strictly filtering out `/System/`, `/Applications/` desktop apps, Antigravity core, and plugin sidecars.
- **One-click preview & four-stage tactile stopping**: Recognizes 22 official runtime SVG logos, probes local HTTP/HTTPS endpoints for one-click built-in browser preview, external open, or copy, and provides tactile four-stage confirmation stopping at **project, session, category, or individual process** granularity (spring arm pop + 3.2s bottom countdown bar + scope highlight preview + `Esc`/outside-click cancel + loading spinner + smooth collapse exit + Satin frosted Toast).

### 2. Memory & File Descriptor Guard
- **Process-tree attribution**: Separates Antigravity core engine (`language_server`), Renderer windows, GPU/Main process, plugin sidecars, and session child tasks aligned with macOS `phys_footprint`.
- **Proactive protection**: `GOMEMLIMIT` / `GOGC` launcher limit guard, 10,240 open-FD & RPC `ListConversations` storm alerts, orphan `ppid=1` sidecar cleanup, and zero-reload gentle Renderer V8 GC.
- **Lossless archiving & restore**: Archives idle `brain/` PNG screenshots and stale `antigravity-cli` SQLite databases into `~/.gemini/archive/` with tar integrity verification and one-click restore.

### 3. Live Session Spotlight
- **Native sidebar three-state indicators**: Soft pill highlights for running (brand blue + live timer), waiting for approval/input (amber + automatic wait-time deduction), and recently completed (emerald `✓`).
- **Collapsible Active Dock**: Docked cleanly inside the vertical sidebar navigation for instant one-click jump across active conversations, auto-hidden when idle.
- **2x2 Hover Telemetry Card**: Live Tokens, Cache Hit %, Estimated Cost, and Throughput (`tok/s`) on hover without cluttering the sidebar.

### 4. Incremental SQLite Usage, Requests & Quota Dashboard
- **Zero-copy Protobuf sync**: Incrementally syncs Desktop and `agy` CLI conversation databases via `WHERE idx > last_idx` into `~/.gemini/antigravity/keel/usage.sqlite`.
- **Analytics & drill-down**: Dual-month custom date range picker (`24h`, `Today`, `7d`, `This Month`, `30d`, `All`, `Custom`), 53-week activity heatmap, model share rings, TTFT P50/P90, short-interval cache-drop flagging, SQL-paginated request explorer, multi-account model quota rings, and bounded full-text search.

### 5. Minimal Composer Indicators & Dual Native Popovers
- **Single-row inline bar**: Sits neatly alongside the native model selector with responsive compact collapsing on narrow panes.
- **Context Window popover**: Click the context percentage ring to inspect the native 9-part context breakdown (`Messages`, `System Tools`, `Rules`, `Skills`, `Subagents`, `System Prompt`, `Plugins`, `MCP Tools`, `Free Space`) with bidirectional hover highlighting, compaction count, and single-step cache reuse split.
- **Session Stats popover**: Click the frameless green `tok/s` readout to view turns/steps, total tokens, reference cost, average/peak/latest throughput, smooth area trend chart, and subagent rollup.

### 6. Full Session Enhancements, Appearance Customization & Lightweight zh-CN UI
- **12 native session enhancements (on-demand CDP remote slices, 0 bytes when disabled)**:
  - **File context menu** (message links & file tree: open in VS Code / Cursor with line number, reveal in Finder, quote into composer, copy path/line), **SSH command paste extractor** (strips passwords and extracts `user@host:port`), **long-paste attachment conversion** (native `.txt` attachment up to `1 MiB`, local file reference `1~32 MiB`, configurable `1K/2K/5K/10K` threshold), **drag-and-drop folder to create & pin projects**, **streaming full-text search** across prose, code blocks, and terminal commands with turn jump highlight, **in-place message edit & regenerate**, **response branch (Fork)**, **strict-whitelist auto permission approval** (default off, blocks global/permanent and `ask_question`), and **non-invasive managed session rules** (stage progress & parallel read with `agy-fast` cooperation).
- **High-order optional assistants**: Bilingual **thinking & step summary translation** (free lightweight or custom OpenAI-compatible AI), **`/btw` floating side-chat** without polluting the main conversation, and **local Codex 5h/weekly quota rings** in both the composer and Quota dashboard.
- **Appearance & layout polish**: Compact layout, persistent turn outline, auto-open/narrow-pinned Overview panel, sidebar project limit, custom font/weight, user bubble tint swatches, live `~/.gemini/antigravity/keel/custom.css` editor, window unread counter `(N)`, and optional `< 18 KB` Simplified Chinese UI dictionary.

---

## How to Install & Use in Antigravity 2.0

### Prerequisites
- **Antigravity 2.0** (macOS recommended; core verification & telemetry also run on Linux)
- **Node.js `>= 22.18.0`** (100% pure TypeScript with native type stripping, zero third-party runtime dependencies, uses built-in `node:sqlite`)

### Step 1: Install the Plugin

Choose any of the three methods below:

#### Option 1: Official Antigravity CLI (Recommended)
```bash
agy plugin install https://github.com/kittors/agy-keel
```

#### Option 2: Download from GitHub Releases
Download the latest `agy-keel-v*.tar.gz` (or `.zip`) and `SHA256SUMS.txt` from the [Releases page](https://github.com/kittors/agy-keel/releases):
```bash
# Verify archive checksum
sha256sum -c SHA256SUMS.txt

# Extract and install into ~/.gemini/config/plugins/agy-keel
tar -xzf agy-keel-v0.3.0.tar.gz
cd agy-keel-v0.3.0
sh ./install.sh
```

#### Option 3: Clone & Symlink (Best for Local Development)
```bash
git clone https://github.com/kittors/agy-keel.git
cd agy-keel

# Copy install into ~/.gemini/config/plugins/agy-keel
sh ./install.sh

# Or symlink install so local edits apply on hot reload
sh ./install.sh --link
```

### Step 2: Enable & Verify (Zero-Restart Hot Reload)

Confirm the plugin manifest is valid and enable it without interrupting running conversations:

```bash
# Validate plugin manifest
agy plugin validate ~/.gemini/config/plugins/agy-keel --strict

# Enable Keel immediately
agy plugin enable agy-keel

# Check installed status
agy plugin list
```

> **Tip (Hot Reload without Restart)**: After updating Keel, you never need to restart Antigravity or terminate active sessions. Run:
> ```bash
> agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel
> ```

### Step 3: Open & Use Keel Inside Antigravity

Once enabled, Keel integrates natively into three places in Antigravity 2.0:

1. **Top Titlebar Quick Drawer**: Click the **Keel** button in the top-right titlebar to slide open the floating `440px` Keel drawer (click `×` or press `Esc` to dismiss).
2. **Native Side Panel Tab**: Open **Keel** as a full-height side panel tab to inspect **Usage**, **Requests**, **Quota**, **Monitor**, and **Processes**.
3. **Native Settings (`Settings -> Keel`)**: Open Antigravity **Settings** and select **Keel** in the left navigation bar to toggle individual modules on/off, adjust Memory Guard thresholds, customize Spotlight highlight style, configure currency (`USD`/`CNY`) and token units, or export/import settings.

#### Everyday Workflows in Antigravity

| Goal | Where to Go | What You Can Do |
| :--- | :--- | :--- |
| **Manage running dev servers & builds** | **Keel -> Processes -> Session Services / Port Services** | View all active services grouped by `Project -> Session -> Category`; click any HTTP chip to open in Antigravity's built-in browser, jump straight to the owning conversation, or safely stop a single process / category / session / project. |
| **Check memory, FDs & free Renderer RAM** | **Keel -> Monitor** & **Processes -> System Processes** | Inspect `language_server` memory growth, open FDs, and JS heap per window; click **Free Page Memory** for gentle V8 GC or **Inspect & Archive** to losslessly archive idle screenshot hotspots. |
| **Track live conversations at a glance** | **Left Sidebar (Active Dock & Rows)** | Jump between running, waiting, and recently completed sessions; hover any active row for live token, cache hit, cost, and speed telemetry. |
| **Inspect context composition & speed** | **Composer Footer** | Click the percentage ring for the 9-part **Context Window** breakdown; click the green `tok/s` readout for the **Session Stats** popover and subagent totals. |
| **Audit token spend & cache drops** | **Keel -> Usage / Requests / Quota** | Filter by custom date range, account, or model; spot short-interval cache drops, review TTFT P50/P90, and check remaining model quota rings. |
| **Ask Antigravity Agent directly** | **Any Conversation** | Keel ships a built-in `keel` skill. Ask the agent to diagnose memory/FD health, summarize weekly token usage, or archive idle hotspots. |

### Automatic CDP Bootstrap (Zero Dock Changes) & Optional Direct Launcher

By default (**Settings -> Keel -> Modules -> Auto-enable debug port on cold start**), whenever you launch or update-restart Antigravity normally without `--remote-debugging-port`, Keel detects the fresh cold start (with zero active conversations) and gracefully relaunches Antigravity once with `--remote-debugging-port=0`, `GOMEMLIMIT`, and `GOGC`, without modifying `/Applications/Antigravity.app` or requiring any Dock icon swap. Once connected, the cooldown clears automatically so every future restart works seamlessly.

If you prefer zero relaunch flicker on macOS, you can optionally create `~/Applications/Antigravity (Keel).app` from **Settings -> Keel -> Guard**.

---

## Local Data & Privacy

Keel runs **100% locally** on `127.0.0.1` with a per-session random auth token. No conversation data, prompts, or telemetry are ever sent to external servers.

| Path | Purpose |
| :--- | :--- |
| `~/.gemini/config/plugins/agy-keel` | Installed plugin directory |
| `~/.gemini/antigravity/keel/config.json` | Module toggles and preferences |
| `~/.gemini/antigravity/keel/usage.sqlite` | Incremental SQLite telemetry index |
| `~/.gemini/antigravity/keel/custom.css` | Optional custom workspace stylesheet |
| `~/.gemini/archive/` | Lossless `.tar.gz` screenshot & CLI DB archives (untouched by uninstall) |

---

## Uninstall

```bash
# Uninstall plugin and remove Keel cache (~/.gemini/antigravity/keel)
sh ./uninstall.sh

# Or keep your config and usage.sqlite database for future reinstall
sh ./uninstall.sh --keep-config
```

Uninstalling never touches your Antigravity conversations, lossless archives (`~/.gemini/archive/`), or other plugins.

---

## FAQ

- **Why does Renderer JS Heap or host UI polish say "Debug channel unavailable"?**
  Host DOM injection, Renderer JS heap inspection, and gentle V8 GC require Antigravity's local DevTools port (`DevToolsActivePort`). Keel enables **Auto-enable debug port on cold start** by default (zero Dock icon change). If you installed Keel into an already-running session, click **Restart in Debug Mode** in the top banner of the Keel panel or restart Antigravity once.
- **Can Keel coexist with Powertools?**
  Yes. When Keel detects Powertools' composer widget in the host DOM, its inline composer indicator automatically yields to avoid duplicate controls.
- **How do I update Keel?**
  Pull the latest code and run `sh ./install.sh` (or `agy plugin update` / re-run `agy plugin install`), then hot-reload with `agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel`.

---

## Development, Testing & CI/CD

```bash
npm run typecheck   # Strict TypeScript checking (tsc --noEmit)
npm run verify      # Version sync, 100% pure TS (<=400 lines/file), shell <= 25 KB, single observer & Satin rules
npm test            # Full unit & e2e test suite (node --test test/*.test.ts)
npm run pack:plugin # Package .tar.gz, .zip, and SHA256SUMS.txt into dist/
npm run preview     # Start local UI preview server on http://127.0.0.1:4192
```

### Automated GitHub Actions CI/CD
- **CI (`.github/workflows/ci.yml`)**: Runs on every push to `main` and every pull request across a **4-job matrix (`ubuntu-latest` & `macos-latest` x Node `22` & `24`)**, executing `npm run typecheck`, `npm run verify`, `npm test`, release archive packaging, `SHA256SUMS.txt` integrity checks, and artifact upload.
- **Release (`.github/workflows/release.yml`)**: Triggered automatically when pushing a semantic tag `v*` (or manually via `workflow_dispatch` with a target version). It verifies manifest/tag consistency, runs all tests, builds `agy-keel-v*.tar.gz`, `agy-keel-v*.zip`, and `SHA256SUMS.txt`, and publishes a GitHub Release with installation instructions and generated release notes.

## License

[MIT](./LICENSE)

---
name: keel
description: Diagnose Antigravity memory and FD health, inspect live running/waiting sessions, query incremental SQLite token usage and cache hit rates, archive idle PNG/CLI DB hotspots, and trigger gentle Renderer V8 GC through the Keel unified microkernel plugin.
---

# Keel (`agy-keel`) Unified Skill

Use this skill when the user asks to:
- Check Antigravity memory breakdown (core engine, renderers, sidecars, session child tasks), open file descriptors, or `GOMEMLIMIT` protection.
- Run gentle Renderer V8 garbage collection without reloading open conversations.
- Archive idle `brain/` PNG screenshots or stale `antigravity-cli` SQLite databases losslessly, or restore previous archives.
- Inspect currently running, waiting, or recently completed conversations and their live duration, token count, cache hit rate, estimated cost, and throughput.
- Summarize weekly/daily token usage, model distribution, TTFT P50/P90, or short-interval cache drop anomalies.

## Safety Boundaries

1. **Never interrupt active sessions**: never kill `Antigravity`, `language_server`, or Renderer processes.
2. **Never run `vmmap` against `language_server`**: rely strictly on Keel's zero-intrusion collector (`ps`, `top`, `lsof`, `sysctl`).
3. **Never destructively delete user history**: archiving is always lossless into `~/.gemini/archive/` with tar integrity checks and one-click restore.
4. **Stay featherweight**: respect module toggles in `~/.gemini/antigravity/keel/config.json`; disabled modules load zero code and inject zero renderer bytes.

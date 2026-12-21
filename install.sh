#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/agy-keel"
LINK_MODE=0

for arg in "$@"; do
  if [ "$arg" = "--link" ]; then
    LINK_MODE=1
  fi
done

mkdir -p "$(dirname "$TARGET_DIR")"

if [ "$LINK_MODE" -eq 1 ]; then
  rm -rf "$TARGET_DIR"
  ln -s "$SCRIPT_DIR" "$TARGET_DIR"
  echo "[agy-keel] Symlinked $SCRIPT_DIR -> $TARGET_DIR"
else
  rm -rf "$TARGET_DIR"
  mkdir -p "$TARGET_DIR"
  cp -R "$SCRIPT_DIR/package.json" "$SCRIPT_DIR/plugin.json" "$SCRIPT_DIR/hooks.json" "$SCRIPT_DIR/tsconfig.json" "$SCRIPT_DIR/LICENSE" \
        "$SCRIPT_DIR/README.md" "$SCRIPT_DIR/README_ZH.md" \
        "$SCRIPT_DIR/assets" "$SCRIPT_DIR/src" "$SCRIPT_DIR/sidecars" "$SCRIPT_DIR/skills" \
        "$SCRIPT_DIR/install.sh" "$SCRIPT_DIR/uninstall.sh" "$SCRIPT_DIR/install.ps1" "$SCRIPT_DIR/uninstall.ps1" \
        "$TARGET_DIR/"
  echo "[agy-keel] Installed into $TARGET_DIR"
fi

if command -v agy >/dev/null 2>&1; then
  agy plugin validate "$TARGET_DIR" --strict || true
fi

echo "[agy-keel] Done. Enable immediately with: agy plugin enable agy-keel (or restart Antigravity after active tasks finish)."

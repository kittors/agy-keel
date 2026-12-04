#!/bin/sh
set -eu

TARGET_DIR="${HOME}/.gemini/config/plugins/agy-keel"
DATA_DIR="${HOME}/.gemini/antigravity/keel"
MANAGED_RULE="${HOME}/.gemini/config/rules/keel-session-rules.md"
KEEP_CONFIG=0

for arg in "$@"; do
  if [ "$arg" = "--keep-config" ]; then
    KEEP_CONFIG=1
  fi
done

if [ -L "$TARGET_DIR" ] || [ -d "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "[agy-keel] Removed plugin directory: $TARGET_DIR"
else
  echo "[agy-keel] Plugin directory not found: $TARGET_DIR"
fi

if [ "$KEEP_CONFIG" -eq 0 ] && [ -d "$DATA_DIR" ]; then
  rm -rf "$DATA_DIR"
  echo "[agy-keel] Removed local Keel data: $DATA_DIR"
elif [ "$KEEP_CONFIG" -eq 1 ]; then
  echo "[agy-keel] Preserved config and telemetry cache at: $DATA_DIR"
fi

if [ -f "$MANAGED_RULE" ] && grep -q "managed-by: agy-keel" "$MANAGED_RULE" 2>/dev/null; then
  rm -f "$MANAGED_RULE"
  echo "[agy-keel] Removed managed session rules: $MANAGED_RULE"
fi

echo "[agy-keel] Uninstalled cleanly. Conversations and lossless archives (~/.gemini/archive/) were untouched."

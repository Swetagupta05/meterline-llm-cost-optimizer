#!/usr/bin/env bash
set -euo pipefail

NEEDLE="TODO""(user)"

if git grep -n --fixed-strings "$NEEDLE" -- . ':!scripts/check-todos.sh' ':!scripts/check-todos.mjs'; then
  echo "ERROR: Found unresolved $NEEDLE markers above. Resolve all before submitting." >&2
  exit 1
fi

echo "OK: Zero $NEEDLE markers found in tracked repository files."

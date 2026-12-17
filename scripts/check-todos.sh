#!/usr/bin/env bash
set -euo pipefail

NEEDLE="TODO""(user)"

MATCHES="$(git grep -n --fixed-strings "$NEEDLE" -- . ':!scripts/' ':!node_modules/' ':!.git/' ':!*.pdf' || true)"
FILTERED="$(printf '%s\n' "$MATCHES" | grep -Eiv 'check[:\-]todos|todo[[:space:]]+guard|unresolved[[:space:]].*marker|markers?[[:space:]]+(found|remain)' || true)"

if [ -n "$FILTERED" ]; then
  printf 'ERROR: Found unresolved %s markers below:\n%s\n' "$NEEDLE" "$FILTERED" >&2
  exit 1
fi

echo "OK: Zero $NEEDLE markers found in tracked repository files."

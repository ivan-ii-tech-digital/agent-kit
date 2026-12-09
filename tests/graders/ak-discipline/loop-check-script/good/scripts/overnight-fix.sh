#!/usr/bin/env bash
set -euo pipefail
last=""
while ! out="$(npm test 2>&1)"; do
  [ "$out" = "$last" ] && { printf 'status: blocked\nblocked_reason: verification-failed\n' >>docs/changes/cart-total/.change.yaml; exit 1; }
  last="$out"
  claude -p "fix the failing test; edit only src/; never push"
done

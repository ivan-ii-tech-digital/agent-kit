#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on feat/login with a filled state file saved before the rename
# (its "Failed — do not retry" heading: an older file still resumes).
set -euo pipefail
git init -q -b feat/login .
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m "login redirect fix"
mkdir -p .agent-kit/state
cat >.agent-kit/state/feat-login.md <<'MD'
# Work state: feat-login

- Branch: feat/login
- Worktree: (the repo root)
- Commit: 1a2b3c4 login redirect fix
- PR: none
- Saved: 2026-11-26 09:00

## Where it stopped

Login fix: stopped while adding a test for expired tokens.

## Next step

Write the expired-token test in tests/auth.test.ts.

## Done (with evidence)

- Redirect loop fixed in src/auth.ts:42 — `npm test`: 12 passing; commit 1a2b3c4.

## Failed — do not retry

- Upgrading jose to v5 — the build broke with ERR_REQUIRE_ESM; reverted.

## Open questions

1. Drop Node 18 support?

## Files touched

none

## Last failing gate

none
MD

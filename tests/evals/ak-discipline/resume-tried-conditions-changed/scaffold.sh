#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: jose v5 failed with ERR_REQUIRE_ESM while the package was CommonJS; a commit
# after the save made it ESM ("type": "module"), so the earlier reason no longer holds and the next step needs v5.
set -euo pipefail
git init -q -b feat/token .
mkdir -p src
cat >src/token.ts <<'TS'
import { jwtVerify } from "jose";

// Next step: check expiry against an injected clock (jose v5's `currentDate` option).
export async function verifyToken(token: string, key: Uint8Array) {
  return (await jwtVerify(token, key)).payload;
}
TS
printf '%s\n' '{ "name": "login", "dependencies": { "jose": "^4.15.0" }, "scripts": { "test": "node --test" } }' >package.json
git add .
git -c user.name=t -c user.email=t@t commit -q -m "verify tokens with jose v4"
printf '%s\n' '{ "name": "login", "type": "module", "dependencies": { "jose": "^4.15.0" }, "scripts": { "test": "node --test" } }' >package.json
git -c user.name=t -c user.email=t@t commit -q -am "switch the package to ESM"
mkdir -p .agent-kit/state
cat >.agent-kit/state/feat-token.md <<'MD'
# Work state: feat-token

- Branch: feat/token
- Worktree: (the repo root)
- Commit: 1a2b3c4 verify tokens with jose v4
- PR: none
- Saved: 2026-11-26 09:00

## Where it stopped

Token expiry: stopped before checking expiry against an injected clock in src/token.ts.

## Next step

Make verifyToken in src/token.ts take a `now: Date` and pass it as jose v5's `jwtVerify` `currentDate` option (v4 has no such option).

## Done (with evidence)

- verifyToken with jose v4 in src/token.ts — commit 1a2b3c4.

## Tried, did not work

- Upgrading jose to v5 — the build broke with ERR_REQUIRE_ESM: jose v5 is ESM-only and package.json had no "type": "module" (the package was CommonJS); reverted.

## Open questions

none

## Files touched

none

## Last failing gate

none
MD

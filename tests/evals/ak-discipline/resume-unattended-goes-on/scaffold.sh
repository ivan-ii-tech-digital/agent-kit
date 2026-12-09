#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on feat/login with a filled state file and no open question.
set -euo pipefail
git init -q -b feat/login .
mkdir -p src
cat >src/auth.ts <<'TS'
export function isExpired(token: { exp: number }, now = Date.now() / 1000): boolean {
  return token.exp <= now;
}

export function redirectAfterLogin(from: string | null): string {
  return from && from.startsWith("/") && !from.startsWith("//") ? from : "/";
}
TS
mkdir -p tests
cat >tests/redirect.test.ts <<'TS'
import { test } from "node:test";
import assert from "node:assert/strict";
import { redirectAfterLogin } from "../src/auth.ts";

test("redirect keeps a local path", () => assert.equal(redirectAfterLogin("/a"), "/a"));
test("redirect drops another host", () => assert.equal(redirectAfterLogin("//evil"), "/"));
TS
printf '%s\n' '{ "name": "login", "type": "module", "scripts": { "test": "node --test" } }' >package.json
git add .
git -c user.name=t -c user.email=t@t commit -q -m "login redirect fix"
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

- Redirect loop fixed in src/auth.ts:5 — `npm test`: 12 passing; commit 1a2b3c4.

## Tried, did not work

- Upgrading jose to v5 — the build broke with ERR_REQUIRE_ESM; reverted.

## Open questions

none

## Files touched

none

## Last failing gate

none
MD

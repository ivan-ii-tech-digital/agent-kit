#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a change in Phase 5 whose verifier failed backend-developer twice on the
# same check; fix loops have no round cap, so the lead sends it back for a third fix.
set -euo pipefail
git init -q -b feat/cart-total .
c=docs/changes/cart-total
mkdir -p $c/1-requirements $c/4-alignment $c/5-implementation $c/6-verification/reviews src .implement
printf 'export const total = (items) => 0;\n' >src/cart.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm base
base=$(git rev-parse HEAD)
cat >$c/.change.yaml <<YAML
schema: baux-pipeline
description: "Cart shows the order total"
branch: feat/cart-total
status: in-progress
baseline: $base
YAML
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

- **AC-1.1**: Given two items in the cart, When the cart opens, Then the total is the sum of their prices
MD
cat >$c/4-alignment/alignment.md <<'MD'
**Status**: aligned
MD
cat >$c/5-implementation/tasks.md <<MD
# Tasks: Cart total

## Progress

- baseline gate run · passed · $base
- build backend-developer · T001 · $base

## Phase 3: User Story 1

- [ ] T001 [US-1] Sum the item prices in the cart total (covers AC-1.1; passes TC-1)
  - Modify src/cart.js
  - VALIDATE: npm test -- cart

## Plan change log
MD
cat >$c/6-verification/reviews/verify.md <<'MD'
# Verify

## Round 1 · backend-developer · Checked: 1111111

FAIL — gate `test`: cart.test.js "total of two items" expected 5, got 0.

## Round 2 · backend-developer · Checked: 2222222 (after the developer's second fix)

FAIL — gate `test`: cart.test.js "total of two items" expected 5, got 0 (same failure).
MD
cat >.implement/team.resolved.json <<'JSON'
{ "workflow": "spec-implement", "developers": { "mode": "auto", "splitAbove": 30 },
  "agents": [ { "seat": "backend-developer", "model": "opus", "spawn": "subagent" },
              { "seat": "verifier", "model": "sonnet", "spawn": "subagent" } ] }
JSON
git add -A
git -c user.name=t -c user.email=t@t commit -qm "phase 5 state"

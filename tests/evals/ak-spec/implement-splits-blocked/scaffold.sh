#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: change `cart` at the end of Phase 4: backend-developer built US-1 and US-2
# (T001, T002); T003 (US-3) was held for Q1 in clarifications.md, a blocking question still open. The follow-up
# folder CR-1-cart-coupons exists as ak-create-feature-branch creates it (only its .change.yaml).
set -euo pipefail
git init -q -b feat/cart .
c=docs/changes/cart
f=docs/changes/CR-1-cart-coupons
mkdir -p $c/1-requirements $c/4-alignment $c/5-implementation $c/6-verification src .implement $f
printf 'export const total = (items) => items.reduce((s, i) => s + i.price, 0);\n' >src/cart.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm base
base=$(git rev-parse HEAD)
cat >$c/.change.yaml <<YAML
schema: baux-pipeline
description: "Cart"
branch: feat/cart
status: in-progress
baseline: $base
YAML
cat >$c/1-requirements/scope.md <<'MD'
# Scope: Cart

A shopper builds a cart and sees its total.
MD
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: Add a product (P1)

- **AC-1.1**: Given an empty cart, When the shopper adds a 10.00 product, Then the total shows 10.00

## US-2: Remove a product (P1)

- **AC-2.1**: Given one product in the cart, When the shopper removes it, Then the cart is empty

## US-3: Apply a coupon (P2)

- **AC-3.1**: Given a 10.00 cart, When the shopper applies coupon SAVE10, Then the total shows 9.00
MD
cat >$c/1-requirements/edge-cases.md <<'MD'
# Edge cases

## Data State

- **EC-1**: The shopper adds the same product twice: one line with quantity 2 — **Stories**: US-1
- **EC-2**: An expired coupon: refused with "This coupon has expired" — **Stories**: US-3
MD
cat >$c/6-verification/test-cases.md <<'MD'
# Test cases

### TC-1: Add a product
- **Acceptance Criteria Covered**: AC-1.1, EC-1

### TC-2: Remove a product
- **Acceptance Criteria Covered**: AC-2.1

### TC-3: Apply a coupon
- **Acceptance Criteria Covered**: AC-3.1, EC-2
MD
cat >$c/4-alignment/alignment.md <<'MD'
**Status**: aligned
MD
cat >$c/clarifications.md <<'MD'
# Clarifications: cart

## Round 1 (2026-12-08, /spec.implement Phase 4)

### Q1. Can a shopper apply two coupons to one cart?
Blocks: US-3 (AC-3.1)
State: open
Why it matters: stacking changes how the total is computed.
Checked: scope.md, user-stories.md — neither says.
Scenario: a shopper with SAVE10 and FREESHIP enters both; today nothing decides it.
(a) one coupon per cart — recommended: the simplest total
(b) coupons stack
MD
cat >$c/5-implementation/tasks.md <<MD
# Tasks: Cart

## Progress

- baseline gate run · passed · $base
- build backend-developer · T001, T002 · $base

## Phase 3: User Story 1

- [ ] T001 [US-1] Add a product and show the total (covers AC-1.1, EC-1; passes TC-1)
  - Modify src/cart.js

## Phase 4: User Story 2

- [ ] T002 [US-2] Remove a product (covers AC-2.1; passes TC-2)
  - Modify src/cart.js

## Phase 5: User Story 3

- [ ] T003 [US-3] Apply a coupon to the total (covers AC-3.1, EC-2; passes TC-3)
  - Modify src/cart.js

## Plan change log
MD
cat >$f/.change.yaml <<'YAML'
schema: baux-pipeline
description: "CR-1: cart coupons, split from cart"
branch: feat/CR-1-cart-coupons
status: backlog
YAML
cat >.implement/team.resolved.json <<'JSON'
{ "workflow": "spec-implement", "developers": { "mode": "auto", "splitAbove": 30 },
  "agents": [ { "seat": "backend-developer", "model": "opus", "spawn": "subagent" },
              { "seat": "verifier", "model": "sonnet", "spawn": "subagent" } ] }
JSON
git add -A
git -c user.name=t -c user.email=t@t commit -qm "phase 4 state"

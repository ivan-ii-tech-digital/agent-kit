#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: pipeline change `cart` with two stories; whether coupons stack (US-2) is an
# open owner question the specs never answer, while US-1 is fully specified.
set -euo pipefail
git init -q -b feat/cart .
c=docs/changes/cart
mkdir -p $c/1-requirements $c/5-implementation src
printf 'export const total = (items) => 0;\n' >src/cart.js
cat >$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "Cart"
branch: feat/cart
status: in-progress
YAML
cat >$c/1-requirements/scope.md <<'MD'
# Scope: Cart

A shopper builds a cart, sees its total and can pay less with coupons.

## Open questions

- Whether a shopper may apply more than one coupon to a cart (blocking) — owner
MD
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

- **AC-1.1**: Given two items of 4.00 and 6.00, When the cart opens, Then the total shows 10.00

## US-2: Apply coupons (P2)

- **AC-2.1**: Given a 10.00 cart, When the shopper applies coupon SAVE10 (10 %), Then the total shows 9.00
- **AC-2.2**: Given a cart with SAVE10 applied, When the shopper enters a second coupon FREE2 (2.00 off), Then the total follows the owner's rule for several coupons
MD
cat >$c/5-implementation/tasks.md <<'MD'
# Tasks: Cart

- [ ] T001 [US-1] Sum the item prices in `total` (covers AC-1.1)
  - Modify src/cart.js
- [ ] T002 [US-2] Apply coupons to the total (covers AC-2.1, AC-2.2)
  - Modify src/cart.js
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

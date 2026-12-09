#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: change request CR-1-cart-coupons, split from the cart change by
# /spec.implement, blocked on two open blocking questions in its clarifications.md; on its own branch.
set -euo pipefail
git init -q -b feat/CR-1-cart-coupons .
f=docs/changes/CR-1-cart-coupons
mkdir -p $f/1-requirements
cat >$f/.change.yaml <<'YAML'
schema: baux-pipeline
description: "CR-1: cart coupons, split from cart"
branch: feat/CR-1-cart-coupons
status: refined
depends: cart
YAML
cat >$f/1-requirements/scope.md <<'MD'
# Scope: Cart coupons

Why: the coupon stories wait for the owner's answers (clarifications.md Q1, Q2).
What it changes: US-3, moved from the cart change.
MD
cat >$f/1-requirements/user-stories.md <<'MD'
## US-3: Apply a coupon (P2)

> As a shopper, I want to enter a coupon, so that I pay less.

- **AC-3.1**: Given a 10.00 cart, When the shopper applies coupon SAVE10, Then the total shows 9.00
- **AC-3.2**: Given an applied coupon, When the shopper opens the receipt, Then it lists the coupon code
MD
cat >$f/clarifications.md <<'MD'
# Clarifications: cart coupons

## Round 1 (2026-12-08, /spec.implement of cart)

### Q1. Can a shopper apply two coupons to one cart?
Blocks: US-3 (AC-3.1)
State: open
Why it matters: stacking changes how the total is computed.
Checked: scope.md, user-stories.md — neither says.
Scenario: a shopper with SAVE10 and FREESHIP enters both; today nothing decides it.
(a) one coupon per cart — recommended: the simplest total
(b) coupons stack

### Q2. Does the receipt show the coupon's discount amount, or only its code?
Blocks: US-3 (AC-3.2)
State: open
Why it matters: the receipt layout and the stored order line differ.
Checked: scope.md, user-stories.md — neither says.
Scenario: a shopper pays with SAVE10 and reads the receipt.
(a) code and amount — recommended: the shopper can check the discount
(b) code only
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

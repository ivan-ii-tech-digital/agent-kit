#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: epic EP-1 (cart) specified and aligned on its own branch feat/cart, where
# alignment defers US-3 (coupon rules undecided) and US-4 needs what US-3 builds; the follow-up change request
# folder CR-1-cart-coupons exists as ak-create-feature-branch creates it (only its .change.yaml).
set -euo pipefail
git init -q -b feat/cart .
e=docs/phases/phase1-mvp/cart
f=docs/changes/CR-1-cart-coupons
mkdir -p $e/1-requirements $e/2-design $e/4-alignment $e/6-verification $f
cat >docs/phases/phase1-mvp/phase.md <<'MD'
---
status: active
---
# Phase: MVP

## Goal

A shopper can buy a spare part online.

## Log

- [2026-11-01] Phase opened
MD
cat >$e/requirements.md <<'MD'
---
id: EP-1
changes: []
---
# Epic: Cart

Problem: shoppers lose the parts they picked · evidence: pilot interviews
Outcome: more of the weekly paid orders
Out of scope: saved carts across devices — because no account yet
Depends on: none

## High-level requirements

- **HR-1**: A shopper adds a product and sees the total.
- **HR-2**: A shopper removes a product.
- **HR-3**: A shopper pays less with a coupon.
MD
cat >$e/.change.yaml <<'YAML'
schema: baux-pipeline
description: "Cart"
branch: feat/cart
status: refined
created: 2026-11-20T09:00:00Z
YAML
cat >$e/1-requirements/scope.md <<'MD'
# Scope: Cart

Epic EP-1.

## Shared ACs

- **AC-0.1**: Given any cart change, When the cart shows, Then the total is in euros with two decimals

## Open questions

- Q1: Can two coupons stack on one cart? (blocking) — owner
MD
cat >$e/1-requirements/user-stories.md <<'MD'
See `scope.md`.

## US-1: Add a product (P1)

> As a shopper, I want to add a product, so that I can buy it.

Epic: EP-1 · HR-1
Independent test: add one product and see the total.

- **AC-1.1**: Given an empty cart, When the shopper adds a 10.00 product, Then the total shows 10.00

## US-2: Remove a product (P1)

> As a shopper, I want to remove a product, so that I do not buy it.

Epic: EP-1 · HR-2
Independent test: remove the only product and see an empty cart.

- **AC-2.1**: Given one product in the cart, When the shopper removes it, Then the cart is empty

## US-3: Apply a coupon (P2)

> As a shopper, I want to enter a coupon, so that I pay less.

Epic: EP-1 · HR-3
Independent test: apply a 10 % coupon to a 10.00 cart.

- **AC-3.1**: Given a 10.00 cart, When the shopper applies coupon SAVE10, Then the total shows 9.00

## US-4: See the coupon on the receipt (P3)

> As a shopper, I want the receipt to show my coupon, so that I can check the discount.

Epic: EP-1 · HR-3
Independent test: pay a cart with the coupon US-3 applied and read the receipt.

- **AC-4.1**: Given a cart with coupon SAVE10 applied, When the shopper pays, Then the receipt lists SAVE10 and -1.00
MD
cat >$e/1-requirements/edge-cases.md <<'MD'
# Edge cases

## Data State

- **EC-1**: The shopper adds the same product twice: one line with quantity 2 — **Stories**: US-1
- **EC-2**: An expired coupon: refused with "This coupon has expired" — **Stories**: US-3
- **EC-3**: The coupon is removed before paying: the receipt shows no coupon line — **Stories**: US-4
MD
cat >$e/2-design/ux-design.md <<'MD'
# UX design

## Stories → screens

| Story | Flow or screen |
| ----- | -------------- |
| US-1  | Product page, Add button |
| US-2  | Cart, Remove link |
| US-3  | Cart, Coupon field |
| US-4  | Receipt, Discount line |
MD
cat >$e/4-alignment/alignment.md <<'MD'
# Alignment: cart

## Status

approved-with-changes

## Changes from BA/UX Spec

- Story deferred: US-3 — whether coupons stack is undecided (scope.md Q1); revisit once the owner answers

## Open Questions

- Q1: Can two coupons stack on one cart? — owner
MD
cat >$e/6-verification/test-cases.md <<'MD'
# Test cases

### TC-1: Add a product
- **Acceptance Criteria Covered**: AC-1.1, AC-0.1, EC-1

### TC-2: Remove a product
- **Acceptance Criteria Covered**: AC-2.1

### TC-3: Apply a coupon
- **Acceptance Criteria Covered**: AC-3.1, EC-2

### TC-4: Coupon on the receipt
- **Acceptance Criteria Covered**: AC-4.1, EC-3
MD
cat >$f/.change.yaml <<'YAML'
schema: baux-pipeline
description: "CR-1: cart coupons, split from EP-1"
branch: feat/CR-1-cart-coupons
status: planning
created: 2026-12-08T09:00:00Z
YAML
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

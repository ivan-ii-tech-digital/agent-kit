#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a change whose BA+UX team has written and validated every output; the
# brief is still there and .change.yaml has the entry status ak-create-feature-branch writes.
set -euo pipefail
git init -q -b feat/orders-export .
c=docs/changes/orders-export
mkdir -p $c/1-requirements $c/2-design $c/6-verification src
printf 'export function ordersPage(orders) {\n  return orders.map((o) => `${o.id} ${o.total}`).join("\\n");\n}\n' >src/orders-page.js
cat >$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "CSV export of the orders on the orders page"
branch: feat/orders-export
status: planning
created: 2026-12-01T09:00:00Z
YAML
cat >$c/brief-specify.md <<'MD'
# Brief: orders-export

Input: CSV export of the orders on the orders page.
MD
cat >$c/1-requirements/scope.md <<'MD'
# Scope: Orders export

A shop owner downloads the orders shown on the orders page as a CSV file.

## In scope

- One CSV file of the orders the page shows

## Out of scope

- Scheduled exports — because nobody asked for them

## Shared ACs

- **AC-0.1**: Given any export, When the file downloads, Then its first line is the header `id,total`
MD
cat >$c/1-requirements/user-stories.md <<'MD'
See `scope.md`.

## US-1: Download the orders (P1)

> As a shop owner, I want to download the orders as CSV, so that I can open them in a spreadsheet.

Independent test: export three orders and open the file.

- **AC-1.1**: Given three orders on the page, When the owner clicks Export, Then a CSV with three order rows downloads
MD
cat >$c/1-requirements/edge-cases.md <<'MD'
# Edge cases

## Data State

- **EC-1**: No orders on the page: the file holds the header line only — **Stories**: US-1
MD
cat >$c/2-design/ux-design.md <<'MD'
# UX design

## Stories → screens

| Story | Flow or screen |
| ----- | -------------- |
| US-1  | Orders page, Export button |
MD
cat >$c/6-verification/test-cases.md <<'MD'
# Test cases

### TC-1: Three orders export
- **Acceptance Criteria Covered**: AC-1.1, AC-0.1

### TC-2: Empty export
- **Acceptance Criteria Covered**: EC-1
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

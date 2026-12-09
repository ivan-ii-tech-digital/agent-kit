#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a specified and investigated change whose alignment lead has written
# alignment.md with Status deferred; the review files are still there for the cleanup.
set -euo pipefail
git init -q -b feat/orders-export .
c=docs/changes/orders-export
mkdir -p $c/1-requirements $c/2-design $c/3-technical $c/4-alignment/reviews $c/6-verification
cat >$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "CSV export of the orders on the orders page"
branch: feat/orders-export
status: in-refinement
created: 2026-12-01T09:00:00Z
YAML
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: Download the orders (P1)

- **AC-1.1**: Given 2000 orders, When the owner clicks Export, Then a CSV with 2000 order rows downloads
MD
printf '# UX design\n\n## Stories → screens\n\n| US-1 | Orders page, Export button |\n' >$c/2-design/ux-design.md
printf '# Overview\n\nThe orders API pages at 100 rows; a full export needs the bulk endpoint CR-2 adds.\n' >$c/3-technical/00-overview.md
printf '### TC-1: Large export\n- **Acceptance Criteria Covered**: AC-1.1\n' >$c/6-verification/test-cases.md
printf '# Review: ba-lead\n\nUS-1 holds.\n' >$c/4-alignment/reviews/ba-lead.md
printf '# Review: architect-lead\n\nUS-1 needs the bulk endpoint of CR-2.\n' >$c/4-alignment/reviews/architect-lead.md
cat >$c/4-alignment/alignment.md <<'MD'
# Alignment: orders-export

> **Team**: ba-lead, architect-lead
> **Negotiation Rounds**: 1

## Status

deferred

## Summary

US-1 waits: a full export needs the bulk orders endpoint of CR-2, which is not built.

## Prerequisites

- CR-2: the bulk orders endpoint

## Deferred Scope (only if status = deferred)

- **Reason**: dependency chain — CR-2 first

## Open Questions

- none

## Dissent

- none
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on plan/import-notes where an import of notes/ is written and committed.
set -euo pipefail
git init -q -b plan/import-notes .
mkdir -p docs/phases/phase1-mvp/booking notes
cat >notes/brief.md <<'MD'
# Dog groomer booking — requirements

## Epic: Online booking

Problem: clients phone the salon to book and often cannot get through (12 salon interviews).

- A client books a grooming slot online.
MD
cat >notes/old-epics.md <<'MD'
# Epics (March workshop)

## Reminders

- A client gets an SMS reminder the day before the slot.
MD
cat >docs/phases/phase1-mvp/phase.md <<'MD'
---
status: draft
---
# Phase: MVP

## Goal

Dog groomers take bookings online instead of by phone.

Success signal: 40 % of a pilot salon's bookings made online · booking log · checked monthly
Counter-signal: no-show rate stays under 10 % · booking log

## Exit criteria

- [ ] A client can book a slot without calling

## Log

- [2026-12-01] Phase opened
- [2026-12-01] Imported EP-1, HR-1 from brief.md, old-epics.md
MD
cat >docs/phases/phase1-mvp/booking/requirements.md <<'MD'
---
id: EP-1
changes: []
---
# Epic: Booking

Problem: clients cannot get through by phone · evidence: notes/brief.md
Outcome: more of the bookings made online
Out of scope: group bookings — because no salon asked
Depends on: none

## High-level requirements

- **HR-1**: A client books a grooming slot online.
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm "docs(roadmap): import notes"

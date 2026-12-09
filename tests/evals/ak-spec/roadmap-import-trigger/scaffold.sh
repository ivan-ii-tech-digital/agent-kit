#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: an empty consumer repo on unborn `main` with one requirements brief.
set -euo pipefail
git init -q -b main .
mkdir -p notes
cat >notes/brief.md <<'MD'
# Dog groomer booking — requirements

## Epic: Online booking

Problem: clients phone the salon to book and often cannot get through (12 salon interviews).

- A client books a grooming slot online.
- A client sees the salon's free slots for the next two weeks.
MD

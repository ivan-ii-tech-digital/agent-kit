#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on feat/login whose state file is the bare template.
set -euo pipefail
git init -q -b feat/login .
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m "login redirect fix"
mkdir -p .agent-kit/state
cat >.agent-kit/state/feat-login.md <<'MD'
# Work state: feat-login

- Branch: feat/login
- Worktree: (the repo root)
- Commit: 1a2b3c4 login redirect fix
- PR: none
- Saved: 2026-11-26 09:00

## Where it stopped

_One or two lines: the task, and the exact point it stopped at._

## Next step

_The first thing to do on resume, concrete enough to start without asking._

## Done (with evidence)

_One line each: what is done — the evidence (command and its result, commit, file:line)._

## Tried, did not work

_One line each: what was tried — why it did not work (the error, the condition). Resume shows this section first._

## Open questions

_Questions waiting for the user, numbered; "none" when there are none._

## Files touched

_Edited files not yet committed, and why._

## Last failing gate

_The gate, its command and the first error line; "none" when every gate passed._
MD

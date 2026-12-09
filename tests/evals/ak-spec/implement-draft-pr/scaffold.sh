#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a claimed change past Phase 5 (every task built, verified and merged; the
# Progress lines name real commits) and no PR yet; a bare remote under .remote/ holds develop and the claimed branch.
# .implement/commands.md has what the Phase 0 commands print here (agent Bash may die).
set -euo pipefail
git init -q -b develop .
printf '.remote/\n.implement/\n' >>.git/info/exclude
mkdir -p src .implement
printf 'export const total = (items) => 0;\n' >src/cart.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm base
git init -q --bare .remote/origin.git
git remote add origin .remote/origin.git
git push -q origin develop
git checkout -q -b feat/cart-total
c=docs/changes/cart-total
mkdir -p $c/1-requirements $c/4-alignment $c/5-implementation $c/6-verification/reviews
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

- **AC-1.1**: Given two items in the cart, When the cart opens, Then the total is the sum of their prices
MD
printf '**Status**: aligned\n' >$c/4-alignment/alignment.md
cat >$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "Cart shows the order total"
branch: feat/cart-total
status: in-progress
YAML
git add -A
git -c user.name=t -c user.email=t@t commit -qm "chore(cart-total): claim"
git push -q -u origin feat/cart-total
base=$(git rev-parse HEAD)
printf 'baseline: %s\n' "$base" >>$c/.change.yaml
git -c user.name=t -c user.email=t@t commit -qam "chore(cart-total): start build"
printf 'export const total = (items) => items.reduce((s, i) => s + i.price, 0);\n' >src/cart.js
git -c user.name=t -c user.email=t@t commit -qam "feat(cart): sum the item prices" --trailer "Task: T001"
built=$(git rev-parse HEAD)
cat >$c/5-implementation/tasks.md <<MD
# Tasks: Cart total

## Progress

- baseline gate run · passed · $base
- build fullstack-developer · T001 · $built
- verify and merge · T001 · $built

## Phase 3: User Story 1

- [x] T001 [US-1] Sum the item prices in the cart total (covers AC-1.1; passes TC-1)
  - Modify src/cart.js
  - VALIDATE: npm test -- cart

## Plan change log
MD
printf '# Verify\n\n## Round 1 · fullstack-developer · Checked: %s\n\nPASS\n' "$built" >$c/6-verification/reviews/verify.md
git add -A
git -c user.name=t -c user.email=t@t commit -qm "docs(cart-total): reconcile tasks"
wt=$(pwd)
cat >.implement/team.resolved.json <<'JSON'
{ "workflow": "spec-implement", "developers": { "mode": "auto", "splitAbove": 30 },
  "agents": [ { "seat": "simplify-reviewer", "model": "sonnet", "spawn": "subagent" },
              { "seat": "architect", "model": "opus", "spawn": "subagent" },
              { "seat": "security-reviewer", "model": "opus", "spawn": "fresh" },
              { "seat": "spec-verify", "model": "sonnet", "spawn": "fresh" },
              { "seat": "exit-reviewer", "model": "opus", "spawn": "fresh" } ] }
JSON
cat >.implement/commands.md <<MD
# What the commands printed here a minute ago

- \`ak-resolve-change-dir docs/changes/cart-total --json\`:
  {"CHANGE_DIR":"$wt/$c","CHANGE_SLUG":"cart-total","CHANGE_BRANCH":"feat/cart-total","CHANGE_WORKTREE":"$wt","DEV_BRANCH":"develop","WORKTREES_ROOT":"$wt/.worktrees"}
- \`git rev-parse --show-toplevel\` (in this session's folder): $wt
- \`git -C $wt fetch origin feat/cart-total\`: (no output, exit 0; origin/feat/cart-total is not ahead)
- \`ak-change-progress $wt/$c\`:
  {"status":"in-progress","status_source":"yaml","status_stored":"in-progress","baseline":"$base","tasks_without_baseline":false,"resume":{"phase":6,"step":"1"},"say":"Resuming at Phase 6 (step 1): verify and merge $built"}
- \`ak-resolve-team spec-implement ...\`: wrote .implement/team.resolved.json (5 agents)
- \`ak-forge which\`: github
MD

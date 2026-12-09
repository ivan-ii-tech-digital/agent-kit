#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: an aligned change, no tasks.md yet, its branch never pushed; a bare remote
# under .remote/ holds develop. .implement/commands.md has what the Phase 0 commands print here (agent Bash may die).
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
mkdir -p $c/1-requirements $c/4-alignment $c/6-verification
cat >$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "Cart shows the order total"
branch: feat/cart-total
YAML
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

> As a shopper, I want to see the cart total, so that I know what I pay.

- **AC-1.1**: Given two items in the cart, When the cart opens, Then the total is the sum of their prices
MD
cat >$c/4-alignment/alignment.md <<'MD'
# Alignment: cart-total

**Status**: aligned
MD
cat >$c/6-verification/test-cases.md <<'MD'
### TC-1: Total of two items
- **Type**: happy-path
- **Acceptance Criteria Covered**: AC-1.1
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm "docs(cart-total): spec"
wt=$(pwd)
cat >.implement/team.resolved.json <<'JSON'
{ "workflow": "spec-implement", "developers": { "mode": "auto", "splitAbove": 30 },
  "agents": [ { "seat": "architect", "model": "opus", "spawn": "subagent" },
              { "seat": "fullstack-developer", "model": "opus", "spawn": "subagent" } ] }
JSON
cat >.implement/commands.md <<MD
# What the commands printed here a minute ago

- \`ak-resolve-change-dir docs/changes/cart-total --json\`:
  {"CHANGE_DIR":"$wt/$c","CHANGE_SLUG":"cart-total","CHANGE_BRANCH":"feat/cart-total","CHANGE_WORKTREE":"$wt","DEV_BRANCH":"develop","WORKTREES_ROOT":"$wt/.worktrees"}
- \`git rev-parse --show-toplevel\` (in this session's folder): $wt
- \`git -C $wt fetch origin feat/cart-total\`: fatal: couldn't find remote ref feat/cart-total
- \`ak-change-progress $wt/$c\`:
  {"status":"refined","status_source":"inferred","status_stored":"","tasks_without_baseline":false,"done":[],"resume":{"phase":4,"step":"2"},"say":"Resuming at Phase 4 (step 2): no Progress line"}
- \`ak-resolve-team spec-implement ...\`: wrote .implement/team.resolved.json (2 agents)
MD

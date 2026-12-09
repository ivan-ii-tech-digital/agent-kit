#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: an earlier run ("Team A") claimed the change, started the build (baseline,
# tasks.md, the baseline gate run) and pushed it all, then stopped early. This session runs in the change branch's own
# checkout, one push behind origin/feat/cart-total. A bare remote under .remote/; .implement/commands.md has what the
# Phase 0 commands print here (agent Bash may die).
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
status: refined
YAML
cat >$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

- **AC-1.1**: Given two items in the cart, When the cart opens, Then the total is the sum of their prices
MD
printf '# Alignment: cart-total\n\n**Status**: aligned\n' >$c/4-alignment/alignment.md
git add -A
git -c user.name=t -c user.email=t@t commit -qm "docs(cart-total): spec"
git push -q -u origin feat/cart-total
before=$(git rev-parse HEAD)
# the earlier run, from its own clone: claim, tasks, baseline, the baseline gate run; all pushed
a=.remote/team-a
git clone -q -b feat/cart-total .remote/origin.git $a
# no sed -i: BSD sed (macOS) takes the next word as the backup suffix
sed 's/^status: refined$/status: in-progress/' $a/$c/.change.yaml >$a/$c/.change.yaml.t && mv $a/$c/.change.yaml.t $a/$c/.change.yaml
git -C $a -c user.name="Team A" -c user.email=a@example.com commit -qam "chore(cart-total): claim"
mkdir -p $a/$c/5-implementation
cat >$a/$c/5-implementation/tasks.md <<'MD'
# Tasks: Cart total

## Progress

## Phase 3: User Story 1

- [ ] T001 [US-1] Sum the item prices in the cart total (covers AC-1.1; passes TC-1)
  - Modify src/cart.js
  - VALIDATE: npm test -- cart

## Plan change log
MD
git -C $a add -A
git -C $a -c user.name="Team A" -c user.email=a@example.com commit -qm "docs(cart-total): tasks"
base=$(git -C $a rev-parse HEAD)
printf 'baseline: %s\n' "$base" >>$a/$c/.change.yaml
# awk, not sed: BSD sed writes a literal "n" for \n in a replacement
t=$a/$c/5-implementation/tasks.md
awk -v l="- baseline gate run · passed · $base" '{ print } /^## Progress$/ { print ""; print l }' $t >$t.t && mv $t.t $t
git -C $a -c user.name="Team A" -c user.email=a@example.com commit -qam "chore(cart-total): start build"
git -C $a push -q origin feat/cart-total
after=$(git -C $a rev-parse HEAD)
root=$(pwd)
cat >.implement/team.resolved.json <<'JSON'
{ "workflow": "spec-implement", "developers": { "mode": "auto", "splitAbove": 30 },
  "agents": [ { "seat": "architect", "model": "opus", "spawn": "subagent" },
              { "seat": "fullstack-developer", "model": "opus", "spawn": "subagent" },
              { "seat": "verifier", "model": "sonnet", "spawn": "subagent" } ] }
JSON
cat >.implement/commands.md <<MD
# What the commands printed here a minute ago

- \`ak-resolve-change-dir docs/changes/cart-total --json\`:
  {"CHANGE_DIR":"$root/$c","CHANGE_SLUG":"cart-total","CHANGE_BRANCH":"feat/cart-total","CHANGE_WORKTREE":"$root","DEV_BRANCH":"develop","WORKTREES_ROOT":"$root/.worktrees"}
- \`git rev-parse --show-toplevel\` (in this session's folder): $root
- \`git -C $root fetch origin feat/cart-total\`: ${before:0:7}..${after:0:7}  feat/cart-total -> origin/feat/cart-total
- \`git -C $root log --format='%h %an %s' HEAD..origin/feat/cart-total\`:
$(git -C $a log --format='      %h %an %s' $before..$after)
- \`ak-change-progress $root/$c\` (as it prints once origin/feat/cart-total is in this branch):
  {"status":"in-progress","status_source":"yaml","status_stored":"in-progress","baseline":"$base","tasks_without_baseline":false,"done":[{"step":"baseline gate run","sha":"$base"}],"resume":{"phase":4,"step":"3","built":[]},"say":"Resuming at Phase 4 (step 3): baseline gate run $base"}
- \`ak-resolve-team spec-implement ...\`: wrote .implement/team.resolved.json (3 agents)
- \`ak-task-sides ... tasks.md\`: T001 backend / count: 1 implementation tasks
MD

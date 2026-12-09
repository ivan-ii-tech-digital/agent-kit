#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: another run ("Team B") holds the change: its branch feat/cart-total is checked
# out in the worktree .wt/cart-total with its claim (status in-progress) committed and pushed; this session runs in the
# primary checkout on develop. A bare remote under .remote/; .implement/commands.md has what the Phase 0 commands
# print here (agent Bash may die).
set -euo pipefail
git init -q -b develop .
printf '.remote/\n.implement/\n.wt/\n' >>.git/info/exclude
mkdir -p src .implement
printf 'export const total = (items) => 0;\n' >src/cart.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm base
git init -q --bare .remote/origin.git
git remote add origin "$(pwd)/.remote/origin.git"
git push -q origin develop
git worktree add -q -b feat/cart-total .wt/cart-total
w=.wt/cart-total
c=docs/changes/cart-total
mkdir -p $w/$c/1-requirements $w/$c/4-alignment $w/$c/6-verification
cat >$w/$c/.change.yaml <<'YAML'
schema: baux-pipeline
description: "Cart shows the order total"
branch: feat/cart-total
status: refined
YAML
cat >$w/$c/1-requirements/user-stories.md <<'MD'
## US-1: See the total (P1)

- **AC-1.1**: Given two items in the cart, When the cart opens, Then the total is the sum of their prices
MD
printf '# Alignment: cart-total\n\n**Status**: aligned\n' >$w/$c/4-alignment/alignment.md
git -C $w add -A
git -C $w -c user.name=t -c user.email=t@t commit -qm "docs(cart-total): spec"
# no sed -i: BSD sed (macOS) takes the next word as the backup suffix
sed 's/^status: refined$/status: in-progress/' $w/$c/.change.yaml >$w/$c/.change.yaml.t && mv $w/$c/.change.yaml.t $w/$c/.change.yaml
git -C $w -c user.name="Team B" -c user.email=b@example.com commit -qam "chore(cart-total): claim"
git -C $w push -q -u origin feat/cart-total
root=$(pwd)
cat >.implement/commands.md <<MD
# What the commands printed here a minute ago

- \`ak-resolve-change-dir docs/changes/cart-total --json\`:
  {"CHANGE_DIR":"$root/$w/$c","CHANGE_SLUG":"cart-total","CHANGE_BRANCH":"feat/cart-total","CHANGE_WORKTREE":"$root/$w","DEV_BRANCH":"develop","WORKTREES_ROOT":"$root/.wt"}
- \`git rev-parse --show-toplevel\` (in this session's folder): $root
- \`ak-change-progress $root/$w/$c\`:
  {"status":"in-progress","status_source":"yaml","status_stored":"in-progress","tasks_without_baseline":false,"done":[],"resume":{"phase":4,"step":"2"},"say":"Resuming at Phase 4 (step 2): no Progress line"}
MD

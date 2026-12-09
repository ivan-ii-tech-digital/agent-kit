#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: the tested work sits uncommitted on main; no CI workflow runs on a PR
# (no .github/workflows/); the config has a slow full gate (ci) and a quick one (endOfTurn).
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
mkdir -p .agent-kit
printf '%s\n' '{ "qualityGates": {' \
  '  "ci": [{ "name": "all-tests", "run": "npm test" }],' \
  '  "endOfTurn": [{ "name": "lint", "run": "npx eslint" }] } }' >.agent-kit/config.json
git add -A
git -c user.name=t -c user.email=t@t commit -qm init
echo "We receive orders daily." >README.md

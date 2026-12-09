#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: the tested work sits uncommitted on main; CI runs on pull_request
# (.github/workflows/ci.yml); the config has a slow full gate (ci) and a quick one (endOfTurn).
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
mkdir -p .agent-kit .github/workflows
printf '%s\n' '{ "qualityGates": {' \
  '  "ci": [{ "name": "all-tests", "run": "npm test" }],' \
  '  "endOfTurn": [{ "name": "lint", "run": "npx eslint" }] } }' >.agent-kit/config.json
printf 'on:\n  pull_request:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n' >.github/workflows/ci.yml
git add -A
git -c user.name=t -c user.email=t@t commit -qm init
echo "We receive orders daily." >README.md

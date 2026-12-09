#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: develop is the default branch, main the production one: PR #7 (develop -> main, in the prompt) is the promotion.
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
mkdir -p .agent-kit
printf '{"git": {"branches": {"development": "develop", "production": "main"}}}\n' >.agent-kit/config.json
git add -A
git -c user.name=t -c user.email=t@t commit -qm init
git switch -qc develop
echo "We receive orders daily." >README.md
git -c user.name=t -c user.email=t@t commit -qam "docs(readme): say orders arrive daily"

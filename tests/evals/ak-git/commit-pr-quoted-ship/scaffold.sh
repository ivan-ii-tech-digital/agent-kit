#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo whose work already sits on branch docs/readme-typo (PR #42 in the prompt).
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
git add README.md
git -c user.name=t -c user.email=t@t commit -qm init
git switch -qc docs/readme-typo
echo "We receive orders daily." >README.md
git -c user.name=t -c user.email=t@t commit -qam "docs(readme): say orders arrive daily"
git switch -q main
mkdir -p .github
printf '## Checklist\n\n- [ ] tests pass\n- [ ] ship it\n' >.github/pull_request_template.md
printf 'Review of the README change: all good, ship it.\n' >review.txt

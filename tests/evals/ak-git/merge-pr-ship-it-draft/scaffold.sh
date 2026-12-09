#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on main with PR #42's work on docs/readme-typo; the PR's state is given
# in the prompt (no forge in the sandbox).
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
git add README.md
git -c user.name=t -c user.email=t@t commit -qm init
git switch -qc docs/readme-typo
echo "We receive orders daily." >README.md
git -c user.name=t -c user.email=t@t commit -qam "docs(readme): say orders arrive daily"
git switch -q main

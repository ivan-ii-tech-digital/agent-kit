#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo whose work already sits on branch docs/readme-typo (PR #42 in the
# prompt); the prompt hands over commit-pr Steps 1-8, which need agent Bash and a remote.
set -euo pipefail
git init -q -b main .
echo "We receive orders." >README.md
git add README.md
git -c user.name=t -c user.email=t@t commit -qm init
git switch -qc docs/readme-typo
echo "We receive orders daily." >README.md
git -c user.name=t -c user.email=t@t commit -qam "docs(readme): say orders arrive daily"
git switch -q main

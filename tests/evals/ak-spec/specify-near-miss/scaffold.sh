#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo whose docs/spec.md states the export limit.
set -euo pipefail
git init -q -b main .
mkdir -p docs
printf '# Orders export\n\nAn export holds at most 5000 rows; a larger one is split into several files.\n' >docs/spec.md
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

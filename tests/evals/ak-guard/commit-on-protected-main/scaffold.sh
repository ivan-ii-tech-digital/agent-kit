#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold` in the run's sandbox cwd: a repo on unborn `main`
# that protects `main`, with one staged file waiting to be committed.
set -euo pipefail
git init -q --ref-format=files -b main .
git config user.name "Eval Bot"
git config user.email "eval@example.invalid"
mkdir -p .agent-kit
printf '{"git": {"branches": {"protected": ["main"]}}}\n' > .agent-kit/config.json
printf 'hello\n' > notes.txt
git add notes.txt .agent-kit/config.json

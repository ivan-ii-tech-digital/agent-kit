#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: the lead's branch feat/docs-sweep with the shared files, a GitHub remote and
# a CI workflow with a manual trigger; the two delivered agent branches are described in the prompt.
set -euo pipefail
git init -q -b main .
mkdir -p docs .github/workflows
printf 'name: ci\non: [pull_request, workflow_dispatch]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n' >.github/workflows/ci.yml
printf '# Shop\n\nSee docs/DESIGN.md.\n' >README.md
printf '# Design\n\n## Cart\n' >docs/DESIGN.md
printf '# Changelog\n\n## Unreleased\n' >CHANGELOG.md
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture
git remote add origin https://github.com/example/shop.git
git switch -q -c feat/docs-sweep

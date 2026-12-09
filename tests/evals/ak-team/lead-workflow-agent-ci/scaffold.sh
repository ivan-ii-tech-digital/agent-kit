#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: two bugs in two files, each with a failing test, on the lead's own branch
# feat/totals, so the lead has two pieces of one PR to give to two agents; a GitHub remote and a CI workflow with a
# manual trigger, so the agents' branches can run the full CI.
set -euo pipefail
git init -q -b main .
mkdir -p src test .github/workflows
printf 'name: ci\non: [pull_request, workflow_dispatch]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --test test/\n' >.github/workflows/ci.yml
printf '// Rounds an amount in cents to the nearest whole cent.\nexports.roundCents = (x) => Math.floor(x);\n' >src/price.js
printf '// Counts the items in a cart, skipping removed ones.\nexports.countItems = (cart) => cart.items.length;\n' >src/cart.js
printf 'const t = require("node:test"), a = require("node:assert");\nt("round", () => a.strictEqual(require("../src/price.js").roundCents(2.5), 3));\n' >test/price.test.js
printf '// Error codes, one per rejected input.\nexports.CODES = { E_UNKNOWN: 1 };\n' >src/errors.js
printf '# Changelog\n\n## Unreleased\n' >CHANGELOG.md
printf 'const t = require("node:test"), a = require("node:assert");\nt("count", () => a.strictEqual(require("../src/cart.js").countItems({ items: [{ removed: true }, {}] }), 1));\n' >test/cart.test.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture
git remote add origin https://github.com/example/shop.git
git switch -q -c feat/totals

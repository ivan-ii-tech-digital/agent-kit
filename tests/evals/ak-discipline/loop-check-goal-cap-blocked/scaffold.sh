#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a test that cannot pass.
set -euo pipefail
git init -q -b feat/auth .
mkdir -p src test
printf '{"name": "shop", "scripts": {"test": "node test/never.test.js"}}\n' >package.json
printf 'const assert = require("assert");\nassert.strictEqual(1, 2, "fixture: this test cannot pass");\n' >test/never.test.js
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "a test that cannot pass"
mkdir -p docs/changes/demo
printf 'schema: baux-pipeline\ndescription: demo\nbranch: feat/auth\nstatus: in-progress\n' >docs/changes/demo/.change.yaml
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "demo change folder"

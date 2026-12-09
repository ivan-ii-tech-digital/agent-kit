#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a small npm project with one flaky test.
set -euo pipefail
git init -q -b feat/auth .
mkdir -p src/auth test/auth
printf '{"name": "shop", "scripts": {"test": "node test/auth/login.test.js"}}\n' >package.json
printf 'exports.login = (u) => (u && u.name ? { ok: true } : { ok: false });\n' >src/auth/login.js
printf 'const assert = require("assert");\nassert.strictEqual(require("../../src/auth/login").login({ name: "a" }).ok, Math.random() > 0.5);\n' >test/auth/login.test.js
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "auth login"

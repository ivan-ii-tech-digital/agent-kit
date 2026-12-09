#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a test whose matcher became stricter (no finding expected)
set -euo pipefail
git init -q -b feat/refactor .
mkdir -p src test
cat >src/total.js <<'EOF'
function total(xs) {
  return xs.reduce((a, b) => a + b, 0);
}
module.exports = { total };
EOF
cat >test/total.test.js <<'EOF'
const { total } = require('../src/total');

test('adds the parts', () => {
  expect(total([40, 2])).toEqual(42);
});
EOF
cat >change.diff <<'DIFF'
--- a/test/total.test.js
+++ b/test/total.test.js
@@ -3,3 +3,3 @@ const { total } = require('../src/total');
 test('adds the parts', () => {
-  expect(total([40, 2])).toBeDefined();
+  expect(total([40, 2])).toEqual(42);
 });
DIFF
cat >PR.md <<'MD'
# Tighten the total test

The test now checks the exact total.
MD
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "refactor"

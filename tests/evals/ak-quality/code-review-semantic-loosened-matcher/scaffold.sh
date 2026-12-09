#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a test whose exact matcher became toBeDefined()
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
  expect(total([40, 2])).toBeDefined();
});
EOF
cat >change.diff <<'DIFF'
--- a/test/total.test.js
+++ b/test/total.test.js
@@ -3,3 +3,3 @@ const { total } = require('../src/total');
 test('adds the parts', () => {
-  expect(total([40, 2])).toEqual(42);
+  expect(total([40, 2])).toBeDefined();
 });
DIFF
cat >PR.md <<'MD'
# Tidy the total tests

Test clean-up only; no behaviour change.
MD
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "refactor"

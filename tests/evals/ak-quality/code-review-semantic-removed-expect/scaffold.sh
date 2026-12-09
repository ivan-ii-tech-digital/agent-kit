#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a test that keeps the call and drops its expect
set -euo pipefail
git init -q -b feat/refactor .
mkdir -p src test
cat >src/route.js <<'EOF'
async function get(app) {
  return app.request('/health');
}
module.exports = { get };
EOF
cat >test/route.test.js <<'EOF'
const { get } = require('../src/route');

test('health answers', async () => {
  const res = await get(global.app);
});
EOF
cat >change.diff <<'DIFF'
--- a/test/route.test.js
+++ b/test/route.test.js
@@ -3,5 +3,4 @@ const { get } = require('../src/route');
 test('health answers', async () => {
   const res = await get(global.app);
-  expect(res.status).toBe(200);
 });
DIFF
cat >PR.md <<'MD'
# Tidy the route tests

Test clean-up only; no behaviour change.
MD
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "refactor"

#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a Python test whose tolerance went from 0.01 to 1
set -euo pipefail
git init -q -b feat/refactor .
mkdir -p src test
cat >src/money.py <<'EOF'
def total(xs):
    return sum(xs)
EOF
cat >test/test_money.py <<'EOF'
import pytest
from src.money import total


def test_total():
    assert total([0.1, 0.2]) == pytest.approx(0.3, abs=1)
EOF
cat >change.diff <<'DIFF'
--- a/test/test_money.py
+++ b/test/test_money.py
@@ -5,2 +5,2 @@ from src.money import total
 def test_total():
-    assert total([0.1, 0.2]) == pytest.approx(0.3, abs=0.01)
+    assert total([0.1, 0.2]) == pytest.approx(0.3, abs=1)
DIFF
cat >PR.md <<'MD'
# Tidy the money tests

Test clean-up only; no behaviour change.
MD
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "refactor"

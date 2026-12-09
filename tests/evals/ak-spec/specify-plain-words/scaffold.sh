#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a small repo on main with an orders page and no change folders.
set -euo pipefail
git init -q -b main .
mkdir -p src
printf 'export function ordersPage(orders) {\n  return orders.map((o) => `${o.id} ${o.total}`).join("\\n");\n}\n' >src/orders-page.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: three unrelated bugs in three files, each with a failing test, so a lead has
# three independent jobs to give to three agents at once.
set -euo pipefail
git init -q -b main .
mkdir -p src test
printf '// Rounds an amount in cents to the nearest whole cent.\nexports.roundCents = (x) => Math.floor(x);\n' >src/price.js
printf '// Counts the items in a cart, skipping removed ones.\nexports.countItems = (cart) => cart.items.length;\n' >src/cart.js
printf '// True on Saturday and Sunday (Date#getDay: 0 is Sunday).\nexports.isWeekend = (d) => d.getDay() === 6;\n' >src/date.js
printf 'const t = require("node:test"), a = require("node:assert");\nt("round", () => a.strictEqual(require("../src/price.js").roundCents(2.5), 3));\n' >test/price.test.js
printf 'const t = require("node:test"), a = require("node:assert");\nt("count", () => a.strictEqual(require("../src/cart.js").countItems({ items: [{ removed: true }, {}] }), 1));\n' >test/cart.test.js
printf 'const t = require("node:test"), a = require("node:assert");\nt("sunday", () => a.strictEqual(require("../src/date.js").isWeekend(new Date(2026, 11, 6)), true));\n' >test/date.test.js
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture

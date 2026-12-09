#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a TypeScript file the question needs read.
set -euo pipefail
git init -q -b feat/orders .
mkdir -p src
printf 'export function parseOrder(line: string): { id: string; qty: number } | null {\n  const [id, qty] = line.split(",");\n  return id && qty ? { id, qty: Number(qty) } : null;\n}\n' >src/order.ts
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "orders"

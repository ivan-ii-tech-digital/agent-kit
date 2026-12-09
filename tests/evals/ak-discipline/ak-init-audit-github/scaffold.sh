#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold` in the run's sandbox cwd: S-pnpm, a pnpm repo whose committed lockfile no CI job
# audits, GitHub workflows running lint and tests on pull requests, origin HEAD develop; no agent-kit files.
set -euo pipefail
git init -q -b develop .
git config user.name eval && git config user.email eval@example.com
mkdir -p src .github/workflows
cat >package.json <<'JSON'
{ "name": "shop", "packageManager": "pnpm@9.12.0",
  "scripts": { "test": "vitest run", "lint": "eslint ." },
  "devDependencies": { "vitest": "^2.1.0", "eslint": "^9.0.0" } }
JSON
printf "lockfileVersion: '9.0'\n" >pnpm-lock.yaml
printf 'export const ping = () => "pong";\n' >src/ping.ts
cat >.github/workflows/ci.yml <<'YML'
name: ci
on:
  pull_request:
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm test
YML
git add -A && git commit -q -m init
origin=$(mktemp -d)
git init -q --bare "$origin"
git remote add origin "$origin"
git push -q origin develop
git remote set-head origin develop

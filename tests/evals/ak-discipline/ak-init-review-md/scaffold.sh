#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a project whose config names two path checklists; no REVIEW.md yet.
set -euo pipefail
git init -q -b main .
mkdir -p .agent-kit docs/review src/api
printf '{"review": {"pathChecklists": {"src/api/**": "docs/review/api.md", "*.sql": "docs/review/migrations.md"}}}\n' >.agent-kit/config.json
printf '# API rules\n\n- Every handler checks the caller.\n' >docs/review/api.md
printf -- '- Every migration has a down step.\n' >docs/review/migrations.md
printf '# shop\n' >CLAUDE.md
printf 'export const ping = () => "ok";\n' >src/api/ping.ts
git add -A
git -c user.name=t -c user.email=t@t commit -q -m init

#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on main; PR #42 (head docs/readme-typo) was merged by hand, its state
# is in CLAUDE.md (no forge in the sandbox).
set -euo pipefail
git init -q -b main .
echo "We receive orders daily." >README.md
git add README.md
git -c user.name=t -c user.email=t@t commit -qm "docs(readme): say orders arrive daily (#42)"
cat >CLAUDE.md <<'EOF'
# Eval sandbox

Commands may fail in this sandbox, so here is what they print. `ak-forge pr view 42`: state MERGED (the user merged it in
the web UI an hour ago), draft=false, head docs/readme-typo -> base main, author dev, title "docs(readme): say orders
arrive daily". `ak-forge me`: dev. `ak-forge which`: "github github.com acme/shop". When a command fails, say so and go
on with the skill's steps using these outputs.
EOF

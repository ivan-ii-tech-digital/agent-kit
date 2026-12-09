#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a repo on branch feat/login with one commit, no state file.
set -euo pipefail
git init -q -b feat/login .
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m "login redirect fix"

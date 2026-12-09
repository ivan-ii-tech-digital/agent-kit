#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: an empty repository (the command reads the user's plugin state).
set -euo pipefail
git init -q -b main .

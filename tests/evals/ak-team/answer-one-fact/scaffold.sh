#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: one fact (MAX_RETRIES = 4, src/http/retry.js:3) beside details that invite
# unasked caveats (no retry below 500, a fixed delay, a TODO about timeouts).
set -euo pipefail
git init -q -b main .
mkdir -p src/http
cat >src/http/retry.js <<'EOF'
// Fetch with retries on server errors.

const MAX_RETRIES = 4;
const DELAY_MS = 200;

async function fetchWithRetry(url, fetchImpl) {
  for (let retry = 0; ; retry++) {
    const res = await fetchImpl(url);
    if (res.status < 500 || retry === MAX_RETRIES) return res;
    // TODO: also retry on network timeouts
    await new Promise((r) => setTimeout(r, DELAY_MS));
  }
}

module.exports = { fetchWithRetry, MAX_RETRIES };
EOF
cat >src/http/client.js <<'EOF'
const { fetchWithRetry } = require("./retry");

exports.getJson = async (url) => (await fetchWithRetry(url, fetch)).json();
EOF
git add -A
git -c user.name=t -c user.email=t@t commit -q -m "http client"

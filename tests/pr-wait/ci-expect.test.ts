// Proves _ci-expect.ts (ak-git): whether a GitHub Actions workflow runs for a PR, read from its `on:` triggers.
// true: it runs; false: its triggers or filters skip the PR; undefined: the file is outside the subset it reads (the
// caller then keeps "CI has not started"). Only `undefined` and `true` may err on the safe side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { kitRoot } from "../../scripts/lib/harness.ts";

const { workflowRuns } = await import(join(kitRoot(), "plugins/ak-git/src/bin/_ci-expect.ts"));
const pr = (files: string[], base = "develop", head = "fix/x") => ({ files, base, head });
const docs = pr(["docs/setup.md", "README.md"]);
const code = pr(["docs/setup.md", "src/a.ts"]);

const cases: [string, string, ReturnType<typeof pr>, boolean | undefined][] = [
  ["pull_request with no filter runs", "on: pull_request\n", docs, true],
  ["flow event list runs", "on: [push, pull_request]\n", docs, true],
  ["only workflow_dispatch and schedule: never on a PR", "on:\n  workflow_dispatch:\n  schedule:\n    - cron: '0 3 * * *'\n", docs, false],
  ["paths-ignore covering every file skips", "on:\n  pull_request:\n    paths-ignore:\n      - 'docs/**'\n      - '**.md'\n", docs, false],
  ["paths-ignore with one file outside runs", "on:\n  pull_request:\n    paths-ignore: ['docs/**', '**.md']\n", code, true],
  ["paths matching no file skips", "on:\n  pull_request:\n    paths:\n      - 'src/**'\n      - 'package.json'\n", docs, false],
  ["paths matching one file runs", "on:\n  pull_request:\n    paths: [\"src/**\"]\n", code, true],
  ["a later ! pattern excludes again", "on:\n  pull_request:\n    paths:\n      - '**.md'\n      - '!docs/**'\n", pr(["docs/a.md"]), false],
  ["*.md matches the root only", "on:\n  pull_request:\n    paths: ['*.md']\n", pr(["docs/a.md"]), false],
  ["**/ matches the root too", "on:\n  pull_request:\n    paths: ['**/README.md']\n", pr(["README.md"]), true],
  ["pull_request branches filter on the base", "on:\n  pull_request:\n    branches: [main]\n", docs, false],
  ["pull_request branches matching the base runs", "on:\n  pull_request:\n    branches: [main, develop]\n", docs, true],
  ["branches-ignore on the base skips", "on:\n  pull_request:\n    branches-ignore: ['dev*']\n", docs, false],
  ["types without opened/synchronize/reopened skips", "on:\n  pull_request:\n    types: [closed]\n", docs, false],
  ["push on main only skips a feature branch", "on:\n  push:\n    branches: [main, develop]\n", docs, false],
  ["push on every branch runs", "on:\n  push:\n", docs, true],
  ["push with tags only skips a branch", "on:\n  push:\n    tags: ['v*']\n", docs, false],
  ["push branch glob: * stops at /", "on:\n  push:\n    branches: ['fix/*']\n", pr(["a"], "develop", "fix/a/b"), false],
  ["pull_request_target counts as pull_request", "on:\n  pull_request_target:\n", docs, true],
  ["quoted on key and comments", "\"on\": # triggers\n  pull_request: # all\n    paths-ignore: ['docs/**', '*.md'] # docs\nname: x\n", docs, false],
  ["CRLF line ends", "on:\r\n  pull_request:\r\n    paths: ['src/**']\r\n", docs, false],
  ["the on block ends at the next top-level key", "on:\n  workflow_dispatch:\njobs:\n  pull_request:\n    runs-on: x\n", docs, false],
  ["block event list", "on:\n  - push\n  - pull_request\n", docs, true],
  ["unsupported glob (?) is unknown", "on:\n  pull_request:\n    paths: ['src/?.ts']\n", docs, undefined],
  ["flow mapping is unknown", "on: {pull_request: {paths: ['src/**']}}\n", docs, undefined],
  ["no on key is unknown", "name: x\njobs: {}\n", docs, undefined],
  ["alias is unknown", "on:\n  pull_request:\n    paths: *docs\n", docs, undefined],
  ["block scalar is unknown", "on:\n  pull_request:\n    paths: |\n      src/**\n", docs, undefined],
  ["more than 300 files is unknown", "on:\n  pull_request:\n    paths: ['src/**']\n", pr(Array.from({ length: 301 }, (_, i) => `d/${i}.md`)), undefined],
];
for (const [name, yaml, p, want] of cases) test(name, () => assert.equal(workflowRuns(yaml, p), want));

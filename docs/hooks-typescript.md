# Hooks and bins in TypeScript (Node.js 24+)

The kit's hooks and `bin/` scripts are TypeScript run by Node's own type stripping: no
build step, no bundler, nothing compiled is committed. Node 24+ is required on every machine (`ak-doctor`:
`Node.js >= 24`).

## Layout (per plugin)

| Path | What |
|---|---|
| `src/package.json` | `{"type": "module"}`: every `.ts` under `src/` is an ES module (for Node and for `tsc`) |
| `src/lib.ts` | Shared library, which replaced the bash `hooks/_lib.sh` (config with `config.local.json` merged, branch globs, secret shapes, `normpath`, `git()` and other `spawnSync` calls with argument arrays (never `shell: true`), `bashBin()` (the bash a command string or a non-node bin runs in: `AK_BASH`, else `bash`), processes per OS (`procSource()`: `/proc` and `ss` on Linux, `lsof` and `ps` on macOS), `deny`/`ask`/`context` output, the dispatcher; unit tests in `tests/ts/`, gate `ts-unit`). Identical in every plugin: edit `scripts/lib.canonical.ts`, then copy it over every `plugins/*/src/lib.ts` (gate `lib-identical`) |
| `src/shell.ts` | ak-guard only: the shell-command tokenizer every guard reads a Bash command through (`read()`) |
| `src/hooks/main.ts` | The plugin's check table: `{ "<check>": { events: [...], run } }`, in hooks.json order |
| `src/hooks/<check>.ts` | One check; line 1 a `//` comment, lines 2–4 the header (event, matcher, decisions, `writes:`, switch) as `//` lines (gate `hook-headers`; the runner reads `writes:`) |
| `hooks/main.mjs` | Launcher, identical everywhere (`scripts/hooks-main.canonical.mjs`): on a Node older than 24 prints one stderr line and exits 1 (so it imports `node:module` whole, never a named export an old Node lacks); else turns Node's compile cache on, then `import()`s `../src/hooks/main.ts` |
| `src/bin/<name>.ts` | A bin; `src/bin/_<helper>.ts` holds the plugin's bin helpers (`_compact.ts` also serves `scripts/ci-local.ts`) |
| `skills/<skill>/scripts/<name>.mts` | A skill's script, run as `node "${CLAUDE_PLUGIN_ROOT}/skills/<skill>/scripts/<name>.mts"` from its SKILL.md: `.mts` is an ES module without a `package.json` (Node and `tsc` both read it so), and imports `../../../src/lib.ts`. Typechecked with `src/` |
| `bin/<name>` | Launcher, identical for every TypeScript bin (`scripts/bin-launcher.canonical`, mode 755): runs `../src/bin/<its own name>.ts`; skills and tests call it through PATH or a symlink. The one exception is ak-discipline's `bin/ak-doctor`: an sh preflight that reports a missing or old `node` (which no node launcher can), then runs `src/bin/ak-doctor.ts` |

Imports between `.ts` files name the `.ts` extension (`import { deny } from "../lib.ts"`); only erasable
TypeScript (no `enum`, `namespace` or parameter properties: `erasableSyntaxOnly`). Node does not strip types under
a `node_modules` path; the plugin cache (`~/.claude/plugins/cache/...`) is not one. The compile cache goes to
`$CLAUDE_PLUGIN_DATA/node-compile-cache` when Claude Code sets it, else the OS temp dir; it makes a warm start
about as fast as plain JavaScript.

## Running

`hooks.json` registers a TypeScript hook in exec form, with no `shell` field:

```json
{ "type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/hooks/main.mjs", "<event>", "<check>"], "timeout": 10 }
```

Exec form (`args` present) spawns `node` straight from PATH with no shell, and Claude Code substitutes
`${CLAUDE_PLUGIN_ROOT}` into each `args` element as a plain string (no quoting, a space in the path is safe). Claude
Code also exports `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA` and `CLAUDE_PROJECT_DIR` to the hook in both forms. A
shell-form command would run under `sh -c`. Source: Claude Code hooks reference, "Exec form and shell form" and the command hook fields
(https://code.claude.com/docs/en/hooks; `claude plugin validate --strict` accepts it on 2.1.139 and later).

`runHooks()` reads stdin
once, runs the named checks (none named: every check of the plugin registered for `<event>`) in-process, and
prints their result: one check's output byte for byte; several combined as Claude Code combines separate hooks
(exit 2 wins, then `permissionDecision` deny > ask > allow with the winning reasons joined, `decision: "block"`,
`additionalContext` and `systemMessage` joined). A check that throws fails open (a stderr line, exit 0); a guard
that must fail closed catches and denies itself.

Setup: `npm ci` at the kit root (TypeScript and `@types/node`, dev only). `npm run typecheck` (gate `ts-typecheck`).

## Add a hook

1. Register it in `hooks.json` in exec form (above): one entry per event, with matcher, timeout and statusMessage.
2. RED: add the check to `src/hooks/main.ts` as a stub and its fixtures under `tests/hooks/<plugin>/<check>/`
   (`tests/README.md`), then run `node scripts/run-hook-fixtures.ts tests/hooks/<plugin>/<check>`: its
   deny/ask/context fixtures fail.
3. GREEN: write `src/hooks/<check>.ts`. Config through `akConfig()` + `at()`; output through
   `deny()`/`ask()`/`context()`. Never edit a fixture to make a check pass.
4. Fixtures name a hook by its source, `plugins/<p>/src/hooks/<check>.ts`; the runner runs it through
   `hooks/main.mjs`. Add its row to the plugin README and a CHANGELOG line under `## Unreleased`.
5. Gates: `hook-headers`, `hook-tests` and `hook-mutate` (each `deny(`/`ask(` call of `src/hooks/*.ts` is replaced by
   a no-op, one at a time, and a fixture must turn red).

## Add a bin

Write `src/bin/<name>.ts` (a header comment: what it does, usage) and copy `scripts/bin-launcher.canonical` over
`bin/<name>` (mode 755); the plugin's shared bin helpers live in `src/bin/_<helper>.ts`, and shared needs (config,
branch globs, git) come from `src/lib.ts`. Its suite goes under `tests/<area>/` (`tests/README.md`); the `skills`
gate fails on a bin no test names. A bin whose interface is jq (`ak-config <jq-filter>`) still runs jq for that
filter. A bin a `hooks.json` runs (ak-git's `ak-cleanup-worktrees`) registers in exec form on its launcher
(`"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/bin/<name>", ...]`) and its header is read from
`src/bin/<name>.ts`. A test that starts a bin as `bash <bin>` breaks: call the bin itself. Three bins are not on the
shared launcher: ak-discipline's `ak-doctor` (an sh preflight, above), ak-team's `ak-resolve-team` (plain
JavaScript) and ak-quality's `ak-context-audit` (Python 3).

## Fixtures

- `node scripts/run-hook-fixtures.ts [--root DIR] [--self-test | --mutate | --red-on-base REF] [case.json | dir ...]`
  (gates `hook-tests` and `hook-mutate`, on Linux and macOS): every fixture, bins included, with validation,
  decision rules and sweeps, the `$HOME` and `${TMPDIR}` write checks, `AK_HOOK_SHARD`, coverage and entry checks
  (`tests/README.md`). Setup lines run in bash (`AK_BASH` overrides).

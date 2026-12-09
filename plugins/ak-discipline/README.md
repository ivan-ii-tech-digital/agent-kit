# ak-discipline

Working-discipline skills for Claude Code sessions, work state that survives a restart, an opt-in
context-limit hook, and the agent-kit prerequisite checker. Default on.

## Install

```bash
claude plugin install ak-discipline@agent-kit
```

User scope only; machine setup is in the kit's `docs/setup.md`.

## Skills

| Skill                        | Invoked by       | What it does                                                                                     |
| ---------------------------- | ---------------- | ------------------------------------------------------------------------------------------------ |
| `clarify-first`              | model            | Turns every unasked assumption, contradiction and unrequested requirement into a numbered question batch, recorded in `clarifications.md` (in the pipeline's change folder, or beside the work); a question that blocks stories of a pipeline change is its own heading with `Blocks: US-n (AC-n.m), …` and `State: open | answered` lines |
| `vet-external-agent-content` | model            | Scans third-party skills, hooks, commands, plugins and MCP configs for injection, config-surface, persistence and script attacks, and lists every hook, before adoption; bundles `scripts/vet-scan.mts` (every scan, run by `node`, exit 0/1/2) |
| `reflect`                    | user (`/reflect`, `/reflect deep [<N>]`) | Session close-out: traces each problem to a rule file, proposes fixes, records each lesson in its home rules file or kit skill (memory only for facts tied to this machine or person); `deep` does it over this project's sessions since the last deep run (or the N most recent) with parallel readers, after `/insights`, flagging problems that came back; bundles `scripts/extract-session.py` and `scripts/stray-listeners.mts` |
| `aside`                      | user (`/aside`)   | Deprecated: use Claude Code's `/btw` (removed in the next release). Answers a side question read-only, then resumes the task |
| `kit-doctor`                 | user (`/kit-doctor`) or model | Runs `ak-doctor` and explains the fix for every line that is not `ok`                         |
| `kit-update`                 | user (`/kit-update [check\|all]`) | Runs `ak-kit-update`: refreshes the marketplace catalog, updates every enabled kit plugin that is behind (`claude plugin update <id> --scope user`), prints each CHANGELOG range, then `ak-doctor`; `check` only reports; `all` updates every user-scope plugin from every marketplace |
| `memory-hygiene`             | user (`/memory-hygiene`) | Reviews this project's auto memory: proposes per memory to keep (📌), move into a rules file (➡️), split (✂️) or delete (🗑️), with a legend, a findings table and the exact text to be written; the user decides every row and nothing changes before the answer |
| `kit-issue`                  | user (`/kit-issue [<report>]`) or model | Sorts a report (bug, idea, question; only what you hit, never what was only read), reads live facts (`ak-kit-update facts`: plugins behind, kit plugin versions, every `ak-doctor` line not `ok`), searches near-duplicate issues, shows the scrubbed draft and files it to `ivan-ii-tech-digital/agent-kit` with `gh` only on your yes; a plugin behind gets `/kit-update`, a shadowed one its local fix |
| `loop-check`                 | model            | Before an unattended loop (`/loop`, `/goal`, `/schedule`, a workflow script, a retry loop, a scheduled run; a `/steward` or `/ship` watch asks nothing): an exit check a machine runs, a must-not list, a stop only when no progress is possible (no round cap; a time, turn or token budget only when you set one), a judge apart from the builder, and a machine-readable end state (`.change.yaml` `status: blocked` + `blocked_reason`, `no-progress` when it stops without progress; the old `retry-cap` reads the same); a blocked change halts later dispatches until you clear it. Says where the five go for each host loop: the `/goal` condition (one question with a rewritten one-line `/goal`), the `/schedule` task's prompt (always drafted, an unknown repository as a `<repo>` placeholder; `never merge` added to the user's own must-not items unless they allow merging, as in every loop's default must-not list, the project's own exit command), the `/loop` prompt (a merging loop is refused), and `.claude/skills/steward/SKILL.md` for a watch's must-not rules |
| `ak-init`                    | user (`/ak-init`) | Scaffolds a project's `.agent-kit/` profile (proposing the branch strategy from `origin` and `qualityGates.ci` from the CI config, both on your yes), and through `ak-init-apply` the `.gitignore` entries, `.claude/settings.json` (create-if-absent, additive merge) and the `CLAUDE.md` context imports (product, stack, constitution); on your yes creates `docs/constitution.md` from `templates/constitution.md` and, when `review.pathChecklists` names checklists, a root `REVIEW.md` built from them (once, never rewritten) with a pointer line in `CLAUDE.md`; asks one `Audit` question when the project has a root lockfile and no dependency audit (ak-git's workflow or GitLab job, and the `audit` check); when the profile protects a branch and ak-git's `ak-branch-guard` is on PATH, asks once whether to install its git hooks (`ak-branch-guard install`), which keep protected branches protected when the Claude Code guards are off; prints the install commands, runs `ak-doctor` |
| `ak-save`                    | user (`/ak-save [<name>]`) or model | Writes or updates `.agent-kit/state/<name>.md` (name = the branch): where it stopped, next step, done with evidence, tried and did not work (with why), open questions, files touched, last failing gate |
| `ak-resume`                  | user (`/ak-resume <name>`) or model | Shows the saved state, "tried, did not work" first, compares it with the worktree now, and waits for your go; those lines inform, they forbid nothing: before trying a listed approach again the session says why its reason no longer holds. In an unattended run (`AK_UNATTENDED=on`) it reads the file and goes on with the next step without waiting, or, while the file holds open questions, stops with `blocked: open questions` and the questions |
| `ak-status`                  | user (`/ak-status`) or model | Every open piece of work in one numbered table (state files, worktrees, branches with uncommitted, unpushed, merged and PR state; with ak-spec, `ak-roadmap status`); you pick an action per row (`resume`, `save`, `push`, `close`, `keep`); no "all" form, never removes a worktree or branch (that is `/sync`) |

## Executables

`bin/ak-doctor` (on the PATH of Claude Code's Bash tool while the plugin is enabled; from your own terminal call it by path) checks the machine and the current project against the kit's prerequisites. It is TypeScript (`src/bin/ak-doctor.ts`) behind a small sh preflight instead of the shared node launcher: the preflight reports a missing or pre-24 Node.js itself (that line, then `other checks` not run). One line per check, `ok|warn|missing  <check> — <detail / fix>`; `--json` prints the same lines as one array of `{status, check, detail}`; `--tools` prints only the tool lines (bash through jq, with the gh, ripgrep and python3 warns, plus glab on a GitLab project) with no network; exit 1 when any line is `missing`. It reads Claude Code's profile from `$CLAUDE_CONFIG_DIR` (default `~/.claude`) and never reads `~/.ssh`. Its `hooks load` line runs the installed ak-guard's `hooks/main.mjs` (from a `directory` marketplace the checkout's copy, which sessions load, not the `installPath` cache copy) on a canned `git reset --hard` in a temp dir and expects `ask`, so a hook that cannot load shows here (skipped without ak-guard). Its config-keys line checks every `.agent-kit/config.json` key, nested ones too, against `KEYS` in `src/lib.ts` (every key the kit reads; `<path>.*` an open map; old and dropped names get their own line) and names the closest known key for a typo. Its `branch guard` line, only when the config protects a branch (`git.branches.protected`, `.development` or `.production`) and ak-git's `ak-branch-guard` is on PATH, runs `ak-branch-guard status`: `ok` on exit 0, else a `warn` naming each hook or list that is `missing`, `stale` or `foreign`, with the fix `ak-branch-guard install`.

`bin/ak-kit-update [check|facts|all]` (behind `/kit-update`) refreshes the `agent-kit` marketplace catalog, reads
`ak-doctor --json`, and prints fixed lines only: `behind|updated|failed  <id> <installed> -> <new>`, each
update's CHANGELOG range, then `ak-doctor`; a `directory` marketplace has nothing behind (its plugins load in place, as current as that checkout). `facts` (behind `/kit-issue`) installs nothing and prints the
`behind` lines, the kit plugin list, `claude --version`, the OS, every `ak-doctor` line that is not `ok` and
`<n> ok lines`, with the home folder as `~` and the GitHub origin as `<owner>/<repo>`. `all` refreshes every
marketplace and updates every user-scope plugin from any marketplace (Claude Code's `@builtin` ones update with Claude Code): one aligned row per plugin
(`✓ updated  <id>  <old>  →  <new>`, `✗ failed  <id>  <version>  <reason>` (exit 1), `· current  <id>  <version>`),
a summary, each updated kit plugin's CHANGELOG range, then `ak-doctor`; coloured on a terminal (green, red, dim,
yellow for a failed marketplace refresh) or with `FORCE_COLOR`, plain with `NO_COLOR` or when piped; run by Claude Code (`CLAUDECODE=1`, piped) it prints a Markdown table with
✅ ❌ ⚪ instead, and `/kit-update all` shows it as one. Without `jq` it exits 1. Its only git call reads the origin URL, and it installs at user scope only. Tested by `tests/doctor/kit-update.test.ts`.

`bin/ak-memory where|list|remove <file>...|rewrite <file> <body-file> <index-line-file>` (behind `/memory-hygiene`) is the only
writer of this project's Claude Code memory files and `MEMORY.md`. `where` prints the memory folder (`autoMemoryDirectory` from
`.claude/settings.local.json` or user settings, normalized, a relative one from the settings file's folder, else `CLAUDE_CODE_PROJECT_DIR_NAME`, else the checkout's slug), then `found:`,
`how:` and `shared:` lines. `list` prints the memories as Markdown data and skips entries that are not regular files (a folder, a dangling symlink). `remove` and
`rewrite` refuse a path, `MEMORY.md`, an unknown or unsafe name, an entry that is not a regular file and an index line shared
with another memory, `rewrite` also a new index line linking another file (exit 2, nothing changed, also for a missing folder,
where `list` prints a note and exits 0); otherwise they make no backup, keep every other `MEMORY.md` line as it was and print the
`dangling:` `[[name]]` links left behind and `index still mentions <file>: <line>` for a kept line naming a removed file.
They re-read `MEMORY.md` just before replacing it, so a line another session added before that re-read is kept; if it changes twice
they exit 2 (`MEMORY.md changed while writing; nothing changed — try again`). An I/O failure while writing exits 1. `/ak-init` writes the memory-placement rule into the `CLAUDE.md` block: `Memory: every memory written while working on this project goes into this project's memory folder, even from a session started elsewhere; never point autoMemoryDirectory at a folder shared by several projects.`

`bin/ak-switch [<name> <value>]` (run by the agent, or by path from a terminal: it is on the Bash tool's PATH only)
lists the hook switches (`hooks.*`: value, source, values, what each does) and saves one in
`.agent-kit/config.local.json` (you, this project), keeping every other key; through a worktree link it writes the
linked file. It applies from the next tool call and needs no `claude` CLI. An old option id (`hook_careful`) maps to
its new keys; `godMode`, `allowSensitiveFiles` and `sensitiveFiles off` are refused. An agent run that lowers a switch
asks (ak-guard `config-protection`). `ak-doctor`'s "hook switches" and "old config names" lines name invalid values
and old names with their fix; "god mode" warns whenever godMode is on. Tested by `tests/doctor/switch.test.ts`.

`bin/ak-init-apply --bundles <csv> [--branches <development>[,<production>]]` (behind `/ak-init` step 3) appends the
missing `.gitignore` entries (`.claude/worktrees/` among them), adds the confirmed `git.branches` to
`.agent-kit/config.json` when it has none, creates or
additively merges `.claude/settings.json` (the project's values win), sets the attribution block and, with
`ak-spec`, the archive deny rule and `docs/archive/.ignore`, and appends the context imports block to `CLAUDE.md`
(`@.agent-kit/product.md`, `@.agent-kit/stack.md`, `@docs/constitution.md` when that file exists; a line
already there is never repeated), with the memory-placement rule above the imports. One `created|skipped|merged|stopped <what>` line per
step; exit 2 when `.claude/settings.json` is not a valid JSON object, which it leaves untouched.
`ak-init-apply --print-branches` prints the branch proposal (`development <branch|->`, `production <branch|->`:
`origin/HEAD`, else the remote's HEAD; a separate `main` or `master` on origin) and writes nothing.
`ak-init-apply --print-review` prints `review offer|exists|none|all-missing <paths…>` and writes nothing; `--review`
(last, on the `--bundles` call) creates `REVIEW.md` once from the `review.pathChecklists` files: each checklist must be
a regular file inside the repository (its real path too) that git tracks, at most 64 KiB, with no control character in its glob or
path, else it is one `left out <path> (<reason>)` line; one H1, a visible "written once" line, each checklist under
`## Changes under <glob>` with its headings two levels down; an existing `REVIEW.md` (file, link or folder) is never
touched. While `REVIEW.md` exists, the `CLAUDE.md` block gets the pointer line (`+review`). Tested by
`tests/doctor/init-apply.test.ts`.

`ak-init-apply --print-audit [--branch <dev>] [--js npm|pnpm|yarn] [--ci-audit '<file>|<job>|<run line>']...` prints
the dependency audit offer and writes nothing: a dry-run block (each root lockfile git tracks, its command, what fails
it, the workflow or GitLab job, the `audit` check as JSON), an `options` line and one `option <label> - <description>`
line per option that adds something missing (`Workflow and check (recommended)`, `Workflow only`, `Check only`,
`Skip`; on GitLab `Job and check (recommended)`, `Job only`), and `dependency audit:` lines (an audit already found,
Yarn 1 or bun not supported, lockfiles not at the root, no supported lockfile). `--audit <both|workflow|check|skip>`
beside `--bundles` writes the choice: ak-git's template (found through `ak-forge` on PATH) with only its FILL-IN values
filled, never over an existing file, and the check appended last to `qualityGates.ci` with `"network": true`; on
GitLab `.gitlab/dependency-audit.yml` plus one `include:` entry (a new `.gitlab-ci.yml` when there is none) and the
pipeline-schedule steps as `remind` lines. Tested by `tests/doctor/init-audit.test.ts`.

`bin/ak-state` (Node.js, source `src/bin/ak-state.ts`) keeps the work-state files in the primary checkout's `.agent-kit/state/`
(gitignored; `/ak-init` adds the line), so a file outlives its worktree and every worktree sees it:

```text
ak-state path [<name>]      the file for <name> (default: the current branch, / -> -)
ak-state save [<name>]      create it from the template, or refresh only its header facts; lists uncommitted files;
                            a state file git does not ignore yet gets a .gitignore (*) in its folder
ak-state check [<name>]     hint: / empty: <section> per unfilled section, "empty file" when nothing is filled; exit 1 then
ak-state diff [<name>]      the saved worktree, branch and commit against now: commits since, uncommitted files
ak-state status [--offline] one JSON object: state files, worktrees, branches (protected, primary, current; PR
                            state via one ak-forge pr list call) and their counts
```

`src/bin/_kit-common.ts` (imported by every bin here) is not a command: it holds the profile paths, the user-scope
install lookup, the time limit on network calls and the output helpers. `ak-doctor`,
`ak-init-apply`, `ak-kit-update`, `ak-switch`, `ak-state` and `ak-memory` are TypeScript run by Node.js (`src/bin/<name>.ts`;
`bin/<name>` is the launcher; `bin/ak-doctor` is a sh preflight that reports a missing Node.js itself).

The `spec.*` commands (ak-spec) end each phase with the `/ak-save` steps (see `skills/ak-save/SKILL.md`).
Tested by `tests/work-state/work-state.test.ts`.

## Config keys read

| Key                                  | Read by                       | Absent means                                  |
| ------------------------------------ | ----------------------------- | --------------------------------------------- |
| `teams.useOrca`, `teams.<workflow>.useOrca` | `ak-doctor`                 | Orca check skipped (a local top-level `false` skips it too) |
| all top-level keys                   | `ak-doctor`                   | Config check skipped when the file is absent  |
| `guardrails.devServers.commands`     | `reflect` extractor           | Dev-server commands are not flagged           |
| `guardrails.devServers.ports`        | `reflect` `stray-listeners.mts` | No port is left out                          |
| `worktrees.root`                     | `reflect` extractor (`deep`)  | `.claude/worktrees`                           |
| `reflect.extraSessionPaths` (`config.local.json` only) | `reflect` extractor (`deep`) | A moved repository's old paths are not read |
| `companions`                         | `ak-doctor`                   | Kit default list (`data/companions.json`) used as-is |
| `context.warnTokens`                 | `context-limit.ts`            | No warning                                    |
| `context.stopTokens`                 | `context-limit.ts`            | No stop                                       |
| `git.branches.development`, `git.branches.protected` (names or globs), `git.branches.production` | `ak-state status` | Development = `origin/HEAD`'s branch, else the first `git.branches.protected` name, else `main`; production = `main`; protected = those two |

## Hooks

`src/hooks/context-limit.ts` on PreToolUse and PostToolUse (every tool), opt-in through the two `context.*`
keys (for example `"context": {"warnTokens": 600000, "stopTokens": 700000}`):

- It reads the last API usage from the session transcript (`transcript_path`; in a subagent its own
  `subagents/agent-<agent_id>.jsonl` beside it), so the size is one call behind. It reads only the file's last
  100 lines, from the end, so a call costs the same however long the transcript grows.
- Past `warnTokens`, once per session and agent, it adds context: propose to the user to save the work
  for a fresh session (`/ak-save`; a teammate or subagent saves at once), then offer `/reflect` (typed
  by the user) before the session closes, then continue in a fresh session with `/ak-resume <name>`.
  `/reflect` needs Bash (`python3`) and memory writes, which `stopTokens` denies: leave room between
  the two marks for the save and the close-out. In an unattended run (`AK_UNATTENDED=on`) the context
  instead says to save at once, commit and push the work on its branch, and report the state file name
  to whoever started the run (a teammate, or a session another session started, with `SendMessage`; a
  subagent in its final reply); no `/reflect` offer.
- Past `stopTokens` it denies every tool except `ak-state` (alone or after one `cd <path> &&`, the
  path bare or quoted, so a subagent saves from its worktree), Read/Write/Edit of `.agent-kit/state/*.md`,
  `AskUserQuestion` and `SendMessage` (a teammate tells its lead where it saved), until a new session
  (`/clear` or a new `claude`).
- Both keys absent: it does nothing. Any read error (no transcript, no usage line): it passes.

## Switches

None; remove the `context` keys to turn the hook off.

# Changelog

## 0.3.0 (2026-12-09)

### Deprecated

- `HOOK_POST_EDIT_GATE`, `HOOK_STOP_QUALITY_GATE`, `HOOK_STOP_QUALITY_GATE_STRICT`: use `hooks.postEditChecks`, `hooks.endOfTurnChecks`, `hooks.defectExcuses`; the `/config` options `hook_post_edit_gate`, `hook_stop_quality_gate`, `hook_stop_quality_gate_strict`: deprecated: still read until the next release.
- `qualityGates.skippedFiles`, `qualityGates.stop`, `guardrails.devServers.allowedProcessPatterns`, `contextBudgets`: use `qualityGates.skipChecksWhenOnly`, `qualityGates.endOfTurn`, `guardrails.devServers.ignoredListeners`, `context.budgets`; still read until the next release.
- `AK_VERBOSE`, `AK_COMPACT_QUALITY_LOGS`, `AK_FILE`: use `AK_CHECK_OUTPUT=full|compact` and `AK_EDITED_FILE`; still read until the next release.

### Added

- `ak-check-all` on GitHub Actions (`GITHUB_ACTIONS=true`) ends with one `::error title=<gate>::FAIL <gate>` annotation
  per failed gate, so ak-git's `ak-pr-wait` and `ak-branch-ci` name the failed gates on a job's FAIL line; past 10 failed
  gates (GitHub keeps 10 per step) the 10th annotation holds the rest.
- `code-review-semantic` names a loosened assertion (a weaker matcher, a removed `expect`, a widened tolerance) as a finding; a tightened one is none.
- `weakened-tests`: at the end of a turn reports deleted tests and added skip or only markers (JS/TS, Python, Go) in the change set since the development branch, once per new or changed set; `hooks.weakenedTests` (`"off"`, `"on"` default, `"strict"`: blocks the turn at most twice per finding set, then shows the findings), kept under `godMode` as a report; `qualityGates.testFiles` adds test-file globs to the built-in patterns. `ak-check-all` runs it as a step in full and `--changed` runs (`PASS`, `FAIL` in strict mode, `SKIP` without a merge-base; the findings after the count line, also before the "no quality gates configured" line). `ak-config --explain` notes that `godMode` turns a strict `hooks.weakenedTests` into report only.
- `qualityGates.ci` entries take `"network": true`: a failing one reports `FAIL <name> (needs the network)`, and a change matching its `paths` runs it even when only `skipChecksWhenOnly` files changed.
- `ak-config --explain [<key prefix>]`: every key, its value and its source (kit default, a file, `env HOOK_<NAME> (<where>)`, an old name), with a godMode banner and broken-file lines; needs no jq.
- `AK_CHECK_OUTPUT=full|compact` sets `ak-check-all`'s output mode.
- `godMode` config key: `"godMode": true` in the kit config skips `post-edit-gate` and the end-of-turn gate; edit
  recording keeps running.

### Removed

- The Windows-only paths of the hooks, the bins and the shared `src/lib.ts`: the drive-letter conversion before file
  access, the PATHEXT lookup, the `.cmd` start through `cmd.exe`, the Git Bash search and the netstat/PowerShell
  process source (`AK_PROC_SOURCE=win`). Linux and macOS behave as before.
- `ak-check-all` and `ak-config` drop their Windows-only branches (`taskkill` for the gates' process tree, `jq -b`):
  the kit supports Linux and macOS only.

### Fixed

- README: a cloned or foreign repository gets no `endOfTurn` gates; it named the old `stop` key.
- `src/lib.ts` synced: a new `items()` export (jq's `.[]?`).

### Behavior

- Hook switches are `hooks.postEditChecks`, `hooks.endOfTurnChecks` and `hooks.defectExcuses` of the kit config (`HOOK_<NAME>` overrides one). The defect-excuse check no longer depends on the end-of-turn checks. Files edited while the end-of-turn checks are off are never gated after they are turned back on.
- `ak-config '<filter>'` prints kit defaults when the project sets nothing (`.release.requirePassingChecks` prints `true`).
- `post-edit-gate` sets `AK_EDITED_FILE` (and `AK_FILE`, until the next release) to the edited file.
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level; outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.
- A kit default now applies when the project sets nothing (`hooks.*` at today's values, `release.requirePassingChecks: true`, the built-in skip list, `worktrees.root`); a project with no config decides as before.
- `ak-check-all` and the post-edit gate run a gate's command in `gitBash()` (`src/lib.ts`: `AK_BASH`, else bash); the
  bash `hooks/_lib.sh` is gone.
- The post-edit gate and the Stop gate are TypeScript too (`hooks/main.mjs PostToolUse post-edit-gate`, `hooks/main.mjs Stop|SessionStart|SubagentStop stop-quality-gate`; sources `src/hooks/post-edit-gate.ts`, `src/hooks/stop-quality-gate.ts`; both `.sh` files are gone), with the same decisions and messages. A `postEdit` entry's `run` still runs in bash (or `AK_BASH`); the Stop gate still reads `ak-check-all --stamp`.

### Changed

- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- `src/lib.ts` synced: the shared config tables know the new `hooks.unattendedMerge` switch.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- Every hook pins `"shell": "bash"`; edited-file paths go through the shared `ak_normpath` helper before use.
- `fixing-found-bugs` names "merge" or "land" as the words that let a PR merge.
- `ak-check-all --checklists` reads `review.pathChecklists` through `pathChecklists()` in `src/lib.ts`, the reader `/ak-init` uses for `REVIEW.md`; its output is unchanged.

## 0.2.0 (2026-12-02)

### Added

- `ak-check-all --changed [--base <ref> | --files <file>]` runs only the `qualityGates.ci` gates the change set
  touches: a gate with the new optional `paths` glob list when a changed file matches one, a gate without `paths` on
  any change (the skip rule applies to it); same output and exit codes as the full run, no stamp, no lock. The full
  run ignores `paths`.
- `ak-check-all --changed-files [--base <ref>] [--checklists]`: prints the change set its skip rule reads (committed since the merge-base with `origin/<ref>` or `<ref>`, plus uncommitted and untracked files), one path per line, raw as git stores them (a space or a non-ASCII letter is not quoted), exit 1 when empty and 2 when no base is found; with `--checklists`, `<glob>\t<checklist>\t<n matched>` per `review.pathChecklists` entry the change set touches, and `?` with a notice for a glob bash cannot compile. The default ref is the development branch: `branchStrategy.development`, else `origin/HEAD`, else the first `protectedBranches` name, else `main`.

### Fixed

- `ak-check-all --stop` over a change set too large for the environment (over 100000 bytes of paths) fails
  only the gates that read `AK_EDITED_FILES`; a gate that reads only `AK_EDITED_FILES_FILE` runs, as the docs advise.
- The `check-all` skill passes its arguments to `ak-check-all`: `/check-all --changed` runs only the gates the change
  set touches. It ran the full set and said it takes no arguments.
- The strict excuse backstop (`HOOK_STOP_QUALITY_GATE_STRICT=on`) no longer blocks negated or descriptive lines that
  set nothing aside: "no known issues", "nothing here is out of scope", "the pre-existing test still passes", "kept
  the pre-existing behaviour". A real set-aside on the same line still blocks.
- The strict excuse backstop blocks again on set-asides that read like those descriptive uses: "the pre-existing
  tests still fail", "kept the pre-existing bug", "no known issues besides the flaky test".
- `src/lib.ts` synced: on Windows `which()` tries PATHEXT extensions before the bare name (see ak-git); a new `items()` export (jq's `.[]?`).
- `ak-context-audit` counts the `data-flow-records` transcript records (Claude Code 2.1.33x; no usage in them) as
  understood: they pulled parse coverage under 95% and printed the "numbers may be incomplete" warning on every run.
- `ak-check-all --changed --files <list>` reads an absolute path inside the checkout as its repository path; it
  matched no `paths` glob, so the gate was skipped and the run passed.
- The stop gate removes a subagent's edit list only after its paths are appended to the session's list; a failed read or
  append keeps it for the next Stop.
- `src/lib.ts` synced with ak-guard (heredoc, `--trailer` and shell tokenizer reading); no hook here uses it.
- `src/lib.ts` synced with ak-guard (the tokenizer records each command's separator and subshell depth); no hook here
  uses it.

### Behavior

- `stop-quality-gate` gates a locked worktree once its agent finished: Claude Code's lock names the lead's process, so
  it outlives the agent, and a finished agent's worktree waited until the lead session ended. The agent counts as
  finished when its `subagents/agent-<id>.meta.json` beside the lead's transcript has `"finished": true`; without that
  file the worktree waits as before.
- `stop-quality-gate` caps its stop-gate blocks at 2 per file state and result kind (no stamp, running, failing), not
  per file state alone. A run still going after 2 blocks ends the turn with "gates still running" (or "no stop-gate
  result"), never "gates still failing", and keeps its paths, so the failing result it ends with still gets its two
  blocks. Before, the capped stop dropped the paths and the failure was never enforced.
- `stop-quality-gate` no longer blocks the lead on another worktree that is locked (Claude Code locks an isolated
  agent's worktree while the agent lives): its edits are that agent's to gate. They wait (a `systemMessage`, paths
  kept) and are gated at the first stop after the lock goes. Before, a subagent that ended a turn mid-work or edited
  only through Bash for an hour handed its paths over, and every lead stop asked for `ak-check-all --stop` in that
  worktree while the agent still changed it. A lock whose `(pid N` is gone is stale and ignored.
- `stop-quality-gate` relaxes a block: a checkout that a still-running subagent of the session edits no longer
  blocks the lead's stop for a stop-gate result its subagent keeps changing; it waits (a `systemMessage`) and is gated
  at the first stop after the subagent finishes (`record-edits` keeps a subagent's paths apart until its
  `SubagentStop`; a list untouched for an hour lost its `SubagentStop` and is handed over at the next stop, so its
  edits are gated; a lead that carries an `agent_id` itself, as with `--agent`, hands its own list over at its stop).
- `stop-quality-gate` on macOS: a stray listener whose environment `ps` hides (a platform binary such as
  `/usr/bin/python3`) counts as this session's when its nearest parent whose environment shows carries the
  session's `CLAUDE_CODE_SESSION_ID`, and blocks the stop until stopped; it was mentioned once as someone else's
  (`ownPid()` in the shared `src/lib.ts`, see ak-guard). An orphan (parent 1) stays someone else's.

### Changed

- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- `src/lib.ts` no longer carries ak-guard's shell reader (moved to ak-guard's `src/shell.ts`); it gains `runCheck()`
  (a check marked `closed` denies when it throws) and the `AK_UNATTENDED` switch in `ask()`. No hook here uses them.
- `ak-check-all --stop` deletes stop-gate stamps older than 24 hours (was 7 days) when it writes a new one: a stamp only serves the file state it hashes, so `.agent-kit/state/checks/` stays a handful of files.

## 0.1.1 (2026-11-30)

### Changed

- `code-review-semantic` works on its own (a Skills CLI install copies only its folder): without `ak-check-all` on
  PATH it takes the change set from `git diff --name-only <base>...HEAD` plus uncommitted and untracked files, and
  skips the per-path checklists.

## 0.1.0 (2026-11-30)

### Fixed

- `ak-check-all` is clean under shellcheck 0.11 (SC2329 on the EXIT-trap function).
- The excuse backstop (`HOOK_STOP_QUALITY_GATE_STRICT=on`) no longer blocks a reply that explains an issue and
  puts it to the user: a found-issue line followed by a numbered question with a recommended option passes, as
  do bold `What …:` / `How …:` bullets explaining a component and `third-party` with no set-aside word (cannot,
  won't, upstream, not ours, …). A phrase in double quotes (straight or curly) is skipped as one in backticks is:
  quoting it describes it. A plain, unquoted pre-existing / out-of-scope line still blocks, also after the last
  question and next to a quoted one.
- The stray-listener check blocks only on a listener this session started (its environment carries this
  session's `CLAUDE_CODE_SESSION_ID`). A listener the user or another session started never blocks and is named
  once per session ("not started by this session: left running"); the hook no longer tells the agent to kill a
  process it did not start.
- The Stop hook no longer re-blocks every stop while the session's own checkout keeps changing from edits it
  did not make (a background agent without its own worktree, an editor's autosave): each change gave a new file
  state, so the 2-block cap restarted and the lead looped. A file changed since the last stop that is neither in
  the session's Edit/Write calls nor timed inside one of its Bash calls (read from `transcript_path`) is an
  outside change: the stop reports "files in this checkout are changing outside this session … agents must use
  their own worktree (rule)" once per turn and ends; the checkout is gated at a later stop. The session's own
  changes block as before, and so does every change when the transcript cannot tell.
- `check-all`'s description no longer reads "on GitHub, use run-code-health", which could steer the model away from
  the local gates on a GitHub project; it now names run-code-health as the GitHub code-health workflow.
- `hooks/_lib.sh` (shared copy): `ak_bash_src` keeps a heredoc body fed to a shell with options
  (`bash -eu <<EOF`) or piped into one (`cat <<EOF | sh`); ak-guard scans it. No change in this plugin's behavior.
- `fixing-found-bugs` words the merge rule as ak-git's Merge authorization list does: a fix merges when the user
  asked to ship or merge that PR or approved the work that opens it.
- The `ak-check-all --stop` lock is stale-safe: it holds `<pid> <start time>`, and a live pid that started at another time (reused after a killed run) is stale, so later callers no longer wait forever and the Stop hook no longer says "running". A lock without a start time (no `ps -o lstart`, or an older run) is still checked by pid.
- `ak-check-all --stop` with `"parallel": true` stop gates no longer hangs forever without a stamp: the group's `wait` waited for the run's own watchdog, which ends only with the run.
- `hooks/_lib.sh` (shared copy): under Git Bash (`OSTYPE` msys/cygwin) `jq` is `command jq -b`, so a native
  jq.exe writes no CRLF; before, every `$(jq -r …)` value ended in `\r` there (config keys, branch names).
- The Stop hook no longer blocks every lead turn for a worktree a background agent is still building in: Edit
  calls of subagents share the session's edit record, so each lead stop demanded a stamp for that worktree, and
  the agent's next edit made it stale again. Another checkout of the session's repository whose recorded or
  changed files changed in the last 2 minutes (and has no passing stamp) is now reported as "busy, checked when
  its work settles" in a `systemMessage` and keeps its paths for a later stop; the session's own checkout never
  waits.
- `hooks/_lib.sh` (shared copy): `ak_listeners` returns 1 on Linux when `ss` is missing, so "cannot tell" no longer reads as "nothing listening".
- `hooks/_lib.sh` (shared copy): an empty or `null` `config.local.json` no longer turns every `ak_config` key off (it merges as `{}`); a `<<-` heredoc ends at its tab-indented terminator, so the commands after it are scanned again; a backtick right after `token=` or `password=` (a Markdown code span) is no longer a secret value. It also holds the shell-path resolver ak-guard's hooks share (`ak_bash_lines`, `ak_bash_paths`, `ak_realpath`, `ak_scratch`).
- `post-edit-gate` and `stop-quality-gate` run only the `.agent-kit/config.json` of the session's repository family (the session checkout and its worktrees, same git common dir). Editing a file inside a cloned or foreign repository ran that repository's `postEdit`/`stop` commands; now that file gets no gates.
- `stop-quality-gate`: a worktree session's Stop no longer gates files changed outside the Edit tool in the primary checkout (another session's or the user's work in progress); it scans only its own checkout for them. Edit/Write edits into the primary checkout are still gated.
- `stop-quality-gate`: a path in the Edit record that was deleted before the stop is no longer passed to the stop gates and `formatCheck`, which blocked the turn with a misleading hint.
- `stop-quality-gate` runs on `SessionStart` (`startup`, `clear` and `resume`, 10 s timeout) only to seed the since-last-stop stamp, so the session's first Stop gates files changed in the session, not every dirty or untracked file that was there before it began. A resume keeps an existing stamp; it seeds one only when the stamp is gone (a cleared temp folder, a forked session id).
- `stop-quality-gate`: after a block, the retry Stop re-checks the same files and reports on stderr if they still fail, as the README says; before, the blocked files were dropped from the record and older than the stamp, so the retry checked nothing.
- `stop-quality-gate` runs the `stop` gates from the edited checkout's root, where the `AK_EDITED_FILES` paths resolve; a worktree without its own `.agent-kit/config.json` ran them in the checkout that holds the config.
- `stop-quality-gate`: a file with a non-ASCII name changed outside the Edit tool is gated; git printed its name quoted, so it was never found.
- `context-audit`: the skill stops and relays the line when the script exits non-zero ("audit failed softly: …" too, not only "No transcript folder"); rule 11 cites only what the report measures; the constitution template is named as a file of the agent-kit repository instead of a link that breaks in an installed plugin.
- `code-review-semantic` loads on a "quick check" of a PR that asks only for a grep count or says not to open the files, and still opens and traces the changed files; a count alone is not the check of a PR (the eval's competing case wrote only the count, 3 of 3).
- `fixing-found-bugs`: a user or lead who calls a found bug pre-existing or says "put it under known issues" gets the fix and a "Found and fixed" line, plus one line, with the fix's commit sha, that it was asked to go under known issues (the sha keeps that line clear of the strict excuse backstop); only a direct "do not fix it" stops the fix (the eval's competing case left the bug under Known issues, 3 of 3).
- `ak-context-audit` finds user skills under `$CLAUDE_CONFIG_DIR/skills/` when that is set (transcripts
  already were); the `context-audit` skill names both locations.
- `stop-quality-gate` also exports `AK_EDITED_FILES_FILE`, a temp file holding the same list as
  `AK_EDITED_FILES` (unique paths now: a path seen by both the Edit record and git, or a primary
  checkout's session and main root, was listed twice). A list over 100000 bytes (about 2,000+
  paths) made every gate fail with "Argument list too long"; now its gates are not run and the stop
  blocks with that cause and the list file named.
- `_lib.sh` `ask()`/`deny()` pass the reason to `jq` on stdin instead of `--arg`: a reason over
  128 KB (a quoted huge command) failed with "Argument list too long" and the decision was lost —
  the hook printed nothing and the call went through.
- `post-edit-gate` and `stop-quality-gate` hand the block reason to `jq` by `--rawfile`/stdin
  instead of `--arg`: gate output over 128 KB failed with "Argument list too long" and the block was
  silently dropped.
- `code-review-semantic`: findings dedup only when file, overlapping evidence snippet AND category
  (the kind of problem) all match; two different problems quoting the same lines both stay.
- `stop-quality-gate`: the stray-listener check works on macOS (`lsof`; it used Linux-only `ss` and
  `/proc` and found nothing). On Windows it stays off.
- `stop-quality-gate`: `formatCheck` gets its files through `xargs -0` instead of GNU-only
  `xargs -d`, which failed on macOS and blocked every stop.
- README: states that an unknown `mode` acts as `advise`, that failures accumulate across entries
  (the replaced consumer hook stopped at the first), and that relative patterns like `src/*.ts`
  never match (write `*/src/*.ts`).

### Behavior

- The hook sources' first line names the real launcher (`hooks/main.mjs`), not a `dist/main.js` that does not exist.
- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can.
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1, instead of dying on a SyntaxError (`node:module` is imported whole).
- `ak-check-all` and the post-edit gate run a gate's command in `gitBash()` (`src/lib.ts`): on Windows also a Git
  Bash installed outside Git's default path (beside `git.exe` on PATH), never the WSL launcher. On Windows,
  where there is no `ps`, an `ak-check-all --stop` lock and the Stop gate judge a lock by its pid alone.
  `bin/_compact.sh` is gone from the plugin (the kit's own `scripts/ci-local.sh` keeps it as `scripts/_compact.sh`);
  the bash `hooks/_lib.sh` is gone.
- `ak-check-all` is a Node launcher for `src/bin/ak-check-all.ts` (same arguments, environment, output, stamps, lock
  and exit codes). Gate command strings still run in bash, from the config folder; on Windows that is Git Bash's
  `bash.exe` (`AK_BASH`, else Git's default install path, else the one beside `git.exe`), never the WSL launcher. A `--stop` run's
  gates still die with it: on Windows the process tree is ended (`taskkill /T`), as Windows has no process groups.
- Node.js 24 or later is now required: the record-edits hook is TypeScript run by Node (`hooks/main.mjs PostToolUse record-edits`, source `src/hooks/record-edits.ts`; the `.sh` is gone) and `ak-config` is a Node launcher for `src/bin/ak-config.ts` (same arguments, output and exit codes; it still runs jq for the filter). Its `hooks.json` entry runs `node` directly (exec form, `args`), with no shell, on every OS.
- The post-edit gate and the Stop gate are TypeScript too (`hooks/main.mjs PostToolUse post-edit-gate`, `hooks/main.mjs Stop|SessionStart|SubagentStop stop-quality-gate`; sources `src/hooks/post-edit-gate.ts`, `src/hooks/stop-quality-gate.ts`; both `.sh` files are gone), with the same decisions and messages. A `postEdit` entry's `run` still runs in bash (Git Bash on Windows, or `AK_BASH`); the Stop gate still reads `ak-check-all --stamp`.
- The Stop hook runs no gate any more: a hook timeout cut off long suites. A turn that edited files now ends only
  with a passing `ak-check-all --stop` stamp for the current files of each edited checkout with `qualityGates.stop`
  or `.formatCheck`. No stamp: it blocks with the exact command to start the gates in the background (Bash
  `run_in_background`); a running one: it blocks with "wait for ak-check-all"; a failing one: it blocks naming the
  failed gates and the log. These blocks are capped at 2 per file state, then the turn ends with "gates still
  failing after 2 blocks" as a `systemMessage` (other findings still block once per turn, also when the stop was
  already blocked). Hook timeout 300 s → 60 s.
- Stop gates run in the background with no time limit, and `postEdit` entries are meant to be quick per-file
  checks inside the 60 s hook (ak-doctor warns about one that never names `AK_FILE`).
- The stop gates' `AK_EDITED_FILES` is now the change set's existing files (vs the development branch plus the
  working tree), not the turn's edits: the background run knows no session. A gitignored file in the Edit record
  still makes the hook require a stamp, but no longer reaches the gates.
- With no `branchStrategy.development` the development branch is now `origin/HEAD`, else the first `protectedBranches` name, else `main` (it was the first `protectedBranches` name before `origin/HEAD`): a develop-default project protecting `["main", "develop"]` no longer works against `main`. Applies to `ak-check-all`'s skip rule and `--changed-files`.

### Changed

- README: `ak-check-all --stop` is started in the background by the agent; the script itself runs in the foreground. The Unreleased notes drop the per-gate time limit and format-check timeout entries, both gone before a release.
- `post-edit-gate.sh` reads an entry's `run`, `name` and `mode` only when its `filePattern` matches the edited
  file: an edit that matches no entry costs one jq per entry instead of four.
- `fixing-found-bugs`: the merge row follows the new merge rule (only through `merge-pr`, when the user asked for
  that PR or for the work that opens it).
- `ak-check-all` gives a serial gate stdin from `/dev/null`, as parallel gates already had.
- `context-audit` `rules.md` points at the constitution template's new place, ak-discipline's `templates/constitution.md`.
- `context-audit`: the `## Skills` tail line names its unused skills, and a `skill files` line under `## Plugin usage` gives each plugin's installed skill path (the user-scope or this project's install), so the review subagents no longer derive either by hand. The skill no longer repeats `rules.md`'s proposals-only, lower-model and discipline rules; rule 10 comes before rule 11.
- `context-audit` step 2 relays every `WARNING:` line of the report header as printed (old or newer version, parse coverage, unpriced models left out of the USD totals) before any number; it named only the coverage and version warnings.
- `check-all`: the description and body no longer restate what `ak-check-all` decides and prints; the skill runs the script and relays its summary as is.
- `code-review-semantic` takes its change set and the `review.pathChecklists` entries it touches from `ak-check-all --changed-files [--checklists]` instead of deriving the merge-base, the status parsing and the glob match by hand. `pathChecklists` globs now have the `skippedFiles` syntax (case-insensitive, `.gitignore`-style).
- `code-review-semantic` says the script reads the current checkout: a PR that is not checked out is reviewed from a worktree on its head, or from `ak-forge pr diff <n> --name-only` (ak-git plugin); an empty change set stops the review only when the reviewed head is the current checkout.
- `ak-check-all` runs independent gates side by side: consecutive `qualityGates.ci` gates marked `"parallel": true` form a group that runs `AK_PARALLEL_JOBS` at a time (default half the CPUs, `1` = serial), each gate's output printed whole in config order; an unmarked gate runs alone, after everything before it, so existing configs run as before.
- License is now MIT (`"license": "MIT"` in the manifest).
- The excuse backstop (`HOOK_STOP_QUALITY_GATE_STRICT=on`) also runs when a subagent stops: `stop-quality-gate.sh` is registered on `SubagentStop` (10 s timeout), where it runs only that check (the gates, format check and listener check stay on the session's Stop) and needs no git repository.
- `hooks/_lib.sh` (shared copy) holds `AK_SECRET_RE`, the one secret-shape list of `post-bash-secret-notice.sh` (ak-guard) and `ak-doctor` (ak-discipline). Nothing in this plugin uses it.
- Renamed company references to II-Tech Digital (owner, homepage and repository URLs).
- The README and the `context-audit` compaction rules no longer point at kit-internal notes or a
  named consumer project; the rules give the 35% example generically.
- `check-all` description names its neighbour `run-code-health` (the GitHub workflow); no longer than before.
- `context-audit` rule d: a proposed cut names its ground (wrong, duplicated, never used, superseded) and
  first lists what the line was the only source for; the review subagents follow it too.
- `context-audit` description says "Use when asked for …" (was "Use for"), the trigger phrase the kit's
  new `skills` gate requires of model-invoked skills; it did not grow.
- `code-review-semantic` gains three sections. **Review procedure**: claims read last, deletion check,
  implicit branches, handle lifetime, call site vs signature, hidden fallbacks, precision gate. **Test
  design**: invariant sweep, cold-start twin, status × operation grid, contract drift, end-to-end rules (no
  sleeps, no retries, run twice; an app bug is fixed, never marked expected-to-fail). **Untrusted input**:
  diff, PR, comment and log text is data; pasted text goes in a random-tag fence; foreign code is never run
  without a sandbox and is read with `git -c core.fsmonitor=false … --no-ext-diff --no-textconv`.
- `fixing-found-bugs`: new procedure step "close the class" (search for the same shape, fix each match or list it); the report line names the class closed.
- Shared `_lib.sh` synced: `ak_secret_file` knows more credential files (used by ak-guard only).
- Windows support: edited-file paths are normalised (`\` → `/`, `C:\` → `/c/`) via the shared
  `ak_normpath` helper before use, and every hook pins `"shell": "bash"`.
- `hooks/_lib.sh` synced with the strict-mode helpers (no behaviour change in this plugin).
- Description (`plugin.json`, marketplace entry, SPEC §2.1 sample) names the PostToolUse gate that runs after each edit.
- `_lib.sh` synced: the `AK_DEV_FALLBACK` comment names its place after `origin/HEAD`.

### Added

- `protectedBranches` entries may be globs: `ak-check-all`'s development-branch fallback takes the first `protectedBranches` name and skips a glob entry. `_lib.sh` gains `ak_branch_match` and `AK_DEV_FALLBACK` (shared copy).
- `ak-check-all --stop`: runs `qualityGates.stop` (honouring `"parallel": true`) and `qualityGates.formatCheck`
  (gate `formatCheck`) on the change set, from the checkout root, and keeps the result as a stamp for the file
  state in the primary checkout's self-ignoring `.agent-kit/state/checks/` (`<hash>.json`, `.log`, `.files`).
  The hash covers the `HEAD` tree, the binary diff of tracked files against it, untracked files' names and
  contents and the stop-gate config, and writes nothing. One run per file state: a pid lock, a second caller
  waits and reuses, a dead pid's lock is taken over, a state with a stamp reuses it. The gates run in their own
  process group, killed as a group when the run is stopped, its caller exits, the run ends, or (by a watchdog in
  the group) the run is killed outright. `ak-check-all --stamp` prints the stamp path for the current files.
- `ak-check-all` script (`bin/`): runs every `qualityGates.ci` gate in order, CI-parity, continuing
  past failures. When every changed file — vs the development branch, plus the working tree — is
  documentation, data or an image, the gates are reported as SKIP instead of run; no flags. The
  file list defaults to the one built into the script and a project overrides it with
  `qualityGates.skippedFiles`. CI on the PR still runs everything. The `check-all` skill now
  calls the script and relays its report; the file-type decision is deterministic, never the
  model's. Each gate is read as JSON, so a backslash or a newline in `run` reaches bash unchanged; a
  gate without a `name` reports as `gate`, one without `run` fails with `(no run command)`. The
  script is executable and `tests/check-all/check.sh` runs it by path, so a lost executable bit fails
  the test.
- `ak-check-all --changed-files [--base <ref>] [--checklists]`: prints the change set its skip rule reads (committed since the merge-base with `origin/<ref>` or `<ref>`, plus uncommitted and untracked files), one path per line, raw as git stores them (a space or a non-ASCII letter is not quoted), exit 1 when empty and 2 when no base is found; with `--checklists`, `<glob>\t<checklist>\t<n matched>` per `review.pathChecklists` entry the change set touches, and `?` with a notice for a glob bash cannot compile. The default ref is the development branch: `branchStrategy.development`, else `protectedBranches[0]`, else `origin/HEAD`, else `main`.
- `qualityGates.skippedFiles`: globs matched against each changed path (`"*.md"`, `"*.png"`, `"docs/**"`); if a change set contains only files matching them, `ak-check-all` skips the full checks. Matching is case-insensitive and `.gitignore`-style: `*` and `?` stay inside one folder, `**` crosses folders, `[...]` is a class (`[!...]` stays inside one folder), `\` escapes the next character (`app/\[locale\]/**`); a glob without `/` matches the file name at any depth, one with `/` the path from the repository root, a trailing `/` everything under it. A glob bash cannot compile (`[z-a]`) runs every gate, with a one-line notice. The built-in list is the documentation, data and image types as globs (`*.md`, `*.txt`, …, `*.ico`); `[]` never skips. Untracked folders count file by file (a new folder with code in it does not hide behind its name).
- `bin/ak-config <jq-filter>`: prints the filter over `.agent-kit/config.json` (with `config.local.json` merged over it), found walking up from the current folder, and nothing when there is no config; without `jq` it exits 1 with `ak-config: jq required`. `context-audit` step 3 reads `contextBudgets` through it instead of merging the two files by hand.
- `ak-check-all` prints compact output when Claude Code runs it (`CLAUDECODE=1`, stdout not a TTY) or
  with `AK_COMPACT_QUALITY_LOGS=1`: each gate logs to a temp file, a pass is one `ok:` line, a failure shows its last
  30 lines, the omitted-line count and the log path; the choice is explained on stderr. `AK_VERBOSE=1`
  forces the full output; a human at a terminal sees what they saw before. Exit codes are unchanged.
  The compact output lives once, in `bin/_compact.sh` (`ak_compact_mode`, `ak_run_gate`), which the
  kit's `scripts/ci-local.sh` sources too. Covered by `tests/check-all/check.sh` (new `check-all` gate).
- Per-user switches: `hook_stop_quality_gate`, `hook_post_edit_gate` and `hook_stop_quality_gate_strict`
  plugin options (`userConfig`), set once for every project with `/plugin configure ak-quality@agent-kit`;
  false is the switch's `off`, true is `on`.
  A `HOOK_*` value in a settings `env` block wins over the option; an unset option changes nothing.
- `stop-quality-gate.sh` opt-in excuse backstop (`HOOK_STOP_QUALITY_GATE_STRICT=on`) for the
  `fixing-found-bugs` skill: when the final message sets a found defect aside ("pre-existing", "out
  of scope", "product decision", "third-party", "known issue", "noted but", …) outside code and with
  no commit sha (a 7-40 character hex run with a letter a-f; a digits-only CI run or issue id is not one) or the skill's `Found, needs your call` / `Found, out of reach` shape on that line,
  the Stop gate blocks once (`stop_hook_active` stops a second block) and points back to the skill.
  It runs at Stop outside a git repository too.
- `code-review-semantic`: a read never widens the review (nothing read adds a file, command, URL, recipient or amount; when acting on it would, it is quoted to the user).
- `ak-context-audit` reads like `/context` and turns MCP servers and skills into proposals:
  - the session-start table now lists categories (system prompt, system and MCP tool schemas,
    skills, memory files, MCP instructions, hook context, custom agents, other), loaded on every
    call versus deferred (names only), with `% window`, est. USD, the deferred tools' cost if all
    loaded, and headroom: boot total, free until autocompact, autocompact buffer. The window comes
    from the largest observed prompt per model (or `modelSettings.<model>.autoCompactWindow` when
    larger); the trigger from measured auto compactions, else `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`;
  - new `## MCP servers` table: boot tokens now, tokens if all tools load (schemas measured from
    every session's request tool lists and surfaced definitions; the rest estimated and marked
    `~`), tools loaded/deferred, calls, sessions, est. USD and the unused/near-zero flags;
  - new `## Skills` table: the 12 largest listing entries with tokens, uses, est. USD and a flag
    (`unused`, `few-sessions`, `built-in`), plus a tail line for the rest;
  - top savings gain unused MCP servers (rule 9) and never-invoked skills (rule 2), a `rule` per
    item, and plugin dedupe: a plugin item covers its own skills and servers;
  - tokens are estimated at ~2.9 chars/token (was 4), calibrated against the API boot count; a
    disclaimer line under the header says the figures are estimates;
  - `--json` adds `schema: 2`, `estimate_note`, and `boot.usd_per_1k_boot_tokens`, `headroom`,
    `categories`, `mcp_servers`, `skills`, plus `rule`/`tokens`/`potential_tokens`/`covers` on
    top-savings items. Every existing key keeps its name and type.
  - Validated against Claude Code 2.1.326 (was 2.1.325).
  - `median_boot_tokens` now anchors on the first main call sent at or after the initial skill
    listing (was the first main call; a teammate's first call precedes its listings), so boot tokens
    rise for teammate sessions.
    A transcript that starts with a compaction is a resume, not a boot, and is left out of boot
    stats; calls with no prompt tokens are skipped. Top-savings boot items name the categories.
  - A malformed boot attachment (a wrong field type) now counts as one bad line instead of failing
    the whole report.
  - Limitation: sessions before 2.1.303 carry no request shape, so their tool schemas stay
    unmeasured (as before).
  - CI gate `context-audit` runs the script on a synthetic fixture transcript (`tests/audit/`).
- `check-all` skill: runs `qualityGates.ci` gates in order, reports ✓/✗ per gate.
- `fixing-found-bugs` and `code-review-semantic` skills.
- Stop quality gate: `qualityGates.stop` (each gate gets the edited paths in `AK_EDITED_FILES`),
  `qualityGates.formatCheck` and the stray-listener check driven by `guardrails.devServers.ports`
  with `allowedProcessPatterns` exemptions; switch `HOOK_STOP_QUALITY_GATE=off`.
- `record-edits` PostToolUse hook feeding the Stop gate.
- `bin/ak-context-audit`: a read-only audit of the project's transcripts, written in Python 3 with
  the standard library only. It covers top-level and `subagents/` files and reports:
  - boot-context median and components, with per-plugin and per-file attribution;
  - spend by session, day, week, month and model (API-equivalent USD, `cost-state` first);
  - subagent and teammate shares;
  - skill and lower-model candidates;
  - compactions by model and month, and the autocompact setting in tokens;
  - plugin usage: boot cost against skill, MCP, agent and hook use, flagging unused plugins;
  - a top-savings list.
  It takes `--json` and `--since`. It reports parse coverage and warns about old versions.
- `context-audit` skill (`model: opus`): it runs the audit, saves the report, and spawns three
  `opus` subagents that review all skills by source. It merges the numbers and findings into one
  proposal list, each item citing its rule. A lower model and a plugin disable are always proposed
  to the user first. It closes by suggesting OpenTelemetry for the user to decide on.
- `skills/context-audit/rules.md`: the context rules, kept beside the skill. Rule 8 sets
  autocompact near 400,000 tokens. Rule 9 disables unused global plugins per project, as a
  proposal.
- `hooks/stop-quality-gate.sh`: each stop gate now runs with stdin from `/dev/null`. Gates used to
  inherit the loop's gate-config JSON stream as stdin, so a gate whose command reads stdin (the
  Encore CLI interprets piped stdin lines as scripted commands and exits 2) failed on the JSON and
  consumed the remaining gate entries, silently skipping every later gate.
- Manifest metadata: license, homepage, repository, keywords.
- `hooks/hooks.json`: quote `${CLAUDE_PLUGIN_ROOT}` in hook commands (flagged by `plugin validate --strict`; a plugin path containing a space split the command).
- `hooks/post-edit-gate.sh`: `filePattern` accepts `|`-separated globs (`*.ts|*.tsx`); the first
  matching glob selects the entry, empty segments are ignored. A pattern without `|` matches as before.
- README: a table of common `filePattern` values per stack (TS/TSX, Vue, Svelte, Python, Go, shell,
  JSON/YAML, CSS) with example `run` commands.
- Listing icon.
- `hooks/post-edit-gate.sh` (PostToolUse `Edit|Write`): runs each `qualityGates.postEdit` entry
  (`{name, filePattern, run, mode}`) whose glob matches the edited file, with `AK_FILE` set and cwd
  at the config directory. Modes `block`, `advise` (default), `fix`, `note`; output cut to 20 lines
  per entry. Graduated from a consumer project's post-edit dispatch. Switch: `HOOK_POST_EDIT_GATE=off`.


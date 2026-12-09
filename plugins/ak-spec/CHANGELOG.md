# Changelog

## 0.3.0 (2026-12-09)

### Fixed

- A `Blocks:` line in `clarifications.md` is read in linear time: a long line of unclosed `(` hung `ak-roadmap` for
  minutes. A line over 2000 characters is reported by `check` and still blocks its question, its stories unread.
- `/spec.roadmap` asks exactly one question per message. A side point such as "solo groomer or salon?" becomes an
  option of that question or waits for the next message, and the open list repeats only the questions already asked.
  Before, about one run in three added a second question next to the goal question.
- `/spec.from-code` no longer caps a run: `--epics` (12) and `--files` (25) are recommended sizes. A map with more
  areas says `This run covers <N> areas; the recommended batch is <n>` and writes every area you keep; it never asks
  about the size or leaves areas for a later run. A miner reads past the file budget when its area needs it and gets
  another HR block when its 40 run out; an epic whose checks still fail after the one retry is blocked alone while the
  other areas go on.
- `ak-roadmap ready` leaves out a piece whose branch fails `git check-ref-format --branch` or holds anything but
  letters, digits, `.`, `_`, `/` and `-` (a letter or digit first), or whose id or folder is not such a plain name
  (no `..` segment): skills paste these values into commands. `ak-roadmap status` shows such a piece with
  `unsafe <keys>: not listed by ready`, naming the keys, never the values. An `approved:` value that is not a commit
  id (7 to 64 hex digits) reads `approved: is not a commit id` and is never handed to git.
- `ak-resolve-change-dir` refuses (exit 1, naming the key) an unsafe `CHANGE_BRANCH`, `CHANGE_SLUG`, `CHANGE_DIR` (its
  part from `docs/changes/` or `docs/phases/` on) or `DEV_BRANCH`; `ak-change-progress` refuses a `baseline:` that is
  not a commit id.
- `src/lib.ts` gains `items()` (jq's `.[]?`).
- `ak-check-tasks` reports a `plugin.json` or `marketplace.json` edit as a version change only when the task's text names a version it does not rule out; a description-only edit passes.
- `ak-unplanned-files` reads a folder entry (`tests/evals/x/`), a glob (`tests/hooks/**/*.json`), a comma list and a `{a,b}` brace entry of `tasks.md` as the files they name, so those files are no longer listed as unplanned.

### Behavior

- `/spec.implement`: a product question only you can answer no longer holds up the change. It is written to
  `clarifications.md` as its own heading with `Blocks: US-n (AC-n.m), …` and `State: open`; the stories it blocks wait and every other
  story is built, reviewed and shipped. Still open when the developers finish, the blocked stories and their questions
  move into a follow-up change request that `depends` on the change, carries its approval and shows Blocked until you
  answer, and the change goes on to Done; a question that blocks every story stops the run until it is answered.
- `/spec.implement` and `/spec.verify` fix until green, with no rounds: the verifier's `FAIL`, the merged HEAD, the
  review rounds 7c–7e, agent QA, the coverage check and the CI loops go on until they pass. A change is blocked only
  when no progress is possible: `blocked_reason: no-progress` when nothing new is left to try (an old `retry-cap` is
  read the same), `tool-missing` when a run cannot start or a tool is missing. Before, most loops stopped the change
  after two rounds with `retry-cap`.
- `/spec.challenge`, `/spec.from-code`, `/spec.specify` and `/spec.align` send a failed check back to that agent until
  it passes, instead of once: a challenge finding, a miner's epic and an agent's output are left out, blocked or taken
  to you only when the agent makes no progress (the same failure with nothing new to try, or it cannot run). A
  `/spec.from-code` verifier at its turn limit is resumed until it finishes.
- `/spec.implement`: each developer ends with its branch green on CI (`ak-branch-ci`: push, the full CI, fix every
  failure at once and run again, no round cap; a stuck technical question to `ak-team:answer` on `fable`; `blocked` only
  when no progress is possible; the full check set locally when the project has no manual CI trigger or with
  `--no-pr`). The verifier takes that green run for the gates and runs only each task's `VALIDATE:`; the lead folds
  each branch with `ak-fold` and stops its developer, and a fold conflict goes back to that developer. The change
  branch's full check set at 7d and in agent QA is the PR's own CI (`ak-pr-wait`), fixed until green; it no longer
  runs locally unless `--no-pr` or the PR has no checks. After the fold, a red merged HEAD goes to the fixer.
- `/spec.implement` hands its PR to merge-pr on "merge", "land" or `ship-it` (also "ship it"); the bare word "ship"
  stops at the PR, and the PR-mode lines say `"merge" or "ship-it"`. No note line follows the mode line any more.
- `ak-roadmap status` shows each epic and change folder's status on one list (Backlog, In Refinement, Refined,
  Selected for Development, In Progress, Code Review, Ready for AQA, AQA In Progress, AQA Done, Done, Released,
  Archived; Blocked (was <status>), Won't Do) instead of open, built, shipped or archived, worked out from
  `.change.yaml`, the Progress lines, the PR, the merges and the archive. A folder is also read on its own `feat/*`
  branch and in its worktree, the furthest copy winning: an epic built on its branch shows its real status, and a
  folder only on a branch no longer reads "in progress" whatever its state. The note counting folders with no
  `merged:` or `pr:` line is gone. `status --tsv` keeps its columns; its state is the stored word (`done`,
  `released`, `code-review`, …), read by the `ak-archive` gate. Old folders are read, never rewritten: `planning` is
  inferred from the files as before, `specified` reads In Refinement, `aligned` Refined, `built` Code Review,
  `shipped` Released.
- `ak-create-feature-branch` writes `status: backlog` (was `planning`) into a new `.change.yaml`.
- `ak-change-progress` reports `status` on the list (`refined`, `in-refinement`, `backlog` when inferred; an old word
  read onto it) and adds `status_stored`, the word as written.
- `/spec.specify` sets `status: in-refinement` in the change folder's `.change.yaml` when it has written the stories,
  and `/spec.align` sets `status: refined` when the alignment approves (`approved-as-is` or `approved-with-changes`);
  a `deferred` or `blocked` alignment leaves the status alone. Each replaces only an absent status or a planning
  word (`backlog`, `planning`, `in-refinement`, `refined`, `specified`, `aligned`); `blocked`, `wont-do` and a build
  status stay. Neither writes `approved:` or `depends:`: after an approving alignment `/spec.align` says the change
  becomes ready to build when the owner sets `approved: <commit>`, and that `ak-roadmap ready` then lists it.
- `/spec.roadmap` status and the epic ready check read the status list (Backlog, In Refinement, Refined, Selected
  for Development, In Progress, Code Review, Ready for AQA, AQA In Progress, AQA Done, Done, Released, Archived;
  Blocked, Won't Do): a `Depends on:` epic counts when it is Done or Released.
- `/spec.implement` claims the change first: it writes `status: in-progress`, commits and pushes it, and merges the
  development branch into the change branch before it builds. It stops, naming the worktree and the last commit's
  author, when another worktree holds a change that is In Progress or later; a run in the change branch's own
  worktree fast-forwards to what an earlier run pushed and resumes. `--no-pr` commits the claim and pushes nothing.
- `/spec.implement` opens the pull request as a draft when code review starts (every task merged into the change
  branch): simplify, the security review and the fresh exit reviewer run on the draft. `status` stays `in-progress`;
  `pr:` is written as before; `built` is no longer written. The Progress markers `- code review · started`,
  `- review · APPROVE` and `- aqa · started | passed | failed: <ids>` are pushed as they are written, so
  `ak-roadmap` shows Code Review, Ready for AQA, AQA In Progress and AQA Done.
- `/spec.implement` runs agent QA once, after the exit reviewer approves with no open security finding: a fresh
  `spec-verify` agent grades every AC and EC and the full check set runs at that commit. A failure sends the change
  back to In Progress with the failed criteria named; only the fix is reviewed and agent QA re-checks the failed rows
  (two rounds, then the retry cap). On a pass the PR is marked ready (`ak-forge pr ready`). `spec-verify` no longer
  runs in Phase 7.
- Every `spec.*` command is model-invocable: the agent runs one when you ask in plain words ("specify this feature", "verify the change"); each description opens with "Use when the user asks…", so none fires on its own, and `/spec.implement` still merges only on a merge request. The deprecated `/align` and `/baux.specify` stay user-only.
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level; outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.
- `ak-create-feature-branch` starts `pnpm` with an argument array and no `shell: true` (Node 24's DEP0190 warning).

### Added

- Blocking questions: a question in a change or epic folder's `clarifications.md` that carries the lines
  `Blocks: US-n (AC-n.m, ...), ...` and `State: open` under its heading blocks the stories it names. Until it is
  merged such a folder is `Blocked (<n> open questions; was <status>)` in `ak-roadmap status` and waits in
  `ak-roadmap ready`; once every question says `State: answered` it has its status again without a hand edit, so an
  approved folder is listed by `ready` (answering no longer stales `approved:`; `clarifications.md` is not a spec
  file); a stored `status: blocked` holds as before. `ak-roadmap questions [<scope>] [--json]` lists every open blocking question with its
  `file:line`, grouped phase → epic → change → story, and `ak-roadmap check --links` reports malformed tag lines.
- `/spec.roadmap answer [<scope>]`: the open blocking questions, one per message; each answer is written under its
  question as `Answer <date>: …` and its `State:` turns `answered`, committed on the folder's branch; once a folder's
  last one is answered, `approved:` is stamped at that commit so `ak-roadmap ready` lists it. Answering in
  `clarifications.md` by hand counts the same. The templates `README.md` documents the `clarifications.md` tag lines.
- `/spec.roadmap import <path>...` turns existing Markdown requirement documents (files or folders, anywhere) into
  the roadmap. It reads the current roadmap first and the sources as data, shows the phase, epics and `HR-n` lines it
  found with each one's source `file:line` and its match or conflict with existing lines, and the Product Owner asks
  every gap and conflict as a `clarify-first` question before anything is written. On your yes it writes through the
  usual edit protocol (a first phase when there is none, the source named in each Problem line's evidence), runs the
  epics ready check, then asks which sources to keep or remove.
- `ak-roadmap ready [--json]`: the pieces to build now: Selected for Development (`approved: <commit>` in
  `.change.yaml`, typed by the owner, and no spec file of the folder changed since), every dependency Done (a
  change's `depends: <ids>`, an epic's `Depends on:` line), neither taken nor Blocked, folders only on a pushed
  `feat/*` branch included; then why each other approved piece waits. `--json` prints
  `[{"id","dir","branch","title","approved"}]`, `[]` when none; exit 0 either way.
- `/spec.roadmap split <folder>`: a specified epic or change whose stories are only partly ready is split by
  readiness. It proposes one row per story (ready or not, why, the stories it needs); on your yes the unready
  stories, and the stories that need them, move with their ACs, edge and test cases, design rows and alignment lines
  (ids unchanged) to a new change request whose `.change.yaml` has `depends: <the first folder's id>`; the ready
  stories stay with their design and alignment. Readiness stays per folder; `approved:` is never written.

### Changed

- `/spec.tech`'s overview names `Investigated at: <sha>`, the commit the architects read. `/spec.align` (at its start)
  and `/spec.implement` (before its architect writes `tasks.md`) re-check the `3-technical/` citations against the
  code now with `ak-check-citations --relocate`: moved citations are re-pointed and committed
  (`docs(<slug>): re-point tech citations`); each gone, ambiguous or changed-since finding is re-checked by the
  architect (in `/spec.align`, the feasibility lead), which confirms it or marks it `Stale: <what changed>`; a binding
  decision of the overview resting on such a finding is asked of you, never kept silently.
- The `/spec.specify` and `/spec.align` seat files, `/spec.challenge`, `/spec.from-code` and its map step no longer
  tell an agent to read `.agent-kit/product.md` and `.agent-kit/stack.md`: they reach it through the root
  `CLAUDE.md`'s imports, with the project's constitution, and it reads one only when it is not in its context. A `fresh`
  seat of `/spec.challenge` or `/spec.from-code` still gets all three named in its prompt.
- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- `src/lib.ts` synced: the Windows-only paths are gone (drive-letter `fsPath()`, the PATHEXT lookup, `cmdShim()`, the
  Git Bash search, `AK_PROC_SOURCE=win`); `gitBash()` is now `bashBin()` (`AK_BASH`, else `bash`). No change on Linux or
  macOS.
- `src/lib.ts` synced: the shared config tables know the new `hooks.unattendedMerge` switch.
- `src/lib.ts` synced: the shared config tables know the new `hooks.weakenedTests` switch and the `qualityGates.testFiles` key.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- `src/lib.ts` synced: `runHooks()` skips the checks marked `gate` while the kit config sets `"godMode": true`.
- Code comments no longer cite internal kit documents.

### Removed

- The deprecated `/align` and `/baux.specify` stubs: type `/spec.align` and `/spec.specify`.
- Windows-only code in `ak-archive` and `ak-create-feature-branch` (backslash paths, the Git Bash `/c/x` form, `pnpm`
  as a `.cmd`): the kit supports Linux and macOS.

### Deprecated

- `protectedBranches`, `branchStrategy`: use `git.branches.protected`, `.development`, `.production`; still read until the next release.

## 0.2.0 (2026-12-02)

### Fixed

- `ak-roadmap status` reads the change folders of every `feat/*` branch in one `git grep` per 200 branches, not one
  `git ls-tree` each: hundreds of stale branches no longer cost seconds per call.
- `ak-create-feature-branch` falls back to the local development branch only when there is no `origin` or `origin`
  lacks that branch; any other fetch failure (offline, auth) stops with the fetch error instead of branching from a
  possibly stale local branch.
- On Windows, `which()` (`src/lib.ts`) tries PATHEXT extensions before the bare name, so npm's extensionless sh shim no longer hides the `.cmd` beside it: `ak-create-feature-branch` runs an npm-installed `pnpm install` again. `src/lib.ts` also gains `items()` (jq's `.[]?`).
- `ak-resolve-change-dir docs/changes/<slug>` typed in the primary checkout resolves to the change's `baux-*`
  worktree copy, as an epic folder already did; it failed with "Change folder not found", since a change folder
  exists only on its branch.
- `ak-phase0-drift` reports an epic `touched` when a file its `evidence.md` cites was renamed or moved since
  `read-at:`; git's rename detection listed only the new path, so the epic read `holds` and `/spec.from-code
  refresh` skipped it.
- `/spec.roadmap epics` names the next step only once the epic is on the development branch (its plan branch merged
  first), and `ak-create-feature-branch --epic` for an epic not there says to merge the plan branch that adds it;
  `/spec.specify <epic folder>` right after the ready check failed with "add the epic first".
- `/spec.implement` Phase 5 says `ak-check-all --changed --files` takes a file of paths, one per line (it read
  `--files <list>`).
- `/spec.tech <CHANGE_DIR>`, the next step `/spec.specify` names, has a topic: the feature `scope.md` names (else
  the `.change.yaml` description); the hint was `<topic> [<CHANGE_DIR>]`. `/spec.align` names `/spec.implement
  <CHANGE_DIR>` as the next command, as its saved state already did.
- `src/lib.ts` synced with ak-guard (`ownPid()` judges a macOS process whose environment `ps` hides by its nearest
  parent; the tokenizer records each command's separator and subshell depth); no hook here uses it.
- `src/lib.ts` synced with ak-guard (heredoc, `--trailer` and shell tokenizer reading); no hook here uses it.

### Behavior

- `/spec.implement` prints before the push how it reads the request: `Reading this as: ship — PR, then merge when CI
  is green. Say "PR only" to stop at the PR.` or `Reading this as: PR only — say "ship" to merge it.`, and goes on
  without waiting; unclear words ("push it", "deliver", "done", "finish it") read as PR only, and a PR-only run ends
  `PR #<n> is open — say "ship" to merge it.`
- `/spec.implement` and `/spec.verify` write gate-run logs to `<CHANGE_DIR>/6-verification/logs/` (a `.gitignore` of
  `*`, never committed) and name each by its path from the worktree root; the `## Gate runs` lines and review files
  committed a session-scratchpad path (the user's account name in project history, the log gone after the session).
- The startup phase-0 reminder shows only with `spec.fromCodeReminder: true`; with the key absent it is silent
  (a missing key means the asset does nothing). Was on unless the key was `false`.
- `/spec.implement` runs the full check set once per change, at 7d (always, HEAD before delivery), and again in
  Phase 8 only when HEAD moved since; the baseline runs the `stack.md` quick checks only, and developers, the verifier
  (each branch tip and the merged HEAD) and the simplify pass run the change's checks: `ak-check-all --changed --base
  <baseline>` with ak-quality on (else the quick checks on the changed files) plus each task's `VALIDATE:` command.
  Was the full set at each of those steps (about 7–9 runs). Each `## Gate runs` line is tagged `full` or `changed`;
  `ak-stale-verdicts` judges the newest `full` line and prints `missing <file>:<line> full` when there is none, so
  the PR never opens without a full run at HEAD. In 7a the lead no longer runs a check set for `spec-verify`.

### Added

- `ak-roadmap status` lists a change folder still only on a `feat/*` branch (local or `origin`) or in its worktree,
  uncommitted too, as `in progress (branch …)`, under its epic when the epic lists it; in the primary checkout
  `/spec.roadmap` right after `/spec.roadmap change` showed nothing. `status --tsv` is unchanged.
- `ak-create-feature-branch` (every mode) starts from the local development branch, with a warning, when there is no
  `origin` or it lacks that branch; a local-only repository can run the planning commands. It failed before.
- `ak-check-tasks <change dir>`: a free plan and change-folder gate (no model tokens) that reports and never fixes. It keeps the folder's `ak-roadmap check --cover` findings except open work (unknown and duplicate ids, orphans, an AC or EC without a test case, an open AC or EC no task covers: `uncovered`) and adds: an edge-case group with no entry and no `- none: <reason>`, template placeholders left in the spec files (an epic's own `requirements.md` too), and per task a `guardrails.protectedConfigs` file or a commit, push or merge on a `protectedBranches` branch (read as ak-guard reads them, `config.local.json` merged over `config.json`; absent keys skip those rules), a `plugin.json` or `marketplace.json` edit, a file shared with another `[P]` task of the same `##` phase (across its `###` subsections), no `Create`/`Modify`/`Delete` line (a struck task needs none), "for now"/stub/TODO outside file paths and backticked commands, `HOOK_*=off`, `--no-verify`, `commit -n` or `core.hooksPath`. Exit 1 on a finding. `/spec.specify` and `/spec.align` run it last and show its findings to the user; `/spec.implement` runs it after every `tasks.md` edit. Tested in `tests/spec-bins/check-tasks.test.ts`.
- `ak-unplanned-files [-C <dir>] [--task <ids>] [--scope <glob>]... <tasks.md> <base> [<head>]`: the changed files (untracked ones too when `<head>` is left out) that no task's `Create`/`Modify`/`Delete` line names and no scope glob matches, the change folder itself excepted; exit 1 when it lists any. It reads `tasks.md` with the task-line parser of `ak-check-tasks` (`src/bin/_spec-common.ts`), handles non-ASCII paths, and refuses a `<base>` or `<head>` that is an option or no commit (exit 2). Tested in `tests/spec-bins/unplanned-files.test.ts`.
- `src/bin/_spec-common.ts`: `change_key`, one `.change.yaml` reader for the bins (quotes, a space-led comment, CR and trailing spaces stripped, so a CRLF checkout reads like an LF one); `TASKS_LIB` holds the `closed()` rule `ak-roadmap` and `ak-task-sides` share.
- `ak-create-feature-branch` links the primary checkout's gitignored `.claude/settings.local.json` and `.agent-kit/config.local.json` into every worktree it creates (a symlink; never over a file or link already there, never a path the worktree does not ignore), so local permissions and config apply there too; `/spec.implement` developers link their seat worktrees the same way. Helper `link_local_config` in `src/bin/_spec-common.ts`; tested in `tests/spec-bins/create-feature-branch.test.ts`.

### Changed

- README: the deprecated `align` and `baux.specify` stubs are listed.
- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- `src/lib.ts` no longer carries ak-guard's shell reader (moved to ak-guard's `src/shell.ts`); it gains `runCheck()`
  (a check marked `closed` denies when it throws) and the `AK_UNATTENDED` switch in `ask()`. No hook here uses them.
- A source comment in `ak-archive` names the test seam the spec-bins suite uses for its clock (wording only).
- `src/bin/_spec-common.ts` reads the kit config as `ak_config` does: `config.local.json` merges over `config.json` (objects deep-merge, arrays and scalars replace), so a local empty `protectedConfigs` turns that rule off as it does for ak-guard.

## 0.1.1 (2026-11-30)

### Changed

- `implementation-from-spec` works on its own (a Skills CLI install copies only its folder): it names
  `ak-change-progress`, `/spec.tech` and `/spec.align` only for when the ak-spec plugin is installed.

## 0.1.0 (2026-11-30)

### Fixed

- macOS: `ak-archive <id>` no longer says an id "names several items" when it names one (BSD `wc -l` pads its
  count), and `ak-check-tasks` reads `protectedBranches` again (BSD awk refuses a newline in a `-v` value).
- `implementation-from-spec` asks the user to type `/spec.implement <CHANGE_DIR>` to resume a stopped run: the
  command is user-only, so the model cannot start it.
- `hooks/_lib.sh` (shared copy): `ak_bash_src` keeps a heredoc body fed to a shell with options
  (`bash -eu <<EOF`) or piped into one (`cat <<EOF | sh`); ak-guard scans it. No change in this plugin's behavior.
- `/spec.specify` sends the owner of `test-cases.md` a `Final: <paths>` message once the a11y and i18n audits (and,
  when sharded, the edge-case file) validate; the seat waited for an "audits are final" message no step sent, so
  the accessibility and i18n test cases could be left out.
- `/spec.specify` from free text in a project with `docs/phases/` asks which epic the change serves and lists it
  under that epic's `changes:`; its stories were orphans to `ak-roadmap check --links` and the plan check.
- `/spec.implement` writes a task moved to a new change request or dropped mid-build in the closed forms of
  `templates/README.md` (`~~<text>~~ — moved to CR-<n>-<name> <date>`, `… — dropped <date>: …`); the old
  `_Deferred: moved to CR-<n>._` and a struck line without `dropped` stayed open work, so the change could never be
  archived. The Phases 1–2 architect now stays for Phase 3's coverage step, which resumes it (the phase rule said a
  subagent is never resumed after its phase).
- `/spec.from-code` also finds a phase 0 still on its unmerged plan worktree when it decides to resume.
- README: `ak-create-feature-branch` needs an `origin` remote with the development branch.
- `ak-archive` keeps a folder name with a space as one name (it was split, "docs/changes/my is not a folder"; now refused as a bad name), and an empty `phase.md` or `requirements.md` gets its `archived:` front matter (it got none).
- `ak-archive`: a failed `archived:` write no longer leaves its temp file behind.
- `hooks/_lib.sh` (shared copy): under Git Bash (`OSTYPE` msys/cygwin) `jq` is `command jq -b`, so a native
  jq.exe writes no CRLF; before, every `$(jq -r …)` value ended in `\r` there (config keys, branch names).
- `_spec-common.sh` (every ak-spec bin) passes jq `-b` under Git Bash, as the hooks do.
- `hooks/_lib.sh` (shared copy): `ak_listeners` returns 1 on Linux when `ss` is missing, so "cannot tell" no longer reads as "nothing listening".
- `ak-create-feature-branch` branched from `origin/HEAD`; it now starts from the development branch, the one the PR targets. It refuses a slug whose branch exists only on origin or that is archived under `docs/archive/changes/`, refuses the reserved names `archive`, `changes` and `phases`, keeps a `CR-<n>-` prefix upper-case, and writes the description as one JSON-quoted line, so a quote or a newline (`merged: …`) can no longer break or forge `.change.yaml`. It fetches without waiting on a credential prompt: `_spec-common.sh` sets `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` and appends `-o BatchMode=yes` to the user's own SSH command, as ak-git does.
- `ak-resolve-change-dir` counts only folders with a `.change.yaml` and never one under `docs/archive/` (an `archive/` folder under `docs/changes/` made it report "several change folders"); with no path it takes only the folder whose `branch:` is that `baux-*` worktree's branch, not every folder the worktree inherited from its base. A primary checkout path with a space is no longer cut, and a CRLF `.change.yaml` no longer leaves a CR in `CHANGE_BRANCH`.
- The README no longer cites sections of the kit's internal spec.

### Behavior

- The hook sources' first line names the real launcher (`hooks/main.mjs`), not a `dist/main.js` that does not exist.
- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can; `ak-create-feature-branch` starts `pnpm` that way instead of `shell: true` with an argument array (Node 24's DEP0190 warning).
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1, instead of dying on a SyntaxError (`node:module` is imported whole).
- The bash `hooks/_lib.sh` is gone; `src/lib.ts` gains `gitBash()` and `startTime()` (see ak-quality).
- `ak-change-progress`, `ak-check-tasks`, `ak-create-feature-branch`, `ak-phase0-drift`, `ak-resolve-change-dir`,
  `ak-stale-verdicts`, `ak-task-sides`, `ak-unplanned-files` and `ak-verify-inputs` are TypeScript run by Node (source
  `src/bin/<name>.ts`), with the same arguments, output and exit codes, and no bash, awk or jq. `ak-check-tasks` now
  lists its summary counts in the order the findings first appear.
- `ak-roadmap` and `ak-archive` are Node launchers for `src/bin/ak-roadmap.ts` and `src/bin/ak-archive.ts` (same arguments, output lines and exit codes); the id graph is one module, `src/bin/_roadmap.ts`, that `ak-archive` runs in-process instead of starting `ak-roadmap` once per item. Lines whose order awk left to its hash (the `check` summary counts, the roots and levels of a bare-id `trace`) now follow the docs order.
- Node.js 24 or later is now required: the startup phase-0 reminder is TypeScript run by Node (`hooks/main.mjs SessionStart phase0-reminder`, source `src/hooks/phase0-reminder.ts`; the `.sh` is gone), with the same line. Its `hooks.json` entry runs `node` directly (exec form, `args`), with no shell, on every OS.
- `/spec.implement` Phase 8 reads the request through `merge-pr`'s Merge authorization list (ak-git): only a ship
  word ("ship", "merge", "land") or an approved plan that says to ship hands the PR to ak-git's `merge-pr` (wait for
  green, bounded fix loop, squash, sync); the typed command alone, "implement" or a plain "open a PR" stops at the PR
  (`/merge-pr <n>` or "ship" lands it). It opens the PR itself (`ak-forge pr create`), never through `/commit-pr`.
- With no `branchStrategy.development` the development branch is now `origin/HEAD`, else the first `protectedBranches` name, else `main` (it was the first `protectedBranches` name before `origin/HEAD`): a develop-default project protecting `["main", "develop"]` no longer works against `main`. Applies to `ak-create-feature-branch`, `ak-resolve-change-dir` (`DEV_BRANCH`), `ak-roadmap status` and `ak-verify-inputs`.

### Added

- `ak-roadmap status` resolves GitLab MRs: `pr: "!<n>"` (the MR iid) matches a development-branch commit
  whose subject ends `(!n)` (squash) or whose body has a line `See merge request <path>!n` (merge
  commit), offline; `pr: <n>` and `pr: #<n>` stay GitHub PRs and match only `(#n)`, so an MR never
  counts merged through an old PR of the same number. An unresolved `pr:` line now says a
  `merged: <sha>` line resolves it (a fast-forward project without squash leaves no number).
  `status --tsv` carries the `pr:` value as written, and `ak-archive` names an unmerged change
  `(MR !n)` for a `pr: "!<n>"`, `(PR #n)` otherwise.
- `ak-roadmap` (read-only): `status` (phases → epics → changes, each open, built (its `merged: <commit>` from `.change.yaml` is in the development branch, else its `pr: <n>`: the newest development-branch commit whose subject ends in `(#n)`, found offline; `merged:` wins), shipped (in the production branch) or archived; a missing branch or `merged:` line leaves it open and says so; `--tsv` prints one `change` line per change (slug, delivery state, PR) and one `epic` line per epic), `check --links [<scope>]` (structure, the CI gate: duplicate ids, orphans, unknown links, a task's `covers` ids included), `check [<scope>]` (completeness, the archive gate: also GAPs and open work; `--cover` adds `uncovered`, an open AC or EC no task covers); each mode exits 1 only on its own findings, `find <id>`, `trace <id>` (also the tasks under an AC or EC), `next-id HR|EP|CR` (every local and remote branch and worktree). An AC or EC that `test-cases.md` marks `untestable: <why>` is no GAP, as `/spec.verify` grades it. A struck line (`~~…~~`) that says `dropped` or `moved to` is closed, never open work or a GAP; the ACs and ECs of closed stories only close with them, and a closed task is no task of its story (line format: `templates/README.md`, Ids). In a `source: code` phase `check` reports no open work and no GAP, and `status` prints its epics `documented @ <first 12 of read-at>`; `check --links` still runs there. The graph is built from the Markdown on every call; nothing is generated into the repository. Without `docs/phases/` the phase and epic rules do not run.
- `ak-archive <folder path | id>`: archives into `docs/archive/` (mirrors `docs/phases/` and `docs/changes/`): a change, or an epic with its own `.change.yaml` (epic work), once it is merged into the development branch (built or shipped; no release needed) and its `ak-roadmap check` is clean, an epic once its listed changes are archived and its own check is clean, a phase once its epics are archived and its exit criteria ticked, and every destination is free. The argument is a `docs/changes/<slug>`, `docs/phases/<phase>` or `docs/phases/<phase>/<epic>` folder (relative or absolute, trailing `/` optional) or an id `ak-roadmap find` resolves; an archived target, a folder inside a change and an unknown id are refused. All-or-nothing `git mv`, `archived: <date>` in the yaml (CRLF front matter too), staged, never committed; an ignored file (`.DS_Store`) stays and is named; a subfolder without `requirements.md` is no epic. A `source: code` phase and its epics are refused (archived, phase 0 would drop behind the `Read(/docs/archive/**)` deny rule). No override. `ak-archive show <id> [<file>]` is how agents read archived work, when the user asks.
- `ak-archive plan [<scope>]` and `ak-archive apply <scope>`: the report of what is ready and what blocks the rest, changes, then epics, then phases (a `source: code` phase is `skip`), and archiving every ready item of it in that order in one run. Report: one header per item `ready|blocked|skip  change|epic|phase  <name>  <folder>/`, then one indented `<kind>  <id>  <path>  <message>` line per finding (`unmerged` with the PR number, `open`, `gap`, `orphan`, `unknown`, `dup`, `child`). A refused archive prints the same block and lists every finding at once.
- `ak-check-tasks <change dir>`: a free plan and change-folder gate (bash + awk, no model tokens) that reports and never fixes. It keeps the folder's `ak-roadmap check --cover` findings except open work (unknown and duplicate ids, orphans, an AC or EC without a test case, an open AC or EC no task covers: `uncovered`) and adds: an edge-case group with no entry and no `- none: <reason>`, template placeholders left in the spec files (an epic's own `requirements.md` too), and per task a `guardrails.protectedConfigs` file or a commit, push or merge on a `protectedBranches` branch (read as ak-guard reads them, `config.local.json` merged over `config.json`; absent keys skip those rules), a `plugin.json` or `marketplace.json` edit, a file shared with another `[P]` task of the same `##` phase (across its `###` subsections), no `Create`/`Modify`/`Delete` line (a struck task needs none), "for now"/stub/TODO outside file paths and backticked commands, `HOOK_*=off`, `--no-verify`, `commit -n` or `core.hooksPath`. Exit 1 on a finding. `/spec.specify` and `/spec.align` run it last and show its findings to the user; `/spec.implement` runs it after every `tasks.md` edit. Tested in `tests/spec-bins/check.sh`.
- `ak-unplanned-files [-C <dir>] [--task <ids>] [--scope <glob>]... <tasks.md> <base> [<head>]`: the changed files (untracked ones too when `<head>` is left out) that no task's `Create`/`Modify`/`Delete` line names and no scope glob matches, the change folder itself excepted; exit 1 when it lists any. It reads `tasks.md` with the task-line parser of `ak-check-tasks` (`bin/_spec-common.sh`), handles non-ASCII paths, and refuses a `<base>` or `<head>` that is an option or no commit (exit 2). Tested in `tests/spec-bins/check.sh`.
- `ak-verify-inputs <CHANGE_DIR> <out dir>`: the acceptance check's inputs in one call (the diff, the freeze diff, the unplanned list, the newest gate-run log and whether it counts at HEAD); `/spec.verify` and `/spec.implement` 7a and 7d use it.
- `ak-stale-verdicts <CHANGE_DIR>`: which gate run and exit verdicts of `verification.md` no longer count at HEAD; `/spec.implement` Phase 8 re-runs those.
- `ak-change-progress <CHANGE_DIR>`: the entry status and the resume point from `.change.yaml` and the `tasks.md` Progress lines, as JSON; `/spec.implement` Phase 0 uses it.
- `ak-phase0-drift`: per phase 0 epic, whether its cited files changed since `read-at:` (each `path:line` of a Location line, read as `ak-check-citations` reads it) and which ids it edited since; `/spec.from-code refresh` uses it.
- `ak-task-sides`: each task's backend or frontend side and the implementation task count; `/spec.implement` Phase 3 uses it.
- `bin/_spec-common.sh`: `change_key`, one `.change.yaml` reader for the bins (quotes, a space-led comment, CR and trailing spaces stripped, so a CRLF checkout reads like an LF one); `TASKS_LIB` holds the `closed()` rule `ak-roadmap` and `ak-task-sides` share.
- `ak-create-feature-branch --epic <phase>/<epic>`: epic work gets its own branch `feat/<epic>`, worktree `baux-<epic>` and `.change.yaml` (in `docs/phases/<phase>/<epic>/`), the same way a change request does. It refuses an epic with no `requirements.md` on origin or with a `.change.yaml` already.
- `ak-create-feature-branch --plan <slug>`: branch `plan/<slug>` and worktree `plan-<slug>` with no change folder, for phase and requirement edits.
- `ak-create-feature-branch` links the primary checkout's gitignored `.claude/settings.local.json` and `.agent-kit/config.local.json` into every worktree it creates (a symlink; never over a file or link already there, never a path the worktree does not ignore), so local permissions and config apply there too; `/spec.implement` developers link their seat worktrees the same way. Helper `link_local_config` in `bin/_spec-common.sh`; tested in `tests/spec-bins/check.sh`.
- `spec.roadmap` user-only skill (`/spec.roadmap`): a short router run in the main session by the Product Owner role (ak-team's `teams/roles/product-owner.md`) through `clarify-first`; each subcommand loads one `references/<sub>.md`: status (no argument; ends with what changed since), `phase`, `req`, `epics` (ready check with four moves: clarify, split, spike, park; split patterns in a fixed order), `change` (one change request or a batch table in the scratchpad; the request line is written to a scratchpad file, never typed inside shell quotes), `move` (finish, move or drop each open item, only on the user's choice), `check` (`ak-roadmap check` or `--links`); archiving is `/spec.archive`. One edit protocol: plan branch, before/after per edit, only what the user accepted, "what comes off or moves?" when a phase with exit criteria grows, re-read + `ak-roadmap check --links`. Pasted material is read back first (known, assumed, missing, conflicting). Without `docs/phases/`, `change` works on `docs/changes/`. A `source: code` phase is a record: `phase`, `epics` and `move` leave it alone, and its lines change only through a change request or a `/spec.from-code refresh` report applied with `req`.
- `spec.archive` user-only skill (`/spec.archive [<change-id | change folder path | phase or epic id or folder path>]`). No argument: lists everything ready to archive and everything blocked with its reasons (`ak-archive plan`), and names in the same reply the step that clears each finding; a ready phase is archived with `ak-archive apply <phase>` (its changes and epics in the same run), every other ready item alone. A change: archives it alone. A phase or an epic: shows the full plan, asks one confirmation, then archives every ready descendant bottom-up (`ak-archive apply`); a blocked one keeps its epic and phase. For each blocked item it proposes, through `clarify-first`, finish it, move it (`/spec.roadmap move`), split the pending part into a new change request (`/spec.roadmap change` pre-filled, `ak-roadmap next-id CR`; the original then closes and archives) or drop it; nothing happens without your answer. Moves are committed `docs(roadmap): archive <names>` on a plan branch.
- `spec.tech` user skill (`/spec.tech <topic> [<CHANGE_DIR>]`), moved from ak-team, where it was `tech.investigate`; its team files and architect plumbing stay in ak-team. With no path on a change branch it resolves the change folder from the branch. It sizes the topic with `implementation-from-spec` §Size the work before spawning (small mode at tier small), spawns per the roster's `spawn` (default `subagent`, no `name`) after the `spawn-team-with-command-model` skill, reads the roster's `readFirst` files before the role file, and commits `3-technical/` (and `clarifications.md`). `00-overview.md` has `## Decisions`, binding calls only, each with `Rejected: <alternative> — <why>`; every other choice goes under `### Deferred`. `architect-quality` writes the privacy review. Workflow mode runs only the `spec-tech` workflow (the gather engine cannot run the `architect-feature` lead). Its description names its neighbour `/tech.audit`.
- `spec.implement` user-only skill (`/spec.implement`): the generic port of a project-local `/feature` command, from an aligned change folder to a pull request with the `spec-implement` team. Preflight: the `security-audit` companion is required (its install lines, under `CLAUDE_CONFIG_DIR` when set, nothing spawned, when missing). Phase 0 checks the entry status and resume point with `ak-change-progress` (`aligned`; `specified` asks, `blocked` stops, `in-progress` resumes from the Progress SHAs, `planning` or none is inferred; `tasks.md` without a `baseline:` asks reuse or rewrite) and runs `spec.specify` → `spec.tech` → `spec.align` first for free text. Phases 1–2: one architect, feasibility, security notes into the task text, contradictions asked, never edited alone, `tasks.md`, `ak-check-tasks`, then one yes/no offer of `/spec.challenge` (its fold-in re-runs the plan check). Phase 3: AC/EC coverage from `ak-check-tasks`, the developer count from `ak-task-sides`. Phase 4: `baseline: <sha>`, one gate run at the baseline (red → a `[shared]` found-bug task for the developer whose scope holds the failing files), developers in their own worktrees, each commit with a `Task: T<NNN>` trailer; a resumed developer whose branch exists reuses it (`Reuse:`) and builds only the tasks those trailers do not name; a task a developer cannot finish is re-planned, split into a change request or dropped, by your answer. Phase 5: a `verifier` per round with a fixed brief block per developer (seat, base, branch and worktree, scope, claimed files, task ids; requirement checks belong to `spec-verify`), a scope FAIL for a needed file goes to a fresh architect, merge (a conflict goes to the developer whose branch merges second), check-all with `Checked: <sha>`, `tasks.md` reconciled. Phase 6: one simplify pass. Phase 7: parallel review (a new architect, the fresh security reviewer with the `review.pathChecklists` checklists `ak-check-all --changed-files --checklists` matches, `spec-verify`), the findings log with fix / contest / escalate labels, fixes, re-check, a new fresh exit reviewer per verdict, then the three `## Exit` lines of `verification.md` at HEAD; one scoped re-run for a whole missing story. Phase 8: every verdict at HEAD (`ak-stale-verdicts`), the PR (Root cause, Proven by, Not tested, Where to start; the title written to a scratchpad file, never typed inside shell quotes), then `pr: <n>` and `status: built` in `.change.yaml`. After the developers stop, a red check set, a failing Phase 8 re-run and browser-QA findings go to a new architect fixer, never the lead. Fix loops stop at two rounds; a reached retry cap writes `status: blocked`, `blocked_reason: retry-cap` and `blocked_loop` to `.change.yaml`, commits it and says how to clear it. Project-specific parts of `/feature` (paths, worktree setup, generated client, browser QA, checklists) come from `stack.md`, `scope` and `review.pathChecklists`.
- Team `teams/spec-implement/` for `/spec.implement`: seats `architect` (Phases 1–2 and 7, and the scope-fix and Fixer steps), `backend-developer`, `frontend-developer`, `fullstack-developer`, `verifier` (Phase 5, Sonnet, required), `simplify-reviewer` (Sonnet), `security-reviewer`, `spec-verify` (Phase 7, Sonnet) and `exit-reviewer` (`spawn: fresh` for the last three), `developers: { mode: auto, splitAbove: 30 }`; every seat a subagent, the code-writing seats locked to `subagent` or `teammate`; seat instruction files under `agents/`. The verifier checks commits, scope (`ak-unplanned-files`) and claims and appends every round to `6-verification/reviews/verify.md`; the simplify reviewer keeps its gate log.
- `spec.verify` user-only skill (`/spec.verify <CHANGE_DIR>`): one fresh agent (the `spec-verify` seat of `spec-implement`, Sonnet by default, `--set spec-verify.model=opus` switches it) grades every AC and EC against the code at HEAD: covered by a test that passed in the check-all log at the same SHA (with the regression it catches), covered by code only (no test, or `check-all stale`), `untestable` (from `test-cases.md`), changed (allowed by `alignment.md` or a `Decided` line) or a gap; one intent-reading line per story; every `1-requirements/` or `4-alignment/` hunk since `baseline` without a dated decision line; the unplanned files. It writes `6-verification/reviews/spec-verify.md` and the Acceptance line and gap rows of `verification.md`; a gap blocks the PR until it is fixed or accepted by name through `clarify-first`, and an accepted gap that changes behaviour updates the spec. User-only: the `/spec.implement` lead reads it by path, so it adds nothing to the skill listing.
- `spec.challenge` user-only skill (`/spec.challenge <CHANGE_DIR>`): after `tasks.md` and before the build, three fresh agents of the new `spec-challenge` team attack the plan. `executor` paraphrases the plan first, then checks that each task can be built as written (hidden work, wrong order, missing paths, a `VALIDATE:` that proves nothing) and that two tasks built in parallel do not build parts that will not fit; `breaker` runs the plan through day one, the worst day and the restart; `simplicity` names what nobody asked for. Each writes `5-implementation/challenge/<seat>.md`: findings with a `path:line` Location and a verbatim Evidence line (checked by `ak-check-citations` before anyone reads them), at most five `Fails if … · kill: … · test: …` lines, and `Holds` / `Could not assess`. The user decides every finding and assumption through `clarify-first`; only accepted changes reach `tasks.md`, each with a plan change log line, and a new `simplicity` agent then checks the fold-in diff for bulk; the result is committed. `/spec.implement` Phase 2 offers it as one yes/no question and never runs it unasked. User-only, so it adds nothing to the skill listing.
- Team `teams/spec-challenge/` (`executor` on the developer role, `breaker` on architect, `simplicity` on architect-refactoring; all `spawn: fresh`, Opus) with three seat files.
- `spec.from-code` user-only skill (`/spec.from-code [--area <name> | refresh]`): writes phase 0, `docs/phases/phase0-current-system/`, how the system works today, read from the code. The main session maps the functional areas (never layers) with their globs and file and line counts, splits an area over 4 × `--files` files by route group, proposes the epic each live change folder belongs under, and asks once through `clarify-first`; nothing is written before the answers. Then, on `plan/phase0-current-system`: `phase.md` with `source: code` and `read-at: <sha>`, one `miner` subagent per area (at most `--parallel`, default 4; `--files` read, default 25; `--epics` per run, default 12) writing `requirements.md`, `1-requirements/` and `evidence.md` (`path:line` and a verbatim line per id), `ak-check-citations`, `ak-roadmap check --links` and `ak-check-tasks` per epic, one fresh `verifier` per epic (REJECTED lines removed, PLAUSIBLE tagged `(unverified)`), and a `docs(phase0): <area>` commit per epic on the user's OK. What it cannot read is a `GAP:` line, never a guess; odd behaviour is recorded as the code does it with `(suspect: …)` and listed in the report; the code wins over a doc, and the conflict goes to `scope.md`. `--area` adds one area or redoes one no change has touched; `refresh` diffs `read-at..HEAD` against each epic's cited files (`ak-phase0-drift`), re-checks the touched epics and reports each id holds, changed or gone, editing nothing. User-only, so it adds nothing to the skill listing.
- Team `teams/spec-from-code/`: `miner` (architect role, Opus, subagent) and `verifier` (verifier role, Sonnet, `fresh`), locked to subagent or fresh, with two seat files.
- `/spec.align` blind first round: each lead writes its review and its `## Positions` lines without seeing the other's (no relay, no peer messages until the cross-review); the lead freezes those first positions before sharing, and `alignment.md` gains `## Dissent`: every item whose first positions differed, with both positions and who decided. The round's rules live in ak-team's `references/blind-first-round.md` (shared with `/team.decide`); `spec.align` names its items, its round and its output, and reads that file.
- `hooks/phase0-reminder.sh` (ak-spec's first hook, SessionStart `startup`): in a kit project with commits and no `docs/phases/` or `docs/archive/phases/`, one `systemMessage` line at every startup says `/spec.from-code` writes phase 0 (how the system works today) from the code and names the key that turns it off. It is shown to you, not added to the model's context. `spec.fromCodeReminder: false` in `.agent-kit/config.json` silences it for the team, in `config.local.json` for one person. No config, no commits, a phase folder or no `jq`: silent. Fixtures in `tests/hooks/ak-spec/phase0-reminder/`.
- `hooks/register.tsx`, a hooks module (`"modules"` in `hooks/hooks.json`, `$.state` contract in `types/index.d.ts`):
  in the terminal the "no `docs/phases/`" reminder is a band above the prompt with a `/spec.from-code` button (fills
  your prompt), Dismiss and how to mute it. `phase0-reminder.sh` then prints a tag the module strips
  (`AK_SPEC_NOTICES=module`) in place of its `systemMessage`, so the line never shows twice and never reaches the
  model. Other surfaces, `--bare` and `--safe-mode` keep the `systemMessage`. Tests in `hooks/register.test.tsx`.
- `hooks/_lib.sh`, the kit's shared hook library (one copy per plugin, byte-identical): `ak_config` (an empty or `null` `config.local.json` merges as `{}`), the shell-path resolver ak-guard's hooks share (`ak_bash_lines`, `ak_bash_paths`, `ak_realpath`, `ak_scratch`) and `AK_SECRET_RE`; `phase0-reminder.sh` uses it.
- Template `6-verification/verification.md`: gate runs and verdicts, each with `Checked: <sha>` and the gate run's log; one findings log (severity; labels fix, contest, escalate; status); the Exit lines Exit reviewer (fresh), Security and Acceptance (`spec.verify`'s verdict).
- Templates `templates/phase/phase.md` (status, goal with `Success signal:` and `Counter-signal:`, exit criteria, an `## Assumptions` section of at most five `Fails if … · kill: … · test: …` lines, log with the line form `Moved|Dropped <id>: <reason> · back when: <trigger>`; `source: code` and `read-at:` for phase 0) and `templates/phase/epic/requirements.md` (`EP-n` front matter, `changes:`, `Problem:`, `Outcome:`, `Out of scope:` and `Depends on:` plain lines, `HR-n` lines; a dropped one is `- **HR-n**: ~~<text>~~ — dropped <date>: <reason> · back when: <trigger>`, text struck and id not, so `ak-roadmap find` still finds it).
- `templates/README.md` gains the folder layout, the change-request note (`docs/changes/CR-n-<name>/`, opening with success criteria and hard negatives), `CR-n` and `AC-0.x` (an AC shared by every story), a phase 0 section and the `evidence.md` shape; `scope.md` cites the epic's `EP-n`, a story carries `Epic: EP-n · HR-n`, and an AC names what is observed at the outermost surface.
- `protectedBranches` entries may be globs: `ak-check-tasks` reports a task that commits, pushes or merges onto a branch a glob matches (`push to release/1.2`: `protected branch (release/*)`), and the development-branch fallback (`ak-create-feature-branch`, `ak-resolve-change-dir`, `ak-roadmap status`) takes the first `protectedBranches` name, skipping a glob entry. An exact-name config behaves as before.
- `baux.specify` user skill: role-generic BA + UX specification team; seats, phases and models come from `ak-resolve-team baux-specify`.
- `align` user skill: alignment negotiation; seats from `ak-resolve-team align`.
- `implementation-from-spec` skill.
- Default team files `teams/baux-specify/` and `teams/align/` (`team.json` + seat instruction files) and roles `business-analyst`, `designer`; product rules live in the project's `.agent-kit/stack.md` and `product.md`.
- `bin/ak-resolve-change-dir` and `bin/ak-create-feature-branch`; worktree root from `worktrees.root`.
- `templates/` (alignment, ba-ux, tasks.md).
- Listing icon.

### Changed

- `hooks/_lib.sh` (shared copy): new `ak_own_pid <pid> <session>` (the process carries this session's
  `CLAUDE_CODE_SESSION_ID`), used by ak-guard and ak-quality. No change in this plugin's behavior.
- `/spec.implement` records a GitLab MR as `pr: "!<n>"` (quoted: a bare `!` is a YAML tag) in `.change.yaml` (the forge from `ak-forge which`); a GitHub
  PR stays `pr: <n>`.
- `/spec.implement` opens its PR with `ak-forge pr create --title-file … --body-file …` (ak-git plugin) instead of
  `gh pr create`; the recorded `pr: <n>` is the printed `number`. ak-spec now depends on `ak-git@agent-kit`, which
  ships `ak-forge`.
- `baux.specify` is now `spec.specify` (`/spec.specify`); team id `baux-specify` is now `spec-specify` (`teams.spec-specify`, `.claude/teams/spec-specify/`).
- `align` is now `spec.align` (`/spec.align`); team id `align` is now `spec-align`.
- `spec.specify` and `spec.align` set `disable-model-invocation: true`, so their descriptions stay out of the session skill listing.
- The change-folder layout is now numbered by content: `1-requirements/` (with the new `scope.md`), `2-design/`, `3-technical/`, `4-alignment/`, `5-implementation/`, `6-verification/`. Team rosters stay in the session scratchpad. There is no fallback for old change folders.
- One spec id format, defined once in `templates/README.md` (section Ids): `HR-n`, `EP-n`, `US-n`, `AC-n.x`, `EC-n`, `TC-n`; ids are never renumbered. Edge cases are now numbered `EC-n` with the stories they affect; test cases cover `AC-n.x` and `EC-n` ids; every `tasks.md` task is tagged `[US-n]` or `[shared]` and names the `TC-n` it makes pass. Seat files and the alignment template point to the README instead of repeating the format. Existing change folders need no migration: `[US1]` reads as `[US-1]`, `TC-NN.N` was a placeholder, and unnumbered edge cases are cited by text. To rewrite an old `tasks.md` anyway: `sed -E -i 's/\[US([0-9]+)\]/[US-\1]/g' tasks.md`.
- `/spec.specify` spec shapes (`templates/README.md` and the four seat files): `scope.md` names user, buyer and approver when they differ, with `(evidence: <source>)` or `(assumed)` marks, gives each out-of-scope line `— because <reason>`, tags each open question `(blocking|later) — <who answers>`, and gains `Must not change` (each line pinned by an "as before" AC). A story carries `Independent test:`; an AC has one When and one Then. Edge-case groups are all present (`- none: <reason>` when empty), with a new `Misuse & Repeat` group and multi-step lines. A test case names `Level` (the lowest that observes the result), `Test data` and `Evidence`; an AC no test can observe is `untestable: <why>` in the traceability table. `ux-design` specs every state, the exact copy for errors, empty states and confirmations (in the tone `product.md ## Voice` links to, when there is one), and when each field validates (on blur by default) per element; visual values are design tokens, never raw hex or px; the file ends with a Stories → screens table, and assembly checks both directions and the "as before" ACs. `ux-review` audits accessibility and i18n against WCAG 2.2 AA (or `product.md`'s target), lists the six A/AA criteria new in 2.2 and never cites 4.1.1; the privacy review moves to `architect-quality` in `/spec.tech`. `ba-quality` test cases follow the test-design rules (invariant sweep, cold-start twin, status × operation grid, contract drift, end-to-end cases as user scenarios that wait on conditions).
- `spec.specify` reads the epic's `requirements.md` (the epic folder's own, or the epic that lists the change) and names it in the brief; `ba-requirements` bounds the scope by its Problem, Outcome and Out of scope, keeps a change request's opening, and every story names its epic and HR ids. On an epic folder it runs `ak-create-feature-branch --epic` first, unless `ak-resolve-change-dir` finds the epic's work already started in its `baux-<epic>` worktree. A re-run keeps every id's number. It no longer creates an empty `3-technical/` (`/spec.tech` writes it).
- `spec.specify` and `spec.align`: agents spawn as the `spawn-team-with-command-model` skill says (the rules are no longer restated), reading the roster's `readFirst` files before the role file; seat conflicts, a missing story and the scope-conflict negotiation go through the lead, for teammate and subagent seats alike. The kit default team is no longer described in the skill (its `team.json` is the source). `/spec.specify` writes a free-text description to a scratchpad file and passes it as `"$(cat …)"`, never typed inside shell quotes, and its assembly hands the lead seat the `ak-roadmap check` gaps to flag.
- `/spec.align` checks that `3-technical/` has a file, commits the whole change folder, and deletes a Codex seat's brief file before it.
- The work state is saved automatically at the end of each spec phase, as ak-discipline's `ak-save` describes: `/spec.roadmap` after each committed edit, `/spec.specify`, `/spec.tech` and `/spec.align` at their end, `/spec.implement` at the end of every phase. Each runs `ak-save` steps 1–4 (`ak-state save` in the change worktree, then the sections from the session); ak-spec requires ak-discipline, so `ak-state` is on the PATH.
- `implementation-from-spec`: the frozen-requirements rule (a test that disagrees with an AC fixes the code or asks, never edits the AC; no spec ids in code comments or test names); a seat file that names what a developer reads (the `spec-implement` developer) wins over "read fully"; a session that starts on a folder with Progress lines resumes as `/spec.implement` does; its description names `/spec.implement` dispatches beside a project's `/feature`. One sizing rule lives in its §Size the work: a single-goal test (count shippable deliverables, not verbs; more than one → offer a split) and a tier (small, standard, large) from files touched, a new dependency, contract or migration, and design ambiguity; security or public-API changes are at least standard. The tier is stated in one line and names the spec stages the work needs; a missing one is offered, never run unasked.
- Template `5-implementation/tasks.md`: a Progress block (one line and SHA per step, the baseline gate run first; a SHA git cannot find is redone; no placeholder line), one `Create`/`Modify`/`Delete` line per file and one `VALIDATE:` line under each task, contract-changing tasks first, an optional `Patterns to mirror:` line, and a `## Plan change log`. The unused Dependencies, Parallel Opportunities and Implementation Strategy sections are gone (their placeholders tripped the plan check). `alignment.md` and the alignment architect name prerequisites as change requests (`CR-n`), not `RF-*` ids nothing defined.
- Roles `business-analyst` and `designer` moved to ak-team's `teams/roles/`, where every kit role now lives; the resolver finds them there (its last lookup step).
- `ak-resolve-change-dir` also prints `DEV_BRANCH` (the PR base: `branchStrategy.development`, else `protectedBranches[0]`, else `origin/HEAD`, else `main`) and `WORKTREES_ROOT`. It resolves epic folders `docs/phases/<phase>/<epic>/` too, finds a folder by the `branch:` in its `.change.yaml`, and given an epic folder with no `.change.yaml` in that checkout resolves to the copy in its `baux-*` worktree.
- `bin/_spec-common.sh` reads the kit config as `ak_config` does: `config.local.json` merges over `config.json` (objects deep-merge, arrays and scalars replace), so a local empty `protectedConfigs` turns that rule off as it does for ak-guard.
- Description (`plugin.json`, marketplace entry, SPEC §2.1 sample) names what the plugin ships: `spec.tech`, `spec.roadmap`, `spec.implement`, `spec.archive`, `implementation-from-spec`, `ak-roadmap`, `ak-archive`.
- License is now MIT (`"license": "MIT"` in the manifest).
- Renamed company references to II-Tech Digital (owner, homepage and repository URLs).
- `_lib.sh` synced: the `AK_DEV_FALLBACK` comment names its place after `origin/HEAD`.
- New shared `bin/_spec-common.sh`; `ak-create-feature-branch` and `ak-resolve-change-dir` deduped
  onto it. README and skill text pointers updated; behavior unchanged.
- Manifest metadata: license, homepage, repository, keywords.

### Deprecated

- `baux.specify` and `align`: stubs that read the new skill's `SKILL.md` and follow it (the Skill tool cannot call user-only skills), naming `/spec.specify` and `/spec.align`; removed in the next major release.


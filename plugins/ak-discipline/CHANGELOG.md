# Changelog

## 0.3.0 (2026-12-09)

### Removed

- The Windows-only paths of the hooks, the bins and the shared `src/lib.ts`: the drive-letter conversion before file
  access, the PATHEXT lookup, the `.cmd` start through `cmd.exe`, the Git Bash search and the netstat/PowerShell
  process source (`AK_PROC_SOURCE=win`). Linux and macOS behave as before.
- `ak-memory remove` and `rewrite` no longer copy the memory files and `MEMORY.md` into `<folder>/.backups/` first.
- `ak-doctor` no longer warns about the size of `CLAUDE.md` or the files it imports (`context import size`).
- agent-kit supports Linux and macOS: `ak-doctor` checks their requirements and install hints only.
- `skills.providers`: it never had an effect; `/kit-doctor` says to remove it.
- `ak-doctor`'s `team overrides` and `tech-audit folder` lines: the `.claude/teams/` and `docs/audit/` moves they announced had their release.
- `ak-doctor`'s WSL 2 launcher check on the `bash` line, and the Windows-only paths of the bins and `vet-scan.mts` (PATHEXT lookup, `.cmd` start through `cmd.exe`, CRLF `jq` output).

### Deprecated

- `protectedBranches`, `branchStrategy`, `iUseOrca`, `contextBudgets`, `AK_FILE`: read with a doctor warning until the next release.
- `/aside`: until the next release, each answer opens with a line naming Claude Code's `/btw` (press `f` in it for a question that needs files read).

### Added

- `clarify-first`: a question that blocks stories of a pipeline change is its own heading in `clarifications.md`
  with `Blocks: US-n (AC-n.m), …` and `State: open` lines in `clarifications.md`; its answer is `Answer <date>: …` with `State: answered`.
- `ak-doctor` `branch guard` line: when the config protects a branch and ak-git's `ak-branch-guard` is on PATH, runs `ak-branch-guard status`; `ok`, or a `warn` naming what is missing, stale or foreign with the fix `ak-branch-guard install`. No protected branch or no `ak-branch-guard`: no line.
- `ak-switch`, `ak-doctor` and `ak-config --explain` know the new `hooks.weakenedTests` switch (`"off"`, `"on"`, `"strict"`) and the `qualityGates.testFiles` key.
- `/kit-doctor`: `config files`, `god mode` (a warning whenever godMode is on, naming its file), `hook switches` (invalid values, old `HOOK_*` env entries, saved `/config` options, each with its complete fix) and `old config names` lines.
- `ak-doctor` checks `context imports` (warns with the exact lines to add when one is missing).
- `ak-doctor` required tools, each with the install command for this OS (Linux, macOS):
  `bash >= 4.4`, `git present`, `perl present`, `readlink -f works` (kit scripts and the sensitive-files
  guard's symlink check use it), `gh present` and `ripgrep present` (warn: the vet scans need the `rg` binary;
  Claude Code's own `rg` shell function is not exported to scripts). `/ak-init` shows missing tools first.
- `ak-doctor` "working branch" line: the branch the kit takes and where from; warns when there is no `branchStrategy` and `protectedBranches` names another branch first. "python3 present" line (warn; `/reflect` and `/context-audit` run it), also under `--tools`.
- `loop-check` covers `/goal`, `/schedule` and the `/steward` and `/ship` watches: where each loop's exit, must-not list, cap, judge and end state go; one question with a rewritten one-line `/goal` when items are missing; a scheduled task's prompt says never merge; a loop that would merge is refused; a watch gets no question.
- `/ak-init` offers a root `REVIEW.md` built from `review.pathChecklists` (written once by `ak-init-apply --review`, never rewritten; each checklist must be a regular file inside the repository that git tracks) and adds a pointer line to it in `CLAUDE.md`; `ak-init-apply --print-review` says whether it is offered.

### Changed

- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- `src/lib.ts` synced: the shared config tables know the new `hooks.unattendedMerge` switch.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- `ak-doctor`'s marketplace hint, `/kit-issue` and `/ak-init` name the public repository's new address, `ivan-ii-tech-digital/agent-kit`.
- `src/lib.ts` synced: `runHooks()` skips the checks marked `gate` while the kit config sets `"godMode": true`.
- `ak-doctor` knows the `godMode` config key (no unknown-key warning).
- `reflect` and `ak-doctor` no longer cite internal kit documents (a wording change, no behaviour change).

### Behavior

- `loop-check` sets no round cap: a loop fixes until its exit check passes and stops early only when no progress is
  possible (the same failure with nothing new to try, a run that cannot start, a missing tool), in the blocked end
  state with `blocked_reason: no-progress` (renamed from `retry-cap`, which still reads the same); a time, turn or
  token budget applies only when you set one. A `/goal` composed with defaults ends with
  `or stop when no progress is possible (…)` instead of `or stop after 20 turns`, and the all-set line reads
  `(exit, must-not, stop, judge, end state)`.
- `/ak-init` asks one more question when the profile protects a branch and ak-git's `ak-branch-guard` is on PATH: install the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal); on yes it runs `ak-branch-guard install`.
- The context-limit warning past `context.warnTokens` in an unattended run (`AK_UNATTENDED=on`): save at once (the `ak-state save` steps), commit and push the work on its branch, then report the state file name to whoever started the run (`SendMessage`, or a subagent's final reply); no `/reflect` offer. The stop past `context.stopTokens` is unchanged.
- `/ak-resume` in an unattended run (`AK_UNATTENDED=on`): reads the state file before it changes anything and goes on with the next step without stopping for the reply or a go; its final message names each listed approach it tried again, with why the earlier reason no longer holds. While the state file holds open questions it stops instead, ending with `blocked: open questions` and the questions.
- `/kit-doctor`, `/kit-issue`, `/ak-save`, `/ak-resume` and `/ak-status` are model-invocable: the agent runs one when you ask in plain words ("report this to the kit", "save where we are"); each description opens with "Use when the user asks…", so none fires on its own. `/reflect`, `/memory-hygiene`, `/ak-init`, `/kit-update` and `/aside` stay user-only.
- `/ak-init` asks a new `Audit` question when the project has a root lockfile and no dependency audit: it copies the audit workflow (GitHub) or job (GitLab) and adds the `audit` check, recommended first; `Skip` writes nothing. Re-run `/ak-init` on a configured project to get the question. Step 1 now asks in calls of at most 4 questions. `ak-init-apply --print-audit` and `--audit` do the detection and the writes.
- `ak-switch` lists and sets `hooks.*` in `.agent-kit/config.local.json` (you, this project); it applies from the next tool call and needs no `claude` CLI. An old option id (`hook_careful`) maps to its new keys.
- `/ak-init` writes `git.branches`, never an old name.
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level; outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.
- `src/lib.ts` gains `gitBash()` (a command string or a non-node bin runs in `AK_BASH`, else bash) and `startTime()`; the bash `hooks/_lib.sh` is gone.

### Fixed

- README: the config-keys line checks lib's `KEYS` (no `data/config-keys.json`), and `/memory-hygiene` removals make no backup.
- `ak-doctor`'s branch-guard line names a `broken` hook (one `ak-branch-guard status` started and saw fail) with its error, says the hooks cannot run and gives that error as the fix, not `ak-branch-guard install`.
- `ak-doctor`'s branch-guard line names a `replaced` hook too, and for a hook the guard did not write says to run `ak-branch-guard install`, which now keeps that hook and runs it after the guard's check (it no longer refuses it).
- With a `directory` marketplace (the kit checkout), `ak-doctor` and `/kit-update` look at the plugin code sessions
  load, the checkout, instead of the stale `installPath` cache copy: `hooks load` runs the checkout's ak-guard, and
  `kit plugins current` and `/kit-update` say the plugins load in place, as current as that checkout, and update
  nothing.
- `src/lib.ts` synced: a new `items()` export (jq's `.[]?`).
- A CRLF `CLAUDE.md` no longer gets the context imports block again on every
  `/ak-init` run, and `ak-doctor`'s `context imports` line reads its lines; lines `ak-init-apply` adds keep CRLF.
- `ak-doctor` warns `python3 present` when `python3` does not run (`/reflect` and `/context-audit` need it), with the install line per OS; it is one of the `--tools` lines.
- `ak-init-apply` names the sandbox when it refuses a `.claude/settings.json` write, instead of a bare "merge failed".

## 0.2.0 (2026-12-02)

### Added

- `ak-doctor` "hooks load" line: runs the installed ak-guard's `hooks/main.mjs` on a canned `git reset --hard` in a
  temp dir and expects `ask`; `missing` with the reinstall line when it cannot load, skipped without ak-guard.
- `/memory-hygiene` (user-only skill) and `ak-memory` (`where`, `list`, `remove`, `rewrite`): reviews this project's auto
  memory and proposes per memory to keep, move into a committed rules file, split or delete; the user decides every row,
  nothing is written or deleted before the answer, and `ak-memory` backs files up (into `.backups/` inside the memory folder) before changing them and keeps
  `MEMORY.md` consistent (it re-reads the index just before writing, so a line another session added before that re-read is kept, and
  normalizes `autoMemoryDirectory`). `/ak-init` writes the memory-placement rule into the `CLAUDE.md` block, once even
  when already held as a `-`, `*` or `+` bullet.
- `ak-doctor` in the kit checkout (`--tools` too) adds a `gitleaks present` `warn` line: the `secrets` gate needs it
  (on macOS `brew install gitleaks`).
- `/kit-update all` (`ak-kit-update all`) refreshes every marketplace and updates every user-scope plugin, from any
  marketplace, then runs `ak-doctor`: one aligned row per plugin (`✓ updated` old → new, `✗ failed` and why, `· current`), a
  summary, a kit plugin's CHANGELOG range, exit 1 on a failure; green, red and yellow on a terminal (`NO_COLOR`
  turns it off, `FORCE_COLOR` on); in a Claude Code session `/kit-update all` shows a Markdown table with ✅ ❌ ⚪. Claude Code's built-in plugins (`@builtin`) are left to `claude update`.

### Changed

- README: `/reflect` records each lesson in its home rules file or kit skill; memory holds only machine or person facts.
- `ak-doctor`: a companion vendored in the project's `.claude/skills/` reads "install the upstream companion
  instead" (it named a retired plan).
- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- `context-limit` reads only the transcript's last 100 lines, from the file's end, so a tool call's cost no longer
  grows with the transcript; the decisions are the same.
- `loop-check`: stop what you started with `kill $!` or its literal PID; a process group now asks (ak-guard's one stop rule).
- `src/lib.ts` no longer carries ak-guard's shell reader (moved to ak-guard's `src/shell.ts`); it gains `runCheck()`
  (a check marked `closed` denies when it throws) and the `AK_UNATTENDED` switch in `ask()`. No hook here uses them.
- `loop-check`: while a loop runs, no command that stops for a guard's question: stop only what you started, in
  the same call (never a `pkill -f` sweep), scratch under `$TMPDIR`/`mktemp -d`, `ln` and `rm -r` in separate calls,
  config edits through the Edit tool, never a hand-set `CLAUDE_CODE_SESSION_ID`.
- `ak-doctor` looks for the kit gate tools in the primary checkout's `.tools/`, the one folder every worktree of the repo shares.
- `ak-doctor` install scope: a project-scope row at the user-scope install (Claude Code writes one at a session start in
  a folder whose settings enable the plugin) is `ok`; rows for deleted folders are one `warn` with a count; only a row at
  another install, or one without a user-scope row, is `missing`. Its fix deletes the row from `installed_plugins.json`,
  never `claude plugin uninstall --scope project` (which also edits the folder's committed `.claude/settings.json`).
- `ak-doctor` knows the kit checkout by `scripts/ci-local.ts` and `scripts/tools.ts` (the `sh` launchers are gone); a missing `gitleaks` names `node scripts/tools.ts`.
- README names the work-state suite by its new file, `tests/work-state/work-state.test.ts`.
- README names the ak-kit-update, ak-switch and ak-init-apply suites by their new files under `tests/doctor/`.

### Behavior

- `/reflect` records lessons where every machine sees them (memory is per machine): **Absorb** is the default
  for any lesson about how agents work (kit-general: the kit plugin's skill, a direct edit in the kit's repo or
  a `/kit-issue` draft in a consumer; project-specific: the project's rules files; backlog: its roadmap).
  **Save** to memory only for facts tied to this machine or person (local paths, accounts, a token's location or
  expiry but never its value, local tools and settings) or a lesson waiting for the user's yes; once an Absorb
  edit merges, its memory copy is deleted.
  The report's "Memory written" section is now "Lessons recorded".
- `clarify-first`: while any question is open, every message to the user ends with one contiguous numbered
  block holding every question still open (earlier rounds' ids kept, answered ones dropped), not only the new
  ones (was: "keep open questions visible").

### Fixed

- Skill text: `/ak-init` names ak-guard's config-protection hook, not `config-protection.sh`; `/reflect` lists
  `.claude/hooks/*`, hooks in any language; `loop-check`'s fallback `.agent-kit/state/loop-<name>.md` is kept out
  of git as `ak-state`'s files are.
- `ak-kit-update facts` masks the home folder as `~` also without `HOME` (Windows outside Git Bash): it reads the
  OS home dir, as the profile path does.
- `src/lib.ts` synced: on Windows `which()` tries PATHEXT extensions before the bare name (see ak-git); a new `items()` export (jq's `.[]?`).
- `ak-state save` in a project without `/ak-init`'s `.agent-kit/state/` ignore line writes `.agent-kit/state/.gitignore`
  (`*`), so a `git add -A` never commits a state file.
- A CRLF `CLAUDE.md` (Git for Windows' `core.autocrlf`) no longer gets the context imports block again on every
  `/ak-init` run, and `ak-doctor`'s `context imports` line reads its lines; lines `ak-init-apply` adds keep CRLF.
- `src/lib.ts` synced with ak-guard (`ownPid()` judges a macOS process whose environment `ps` hides by its nearest
  parent; the tokenizer records each command's separator and subshell depth); no hook here uses it.
- `src/lib.ts` synced with ak-guard (heredoc, `--trailer` and shell tokenizer reading); no hook here uses it.
- `ak-doctor`: a skill companion installed only in `~/.agents/skills/<id>` (Skills CLI `npx skills add --global`),
  which Claude Code does not read, now warns with the link that makes it load (`mkdir -p ~/.claude/skills; ln -s
  ~/.agents/skills/<id> ~/.claude/skills/<id>`) instead of `not installed` with the clone commands.

## 0.1.1 (2026-11-30)

### Changed

- `vet-external-agent-content` works on its own (a Skills CLI install copies only its folder): `vet-scan.mts`
  carries the few helpers it took from `src/lib.ts` and runs from `${CLAUDE_SKILL_DIR}`; same lines and exit codes.
- `loop-check` works on its own (a Skills CLI install copies only its folder): without `ak-state` on PATH the loop
  keeps its state and blocked evidence in `.agent-kit/state/loop-<name>.md`, created when missing.

## 0.1.0 (2026-11-30)

### Behavior

- The hook sources' first line names the real launcher (`hooks/main.mjs`), not a `dist/main.js` that does not exist.
- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can; `ak-kit-update` and `ak-switch` reach npm's `claude.cmd` again.
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1, instead of dying on a SyntaxError (`node:module` is imported whole).
- `/reflect`'s `stray-listeners` and the vet skill's `vet-scan` are TypeScript run by Node (`node
  scripts/stray-listeners.mts`, `node scripts/vet-scan.mts <dir>`), with the same lines and exit codes; on Windows
  `stray-listeners` now exits 1 ("cannot tell") instead of listing nothing. `vet-scan` counts description
  characters, not bytes, in its boot-cost line on every OS, and prints its patterns with `--patterns` (was: sourced
  with `VET_PATTERNS_ONLY=1`); it still runs rg and jq. The bash `hooks/_lib.sh` is gone, and the kit's last
  `.sh` files with it.
- `src/lib.ts` gains `gitBash()` (a command string or a non-node bin runs in `AK_BASH`, else bash; on Windows Git
  Bash from Git's default path or beside `git.exe` on PATH, never the WSL launcher) and `startTime()` (no `ps` on
  Windows: empty, so a lock is judged by its pid alone); the bash `hooks/_lib.sh` is gone.
- `ak-doctor` is TypeScript on Node 24 (`src/bin/ak-doctor.ts`), with the same lines, `--json`, `--tools` and exit
  codes; `bin/ak-doctor` is a small sh preflight that reports a missing or pre-24 Node.js itself (that line and
  `other checks` not run), then runs it. The tool lines say what still needs each tool: bash runs your
  `qualityGates` commands and Claude Code's Bash tool (the skills' commands); jq runs `ak-config`'s filters,
  the vet scan and the skills' jq commands; `perl present` and `readlink -f works` are always `ok` (no hook or bin
  needs them any more). New line `Claude Code >= 2.1.139` (not with `--tools`): the hooks are registered in exec
  form (`command` + `args`), which Claude Code added in 2.1.139; `warn` when no `claude` answers. A project
  `.claude/hooks/<name>.sh` also counts as shadowing a ported kit hook (`src/hooks/<name>.ts`).
- `ak-state`, `ak-init-apply`, `ak-kit-update` and `ak-switch` are TypeScript run by Node.js (`src/bin/<name>.ts`;
  `bin/<name>` is the launcher), with the same arguments, lines and exit codes. `ak-state`, `ak-init-apply` and
  `ak-switch` no longer need jq; `ak-kit-update` still stops without it while `ak-doctor` reads plugin versions with jq.
- Node.js 24 or later is now required: the context-limit hook is TypeScript run by Node (`hooks/main.mjs PreToolUse|PostToolUse context-limit`, source `src/hooks/context-limit.ts`; `hooks/context-limit.sh` is gone), with the same decisions and messages. `ak-doctor` checks `Node.js >= 24` on every machine (a `missing` line with the install command per OS; it replaces the ak-team-only `Node.js present`). Its `hooks.json` entry runs `node` directly (exec form, `args`), with no shell, on every OS.
- `ak-doctor`'s `bash >= 4.4` line checks the bash on PATH, the one `#!/usr/bin/env bash` and `"shell": "bash"`
  hooks run, not only the bash running the doctor, and shows its path. On macOS the fix says to put Homebrew
  first on PATH; the WSL launcher (`bash.exe` in System32 or WindowsApps) on PATH or in
  `CLAUDE_CODE_GIT_BASH_PATH`, or a `CLAUDE_CODE_GIT_BASH_PATH` naming no file, is `missing`.
- macOS: `ak-init-apply` adds two or more context imports to an existing import block again (BSD awk refuses a
  newline in a `-v` value).
- With no `branchStrategy.development` the development branch is now `origin/HEAD`, else the first `protectedBranches` name, else `main` (it was the first `protectedBranches` name before `origin/HEAD`): a develop-default project protecting `["main", "develop"]` no longer works against `main`. Applies to `ak-state status` (`/ak-status`) and `/reflect deep`.

### Added

- `ak-doctor` warns (`committed kit plugins`) when the committed `.claude/settings.json` enables an `@agent-kit`
  plugin the public marketplace does not have: one missing from the catalog, or, in the kit checkout's own catalog, a
  private plugin (not named in its publish allowlist). Enable such a plugin in `.claude/settings.local.json` or user
  settings.
- `ak-doctor` warns (`forge`) when `git.forge` names neither github nor gitlab; `ak-state` saves a GitLab MR as
  `PR: !n`; `/ak-init` step 2b explains a GitHub origin on a host other than github.com and an invalid `git.forge`.
- `ak-doctor` on a GitLab project (ak-git's `ak-forge which`): `glab present` (with the install line per OS), `glab auth`
  for the project's host, `gitlab project access` (glab's one login per host can read the project's merge settings)
  and `gitlab commit templates` (warns on `%{co_authored_by}` or `%{all_commits}`, which web merges expand into
  `Co-authored-by` lines); `gh present` is `ok` ("not needed") there without gh. `ak-kit-update facts` masks the
  project path as `<group>/<project>` and a self-hosted host as `<forge-host>`.
- `/ak-init` step 2b shows the project's forge (`ak-forge which`): it writes `git.forge: "gitlab"` (add only) for a
  self-hosted GitLab host and, when the forge is `none`, prints the `git.forge`/`git.forgeHost` lines to add.
- `/reflect deep [<N>]`: a reflect over this project's sessions (since the last deep run, or the N most recent), never another project's. The extractor gains `--project --list [--state <file>] [--last N]` (a session a deep run read is skipped unless it went on after it; each row carries its extract size, the summary a reader count and token estimate) (this repository's transcript folders: the primary checkout, every folder under `worktrees.root`, live worktrees and `reflect.extraSessionPaths`; teammate files count under their lead; sessions live in the last 30 minutes are skipped), `--project --insights-status` (how many listed sessions `/insights` saw: session-meta or facet) and `--facets` (appends a session's `/insights` data from `usage-data/facets` and `session-meta` JSON, never the HTML; plain `/reflect` uses it too when present).
- `ak-doctor` warns about `qualityGates.postEdit` entries whose `run` never names `AK_FILE`: they check more than the edited file (a build, a whole type check or test run) inside the after-edit hook; the line names them and says to make them per-file or move them to `qualityGates.stop`, which `ak-check-all --stop` runs in the background.
- Project context for every agent (user decision 2026-11-27): `/ak-init`, through `ak-init-apply`, appends a
  context imports block to the project's `CLAUDE.md` (created when absent): `@.agent-kit/product.md`,
  `@.agent-kit/stack.md` and, when `docs/constitution.md` exists, `@docs/constitution.md`, under the heading
  `## agent-kit context imports`. The user's text stays as it is, a line already in `CLAUDE.md` or
  `.claude/CLAUDE.md` is never repeated, and a re-run adds a new line to the block. Before, only resolver-spawned team seats read `stack.md` and `product.md`; the main session, plain
  subagents and workflow agents never saw them.
- `ak-doctor` checks `context imports` (warns with the exact lines to add when one is missing) and
  `context import size` (warns when an imported file is over 200 lines, since it loads into every session).
- `templates/constitution.md`, moved here from the kit repository's root `templates/` (not shipped). `/ak-init`
  asks whether to create `docs/constitution.md` from it; it never creates the file unasked.
- Work state (user decision 2026-11-25): `/ak-save`, `/ak-resume <name>` and `/ak-status`, all user-only, and
  `bin/ak-state` (bash + jq). One gitignored file per piece of work in the primary checkout's
  `.agent-kit/state/<name>.md`: where it stopped, next step, done with evidence, failed — do not retry, open
  questions, files touched, last failing gate, and the branch, worktree, commit and PR (`PR: none` without one).
  `ak-state check [<name>]` prints each section left unfilled (`hint:`, `empty:`, `empty file`; exit 1 then) and
  `ak-state diff [<name>]` the saved worktree, branch and commit against now; `/ak-save` and `/ak-resume` run them.
  `/ak-resume` opens with the Do not retry block and ends with the go question and the file's open questions.
  `ak-state status` reads the merged config (`config.local.json` counts); its rows carry uncommitted, unpushed,
  merged, PR, state, `protected` (the protected list, development and production, `main` by default),
  `primary` and `current`; a named save (`/ak-save <name>`) joins its branch's row, `unjoined` lists state files
  with no row, and `counts` holds the count line. `/ak-status` lists them with `ak-roadmap status` when ak-spec
  is on; you pick actions per row, there is no "all" form and no `clean` action (`/sync`, ak-git, removes
  worktrees and branches), and it never discards uncommitted or unmerged work. `/ak-init` gitignores
  `.agent-kit/state/`.
- Opt-in context-limit hook `hooks/context-limit.sh` (PreToolUse and PostToolUse, every tool): it reads both
  `context.*` keys in one config read and the last API usage from the transcript, or from the subagent's own
  transcript. Past `context.warnTokens` it adds context once (save state, continue in a fresh session). Past
  `context.stopTokens` it denies every tool except `ak-state` (alone or after one `cd <path> &&`, the path bare
  or quoted without `$`, backtick or backslash), Read/Write/Edit of `.agent-kit/state/*.md`, `AskUserQuestion`
  and `SendMessage` (a teammate tells its lead where it saved), until a new session. No keys: nothing. Read
  error: pass. Its header `writes:` names its marker file. The plugin description names the hook.
- `/kit-update [check]` (user-only) and `bin/ak-kit-update`: refresh the `agent-kit` marketplace catalog,
  update every enabled kit plugin that is behind at user scope, print each CHANGELOG range from the installed
  version up, then run `ak-doctor`; `check` only reports. Without `jq` it exits 1 and says jq is missing.
  `ak-kit-update facts` installs nothing and prints the plugins behind, the kit plugin list, Claude Code and OS
  versions, every doctor line that is not `ok` and the `ok` count, with the home folder as `~` and the GitHub
  origin as `<owner>/<repo>`.
- `/kit-issue [<report>]` (user-only): sorts a report first (bug, idea or question; something only read
  about, never hit, is not filed), reads its facts from `ak-kit-update facts`, recommends `/kit-update` when a
  plugin is behind and the local fix when one is shadowed, reproduces a bug once when that changes nothing,
  searches near-duplicate issues with plain key words in single quotes, names the owning plugin from the
  skill's full name in the session, drafts into a fresh `mktemp -d` folder with the title in a file (so the
  shell never runs backticks or `$(...)` in it), shows the scrubbed draft (no repository or project names
  either) and files it to `II-Tech-Ivan-Ivanov/agent-kit` with `gh issue create` only on your yes.
- `bin/ak-switch` (terminal use; `/config` is the in-session menu): with no arguments, every kit hook switch the
  installed plugins declare as `userConfig`, with its value, `user` or `default`, and any `HOOK_*` settings `env`
  value that wins; `ak-switch <id> on|off` saves the per-user value through `claude plugin configure --values-stdin`
  (applies after `/reload-plugins` or in the next session).
- `bin/_kit-common.sh`: the profile paths, the user-scope install lookup and the network time limit that
  `ak-doctor`, `ak-kit-update`, `ak-switch` and `ak-state` share.
- `bin/ak-init-apply --bundles <csv>`: `/ak-init`'s `.gitignore` entries (`.agent-kit/config.local.json`
  among them), `.claude/settings.json` merge, attribution block and archive guard as one tested script, one
  `created|skipped|merged|stopped` line per step; an invalid settings file stops with exit 2 and stays untouched.
- `hooks/_lib.sh` (shared copy, for the hook and the bins): `ak_config` merges `config.local.json` over
  `config.json` (an empty or `null` local file merges as `{}`), `AK_SECRET_RE`, the shell-path resolver
  ak-guard's hooks share (`ak_bash_lines`, `ak_bash_paths`, `ak_realpath`, `ak_scratch`), `ak_listeners`, and
  the plugin `userConfig` switch mapping: `CLAUDE_PLUGIN_OPTION_HOOK_X=true|false` sets an unset `HOOK_X` to
  `on|off`.
- `vet-external-agent-content` bundles `scripts/vet-scan.sh`: it runs every scan, the hook listing and the
  boot-cost line over a cloned repo, with exit 0 (no hits), 1 (hits) or 2 (rg or jq missing, or a scan
  failed). The patterns live there in one copy; the skill no longer has the model retype them.
- `loop-check` (model-invoked): before an unattended loop (`/loop`, a workflow script, a retry loop, a
  scheduled run) it asks for an exit check a machine runs, a must-not list, a retry cap, a judge apart from
  the builder, and a machine-readable end state: `.change.yaml` `status: blocked` with a `blocked_reason`
  from a fixed list (`unclear-intent`, `intent-gap`, `verification-failed`, `retry-cap`, `tool-missing`,
  `plan-failed-checks`). A blocked change halts later dispatches until the user clears it. High context
  is not permission to stop: it saves with `ak-state save` and the `ak-save` steps.
- `ak-doctor --json`: the same checks as one JSON array of `{status, check, detail}` (also without jq);
  `/kit-update` reads it. `ak-doctor --tools`: only the required-tool lines (bash through jq), no network;
  `/ak-init` step 0 runs it.
- `ak-doctor` required tools, each with the install command for this OS (Linux, macOS, Windows Git Bash):
  `bash >= 4.4`, `git present`, `perl present`, `readlink -f works` (kit scripts and the sensitive-files
  guard's symlink check use it), `gh present` and `ripgrep present` (warn: the vet scans need the `rg` binary;
  Claude Code's own `rg` shell function is not exported to scripts), and `shellcheck present` inside a kit
  checkout only. `/ak-init` shows missing tools first.
- New `ak-doctor` checks (warn, report only): "auto-compact off" and "idle compaction off" (the line to add to
  the user settings; the kit never writes them), "no AI attribution" (the `attribution` block missing or not
  empty), "squash merge message" (with `gh` and a GitHub `origin`, `COMMIT_MESSAGES` adds `Co-authored-by`
  trailers; prints the `gh api -X PATCH` fix; one call, 10 s, no line offline), "no secrets in allow rules"
  (a secret-shaped `permissions.allow` rule by file and count, never by value; shapes from `AK_SECRET_RE`),
  "kit plugins current" (an enabled user-scope kit plugin older than the local catalog), "hook switches" (a
  `HOOK_*` settings `env` value that overrides a switch option), "team overrides" (one line per role or
  instruction file still read from `.claude/teams/`, with its `.agent-kit/teams/` path), "tech-audit folder"
  (a `docs/audit/<run>/fix-queue.md` from before the `/tech.audit` rename, with the `mv` that moves each run), "stack.md
  paths" (a backticked path or glob in `.agent-kit/stack.md` that matches nothing), "config.local.json
  ignored", and with ak-spec "archive deny rule" and "archive .ignore".
- `/ak-init` writes `"attribution": {"commit": "", "pr": "", "sessionUrl": false}` into the project's
  `.claude/settings.json` without asking (user decision 2026-11-25: no AI attribution in any kit project),
  replacing any other value of that key and keeping every other key; never the `false` form, which Claude Code
  before v2.1.281 rejects. With ak-spec it writes the archive guard: `Read(/docs/archive/**)` in
  `permissions.deny` and `docs/archive/.ignore`.
- `/ak-init` drafts `stack.md` from what the repository says (package manifests, lockfiles, runtime pins,
  CI config, `Makefile` targets, test-runner config): each filled line ends `(detected: <file>)`, nothing
  is guessed, and the draft is shown as a dry run before step 1 asks whether to write it or the empty
  template. It also suggests a `guardrails.protectedConfigs` list (shown, never written) from the lint,
  format, type-check and test configs at the root and their ignore files.
- `protectedBranches` entries may be globs: `ak-state status` marks a branch protected when an entry matches it, and its development-branch fallback skips a glob entry. `ak-doctor` warns (`protected branches`) on an entry of only `*`, which protects every branch and makes the commit guard deny every commit; other globs are quiet.
- `/ak-init` proposes the branch strategy (`ak-init-apply --print-branches`: `origin/HEAD`, else the remote's HEAD; production a separate `main` or `master`) and, on your yes, `ak-init-apply --branches <development>[,<production>]` writes `branchStrategy` into `.agent-kit/config.json` when it has none; the protected-branches default holds both branches.
- `/ak-init` proposes `qualityGates.ci` from the CI config (GitHub pull-request jobs, GitLab merge-request jobs and local includes): the local-runnable checks with their working folder, the CI-only jobs (security-scan templates, deploy, jobs needing CI variables or secrets) listed as not mirrored; written on your yes.
- `ak-init-apply` adds `.claude/worktrees/` to `.gitignore` once.
- `ak-doctor` "working branch" line: the branch the kit takes and where from; warns when there is no `branchStrategy` and `protectedBranches` names another branch first. "python3 present" line (warn; `/reflect` and `/context-audit` run it; the Windows Store alias does not count), also under `--tools`.
- `ak-doctor` "kit dependencies" line: every dependency of an enabled kit plugin is installed (else `missing`, with the `claude plugin install` line) and enabled (else `warn`). `claude plugin update` never installs a dependency a new version adds, so an `ak-spec` installed without `ak-core` gets no `ak-git` on update; `/kit-update`'s closing doctor run now names it.
- `clarify-first`, `vet-external-agent-content` skills.
- `reflect` user skill with `scripts/extract-session.py`; dev-server commands come from `guardrails.devServers.commands`.
- `aside` and `kit-doctor` user skills.
- `bin/ak-doctor` prerequisite checker.
- Companions list (`data/companions.json`: ponytail, security-audit, archify); `ak-doctor` reports
  each effective companion's install/update state (warn-only), shaped per project via the
  `companions` config key; duplicate-ponytail check superseded by it.
- `Node.js present` doctor check when `ak-team` is enabled (the team resolver runs on Node).
- `superpowers` companion (anthropics/claude-plugins-official, vetted 2026-11-15 @ bb92a77):
  process skills; the entry's `why` carries the trigger-wiring, telemetry and server-teardown notes.
- Listing icon.
- `ak-init` (user-only, `/ak-init`): scaffolds a consumer project — asks which bundles beyond
  ak-core and which branches to protect, creates `.agent-kit/config.json`, `product.md` and
  `stack.md` when absent, additively merges `enabledPlugins` (and the agent-teams env for ak-team)
  into `.claude/settings.json` (stops on invalid JSON), prints the user-scope install commands and
  runs `ak-doctor`.

### Changed

- README: `ak-state status` reads PR state through `ak-forge pr list`, and with no branch config protects the development branch and `main`.
- `context-limit.sh` reads the transcript only when its event can act: PreToolUse with `context.stopTokens`,
  PostToolUse with `context.warnTokens` before the warning was given. A warn-only project, and every call after the
  warning, no longer parses the transcript tail twice per tool call (40-90 ms each on a large transcript).
- `ak-state save` and `status` read PRs through `ak-forge pr list` (ak-git's bin, found on PATH) instead of `gh`;
  without `gh` a save records `PR: none`; with `gh` but no `ak-forge` (ak-git not installed), or a lookup that fails
  or prints no JSON, `PR: unknown`. `status` reports the PR state `"unknown"` in those cases.
  `/reflect`'s extractor lists `ak-forge pr create|merge` among a session's git events, as it does `gh pr create|merge`.
- `/reflect deep` reads a closing pull request's merge commit with `ak-forge pr view <pr>` (ak-git's bin, `.mergeCommit // empty`) instead
  of `gh pr view --json mergeCommit`; without `ak-forge` the commit is left unread.
- Context-limit hand-off (user decision 2026-11-27): past `context.warnTokens` the hook's message now proposes
  to the user to save the work for a fresh session (`/ak-save`, saved only on their yes; a teammate or
  subagent saves at once), then to offer `/reflect` (still typed by the user only) before the session closes.
  `/ak-save`'s closing line names `/reflect` when the save answers that hand-off. The `context.stopTokens`
  deny now says `/reflect` no longer runs there (its `python3` extractor and memory writes stay denied), so
  the close-out runs between the two marks.
- `reflect`'s running-server check runs the bundled `scripts/stray-listeners.sh`, which lists only listeners whose
  cwd is the repo or one of its worktrees, without the `guardrails.devServers.ports` ports (`config.local.json`
  merged) and the claude and codex processes, instead of raw port/pid pairs to sort by hand.
- `clarify-first`: a batch larger than the dialog's 4 questions goes through consecutive dialog calls, most
  consequential first, with the whole batch posted once in prose above them; in a team run an agent prefixes its
  ids with its seat (`ba-Q1`) and the lead renumbers the merged batch; two sentences that repeated rule 5 and
  the re-post rule are gone; the Anti-patterns table is gone (its rows restated the body; its two unique rules,
  no "(verify)" next to a guess and reopening a user decision only as a C-item, moved into Procedure and
  Contradictions). It names the renamed pipeline commands (`/spec.specify`, `/spec.tech`, `/spec.align`) and
  the numbered change-folder paths.
- `vet-external-agent-content` v2: scan 3 also flags settings keys that run a command (`apiKeyHelper` and the
  other helpers, `statusLine`, `fileSuggestion`), command plugin sources, permission-bypass modes and allow-all
  Bash rules; scan 3b reads JSON for MCP servers started from a ref that can change (npx without
  `package@x.y.z`, unpinned `uvx`, `bunx`, `pipx run`, `pnpm dlx` and `yarn dlx`, `@latest`, version ranges,
  images without a digest) and a bare `Bash` allow rule; scan 5 finds persistence writes and scan 6 scripts that
  run commands, read the environment or secrets, or call the network. A `## Read the hooks and code` step lists
  every hook as `EVENT:path — gated|ungated — network:<host>|no`; a boot-cost line counts a companion's
  model-invoked skills and description length.
- `reflect`: the extractor runs without an argument (the newest transcript of this folder) and prints
  `transcript:` and `memory dir:` lines; it logs `SERVER START` and `SERVER STOP` lines (TaskStop too, also
  inside a teammate or subagent) for the close-out's server pairing, which reads listeners through
  `ak_listeners` instead of Linux-only `ss -ltnp`. A haiku seat is no longer flagged. Before saving a memory it
  gives one verdict, Save, Improve, Absorb or Drop; an "unnecessary instruction" names one ground; before a line
  is cut it lists what that line was the only source for. Its description is a one-line summary (a user-only
  skill's description reaches only the slash menu) and the "never unprompted" lines are gone.
- `/ak-init` offers `ak-startup` as a bundle (with `ak-team`, the agent-teams setting and a gitignored
  `docs/business/raw/`) and treats `ak-spec` the same way; it runs its file steps through `ak-init-apply`, and
  step 5 points out the doctor's auto-compact, idle compaction and squash merge lines instead of re-checking
  them. The `stack.md` template's `## Verification` asks for one command per line, and `## UI library` also
  asks for the design-token file.
- `/aside` has no `model:` line: switching model mid-task re-reads the whole context without the cache.
- `ak-doctor`: `jq >= 1.6` (was: jq present; the hooks read large texts with `--rawfile`); without jq, one
  "other checks" line replaces the per-check list; tmux, the lead inside tmux and the agent-teams setting are
  asked for only when a team has a teammate seat (it names the teams); the Orca check runs `orca-ide` (bare
  `orca` is the GNOME screen reader), turns on for a team-level `iUseOrca: true` and a local top-level `false`
  vetoes it, in `ak-resolve-team`'s order.
- `ak-doctor` companions: an entry from the project's config shows as unvetted even when it sets `vetted`
  (only the kit list vouches); an `update available` line always says to vet first (the new version may be
  past the vetted ref); a companion whose marketplace lists no version reads `installed (version not
  checked ...)`.
- License is now MIT (`"license": "MIT"` in the manifest).
- Renamed company references to II-Tech Digital (owner, homepage and repository URLs).
- Description (`plugin.json`, marketplace entry, SPEC §2.1 sample) now lists `aside`, `ak-init` and `kit-doctor`.
- README: the `ak-doctor` paragraph no longer lists the checks (the list had drifted).
- `_lib.sh` synced: the `AK_DEV_FALLBACK` comment names its place after `origin/HEAD`.
- `ak-doctor` prints the `auto-compact off` and `idle compaction off` lines only when the context-limit hook is on (`context.warnTokens` or `context.stopTokens` set), and the warn says why: the context-limit handoff saves work before the limit, and compaction would summarise first. A project without the hook gets no line (it was a warn on every machine).
- `ak-doctor` checks `.agent-kit/config.json` keys for every project, ak-team or not: the known keys, top-level and nested (`git.forge`, `git.forgeHost`, `qualityGates.*`, ...), live in ak-discipline's `data/config-keys.json` (a newer ak-team adds its own top-level keys on top). One warn per unknown key, with the closest known one: `unknown key protectedBranch (did you mean protectedBranches?)`. It was a warn that nothing was checked whenever ak-team was off.
- `clarify-first`: two hard-won rules — every user decision goes through the host's question dialog
  (`AskUserQuestion`) instead of living only in prose, and a counter-question or sarcastic quip in
  the user's answer decides nothing (answer it, re-ask; never dispatch work from it). Matching
  anti-pattern row added.
- `clarify-first`: in a team run the lead now holds all agents' questions until every dispatched
  agent has reported, sends ONE merged de-duplicated batch, and sends nothing else to the user
  until the answers arrive (user decision 2026-11-16, overturning the 2026-10-27 "as they come"
  cadence for team runs; solo work still posts blocks as they surface). Agents keep working on
  independent parts after sending questions to the lead — confirmed unchanged.
- Manifest metadata: license, homepage, repository, keywords.

### Fixed

- `/ak-init` step 3 quotes the bundle list (`--bundles "<csv>"`): "empty for none" read as a bare `--bundles`, which
  `ak-init-apply` refuses with a usage error, so an ak-core-only setup skipped its file steps.
- `/kit-issue` names the GitLab masks of `ak-kit-update facts` (`<group>/<project>`, `<forge-host>`) next to `<owner>/<repo>`.
- `hooks/_lib.sh` (shared copy): `ak_bash_src` keeps a heredoc body fed to a shell with options
  (`bash -eu <<EOF`) or piped into one (`cat <<EOF | sh`); ak-guard scans it. No change in this plugin's behavior.
- `/ak-status` no longer calls a branch with no commits of its own "merged" (and points to `/sync`) while
  `ak-git-sync` keeps it as fresh: `ak-state status` rows carry `fresh` (sync's rule), with `merged` false there.
- `/ak-status` shows a GitLab MR as `!n`, not `#n`: `ak-state status` gives each `pr` a `ref` (`#n` or `!n`, from
  `ak-forge which`).
- `hooks/_lib.sh` (shared copy): under Git Bash (`OSTYPE` msys/cygwin) `jq` is `command jq -b`, so a native
  jq.exe writes no CRLF; before, every `$(jq -r …)` value ended in `\r` there (config keys, branch names).
- `ak-doctor`, `ak-init-apply`, `_kit-common.sh` and the vet scan pass jq `-b` under Git Bash too, and
  `ak-doctor` reports `jq >= 1.6` missing there when the jq rejects `-b` (an MSYS2-built 1.6).
- `ak-doctor` warns `python3 present` when `python3` does not run (`/reflect` and `/context-audit` need it;
  Windows' Microsoft Store alias runs nothing), with the install line per OS; it is one of the `--tools` lines.
- `ak-doctor --json` stays valid JSON when a detail holds a control character other than tab, CR or LF (an ESC in a `stack.md` path): it is written as `\u00XX`, so `/kit-update` no longer reports "ak-doctor --json printed no JSON array".
- `ak-state save` refreshes an existing state file through a temp file of its own (was a fixed `<name>.md.tmp`), so two sessions saving the same work at once never write into one file, and a failed update leaves no temp file.
- `ak-init-apply` keeps `.claude/settings.json`'s file mode: a merge left it 0600 (the temp file's mode), unreadable to other users of the checkout.
- `/reflect deep` lists the right sessions: a file carrying another session's `teamName` is a teammate, never a
  session, with its lead found across every covered folder (the file with that id, else the one whose tool
  results name the team) and orphans counted (`orphan teammates: n`); single-session `/reflect` finds the same
  teammates. Folders matched by prefix are confirmed by each session's first `cwd`, so an absolute shared
  `worktrees.root`, `.claude/worktrees.old` or a sibling `<repo>-wt-x` no longer bring in other repositories'
  sessions; a root with a trailing `/`, `./` or `..`, a path over 200 characters (hashed folder name), an emoji
  path and glob characters in `CLAUDE_CONFIG_DIR` no longer lose sessions; a moved repository's copies are listed
  once, the current checkout's first; `reflect.extraSessionPaths` entries are normalised, cover their worktree
  folders and are read from `config.local.json` only (user decision); probe sessions (at most one human
  message) are left out and counted (`probes skipped: n`, user decision); a session is live while its lead, a
  teammate or a subagent wrote in the last 30 minutes. Sessions started in a subfolder of the checkout are
  listed; old-layout `agent-*.jsonl` sidechains never are; two leads sharing an 8-character id give the teammate
  to the one carrying its team; files with no timestamps are counted (`no timestamps: n`). The listing builds
  one extract at a time and loads each teammate only for its summary (peak memory on a 3.8 GB project: 2.9 GB
  before, 0.3 GB now).
- `/reflect deep` counts settle: a deep run's cut applies to teammate and subagent records too and is strict
  (new `--after`); `--insights-status` passes once `/insights` ran after the newest listed session ended, names
  the unseen ids, counts an empty facet as unseen and a session whose session-meta `transcript_mtime` predates
  its end as stale (`stale: n`, never passing), and builds no extract; the skill checks `/insights` after the selection is chosen, writes the
  state right after the report (only sessions whose reader replied count as read), finds it from any worktree
  (a relative `--state` is the primary checkout's; the summary prints `primary:`), and counts "seen in" and
  "came back" only for sessions new to a finding (a declined one only after its decline date). The reader brief
  names the model, the rules files, how to cite a kit plugin, one evidence line per session, Keep and Out of
  scope lines and deduplicated FRICTION; the summary field is `extract chars`.
- The extractor no longer crashes on a malformed transcript (a non-object line, an integer timestamp, a string
  `message` or content block, `attachment: null`, mixed naive and zoned times), on config values of the wrong
  type, or on a state file whose `read` is no object; `--since yesterday` and `--last 0` are usage errors.
  `--facets` with only unknown or empty facet values appends nothing, a facet nested past the parser's limit is
  skipped, and `--facets` with `--project` is a usage error. The skill re-lists with the chosen selection
  after the answer to bare `deep`, checks a `reported` kit issue with `gh issue view` (closed: `applied` with its
  closing commit) and names the skipped counts in the cost reply.
- `hooks/_lib.sh` (shared copy): `ak_listeners` returns 1 on Linux when `ss` is missing, so "cannot tell" no longer reads as "nothing listening".
- `clarify-first` loads when told "don't ask, make reasonable assumptions": each block is still written, its
  default taken, recorded and named in the reply, never a silent pick. Its contradiction template no longer
  applies its recommendation when unanswered: it waits for "all rec" / "decide yourself".
- `vet-external-agent-content` loads when the user trusts the author or says no review is needed. Its scans use
  `rg --hidden --no-ignore -g '!.git'`, so they see `.claude/`, `.mcp.json` and `.github/`; scan 4 matches
  `\bsystem:` (no more "ecosystem:").
- `reflect`'s extractor flags `--force` and `--no-verify` (the `\b` before `-` never matched), masks the key
  shapes of `AK_SECRET_RE` (GitHub, Anthropic, OpenAI, AWS, Slack, Google, Supabase, PEM, a lowercase `bearer`
  and `api_key=`, `token=`, `secret=` and `password=` assignments), and takes a `--since` time without a zone
  (local time) instead of crashing. `reflect` names the memory directory Claude Code actually loads (the primary
  checkout's project folder), not the worktree's own.
- `ak-doctor` config keys: an invalid `.agent-kit/config.json` is `missing` also without ak-team (until it is
  fixed every hook reads no config); an empty or `null` `config.local.json` is valid; the unknown-key line says
  the team resolver warns (it no longer rejects them).
- `ak-doctor`'s kit-reachability check keeps the user's own SSH command (`GIT_SSH_COMMAND`, then
  `core.sshCommand`) and appends `-o BatchMode=yes` instead of replacing it; it also sets `GCM_INTERACTIVE=never`.
- `ak-doctor`'s committed-marketplace fix says the marketplace is registered per user, never committed (it said
  "commit only enabledPlugins lines"); its shadowed-components fix says to port any local edit upstream first
  (SPEC §3.8), then delete the local copy.
- `ak-doctor`, `reflect` and its `extract-session.py` honour `CLAUDE_CONFIG_DIR`: with a second profile they
  read the plugin install rows, user settings, user skills and transcripts from it, not `~/.claude`. The
  companion version is read from the user-scope row, and skill companion install lines create
  `~/.claude/skills` first.
- `/ak-init` creates and edits `.agent-kit/config.json` with the Write and Edit tools, never a shell heredoc or `jq … && mv`: with `HOOK_CONFIG_PROTECTION_STRICT=on` the shell write asked, which blocked a headless run.
- `/ak-init` on a repository without an `origin` prints `forge: none yet (no origin remote …)` instead of `forge: github (github.com)`.
- `ak-doctor`'s shadowed-components fix and the `vet-external-agent-content` skill no longer cite the kit's internal spec, which the public kit does not ship.
- `vet-external-agent-content` scan 3: added word boundaries to the remote-shell tool patterns
  so "async"/"sync" no longer match.
- `ak-doctor`: the "marketplace not registered" hint now prints the setup.md registration
  command, `claude plugin marketplace add II-Tech-Ivan-Ivanov/agent-kit` (corrected slug, no
  `#production` ref).


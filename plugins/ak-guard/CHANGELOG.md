# Changelog

## 0.3.0 (2026-12-09)

### Removed

- The Windows-only paths of the hooks, the bins and the shared `src/lib.ts`: the drive-letter conversion before file
  access, the PATHEXT lookup, the `.cmd` start through `cmd.exe`, the Git Bash search and the netstat/PowerShell
  process source (`AK_PROC_SOURCE=win`). Linux and macOS behave as before.

### Deprecated

- `HOOK_CAREFUL`, `HOOK_CAREFUL_STRICT`, `HOOK_CONFIG_PROTECTION`, `HOOK_CONFIG_PROTECTION_STRICT`, `HOOK_SENSITIVE_FILES_STRICT`: use `hooks.destructiveCommands`, `hooks.attribution`, `hooks.protectedConfigs`, `hooks.sensitiveFiles`; still read until the next release.
- The `/config` options `hook_careful`, `hook_careful_strict`, `hook_dev_servers`, `hook_config_protection`, `hook_config_protection_strict`, `hook_sensitive_files_strict`, `hook_secret_notice`: deprecated: still read until the next release.
- `protectedBranches`, `branchStrategy`: use `git.branches.protected`, `.development`, `.production`; still read until the next release.

### Behavior

- `block-sensitive-files` denies Bash writes to `.env*` (not a template) and under the plugin cache by default, with
  the Edit/Write text: `>`, `>>`, `tee`, every file `sed -i` edits and the file `cp`/`mv`/`install` writes, in every
  command of a line and in the code it hands a shell. Lifted only by `guardrails.allowSensitiveFiles: true` (the
  `.env*` deny) or `godMode`. Bash reads of secret files stay strict-only.
- `careful-destructive-commands` asks by default before infrastructure deletes: `kubectl delete`, `helm
  uninstall`/`delete`, `docker volume rm`/`prune`, `docker compose down -v` (also `docker-compose`), `terraform`/`tofu`/`pulumi
  destroy`, `aws s3 rm --recursive`, `aws s3 rb --force`, `aws … delete-*`/`terminate-*`, `gcloud … delete`, `gcloud
  storage rm -r`, `gsutil rm -r`, `az … delete`/`delete-batch`, `systemctl stop`, `launchctl bootout`/`unload`, `brew
  services stop`. One line gets one ask naming each command (never an option value), a sentence per kind with a
  read-only safer form, joined with the line's other careful asks and `guardrails.destructiveCommands` entries; a
  listed entry the built-in set covers is named once. `kubectl delete` with a last `--dry-run` that is bare,
  `=server` or `=client` passes, and so does `pulumi destroy --preview-only`. Off with `hooks.destructiveCommands: "off"`. `"strict"` now adds only the hook-skip
  and publish asks.
- Both tightenings are on from this release, without an opt-in stage first: the kit has no outside users yet.
- The shared command reader now reads writers behind wrappers with options (`sudo -u x`, `sudo -Eu x`, `sudo --user x`,
  `doas`, `runuser -u`, `env -i`, `command -p`, `timeout`, `nice`, `xargs`, `stdbuf`), every file `sed -i` edits, copies
  into a directory (`-t`, a target ending in `/`, `.` or an existing directory), `{a,b}` braces, a glob target by the
  `.env` names it matches (`cp ../main/.env* .`), writer names in any letter case, and the strings `su -c`,
  `runuser -c`, `script -c`, `flock -c` and `watch` run. Every Bash guard gets them: `block-commit-on-main` denies
  `su -c 'git commit'` on a protected branch, and `config-protection` asks on `cp … .agent-kit/` (it writes the kit
  config).
- `guardrails.allowSensitiveFiles` lifts the denies only for files inside the project that sets it, never `~/.ssh`,
  `~/.aws` or another project's files; a `true` is named at session start.
- The deny of a fail-closed check that cannot read the call ends `(ak-guard: <check>; only godMode turns it off)`; the
  error stays on stderr.
- Hook switches are `hooks.*` keys of `.agent-kit/config.json` (team) or `config.local.json` (you): `destructiveCommands`, `attribution`, `devServers`, `protectedConfigs`, `sensitiveFiles`, `secretNotice`, each `"off"`, `"on"` or `"strict"`; `HOOK_<NAME>` in the environment overrides one. An invalid value falls to the next lower layer.
- Attribution and merge-message denies are their own switch, `hooks.attribution` (off by default, as before), and run with `hooks.destructiveCommands` off.
- `config-protection` asks, at every `hooks.protectedConfigs` value (only godMode skips it): an edit of the kit config that turns `godMode` or `guardrails.allowSensitiveFiles` on, lowers a `hooks.*` switch, hides the project's config with a nested or worktree file, or nests deeper than 64 levels; a shell command that writes, removes, renames or git-restores the kit config, or runs `ak-switch` to lower a switch; a settings `env` edit that lowers a kit `HOOK_*`, or a shell write of a settings file that names its `env` block or a kit switch, or that holds a kit `HOOK_*`. `"off"` turns off only the `guardrails.protectedConfigs` and strict asks. Turning godMode on now asks even with config protection off.
- `hooks.protectedConfigs: "strict"` judges direction: it asks on a lost `git.branches` or guard entry, a growing `qualityGates.skipChecksWhenOnly` or `guardrails.devServers.ignoredListeners`, or `release.requirePassingChecks` turning false; an unchanged effective value passes.
- `block-commit-on-main` protects `main`, `master` and `develop` while `.agent-kit/config.json` is present but unreadable, and names the file.
- `AK_UNATTENDED=on` turns these new asks into denies too.
- A `__proto__` key in a kit config file no longer turns godMode on.
- Reasons end with the key that turns the check off (`hooks.<name>: "off" to disable`; `only godMode turns it off` where no switch does).
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level (a `.git` git reads as a repository; another user's `.git` in a folder anyone may write does not count); outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.
- A kit default now applies when the project sets nothing (`hooks.*` at today's values, `release.requirePassingChecks: true`, the built-in skip list, `worktrees.root`); a project with no config decides as before.
- `block-sensitive-files`, `config-protection` and `confirm-prod-database` are TypeScript too (`src/hooks/<name>.ts`, run through `hooks/main.mjs` in exec form; their `.sh` files are gone), with the same decisions and messages. `confirm-prod-database` no longer needs `perl`.

### Changed

- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- README: agent-kit supports Linux and macOS.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- Payload paths are normalised before guard patterns match, every hook pins `"shell": "bash"`, and the deny guards
  (`block-sensitive-files.sh`, `block-commit-on-main.sh`) set `"onFailure": "block"` so a missing bash fails closed
  instead of silently allowing everything.
- `src/lib.ts` synced: `pathChecklists()`.

### Added

- `hooks.unattendedMerge` (default `"off"`): `"on"` with `AK_UNATTENDED=on` makes `block-commit-on-main` deny merging a PR or MR (`gh pr merge`, `glab mr merge`/`accept`, `ak-forge pr merge`, a `pulls/<n>/merge` or `merge_requests/<n>/merge` API path), so an unattended run leaves its PR open.
- `config-protection` asks when an edit lowers the new `hooks.weakenedTests` switch (to `"off"`, or `"strict"` to `"on"`), as for every `hooks.*` value.
- `guardrails.allowSensitiveFiles: true` lets agents read and edit secret files (`.env*`); never the plugin cache.
- `config-notice` (SessionStart): once per session, one line each for old config names in use, godMode on, a broken kit config file and a `.agent-kit/` above the repository.
- `godMode` config key: `"godMode": true` in `.agent-kit/config.json` or `config.local.json` skips every ak-guard
  hook that denies or asks (`block-commit-on-main`, `block-sensitive-files`, `careful-destructive-commands`,
  `config-protection`, `confirm-prod-database`); the secret notice keeps running. `config-protection` asks, strict or
  not, before an edit turns `godMode` on or a shell command that names it writes the kit config.

### Fixed

- `src/shell.ts` `readlinkF()` drops its Windows-only path conversion (Linux and macOS only); the `block-commit-on-main` header says
  `fails: closed`, as the hook does.
- `careful-destructive-commands` no longer reads the `truncate` command (`truncate -s 0 app.log`) as SQL `TRUNCATE`.
- `src/lib.ts` synced: a new `items()` export (jq's `.[]?`).
- `block-sensitive-files.sh` matches secret file names in any letter case: on macOS file systems a
  write to `.ENV` is a write to `.env`, which passed before (strict reads too, `Server.PEM`).

## 0.2.0 (2026-12-02)

### Behavior

- Every Bash guard reads a command once, through the shell tokenizer (`src/shell.ts` `read()`: each simple command
  with its dir and words, the code it hands a shell 3 levels deep); the old line readers, the count reconciliation
  between readers and the tokenizer-throw fallbacks are gone. What is not literal text asks, or denies in the two
  fail-closed hooks: code nested deeper than 3 shells or 8 substitutions asks instead of being read flattened, and a
  command word with an expansion left (`$GIT commit`) counts as git in `block-commit-on-main`. A `'$VAR'` in single
  quotes is literal text.
- No longer read (a seatbelt for honest mistakes, not a sandbox): heredocs on another fd (`exec 3<<EOF … bash <&3`),
  Unicode spaces and a lone `\r` as word breaks (CRLF line ends still read),
  `-c core.worktree`/`--config-env`/`GIT_CONFIG_*` in the own-scope check, `node -e` payloads, and stops behind
  `doas`, `command`, `exec`, `builtin`, `time`, `setsid`, `watch` and the like.
- `careful-destructive-commands` has one stop rule: `kill` passes only when every target is a literal PID this session
  started, a `%job` or `$!`; a process group (also `-$!`), `0` and `-1` ask. `pkill`/`killall` pass only with a
  literal pattern (a signal and `-f`/`-x`/`-i` options) whose every `pgrep` match is this session's; any other option
  asks. Wrappers read: `sudo`, `env`, `timeout`, `nohup`, `nice`, `find -exec`; `xargs` and `parallel` ask. A plain
  `NAME=value` earlier on the line still fills a `$NAME` in (not one behind a test or `||` once that chain ends, in a
  subshell or unset).
- `block-commit-on-main` and `block-sensitive-files` deny when their check throws (`runCheck()`, the checks marked
  `closed`), as they block when `node` cannot start.
- `careful-destructive-commands` asks before `git checkout -f`/`--force` and `git switch --discard-changes`/`-f`
  (they drop uncommitted changes) outside the agent's own worktree, where they pass as `checkout .` does, and before
  `git stash clear` everywhere (all worktrees of a repository share one stash list). A tightening, made the default
  at once by the owner's decision rather than shipped first behind `HOOK_CAREFUL_STRICT`: the kit has no users yet.
- `careful-destructive-commands`: a worktree on a `branchStrategy` branch (`development`/`production`) is no longer
  the agent's own scope, as `protectedBranches` ones are not: a recursive `rm` or a working-tree reset there asks.
  The own-scope check reads the protected set as `block-commit-on-main` and the force-push pass do (none set:
  `main`, `master`, `develop`).

### Changed

- README: a strict rule becomes the default in a later release announced in the CHANGELOG, not only in a major one.
- README: `block-commit-on-main` names its two deny messages (commit; push, merge and the rest) and denies only `git commit` on a detached HEAD or outside a repository; the SQL ask names `DROP TABLE`/`DATABASE`/`SCHEMA` and `TRUNCATE`; `killall` reads only a signal; the threat-model row on hung post-edit gates matches the 60 s hook timeout.
- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- Every ask or deny reason ends with the check that gave it and the switch that turns it off, e.g.
  `(ak-guard: careful-destructive-commands; HOOK_CAREFUL=off to disable)`, or `no off switch` where there is none
  (one suffix in `src/hooks/main.ts`). The `config-protection` reason drops its own switch sentence.
- `careful-destructive-commands`: a force push (`--force`, `-f`, a `+refspec`) to the agent's own branch passes,
  anywhere: every branch it writes must be a literal branch outside `protectedBranches` and `branchStrategy` (none
  set: `main`, `master`, `develop` and the remote's default branch), e.g. `git push --force origin
  HEAD:refs/heads/ci-probe/x`. `--mirror`, `--all`/`--branches`, `--tags`, a tag, a `*` refspec, an unresolved
  destination and a protected one still ask; `block-commit-on-main`
  still denies a push to a protected branch. Both read the destinations through one `pushDests()` in `src/shell.ts`.
- `block-sensitive-files` lets any regular file directly in `<config>/plugins/` through (`installed_plugins.json`, `known_marketplaces.json`, their backups): they are Claude Code's own registry, not plugin copies. `cache/`, `marketplaces/` (also when the write names the folder itself, or before it exists), every other existing folder in `plugins/` and everything below any folder there stay denied; creating a new empty folder there passes.
- The shell reader (tokenizer, heredocs, payloads, paths) moved from the shared `src/lib.ts` to `src/shell.ts`: only ak-guard reads shell commands.
- Hook tests: the Bash cases of `block-commit-on-main`, `block-sensitive-files`, `config-protection` and
  `careful-destructive-commands` also run the input sweeps (`"sweep": true`: a harmless rewrite of the command must
  keep the decision); most ran none before. A case where a rewrite changes the command, or where the hook passes
  only the bare form, is `"sweep": false` with the reason in its description. Behaviour unchanged.

### Added

- `AK_UNATTENDED=on` (a settings `env` value, or the shell env of a headless run): every ask the guards raise denies
  instead, with the same reason and one line to use the safer form or stop, for runs nobody watches. Unset, nothing
  changes.

### Fixed

- `src/lib.ts` synced: on Windows `which()` tries PATHEXT extensions before the bare name (see ak-git); a new `items()` export (jq's `.[]?`).
- README: symlink targets are resolved in Node; the line saying they need `readlink -f` (checked by `ak-doctor`) was stale.
- `block-commit-on-main`: a denied `git pull` or `git merge` on a protected branch named only the PR route; it now adds
  that `git pull --ff-only` passes, the way to catch the branch up with its remote.
- `block-sensitive-files`: an edit to a `.env` template other than `.env.example` (`.env.sample`, `.env.template`,
  `.env.dist`, `.env.local.example`) was denied, and in strict mode so was reading it; templates hold names, not
  secrets, and now pass.
- `careful-destructive-commands`: `rm -rf node_modules && npm ci` asked; a line's recursive `rm` passes when its every
  recursive `rm` names only relative build artifacts at or below the session dir, not only a lone `rm`; the rest of
  the line still meets every other check (`rm -rf dist && git clean -fdx` asks). `.next`, `.svelte-kit`,
  `.nyc_output`, `.parcel-cache`, `target`, `__pycache__`, `.pytest_cache`, `.mypy_cache` and `.ruff_cache` count as
  build artifacts.
- `block-sensitive-files` (strict): the pattern or program of `grep`, `egrep`, `fgrep`, `rg`, `awk`, `sed` and `jq`
  is no longer read as a file (`jq '.env' settings.json`, `grep -rn -A 3 ".env" src` were denied); their options and
  option values are skipped, and with `-e`/`-f` (or the long forms) every operand is a file.
- `careful-destructive-commands`, stopping a process: `kill -9 -1`, `kill -INT -1` and `kill -s KILL -1` (every
  process the user may signal) passed, `-1` read as an option. After the signal `-N` is now process group N: `-1`
  asks, another group passes only when its leader is the session's (`-$!` too). A quoted `pkill`/`killall` pattern
  (`'a(b)'`, `"x y"`, `'sleep 3$'`: a `$` in single quotes is an anchor) goes to `pgrep` as bash passes it instead
  of asking as computed; a `$VAR` is filled in only from a plain `VAR=value` joined to the stop by `;` or a newline
  alone: one set in a subshell, behind `&&`/`||`, in an if or loop body, or unset asks as computed (the line reading
  filled `(P=1); pkill -f "x$P"` in as `x1` and passed), and an empty pattern asks. pkill's options and their values
  go to `pgrep` unchanged but the signal: `pkill -U 501`, `-G staff` and `-F <pidfile>` read the value as the
  pattern and passed; `-g 0`/`-s 0` and options `pgrep` rejects ask. A stop behind a wrapper is read: `timeout 5 kill
  <pid>`, `nice -n 1`, `sudo -u root`, `sudo -E`, `doas`, `env -i`, `command -p`, `exec -a x`, `time -p`, `builtin`,
  `setsid`, `watch -n 1`, `find -exec kill … \;` passed; `kill -9 -01` is `-1`. Own scope: `git -c core.worktree=<dir>`
  (also `--config-env`, `GIT_CONFIG_*`) moved the work tree out of the agent's worktree and `reset --hard` passed. The
  rule reads each command's words from the shell tokenizer: redirections (`2>/dev/null`) are no `kill` targets
  (`>` asked as "not a PID"). Only the payload of `sh -c`,
  `eval` or `node -e` itself is read for a kill, `rm` or `git` inside it: a later quote's closing mark (`bash -c 'x';
  echo "done"; kill %1`) asked, and cost the own-worktree pass of an `rm -r`. On macOS a target whose environment
  `ps -E` hides (`/bin/sleep`) is judged by its nearest parent whose environment shows (`ownPid()` in `src/lib.ts`);
  an orphan (parent 1) still asks.
- `config-protection` (strict), `ln` rule: a redirection (`ln -s a b 2>/dev/null`) is no `ln` operand and
  `/dev/null` no write, so a link with no other write passes; an operand it cannot resolve (`"$X"`) asks as "an
  unresolved path" instead of naming the project root.
- `block-commit-on-main.sh`: `NAME=value cd <dir> && git commit` now checks the repository `cd` enters; the assignment prefix hid the `cd`, so a commit on a protected branch there passed.
- `careful-destructive-commands` and `block-commit-on-main` read a heredoc as code whenever its line names a shell
  (`sh`, `bash`, `zsh`, `dash`, `ksh`, any path or `.exe`, or `eval`) anywhere: after `env`, `sudo`, `command`,
  `exec`, `NAME=value` (also quoted), options (`-o pipefail`, `--norc`, `-s --`), redirections (`>log`, `2>&1`,
  `0<<`), inside `if … then` or `{ … }`, and piped (`| sudo bash`, `| /bin/sh`, `| env sh`), with spaces or tabs. Only
  `bash <<EOF`-like lines counted before, so an `rm -rf` (careful) or a `git commit` on a protected branch
  (`block-commit-on-main`, which fails closed) in such a body passed. A here-string (`<<<`) no longer opens a
  heredoc, which hid the lines after it; `bash <<< '…'` is scanned as code, by `block-commit-on-main` too, like a
  `bash -c` payload (`bashSrc()`, `SHELL_WORD`, `WRAPPED_RE` and `shellPayloads()` in `src/lib.ts`).
- `careful-destructive-commands` git checks read a word as git does: quoted with no space (`git checkout -- "."`,
  `git reset "--hard"`, `git push origin '+main'`, `git 'filter-repo'`), `$'.'`, `\.`, and ended by a shell operator
  or quote (`(git push -f)`, `git restore .;`, `bash -c 'git checkout -- .'`, `eval '…'`). A checkout or restore of
  every path also counts after options or `--` (`git checkout -f -- .`, `git restore -- .`, `--staged --worktree .`)
  and for `./`, `:/` and `*`; `git restore --staged .` (unstage only) still passes. Each of these passed.
- `careful-destructive-commands` (strict) denies a `--trailer` attribution however git takes it: tabs around it,
  an abbreviation (`--trai=Co-authored-by=A`, `--trail …`) and quotes in the key (`--trailer="Co-authored-by"=A`).
- All four guards end a heredoc at its whole tag word, quotes removed (`<<EOF-1`, `<<EOF.txt`, `<<"E"OF`, `<<E"OF"`):
  the tag was cut at the first `-`, `.` or quote, the body never closed and every line after it was hidden, so a
  `git commit` on a protected branch (`block-commit-on-main`) or an `rm -rf` after such a heredoc passed. A body that
  never closes is now scanned as code.
- A shell named only in the heredoc line's quoted text or `#` comment no longer makes the body code: `gh pr create
  --title "fix: bash …" --body "$(cat <<'EOF' …)"` passed before this change set and passes again. `fish`, `pwsh`/
  `powershell`, `at`, `batch` and `source`/`.` of `/dev/stdin` count as shells.
- `careful-destructive-commands` joins backslash-newline continuations before scanning (`rm \⏎ -rf x`,
  `git push \⏎ --force` passed), and a `<` or `>` glued to a git word ends it (`git checkout -- .>/dev/null`,
  `git push -f>/dev/null` passed). Strict: a `--trailer` value's backslashes are removed as the shell does
  (`--trailer Co-authored-by\:A` passed).
- `careful-destructive-commands` stays linear on a long line: each git check runs once per simple command from its
  first git word, and checkout/restore and the (strict) hook-skip flags are read word by word. A padded command
  (`git -c "a=b" ` repeated 20 000 times, then `clean -fd`) ran past Claude Code's hook timeout, which fails open, so
  the ask never came (strict: 8000 repeats of `git commit a ` already took over 20 s); now each takes under 0.3 s.
- All four guards read the command with a shell tokenizer (`shellParse()`, `shellCode()`, `shellCommands()` in
  `src/lib.ts`), and `careful-destructive-commands` runs its git and recursive-`rm` checks on its words. Each passed
  before: a git command after 16 words holding `git` (`env A0=legit … git push --force`; and `legit push -f` asked); a
  `\⏎` inside a quoted-tag heredoc body joined away its tag line; an escaped quote (`tee <<'EOF' \" | bash -s \"`) or
  a quoted or split shell name (`"bash" <<EOF`, `| b''ash`, `| ba\sh`, `| "/bin/sh"`, `"bash" <<< …`, `'sh' -c …`) hid a
  body or payload fed to a shell, in `block-commit-on-main` too; a `<<` in quotes, a comment or `$((1<<X))` opened a
  heredoc that hid the lines after it; a quoted or escaped tag with a blank (`<<"EOF X"`, `<<EOF\ X`) was cut at the
  blank. Only a line equal to the tag ends a body (`  EOF` does not, as in bash; ending there let a later heredoc hide
  an `rm`), and a redirect target (`> jobs/batch`, `> out/at`) is no shell. Text piped into a shell (`echo '…' | bash`)
  is scanned; `block-commit-on-main` reads `eval`'s words and no longer takes a redirection for a refspec (`git push
  -f>/dev/null` on a protected branch passed).
- The tokenizer never drops code: a payload nested past 8 levels (`bash -c` or `eval` nine or ten deep) and text
  nested past 32 (`"$(` × 33) are read once more with nesting and quotes blanked; `((…))` words are read as commands;
  `\r` and other Unicode spaces split words (`git push -f\r`, `rm` + no-break spaces), as the scans before it read
  them. A command word that is only an unresolved expansion (`$SHELL`, `"$BASH"`, `${SHELL:-sh}`, `$0`, `$S`) counts
  as a shell, and a heredoc on another fd read into a shell (`exec 3<<EOF … bash <&3`) as code. `git push --mirror`
  asks like a force push. A plain `sh -c` payload's quoted text is text again (`bash -c 'git commit -m "fix: rm -rf
  docs"'` asked); words are re-read as code only for code the hook cannot follow (`cmd /c`, PowerShell, a payload
  with an expansion).
- Failing safe at the edges of that reading: the flattened deep read reads heredoc bodies as commands (a heredoc fed
  to a shell nine `bash -c` or 33 `"$(` deep); a heredoc tag holding a `\r` (not before the newline) or another
  Unicode space never closes, its body stays code; a heredoc on another fd (`exec 3<<EOF`, `exec {fd}<<EOF`) is code
  once any command runs code (`bash /dev/fd/4`, `source /dev/fd/3`, `{ bash; } <&3`); a command word holding any
  unresolved expansion (`` `which bash` ``, `${X}sh`, `/bin/$S`, `"$(command -v bash)"`) counts as a shell; a `kill`
  the line reading misses (`x="$(kill 1)"`) asks as unresolved.
- `block-commit-on-main` also checks the git commands the tokenizer reads that its line reading missed (`echo
  $'\''; git commit`, `$SHELL -c 'git commit …'`), and steps over `function NAME`, `coproc`, `builtin` and `xargs`
  with its options (`skipWrappers()`). If the tokenizer throws, `bashSrc()` falls back to the line reading it
  replaced, so the fail-closed hooks never allow on a throw.
- `careful-destructive-commands` stays under the hook timeout on many command substitutions: `dataStripped()` moved
  each one with a reread of the whole text, so 100 000 backticks took 9 s (now 0.2 s); past 200 moves the rest split
  the line in place and are still scanned.
- Found by the input sweeps of the hook tests and reviews of them; a `"git` that opens a quoted string
  (`echo "git checkout -- ."`) is no longer read as a git name.

## 0.1.0 (2026-11-30)

### Behavior

- The hook sources' first line names the real launcher (`hooks/main.mjs`), not a `dist/main.js` that does not exist.
- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can.
- `confirm-prod-database`: a `toolPattern` is read as the extended regular expression the README promises again:
  POSIX classes in brackets (`mcp__[[:alnum:]_]+__execute_sql`) match as under the bash hook's `grep -E`; an invalid
  pattern (also an unknown class) still matches nothing.
- `config-protection` on Windows: a `protectedConfigs` glob with a slash (`config/*.json`) matches again; the project
  root (native `C:\proj`) is compared in the same `/c/proj` form as the edited file.
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1; `block-sensitive-files` and `block-commit-on-main` (`"onFailure": "block"`, fail closed as before) block with that line as the reason, the other hooks fail open. Before, the launcher died on a SyntaxError (`node:module` is now imported whole).
- `careful-destructive-commands`: a run of git global options (`git --ab --ab … x`, `git -C -C … x`) no longer
  backtracks exponentially in the git patterns; 30 of them hung the hook past Claude Code's timeout, which failed
  open, so a destructive command after them (`; psql -c 'DROP TABLE users'`) ran without its ask.
- `block-commit-on-main` and `careful-destructive-commands` read git under the other names the shell runs as git:
  any case and a trailing `.exe` (`GIT`, `git.exe`: Windows and macOS file systems ignore case) and a name split by
  quotes (`g''it`, `"git"`, `g"i"t`). They passed before, in the bash hooks too.
- The bash `hooks/_lib.sh` is gone; `src/lib.ts` gains `gitBash()` and `startTime()` (see ak-quality).
- Node.js 24 or later is now required: the secret-notice hook is TypeScript run by Node (`hooks/main.mjs PostToolUse post-bash-secret-notice`, source `src/hooks/post-bash-secret-notice.ts`; the `.sh` is gone), with the same notice. The other guards follow. Its `hooks.json` entry runs `node` directly (exec form, `args`), with no shell, on every OS.
- `block-sensitive-files`, `config-protection` and `confirm-prod-database` are TypeScript too (`src/hooks/<name>.ts`, run through `hooks/main.mjs` in exec form; their `.sh` files are gone), with the same decisions and messages. `confirm-prod-database` no longer needs `perl`; a Windows path in an MCP tool's arguments is no longer doubled by `@tsv` escaping (`C:\x\.env` is matched as `/c/x/.env`, not `/c//x//.env`).
- `block-commit-on-main` and `careful-destructive-commands` are TypeScript too (`src/hooks/<name>.ts`, run through `hooks/main.mjs` in exec form; their `.sh` files are gone), with the same decisions and messages. One difference: the build-artifact pass of a lone `rm -rf <targets>` no longer glob-expands its targets in the hook's folder, so `rm -rf *` asks even where `*` names only build folders.

### Known limits

- On Windows the own-scope pass of `careful-destructive-commands` does not resolve yet: a recursive `rm` or a
  working-tree reset inside the agent's own worktree or temp dir asks there, as outside it (errs on the safe side).

### Changed

- Protected branches change only through a PR/MR, in every mode (not only strict): `block-commit-on-main.sh`
  now also denies a `git push` whose destination is protected (`<src>:<b>`, `+refspec`, `refs/heads/<b>`, the
  name, `HEAD` while on it, `--delete`/`:<b>`, a bare push whose `@{push}` target or branch is protected,
  `--all`/`--branches`/`--mirror`/`*` while a local branch is), and `git merge`, `pull`, `rebase` (also
  `rebase <upstream> <b>`), `cherry-pick`, `revert` and `am` on a protected branch, with "Protected branch <b>
  changes only through a PR/MR: work on a branch in your own worktree (/commit-pr moves work there)." Passed:
  `merge`/`pull --ff-only`, a fast-forwarding `merge origin/<b>` (ak-git-sync's catch-up), `--abort`/`--quit`,
  `cherry-pick`/`revert -n`, `fetch`, and `gh pr merge`, `glab mr merge`, `ak-forge pr merge`. Protected now
  also counts `branchStrategy.development` and `.production`, for commits too. The hook runs on every Bash
  command (its `if: Bash(git *commit*)` condition is gone) and exits at once when the command names no git.
- Portable idioms, same behaviour on Linux: `confirm-prod-database.sh` finds write verbs after a read keyword
  (`SELECT nextval(…)`, `SELECT … INTO`, now with fixtures) with POSIX word edges instead of `\b`, a GNU grep
  extension; `careful-destructive-commands.sh` reads the leading `cd <dir> &&` record with a real tab, since BSD sed
  takes `\t` as a `t` (on macOS the own-worktree pass after a leading `cd` asked).
- `careful-destructive-commands.sh` drops the `working_files/` and `4-alignment/reviews/` entries from the safe
  `rm -rf` build-artifact list: nothing creates them, and the kit's own `4-alignment/reviews` cleanup uses an
  absolute path the list never applied to.
- The `hook_careful_strict` option now describes all it turns on (title "Careful: strict mode"): the data-wipe and
  publish asks and the attribution and bodyless `gh pr merge` denies, not only skipped git hooks.
- License is now MIT (`"license": "MIT"` in the manifest).
- `post-bash-secret-notice.sh` reads its secret shapes from `AK_SECRET_RE` in `_lib.sh`, the list `ak-doctor` also uses (one source of truth; the shapes are unchanged).
- Renamed company references to II-Tech Digital (owner, homepage and repository URLs).
- `_lib.sh` synced: the `AK_DEV_FALLBACK` comment names its place after `origin/HEAD`.
- `careful-destructive-commands.sh` no longer asks inside the agent's own scope: recursive `rm`,
  `reset --hard`, `checkout .`/`restore .`, `clean -f` and a current-branch `filter-branch` pass in
  a linked worktree (never the primary checkout) whose branch is not protected, and recursive `rm`
  passes in temp dirs (`mktemp` output, Claude Code's `/tmp/claude-<uid>`, a per-user `$TMPDIR`).
  Agents in worktrees ran unattended into these asks, since a hook ask prompts even in
  bypassPermissions mode. Shared git state, remote rewrites, paths outside, unresolved variables,
  `..`/symlinks out and shell `-c`/`eval` wrappers still ask; outside a worktree nothing changed.
- `careful-destructive-commands.sh` lets `rm -rf` of `4-alignment/reviews/` pass without a prompt, next to `working_files/`, matching the renamed `/spec.align` cleanup.
- `config-protection.sh`'s ask names the off switch as the user's (no "Recovery:" hint).
- `block-sensitive-files.sh` no longer denies `*.local.json` edits: users' Claude configuration
  (`.claude/settings.local.json`, `.agent-kit/config.local.json`) stays agent-manageable. `.env*`
  and the plugin cache remain blocked.
- Windows support: payload paths are normalised (`\` → `/`, `C:\` → `/c/`) before guard patterns
  match, every hook pins `"shell": "bash"`, and the deny guards (`block-sensitive-files.sh`,
  `block-commit-on-main.sh`) set `"onFailure": "block"` so a missing Git Bash fails closed instead
  of silently allowing everything.
- `block-sensitive-files.sh` simplified in the shared-helpers dedupe; deny rules unchanged.
- Manifest metadata: license, homepage, repository, keywords.

### Added

- `careful-destructive-commands.sh` strict (`HOOK_CAREFUL_STRICT=on`) covers GitLab: the attribution deny
  also reads `glab mr create` and `update` (`--description`/`-d`, `--description-file`) and `glab mr merge`
  (also `accept`; `--message`/`-m`, `--squash-message`), and it denies `glab mr merge` without
  `--message`/`-m` (glab would write the MR title alone, without the `See merge request` line
  `ak-roadmap` reads), or with `--squash`/`-s` and no `--squash-message` (GitLab would write it from the
  project's template); `--help`/`-h` and `--squash=false` pass. glab's `-m` is `--message` and `-d`
  `--remove-source-branch`, parsed apart from gh's. On both forges the deny now also reads message text
  given through stdin (`< file`, `cat file |`) or `$(cat file)`, covers `gh pr edit`, and sees the call
  when `-R <repo>` sits before the subcommand (`gh pr -R o/r merge`).
- `careful-destructive-commands.sh` strict (`HOOK_CAREFUL_STRICT=on`) denies `git commit` (also
  `--amend`), `git merge`, `gh pr merge` and `gh pr create` when the message (inline `-m`/`--body`/
  `--subject`, a heredoc, or an existing `-F`/`--file`/`--body-file` file) has a line opening with `Co-authored-by:`
  (any case) or `Generated with`, and denies `gh pr merge --squash`/`--merge`
  (`-s`/`-m`) with no `--body`/`--body-file`: GitHub's default squash body can list the commits with
  `Co-authored-by` trailers. Off by default until the next major release.
- `protectedBranches` entries may be globs (`release/*`, `hotfix/*`; `*` and `?` match `/` too, `[...]` is a class): `block-commit-on-main.sh` denies a commit on a matching branch, and the `careful-destructive-commands.sh` own-scope rule treats a matching worktree branch as shared. Both match through `_lib.sh`'s new `ak_branch_match`; an entry without `*`, `?` or `[` is compared exactly, so an exact-name config behaves as before.
- Per-user switches: every hook switch is also a boolean plugin option (`userConfig` in
  `plugin.json`) named after it in lower case (`hook_careful`, `hook_careful_strict`, `hook_dev_servers`,
  `hook_config_protection`, `hook_config_protection_strict`, `hook_sensitive_files_strict`, `hook_secret_notice`), set once for
  every project with `/plugin configure ak-guard@agent-kit`. A `HOOK_*` value in a settings `env` block
  wins over the option; an unset option changes nothing.
- `post-bash-secret-notice.sh`, the first PostToolUse hook in ak-guard: when a Bash command's output
  holds a secret shape (API keys, tokens, JWTs, PEM private-key headers, `password=`-style
  assignments; the set `ak-doctor` uses), it adds context telling the model not to repeat, store or
  commit the value and to tell the user to rotate it. Advise only: it never blocks, never echoes the
  value, stores nothing, and skips lockfile hashes (`sha512-…`, go.sum `h1:…`). `HOOK_SECRET_NOTICE=off`.
- `careful-destructive-commands.sh` strict mode (`HOOK_CAREFUL_STRICT=on`) asks before commands that
  delete data or publish: `docker compose down -v`/`--volumes`, `docker volume rm`/`prune`,
  `kubectl delete`, `npm`/`pnpm`/`yarn publish`.
- `careful-destructive-commands.sh` asks on every command prefix listed in the new optional
  `guardrails.destructiveCommands` (e.g. `terraform destroy`); absent, nothing changes.
- `config-protection.sh` strict mode (`HOOK_CONFIG_PROTECTION_STRICT=on`) hardens `protectedConfigs`:
  globs ignore letter case (`.ESLINTRC.json` is `.eslintrc.json` on macOS and Windows), a dangling
  symlink counts as an existing file (a Write creates its target), and a Bash command that writes an
  existing protected file (`sed -i .eslintrc.json`, `>`, `tee`, `cp`/`mv` target) asks. Without
  strict nothing changes.
- README "Threat model": what the guards defend against and what not, trust boundaries, one row per
  threat with today's posture and residual risk, and when to revisit.
- Opt-in strict mode (`HOOK_<NAME>_STRICT=on`; default in the next major):
  - `block-sensitive-files.sh` (`HOOK_SENSITIVE_FILES_STRICT`) denies reading secret files (`.env*`,
    `*.pem`, `*.key`, SSH private keys, `.netrc`, `.pgpass`, `credentials.json`,
    `client_secret*.json`) through Read or Bash, and Bash writes to `.env*` or the plugin cache.
  - `config-protection.sh` (`HOOK_CONFIG_PROTECTION_STRICT`) asks before an edit changes a `HOOK_*`
    switch in a Claude settings file or loosens the kit's guard config, and before a Bash command
    writes either file.
  - `careful-destructive-commands.sh` (`HOOK_CAREFUL_STRICT`) asks before git hooks are skipped
    (`--no-verify`, `commit -n`, `core.hooksPath`).
- `hooks.json` runs `block-sensitive-files.sh` on Read and Bash and `config-protection.sh` on Bash;
  both pass at once unless their strict switch is on.
- Shared `_lib.sh`: `ak_secret_file`, `ak_abspath`, `ak_bash_src`, `ak_bash_paths` (literal paths a
  Bash command reads or writes).
- Shared `_lib.sh`: `ak_proc_source`, `ak_cwds`, `ak_listeners` (process info via `/proc`/`ss` on
  Linux, `lsof` on macOS, none on Windows). No ak-guard hook uses them yet.
- Added `block-sensitive-files.sh`: denies edits to `.env*` (not `.env.example`), `*.local.json` and the plugin cache under `~/.claude/plugins/`.
- Added `block-commit-on-main.sh`: denies `git commit` on any branch in `protectedBranches`, in detached HEAD, or in an unresolvable `$VAR` directory; unborn branches are recognised.
- Added `careful-destructive-commands.sh`: asks before recursive `rm`, force-push, `reset --hard`, discard-all checkouts, `git clean -f` and destructive SQL; denies the dev-server commands in `guardrails.devServers.commands`.
- Added `config-protection.sh`: asks before editing an existing file matching `guardrails.protectedConfigs`.
- Added `confirm-prod-database.sh`: asks before a matching MCP tool call targets a production ref from `guardrails.productionDatabases`; read-only SQL passes.
- Listing icon.

### Fixed

- `careful-destructive-commands.sh` asks, in every mode, before stopping a process this session did not start:
  `kill` of a literal PID without this session's `CLAUDE_CODE_SESSION_ID` in its environment or of a target it
  cannot resolve (`$VAR`, `$(lsof -t -i:3000)`, `xargs kill`, a `-c` payload), `pkill`/`killall` whose `pgrep`
  match holds such a process, `fuser -k`. A process the session started, `%job`, `$!`, `kill -0` and `kill -l` pass.
- `block-commit-on-main.sh` runs on every Bash call: its `"if": "Bash(git *commit*)"` registration let
  `env git commit`, `command`, `exec`, `time`, `nohup`, `nice`, `timeout 20`, `/usr/bin/git commit` and
  `bash -c 'git commit …'` reach a protected branch unchecked (Claude Code matches `if` on the first word, without
  stripping wrappers). A command with no `git`…`commit` still exits at once (6 processes, ~12 ms, in parallel with the
  other Bash guards). The script now also sees `git commit` behind `nice` (`-n <n>`), `timeout` (options and
  duration), `env` options (`env -C <dir>` denies as unresolved) and inside `sh`/`bash`/`zsh`/`dash`/`ksh` `-c`
  payloads, quoted either way, scanned from the shell's dir (nested up to 3 levels).
- `block-commit-on-main.sh` denies a commit run as an `if`, `elif`, `while` or `until` condition
  (`if git commit -m x; then …`), which passed on a protected branch, and follows a `git checkout`/`git switch`
  earlier in the command: `git checkout main && git commit` on a feature branch denies, and
  `git checkout -b feat/x && git commit` on `main` passes (the commit lands on the new branch).
- `careful-destructive-commands.sh`: a heredoc fed to a shell with options (`bash -eu <<EOF`) or piped into one
  (`cat <<EOF | sh`) is scanned as code, as `bash <<EOF` already was; its `rm -rf` asks. Strict: the
  attribution deny reads `git commit --trailer <key>=<value>` and `--trailer=<key>:<value>`, which wrote a
  co-author trailer unseen.
- `hooks/_lib.sh` (shared copy): under Git Bash (`OSTYPE` msys/cygwin) `jq` is `command jq -b`, so a native
  jq.exe writes no CRLF; before, every `$(jq -r …)` value ended in `\r` there (config keys, branch names).
- `block-sensitive-files.sh` matches secret file names in any letter case: on macOS and Windows file systems a
  write to `.ENV` is a write to `.env`, which passed before (strict reads too, `Server.PEM`).
- `careful-destructive-commands.sh`: a `$(…)` or backtick span is scanned as its own command and the command
  around it keeps its words after it. Strict mode no longer denies
  `gh pr merge 1 --squash --subject "$(gh pr view 1 --json title --jq .title) (#1)" --body-file b` (the merge-pr
  Step 4 shape): the body flag used to land in the subshell's segment. A body flag inside the subshell
  (`--subject "$(echo --body-file x)"`) still denies, and `git push origin "$(git branch --show-current)" --force`
  now asks (it passed).
- `hooks/_lib.sh` (shared copy): `ak_listeners` returns 1 on Linux when `ss` is missing, so "cannot tell" no longer reads as "nothing listening".
- `block-commit-on-main.sh` reads the command with the shared `ak_bash_lines` parser: a quoted path with a space
  (`git -C "/x/my repo" commit`, `cd "/x/my repo" && git commit`) resolves whole, and a `cd` to `$(…)`, `pushd` or
  `popd` makes the target unresolved, which is denied (before, those commits on a protected branch passed).
- `careful-destructive-commands.sh`: the space form `--git-dir <dir>` / `--work-tree <dir>` no longer hides
  `reset --hard` or `clean -f`, and a `$(…)` or backtick span inside double quotes is scanned, since bash runs it
  (``git commit -m "drop the `rm -rf src` step"`` now asks).
- `config-protection.sh` (strict) also asks on hook-switch edits to `settings.json` and `settings.local.json` in
  `$CLAUDE_CONFIG_DIR`.
- README: the threat model row for cloned-repo gate commands matches ak-quality (only the session's repository family
  runs its config), and the shipped docs no longer cite internal plan rows, SPEC sections or constitution articles.
- `config-protection.sh` (strict) and `careful-destructive-commands.sh` no longer ask when an agent writes the config of, or
  deletes, its own throwaway test project in a temp dir. Paths now follow `NAME=value`, `NAME=$(mktemp ...)` and
  `cd <dir>` through the command (`_lib.sh`); a target in Claude Code's temp root, a per-user `$TMPDIR` or a fresh
  `mktemp` dir passes unless it lies in the session's project or the command runs `ln` (config-protection also asks
  when an `ln` operand lies in the project). A cd after a test (`test -d $T && cd $T; …`) counts only inside its
  `&&`-chain. Anything the guard cannot follow asks as before.
- `block-commit-on-main.sh` and every `ak_config` reader: an empty `config.local.json` no longer drops `protectedBranches` and the other guard keys (`_lib.sh`).
- `careful-destructive-commands.sh` and the other Bash scanners: a `<<-` heredoc whose terminator is tab-indented ended nothing, so every line after it was hidden (`_lib.sh`).
- `post-bash-secret-notice.sh` no longer fires on the kit's own docs: a backtick after `token=`/`password=` is not a value (`_lib.sh`).
- `block-commit-on-main.sh` missed commits behind git global options (`git -c k=v commit`, `git --no-pager
  commit`), after `cd <dir>;` or inside `(cd <dir> && …)`, and checked only the last `-C` target of a chain.
  Every commit is now checked in its own target, and `--git-dir`, `--work-tree`, `GIT_DIR=` and
  `GIT_WORK_TREE=` deny as an unresolved target once a branch is protected.
- `block-commit-on-main.sh` denied `git -C $HOME/repo commit` on a feature branch: its own path resolver did not
  expand `$HOME` or Windows paths. It uses the shared `ak_abspath` now.
- `careful-destructive-commands.sh` missed common option orders: `rm -f -r`, `rm --recursive`, `\rm`, `/bin/rm`,
  `git reset -q --hard`, `git push -uf` and `+<ref>`, `git clean --force`, `git checkout HEAD -- .`. Each asks now.
- `careful-destructive-commands.sh` scanned quoted SQL only for `psql`; `mysql`, `mariadb`, `sqlite3`, `sqlcmd`,
  `duckdb` and `clickhouse-client` arguments are code too, so `mysql -e "DROP TABLE x"` asks.
- `confirm-prod-database.sh` let a write through when an `E''` escape string or a `$$` dollar quote hid it from
  the string-literal stripper (`select E'\''; drop table users; --'`). Such SQL, or any backslash, asks.
- `config-protection.sh` asks on a NotebookEdit of a `protectedConfigs` file: it read only `tool_input.file_path`, but NotebookEdit sends `notebook_path`, so every notebook edit passed. (`block-sensitive-files.sh` already read both.)
- `post-bash-secret-notice.sh` no longer flags switch text: a `…TOKEN=`/`…SECRET=`-style assignment whose value is `on`, `off`, `true` or `false` (`HOOK_SECRET_NOTICE=off`) is not a secret, and an HTML tag ends the value (`=off</code>…` in generated HTML). `ak-doctor`'s allow-rule check shares the list, so the same holds there.
- `block-commit-on-main.sh`: `NAME=value cd <dir> && git commit` now checks the repository `cd` enters; the assignment prefix hid the `cd`, so a commit on a protected branch there passed. Every `block-commit-on-main` case and the Bash cases of `block-sensitive-files` and `config-protection` now also run the input sweeps (`"sweep": true`).
- `careful-destructive-commands.sh` (strict) asks on a quoted `core.hooksPath` override such as
  `git -c "core.hooksPath=/dev/null" commit`: a quoted word with no space is the word itself to git,
  so it is no longer dropped as data. Text with spaces (a commit message naming `core.hooksPath`) still
  passes. Found by the new input sweep of the hook tests.
- `config-protection.sh` header names every matcher it is registered on: `Edit|Write|NotebookEdit|Bash`
  (`NotebookEdit` was missing). The kit `hook-headers` gate now checks each header against `hooks.json`.
  Behaviour unchanged.
- `block-sensitive-files.sh` also denies writes under `$CLAUDE_CONFIG_DIR/plugins/`: with a second Claude
  Code profile the plugin cache lives there, and only `~/.claude/plugins/` was guarded.
- `careful-destructive-commands.sh` strict mode asks on the abbreviated `--no-verify` forms git
  accepts (`--no-veri`/`--no-verif` for `commit`, `push`, `rebase`; `--no-v` and up for `am`) and
  on `git am -n`; they skipped the hooks unasked. Ambiguous prefixes git rejects (`--no-ver`,
  `merge --no-verif`) still pass.
- `careful-destructive-commands.sh` asks on `bash -c 'rm -rf …'` (a quote before `rm` hid it) and
  on git commands with options before the subcommand (`git -C <dir> reset --hard`, `git -c k=v …`).
- `careful-destructive-commands.sh` no longer asks on text: quoted strings over several lines (a
  commit message naming `git gc --prune=now`) and a heredoc body that mentions `psql`, which used
  to pull the whole command, heredoc included, into the scan.
- `careful-destructive-commands.sh` build-artifact exception takes relative paths only: any
  absolute, `~` or `$VAR` path containing `/.cache/`, `/build/`, `/dist/`, … passed unasked, so
  `rm -rf ~/.cache` ran without a prompt. Found by the live agent test of this change.
- `_lib.sh` `ask()`/`deny()` pass the reason to `jq` on stdin instead of `--arg`: a reason over
  128 KB (a quoted huge command) failed with "Argument list too long" and the decision was lost —
  the hook printed nothing and the call went through.
- `config-protection.sh` strict mode no longer asks on every edit of a config or settings file over
  128 KB: the file texts reached `jq` as `--arg`, which failed with "Argument list too long"; they now
  go in by `--rawfile`.
Guard bypasses closed. Each change follows the mode of the rule it extends: a bypass of a default
rule is fixed by default; a new reach of a strict rule stays behind its strict switch.
- `block-sensitive-files.sh`, **default** (the `.env*` and plugin-cache write deny is on by default,
  so these are holes in it): the deny now also covers NotebookEdit (`notebook_path`), MCP tools that
  write (a write verb in the tool name, or `content`/`edits` in the arguments; path fields `path`,
  `paths`, `file_path`, `filePath`, `file`, `filename`, `notebook_path`, `source`, `destination`;
  relative paths resolve against the session directory) and a write through a symlink whose target
  is `.env*`. `hooks.json` adds `NotebookEdit` to the `Edit|Write` matcher and runs the hook on
  `mcp__.*`. Fixtures: `deny-mcp-write-env`, `deny-mcp-move-onto-env`, `deny-mcp-edit-filepath-env`,
  `deny-notebook-edit-plugin-cache`, `deny-write-symlink-to-env`.
- `block-sensitive-files.sh`, **strict** (`HOOK_SENSITIVE_FILES_STRICT=on`, like the read deny it
  extends): secret reads are denied through Grep (`path`, or a `glob` naming a secret such as
  `.env*`), MCP tools that do not write, and symlinks (Read, Grep, Bash) whose target is a secret.
  `hooks.json` adds `Grep` to the `Read` matcher. Fixtures: `deny-strict-grep-env-path`,
  `deny-strict-grep-env-glob`, `deny-strict-grep-aws-dir`, `deny-strict-mcp-read-env`,
  `deny-strict-mcp-read-many`, `deny-strict-read-symlink-to-env`,
  `deny-strict-bash-cat-symlink-to-env`.
- Shared `_lib.sh` `ak_secret_file` (strict reads) also knows `.npmrc`, `.pypirc`,
  `.git-credentials`, `.aws/credentials`, `.kube/config` and `.docker/config.json`. Fixtures:
  `deny-strict-read-npmrc`, `deny-strict-read-git-credentials`, `deny-strict-bash-cat-aws-credentials`,
  `deny-strict-read-kube-config`.
- `config-protection.sh`, **strict** (`HOOK_CONFIG_PROTECTION_STRICT=on`, like the `HOOK_*` ask it
  extends): an edit to a Claude settings file that sets `"disableAllHooks": true` or sets an
  `@agent-kit` plugin to `false` in `enabledPlugins` asks too; both turn every guard off at once.
  Fixtures: `ask-strict-settings-disable-all-hooks`, `ask-strict-settings-disables-kit-plugin`,
  `ask-strict-settings-write-disables-kit-plugin`.
- `careful-destructive-commands.sh`, **default** (the "history rewrites" ask is on by default and
  these are the history rewriters it missed): asks before `git filter-branch`, `git filter-repo` and
  `git reflog expire`. The quoted payload is now scanned for any `sh`/`bash`/`zsh`/`dash`/`ksh`
  `-c` form (`bash -lc`, `sh -ec`, `bash -e -c`) and for `eval`, not only the literal `sh -c`.
  Fixtures: `ask-filter-branch`, `ask-filter-repo`, `ask-reflog-expire`, `ask-bash-lc-reset-hard`,
  `ask-eval-reset-hard`.
- `block-sensitive-files.sh`, **default** (write deny): MCP `file://` URIs in `uri`, `uris`, `url`,
  `resource` (host `localhost` or none, `%XX` decoded) are checked like paths. Fixture:
  `deny-mcp-write-file-uri`.
- `block-sensitive-files.sh`, **strict** (read deny): the same URIs on MCP read tools, and
  `ReadMcpResourceTool` (added to the `Read|Grep` matcher). Grep globs are expanded per brace
  alternative and matched with classes (`*.{env,ts}`, `[.]env`); an alternative that also matches an
  ordinary file name (`*`, `*.json`) passes. Replaces the wildcard-stripping shortcut. Fixtures:
  `deny-strict-mcp-read-file-uri`, `deny-strict-read-mcp-resource-env`, `deny-strict-grep-brace-glob`,
  `deny-strict-grep-class-glob`.
- `careful-destructive-commands.sh`, **default** (same "history rewrites" ask): asks before
  `git gc --prune=now|all` and `git update-ref -d`; also scans `cmd /c`, `powershell -Command` and
  `pwsh -c` payloads. Fixtures: `ask-gc-prune-now`, `ask-update-ref-delete`, `ask-cmd-c-reset-hard`,
  `ask-powershell-command-reset-hard`, `ask-pwsh-c-clean`.
- `block-sensitive-files.sh`, **strict** (read deny): a read whose path is a secret directory
  (`.aws`, `.kube`, `.docker`, `.ssh`, `.gnupg` under any root) or a directory inside one, also
  through a symlink, is denied: Grep or `grep -r` there searches every key in it, and outside a repo
  no `.gitignore` skips them. A single file inside keeps the file-name rules (`id_rsa.pub`,
  `.aws/config` pass). Fixtures: `deny-strict-grep-ssh-dir`, `deny-strict-grep-inside-gnupg-dir`,
  `deny-strict-grep-symlink-to-aws-dir`, `deny-strict-bash-grep-r-kube-dir`; pass:
  `pass-strict-grep-normal-dir`, `pass-strict-read-file-in-ssh-dir`.
- The symlink check needs `readlink -f` (macOS 12.3+); `ak-doctor` now reports it as a required tool
  instead of the hook carrying compat code.


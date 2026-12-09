# Configuration reference

Everything a user can configure in agent-kit: the project profile in `.agent-kit/`, the hook switches,
the environment variables the kit reads, the Claude Code settings it expects, and the agent teams.
Machine setup (tools, install, marketplace) is in [docs/setup.md](docs/setup.md); each plugin's README
has the detail behind its own keys.

## I want to

`config.json` is the team's, committed. `config.local.json` is yours, gitignored, and wins over it. An env value lasts
for one run. `ak-config --explain` shows what is in effect and where each value came from.

| I want to | Write this | Here |
| --- | --- | --- |
| Turn a guard or check off for the team | `"hooks": { "<name>": "off" }` | `.agent-kit/config.json` |
| Turn one off just for me | `"hooks": { "<name>": "off" }`, or `ak-switch <name> off` | `.agent-kit/config.local.json` |
| Turn one off for a single run | `HOOK_<NAME>=off claude` | your shell |
| Ask before more risky commands (skipping git hooks, publishing) | `"hooks": { "destructiveCommands": "strict" }` | `.agent-kit/config.json` |
| Ask before my own risky commands | `"guardrails": { "destructiveCommands": ["./scripts/reset-db.sh"] }` | `.agent-kit/config.json` |
| Deny AI attribution in commits and PRs | `"hooks": { "attribution": "on" }` | `.agent-kit/config.json` |
| Let agents read and edit `.env` files | `"guardrails": { "allowSensitiveFiles": true }` | `.agent-kit/config.local.json` |
| Also deny reading secret files | `"hooks": { "sensitiveFiles": "strict" }` | `.agent-kit/config.json` |
| Block commits on my main branches | `"git": { "branches": { "protected": ["main", "develop"] } }` | `.agent-kit/config.json` |
| Name the development and production branches | `"git": { "branches": { "development": "develop", "production": "main" } }` | `.agent-kit/config.json` |
| Run my CI checks before every PR | `"qualityGates": { "ci": [{ "name": "test", "run": "pnpm test" }] }` (fields: [Quality gates](#24-quality-gates-qualitygates)) | `.agent-kit/config.json` |
| Skip those checks when only docs changed | `"qualityGates": { "skipChecksWhenOnly": ["*.md", "docs/**"] }` | `.agent-kit/config.json` |
| Check changed files before each turn ends | `"qualityGates": { "endOfTurn": [{ "name": "types", "run": "pnpm exec tsc --noEmit" }] }` | `.agent-kit/config.json` |
| Check each file right after an edit | `"qualityGates": { "postEdit": [{ "name": "eslint", "filePattern": "*.ts", "run": "pnpm exec eslint \"$AK_EDITED_FILE\"", "mode": "advise" }] }` | `.agent-kit/config.json` |
| Keep agents from starting my dev server | `"guardrails": { "devServers": { "commands": ["pnpm dev"] } }` | `.agent-kit/config.json` |
| Ask before an agent edits lint, test or build configs | `"guardrails": { "protectedConfigs": ["eslint.config.*"] }` | `.agent-kit/config.json` |
| Ask before agents write to the production database | see [Guardrails](#23-guardrails-guardrails) for the `productionDatabases` entry fields | `.agent-kit/config.json` |
| Release without running the local checks first | `"release": { "requirePassingChecks": false }` | `.agent-kit/config.json` |
| Stop leftover servers when a worktree is removed | `"worktrees": { "killOnCleanup": ["vite preview"] }` | `.agent-kit/config.json` |
| Save and stop before a session gets too long | `"context": { "warnTokens": 600000, "stopTokens": 700000 }` | `.agent-kit/config.json` |
| Run team seats on Codex | `"teams": { "useOrca": true }` | `.agent-kit/config.json` |
| Change a team's seats or models | see [Teams](#6-teams) | `.agent-kit/config.json` |
| Run where nobody can answer a question | `AK_UNATTENDED=on` | the shell or CI job |
| See full check output | `AK_CHECK_OUTPUT=full` | the shell, or `env` of `.claude/settings.local.json` |
| Turn every guard and check off (a sandbox you trust) | `"godMode": true` ([godMode](#32-godmode)) | `.agent-kit/config.local.json` |
| See what is in effect, and why | `ak-config --explain` | ask the agent to run it |

Contents:

1. [Where configuration lives](#1-where-configuration-lives)
2. [Config keys](#2-config-keys)
3. [Hook switches](#3-hook-switches)
4. [Environment variables](#4-environment-variables)
5. [Claude Code settings the kit expects](#5-claude-code-settings-the-kit-expects)
6. [Teams](#6-teams)
7. [Complete examples](#7-complete-examples)
8. [Checking your configuration](#8-checking-your-configuration)

## 1. Where configuration lives

| File | Committed | What it holds |
| --- | --- | --- |
| kit default | shipped with the kit | The defaults listed in sections 2 and 3; never edited. |
| `.agent-kit/config.json` | yes | The project profile: every key in section 2. Must be a JSON object. |
| `.agent-kit/config.local.json` | no (gitignored) | Same schema; your per-machine overrides, merged over `config.json`; works alone too. |
| `.agent-kit/product.md` | yes | Prose: what the product is, its users, plans, locales, privacy rules. |
| `.agent-kit/stack.md` | yes | Prose: languages, frameworks, code paths, and under `## Verification` the check commands, one per line. |
| `.agent-kit/teams/` | yes | Project roles and seat instructions that replace or extend the kit's (section 6). |
| `.agent-kit/state/` | no (gitignored) | Written by the kit, not by you: `/ak-save` work-state files (`<name>.md`), the quality-gate result stamps (`checks/`) and `/reflect deep`'s `reflect-deep.json`. Kept in the primary checkout so every worktree sees them. |
| `.claude/settings.json` | yes | Claude Code's project settings: plugins on or off, `env` (`HOOK_<NAME>` overrides), attribution, permissions (section 5). |

`/ak-init` (ak-discipline) creates the `.agent-kit/` files when they are absent, adds the `.gitignore`
lines for `config.local.json`, `state/` and `.claude/worktrees/`, and imports `product.md` and
`stack.md` (and `docs/constitution.md` when present) into the project's `CLAUDE.md`, so every session
and agent loads them. It also writes a memory-placement rule into that block of `CLAUDE.md` (memories go into
this project's memory folder), and with ak-startup on adds `docs/business/raw/` to `.gitignore`.

### How the kit finds and merges it

- **Order, later wins:** kit default → `.agent-kit/config.json` → `.agent-kit/config.local.json` →
  `HOOK_<NAME>` env (hook switches only) → `godMode` (it turns the checks that deny, ask or block off).
- **Found by walking up** from the session's working folder (for a hook, the folder of the tool call) to
  the first folder that holds `.agent-kit/config.json` or `.agent-kit/config.local.json`, never above the git
  top level (a `.git` folder or file). Outside any git repository only the working folder's own `.agent-kit/`
  is read; a folder above it never is (an agent working directly in `/tmp` still reads `/tmp/.agent-kit/`). A
  `.agent-kit/` above your repository is no longer read: `/kit-doctor` and the session-start notice name it.
  A linked worktree with no `config.local.json` of its own reads the primary checkout's.
- **Merge:** `config.local.json` is merged over `config.json`. Objects merge key by key, at any depth;
  arrays and scalars replace, never concatenate. An empty `config.local.json` counts as `{}`. A known group
  set to `null` or a non-object (`"git": null`) is ignored and the lower layer's group kept.

  ```json
  // config.json
  { "guardrails": { "devServers": { "ports": [3000, 4000], "commands": ["pnpm dev"] } } }
  // config.local.json
  { "guardrails": { "devServers": { "ports": [3001] } } }
  // effective
  { "guardrails": { "devServers": { "ports": [3001], "commands": ["pnpm dev"] } } }
  ```

- **Old names** (section 2.11) are read under their new names: a new name set anywhere in your files or env
  beats every old one; an old name beats only the kit default; among old hook switches an env value beats a
  saved `/config` option.
- **Full order for teams**, lowest to highest: kit default team, `config.json`, `config.local.json`, then a
  per-run `--set <seat>.<field>=<value>` (section 6).
- **A file that is not valid JSON** (or not an object, or nested deeper than 64 levels) is ignored, and the kit
  default and the other file apply; `/kit-doctor` names the line and column. While `config.json` is unreadable,
  the commit guard protects `main`, `master` and `develop`. The team resolver instead stops with a schema error.

### The core rule: a key absent from the kit default and your files does nothing

A key that neither the kit default nor your files set does nothing: it never blocks, never errors, never
asks. A wrong type reads as absent too. Assets that need no project data work on the kit default: the
destructive-command asks, the sensitive-file guard, the secret notice. Team workflows without a `teams`
entry run the kit's default team.

Hooks ignore unknown keys. `ak-doctor` names every unknown key, nested ones too, with the closest known
key ("did you mean `git.forgeHost`?"), and the team resolver prints a warning for an unknown top-level
key. The known top-level keys are: `godMode`, `hooks`, `git`, `release`, `guardrails`, `qualityGates`,
`worktrees`, `review`, `teams`, `companions`, `context`, `spec`, `reflect` (and the old names of section 2.11).

## 2. Config keys

Plugin names in the "Read by" columns: ak-guard (guard hooks), ak-git (PR, merge, sync), ak-quality
(gates), ak-discipline (doctor, init, state, context limit, reflect), ak-team (team resolver), ak-spec
(spec pipeline), ak-startup (business board).

| Key | Values | Kit default | Read by |
| --- | --- | --- | --- |
| `godMode` | `true` / `false` | `false` | every kit hook runner ([godMode](#32-godmode)) |
| `hooks.destructiveCommands` | `"off"`, `"on"`, `"strict"` | `"on"` | ak-guard (section 3) |
| `hooks.attribution` | `"off"`, `"on"` | `"off"` | ak-guard (section 3) |
| `hooks.devServers` | `"off"`, `"on"` | `"on"` | ak-guard (section 3) |
| `hooks.unattendedMerge` | `"off"`, `"on"` | `"off"` | ak-guard (section 3) |
| `hooks.protectedConfigs` | `"off"`, `"on"`, `"strict"` | `"on"` | ak-guard (section 3) |
| `hooks.sensitiveFiles` | `"on"`, `"strict"` | `"on"` | ak-guard (section 3) |
| `hooks.secretNotice` | `"off"`, `"on"` | `"on"` | ak-guard (section 3) |
| `hooks.postEditChecks` | `"off"`, `"on"` | `"on"` | ak-quality (section 3) |
| `hooks.endOfTurnChecks` | `"off"`, `"on"` | `"on"` | ak-quality (section 3) |
| `hooks.defectExcuses` | `"off"`, `"on"` | `"off"` | ak-quality (section 3) |
| `hooks.weakenedTests` | `"off"`, `"on"`, `"strict"` | `"on"` | ak-quality (section 3) |

### 2.1 Branches and releases

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `git.branches.protected` | string array; an entry holding `*`, `?` or `[` is a glob whose `*` and `?` also match `/` (`release/*` covers `release/1.2/rc`), any other entry an exact name | No commit blocking from this key; `commit-pr` accepts any branch; the guard's own-worktree pass treats the `git.branches` branches as protected when set, else `main`, `master`, `develop` (a force push also counts the remote's default branch then) | ak-guard `block-commit-on-main`, `careful-destructive-commands` (own-worktree pass); ak-git `commit-pr`, `merge-pr`, `sync`, worktree cleanup, `ak-pr-wait --sync`, `ak-branch-guard` (git hooks); ak-discipline `ak-state status`, `ak-doctor`, `/ak-init`; ak-spec `ak-check-tasks`, `ak-roadmap status` |
| `git.branches.development` | string: the development branch (work starts from it, PRs target it, `sync` lands it) | `origin/HEAD`, else the first `git.branches.protected` entry that is a plain name, else `main` | ak-guard `block-commit-on-main`; ak-git `commit-pr`, `merge-pr`, `sync`, `release`; ak-quality `ak-check-all` (change-set base); ak-spec feature branches, `ak-resolve-change-dir`, `ak-roadmap`, `ak-verify-inputs`, `spec.implement` (PR base); ak-discipline `ak-state` |
| `git.branches.production` | string: the branch releases promote to | `main` | ak-guard `block-commit-on-main`; ak-git `release`, cleanup; ak-spec `ak-roadmap status`, the `ak-archive` gate |
| `release.requirePassingChecks` | boolean | `true`: `/release` runs the `qualityGates.ci` gates first | ak-git `release` |

What protection means:

- **Commits and pushes.** ak-guard denies `git commit`, a push to, and a `merge`/`pull`/`rebase`/`cherry-pick`/`revert`/`am`
  on any protected branch: the `git.branches.protected` entries **plus** `git.branches.development` and
  `.production`. So setting `git.branches` alone already protects those two. Fast-forwards
  (`merge --ff-only`, `pull --ff-only`) and forge merges (`gh pr merge`, `glab mr merge`) pass. With any
  protected branch set, a commit on a detached HEAD or in a directory the guard cannot resolve is denied too. This
  guard fails closed: it blocks while Node.js cannot start.
- **Deletion.** ak-git never deletes, and never removes the worktree of, the development branch, the
  production branch (`main` when unset), any `git.branches.protected` entry, or `release/*` (always, listed
  or not).
- **Outside Claude Code.** `ak-branch-guard install` (ak-git) puts two git hooks in the repository: a protected
  local branch then moves only to where `origin/<branch>` is, is never deleted, and is never pushed to, from every
  worktree, in god mode and in a plain terminal. `/ak-init` offers it. It works beside husky 8 and 9 with no step
  after the first install: it writes nothing husky rewrites on `npm install` and nothing the repository tracks, and the
  project's own hooks keep running after the guard's check, with the same arguments and stdin. With husky, its
  `pre-push` check runs either as the project's untracked `.husky/pre-push` (when the project has none) or, before the
  project's own, from a marked block in husky's user-level rc file (`~/.config/husky/init.sh` for 9, `~/.huskyrc` for
  8) that acts only in a repository with the guard installed. With another `core.hooksPath` folder, a hook already
  there is kept as `<hook>.ak-chain` and runs after the guard's check; `status` says `replaced` when a tool writes its
  hook over the guard again, and `install` puts the guard back in front. `install` refuses a `core.hooksPath` folder
  that the repository tracks (other than husky's) or that comes from the global or system git config. A relative
  `core.hooksPath` resolves in each worktree, so run `install` in each worktree to guard. The hooks run the same whatever
  the project's `package.json` says (`"type": "module"` or none). `ak-doctor` warns while the hooks or the protected
  list are not current, and when a hook cannot run (`status` says `broken` with the error).
- `ak-doctor` warns on a `git.branches.protected` entry of only `*` (every commit denied), and when the
  first `git.branches.protected` name differs from the development branch the kit takes.

```json
{
  "git": { "branches": { "protected": ["main", "develop", "release/*"], "development": "develop", "production": "main" } },
  "release": { "requirePassingChecks": true }
}
```

`/ak-init` proposes `git.branches` from `origin` (development = the remote's default branch,
production = a separate `main` or `master` when origin has one) and writes it on your yes.

### 2.2 Git forge

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `git.forge` | `"github"` or `"gitlab"` | Detected from the `origin` URL (after `insteadOf` rewrites): `github.com`, `github.com-<alias>` or `ssh.github.com` → GitHub; `gitlab.com` or `gitlab.com-<alias>` → GitLab; no origin or no host → GitHub (with `git.forge: gitlab` and no origin, forge commands stop); another host → GitLab when `glab auth status --hostname <host>` succeeds, else GitHub. Any other value: forge commands stop with one line naming it | ak-git `ak-forge` (every PR/MR call behind `/commit-pr`, `/merge-pr`, `/release`, `/spec.implement`); ak-discipline `ak-doctor`, `/ak-init` |
| `git.forgeHost` | string: the API host `gh` or `glab` calls | The origin host; `github.com-*` and `gitlab.com-*` SSH aliases read as `github.com` and `gitlab.com` | ak-git `ak-forge`; `ak-doctor` (GitLab checks) |
| `git.ciWorkflow` | string: a workflow file under `.github/workflows/` | `ci.yml` | ak-git `ak-branch-ci` (GitHub; GitLab starts a pipeline); `commit-pr` (a push or PR event there: the PR's CI runs the full set) |
| `git.ciHostedOverflow` | integer: the most runs at once on GitHub-hosted runners | Never hosted: `ak-branch-ci` always uses the default runners | ak-git `ak-branch-ci` (GitHub): when every self-hosted runner of the organization is busy, it starts the run with the workflow input `runner=ubuntu-latest`, up to this many at once; the workflow must take that input |
| `git.ciApp` | object `{ "envFile": "<path>", "keyFile": "<path>" }`: a file with `APP_ID=` and `INSTALLATION_ID=` lines and the GitHub App's RSA private key, each a regular file under 64 KB (absolute, `~/` or relative paths; never the values themselves). Read only from `.agent-kit/config.local.json`, never the committed `config.json`; github.com only | CI calls run as your gh login | ak-git `ak-forge` (GitHub): the CI calls (starting, reading and waiting for runs, runners, `rate`) run with an installation token of that app, scoped to the repository with Actions: write and Metadata: read (plus Self-hosted runners: read for `ak-forge runners`), so they spend its API budget; `ak-branch-ci` mints one for its whole wait; PRs, merges and pushes stay on your login. The app needs Repository → Actions: read and write (and Organization → Self-hosted runners: read for `ak-forge runners`). Unreadable files or a refusal: one stderr line, then your login |
| `git.codeHealthWorkflow` | string: a GitHub Actions workflow name or file | `/run-code-health` prints "no code-health workflow configured" | ak-git `run-code-health` (GitHub only) |

Set `git.forge` and `git.forgeHost` only for a self-hosted GitLab reached through an SSH alias, or when
detection guesses wrong. `/ak-init` writes `git.forge` for a self-hosted GitLab host it detects.

```json
{ "git": { "forge": "gitlab", "forgeHost": "gitlab.example.com" } }
```

**Which GitHub account.** With gh logged in to several GitHub accounts, forge calls run as the repository's
account, not whichever one is active (that one may not see the repository: "Could not resolve to a
Repository"). It is set on your machine, not in `.agent-kit/`:

1. `github.user` in your git config. An `includeIf` picks it per folder tree, for example in `~/.gitconfig`:

   ```ini
   [includeIf "gitdir:~/work/acme/"]
     path = ~/.gitconfig-acme
   ```

   and in `~/.gitconfig-acme`:

   ```ini
   [github]
     user = my-acme-login
   ```

2. Without `github.user`, an SSH `origin` (`git@<host>:…` or `ssh://…`, after `insteadOf` rewrites, so an SSH
   alias such as `git@github-acme:` counts) names the account itself: `ak-forge` runs
   `ssh -T git@<host>` once and reads the login from GitHub's `Hi <login>!` reply, kept for 24 hours in the
   temp dir (a failed lookup, 1 hour). An HTTPS origin, or another reply, leaves the active account.

The account's token comes from `gh auth token --user <login>`; when gh has none, `ak-forge` prints one line
and uses the active account. A `GH_TOKEN` or `GITHUB_TOKEN` you set yourself wins over both. GitLab is not
covered: glab keeps one login per host.

### 2.3 Guardrails (`guardrails.*`)

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `guardrails.allowSensitiveFiles` | boolean (only `true` counts) | `false` (kit default): writes to `.env*` through every tool, Bash included, and, with `hooks.sensitiveFiles: "strict"`, secret reads are denied | ak-guard `block-sensitive-files`: `true` lets agents read and write this project's secret files with any tool; it never opens the plugin cache, `protectedConfigs`, `~/.ssh`, `~/.aws` or another project's files, and leaves the destructive-command asks as they are. An agent turning it on is asked first (`config-protection`), and a committed `true` is named at session start, so keep it in `config.local.json` unless the team chose it |
| `guardrails.devServers.commands` | string array of command prefixes, matched on word boundaries | No dev-server deny | ak-guard `careful-destructive-commands` (deny: the agent is told you run that server); ak-discipline `/reflect` |
| `guardrails.devServers.ports` | number array: the ports your dev servers use | No stray-listener check | ak-guard (named in the dev-server deny reason); ak-quality Stop gate; ak-discipline `/reflect` |
| `guardrails.devServers.ignoredListeners` | string array of command-line substrings | No exemptions | ak-quality Stop gate: a listener whose command line contains one is never flagged |
| `guardrails.productionDatabases` | array of `{ "toolPattern": <regex>, "projectRefs": [<string>] }` | No production-database asks | ak-guard `confirm-prod-database` |
| `guardrails.protectedConfigs` | glob array; a glob without `/` matches the file name anywhere, one with `/` the path below the project root | No config protection | ak-guard `config-protection` (ask before an edit); ak-spec `ak-check-tasks`; ak-git fixer briefs (files a fix may never loosen) |
| `guardrails.destructiveCommands` | string array of command prefixes, matched on word boundaries | Nothing extra asks | ak-guard `careful-destructive-commands` (ask wherever the prefix appears); the built-in deletes (`kubectl delete`, `terraform destroy`, …) need no entry |
| `godMode` | boolean (top-level key, not under `guardrails`) | Every kit hook runs | every plugin's hooks: `true` turns off every kit hook that denies, asks or blocks (section 3) |

Details:

- **Stray listeners.** With `ports` set, at the end of a turn ak-quality looks for listening processes
  whose folder is the main checkout or this session's worktree. A listener on another port that this
  session started blocks the turn (stop it); anyone else's is named once, never killed. Worktrees under
  `worktrees.root` are exempt.
- **Production databases.** `toolPattern` is an extended regular expression (`grep -E`) on the MCP tool
  name. A call asks when any top-level string argument equals one of `projectRefs`. A single read-only
  SQL statement (`query` or `sql` argument) passes.
- **Protected configs** are the lint, format, type-check and test configs, and their ignore files: one
  line in an ignore file switches a gate off as surely as an edited config. `/ak-init` suggests a list
  from the files at your root; it never writes it.

```json
{
  "guardrails": {
    "devServers": {
      "commands": ["pnpm dev", "pnpm preview"],
      "ports": [3000, 6006],
      "ignoredListeners": ["storybook"]
    },
    "productionDatabases": [
      { "toolPattern": "^mcp__supabase__(execute_sql|apply_migration)$", "projectRefs": ["<production project ref>"] }
    ],
    "protectedConfigs": ["eslint.config.*", ".prettierrc*", ".prettierignore", "tsconfig*.json", ".github/workflows/*.yml"],
    "destructiveCommands": ["./scripts/reset-db.sh", "pnpm db:reset"]
  }
}
```

### 2.4 Quality gates (`qualityGates.*`)

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `qualityGates.ci` | array of `{ "name", "run", "parallel"?, "paths"?, "network"? }` | `ak-check-all` prints "no quality gates configured" and succeeds | ak-quality `ak-check-all` (`/check-all`), and through it ak-git `commit-pr` (only when no CI runs on PRs), `merge-pr`, `release`, and the team lead workflow |
| `qualityGates.skipChecksWhenOnly` | string array of globs | Built-in list: `*.md`, `*.txt`, `*.rst`, `*.adoc`, `*.csv`, `*.tsv`, `*.xlsx`, `*.xls`, `*.ods`, `*.pdf`, `*.docx`, `*.pptx`, `*.png`, `*.jpg`, `*.jpeg`, `*.gif`, `*.webp`, `*.avif`, `*.svg`, `*.ico` | ak-quality `ak-check-all` (the `ci` gates only) |
| `qualityGates.testFiles` | string array of globs (the `skipChecksWhenOnly` syntax) | The built-in test-file patterns only | ak-quality `weakened-tests` (Stop hook and `ak-check-all` step); adds to the built-in patterns |
| `qualityGates.endOfTurn` | array of `{ "name", "run", "parallel"? }` | The Stop gate passes | ak-quality `ak-check-all --stop` and the Stop hook; ak-git `commit-pr` before committing |
| `qualityGates.formatCheck` | command string; the changed files are appended as arguments | No format check | ak-quality `ak-check-all --stop` (runs as the gate `formatCheck`) |
| `qualityGates.postEdit` | ordered array of `{ "name", "filePattern", "run", "mode" }` | No post-edit checks | ak-quality `post-edit-gate` hook |

**`ci`: the full CI-parity set.** `ak-check-all` runs every gate from the config folder, in order,
through bash, and keeps going past failures. Consecutive gates marked `"parallel": true` run side by
side, `AK_PARALLEL_JOBS` at a time (default: half the CPUs); their output is printed whole, in config
order. Leave gates that share state (the same build folder, a database, ports) unmarked: an unmarked
gate runs alone. A gate without `run` fails. `/ak-init` proposes this list from your CI config, and offers one
more check its CI file does not hold: the dependency audit (`audit`, its command chosen from the root lockfile).
A check marked `"network": true` (the dependency audit) gains ` (needs the network)` on its `FAIL` line; that marks
the check, not the cause, and changes no run: it is never skipped for being offline. Keep such checks out of
`endOfTurn`.
`ak-check-all --changed [--base <ref>]` runs only the gates a change touches, for work before the PR: a gate
with `"paths"` (globs, the `skipChecksWhenOnly` syntax) runs when a changed file matches one; a gate without it runs
on any change. The full run ignores `paths`, except that a `"network": true` check whose `paths` match a change
runs even when every changed file is in `skipChecksWhenOnly` (a `requirements.txt` fix is still audited).

**`skipChecksWhenOnly`: when the full checks are skipped.** If every file in the change set (against the
development branch, plus the working tree) matches one of these globs, `ak-check-all` skips the `ci`
gates; CI on the PR still runs in full. Your list replaces the built-in one; `[]` never skips. Matching
is case-insensitive and `.gitignore`-style: `*` and `?` stay inside one folder, `**` crosses folders,
`[...]` is a class, `\` escapes the next character (`app/\[locale\]/**`); a glob without `/` matches
the file name at any depth, one with `/` the path from the repository root, a trailing `/` everything
under it. A glob that cannot compile runs every gate, with a notice.

**`stop` and `formatCheck`: the end-of-turn gate.** A turn that edited files is blocked until
`ak-check-all --stop` passes for the current files, at most twice per file state and result kind (no result,
running, failing); after that the turn ends with the findings shown. The Stop hook never runs a gate
itself: it blocks and prints the command, and the agent runs it in the background. The run happens
from the checkout root, and each `run` gets the changed files (one per line) in `AK_EDITED_FILES` and
in the file named by `AK_EDITED_FILES_FILE`. A list over 100000 bytes is too large for the environment:
a gate that reads `AK_EDITED_FILES` then fails, naming the list file; one that reads only
`AK_EDITED_FILES_FILE` still runs. `formatCheck` gets the same files as arguments. Results are
stamped in `.agent-kit/state/checks/` and reused while the files stay the same; a stamp older than 24 hours is
deleted at the next run. Keep these gates fast
and scoped to the changed files.

**`postEdit`: per-file checks after each Edit or Write.** Every matching entry runs inside the hook
(60-second hook timeout), so keep them quick.

| Field | Meaning |
| --- | --- |
| `name` | Label in the output |
| `filePattern` | A bash glob matched against the edited file's **absolute** path (`*.sh`, `*/api/*.ts`), or several separated by `\|` (`*.ts\|*.tsx`). A relative pattern like `src/*.ts` never matches; write `*/src/*.ts` |
| `run` | Runs through `bash -c` from the config folder, with the edited path in `AK_EDITED_FILE`. `ak-doctor` warns about a `run` that never names `AK_EDITED_FILE` |
| `mode` | `block`: a failure blocks, its output is the reason. `advise` (default, also for an unknown value): a failure adds the output to Claude's context. `fix`: an auto-fixer, result and output ignored. `note`: output always added to the context |

Output is cut to 20 lines per entry; the failures of all matching entries add up into one message.

```json
{
  "qualityGates": {
    "ci": [
      { "name": "lint", "run": "pnpm run lint", "parallel": true },
      { "name": "types", "run": "pnpm run typecheck", "parallel": true },
      { "name": "test", "run": "pnpm test" }
    ],
    "skipChecksWhenOnly": ["*.md", "*.png", "docs/**"],
    "endOfTurn": [{ "name": "lint", "run": "tr '\\n' '\\0' <\"$AK_EDITED_FILES_FILE\" | xargs -0 pnpm exec eslint --no-warn-ignored" }],
    "formatCheck": "pnpm exec prettier --check --ignore-unknown",
    "postEdit": [
      { "name": "eslint", "filePattern": "*.ts|*.tsx", "run": "pnpm exec eslint \"$AK_EDITED_FILE\"", "mode": "advise" },
      { "name": "bash syntax", "filePattern": "*.sh", "run": "bash -n \"$AK_EDITED_FILE\"", "mode": "block" }
    ]
  }
}
```

The quality-gate hooks run only the config of the session's own repository (its checkout and its
worktrees). A cloned or foreign repository inside your folder never gets its gates run.

### 2.5 Worktrees

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `worktrees.root` | path, relative to the primary checkout (or absolute) | `.claude/worktrees` | ak-git cleanup and `sync`; ak-spec `ak-create-feature-branch`, `ak-resolve-change-dir`; ak-quality Stop gate (exempt from the listener check); ak-discipline `/reflect deep` |
| `worktrees.killOnCleanup` | string array of process command lines | A worktree with any process running inside it is kept, nothing is stopped | ak-git `ak-cleanup-worktrees` (stops a matching process inside a worktree it would otherwise remove) |

```json
{ "worktrees": { "root": ".claude/worktrees", "killOnCleanup": ["node .output/server/index.mjs", "vite preview"] } }
```

Cleanup only stops leftover processes in a clean, landed worktree it removes; never in the session's
own, and never in one with unlanded, uncommitted, recently changed or ignored local files.

### 2.6 Code review

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `review.pathChecklists` | object: glob → checklist path (relative to the config folder); globs use the `skipChecksWhenOnly` syntax | Generic review only | ak-quality `code-review-semantic` (through `ak-check-all --changed-files --checklists`); ak-spec `spec.implement` security reviewer; ak-discipline `/ak-init` (writes `REVIEW.md` from them once, on your yes) |

```json
{ "review": { "pathChecklists": { "src/api/**": "docs/review/api.md", "*.sql": "docs/review/migrations.md" } } }
```

When a change touches a matching path, the reviewer opens that checklist.

### 2.7 Teams and Orca

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `teams.useOrca` | boolean | `false`: Codex seats are rejected | ak-team `ak-resolve-team`; `ak-doctor` (Orca check) |
| `teams.<workflow>` | object (section 6) | The kit's default team | ak-team `ak-resolve-team`, called by every team skill |

`teams.useOrca: true` lets team seats run on Codex through the Orca CLI. Code those seats see goes to
OpenAI under your OpenAI terms: turn it on only for repositories whose code may go there. A per-team
`teams.<workflow>.useOrca` wins over the top-level key, except that a top-level `"useOrca": false` in
`config.local.json` vetoes Codex for every team on that machine.

### 2.8 Companions

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `companions` | object: name → `false`, or an entry | The kit's recommended list, as is | ak-discipline `ak-doctor` (one `companion:<name>` line each) |

Companions are third-party plugins and skills the kit recommends (`ponytail`, `security-audit`,
`context7`, `archify`, `superpowers`). They are never prerequisites: the doctor installs nothing and a
companion line never fails it. `false` drops one for the project; an object adds your own or changes an
entry (shown as unvetted). Entry fields: `kind` (`plugin` or `skill`), `id` (`<plugin>@<marketplace>`,
or the skill folder name), `install` (commands to show), `why`, `source`, `vetted`.

```json
{
  "companions": {
    "archify": false,
    "my-skill": {
      "kind": "skill",
      "id": "my-skill",
      "install": ["git clone https://example.com/my-skill ~/.claude/skills/my-skill"],
      "why": "Our house review checklist"
    }
  }
}
```

### 2.9 Context limit and context budgets

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `context.warnTokens` | number (e.g. `600000`) | No warning | ak-discipline `context-limit` hook |
| `context.stopTokens` | number (e.g. `700000`) | No stop | ak-discipline `context-limit` hook |
| `context.budgets` | object of targets, all optional | No targets; the audit still reports the measured values | ak-quality `/context-audit` |

**Context limit.** Opt-in; both keys absent means the hook does nothing. Past `warnTokens` (once per
session and agent) the model is told to propose saving the work (`/ak-save`) and continuing in a fresh
session. Past `stopTokens` every tool is denied except saving: `ak-state`, Read/Write/Edit of
`.agent-kit/state/*.md`, `AskUserQuestion` and `SendMessage`. Leave room between the two marks for the
save and a `/reflect`. In an unattended run (`AK_UNATTENDED=on`) the warning says instead to save at once, commit and
push, and report the state file name to whoever started the run; there is no `/reflect` offer. With either key set, `ak-doctor` recommends `"autoCompactEnabled": false` and
`"idleCompaction": false` in your user settings, so compaction does not summarise before the handoff.

```json
{ "context": { "warnTokens": 600000, "stopTokens": 700000 } }
```

**Context budgets.** Targets `/context-audit` compares its report with. Fields: `bootTokens`,
`rootInstructionsTokens`, `skillListingTokens`, `skillDescriptionTokens`, `memoryTokens`,
`hookOutputTokensPerSession`, `autocompactTokens` (absent: compared with 400000) — token counts;
`maxRepeatedPrompt` — a count; `agentShareOfSession` — a fraction 0–1; `lowerModel` — skill or agent
name → the model you approved; `keepPlugins` — `<plugin>@<marketplace>` names never proposed for
disabling.

```json
{
  "context.budgets": {
    "bootTokens": 40000,
    "rootInstructionsTokens": 4000,
    "agentShareOfSession": 0.5,
    "keepPlugins": ["context7@claude-plugins-official"]
  }
}
```

### 2.10 Spec pipeline and reflect

| Key | Type | Absent means | Read by |
| --- | --- | --- | --- |
| `spec.fromCodeReminder` | boolean | No reminder. `true`: in a project with commits and no `docs/phases/` (or `docs/archive/phases/`), each startup shows one line suggesting `/spec.from-code` | ak-spec `phase0-reminder` (SessionStart) |
| `reflect.extraSessionPaths` | array of absolute paths; read from `config.local.json` only | `/reflect deep` reads only the sessions of this checkout and its worktrees | ak-discipline `/reflect deep` |

`spec.fromCodeReminder: true` in `config.json` turns the reminder on for the team; `false` in `config.local.json`
turns it off for you alone. `reflect.extraSessionPaths` names the old locations of a moved
repository, whose past sessions `/reflect deep` should also read; in `config.json` it is ignored, since
the paths belong to one machine.

```json
{ "spec": { "fromCodeReminder": true } }
```

### 2.11 Deprecated names

Read under the new name until the next release; `/kit-doctor` and the session-start notice name each one.
Update the kit before renaming: an older kit does not read the new names. When both are set, the new one wins
and the old one is ignored.

| Old | New |
| --- | --- |
| `protectedBranches` | `git.branches.protected` |
| `branchStrategy.development` | `git.branches.development` |
| `branchStrategy.production` | `git.branches.production` |
| `release.requireCleanCI` | `release.requirePassingChecks` |
| `guardrails.devServers.allowedProcessPatterns` | `guardrails.devServers.ignoredListeners` |
| `qualityGates.skippedFiles` | `qualityGates.skipChecksWhenOnly` |
| `qualityGates.stop` | `qualityGates.endOfTurn` |
| `worktrees.leftoverProcessPatterns` | `worktrees.killOnCleanup` |
| `iUseOrca` | `teams.useOrca` (and `teams.<workflow>.iUseOrca` → `teams.<workflow>.useOrca`) |
| `contextBudgets` | `context.budgets` |
| `skills.providers` | removed: it never had an effect; remove it |

| Previous variable or option | New |
| --- | --- |
| `HOOK_CAREFUL=off` | `"hooks": { "destructiveCommands": "off" }` |
| `HOOK_CAREFUL_STRICT=on` | `"hooks": { "destructiveCommands": "strict", "attribution": "on" }` |
| `HOOK_CONFIG_PROTECTION=off` / `HOOK_CONFIG_PROTECTION_STRICT=on` | `"hooks": { "protectedConfigs": "off" }` / `"strict"` |
| `HOOK_SENSITIVE_FILES_STRICT=on` | `"hooks": { "sensitiveFiles": "strict" }` |
| `HOOK_STOP_QUALITY_GATE=off` | `"hooks": { "endOfTurnChecks": "off" }` (it also turns the excuse check off, as before) |
| `HOOK_STOP_QUALITY_GATE_STRICT=on` | `"hooks": { "defectExcuses": "on" }` |
| `HOOK_POST_EDIT_GATE=off` | `"hooks": { "postEditChecks": "off" }` |
| `HOOK_DEV_SERVERS`, `HOOK_SECRET_NOTICE` | same names as `HOOK_<NAME>` overrides; the advice is `hooks.devServers`, `hooks.secretNotice` |
| `/config` options `hook_careful`, `hook_careful_strict`, `hook_dev_servers`, `hook_config_protection`, `hook_config_protection_strict`, `hook_sensitive_files_strict`, `hook_secret_notice`, `hook_stop_quality_gate`, `hook_stop_quality_gate_strict`, `hook_post_edit_gate` | deprecated: still read until the next release; `ak-switch <name> <value>` keeps the value for a project, `HOOK_<NAME>` in `~/.claude/settings.json` `env` for every project |
| `AK_VERBOSE=1`, `AK_COMPACT_QUALITY_LOGS=1` | `AK_CHECK_OUTPUT=full`, `AK_CHECK_OUTPUT=compact` |
| `AK_FILE` | `AK_EDITED_FILE` (both are set until the next release) |

| Renamed workflow or folder | Now | Status |
| --- | --- | --- |
| `teams.baux-specify` | `teams.spec-specify` | No longer read; the team commands warn with the new name |
| `teams.align` | `teams.spec-align` | Same |
| `teams.tech-investigate` | `teams.spec-tech` | Same |
| `teams.tech-investigate-feature` | `teams.spec-tech-feature` | Same |
| `.claude/teams/roles/<role>.md`, `.claude/teams/<workflow>/…` | `.agent-kit/teams/…` (same layout) | No longer read; the team commands name each file left there and its new place |

## 3. Hook switches

Each `hooks.<name>` key turns one hook, or a stricter mode of it, off or on. Values are exact strings: `"off"`,
`"on"` or `"strict"` (`true`, `"OFF"` or `" on"` are invalid; an invalid value falls to the next lower layer and
`/kit-doctor` names it). `"strict"` adds more of the same check, never a different one; a strict ask may become
the default in a later minor release, announced under `### Behavior`. Names follow fixed rules: a switch is named after its
check, a key that loosens a guard starts with `allow` (`godMode` aside), keys are camelCase, `HOOK_<NAME>` is the
key in upper snake case, and a name says its effect. Every ak-guard ask or deny ends with the
check and the key that turns it off, e.g. `(ak-guard: careful-destructive-commands; hooks.destructiveCommands:
"off" to disable)`, or `only godMode turns it off`.

| Key | Values | Kit default | Plugin | What each value does |
| --- | --- | --- | --- | --- |
| `hooks.destructiveCommands` | off, on, strict | `"on"` | ak-guard | Asks before commands that delete work or data: recursive `rm`, force push (not to a named branch outside the protected ones), `reset --hard`, `clean -f`, `checkout -f` / `switch --discard-changes`, `stash clear`, history rewrites and ref/reflog deletion, stopping a process this session did not start, `DROP`/`TRUNCATE`, commands nested too deep to read, and your `guardrails.destructiveCommands`; and cluster, container-volume, infrastructure-as-code and cloud-CLI deletes and service stops (`kubectl delete`, `helm uninstall`, `docker volume rm`/`prune`, `docker compose down -v`, `terraform`/`tofu`/`pulumi destroy`, `aws s3 rm --recursive`, `aws … delete-*`/`terminate-*`, `gcloud … delete`, `az … delete`, `systemctl stop`, `launchctl bootout`, `brew services stop`, …), one ask per line naming each. In the agent's own worktree recursive `rm` and working-tree resets pass, and in temp dirs recursive `rm`. `"off"` turns every one of these off, recursive `rm`, force push and `reset --hard` included. `"strict"` also asks before skipping git hooks (`--no-verify`, `commit -n`, `core.hooksPath`) and before `npm`/`pnpm`/`yarn publish` |
| `hooks.attribution` | off, on | `"off"` | ak-guard | Denies AI attribution lines and merges without a message: `Co-authored-by:` / `Generated with` lines in commit, merge and PR text, `gh pr merge --squash`/`--merge` without a body, `glab mr merge` without `--message` (or `--squash` without `--squash-message`); works with `destructiveCommands` off |
| `hooks.devServers` | off, on | `"on"` | ak-guard | Denies starting the dev servers in `guardrails.devServers.commands` |
| `hooks.unattendedMerge` | off, on | `"off"` | ak-guard | In a run with `AK_UNATTENDED=on`, denies merging a PR or MR: `gh pr merge`, `glab mr merge`/`accept`, `ak-forge pr merge`, and a `pulls/<n>/merge` or `merge_requests/<n>/merge` API path in any command. The PR stays open for a person. A seatbelt only: branch protection or a token without merge rights is the wall |
| `hooks.protectedConfigs` | off, on, strict | `"on"` | ak-guard | Asks before edits to `guardrails.protectedConfigs` files. `"strict"` also asks before an edit changes a `HOOK_*` entry, sets `disableAllHooks` or turns an `@agent-kit` plugin off in a settings file, or loses a `git.branches`, `guardrails` or `qualityGates` entry, grows `qualityGates.skipChecksWhenOnly` or `guardrails.devServers.ignoredListeners`, or turns `release.requirePassingChecks` off; and before Bash writes to a settings file. At every value (only godMode turns these off) it asks when an edit of the kit config turns `godMode` or `guardrails.allowSensitiveFiles` on, lowers a `hooks.*` value, hides the project's config with a nested or worktree file, or nests too deep; when a shell command writes, removes, renames or git-restores the kit config or runs `ak-switch` to lower a switch; and when a settings `env` edit lowers a kit `HOOK_*`, or a shell command writes a settings file and names its `env` block or a kit switch, or the file holds a kit `HOOK_*` |
| `hooks.sensitiveFiles` | on, strict | `"on"` | ak-guard | Denies writing secret files; strict also denies reading them. `"on"`: writes to `.env*` and the plugin cache through every tool: Edit/Write/NotebookEdit, an MCP write tool and Bash (`>`, `>>`, `tee`, `sed -i`, the file `cp`/`mv`/`install` writes); `"strict"` also reads (`.env*`, keys, credentials, `~/.ssh`, `~/.aws`, …). There is no `"off"`: to let agents read and edit this project's secret files set `"guardrails": { "allowSensitiveFiles": true }` (never the plugin cache), or `godMode` |
| `hooks.secretNotice` | off, on | `"on"` | ak-guard | Tells the agent not to repeat a secret a command printed, and to have it rotated |
| `hooks.postEditChecks` | off, on | `"on"` | ak-quality | Runs `qualityGates.postEdit` after each edit |
| `hooks.endOfTurnChecks` | off, on | `"on"` | ak-quality | Blocks the turn's end until `qualityGates.endOfTurn` passes. Also `formatCheck` and stray listeners; edit recording |
| `hooks.defectExcuses` | off, on | `"off"` | ak-quality | Blocks once when a found defect is set aside without a fix. Its phrases: "pre-existing", "out of scope", …; a hand-off line counts as no excuse; independent of `endOfTurnChecks`; also when a subagent stops |
| `hooks.weakenedTests` | off, on, strict | `"on"` | ak-quality | Reports deleted tests and added skip or only markers in the change set since the development branch, at the end of a turn (a new or changed set once per session) and in `ak-check-all`. `"on"`: report only. `"strict"`: blocks the turn's end at most twice per finding set, then shows the findings to you, and fails `ak-check-all`; a `replaced test` (a test gone while another appears in its file) is a note in both modes, never a block or a failure. `"off"`: no check, no output. Independent of `endOfTurnChecks`; godMode keeps the report (strict acts as on at the end of a turn). Languages, patterns and markers: the ak-quality README |

`block-commit-on-main` and `confirm-prod-database` (keyed only by `guardrails.productionDatabases`) have no
switch: only godMode turns them off. ak-git's worktree cleanup and ak-spec's startup reminder have none either
(the reminder has `spec.fromCodeReminder`); ak-discipline's context-limit hook is switched by its `context.*` keys.

### 3.1 Where to set them

1. **For the team:** `"hooks": { "<name>": "<value>" }` in `.agent-kit/config.json`.
2. **For you, this project:** the same in `.agent-kit/config.local.json`, or `ak-switch <name> <value>`, which
   writes it (it applies from the next tool call).
3. **For you, every project, or one run:** `HOOK_<NAME>=<value>` (the key in upper snake case:
   `HOOK_DESTRUCTIVE_COMMANDS`, `HOOK_POST_EDIT_CHECKS`, …) in `~/.claude/settings.json` `env`, or in your shell
   before starting `claude`. It wins over the files.

The `/config` plugin options (`hook_careful`, …) are deprecated: still read until the next release, below every
new name (section 2.11). An inline prefix (`HOOK_DESTRUCTIVE_COMMANDS=off git reset --hard`) never reaches the
hook: the hook runs in Claude Code's environment, not in your command's. `ak-config --explain hooks` shows each
value and where it comes from.

### 3.2 godMode

`"godMode": true` in `.agent-kit/config.json` (the whole team) or `.agent-kit/config.local.json` (you only; it
wins over `config.json`) turns off at once every kit check that denies, asks or blocks:
`block-commit-on-main`, `block-sensitive-files`, `careful-destructive-commands`, `config-protection`,
`confirm-prod-database` (ak-guard), `post-edit-gate` and the end-of-turn gate (ak-quality). These keep running:
ak-git's worktree cleanup and notices, the git hooks `ak-branch-guard install` puts in a repository (git runs them, not Claude Code, so protected branches stay protected in god mode), ak-guard's session-start notice and secret notice, ak-discipline's
context limit, ak-quality's edit recording and its `weakened-tests` report (`"strict"` acts as `"on"`: no block) and
ak-spec's startup reminder. An agent edit that turns `godMode` on
always asks you first (only godMode itself turns that ask off). `/kit-doctor` and the session-start notice warn
whenever it is on, naming the file. Remove the key, or set it to `false`, to turn the checks back on.

### 3.3 Which check goes where

| Key | Runs on | When | Blocks |
| --- | --- | --- | --- |
| `qualityGates.postEdit` | the edited file | right after each edit, seconds | per `mode` |
| `qualityGates.endOfTurn` (+ `formatCheck`) | the changed files | before the turn ends | at most twice per file state |
| `qualityGates.ci` | everything | before a PR, `/check-all` | the PR flow |

## 4. Environment variables

Variables you may set (in a settings `env` block or your shell):

| Variable | Read by | Effect |
| --- | --- | --- |
| `AK_PARALLEL_JOBS` | ak-quality `ak-check-all`; `/reflect deep` | How many `"parallel": true` gates (or readers) run at once. Default: half the CPUs; `1` runs everything serially |
| `AK_CHECK_OUTPUT=full\|compact` | ak-quality `ak-check-all` | `full`: every gate line, also when an agent runs it; `compact`: a pass is one line, a failure its log path and last 30 lines, also outside Claude Code. Unset: compact when Claude Code runs it with no terminal. (Old: `AK_VERBOSE=1`, `AK_COMPACT_QUALITY_LOGS=1`, read with a warning until the next release) |
| `HOOK_<NAME>` | the hook of that switch | Overrides `hooks.<name>` (section 3.1) |
| `AK_UNATTENDED=on` | ak-guard, ak-git, ak-discipline | For runs nobody watches (a headless `claude -p`): every guard ask denies instead, with the same reason and one line to use the safer form or stop; the session-start worktree report states its lists as facts and asks nobody about them; past `context.warnTokens` the context-limit warning says to save at once, commit and push the work on its branch and report the state file name to whoever started the run (no `/reflect` offer; the stop past `context.stopTokens` is unchanged); `/ak-resume` reads the state file and goes on with the next step without waiting for a go, or stops with `blocked: open questions` while the state file holds open questions. Unset or any other value: nothing changes. ak-guard README, "Unattended runs" |
| `AK_BASH` | every kit command that runs your gate commands | The bash that runs `qualityGates` commands. Default: `bash` from PATH. |
| `ORCA_CLI_COMMAND` | ak-team resolver, Codex dispatch, `ak-doctor` | The Orca CLI. Default `orca-ide` (never bare `orca`: on Linux that is the GNOME screen reader). Only with `teams.useOrca` |
| `CODEX_HOME` | ak-team resolver | Where Codex keeps `config.toml` (MCP servers for a Codex seat's `requires`). Default `~/.codex` |
| `CLAUDE_CONFIG_DIR` | ak-guard, ak-team resolver, `ak-doctor`, `ak-switch`, `/context-audit`, `/reflect`, `/memory-hygiene`, `/kit-update` | Claude Code's profile folder, for a second profile. Default `~/.claude`. The kit reads settings, installed plugins, `.claude.json` and transcripts from there, and guards its `plugins/` folder |

Claude Code variables the kit relies on (set in `.claude/settings.json` `env` unless noted):

| Variable | Why |
| --- | --- |
| `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` | Needed with ak-team or ak-startup when a team has teammate seats (`/tech.audit` and `/spec.align` always do). `/ak-init` adds it; `ak-doctor` checks it |
| `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` | Shell: fetch a private fork of the kit marketplace over HTTPS instead of SSH |
| `CLAUDE_CODE_TMPDIR` | Where Claude Code keeps its temp folder; the guards' temp-folder pass follows it |
| `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL` | Kit skills and team seats pin model aliases (`opus`, `sonnet`, `haiku`); these remap what an alias resolves to |
| `CLAUDE_CODE_PROJECT_DIR_NAME`, `autoMemoryDirectory` (setting) | Where `/memory-hygiene` finds this project's memory folder; `autoMemoryDirectory` counts only from `settings.local.json` or user settings |
| `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` | Read and reported by `/context-audit`, which may propose a value (a percentage of the model's window; about 400000 tokens is the recommended point) |

Variables the kit sets for **your** commands:

| Variable | Set for | Value |
| --- | --- | --- |
| `AK_EDITED_FILE` | `qualityGates.postEdit` `run` | Absolute path of the edited file (`AK_EDITED_FILE` holds the same until the next release) |
| `AK_EDITED_FILES` | `qualityGates.endOfTurn` `run` | The change set's existing files, one per line (left unset over 100000 bytes) |
| `AK_EDITED_FILES_FILE` | `qualityGates.endOfTurn` `run` | Path of a file holding the same list; prefer it for large change sets |

## 5. Claude Code settings the kit expects

A project commits only these parts of `.claude/settings.json` for the kit; everything else stays its
own. `/ak-init` adds them without overwriting existing values (the attribution block it always sets).

```json
{
  "enabledPlugins": {
    "ak-core@agent-kit": true,
    "ak-team@agent-kit": true,
    "ak-spec@agent-kit": true
  },
  "env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" },
  "attribution": { "commit": "", "pr": "", "sessionUrl": false },
  "permissions": { "deny": ["Read(/docs/archive/**)"] }
}
```

| Part | Why |
| --- | --- |
| `enabledPlugins` | `true` turns on a default-off plugin (`ak-team`, `ak-spec`, `ak-startup`); `"<plugin>@agent-kit": false` turns off a default-on one (`ak-guard`, `ak-git`, `ak-quality`, `ak-discipline`, pulled in by `ak-core`). Plugin IDs are the same on every machine, so the line works for everyone. Commit only plugins the public marketplace has: `ak-doctor` warns otherwise |
| `env` | `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` for teams with teammate seats (also start Claude Code inside tmux), and, rarely, a `HOOK_<NAME>` override (put team switches in `.agent-kit/config.json` `hooks` instead) |
| `attribution` | No AI attribution in commits and PRs. Use this object form: Claude Code before v2.1.281 rejects `"attribution": false` and skips the whole file. `ak-doctor` warns when it is not set |
| `permissions.deny` `Read(/docs/archive/**)` | With ak-spec: keeps agents out of archived spec work, which they read only through `ak-archive show <id>` when you ask. Pair it with `docs/archive/.ignore` holding the single line `*`. A Bash `grep -r` from the repository root still reaches the archive |

Never commit:

- `extraKnownMarketplaces.agent-kit`. An entry whose source differs from a user's own registration
  fails every session start with `Cannot add marketplace "agent-kit": its source doesn't match …`;
  `ak-doctor` reports it.
- A project-scope plugin install. Install kit plugins at user scope only; a project-scope row is keyed
  by folder path, so a linked worktree loads the wrong row.
- Local copies of kit components (`.claude/skills/<name>/`, `.claude/commands/<name>.md`,
  `.claude/hooks/<name>.sh` with a kit component's name): they silently win over the plugin.

User settings the kit recommends but never writes: `"autoCompactEnabled": false` and
`"idleCompaction": false` in `~/.claude/settings.json` (`$CLAUDE_CONFIG_DIR/settings.json`) when the
context-limit hook is on (section 2.9).

## 6. Teams

ak-team's resolver (`ak-resolve-team`) builds the roster for every team skill: it merges the kit's team
file with your `teams.<workflow>` config and your `.agent-kit/teams/` files, validates the result, and
fails closed (nothing is spawned) on any error.

### 6.1 The kit teams

| Workflow (`teams.<…>`) | Skill | Kit seats (role; `!` = required) | Spawn default |
| --- | --- | --- | --- |
| `spec-specify` | `/spec.specify` (ak-spec) | `ba-requirements` (business-analyst!, lead), `ux-design` (designer!), `ba-quality` (business-analyst), `ux-review` (designer) | teammate |
| `spec-align` | `/spec.align` (ak-spec) | `ba-lead` (business-analyst!), `architect-lead` (architect!) | teammate (locked) |
| `spec-tech` | `/spec.tech` (ak-spec; team file in ak-team) | `architect-infra`, `architect-quality`, `architect-perf`, `architect-refactoring` | subagent |
| `spec-tech-feature` | `/spec.tech` for features | the four above, plus `architect-feature` (architect!) | subagent |
| `spec-implement` | `/spec.implement` (ak-spec) | `architect`!, `backend-developer`, `frontend-developer`, `fullstack-developer`, `verifier`! (sonnet), `simplify-reviewer` (sonnet), `security-reviewer`!, `spec-verify` (sonnet), `exit-reviewer`! | subagent (review seats fresh) |
| `spec-challenge` | `/spec.challenge` (ak-spec) | `executor` (developer!), `breaker` (architect!), `simplicity` (architect-refactoring!) | fresh |
| `spec-from-code` | `/spec.from-code` (ak-spec) | `miner` (architect!), `verifier` (verifier!, sonnet) | subagent |
| `tech-audit` | `/tech.audit` (ak-team) | the four architect flavors | teammate (locked) |
| `team-decide` | `/team.decide` (ak-team) | `skeptic`, `pragmatist`, `critic` (architect!) | fresh |
| `board` | `/startup.board` (ak-startup) | `ceo`!, `cmo`, `cfo`, `coo`, `seo-specialist`, `cto` | subagent |

Every kit seat runs on Claude `opus` unless the table says otherwise. A `teams.<workflow>` key that names
no workflow prints a warning and is never read.

### 6.2 What a project can change

Under `teams.<workflow>`:

| Key | Meaning |
| --- | --- |
| `defaults` | Seat fields applied to every seat of the team: `runtime`, `model`, `effort`, `count`, `requires`, `fallback`, `spawn` |
| `seats.<seat>` | Fields for one seat, merged field by field over the kit seat. A seat name the kit does not have adds a seat, which must own outputs no other seat owns |
| `replace` | `true` drops every kit seat: the project defines the whole team |
| `teams.useOrca` | Codex allowed for this team (wins over the top-level key) |
| `developers` | `{ "mode": "auto" \| "single" \| "split", "splitAbove": <integer ≥ 1> }`: how `/spec.implement` staffs developers (kit default `auto`, `30`: one full-stack developer up to 30 tasks, backend + frontend above). Its `--devs` flag wins |
| `assembly` | `{ "seat", "phase" }`: the lead seat and the phase it assembles in |

Seat fields:

| Field | Meaning |
| --- | --- |
| `role` | Role file name, found by the search in 6.3 |
| `instructions` | Seat instruction file, relative to the kit team file's folder; `.agent-kit/teams/<workflow>/<path>` wins when present |
| `phase` | Integer. A seat reads only outputs of lower phases; seats in one phase run in parallel |
| `lead` | `true` on at most one seat; exactly one when the team declares `assembly` |
| `required` | The seat cannot be disabled |
| `enabled` | `false` removes a non-required seat; its outputs fold into the first enabled seat of the same role |
| `runtime` | `claude` (default) or `codex` (only with `teams.useOrca`). A Codex seat needs its own `model` (a Codex model id) and `effort`; a Claude model such as the default `opus` is refused |
| `model` | Claude: `opus`, `sonnet` or `haiku` (never left empty, never `fable`). Codex: a Codex model id |
| `effort` | Claude: `low`, `medium`, `high`, `xhigh`, `max`. Codex: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` |
| `spawn` | Claude only: `teammate`, `subagent` or `fresh` (no `CLAUDE.md`, memory or lead history). Must be one the kit team allows: some teams lock it |
| `count`, `shards` | More than one agent for a seat, splitting its outputs by the named shards (`count` needs at least that many shards) |
| `outputs` | Files the seat owns under the skill's output folder |
| `authority` | Topics on which the seat's findings win a conflict |
| `requires` | Capabilities, each `mcp:<server>`, checked in `.mcp.json` and `~/.claude.json` (`$CLAUDE_CONFIG_DIR/.claude.json`); Codex: its `config.toml`. MCP servers from plugins and claude.ai connectors are not seen: declare the server in `.mcp.json` |
| `tools` | Tools the agent may use, stated in its prompt (a non-empty list) |
| `scope` | Globs of the repository the agent may change (a non-empty list) |
| `fallback` | Codex only: `"claude"` runs the seat on Claude when Orca is unreachable |

Lists (`outputs`, `shards`, `requires`, `scope`, `tools`) replace the kit's. An unknown key inside
`teams.<workflow>` is an error. When you define a team only in part, the kit fills the rest and the run
prints `team config partial — using defaults for: …`.

Merge order, lowest to highest: the kit team's `defaults` → the kit seat → `config.json`
`teams.<workflow>.defaults` → its seat → the same two from `config.local.json` → a per-run
`--set <seat>.<field>=<value>` (for example `--set ux-review.model=sonnet`, which some skills pass on
your request).

```json
{
  "teams": {
    "spec-specify": {
      "seats": {
        "ux-review": { "model": "sonnet", "outputs": ["2-design/accessibility.md", "2-design/i18n.md", "2-design/plan-gating.md"] },
        "ux-design": { "requires": ["mcp:nuxt-ui"] },
        "ba-quality": { "count": 2 }
      }
    },
    "spec-tech": { "defaults": { "effort": "high" } },
    "spec-implement": { "developers": { "mode": "split", "splitAbove": 20 }, "seats": { "spec-verify": { "model": "opus" } } },
    "board": { "seats": { "seo-specialist": { "enabled": false } } }
  }
}
```

Fewer agents: `"ba-quality": { "enabled": false }` folds its outputs into `ba-requirements`, giving a
1 BA + 1 UX team.

### 6.3 Project roles and seat instructions

```text
.agent-kit/teams/
├── roles/<role>.md                  the project's role, for every team
├── <workflow>/roles/<role>.md       the role for one team only (wins over roles/)
└── <workflow>/<instructions path>   a seat instruction file, at the path the kit team file names
```

The role search, first hit wins: `.agent-kit/teams/<workflow>/roles/<role>.md`,
`.agent-kit/teams/roles/<role>.md`, then the kit's roles. A project role **replaces** the kit's unless its frontmatter extends it:

```markdown
---
name: Architect (our stack)
extends: kit:architect
---

## Project rules

- What this project adds to the kit's architect role.
```

`extends: kit:<role>` builds on the kit role, `extends: <path from the repo root>` on any file in the
repository, `extends: <file>` on a file in the same folder. A missing target or a loop stops the run.
A new role starts from ak-team's `teams/roles/_template.md`. Every role reads `.agent-kit/stack.md` and
`.agent-kit/product.md` first: product facts go there, not in role files.

## 7. Complete examples

### 7.1 Minimal

About what `/ak-init` writes for a project on a single `main` branch with no CI to mirror (production
then defaults to `main`). Guards that need no config are already active; everything else stays off.

```json
{
  "git": { "branches": { "protected": ["main"], "development": "main" } },
  "qualityGates": { "ci": [] }
}
```

### 7.2 A typical web app (example)

A pnpm, Next.js-style project with a `develop`/`main` flow. The commands are illustrative: use your
project's own scripts.

`.agent-kit/config.json`:

```json
{
  "git": { "branches": { "protected": ["main", "develop"], "development": "develop", "production": "main" } },
  "release": { "requirePassingChecks": true },
  "hooks": { "destructiveCommands": "strict", "attribution": "on", "protectedConfigs": "strict" },
  "guardrails": {
    "devServers": {
      "commands": ["pnpm dev", "next dev", "pnpm start"],
      "ports": [3000],
      "ignoredListeners": ["storybook"]
    },
    "productionDatabases": [
      { "toolPattern": "^mcp__supabase__(execute_sql|apply_migration)$", "projectRefs": ["<production project ref>"] }
    ],
    "protectedConfigs": ["eslint.config.*", ".prettierrc*", ".prettierignore", "tsconfig*.json", "vitest.config.*", "next.config.*"],
    "destructiveCommands": ["pnpm db:reset", "supabase db reset"]
  },
  "qualityGates": {
    "ci": [
      { "name": "lint", "run": "pnpm lint", "parallel": true },
      { "name": "types", "run": "pnpm exec tsc --noEmit", "parallel": true },
      { "name": "test", "run": "pnpm test --run" },
      { "name": "build", "run": "pnpm build" }
    ],
    "skipChecksWhenOnly": ["*.md", "*.png", "*.svg", "docs/**"],
    "endOfTurn": [{ "name": "types", "run": "pnpm exec tsc --noEmit" }],
    "formatCheck": "pnpm exec prettier --check --ignore-unknown",
    "postEdit": [
      { "name": "eslint", "filePattern": "*.ts|*.tsx", "run": "pnpm exec eslint \"$AK_EDITED_FILE\"", "mode": "advise" },
      { "name": "prettier", "filePattern": "*.ts|*.tsx|*.css|*.json", "run": "pnpm exec prettier --write \"$AK_EDITED_FILE\"", "mode": "fix" }
    ]
  },
  "worktrees": { "root": ".claude/worktrees", "killOnCleanup": ["next start", "next dev"] },
  "git": { "codeHealthWorkflow": "Code Health" },
  "review": { "pathChecklists": { "app/api/**": "docs/review/api.md", "supabase/migrations/**": "docs/review/migrations.md" } },
  "context": { "warnTokens": 600000, "stopTokens": 700000 }
}
```

`.agent-kit/config.local.json` (one developer's machine, gitignored):

```json
{
  "guardrails": { "devServers": { "ports": [3001] } },
  "spec": { "fromCodeReminder": true }
}
```

`.claude/settings.json`:

```json
{
  "enabledPlugins": { "ak-core@agent-kit": true },
  "attribution": { "commit": "", "pr": "", "sessionUrl": false }
}
```

### 7.3 A GitLab project

A project on a self-hosted GitLab reached through an SSH alias, with merge-request gates mirrored from
`.gitlab-ci.yml` and the spec pipeline on. On `gitlab.com` the `git` block is not needed: the forge is
detected from `origin`. `run-code-health` is GitHub-only, so no `codeHealthWorkflow`.

`.agent-kit/config.json`:

```json
{
  "git": { "branches": { "protected": ["main", "release/*"], "development": "main" }, "forge": "gitlab", "forgeHost": "gitlab.example.com" },
  "qualityGates": {
    "ci": [
      { "name": "lint", "run": "cd coreApi && yarn lint" },
      { "name": "unit", "run": "cd coreApi && yarn test" }
    ],
    "endOfTurn": [{ "name": "lint", "run": "cd coreApi && yarn lint" }]
  },
  "teams": { "spec-specify": { "seats": { "ux-review": { "model": "sonnet" } } } }
}
```

`.claude/settings.json`:

```json
{
  "enabledPlugins": { "ak-core@agent-kit": true, "ak-team@agent-kit": true, "ak-spec@agent-kit": true },
  "env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" },
  "attribution": { "commit": "", "pr": "", "sessionUrl": false },
  "permissions": { "deny": ["Read(/docs/archive/**)"] }
}
```

Plus `docs/archive/.ignore` holding `*`, and `glab auth login --hostname gitlab.example.com` on each
machine ([docs/setup.md](docs/setup.md) section 12 covers accounts and SSH aliases).

## 8. Checking your configuration

| Command | What it shows |
| --- | --- |
| `ak-config --explain [<key prefix>]` | Every key, its value and where it comes from (kit default, a file, `env HOOK_<NAME> (<where>)`, an old name), with notes for overridden, idle and invalid values; godMode and broken files first |
| `/kit-doctor` (or `ak-doctor`) | Only what needs action: broken config files, godMode on, invalid or old hook switches and config names with their fix, unknown config keys with the closest known one, settings the kit expects, `postEdit` entries that check more than the edited file, whether ak-guard's hooks load (`hooks load`: a canned `git reset --hard` must ask) |
| `ak-config '<jq filter>'` | The effective config as the hooks see it, kit defaults included, e.g. `ak-config '.qualityGates'` |
| `ak-git-sync --print-config` | The branches, protected list and worktree root ak-git resolved |
| `ak-check-all --changed-files --checklists` | The change set and the `review.pathChecklists` entries it touches |
| `ak-resolve-team <workflow> --project . [--team <team file>]` | The resolved team roster, or every validation error. Teams shipped by ak-spec or ak-startup need `--team` with that plugin's `teams/<workflow>/team.json` |
| `ak-switch` | The hook switches, their values and sources; `ak-switch <name> <value>` sets one in `.agent-kit/config.local.json` |

The `ak-*` commands are on the PATH of Claude Code's Bash tool only, so the agent runs them for you. Your own
terminal does not have them; call one by its installed path, for example:

```sh
"$(claude plugin list --json | jq -r '.[] | select(.id == "ak-discipline@agent-kit" and .scope == "user") | .installPath')/bin/ak-doctor"
```

## Glossary

| Term | Meaning |
| --- | --- |
| guard | An ak-guard hook that asks or denies before a tool call |
| check | A command from `qualityGates` the kit runs (the key keeps the older word "gate") |
| hook switch | A `hooks.<name>` key: `"off"`, `"on"` or `"strict"` |
| strict | More of the same check, never a different one |
| sensitive files | Secret files: `.env*`, keys, credentials, `~/.ssh`, `~/.aws` |
| protected configs | Lint, format, type-check, test and build configs you list in `guardrails.protectedConfigs` |
| protected branches | `git.branches.protected` plus the development and production branches |
| development branch | Where work starts and PRs go (`git.branches.development`) |
| production branch | Where releases go (`git.branches.production`) |
| end of turn | When the agent stops and hands back to you |
| kit default | The config the kit ships. Your files override it |
| godMode | One key that turns every guard and check that asks, denies or blocks off |

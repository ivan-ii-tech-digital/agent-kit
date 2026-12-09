# Machine setup

How to get agent-kit working on a machine, in order. Every step matches one line of `ak-doctor`; when you finish, `/kit-doctor` prints no `missing` line, and each `warn` line names its fix (section 11).

There are two kinds of machine:

- **Machine A** — a machine that works on the kit itself. A local kit checkout is the marketplace; plugins load straight from it.
- **Machine B** — every other machine. It installs released versions from the GitHub repository `ivan-ii-tech-digital/agent-kit`; releases live on `main`, the repository's default branch.

## 1. Tools

agent-kit supports Linux and macOS; see `INSTALL.md` Platform status. Install every **required** tool first: without Node.js no hook
starts and every action is allowed, so the kit looks installed but guards nothing. `/ak-init` and `/kit-doctor` list
whatever is missing.

| Tool | Needed for | Linux | macOS |
|---|---|---|---|
| bash >= 4.4 | your `qualityGates` commands, and Claude Code's Bash tool, which runs the skills' commands (required) | ships with the OS | `brew install bash`; Apple's `/bin/bash` is 3.2 and too old, so keep Homebrew first on PATH (`eval "$(brew shellenv)"` in your shell profile) |
| git | everything (required) | `sudo apt install git` | `xcode-select --install` |
| ss / lsof | worktree cleanup and the forgotten-dev-server check | `ss` ships with the OS | `lsof` ships with macOS |
| jq >= 1.6 | `ak-config`, the vet scan and the skills' jq commands (required) | `sudo apt install jq` (1.6+; on an older distro use a jqlang.github.io/jq release) | `brew install jq` |
| gitleaks | kit contributors only: the `secrets` gate of `node scripts/ci-local.ts` (warning; `node scripts/tools.ts` pins one in the primary checkout's `.tools/`, shared by its worktrees) | `node scripts/tools.ts` | `node scripts/tools.ts` (`brew install gitleaks` as a fallback) |
| ripgrep (`rg`) | the `vet-external-agent-content` scans (warning), and for kit contributors the `vet-static` gate of `node scripts/ci-local.ts` (`node scripts/tools.ts` pins one in the primary checkout's `.tools/`, shared by its worktrees; on CI a missing `rg` fails the gate); Claude Code's own `rg` shell function is not a binary and does not count | `sudo apt install ripgrep` | `brew install ripgrep` (kit contributors: `node scripts/tools.ts` first) |
| Python 3 (`python3`) | `/reflect` and `/context-audit` (warning) | `sudo apt install python3` | `xcode-select --install` |
| gh | `merge-pr`, `sync`, `release` | [cli.github.com](https://cli.github.com) | `brew install gh` |
| glab | the same, on a GitLab project (section 12) | `sudo snap install glab`, then `sudo snap connect glab:password-manager-service` | `brew install glab` |
| tmux | ak-team only | `sudo apt install tmux` | `brew install tmux` |
| Node.js >= 24 | every hook and kit command (required): they are TypeScript run by Node's own type stripping | your distro or NodeSource, or nodejs.org / `nvm install 24` | `brew install node` |
| Claude Code >= 2.1.139 | the hooks, registered in exec form (`command` + `args`, no shell) (required) | `claude update` | `claude update` |

Kit contributors need a few more tools (Claude Code, Node.js, Python 3, gitleaks,
ripgrep) to run `node scripts/ci-local.ts`; `CONTRIBUTING.md` in the public repository lists them per OS.

## 2. Repository access (machine B only)

The public repository needs no credentials. A private fork or mirror of the kit needs normal git credentials for its host: Claude Code tries SSH first (a key loaded in the SSH agent, with the host in known hosts) and falls back to HTTPS through the git credential helper.

- SSH: load your key into the SSH agent.
- HTTPS: `gh auth login && gh auth setup-git`.
- To force HTTPS, set `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`.

Installs started from the `/plugin` screen do not fall back between SSH and HTTPS, so use the command line below. `ak-doctor` checks access with `git ls-remote` on the marketplace clone; it never reads `~/.ssh`.

## 3. Register the marketplace (user scope)

Machine A — register the working checkout as a local folder marketplace:

```bash
claude plugin marketplace add <path-to-kit-checkout>
```

Hook script edits there are live in every open session at once, so kit work happens on branches in separate worktrees of the kit, tried with `claude --plugin-dir <worktree>/plugins/<plugin>`. Rollback: `git revert` in the kit, then `/reload-plugins`.

A `hooks.json` change is not live: a sync that lands one leaves open sessions on the old hook registration until `/reload-plugins` or a new session, and meanwhile the fail-closed guards block every Bash call. `ak-git-sync` prints `warning: plugins changed: run /reload-plugins` when the commits it lands change `plugins/*/hooks/`, `plugins/*/.claude-plugin/` or `.claude-plugin/marketplace.json`.

Machine B — register the GitHub repository:

```bash
claude plugin marketplace add ivan-ii-tech-digital/agent-kit
```

With no `#ref` the marketplace follows `main`, the default branch, so other machines only ever see released states. The marketplace name is `agent-kit` on both, so plugin IDs (`<plugin>@agent-kit`) are the same everywhere; a machine registers only one of them.

## 4. Install the bundles (user scope only)

```bash
claude plugin install ak-core@agent-kit
```

`ak-core` is a meta-bundle with no files of its own; its dependency list pulls in and enables
`ak-guard`, `ak-git`, `ak-quality` and `ak-discipline`. Installing those four directly works too.
Add `ak-team@agent-kit`, `ak-spec@agent-kit` and `ak-startup@agent-kit` when a project uses them (they are off by default).

Never pass `--scope project`. Project-scope install rows are keyed by folder path; a linked git worktree then loads the wrong row and hides the user-scope install. `ak-doctor` names each project-scope row that shadows the user-scope install. Delete that row from `~/.claude/plugins/installed_plugins.json`, and run `claude plugin install <plugin>@agent-kit --scope user` if there is no user-scope row. Do not run `claude plugin uninstall --scope project`: it also removes the plugin from that folder's committed `.claude/settings.json`.

## 5. What a project commits

A project's `.claude/settings.json` carries only `enabledPlugins` lines and the empty `attribution` block (no AI attribution in commits or PRs; the object form, since Claude Code before v2.1.281 rejects `"attribution": false` and skips the whole file), plus, with ak-spec, the archive deny rule, for example:

```json
{
  "enabledPlugins": { "ak-team@agent-kit": true, "ak-spec@agent-kit": true },
  "attribution": { "commit": "", "pr": "", "sessionUrl": false },
  "permissions": { "deny": ["Read(/docs/archive/**)"] }
}
```

`"<plugin>@agent-kit": false` turns a default-on bundle off for the project.

With ak-spec the project also commits `docs/archive/.ignore` (the single line `*`). Together they keep agents out of archived spec work; agents read it only through `ak-archive show <id>`, when the user asks. Known gap: a Bash `grep -r` from the repository root still reaches the archive.

It never carries `extraKnownMarketplaces.agent-kit`. A committed entry whose source differs from the user's registration is rejected on every session start with `Cannot add marketplace "agent-kit": its source doesn't match …`. If `ak-doctor` reports one, delete it; keep the rest of the file.

Commit only plugins every machine can install: `ak-doctor` warns (`committed kit plugins`) when `.claude/settings.json` enables an `@agent-kit` plugin the public marketplace does not have. Enable such a plugin in the gitignored `.claude/settings.local.json` or in your user settings instead.

## 6. Turning on ak-team (and ak-startup)

When a project enables `ak-team` and a team has a teammate seat (`/tech.audit` and `/spec.align` always do;
`ak-doctor` names the teams):

1. Start Claude Code inside a tmux session; teammate panes need it (`ak-doctor` warns when `$TMUX` is unset).
2. Add the agent-teams setting to the project's `.claude/settings.json`:

   ```json
   { "env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" } }
   ```

`ak-startup` (business decisions: `/startup.board` and the `startup.*` business-record skills) runs its board as an ak-team team, so a project
that enables it commits both plugin lines (the board's seats are subagents and need neither step above;
ak-team's own teammate teams do):

```json
{ "enabledPlugins": { "ak-team@agent-kit": true, "ak-startup@agent-kit": true } }
```

Install it once per machine with `claude plugin install ak-startup@agent-kit`, which pulls in `ak-team`.

### Custom roles

A project changes a team's roles and seat instructions with files under `.agent-kit/teams/` (committed):

```text
.agent-kit/teams/
├── roles/<role>.md                  the project's role, for every team
├── <workflow>/roles/<role>.md       the role for one team only (wins over roles/)
└── <workflow>/<instructions path>   a seat instruction file, at the path the kit team file names
```

`<workflow>` is the team's name (`spec-specify`, `spec-align`, `spec-tech`, `spec-tech-feature`, `spec-implement`, `spec-challenge`, `spec-from-code`, `tech-audit`,
`team-decide`, `board`). A new role starts from ak-team's `teams/roles/_template.md`. An override **replaces** the kit role unless its
frontmatter says `extends:`:

```markdown
---
name: Architect (our stack)
extends: kit:architect
---

## Project rules

- What this project adds to the kit's architect role.
```

`extends: kit:<role>` builds on the kit's role, `extends: <path from the repo root>` on any file in the
repository, `extends: <file>` on a file in the same folder. The resolver follows the chain and gives the agent
every file to read, in order; a missing target or a loop stops the run. Files in the old place,
`.claude/teams/roles/` and `.claude/teams/<workflow>/`, are not read; the resolver names each one and where to move it.

## 7. No local copies of kit components

A project's own `.claude/skills/<name>/`, `.claude/commands/<name>.md` or `.claude/hooks/<name>.sh` with the same name as a component of an enabled agent-kit plugin wins over the plugin silently. Port any local edit to the kit first (a kit issue or pull request: `/kit-issue`), then delete the local copy. `ak-doctor` lists each clash as `<name>(<plugin>@agent-kit)`.

## 8. Companions

`ak-doctor` prints one `companion:<name>` line per recommended third-party plugin or skill (ak-discipline
`data/companions.json`): `ok` when it is installed, enabled and current, else `warn` with the exact install or
update commands. They are recommendations, never prerequisites: the doctor installs nothing, and a companion
line never makes it exit 1. Have the `vet-external-agent-content` skill scan a companion's source before its first install.
A project trims an entry with `"companions": { "<name>": false }` in `.agent-kit/config.json`, or adds its own
(shown as unvetted).

## 9. Project profile

Every key, hook switch and environment variable, with examples: [CONFIGURATION.md](../CONFIGURATION.md).

A project describes itself in `.agent-kit/config.json` (committed) and optionally `.agent-kit/config.local.json` (gitignored, per machine). Each must be a valid JSON object; a file that is not is skipped and named, and the kit default and the other file apply. The config is found walking up from the working folder to the first folder holding either file, never above the git top level; a linked worktree without its own `config.local.json` reads the primary checkout's. Known top-level keys: `godMode`, `hooks`, `git`, `release`, `guardrails`, `qualityGates`, `worktrees`, `review`, `teams`, `companions`, `context`, `spec`, `reflect` (each plugin README names the keys it reads; CONFIGURATION.md lists every key and the old names, read until the next release). Hooks ignore unknown keys and the team resolver warns about them; `ak-doctor` names each unknown key, nested ones too (`git.forgeHots`), with the closest known key ("did you mean `git.forgeHost`?"). A key absent from the kit default and the project does nothing; `ak-config --explain` shows every value and its source.

`/ak-init` (ak-discipline) scaffolds this side in a new project: it creates `.agent-kit/config.json`
(with `qualityGates.ci` proposed from the project's CI config on your yes: the PR or merge-request jobs that
run on a developer machine, listing the CI-only ones it leaves out),
`product.md` and `stack.md` when absent, adds the `enabledPlugins` lines (and the §6 setting for
`ak-team`; the §5 archive deny rule and `docs/archive/.ignore` for `ak-spec`) to
`.claude/settings.json` without overwriting existing values, sets the §5 `attribution` block, prints the §3–§4 commands and runs
`ak-doctor`.

### Branch strategy

`git.branches` names the branch work starts from and PRs target (`development`) and the branch releases
promote to (`production`). `/ak-init` proposes it from `origin`: development = the remote's default branch
(`origin/HEAD`), production = a separate `main` or `master` when origin has one; it writes the key on your
yes. Without the key the kit takes `origin/HEAD`, else the first `git.branches.protected` name, else `main`, and
production is `main`. Set it by hand in `.agent-kit/config.json`:

```json
{ "git": { "branches": { "development": "develop", "production": "main" } } }
```

`ak-doctor`'s "working branch" line shows the development branch the kit takes and warns when `git.branches.protected`
names another one first. With a protected branch, `/ak-init` offers `ak-branch-guard install` (ak-git): git hooks that
keep those branches protected outside Claude Code too; `ak-doctor`'s "branch guard" line warns while they are not current.

Kit skills pin model aliases (`haiku` for script runners, `sonnet` for judgment skills, `opus` for the
team, pipeline and audit skills), not full model IDs. A project remaps what an alias resolves to via
`ANTHROPIC_DEFAULT_HAIKU_MODEL` / `ANTHROPIC_DEFAULT_SONNET_MODEL` / `ANTHROPIC_DEFAULT_OPUS_MODEL` in the `env`
block of its `.claude/settings.json`.

## 10. Orca (only when `teams.useOrca` is true)

`$ORCA_CLI_COMMAND --version` (default `orca-ide --version`) must answer. Start Orca, or set `ORCA_CLI_COMMAND` to the Orca CLI path.

## 11. Check

Run `/kit-doctor` in a project session. The kit's `ak-*` commands are on the PATH of Claude Code's Bash tool only, not of your own terminal; there, run `ak-doctor` by its path ([CONFIGURATION.md](../CONFIGURATION.md) section 8) from the project root. Exit code 1 means at least one line says `missing`; `warn` lines never change it.

Two `warn` lines are about your user settings, which the kit never writes: "auto-compact off" and "idle
compaction off" (only when the context-limit hook is on) recommend `"autoCompactEnabled": false` and `"idleCompaction": false` in `~/.claude/settings.json`
(`$CLAUDE_CONFIG_DIR/settings.json` when that is set).

## 12. GitLab projects

The kit reads the forge from the project's `origin` URL (after `insteadOf` rewrites): a `gitlab.com`
host, also a `gitlab.com-<account>` SSH alias, is GitLab, and `ak-forge` (behind `/commit-pr`,
`/merge-pr`, `/release`, `/spec.implement`) calls `glab` instead of `gh`. Another host is GitLab when
`glab auth status --hostname <host>` succeeds, else GitHub; a self-hosted GitLab reached through an SSH
alias sets `"git": {"forge": "gitlab", "forgeHost": "<API host>"}` in `.agent-kit/config.json`
(`/ak-init` shows the forge it detects and writes `git.forge` for a self-hosted GitLab host). Merges follow the project's own merge method and squash option;
`/run-code-health` is not available on GitLab yet.

1. Install glab (table in section 1). The Linux snap keeps the token in the system keyring only after
   `sudo snap connect glab:password-manager-service`; without it the token lands in a plain file.
   Connect before step 2: a login made earlier stays in the plain file until you log in again. The
   snap has its own `/tmp` and cannot open top-level hidden folders in your home (`~/.ssh`); project
   folders, `.git/` and `.agent-kit/` included, are readable. Give glab a file under `/tmp` (the
   session scratchpad) or outside your home through stdin (`--description-file - < file`), not by path.
2. `glab auth login`, for `gitlab.com` or your host; `glab auth status` shows the account. glab keeps
   **one login per host**: with two accounts on the same host, glab works as the one logged in, and
   `ak-doctor` warns when that account cannot read the project.
3. One SSH key per account, each behind a host alias in `~/.ssh/config`:

   ```sshconfig
   Host gitlab.com-<account>
     HostName gitlab.com
     User git
     IdentityFile ~/.ssh/id_ed25519_<account>
     IdentitiesOnly yes
   ```

   Then let git pick the key and the commit email per group in `~/.gitconfig` (git 2.36+), so plain clone URLs
   work as well:

   ```gitconfig
   [url "git@gitlab.com-<account>:<group>/"]
     insteadOf = git@gitlab.com:<group>/
     insteadOf = https://gitlab.com/<group>/
   [includeIf "hasconfig:remote.*.url:git@gitlab.com-<account>:<group>/**"]
     path = ~/.gitconfig-<account>
   [includeIf "hasconfig:remote.*.url:git@gitlab.com:<group>/**"]
     path = ~/.gitconfig-<account>
   [includeIf "hasconfig:remote.*.url:https://gitlab.com/<group>/**"]
     path = ~/.gitconfig-<account>
   ```

   with `~/.gitconfig-<account>` holding that account's `[user]` `email = <commit email>`. The last two
   `includeIf` lines cover a clone made with the plain SSH or HTTPS URL: git stores the URL as typed
   and rewrites it only when it connects. `git config user.email` in the project shows which one applies.

Several GitHub accounts: set `github.user` per folder tree ([CONFIGURATION.md](../CONFIGURATION.md) section 2,
"Which GitHub account").

## Updates (machine B)

Updates are deliberate; auto-update stays off:

```bash
claude plugin marketplace update agent-kit      # follows the main branch tip
claude plugin update <plugin>@agent-kit         # moves only when that bundle's version changed
```

Then `/reload-plugins` or start a new session. `/kit-update` does both steps for every enabled kit plugin
that is behind, shows each CHANGELOG range and runs `ak-doctor`; `/kit-update check` only reports.

Found a kit bug, or have an idea or a question for the kit? `/kit-issue <what happened>` sorts it, adds
the plugin versions and `ak-doctor` lines, and files it to `ivan-ii-tech-digital/agent-kit` only on your yes.

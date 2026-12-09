# Install

agent-kit installs two ways:

- **As Claude Code plugins** ([Claude Code](#claude-code)): the whole kit, with its hooks, commands and
  skills. This is the way the kit is built and tested for.
- **As skills only** ([Skills CLI](#skills-cli)): copies the kit's `SKILL.md` folders into the skills
  folder of Claude Code or another agent. No hooks and no kit commands come with them, so only the eleven
  skills listed there work on their own.

## Platform status

| OS | Status |
|---|---|
| Linux | Supported: the full test suite runs in CI on every change. |
| macOS | Supported: the full test suite runs on macOS before every release that changes the plugins' code. |

## Requirements

Install these before the plugins. `/kit-doctor` (and `/ak-init`) checks every line and names the fix.

| Tool | Needed for | Linux | macOS |
| --- | --- | --- | --- |
| Claude Code 2.1.139+ | the hooks, which it starts as `node` directly, with no shell (required) | `claude update` | `claude update` |
| Node.js 24+ | every hook and kit command: they are TypeScript run by Node.js (required) | your distro, NodeSource, or `nvm install 24` | `brew install node` (24 or newer) |
| git | everything (required) | `sudo apt install git` | `xcode-select --install` |
| bash 4.4+ | your quality-gate commands, and Claude Code's Bash tool, which runs the skills' commands (required) | ships with the OS | `brew install bash`, Homebrew first on PATH (below) |
| jq 1.6+ | `ak-config` and the skills' jq commands (required) | `sudo apt install jq` | `brew install jq` |
| gh | opening, merging and syncing pull requests on GitHub | [cli.github.com](https://cli.github.com) | `brew install gh` |
| glab | the same on GitLab | `sudo snap install glab` | `brew install glab` |
| Python 3 (`python3`) | `/reflect`, `/context-audit` (optional) | `sudo apt install python3` | `xcode-select --install` |
| ripgrep (`rg`) | the `vet-external-agent-content` scans (optional) | `sudo apt install ripgrep` | `brew install ripgrep` |
| tmux | teammate panes in `ak-team` (optional) | `sudo apt install tmux` | `brew install tmux` |

Without Node.js 24+ the kit looks installed but does not work: the sensitive-files and protected-branch
guards fail closed and block every edit and Bash command, and every other hook checks nothing.

**macOS.** Apple's `/bin/bash` is 3.2, too old for the kit. After `brew install bash`, keep Homebrew first on
PATH: add `eval "$(brew shellenv)"` to your shell profile. If you install a versioned Node.js formula
(`node@24`), Homebrew does not link it; put its `bin` folder on PATH as `brew` tells you.

**GitLab.** The kit picks the forge from the `origin` URL. For a self-hosted GitLab, several accounts on
one host, or SSH host aliases, see section 12 of [docs/setup.md](docs/setup.md).

## Claude Code

### Command line

Once per machine:

```sh
claude plugin marketplace add ivan-ii-tech-digital/agent-kit
claude plugin install ak-core@agent-kit
```

Or the same inside a Claude Code session, sent as two separate messages:

```text
/plugin marketplace add ivan-ii-tech-digital/agent-kit
/plugin install ak-core@agent-kit
```

The marketplace is named `agent-kit` and follows the `main` branch, where releases land. `ak-core` has no
files of its own: installing it pulls in and enables the four default plugins, `ak-guard`, `ak-git`,
`ak-quality` and `ak-discipline`. You can install those four one by one instead.

### Desktop app

In the Claude Code Desktop app, open the **Code** tab and type the two `/plugin` commands above into the
prompt box, one message each. Then run `/kit-doctor` there once: the app must find Node.js 24+, git and
bash on its own PATH, which can differ from your terminal's.

### User scope only

Install at user scope, the default. Never pass `--scope project`: a project-scope install is recorded
against the project's folder path, so a git worktree of the same project (another folder) loads the wrong
entry and hides the user-scope install. `/kit-doctor` names each project-scope row that shadows the user-scope install.
Delete that row from `~/.claude/plugins/installed_plugins.json`, and run
`claude plugin install <plugin>@agent-kit --scope user` if there is no user-scope row. Do not run
`claude plugin uninstall --scope project`: it also removes the plugin from that folder's committed
`.claude/settings.json`.

### Optional plugins

`ak-team`, `ak-spec` and `ak-startup` are off by default: after an install they stay disabled until a
project enables them. Install each once per machine (dependencies come along):

```sh
claude plugin install ak-team@agent-kit      # agent teams, codebase audit, decision review
claude plugin install ak-spec@agent-kit      # the spec pipeline; pulls in ak-team
claude plugin install ak-startup@agent-kit   # business decisions; pulls in ak-team
```

Then enable them in the project's committed `.claude/settings.json` (`/ak-init` adds these lines for the
ones you pick):

```json
{ "enabledPlugins": { "ak-team@agent-kit": true, "ak-spec@agent-kit": true } }
```

The same file turns a default plugin off for one project: `"ak-git@agent-kit": false`. Teams with teammate
panes (`/tech.audit`, `/spec.align`, `/spec.specify`) also need Claude Code started inside tmux and
`"env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" }` in that file; `/ak-init` adds the setting when you
pick `ak-team`. `/spec.implement` needs the third-party `security-audit` plugin; `/kit-doctor` names it with
the other recommended companions and their install commands.

### Set up a project

In each repository, start Claude Code and run:

```text
/ak-init
/kit-doctor
```

`/ak-init` writes `.agent-kit/config.json` (proposing the branch strategy from `origin` and the quality
gates from your CI config, both on your yes), `.agent-kit/product.md` and `stack.md`, the `.gitignore`
lines, the `.claude/settings.json` lines and the `CLAUDE.md` imports, and on your yes
`docs/constitution.md`. It adds to existing files and keeps the project's own values there; the one value
it sets is the `attribution` block, which keeps AI attribution out of commits and pull requests. Commit what it wrote so every
machine gets the same rules; [CONFIGURATION.md](CONFIGURATION.md) explains each key.

`/kit-doctor` prints one line per check: `ok`, `warn` or `missing`, each with its fix. No `missing` line
means the machine and the project are ready.

### You should now see

Hooks fail open, so a kit that loaded no hooks looks the same as a working one until you check. Two checks:

1. The doctor. In a session, `/kit-doctor`; from your own terminal, call it by its installed path (the `ak-*`
   commands are on the PATH of Claude Code's Bash tool only):

   ```sh
   "$(claude plugin list --json | jq -r '.[] | select(.id == "ak-discipline@agent-kit" and .scope == "user") | .installPath')/bin/ak-doctor"
   ```

   It prints lines such as:

   ```text
   ok  Node.js >= 24 — v24.19.0
   ok  Claude Code >= 2.1.139 — Claude Code 2.1.334
   ok  hooks load — ak-guard's hooks/main.mjs ran its careful check: git reset --hard -> ask (<ak-guard install path>)
   ```

   with no `missing` line.

2. One guard ask. In a scratch repository (`git init scratch && cd scratch && git commit --allow-empty -m x`),
   start Claude Code and ask it to run `git reset --hard`. Claude Code asks you first, with the reason
   `[careful] git reset --hard discards local changes irrecoverably. …`. If the command runs without asking,
   the hooks did not load: run the doctor.

### Update

Nothing updates on its own. In a session:

```text
/kit-update          # updates every enabled kit plugin that is behind, shows each CHANGELOG range, runs the doctor
/kit-update check    # only reports what is behind
/kit-update all      # updates every user-scope plugin, from every marketplace, then runs the doctor
```

Or from a shell:

```sh
claude plugin marketplace update agent-kit    # fetch the latest release
claude plugin update ak-guard@agent-kit       # once per plugin; moves only when its version changed
```

Then run `/reload-plugins` or start a new session. Each plugin's changes are in its
`plugins/<plugin>/CHANGELOG.md`.

## Skills CLI

The [Skills CLI](https://skills.sh) copies skills from a repository into the skills folder of Claude Code
and many other agents:

```sh
npx skills add ivan-ii-tech-digital/agent-kit
```

It finds every kit skill (`plugins/*/skills/*/SKILL.md`); without flags it asks which ones to install and
for which agents.
`--list` shows them without installing, `--skill <name>` picks one (repeat it for more), `--agent <agent>`
picks the agent, and `--global` installs for your user instead of the current project. Each skill's whole
folder is copied, and the CLI records the install in `skills-lock.json` at the project root.

What you get is the skill's own folder. The kit's hooks, its `ak-*` commands and the files a plugin ships
beside its skills (team roles, templates) do not come along, so most kit skills need the plugin. These work
alone; the `standalone-skills` gate copies each one by itself, with no kit command on the PATH, and checks it:

| Skill | On its own | What the plugin adds |
| --- | --- | --- |
| `clarify-first`, `fixing-found-bugs`, `aside` | everything | nothing |
| `code-review-semantic` | every review rule; the change set from `git diff --name-only <base>...HEAD` plus uncommitted and untracked files | `ak-check-all`'s change set and the per-path checklists (`review.pathChecklists`) |
| `loop-check` | every rule; loop state in `.agent-kit/state/loop-<name>.md` | the work-state file and steps of `ak-state` / `/ak-save` |
| `worktree-coordination` | every rule | the session-start cleanup of landed worktrees |
| `vet-external-agent-content` | the read-everything rule and the scan script (needs Node.js 24+, `rg` and `jq`) | nothing |
| `implementation-from-spec` | every rule | `ak-change-progress`, `/spec.tech`, `/spec.align` |
| `startup.doc`, `startup.record`, `startup.brand` | everything, with their reference files in the skill folder; they follow `clarify-first`, so install it beside them | nothing (the other `startup.*` skills need ak-startup) |

Every other skill needs its plugin: they run kit commands (`ak-forge`, `ak-check-all`, `ak-doctor`, `ak-state`,
`ak-resolve-team`, ...) or read files from the plugin folder. That includes the rest of ak-git, ak-spec and
ak-startup, all of ak-team, and `/ak-init`, `/kit-doctor`, `/kit-update`, `/kit-issue`, `/ak-save`, `/ak-resume`,
`/ak-status`, `/reflect`, `/memory-hygiene`, `/check-all` and `/context-audit`.

`aside` and the `startup.*` skills are written for Claude Code: they read their argument from `$ARGUMENTS`, and
`aside` is marked to run only when you type it. `vet-external-agent-content` and the `startup.*` skills name their own files
as `${CLAUDE_SKILL_DIR}/...`, which Claude Code fills in with the skill's folder. Another agent may handle either
differently.

Do not add these copies to a project that also has the kit plugins enabled: a project's own
`.claude/skills/<name>/` wins over the plugin's skill of the same name, so the copy would hide later fixes.
`/kit-doctor` lists each such clash.

## Uninstall

| What | Command |
| --- | --- |
| The default set | `claude plugin uninstall ak-core@agent-kit`, then `claude plugin prune` to remove the four plugins it pulled in (a plugin you installed by name stays: uninstall it by name) |
| One plugin | `claude plugin uninstall <plugin>@agent-kit`, then `claude plugin prune` for dependencies nothing else needs |
| One project only | `"<plugin>@agent-kit": false` under `enabledPlugins` in the project's `.claude/settings.json` |
| The marketplace | `claude plugin marketplace remove agent-kit`, after uninstalling its plugins |
| A wrong project-scope install | delete its row from `~/.claude/plugins/installed_plugins.json` |
| Skills CLI copies | `npx skills remove <skill> ...` with the same `--agent` / `--global` flags as the install |

Inside a session, `/plugin` opens the same actions in a menu.

### What stays behind

Uninstalling removes the plugins' own files. The kit also writes files in your projects, and those stay
until you delete them:

- `.agent-kit/`: `config.json`, `config.local.json`, `product.md`, `stack.md`, custom team roles in
  `teams/`, and `state/`: saved work states (`/ak-save`) and the quality-gate results in `state/checks/`.
- `.claude/settings.json`: the `enabledPlugins` lines, the `attribution` block, with ak-spec the
  `Read(/docs/archive/**)` deny rule, with ak-team the `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` setting.
- The `CLAUDE.md` import lines (`@.agent-kit/product.md`, `@.agent-kit/stack.md`, `@docs/constitution.md`)
  and `docs/constitution.md` when you let `/ak-init` create it.
- `.gitignore` lines: `.agent-kit/config.local.json`, `.agent-kit/state/`, `.claude/worktrees/`, and with
  ak-startup `docs/business/raw/`.
- The documents the skills wrote: `docs/changes/`, `docs/phases/`, `docs/archive/` (with its `.ignore`
  file), `docs/tech-audit/`, `docs/decisions/`, `docs/business/`.
- Agent worktrees under `.claude/worktrees/` (the `worktrees.root` setting) that were not cleaned up, and in
  each linked worktree the links to the main checkout's `.claude/settings.local.json` and
  `.agent-kit/config.local.json`.

Outside the projects, the hooks keep small per-session files in the temp folder (`$TMPDIR`):
`agent-kit-edited-<session>*.txt`, `agent-kit-stop-<session>.*` and `agent-kit-context-warned-<session>*`, and
`ak-forge` caches the GitHub login of an SSH `origin` in `ak-forge-ssh-*`. Uninstalling does not remove them; the system's temp cleanup does, or delete them by hand.

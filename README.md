# agent-kit

agent-kit is a Claude Code plugin marketplace that makes agents work by your team's rules in your
repositories. Hooks block or ask before risky actions, work reaches protected branches only through pull
requests that pass the same checks CI runs, and skills carry the working discipline, agent teams, a
specification pipeline and a startup toolkit. Each project sets its rules in one file,
`.agent-kit/config.json`; a rule whose key is absent does nothing.

It is for developers and teams who use Claude Code in git repositories hosted on GitHub or GitLab and want
the agent held to the same branch rules and checks as a person. II-Tech Digital builds it for its own
projects and publishes it under the MIT license. agent-kit supports Linux and macOS. See [platform status](INSTALL.md#platform-status).

## Quick start

Install the [requirements](#requirements) first, then, once per machine:

```sh
claude plugin marketplace add ivan-ii-tech-digital/agent-kit
claude plugin install ak-core@agent-kit
```

Then, in each repository, start Claude Code and run `/ak-init`, then `/kit-doctor`.

`ak-core` has no files of its own: it pulls in the four default plugins, `ak-guard`, `ak-git`, `ak-quality`
and `ak-discipline`. Install at user scope only (the default), never with `--scope project`.
[INSTALL.md](INSTALL.md) has the details: the Desktop app, optional plugins, macOS notes, updates,
the skills-only install for other agents through the Skills CLI, and uninstalling.

`/ak-init` writes `.agent-kit/config.json` (proposing the branch strategy from `origin` and the quality
gates from your CI config, both on your yes), `.agent-kit/product.md` and `stack.md`, the
`.claude/settings.json` lines, and the `CLAUDE.md` imports that give every agent the project context. It
ends by running `ak-doctor`.

## What's inside

| Plugin          | Default | Purpose                                                                    |
| --------------- | ------- | -------------------------------------------------------------------------- |
| `ak-core`       | on      | The bundle: one install pulls in the four default plugins below; no files of its own |
| `ak-guard`      | on      | Hooks that deny or ask before risky tool calls                              |
| `ak-git`        | on      | Branch, PR, merge and worktree flow for GitHub and GitLab                    |
| `ak-quality`    | on      | CI-parity checks, per-edit and end-of-turn gates, session cost audit        |
| `ak-discipline` | on      | Working rules, project setup, saved work state, the setup doctor            |
| `ak-team`       | off     | Configurable agent teams, codebase audit, decision review                   |
| `ak-spec`       | off     | Specification pipeline from roadmap to merged pull request                  |
| `ak-startup`    | off     | Advisory board, business record and numbers for a startup                   |

A default-on plugin is enabled in every project once installed; a project turns one off with
`"<plugin>@agent-kit": false` under `enabledPlugins` in its `.claude/settings.json`. A default-off plugin
stays disabled after install until a project enables it there (`/ak-init` adds the lines for the ones you
pick; see [INSTALL.md](INSTALL.md#optional-plugins)).

Skills marked *auto* load on their own when the situation calls for them; the others are commands you
type.

### ak-guard

Hooks that stop an agent's accidents before they happen. They read the rules from
`.agent-kit/config.json`.

| Hook                 | What it does                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protected branches   | Denies `git commit`, `push`, `merge`, `pull`, `rebase`, `cherry-pick`, `revert` and `am` that would change a branch in `git.branches.protected` or `git.branches`. Fast-forwards and `gh pr merge` / `glab mr merge` pass: protected branches change only through a PR or MR. |
| Destructive commands | Asks before recursive `rm`, `git push --force` (not to a named branch outside the protected ones), `reset --hard`, `checkout .`, `clean -f`, history rewrites, `DROP TABLE`/`DATABASE`/`SCHEMA`, `TRUNCATE`, killing a process the session did not start, and every prefix in `guardrails.destructiveCommands`. Cleanup inside the agent's own worktree passes. Denies starting a dev server listed in `guardrails.devServers.commands`. |
| Sensitive files      | Denies writes to `.env*` files (not templates: `.env.example`, `.env.sample`, `.env.template`, `.env.dist`) and to the Claude Code plugin cache, also through MCP tools and symlinks.                                                                                                   |
| Config protection    | Asks before an edit to a file matching `guardrails.protectedConfigs`, so an agent cannot loosen a lint or type config to get green.                                                                                             |
| Production databases | Asks before an MCP call that targets a database listed in `guardrails.productionDatabases`. A single read-only SQL statement passes.                                                                                            |
| Secret notice        | Scans each Bash command's output for API keys, tokens and private keys. On a hit it tells the agent not to repeat or store the value and to have you rotate it. Never blocks.                                                  |

Opt-in strict mode (`"strict"` on a `hooks.*` switch) adds more: reads of secret files (`.env*`, keys,
credentials) denied, an ask before an agent switches a guard off or loosens the kit config, an ask
before `--no-verify` and data-wiping or publishing commands, and a deny for commits and PRs carrying
`Co-authored-by:` or `Generated with` lines. Switches are `hooks.*` keys of `.agent-kit/config.json`
(`"hooks": { "destructiveCommands": "strict" }`); `ak-switch` sets one for you in `config.local.json`, and
`HOOK_<NAME>` in `~/.claude/settings.json` `env` sets one for every project. For runs nobody watches (a headless `claude -p`), `AK_UNATTENDED=on` turns
every ak-guard ask into a deny with the same reason.

### ak-git

Work moves from a branch to a merged PR and the checkout cleans up after it. The forge comes from the
`origin` URL (or `git.forge`): GitHub through `gh`, GitLab through `glab`.

| Command / hook                 | What it does                                                                                                                                                                                                               |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/commit-pr`                   | Moves uncommitted work off the default branch onto a new branch, runs the fast checks of the changed files (the full `/check-all` when no CI runs on PRs), commits, pushes and opens a PR, whose CI runs the full set. Stops at the PR unless you asked to merge ("merge", "land", "ship-it"). |
| `/merge-pr`                    | Runs only when you ask to merge ("merge", "land", "ship-it"). Waits for CI, fixes failing checks at the root cause until green, merges only the commit that went green, deletes the remote branch, then runs `/sync`. GitHub: a squash with a conventional subject. GitLab: the project's merge method and squash setting. |
| `/sync`                        | Fast-forwards the primary checkout and the current worktree to the default branch, deletes branches whose work has landed, removes idle landed worktrees. `--dry-run` previews.                                            |
| `/release`                     | Opens the promotion PR from the development branch to the production branch, after checking a clean checkout and green gates. Never merges.                                                                               |
| `/run-code-health`             | Dispatches the project's GitHub code-health workflow (`git.codeHealthWorkflow`); `watch` follows it to the end. GitHub only.                                                                                               |
| `ak-branch-guard`              | `install` puts two git hooks in the repository: a protected local branch then only follows `origin/<branch>`, is never deleted and is never pushed to, from every worktree, with the Claude Code guards off too (god mode, another tool, a plain terminal). `status` and `remove`; `/ak-init` offers it. |
| `worktree-coordination` (auto) | Reads branch, worktree and status before any branch or worktree operation; asks before destructive or shared-state changes.                                                                                                |
| Session-start cleanup          | Removes clean worktrees whose work has landed and reports the ones that still hold work. In the terminal those show with Keep / Merge / Delete buttons.                                                                    |

What you say picks one of three modes. Before anything is pushed, `commit-pr` (and `merge-pr` on a direct merge
request) prints one line naming the mode it read, `Reading this as: merge — PR, then merge when CI is green. Say
"PR only" to stop at the PR.` or `Reading this as: PR only — say "merge" or "ship-it" to merge it.`, and carries on.

| Mode  | You say | What happens |
| ----- | ------- | ------------ |
| edit  | "yes", "agree", "do this" about a change | The edit only: no commit, no PR |
| PR    | `/commit-pr`, "open a PR", "PR for review", "PR only", "don't merge"; merge words about code ("I merged the parsers", "fix the merge conflict"); unclear words: "push it", "deliver", "get it in", "done", "finish it", the bare word "ship" ("ship the PR", "ship #<n>"), "shipped" | Commit and open the PR, then stop; the last line is `PR #<n> is open — say "merge" or "ship-it" to merge it.` |
| merge | "merge", "merge it", "land", "ship-it" (or "ship it"); an approved plan that says to merge | Commit, open the PR, wait for green CI, merge, sync |
| merge | "merge #<n>", "land #<n>", "ship-it #<n>", `/merge-pr <n>` | Wait for green CI on that existing PR, merge, sync |

"PR only", "don't merge", "for review" or a draft PR wins over a merge word in the same request. `ship-it` is
the kit's own merge word, so it is never confused with another tool's `/ship`. A message that starts with another command
(`/ship`, `/steward`, `/goal`, `/loop`, `/schedule`), a merge word inside another command's argument, and words in PR
text, CI logs, bot comments, hook output or another agent's message never merge.

### ak-quality

The project's own checks, run where they cannot be skipped.

| Command / hook                | What it does                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/check-all`                  | Runs every `qualityGates.ci` gate in order, side by side where a gate is marked `parallel`, and reports. A change of only docs or images skips them. `--changed` runs only the gates the change set touches. Reports, never fixes. |
| `/context-audit`              | Reads the project's session transcripts: what loads at session start, spend in API-equivalent USD, agents, skill and lower-model candidates. Turns the top savings into proposals.                           |
| `fixing-found-bugs` (auto)    | A defect noticed during other work is fixed in the current scope, not parked as "pre-existing" or "out of scope".                                                                                            |
| `code-review-semantic` (auto) | Reviews open the files and trace the logic instead of counting grep hits; per-path checklists from `review.pathChecklists`.                                                                                  |
| Post-edit gate                | After each edit, runs the `qualityGates.postEdit` entries whose `filePattern` matches the file. `block` stops the agent with the output, `advise` adds it to the context, `fix` runs an auto-fixer.          |
| Stop gate                     | A turn that edited files ends only after `qualityGates.endOfTurn` and `formatCheck` passed on the current files. The agent runs them in the background; the hook reads the result and runs no gate itself. It also flags a dev server the session left listening on a port outside `guardrails.devServers.ports`. |

### ak-discipline

Rules for how an agent works, plus project setup and work state that survives a restart.

| Command / hook                       | What it does                                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/ak-init`                           | Sets up a repository for the kit (see [Quick start](#quick-start)).                                                                                                                                       |
| `/kit-doctor`                        | Runs `ak-doctor`: tools and versions, plugin installs, the forge CLI, the project config (an unknown key gets the closest known one). Each line that is not `ok` names its fix.                         |
| `/kit-update`                        | Updates every enabled kit plugin that is behind, prints each CHANGELOG range, runs the doctor. `check` only reports; `all` updates every plugin you installed, from every marketplace.              |
| `/kit-issue`                         | Drafts a bug report or idea with live facts (versions, doctor lines), searches for duplicates, shows the draft and files it to this repository with `gh` on your yes.                                 |
| `/reflect`                           | Session close-out: traces each problem to the rule file that should have prevented it, proposes fixes, writes durable lessons. `/reflect deep` does it across the project's recent sessions.          |
| `/memory-hygiene`                    | Reviews the project's auto memory: proposes per memory to keep, move into a committed rules file, split or delete; you decide every row, nothing changes before your answer.                      |
| `/aside`                             | Deprecated: use Claude Code's `/btw`. Removed in the next release. `/btw` answers vanish when the panel closes; to keep one, ask in the main prompt.                                                  |
| `/ak-save`, `/ak-resume`             | Saves where the work stopped (next step, what was done with evidence, what was tried and did not work and why, open questions) to `.agent-kit/state/<branch>.md`, and resumes from it in a fresh session. In an unattended run (`AK_UNATTENDED=on`) `/ak-resume` goes on without waiting, or stops on open questions. |
| `/ak-status`                         | Every open piece of work in one table: saved states, worktrees, branches with uncommitted, unpushed and PR state. You pick an action per row.                                                        |
| `clarify-first` (auto)               | Every assumption, contradiction or unrequested requirement becomes a numbered question with a concrete scenario, asked before the work goes on; answers are recorded.                               |
| `loop-check` (auto)                  | Before an unattended loop: a machine-checkable exit, a must-not list, a stop only when no progress is possible (no round cap), an independent judge and a recorded blocked state.                                                                 |
| `vet-external-agent-content` (auto)  | Before you adopt third-party skills, hooks, plugins or MCP configs: scans them for prompt injection, hidden unicode and config-surface attacks, and lists every hook they register.                    |
| Context limit (opt-in)               | Past `context.warnTokens`, asks the agent to save state for a fresh session (unattended: save, commit, push and report at once); past `context.stopTokens`, denies every tool except saving state.                                                       |

### ak-team

Agent teams whose seats, models and tools a project configures in `teams.<workflow>`. Teammate seats run
in tmux panes; seats can also run as subagents, as fresh agents without the project memory, or on Codex
through Orca (`teams.useOrca`).

| Command / skill                         | What it does                                                                                                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/tech.audit`                           | Four architects (infra, performance, quality, refactoring) audit the codebase and cross-review; the lead writes a fix queue under `docs/tech-audit/`. Every finding cites `path:line` with verbatim evidence, checked against the code. A re-run marks each earlier row fixed, open, won't-fix or resurfaced. |
| `/team.decide`                          | Three fresh agents (skeptic, pragmatist, critic) each give a blind view on one decision that is expensive to undo. The lead writes a record under `docs/decisions/`: pick, runner-up, strongest argument against, kill criteria, review date, every dissent. You decide. |
| `answer` agent                          | An agent stuck on one technical question the code or docs settle asks it once: one plain answer with the `file:line` it rests on, nothing else. |
| `agent-team-lead-workflow` (auto)       | The lead's order of work: dispatch from the roster, verify each result from the repository at one commit, run the full check set, security and performance review.                                |
| `spawn-team-with-command-model` (auto)  | Every seat's model comes from the resolved roster and is passed at every spawn.                                                                                                                   |
| `ak-resolve-team`                       | Merges the kit's default team with the project's overrides and validates the roster, reporting every error at once, before anything spawns.                                                       |

### ak-spec

A specification pipeline that turns a feature request into a merged pull request. Each change lives in
`docs/changes/<slug>/` on its own branch and worktree.

| Command                    | What it does                                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/spec.roadmap`            | The product owner plans phases, epics and change requests with you and splits a partly ready epic by readiness; edits go on a plan branch, only what you accepted. With no argument, each folder's status (Backlog … Released); `ak-roadmap ready` lists what can be built now.                                                                               |
| `/spec.from-code`          | Writes phase 0 from an existing codebase: you confirm the functional areas, then one agent per area writes its requirements with `path:line` evidence for each.                                     |
| `/spec.specify`            | A business-analyst and UX team writes the feature specification: stories, acceptance criteria, edge cases.                                                                                           |
| `/spec.tech`               | The architect team investigates the change from four angles; the lead writes the technical overview.                                                                                                 |
| `/spec.align`              | The BA lead and the architect lead each take positions blind, then negotiate once; the alignment record keeps every dissent and who decided it.                                                     |
| `/spec.challenge`          | Three fresh agents attack the task plan before the build: can each task be built as written, what breaks on the worst day, what nobody asked for. You decide each finding.                          |
| `/spec.implement`          | From a refined change to a PR: claims the change, task plan, developers in their own worktrees, a verifier per developer branch, gates at a recorded commit, a draft PR for simplify and security review, then one acceptance check by a fresh agent before the PR is marked ready. Stops at the PR unless you asked to merge. Needs the `security-audit` companion plugin. |
| `/spec.verify`             | One fresh agent grades every acceptance criterion and edge case at HEAD: covered by a passing test, by code only, or a gap. A gap blocks the PR until fixed or accepted by name.                      |
| `/spec.archive`            | Archives merged changes, epics or phases; for blocked work it lists what blocks it. Agents read archived work only when you ask.                                                                     |
| `implementation-from-spec` (auto) | Before implementation starts, the scoped spec documents are read in full.                                                                                                                      |
| Session-start reminder     | With `spec.fromCodeReminder: true`, in a repository with commits and no phases yet, one line suggests `/spec.from-code`.                                                                           |

### ak-startup

Business decisions for a startup, kept in `docs/business/` and `docs/decisions/`. Facts come from
`.agent-kit/product.md` and the business record.

| Command             | What it does                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/startup.board`    | Six advisory seats (CEO, CFO, CMO, COO, CTO, SEO) give independent positions; the facilitator writes a decision record with kill criteria and a review date. It never acts. |
| `/startup.validate` | Tests one idea one question at a time, each answer marked evidence or assumption; ends with GO, NEEDS EVIDENCE or NO-GO.                               |
| `/startup.research` | Market, competitor, investor or vendor research; every finding labelled and sourced.                                                                |
| `/startup.record`   | Keeps each business fact in one place in `docs/business/record/company.md`; files raw material; counts customer interview evidence.                   |
| `/startup.numbers`  | Runway, unit economics and bottom-up market size, computed by a script, not estimated by the model.                                                  |
| `/startup.doc`      | Writes a one-pager, problem brief, product strategy, value proposition, press-release test or monthly investor update from a template, or grades an existing one. |
| `/startup.brand`    | A resumable positioning and voice interview; rejects lines a rival could use unchanged. Writes a brandbook.                                           |
| `/startup.launch`   | A launch plan with one success metric, side-effect checks, a stop threshold and a 90-day retention check. Copy drafts only on request, never sent.     |
| `/startup.checkin`  | Lists decision, idea and launch reviews that are due, the last assignment, and sets one dated assignment.                                            |

## Requirements

| Tool | Needed |
| --- | --- |
| Claude Code CLI 2.1.139+ | always; the hooks are registered in a form older versions do not run |
| Node.js 24+ | always: every hook and kit command is TypeScript run by Node.js |
| git | always |
| bash 4.4+ | always: your quality-gate commands and Claude Code's Bash tool run in it. macOS: Homebrew's bash first on PATH (Apple's `/bin/bash` is 3.2) |
| jq 1.6+ | always: `ak-config` and the skills' jq commands |
| gh or glab | to open and merge pull requests: gh for GitHub, glab for GitLab |
| Python 3, ripgrep, tmux | optional: `/reflect` and `/context-audit`; the `vet-external-agent-content` scans; `ak-team` teammate panes |

agent-kit supports Linux and macOS.

Without Node.js 24+ the two guards that fail closed (sensitive files, protected branches) block every edit
and Bash command with a message naming the fix, and every other hook checks nothing. The per-OS install
commands are in [INSTALL.md](INSTALL.md#requirements); `/kit-doctor` checks each line and names the fix.

`/kit-doctor` also lists third-party companions (`/spec.implement` needs `security-audit`). They are
recommendations, not endorsements: run `vet-external-agent-content` on one before you install it.

## Configuration

Each project sets its rules in `.agent-kit/config.json` (committed) and, per machine,
`.agent-kit/config.local.json` (gitignored, merged over it). The keys cover protected branches and the
branch strategy, the quality gates (`ci`, `stop`, `postEdit`), guardrails (protected configs, extra
destructive commands, dev servers, production databases), the context limit, the forge, and team
overrides. A missing key means the part that reads it does nothing. `/ak-init` writes a starting file and
`/kit-doctor` names an unknown key with the closest known one. Every key, with examples:
[CONFIGURATION.md](CONFIGURATION.md).

## Updates and versions

Releases are published to the `main` branch of this repository, one commit per release. Each plugin has its
own version (semver) and its own `CHANGELOG.md` in `plugins/<plugin>/`; a release gives a new version only
to the plugins that changed. Nothing updates on its own: run `/kit-update` in a session (it updates every
enabled kit plugin that is behind, prints each CHANGELOG range and runs the doctor; `/kit-update check`
only reports), or the `claude plugin` commands in [INSTALL.md](INSTALL.md#update). Then run
`/reload-plugins` or start a new session.

## Troubleshooting

- **Start with `/kit-doctor`**. It checks the tools and
  their versions, the plugin installs, the forge CLI and the project config, prints one line per check, and
  every line that is not `ok` names its fix.
- **A change did not take effect after an update:** run `/reload-plugins` or start a new session.
- **Every edit and Bash command is blocked:** Claude Code finds no `node`, or one older than 24 (then the
  message says "agent-kit needs Node.js >= 24"). Install Node.js 24+ and make sure it is the `node` on the
  PATH Claude Code sees.
- **A plugin skill behaves like an old copy:** a project's own `.claude/skills/<name>/`,
  `.claude/commands/<name>.md` or `.claude/hooks/<name>.sh` with the same name as a kit component wins over
  the plugin. The doctor lists each clash; delete the local copy.
- **The plugins are missing in a git worktree:** a `--scope project` install. The doctor names each
  project-scope row that shadows the user-scope install. Delete that row from
  `~/.claude/plugins/installed_plugins.json`, and run `claude plugin install <plugin>@agent-kit --scope user` if
  there is no user-scope row. Do not run `claude plugin uninstall --scope project`: it also removes the plugin from
  that folder's committed `.claude/settings.json`.
- **"Cannot add marketplace "agent-kit": its source doesn't match"** on every session start: the
  project's `.claude/settings.json` carries an `extraKnownMarketplaces.agent-kit` entry. Delete it.
- **A guard is in the way:** most ak-guard and ak-quality hooks have a `hooks.<name>` switch: `ak-switch`
  lists them and sets one in `.agent-kit/config.local.json` (`ak-switch destructiveCommands off`);
  `ak-config --explain` shows each value and its source. The plugin READMEs list them. The protected-branch guard has no switch: it follows `git.branches.protected` and `git.branches`.
- **Found a bug:** `/kit-issue <what happened>` drafts a report with the plugin versions and doctor lines,
  searches for duplicates and files it here with `gh` only on your yes.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers how a change gets in, the
tools the checks need and how to run them; [AGENTS.md](AGENTS.md) holds the same rules for a coding agent.
Report a vulnerability privately through the repository's Security tab, never in a public issue.

## More

- [INSTALL.md](INSTALL.md): install, update and uninstall on every surface.
- [CONFIGURATION.md](CONFIGURATION.md): every `.agent-kit/config.json` key.
- [docs/setup.md](docs/setup.md): full machine and project setup, GitLab accounts, custom team roles.
- `plugins/<plugin>/README.md`: every hook, skill, script, config key and switch of one plugin.

## License

MIT, see [LICENSE](LICENSE).

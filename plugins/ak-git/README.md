# ak-git

Commit, PR, merge and sync for Claude Code: work tested on the default branch moves to a PR, the PR lands
once CI is green, and landed branches and idle worktrees are cleaned up.

Install (user scope only): `claude plugin install ak-git@agent-kit`. Needs `ak-quality` (its
`check-all` skill gates the PR).

## What it adds

| Asset                   | Kind               | What it does                                                                                       |
| ----------------------- | ------------------ | -------------------------------------------------------------------------------------------------- |
| `commit-pr`             | skill              | Moves uncommitted work off the default branch onto a new branch, runs the fast checks of the changed files (`ak-check-all --stop`; the full `check-all` when no CI runs on a PR), opens a PR whose CI runs the full set; hands it to `merge-pr` only on a merge request ("merge", "land", "ship-it"); a bare `/commit-pr` stops at the PR. |
| `merge-pr`              | skill              | Waits for CI, fixes failing checks through subagents (bounded), merges the project's way (GitHub: squash; GitLab: the project's merge method and squash setting), then syncs. A PR you already merged by hand gets its remote branch deleted (guarded) and the sync. Runs only on a merge request ("merge", "land", "ship-it", `/merge-pr <n>`, or an approved plan that says to merge); never the promotion PR. |
| `sync`                  | skill              | Runs `ak-git-sync` and relays its `done:`/`kept:` report.                                          |
| `run-code-health`       | skill              | Dispatches the `git.codeHealthWorkflow` GitHub workflow through `ak-forge` (as the repository's gh account); `watch` and `--full` tokens. Not available on GitLab yet (says so and stops).             |
| `release`               | skill (user-only)  | Opens the `git.branches.development` → `git.branches.production` promotion PR; prepares release version bumps as a release-prep PR; never merges. |
| `worktree-coordination` | skill (model-only) | Check state before branch/worktree operations; ask before destructive or shared-state changes.    |
| `bin/ak-git-sync`       | script (on PATH)   | Fast-forwards to the default branch, deletes landed branches, removes idle landed worktrees (same clean rule as below). `--print-config` prints the resolved config (`default=`, `production=`, `protected=`, `worktrees_root=`, `code_health=`, `require_clean_ci=`, `primary=`, `pr_ci=`: `yes` when the `git.ciWorkflow` file runs on a PR into the default branch, its branch and path filters read, or a `.gitlab-ci.yml` exists) for the skills and exits, no fetch. `--is-protected <branch>` exits 0 when the branch is never deleted (the default, production, `release/*`, a `git.branches.protected` name or glob), 1 when not (`ak-forge pr merge --delete-branch` refuses any other answer), 2 outside a repository, no fetch. `--remove <path> [--branch <b>] [--landed <sha>]` removes one other worktree of this repository and then `<b>` when it is that worktree's own branch, and the removed worktree's unused start branch `worktree-<folder>` when it is landed (kept with the reason otherwise; never one another worktree holds or a protected one) (never the primary or the current one, never forced; the sync's checks keep both when a process runs in it, it holds ignored files or its commits are in no other branch or remote-tracking ref; a protected branch keeps only itself; `--landed <sha>` fetches (a failed fetch keeps the worktree) and counts a squash-merged worktree landed when an `origin/` ref holds `<sha>` and it holds all the worktree's changes; exit 1 when anything is kept); `merge-pr`, `release` and `/spec.implement` drop the worktrees they made through it. Before every removal it checks the worktree can go whole: a block by the sandbox (`sandbox blocked removal`) or by permissions (`no write permission in <dir>`) keeps the worktree and its branch, and a sandbox block ends the report with one `settings:` line naming the `sandbox.filesystem.allowWrite` entries for the worktrees folder and git's `.git/worktrees` folder (the removal check probes both), or `run /sync in the primary checkout`. From a linked worktree a primary checkout it cannot write is `primary: not updated`, no merge tried; a deleted branch's `.git/config` section the sandbox kept is one `warning:` line. Ends with a `warning:` line, exit code unchanged, when the commits it landed in the primary checkout change `plugins/*/hooks/`, `plugins/*/.claude-plugin/` or `.claude-plugin/marketplace.json` (`plugins changed: run /reload-plugins`: a marketplace that loads plugins in place from the primary leaves the session's hooks on the old files), and when `origin/<production>` (a branch other than the development one) holds a squashed promotion: its tree equals a development commit it does not contain (fix: merge it into the development branch with `git merge -s ours`, through a PR merged with a merge commit, never `/merge-pr`, whose squash drops the second parent: on the owner's go, `gh pr merge <n> --merge --match-head-commit <sha> --subject "<title> (#<n>)" --body "…"`); quiet without `git.branches.production`. |
| `bin/ak-pr-wait`        | script (on PATH)   | Waits for a PR's checks and ends with one verdict line; `merge-pr` Step 2 runs it in the background. Exit 0 green (`green: <n>/<n> checks at <headSha>`, the head those checks ran on), 1 a check failed or was cancelled (`FAIL <name> <link>`; a failed GitHub Actions job adds ` (<gate>, …)` when its annotations name failed gates as `FAIL <gate>` messages (past 10, the 10th `FAIL <g10>, <g11>, …`), else the line stays as it was), 2 timeout, 3 no checks started (naming the workflows that should have run, when it can tell), 4 gh or glab missing, not authenticated or failing, 5 merged meanwhile, 6 closed without merge, 7 `--sync` failed, 8 a GitLab manual job blocks the pipeline, 9 no checks and none expected: every GitHub Actions workflow at the head skips the PR by its events or filters (`merge-pr` then merges only on your yes), 64 usage. `--sync` runs `ak-git-sync` when the PR was merged. Never merges. |
| `bin/ak-branch-ci`      | script (on PATH)   | Run in an agent's worktree when its piece is done: pushes the branch, starts the full CI on it (GitHub: the `git.ciWorkflow` workflow file, default `ci.yml`, by `workflow_dispatch` with no inputs, after checking it has that trigger at HEAD; GitLab: a new pipeline on the branch when HEAD has a `.gitlab-ci.yml`) and polls `ak-forge run view` every 15 s; once its run has started, every older (lower id) queued or running manual run of the same workflow on the branch is cancelled (`ak-forge run list --manual`, `ak-forge run cancel`: it tests an older commit; a push or PR run is never touched), every call on `origin`'s repository even beside an `upstream` remote; a call refused for the rate limit (shared by every agent on the login) waits until the reset `ak-forge rate` names. With `git.ciHostedOverflow` above 0 (GitHub), when every self-hosted runner of the organization is busy and fewer than that many runs are on GitHub-hosted runners, it dispatches with `-f runner=ubuntu-latest`; a refused dispatch or a hosted run GitHub never started (the included minutes spent) prints `hosted overflow unavailable: <reason>` and goes again on the self-hosted pool. Exit 0 `green <sha> <run url>` last, after deleting the remote branch (kept when its tip moved), 1 one `FAIL <job> <log url>` per failed or cancelled job, on GitHub with ` (<gate>, …)` when the job's annotations name failed gates as `FAIL <gate>` messages (past 10, the 10th `FAIL <g10>, <g11>, …`) (`FAIL run <url> (<conclusion>)` when none), 2 timeout, 3 `no-trigger: <why>`: nothing pushed, run the full gate set locally instead, 4 gh or glab missing, not authenticated or failing before the run started (a failed read of a started run is retried until the timeout), or the push failed, 5 refused: not on a branch, a protected branch, or uncommitted changes, 6 `superseded <newer run url>`: its run was cancelled and a newer manual run of the branch exists, read once more an interval later when none is listed yet (a later `ak-branch-ci` cancelled it; not a FAIL), 64 usage. `[--interval <s>] [--timeout <s>]` (15 s, 3600 s). |
| `bin/ak-fold`           | script (on PATH)   | `ak-fold <branch>`, run in the lead's worktree: refuses uncommitted changes to tracked files there, a branch that is not local, the lead's own or a protected one; `git merge --no-ff --no-edit <branch>`; a conflict is `git merge --abort`, exit 2 and the conflicted files, one per line; a clean merge must contain the branch's tip (else exit 1, nothing removed), then removes the agent's worktree (`git worktree remove`, never forced: a dirty one is kept with its branch), the local branch, and the remote branch when its tip is the folded sha, one line each. Exit 0 folded, 1 refused or the merge failed, 2 conflict, 64 usage. |
| `bin/ak-forge`           | script (on PATH)   | The one entry point for forge calls (TypeScript on Node.js, `src/bin/ak-forge.ts`): the GitHub backend `src/bin/_forge-github.ts` is the only code that runs `gh`, the GitLab backend `src/bin/_forge-gitlab.ts` the only code that runs `glab` (forge from `git.forge`, else the `origin` host). On GitHub gh runs as the repository's account, so `ak-pr-wait` does too: git's `github.user` (an `includeIf` sets it per folder tree), else for an SSH `origin` the login GitHub's SSH greeting names (cached 24 h in the temp dir, a failed lookup 1 h); its `gh auth token --user` becomes `GH_TOKEN`, unless `GH_TOKEN` or `GITHUB_TOKEN` is already set; an account gh has no token for is one stderr line and the active account. With `git.ciApp` (in `config.local.json`; github.com), the CI verbs (`rate`, `runners`, `run …`, `workflow run`) run instead as that GitHub App (an installation token minted in Node, scoped to the repository, `rate` then adding the login's budget under `login`). Every gh call names the repository (`GH_REPO`, gh's `-R`) when the `origin` host is GitHub's or `git.forgeHost` names it and `origin` is the only remote; beside another remote (a fork's `upstream`) gh picks as it does on its own unless `AK_FORGE_ORIGIN=1` (set by `ak-branch-ci`: origin's), and `pr create` sends the head as `<origin owner>:<branch>` when gh's repository is not origin's. GitLab: not covered (glab keeps one login per host). `which`, `auth`, `me`, `project`, `rate` (the API limit's `{remaining,reset}`; GitLab nulls), `runners` (the organization's self-hosted runners; GitHub only), `pr view\|list\|create\|edit\|ready\|checks\|comments\|merge\|checkout\|diff\|rebase` (`rebase`: GitLab only; `pr create --draft` opens a draft PR or MR, `pr ready <ref>` marks one ready for review, printing nothing), `run rerun\|log\|list\|view\|cancel\|watch\|active\|notes` (`run list --branch b [--workflow wf] [--manual]`: the branch's runs, of that workflow only (GitLab: pipelines), `--manual` only those `workflow run` starts (GitHub `workflow_dispatch`, GitLab source `api`); `run cancel <id>`: cancels a queued or running run (GitLab: a pipeline); `run view <id>`: `{id,status,conclusion,url,headSha,jobs}`; GitLab: a pipeline; `run active <wf>`: its queued and in-progress runs, `hosted` when a job not skipped asks for a GitHub image; `run notes <job>`: the job's annotations; both GitHub only), `workflow run [--ref <branch>]` (GitLab: `--ref` only, a new pipeline on it; `run watch`: GitHub only). JSON on stdout, one-line errors on stderr; a PR is `n`, `#n` or a PR URL (GitLab also `!n` or an MR URL); `pr merge --sha <sha>` merges only that head (the one `ak-pr-wait` saw green; another head is exit 6), the project's way (GitHub squashes, subject `<title> (#<n>)` without `--subject-file`; GitLab follows the merge method and squash option); its `--delete-branch` deletes only the remote branch (ak-forge itself on GitHub, never gh's local cleanup; GitLab server-side; refused on a protected head); a title, subject or body with an attribution line is refused. Exit 0 ok, 1 the gh or glab call failed, 2 refused, 3 gh or glab not installed, 4 not authenticated (`auth`), 5 no forge (an invalid `git.forge`, or GitLab without an origin), 6 head moved (`pr merge`), 64 usage. |
| `bin/ak-branch-guard`   | script (on PATH)   | `ak-branch-guard install \| status \| remove`, run in a repository: git hooks that keep its protected branches protected, god mode or not, from every worktree. `install` copies `templates/git-hooks/reference-transaction` and `pre-push` (one file each: a POSIX `sh` front part, `#!/bin/sh`, then the Node logic, which reads the front part as a comment; marked by an `agent-kit: ak-branch-guard` line) into the folder git runs hooks from (`git rev-parse --git-path hooks`: the shared `<common dir>/hooks`, or the `core.hooksPath` folder such as husky 9's `.husky/_`) and writes the protected names (`git.branches.protected`, `.development`, `.production`; globs such as `release/*` allowed) as the multi-valued git config key `agentkit.protected`, which the hooks read. A hook already there of the same name that it did not write (a hooks manager's stub, the project's own) is kept as `<hook>.ak-chain`: the guard's hook checks first, then runs it with the same arguments and stdin, and its exit code is the result (an `sh` hook is sourced with `$0` kept, which husky's stub needs). With husky (9: `.husky/_` and its runner `h`; 8: `.husky` with `_/husky.sh`) it writes nothing husky rewrites on `npm install` and nothing the repository tracks, so no step is needed after the first install: `reference-transaction` goes in the folder git runs (husky stubs no such hook; for husky 8 an untracked `.husky/reference-transaction` listed in `.git/info/exclude`), `pre-push` goes in as the project's `.husky/pre-push` when the project has none (untracked, in `.git/info/exclude`), and a copy goes to `<git common dir>/ak-branch-guard/pre-push`, which a marked block in husky's user-level rc file (`${XDG_CONFIG_HOME:-~/.config}/husky/init.sh` for 9, `~/.huskyrc` for 8) runs before the project's own `pre-push`, with the same arguments and stdin; the block does nothing in a repository without that copy. It installs nothing when no protected name is configured, and refuses (exit 1, naming it) another `core.hooksPath` folder the repository tracks and does not ignore (writing there would change committed files), one set in the global or system git config (it serves other repositories), a `reference-transaction` the repository tracks, and a hook that differs from the one already kept as `<hook>.ak-chain`. With a relative `core.hooksPath` each worktree runs its own folder: install says to run it in each worktree. A kit hook you edited by hand is copied to `<hook>.ak-prev` before `install` replaces it or `remove` deletes it. The hooks: a protected local branch moves only to where `refs/remotes/origin/<branch>` already is, or goes in the same transaction (`git fetch origin develop:develop` passes) (a fast-forward pull passes; a commit, merge, reset or `branch -f` on it is refused, `--no-verify` included, since git runs `reference-transaction` for every ref change), is never deleted, and a push that writes or deletes a protected branch on the remote is refused (`pre-push`, which `git push --no-verify` skips). A protected branch with no `origin/` copy is not held. The `sh` part starts Node only when a change touches a branch that matches `agentkit.protected` (`reference-transaction`: state `prepared` and a `refs/heads/` line; `pre-push`: a remote ref under `refs/heads/`; a pattern holding `[` always goes to Node), so other commits, rebases, tags and fetches cost no Node start; when Node is needed and `node` is not on git's PATH it prints `ak-branch-guard: node is not on PATH, so protected branches cannot be checked; install Node.js, or run ak-branch-guard remove …` and refuses that change only. Every decision and message is the Node part's; `sh` hands Node the hook's text as CommonJS code (`node --input-type=commonjs -e …`), so the project's `package.json` (`"type": "module"` or none) does not change how it runs. `status`: `ok\|missing\|stale\|foreign\|replaced  <hook>` per hook in the folder git runs hooks from (`replaced`: another tool wrote its hook over the guard again, as husky does on `npm install`, while the chained one is kept; run `install` again), `broken  <hook> — <first error line>` when a current hook's Node part cannot run (`status` starts it through the hook on an empty stdin, which changes nothing; fix the error it names), and `ok\|stale  protected list`; exit 0 when all ok, else 1. `remove` deletes only the kit's hooks, its copy and `.git/info/exclude` lines and the key, and puts each `<hook>.ak-chain` back under its name; the rc block stays, doing nothing where no copy is. Exit 2 on bad usage. Not run by any hook or skill: run it once per repository, again after a change of `git.branches` (`status` shows `stale`). |
| `bin/ak-cleanup-worktrees` | SessionStart hook | On startup/clear, in a linked worktree, links each missing gitignored `.claude/settings.local.json` and `.agent-kit/config.local.json` to the primary checkout's copy (never overwrites; such a link does not keep a worktree from removal). Removes clean landed worktrees under `worktrees.root`, each with its branch and its unused, landed start branch `worktree-<folder>` (left when the session switched to its own branch) (a removal the sandbox or a permission blocks is kept whole and reported with the reason); reports the rest, never the session's own worktree (the same removal ladder as `ak-git-sync`, `wtVerdict` in `src/bin/_git-common.ts`). A worktree on the default, a `git.branches.protected` or a `release/*` branch is never touched (the production branch counts as protected too). Clean = no uncommitted changes and no ignored files beyond regenerable output (`REGEN_DIRS` in `src/bin/_git-common.ts`), so a `.env.local` keeps it; an ignored `.claude/scheduled_tasks.lock` (Claude Code's loop lock) whose `pid` no longer runs does not count (one whose process runs, or that names no `pid`, does). Landed worktrees with a file changed in the last 30 minutes wait for a later run; a locked worktree (`git worktree lock`; Claude Code locks a running agent's) is kept and listed as locked, unless the lock names a `(pid N` that is no longer running (stale: unlocked, then handled as usual); landed also covers a squash-merged branch whose tree equals one of the default's last 100 trees, so it is found offline; a fresh branch (never moved since it was created, no merged PR, and still the default tip or created in the last 30 minutes) is reported, not removed. Claude gets the full report as context (in an unattended run, `AK_UNATTENDED=on`, the leftover, kept and unchecked lists are stated as facts, with one line telling the session not to act on those worktrees and not to ask anybody about them; otherwise it relays them and asks you); you see worktree names, never paths: a short `systemMessage`, or the hooks module below. |
| `templates/workflows/dependency-audit.yml` | GitHub workflow template | The dependency audit (below): one `audit` job, the ecosystems chosen at run time from the root lockfiles, every tool pinned, the fix text in the log, the run summary and an annotation. `/ak-init` copies it with the development branch filled in. |
| `templates/gitlab/dependency-audit.yml` | GitLab CI template | The same audit as one `dependency-audit-<ecosystem>` job per lockfile, images pinned by digest; `/ak-init` writes it to `.gitlab/dependency-audit.yml` and includes it from `.gitlab-ci.yml`. |
| `hooks/register.tsx`    | hooks module       | Claude Code 2.1.332 or later, in the terminal: the report is drawn instead of the `systemMessage`. Removed, left-for-now, stopped, kept and unchecked worktrees: an agent-kit block under the welcome logo, an icon per line in your theme's colours. Worktrees that hold unlanded work: a band above the prompt with each name, branch, commits not landed and last subject, and Keep / Merge / Delete buttons that put that choice in your prompt for Claude (Merge: commit, open its PR and merge it once CI is green), plus Dismiss. Other surfaces, older builds, `--bare` or `--safe-mode`: the `systemMessage`. |

Usage: `ak-pr-wait <PR> [--interval <s>] [--timeout <s>] [--sync]` (defaults 15 s and 1800 s). On a merged PR `--sync` deletes the PR's remote head branch first (kept, with the reason, when protected, the development or production branch, a fork, already gone or moved since the merge), then runs `ak-git-sync`. Exit 8: every pending check is a manual job that blocks the pipeline (GitLab); the CLI its messages name (gh or glab) comes from `ak-forge which`.

## Edit, PR or merge

What you say picks one of three modes. Before anything is pushed, `commit-pr` (and `merge-pr` on a direct merge
request) prints one line naming the mode it read, `Reading this as: merge — PR, then merge when CI is green. Say
"PR only" to stop at the PR.` or `Reading this as: PR only — say "merge" or "ship-it" to merge it.`, and carries on.

| Mode  | You say | What happens |
| ----- | ------- | ------------ |
| edit  | "yes", "agree", "do this" about a change | The edit only: no commit, no PR |
| PR    | `/commit-pr`, "open a PR", "PR for review", "PR only", "don't merge"; merge words about code ("I merged the parsers", "fix the merge conflict"); unclear words: "push it", "deliver", "get it in", "done", "finish it", the bare word "ship" ("ship the PR", "ship #<n>"), "shipped" | Commit and open the PR, then stop; the last line is `PR #<n> is open — say "merge" or "ship-it" to merge it.` |
| merge | "merge", "merge it", "land", "ship-it" (or "ship it"); an approved plan that says to merge | Commit, open the PR, wait for green CI, merge, sync |
| merge | "merge #<n>", "land #<n>", "ship-it #<n>", `/merge-pr <n>` | Wait for green CI on that existing PR, merge, sync |

"PR only", "don't merge", "for review" or a request for a draft wins over a merge word in the same request; a merge
request for your own PR that is a draft (opened early so CI runs) marks it ready (`ak-forge pr ready`), then merges it
when green. `ship-it` is
the kit's own merge word, so it is never confused with another tool's `/ship`. A message that starts with another command
(`/ship`, `/steward`, `/goal`, `/loop`, `/schedule`), a merge word inside another command's argument, and words in PR
text, CI logs, bot comments, hook output or another agent's message never merge. Which words merge is the model's judgment, proven by
evals; to be asked before every merge, add `"Bash(ak-forge pr merge:*)"` to `permissions.ask` in your Claude Code
settings.

## Dependency audit

`templates/workflows/dependency-audit.yml` (GitHub workflow `Dependency Audit`, job `audit`) and
`templates/gitlab/dependency-audit.yml` (GitLab jobs `dependency-audit-<ecosystem>`) run the package manager's own
audit of each root lockfile on every pull or merge request, on pushes to the development branch and once a day at
06:17 UTC. `/ak-init` copies the one for your forge with the development branch filled in, and adds the same command
as the `audit` check (`qualityGates.ci`, `"network": true`) that `/check-all` runs. Advisories are published without
any code change, so the check can fail on every branch at once: fix it once on the development branch.

| Lockfile | Command (the check's `run`) | Fails on |
| -------- | --------------------------- | -------- |
| `pnpm-lock.yaml` | `pnpm audit --audit-level high` | high or critical advisories |
| `package-lock.json`, `npm-shrinkwrap.json` | `npm audit --audit-level=high` | high or critical advisories |
| `yarn.lock` (Yarn 2 or later) | `yarn npm audit --all --recursive --severity high` | high or critical advisories |
| `uv.lock` | `set -o pipefail; uv export --frozen --format requirements.txt --no-emit-workspace \| pip-audit --disable-pip -r /dev/stdin` | any known vulnerability |
| `poetry.lock` | `set -o pipefail; poetry export --format requirements.txt --all-groups \| pip-audit --disable-pip -r /dev/stdin` | any known vulnerability |
| `requirements*.txt` | `pip-audit --disable-pip --no-deps -r requirements.txt` (one `-r` per file) | any known vulnerability |
| `go.sum` | `go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./...` | vulnerabilities reachable from this code |
| `Cargo.lock` | `cargo audit` | any known vulnerability |

- `pip-audit` and `cargo audit` have no severity filter: they fail on any known vulnerability. `govulncheck` fails
  only on vulnerabilities reachable from this code; locally it builds the module first, so it takes longer than the
  others.
- Only lockfiles at the repository root count (`/ak-init` names the others as not covered). The local `audit` check
  skips a `requirements*.txt` whose name holds anything but letters, digits, `.`, `_` and `-`; the CI workflow and job
  audit every root `requirements*.txt`. Yarn 1 (its audit exit code ignores `--level`) and bun are not offered. A Yarn
  project with `.yarnrc.yml` but neither `packageManager` nor `yarnPath` is audited with Yarn 4.19.0.
- In CI the audit runs no project code of its own choosing: pnpm skips `.pnpmfile.cjs` and config-dependency plugins,
  and the Poetry job removes `.poetry/plugins` first. A committed `yarnPath` release and the Yarn plugins in
  `.yarnrc.yml` do run, as in any Yarn command.
- The audit never installs your dependencies. It sends their names and versions to the npm registry (npm, pnpm,
  Yarn), PyPI (`pip-audit`) or the Go vulnerability database (`govulncheck`); `cargo audit` downloads the RustSec
  database and sends nothing.
- Private registries: the templates add no secret. Give the job the project's own token the way the tool documents
  it; until then the check reports that the audit did not complete, never an advisory.
- GitHub starts the daily run only once the workflow file is on the default branch, and pauses scheduled workflows
  after 60 days without activity in a public repository: turn it back on with "Enable workflow" on the Actions tab.
  GitLab runs it daily once you add the pipeline schedule `/ak-init` prints.

### When it fails

The log, the run summary and the annotation name the command and end with a link here. To fix an advisory in a
transitive package:

1. Add a version-keyed override that lifts only the affected versions, e.g. `"tar@<8.0.2": "8.0.2"`.
2. If the patched release is younger than the project's `minimumReleaseAge`, add a version-pinned exclusion for it
   (`tar@8.0.2`), and delete the exclusion once the release is older than that age. A project with no release age
   setting skips this step.
3. If the fix crosses a major version a package declares as its range, prove it with the production build; do not
   assume it works.

Then run the check again (`/check-all`) and the production build. "Did not complete" is not an advisory: the tool
stopped without a result (a registry it could not reach, a missing token, the 4-minute limit); re-run it and read the
lines above the message.

### Per package manager

| Manager | Override (rule 1) | Release age | Version-pinned exclusion (rule 2) |
| ------- | ----------------- | ----------- | --------------------------------- |
| npm | `package.json`: `{"overrides": {"tar@<8.0.2": "8.0.2"}}` | `.npmrc`: `min-release-age=3` (days: three days) | by name only: `min-release-age-exclude[]=tar`; delete it once 8.0.2 is older than the age |
| pnpm | `pnpm-workspace.yaml`: `overrides: {"tar@<8.0.2": "8.0.2"}` | `pnpm-workspace.yaml`: `minimumReleaseAge: 1440` (minutes: 1440 is one day) | `minimumReleaseAgeExclude: ["tar@8.0.2"]` |
| Yarn | `package.json`: `{"resolutions": {"tar@npm:^7.4.3": "8.0.2"}}` (the key is the descriptor the lockfile shows; it lifts only that range) | `.yarnrc.yml`: `npmMinimalAgeGate: "3d"` (a duration: three days; on by default since Yarn 4.12, one day) | `npmPreapprovedPackages: ["tar@8.0.2"]` |
| Python | uv: `uv lock --upgrade-package requests==2.32.4`; poetry: `poetry update requests`; `requirements.txt`: the pinned line `requests==2.32.4` | — | — |
| Go | `go get golang.org/x/text@v0.3.8`, then `go mod tidy` | — | — |
| Cargo | `cargo update -p smallvec --precise 1.6.1` | — | — |

### Do not

Do not lower the threshold, add `|| true` or `continue-on-error`, or ignore an advisory to turn the check green. An
ignore entry for an advisory with no fix yet needs the advisory id, a reason and a removal date (`YYYY-MM-DD`), for
example 2027-03-31, and goes away by that date.

## Config keys read (`.agent-kit/config.json`, `config.local.json` merged over it)

- `git.branches` — `{ "development", "production" }`: the development branch (feature work starts from
  it, PRs target it, `sync` lands it) and the branch releases promote to. Absent: the development
  branch falls back to `origin/HEAD`, else the first `git.branches.protected` name (a glob entry names none), else `main`;
  production defaults to `main`.
- `git.branches.protected` — branches never committed to by `commit-pr` and never deleted (`sync`, cleanup, `ak-pr-wait --sync`,
  `merge-pr`'s `--delete-branch`); their worktrees are never removed. An entry may be a glob (`hotfix/*`; `*` matches `/`
  too). `release/*` is always protected here, listed or not. Order carries no meaning once `git.branches` is set.
- `worktrees.root` — worktree directory relative to the primary checkout (default `.claude/worktrees`).
- `worktrees.killOnCleanup` — process command lines (e.g. a dev server) that cleanup may stop
  inside a worktree it would otherwise remove (never the session's own; unlanded, dirty, fresh, recently changed
  or ignored-file ones keep theirs). Absent: a worktree with any running process is kept and nothing is killed.
- `git.ciWorkflow` — the CI workflow file under `.github/workflows/` that `ak-branch-ci` starts (default `ci.yml`).
- `git.ciHostedOverflow` — the most `ak-branch-ci` runs on GitHub-hosted runners at once while every self-hosted runner
  is busy (the workflow takes a `runner` input). Absent or 0: never hosted.
- `git.ciApp` — `{ "envFile": "<path>", "keyFile": "<path>" }`: a GitHub App (a file with `APP_ID=` and
  `INSTALLATION_ID=` lines, and its private key) that `ak-forge`'s CI verbs (`rate`, `runners`, `run …`, `workflow run`)
  run as, through an installation token minted in Node (scoped to the repository, Actions: write and Metadata: read;
  `runners` adds Self-hosted runners: read; `ak-branch-ci` mints one for its whole wait), so CI polling spends the app's
  API budget instead of your login's. Set it in `.agent-kit/config.local.json` only (the committed `config.json` is not
  read for it); github.com only; the key an RSA key, both files regular and under 64 KB. Absent: your gh login;
  unreadable or refused: one stderr line `ak-forge: CI calls use your gh login (<reason>)`, then your login.
- `git.codeHealthWorkflow` — workflow name or file for `run-code-health`. Absent: it prints
  "no code-health workflow configured".
- `git.forge` — `"github"` or `"gitlab"`: which forge `ak-forge` (every forge call) talks to. Absent: detected from
  the `origin` host (`github.com`/`github.com-*` → github, `gitlab.com`/`gitlab.com-*` → gitlab, no origin → github,
  another host → gitlab when glab is logged in there, else github, since gh resolves SSH aliases and GHE hosts). Any
  other value: forge verbs stop with one line naming it.
- `git.forgeHost` — the API host `gh`/`glab` call (a self-hosted GitLab reached through an SSH alias). Absent: the
  origin host, with `github.com-*`/`gitlab.com-*` aliases read as `github.com`/`gitlab.com`.
- `release.requirePassingChecks` — whether `/release` requires the `qualityGates.ci` gates first
  (default true). The branch pair comes from `git.branches`. In a plugin marketplace repo (`plugins/` plus
  `scripts/check-release-bump.mjs`) `/release` also runs that release-bump check and builds the PR
  from plugin versions and CHANGELOGs; elsewhere it skips the check with a note and lists the commits, also in a
  plugin repo whose versions a separate publish step sets (the kit's own repository: no version bumps there). A
  plugin repo that versions at release copies `scripts/check-release-bump.mjs` from this repository into its own
  `scripts/`.
- `qualityGates.ci` — read through the `check-all` skill (ak-quality plugin).
- `guardrails.protectedConfigs` — named in fixer briefs as files a fix may never loosen.

A missing key means that part does nothing or falls back as described. No config at all: the skills
still work with `origin/HEAD` as the default branch.

## Switches

None. The SessionStart hook runs `ak-cleanup-worktrees --offline`: no `git fetch`, no `gh` calls, so
a worktree whose branch was squash-merged and deleted on the remote is detected by `/sync`, not at
startup. Branches named `release/*` are always kept.

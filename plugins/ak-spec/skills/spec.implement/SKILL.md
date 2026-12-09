---
name: spec.implement
description: "Use when the user asks to implement or build an aligned change folder or a feature through the spec pipeline: feasibility and tasks, developers in their own worktrees, verify and merge, simplify, a fresh review, then the PR; only on a merge request (merge, land, ship-it) handed to merge-pr to land when green."
argument-hint: <CHANGE_DIR | feature description> [--devs single|split] [--no-pr] [--set <seat>.<field>=<value> ...]
model: opus
---

## Input

```text
$ARGUMENTS
```

You are the **Team Lead (Orchestrator)** of the last pipeline stage: `/spec.roadmap` → `/spec.specify` → `/spec.tech` →
`/spec.align` → `/spec.implement`. You claim the change, build what its folder specifies and open the PR yourself: a
draft when code review starts, marked ready when agent QA passes (`ak-forge pr create --draft`, `ak-forge pr ready`;
never `/commit-pr`); on a merge request you hand it to the merge-pr skill (ak-git), which merges it once green; you
never merge it yourself.
The team is whatever `ak-resolve-team spec-implement` returns ("the roster": `<scratchpad>/team.resolved.json`, the
session scratchpad, never committed). Typing this command authorizes its branches, worktrees, commits, push and PR;
the merge-pr hand-off (Phase 8) only on a **merge** request by the merge-pr skill's Merge authorization list (Step 0 of
`<AK_GIT>/skills/merge-pr/SKILL.md`, `<AK_GIT>` = `$(cd "$(dirname "$(command -v ak-forge)")/.." && pwd)`, its rules
under the table included): a merge word ("merge", "land", "ship-it", "ship it"; the bare "ship" is PR) or an approved plan that says to merge; a
bare `/spec.implement` is PR only. `--no-pr` pushes nothing and opens no PR (the claim is committed only).

Kit files: the templates folder `${CLAUDE_PLUGIN_ROOT}/templates` (absolute in every prompt), the team file
`${CLAUDE_PLUGIN_ROOT}/teams/spec-implement/team.json`, and ak-team's `runtimes/claude.md` and `runtimes/codex.md`
under `<AK_TEAM>` = `$(cd "$(dirname "$(command -v ak-resolve-team)")/.." && pwd)`; ak-discipline's
`skills/ak-save/SKILL.md` under `<AK_DISCIPLINE>` = `$(cd "$(dirname "$(command -v ak-state)")/.." && pwd)`.

## Rules for the whole run

- **Phases 0–8 in order; every agent belongs to one phase.** Before a phase starts, stop every agent of the previous
  one (`TaskStop` a teammate, `worker-stop` a Codex worker; a subagent is never resumed again) and check none still
  runs. Loops inside a phase keep that phase's agents; the Phases 1–2 architect also stays for Phase 3's coverage
  step and stops when Phase 3 ends. Never pause to ask "continue?": pause only for a
  `clarify-first` batch, a stop rule, or a validation failure that goes to the user.
- **You read** `.change.yaml`, `tasks.md` headings, Progress and task lines, verdict lines and finding lists. You never
  read whole spec files, never edit code, and never apply a fix yourself: fixes go to the agent of that phase.
- **The fixer.** Once the developers are folded and stopped (Phase 5 step 2), a red check (the merged HEAD, the PR's
  CI at 7d and in Phase 8) and an agent-QA failure (a gap, a browser-QA finding) go to a new `architect` agent (step
  "Fixer" of its instruction file) with the failures, HEAD and the severity lines; its `escalate` replies go to the
  user. Then the affected checks run again at the new HEAD.
- **Briefs carry paths and ids, never file contents.** Every prompt lists the agent's `readFirst` files, `roleFile`
  and `instructionsFile` from the roster, then `CHANGE_DIR`, `CHANGE_WORKTREE`, the templates folder, the step it runs,
  its outputs (absolute), and the lane rules: if blocked, stop and say what you need; never poll (a background
  command's completion notice, such as `ak-branch-ci`'s, is the one wait); one git command per Bash call. Spawn per the `spawn-team-with-command-model` skill (invoke it before the first spawn):
  `model` from the roster at every call, the call its `spawn` picks (`runtimes/claude.md`).
- **Git** for the change runs in `CHANGE_WORKTREE` (`git -C <WT> …`). Commits: conventional subject, no attribution.
- **Questions** follow `clarify-first`: agents send them to you; you send the user one merged batch per phase, write
  the answers to `<CHANGE_DIR>/clarifications.md`, and work that does not depend on them goes on.
- **A blocking product question never stops the run.** A product question only the owner can answer (what to build:
  a requirement, a scope edge, a UX choice, a business rule) that some stories cannot be built without goes into the
  batch and into `clarifications.md` as its own heading with its tag lines, `Blocks: US-n (AC-n.m), …` and
  `State: open` (templates `README.md`, section `clarifications.md`). Nobody waits for it: the tasks of the stories it blocks are held (no
  developer gets them; a developer on one stops it) and every other story is built, reviewed and shipped. Answered
  before the developers finish (`State: answered`) → the held tasks go to a developer (Phase 4 step 3). Still open
  then → the blocked stories split into a follow-up change (Phase 4 step 5) and this change goes on to Done. One that
  surfaces after the fold (Phases 5–8) splits the same way before the PR turns ready. One that blocks every story
  leaves nothing to build: commit `clarifications.md`, push, save state and stop, no split; the open question shows
  the change Blocked (`ak-roadmap`), and once it is answered `/spec.implement` resumes.
- **Fix until green; no rounds.** Every fix loop (a verifier `FAIL`, a red check, a review round 7c–7e, an agent-QA
  failure, CI) goes on until it passes. It stops only when no progress is possible: nothing new to try for the failure
  (the agent has no different fix left), or a run that cannot start or a missing tool: the blocked rule below. A
  question only the user can answer goes to them as a `clarify-first` batch, never a guess.
- **CI, until green.** A developer finishes its branch with `ak-branch-ci` (ak-git) in its own worktree: it pushes the
  branch, starts the full CI on it and waits; red (`FAIL <job> <log url>` lines) → it fixes every failure at once and
  runs it again; green → `green <sha> <run url>`, the remote branch deleted. `no-trigger:` (the project has no manual
  CI trigger), and every run with `--no-pr` (nothing is pushed): the full check set locally
  (`ak-check-all`) instead, until green. A technical question it is stuck on goes to a Fable answerer (`Agent` with
  `subagent_type` `ak-team:answer` and `model` `fable`: one answer, then it ends), not to you. It reports `blocked`
  only when no progress is possible: nothing new to push for a red run, or a run that cannot start. The change
  branch's full run is its PR's own CI (7d), the same loop through the fixer; a commit CI checked is never run again.
- **Blocked: no progress possible.** Write `status: blocked`, `blocked_reason: <reason>` (`tool-missing` when a run
  cannot start or a tool is missing, else `no-progress`: nothing new to try) and `blocked_loop: <phase> <loop>` (for
  example `Phase 5 verify backend-developer`, `Phase 4 CI backend-developer`) to `.change.yaml`, commit `chore(<slug>): blocked (<reason>)`, save state (Last
  failing gate: the failing check and its last output line), and stop. Tell the user how to clear it: fix the cause,
  set `status: in-progress`, delete both `blocked_` keys, run `/spec.implement` again (it resumes).
- **Every `tasks.md` edit re-runs the plan check** (`ak-check-tasks <CHANGE_DIR>`, findings as Phase 1–2 step 3
  says): a plan-check fix, a REVISE, a coverage or `/spec.challenge` fold-in, a re-plan, a Phase 5 scope fix. Progress
  lines and ticks excepted.
- **Requirements are frozen.** Nobody edits `1-requirements/`, `2-design/` or `4-alignment/` during the build, except
  you after a user decision, with the line `Decided <YYYY-MM-DD>: <decision> (clarifications.md)` beside the change,
  and the split of blocked stories (Phase 4 step 5), whose open question is the decision.
- **Checks: the change's checks during work, the full check set on CI.** Developers while they build, the verifier,
  simplify and the fixes run **the change's checks**: `ak-check-all --changed --base <baseline>` (the `qualityGates.ci`
  gates whose `paths` match the change set) when ak-quality is on, else the quick checks `stack.md` "Verification"
  names on the files the change touches; plus each task's `VALIDATE:` command. The baseline (Phase 4 step 2), where
  the change set is empty, runs the `stack.md` quick checks. **The full check set** (every `qualityGates.ci` gate) runs
  on CI: each developer's branch at its end (the CI rule), and the PR's own CI for the change branch, read at 7d in
  every round and in Phase 8 again only when HEAD moved after it. Locally (`ak-check-all`; without ak-quality the full
  commands `stack.md` names) only with `--no-pr` or when the PR has no checks. Never two full runs at once. Each
  `## Gate runs` line of `verification.md` says which:
  `- <step> · full | changed · <result> · Checked: <sha> · log: <path | run url>`. Every log goes in the log folder,
  `<CHANGE_DIR>/6-verification/logs/` (on first use create it with a `.gitignore` holding `*`: no log is committed); a
  committed file names a log by its path from the worktree root (`docs/changes/<slug>/6-verification/logs/<name>`),
  never an absolute path.
- **A verdict counts only at HEAD.** Every gate run and verdict records `Checked: <sha>`; before a merge, agent QA or
  marking the PR ready, any whose SHA is not HEAD is run again (`ak-stale-verdicts <CHANGE_DIR>` lists which). A commit that changes only files under `CHANGE_DIR` (Progress lines,
  `verification.md`, `.change.yaml`) does not move a verdict.
- **Status lines.** `.change.yaml` holds `status: in-progress` from the claim (Phase 0 step 6) to the merge; the later
  statuses are worked out (`ak-roadmap`) from `pr:` and the newest of the Progress markers: `- code review · started`
  (Code Review; `pr:` with no marker reads the same), `- review · APPROVE` (Ready for AQA), `- aqa · started` (AQA In
  Progress), `- aqa · passed` (AQA Done) and `- aqa · failed: <ids>` (back to In Progress). Each commit that adds one
  is pushed at once (with `--no-pr` nothing is pushed).
- **Save state at every phase end** (Phases 0, 1–2, 3, 4, 5, 6, 7 and 8): steps 1–4 of
  `<AK_DISCIPLINE>/skills/ak-save/SKILL.md`, step 1 as `cd <CHANGE_WORKTREE> && ak-state save`, Where it stopped = the
  phase just finished, Next step = the next phase (after Phase 8: the user's review of the PR).
- **Severity** (Phases 6 to 8): low — naming, dead code, duplication inside one file; medium — duplication across
  files, an abstraction nobody needs, a simpler platform call, a missing edge-case handling; high — touches a public
  API, contract or data shape, many modules, or a whole missing story; critical — a bug or a security risk that needs a
  decision. A fix that changes a test or an exported or public signature is high. Low and medium are fixed without
  asking; high, critical and any behaviour change go to the user.

## Preflight

1. **`security-audit` is required.** Unless your skill list has it, stop before anything else and print its install
   lines: `jq -r --arg d "${CLAUDE_CONFIG_DIR:-}" '.[] | select(.id == "security-audit") | .install[] | if $d != "" then gsub("~/\\.claude"; $d) else . end' "$(dirname "$(command -v ak-doctor)")/../data/companions.json"`
   (that failing: name `cloudflare/security-audit-skill` and say `/kit-doctor` prints them). Agents load it by name.
   Offer no other way to build the change (not by hand, not without the review): the next step is the install.
2. `ak-resolve-team` not found → stop: enable `ak-team@agent-kit`.

## Phase 0: change folder and entry status

1. **Find the folder.** A path in `$ARGUMENTS` → `ak-resolve-change-dir "<path>" --json`; no path on a change branch →
   `ak-resolve-change-dir --json`. Read `CHANGE_DIR`, `CHANGE_SLUG`, `CHANGE_BRANCH`, `CHANGE_WORKTREE`, `DEV_BRANCH`,
   `WORKTREES_ROOT`. On a `feat/*` branch with no change folder, ask the user before anything else: it may be work
   from outside the pipeline.
2. **Bridge.** Free text, or a folder with nothing specified: run the earlier commands for it, in order, each until it
   returns: read `${CLAUDE_PLUGIN_ROOT}/skills/<name>/SKILL.md` and follow it with its input (`spec.specify` with the
   text or epic folder; then `spec.tech` with the topic and `CHANGE_DIR`; then `spec.align` with `CHANGE_DIR`), in this
   session, not through the Skill tool. Each stops for its own `clarify-first` batch.
3. **Entry status.** First, **is it taken?** It is when its `.change.yaml` says In Progress or later (`status:`
   `in-progress`, or the old `built` or `shipped`, or a `pr:` or `merged:` key) and another worktree holds the change
   branch: `CHANGE_WORKTREE` is not the worktree this session runs in (`git rev-parse --show-toplevel`). Stop, write
   nothing, and say who: `Taken: <CHANGE_SLUG> is <status> in <CHANGE_WORKTREE> on <CHANGE_BRANCH>, last commit by
   <author>, <when> (<sha>)` from `git -C <WT> log -1 --format='%an, %cr (%h)'`; it is continued by running
   `/spec.implement` in that worktree. A run in the change branch's own worktree is never stopped by a claim, its own
   or an earlier run's that stopped early: `git -C <WT> fetch origin <CHANGE_BRANCH>` (no such branch on the remote:
   nothing to take in); when `origin/<CHANGE_BRANCH>` is ahead, `git -C <WT> merge --ff-only
   origin/<CHANGE_BRANCH>` takes in what the earlier run pushed, then it resumes from the saved state (step 4). A
   branch that cannot fast-forward (both sides have commits): stop and name both tips. Then run
   `ak-change-progress <CHANGE_DIR>` and act on its `status` (the status list; an old word is read onto it, and
   `status_stored` is the word as written):
   - `refined` (old `aligned`) → go on. `blocked` → stop, give its `blocked_reason` (an old `retry-cap` reads as
     `no-progress`) and `blocked_loop`, and how to clear it (the blocked rule). `wont-do` → stop.
   - `backlog` (old `none`) → nothing is specified (step 2).
   - `in-refinement` (old `specified`) → one `clarify-first` question: run `/spec.align` first (recommended) or build
     without alignment.
   - `in-progress` → resume (step 4) with a `baseline:`; without one the claim was made but no build started: go on
     as `refined`. `code-review` with `status_stored: built` (an old run's PR) → one question: build again or stop.
   - `alignment.md` Status `deferred` or `blocked` → stop and quote it.
   - `ak-roadmap questions <CHANGE_DIR>` lists open blocking questions: when together they block every story, stop,
     name them and `/spec.roadmap answer <CHANGE_DIR>`; else go on, their stories held (the blocking-question rule).
4. **Resume** (a `baseline:` in `.change.yaml`; `baseline:` is never overwritten): say its `say` line first, then
   step 6, then resume at its `resume` (Phase 4 step 3 builds only the developers not in `resume.built`). Re-run
   Phase 1 step 1 (the roster) and Phase 3 (no agents) first; never re-run Phases 1–2's architect.
5. **Tasks without a baseline** (a run stopped before Phase 4 step 1; `tasks_without_baseline` true) → one
   `clarify-first` question: reuse it (Phase 1 step 1, then Phase 1–2 from step 3: `ak-check-tasks`, the commit, the
   challenge offer; no architect) or rewrite it (Phase 1–2 as usual).
6. **Claim, then the development branch,** before Phase 1–2 or any resume point; nothing is built before it.
   - Status not `in-progress` yet: write `status: in-progress` to `.change.yaml` (every other key as it is), commit
     `chore(<slug>): claim`, then `git -C <WT> push -u origin <CHANGE_BRANCH>` (not with `--no-pr`). A rejected push
     means another run claimed it first: it is taken; stop, say who (`git -C <WT> fetch origin <CHANGE_BRANCH>`, then
     the log line of step 3 on `origin/<CHANGE_BRANCH>`) and name the claim commit left unpushed here.
   - No `baseline:` yet: `git -C <WT> fetch origin <DEV_BRANCH>`, then `git -C <WT> merge --no-edit -m
     "chore(<slug>): merge <DEV_BRANCH>" origin/<DEV_BRANCH>`. Never with a `baseline:` (the diffs from it would take
     in the development branch's commits). A conflict: `git -C <WT> merge --abort`, stop and name the files; the
     claim stays, so the next run resumes here.

## Phase 1–2: feasibility, security notes, tasks

1. **Resolve the team:** `ak-resolve-team spec-implement --team "${CLAUDE_PLUGIN_ROOT}/teams/spec-implement/team.json"
   --project <CHANGE_WORKTREE> --worktree <CHANGE_WORKTREE>` plus any `--set` from `$ARGUMENTS`, to the roster file.
   Print its summary line and warnings; non-zero exit → print every error, spawn nothing, stop.
2. **Spawn the phase-1 agents** (the architect seat), step "Phases 1–2" of its instruction file. First, when
   `3-technical/` has `.md` files, the tech citations against the code now (no model tokens):
   `ak-check-citations --root <CHANGE_WORKTREE> --relocate <CHANGE_DIR>/3-technical/*.md` (ak-team). Each `moved` line
   already re-pointed that finding's Location in its file: commit them (`docs(<slug>): re-point tech citations`). Its
   `gone`, `ambiguous` and `changed since` lines go verbatim into the architect's prompt; exit 2 → show its error and
   go on without them. The architect's final message is `APPROVE` or `REVISE`; validate `tasks.md` against the template's headings and the review file by headings.
   - Its reconcile questions and any REVISE that changes the spec → your `clarify-first` batch; send the answers back
     to the same agent. Unresolved after one round → the user decides.
3. **Plan check.** Run `ak-check-tasks <CHANGE_DIR>` (no model tokens). Never fix a finding yourself: findings go to
   the user verbatim as one `clarify-first` item (send back to the architect, which you then resume with them, or build
   as is); none → go on.
4. Commit `5-implementation/tasks.md` (and the architect's `Stale` marks in `3-technical/`): `docs(<slug>): tasks`.
5. **Offer the challenge.** One yes/no question, never skipped and never answered for the user: challenge `tasks.md`
   before the build (`/spec.challenge`: three fresh reviewers, every finding decided by the user)? Yes: read
   `${CLAUDE_PLUGIN_ROOT}/skills/spec.challenge/SKILL.md` and follow it from step 2 with `CHANGE_DIR`; its fold-in
   goes to this phase's architect; a fix from it (and from the plan check it re-runs) is committed as in step 4. Then
   Phase 3. Not offered on a resume past this step.

## Phase 3: coverage and team size

1. **Coverage, mechanical.** The `uncovered` findings of `ak-check-tasks <CHANGE_DIR>` (run after the last `tasks.md`
   edit): an open AC or EC no task covers → resume the architect with them and re-check, until none is left; one it
   says no task can cover → the user. Without
   `alignment.md` the architect also checks that every technical requirement in `3-technical/` has a task.
2. **Team size.** Count and sides: `ak-task-sides --side backend=<backend scope> --side frontend=<frontend scope>
   <tasks.md>` (scopes from the roster, comma-separated globs; without them the code paths in `stack.md`) prints each
   task's side and `count: <n> implementation tasks`. The mode is `--devs`, else the roster's `developers.mode`
   (`auto` when `developers` is null); `splitAbove` from the roster, else 30. `auto`: `fullstack-developer` at or
   below `splitAbove`, `backend-developer` + `frontend-developer` above. `single` and `split` force one. When every
   task sits on one side, only that side's developer runs, in any mode. A seat the roster disabled is not used: fall
   back to the other shape and say so. A task on `both` sides (or `none`) goes to the backend developer, and the
   frontend task that uses its contract waits for `contract ready <sha>`.
3. Say it in one line: `<n> implementation tasks → one developer (fullstack-developer)` or `… → backend-developer +
   frontend-developer`.

## Phase 4: build

1. **Baseline.** With no `baseline:` yet: add `baseline: <HEAD sha>` to `.change.yaml` (its `status: in-progress` is
   the claim, Phase 0 step 6); commit `chore(<slug>): start build`.
2. **Baseline gate run, once.** A Sonnet subagent runs the project's quick checks (`stack.md` "Verification"; never
   the full check set) in `CHANGE_WORKTREE` at the baseline and writes `<scratchpad>/checks-baseline.md`. The first
   Progress line of `tasks.md` is its result and SHA (`- baseline gate run · <result> · <sha>`). A red gate is a found
   bug (`fixing-found-bugs`): add a `[shared]` task for it, with a `## Plan change log` line; it is built in this run,
   never waved through as old. Phase 3's split stands: the task goes to the developer whose `scope` (else side) holds
   the failing files; files on both sides or neither go to the backend developer (the fullstack developer when the run
   has one), a seat that joins if Phase 3 left it out.
3. **Spawn the developers** chosen in Phase 3, in parallel, step "Phase 4" of `agents/developer.md`: worktree
   `<WORKTREES_ROOT>/<CHANGE_SLUG>-<seat>` (`WORKTREES_ROOT` from the resolver) on the new branch
   `<CHANGE_BRANCH>-<seat>` from the change branch tip (give its SHA), their `scope` globs (none: the files their
   tasks name), their task ids and how they finish (the CI rule; with `--no-pr`: `Local CI: --no-pr`). On a resume, first `git -C <WT> rev-parse -q --verify
   refs/heads/<CHANGE_BRANCH>-<seat>`: when the branch exists, the prompt says `Reuse: <worktree path> on <branch> at
   <its tip sha>` and lists only the task ids not yet committed there (the `Task:` trailers of
   `git -C <WT> log --format='%(trailers:key=Task,valueonly)' <change branch tip>..<branch>`), not the ones already
   built.
4. **While they build.** Relay `contract ready <sha>` to the waiting developer. A question the change folder answers:
   answer with the path. A technical or requirement question it does not answer: `clarify-first`, with the
   architect's files cited (one that blocks stories: the blocking-question rule); the Phase 1–2 architect is not woken. A structural spec change mid-build (a new endpoint,
   a changed data model): stop the affected developer, re-plan those tasks with a fresh architect agent, log it.
   A task a developer reports it cannot finish (it says why) → one `clarify-first` question: re-plan it (a fresh
   architect agent, as above), split it into a new change request (follow
   `${CLAUDE_PLUGIN_ROOT}/skills/spec.roadmap/SKILL.md` with `change`, id from `ak-roadmap next-id CR`, its pending
   items pre-filled; the task line takes the closed form `~~<text>~~ — moved to CR-<n>-<name> <date>`) or drop it
   (`~~<text>~~ — dropped <date>: <reason> · back when: <trigger>`); both forms are the templates `README.md`, section
   Ids, which `ak-roadmap check` and `ak-archive` read as closed. Each gets a `## Plan change log` line.
   A developer is finished when it reports its local branch and a green full run at its tip (`green <sha> <run url>`,
   or the local log); append one Progress line per finished developer (`- build <seat> · <task ids> · <tip sha>`).
   It reports `blocked` (its CI loop cannot progress) → the blocked rule, `blocked_loop: Phase 4 CI <seat>`.
5. **Split the blocked stories,** when every developer has finished and a blocking question is still `State: open`
   (the blocking-question rule). Follow `${CLAUDE_PLUGIN_ROOT}/skills/spec.roadmap/references/split.md` steps 3 to 5,
   with no proposal and no question: the stories its `Blocks:` lines name, plus every story that needs one of them (its
   step 2 rule), move; their open questions move with them, cut, tags kept. Each file the cut edits gets
   `Decided <YYYY-MM-DD>: <ids> moved to CR-<n>-<name>, blocked by Q<n> (clarifications.md)` where they stood. The
   follow-up's `.change.yaml` gets `depends: <this change's id>` and no `status: blocked` (its open questions show it
   Blocked, computed, until they are answered); after its split commit, `approved: <that commit>` (this change's
   approval carried over with its stories) in a `chore(CR-<n>-<name>): approved at split` commit; push its branch (not
   with `--no-pr`). Here the held tasks take the closed form
   `~~<text>~~ — moved to CR-<n>-<name> <date>` with a `## Plan change log` line; the plan check runs, then
   `docs(<slug>): split <ids> into CR-<n>-<name>`. The report names the follow-up and its open questions, answered
   with `/spec.roadmap answer <follow-up folder>`; then `/spec.implement <follow-up folder>` builds it.

## Phase 5: verify and merge

1. **Verify each developer**, before any merge. Spawn the `verifier` seat (step "Phase 5" of `agents/verifier.md`),
   one agent for the phase, never a developer's own. After the standard prompt part (its files, `CHANGE_DIR`,
   `CHANGE_WORKTREE`, the log folder, the lane rules), the brief is this block per developer, filled,
   and nothing else:

   ```
   Developer: <seat>
   Base: <the change branch tip it started from>
   Branch: <dev branch> · worktree <absolute path>
   Scope: <its scope globs | none>
   Claimed files: <the file list its report gives>
   Tasks: <its task ids>
   CI: green <sha> <run url | log path>
   ```

   It checks the commits, the diff and untracked files against the scope and the tasks' file lines, the claims against
   the diff, and runs each task's `VALIDATE:` command at the tip (the green full run at that tip stands for the gates;
   never run again), into `<CHANGE_DIR>/6-verification/reviews/verify.md`. A `FAIL` goes back to that developer
   (resume it: it fixes, then the CI rule again to a green tip), then resume the verifier: it re-runs the failed checks
   at the new tip, until it passes. A scope FAIL (`ak-unplanned-files`)
   for a file the work needs but no task names (the resumed developer says so) goes to a fresh `architect` agent (step
   "Phase 5: scope fix"): it adds the file to the right task in `tasks.md`; then the plan check, then resume the
   verifier to re-check that branch.
2. **Fold** each verified developer branch into the change branch, backend first: `ak-fold <dev branch>` (ak-git) in
   `CHANGE_WORKTREE`. It merges (`--no-ff`), checks the branch is in HEAD, then removes the developer's worktree and
   local branch and its remote branch if still there, and prints what it removed (a worktree it kept goes in the report
   as printed). Then stop that developer. A conflict (exit 2, the files listed; the merge aborted) goes back to that
   developer (resume it, step "Merge conflict"): it merges the change branch into its own branch, resolves, runs the CI
   rule to a green tip and reports it; then fold again.
3. **Check the merge.** Resume the verifier for the merged HEAD (its "merged HEAD" round: the change's checks). Fill
   `<templates>/6-verification/verification.md` into `<CHANGE_DIR>/6-verification/` on first use and add the run under
   `## Gate runs` (`changed`) with `Checked: <sha>` and its log path. Red → the fixer, then the verifier again, until
   green.
4. **Reconcile `tasks.md`.** Tick every task the merged diff ships (or whose TC the merged code satisfies). Leave a box
   open only for deferred or manual work, with `_Deferred: <reason>._` on the line, and for the full-check task (7d
   ticks it). Add the Progress line
   `- verify and merge · <ticked task ids> · <merged HEAD sha>`; commit `docs(<slug>): reconcile tasks`. Stop the
   verifier; check every developer is stopped.

## Phase 6: code review starts — draft PR, simplify

Every task is built and merged into the change branch: Code Review starts. Phases 6 and 7 are Code Review; a fix made
in them stays in Code Review.

1. **Draft PR** (skipped with `--no-pr`, and on a resume whose `.change.yaml` already has `pr:`). Before the push,
   print one line and go on without waiting, by the Merge authorization list, as written: a merge request →
   `Reading this as: merge — PR, then merge when CI is green. Say "PR only" to stop at the PR.`; anything else,
   unclear words included ("push it", "deliver", "done", "finish it") →
   `Reading this as: PR only — say "merge" or "ship-it" to merge it.` (merge-pr prints no second mode line on the hand-off.) Then
   `git -C <WT> push -u origin <branch>`, then write the title `<type>(<scope>): <summary>` with the Write tool to
   `<scratchpad>/pr-title.txt`, then `ak-forge pr create --base <DEV_BRANCH> --head <branch> --title-file
   <scratchpad>/pr-title.txt --body-file <file> --draft` (ak-git plugin; never type the title inline: inside double
   quotes the shell runs its backticks and `$(...)`), with `DEV_BRANCH` from the resolver (the branch
   `ak-create-feature-branch` started it from). The body fills the project's `.github/PULL_REQUEST_TEMPLATE/` when it
   has one; otherwise: what changed, **Root cause** (`n/a — new behaviour`), **Where to start** (3–5 `path:line`),
   the change folder path and a link to `<CHANGE_DIR>/6-verification/verification.md`; **Proven by**, **Not tested**
   and Known shortcuts say `after agent QA` (Phase 8 fills them). Right after it (it prints `{number,url}`; `<n>` is
   its `number`): add `pr: <n>` to `.change.yaml` (`pr: "!<n>"`, quoted (a bare `!` starts a YAML tag), when
   `ak-forge which` prints `gitlab` first: the value names its forge, a GitHub PR or a GitLab MR); `status` stays
   `in-progress`; add the Progress line `- code review · started · <HEAD sha>`. Commit `chore(<slug>): record PR #<n>`
   (`MR !<n>` on GitLab) and push: the change is in Code Review, and `ak-roadmap status` finds its merge later (Done,
   then Released).
2. **Simplify.** Write `git -C <WT> diff <baseline>..HEAD` to `<scratchpad>/diff-6.patch`. Spawn the phase-6 agents
   (the `simplify-reviewer` seat) with that file, its HEAD SHA, the severity lines above and the log folder. It fixes
   its own low and medium findings in one `refactor: simplify pass` commit and runs the change's checks, their whole
   output in a log; what it raises joins Phase 7's list. Record its gate run (`changed`, with the log path) in
   `verification.md` and the Progress line `- simplify · <gate result> · <sha>`.

## Phase 7: review

1. **7a, review, in parallel and read-only.** Write `<scratchpad>/diff-7.patch` at HEAD (from `baseline`). Spawn in one
   message: a new agent of the `architect` seat (step "Phase 7a"; tell it whether the roster has a `spec-verify` seat,
   since without one it also checks every AC and EC), the `security-reviewer` (step "7a"; with its checklists: when
   ak-quality is on, the second column of each row `ak-check-all --changed-files --base <baseline> --checklists`
   prints in CHANGE_WORKTREE, as a path under the folder that holds `.agent-kit/`; without ak-quality, every
   `review.pathChecklists` glob the diff's paths match), and every other phase-7 agent of the roster except
   `exit-reviewer` and `spec-verify` (agent QA runs it, Phase 8, never before the exit). Each gets the diff file, its
   SHA and the severity lines.
2. **7b, sorting (you).** Read each verdict and finding list, not the full reports. Merge duplicates, also the same
   problem on other lines, keeping the higher severity; never lower one a reviewer gave. Write the `## Findings` table
   of `verification.md`: label `fix` for low and medium findings and low or medium spec gaps; `escalate` for high,
   critical, behaviour changes and any gap someone wants accepted instead of built. Escalations go to the user as one
   `clarify-first` batch; the user's "fix" makes a row `fix`, "accept" makes it accepted (with the reason; a gap that
   changes behaviour updates the spec as the frozen-requirements rule says).
3. **7c, fixing.** Resume the Phase 7 architect with the `fix` rows (step "Phase 7c"). A `contest #n` reply makes the
   row `contest` and joins the next `clarify-first` batch; it is never dropped. Note the SHA before the first fix.
4. **7d, re-check.** First, always (also with no `fix` row), the full check set at HEAD: push, then read the PR's
   own CI with one background wait, `ak-pr-wait <n>` (act on its completion notice; never poll). Green (`green: … at
   <sha>`) → a `## Gate runs` line tagged `full`, `Checked: <sha>`, the run URL as its log. Red (`FAIL <check> <link>`
   lines) → the fixer with every failure at once, push, wait again, until green (it blocks only when the fixer has
   nothing new to push or the wait cannot run). Exit 3 or 9 (the PR has no checks), and
   with `--no-pr`: a Sonnet subagent runs the full check set locally at HEAD into `<log folder>/check-all-<sha12>.log`
   instead. When this run's 7d is green, tick the `[shared]` full-check task of `tasks.md`. Resume the security reviewer
   with the new diff, its SHA and the fixed security rows (step "7d"); without a `spec-verify` seat the architect
   re-checks the gap rows. Update the table.
5. **7e, exit.** Write `<scratchpad>/diff-7c.patch` (from the SHA before 7c to HEAD) and spawn a **new**
   `exit-reviewer` agent every time; never resume one for a new verdict. Exit when, all at HEAD: the exit reviewer
   APPROVEs and no security row is open (without a `spec-verify` seat also: every AC and EC met or accepted).
   Otherwise another 7c–7e round, until it exits. On exit, fill the `## Exit` lines of `verification.md`,
   each with `Checked: <HEAD sha>`: Exit reviewer (fresh) = the exit reviewer's verdict, Security =
   `no open finding` (without the seat also Acceptance = `PASS` from the architect's AC/EC check; with it, agent QA
   fills Acceptance); then add the Progress line `- review · APPROVE · <HEAD sha>`, commit `docs(<slug>): review` and
   push: the change is Ready for AQA. Stop every Phase 7 agent before Phase 8.
6. **A whole missing story the user decides to build:** the Phase 7 architect adds its tasks (with a plan change log
   line) and every Phase 7 agent stops, its state left in `verification.md`. Then one scoped re-run: Phase 4 with a
   new developer and only that story's tasks, Phase 5, Phase 6 on the new diff only, Phase 7 with new agents on the new
   diff and the open rows, then Phase 8 (its acceptance re-checks every row). A second missing story stops the run for the user. The
   report says why Phase 3 missed it and what closes that class.

## Phase 8: agent QA, then ready

Agent QA runs once, on the final code: the commit the exit approved.

1. **Start** only when Phase 7's exit holds at HEAD (`ak-stale-verdicts <CHANGE_DIR>`: the Exit reviewer line is an
   APPROVE and the Security line `no open finding`, both current at HEAD; else back to Phase 7). Add the Progress line
   `- aqa · started · <HEAD sha>`, commit `docs(<slug>): agent QA started` and push: AQA In Progress.
2. **Full gates.** The newest `full` gate run counts when `ak-stale-verdicts` says it is current at HEAD; else read the
   PR's CI at HEAD once more (as 7d does), so the PR never turns ready without a full run current at HEAD. When the
   newest `full` line's log is a run URL, the acceptance check (step 3) needs a test log: a Sonnet subagent runs the
   change's checks at HEAD with every test's line kept (`AK_CHECK_OUTPUT=full ak-check-all --changed --base
   <baseline>`) into `<log folder>/check-all-<sha12>.log`, a `changed` line (the change's checks, never the full set
   again). When the
   ponytail plugin is installed, run `/ponytail:ponytail-debt` on the change: each shortcut the change added is listed
   under "Known shortcuts".
3. **Acceptance.** With a `spec-verify` seat: spawn a **new** `spec-verify` agent (it never saw the build) with the
   `spec.verify` skill file (`${CLAUDE_PLUGIN_ROOT}/skills/spec.verify/SKILL.md`, section Procedure), the inputs
   `ak-verify-inputs <CHANGE_DIR> <scratchpad>` makes (the freeze diff, the unplanned-file list and step 2's check-all
   log, with whether it counts at HEAD) and the ids the user accepted. Record its verdict as `spec.verify` step 6 does:
   the Acceptance line of `## Exit` with `Checked: <HEAD sha>` and one `## Findings` row per `gap` or `freeze`.
   Without the seat, the Acceptance line from 7e stands.
4. **Browser checks** run only when `stack.md` "Verification" names a browser-QA skill or command: run it on the
   branch (`fixing-found-bugs` for what it finds). Otherwise it is "Not tested".
5. **Verdict.** Agent QA passes when, all at the step 1 SHA: the full gate run is green, `spec-verify` says `PASS` (a
   gap the user accepted by name does not block) and the browser check found nothing. Otherwise it fails: add the
   Progress line `- aqa · failed: <ids> · <step 1 sha>` (the failed AC and EC ids, `gate <name>`, `browser`, comma
   separated), commit `docs(<slug>): agent QA failed` and push: the change is back In Progress. Sort the failures as
   7b does (a gap someone wants accepted, high, critical and behaviour changes go to the user as one `clarify-first`
   batch); the `fix` rows go to the fixer. Then only the fix is reviewed: add `- code review · started · <HEAD sha>`
   (committed and pushed), write `<scratchpad>/diff-8.patch` (step 1 SHA to HEAD), spawn a new `security-reviewer`
   (step "7a") and a new `exit-reviewer` on it, with the exit rule of 7e (its `## Exit` lines, the
   `- review · APPROVE` line, commit and push). Then agent QA again from step 1, at the new HEAD; step 3
   resumes the same `spec-verify` agent with fresh inputs for its re-check of the failed rows (its section Re-check),
   until it passes (`blocked_loop: Phase 8 agent QA` when it cannot progress).
6. **Pass.** Commit `<CHANGE_DIR>` (`6-verification/` with the reviewers' reports in `reviews/`, the evidence behind
   each verdict line; `clarifications.md` and any Decided edits) with the Progress line
   `- aqa · passed · <step 1 sha>`: `docs(<slug>): verification`, and push: AQA Done.
7. **Ready** (skipped with `--no-pr`: report the branch as ready). Write the full body to `<scratchpad>/pr-body.md`:
   the draft's body with **Proven by** (each gate passed / failed / not run, with its `Checked:` SHA; the review and
   agent-QA verdicts), **Not tested** (always present) and Known shortcuts filled;
   `ak-forge pr edit <n> --body-file <scratchpad>/pr-body.md`, then `ak-forge pr ready <n>`.
8. **Cleanup:** every agent stopped, every developer worktree gone (`ak-fold` removed each; one it kept: `ak-git-sync --remove`), every server an agent started stopped (name
   the ports checked), the scratchpad diff files, `pr-title.txt` and `pr-body.md` deleted.
9. **Report:** the PR link; `Found and fixed` with commit SHAs; each gate with its `Checked:` SHA; what was not run and
   why; open questions.
10. **Hand off to merge-pr.** Last step, after the PR is marked ready. Unless the request is **merge** by the Merge
   authorization list (a merge word, or an approved plan that says to merge) it is **PR only**, a bare `/spec.implement`
   included → stop at the report, whose last line is `PR #<n> is open — say "merge" or "ship-it" to merge it.` On a merge request run the
   merge-pr skill (ak-git plugin) with `<n>` and follow it to its report: it waits for green (`ak-pr-wait`), fixes
   failing checks in its bounded loop, squash-merges, verifies and syncs; a merge the user made by hand meanwhile ends
   in `ak-pr-wait <n> --sync`. Its Step 0 accepts this hand-off for the PR opened in this run.

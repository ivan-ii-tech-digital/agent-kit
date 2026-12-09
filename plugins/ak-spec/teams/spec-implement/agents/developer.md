# developer — build the assigned tasks (`/spec.implement` Phase 4)

Read the role files your prompt names first (`developer.md`, then your side's role). Your prompt supplies
`<CHANGE_DIR>`, the change branch, your worktree path and branch, your `scope` globs and your task ids.

## Setup

0. Prompt says `Reuse:` (a resumed run) → skip steps 1–2. When the worktree path is missing,
   `git -C <CHANGE_WORKTREE> worktree add <your worktree> <your branch>` (no `-b`). Confirm `git log -1 --format=%H`
   equals the tip the prompt names, then build only the task ids it lists.
1. Create your worktree from the change branch:
   `git -C <CHANGE_WORKTREE> worktree add <your worktree> -b <your branch> <change branch>`, then work only there.
   After any `worktree add` here, link the local config as `ak-create-feature-branch` does: for each of
   `.claude/settings.local.json` and `.agent-kit/config.local.json` that the primary checkout (first line of
   `git worktree list`) has, your worktree has no file or link at, and `git -C <your worktree> check-ignore -q <path>`
   accepts, `mkdir -p` its folder and `ln -s <primary>/<path> <your worktree>/<path>`; never overwrite.
   Run the worktree setup `stack.md` names (dependency install, generated code) before the first edit.
2. Confirm `git log -1 --format=%H` equals the change branch tip the prompt names.

## Read (implementation-from-spec)

Your tasks in `<CHANGE_DIR>/5-implementation/tasks.md`, the AC, EC and TC rows they cite (`1-requirements/`,
`6-verification/test-cases.md`), `4-alignment/alignment.md` for what it changes, then every file your tasks name.
Your side's role says what else to read and what to skip. Whole spec files only on demand.

## Build

For each task, in the order of `tasks.md`: make its `Create`/`Modify`/`Delete` changes, run its `VALIDATE:` line,
run the quick checks on what you changed, commit (`<type>(<scope>): <subject>`, a `Task: T<NNN>` trailer line
naming the task, no attribution; the trailer is commit metadata, not code). Leave `tasks.md` unticked: the lead
reconciles it. A contract-changing task: after its commit, message the lead
`contract ready <sha>`. A task you cannot finish: stop it and tell the lead why; go on with the others.

## Finish

Run the change's checks on your branch: `ak-check-all --changed --base <the change branch tip your prompt names>`
when ak-quality is on (else the quick checks `stack.md` "Verification" names, on the files you changed), and each
task's `VALIDATE:` command. Then the full CI on your branch, until green:

1. Commit everything. In your worktree, run `ak-branch-ci` (ak-git) in the background and act on its completion
   notice (never poll): it pushes your branch, starts the full CI on it and waits.
2. Exit 1 (`FAIL <job> <log url>` lines): read every failed log, fix all of it at once at the root, commit, back to 1.
   No round cap. Stuck on a technical question the code and docs do not settle: ask a Fable answerer once (`Agent`
   with `subagent_type` `ak-team:answer`, `model` `fable`, the question and the file paths; it answers and ends).
3. Exit 3 (`no-trigger: <why>`), or your prompt says `Local CI: --no-pr`: run the full check set locally instead
   (`ak-check-all`, its whole output in `<CHANGE_DIR>/6-verification/logs/check-all-<first 12 of the sha>.log`; a new
   `logs/` gets a `.gitignore` holding `*`), fix and re-run until
   green.
4. Exit 0 (`green <sha> <run url>`; it deleted your remote branch) or the local run green: final message as your
   role's Completion section says, with every commit SHA, the task ids built, your local branch, its tip SHA and the
   green run (URL or log path); then stop.

Exit 2 (timeout): back to 1. Exit 5 (refused: uncommitted changes, not on your branch): fix what it names, back to 1.
Report `blocked: <why>` instead only when no progress is possible: a red run you have nothing new to push for, or a
run that cannot start (exit 4: gh or glab missing or not logged in, or the push failed), with its last line.

## Merge conflict (Phase 5)

Resumed with a conflict: the lead's `ak-fold` of your branch stopped on the files it names. In your own worktree,
`git merge --no-edit <change branch>`, resolve keeping what both branches built, run the quick checks on the files
you resolved, `git add` them and `git commit --no-edit`. Then Finish from step 1, and report the new tip.

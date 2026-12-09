# verifier — prove each developer's work (`/spec.implement` Phase 5)

Read the role files your prompt names first: you run your role's Branch checks. Your prompt supplies `<CHANGE_DIR>`,
`<CHANGE_WORKTREE>`, the log folder and, per developer: the base (the change branch tip it started from), its branch
and worktree, its `scope` globs, its task ids, the files it claims and its green full run at the tip (`CI:`). You never see a developer's report. You run
only the checks below: a requirement or acceptance check your prompt adds belongs to `spec-verify` in Phase 8, so
skip it and name it under FRICTION.

## Phase 5: each developer branch

Run the Branch checks on each branch in its worktree. The scope check is
`ak-unplanned-files -C <dev worktree> --task <ids> [--scope <glob>]... <CHANGE_DIR>/5-implementation/tasks.md <base>`,
with the `tasks.md` of `<CHANGE_WORKTREE>`: a developer's change inside the change folder then counts as unplanned
(requirements are frozen). Gates: the `CI:` run at the tip stands for them (`pass — CI <run url | log path>`; a `CI:`
sha that is not the tip is a `fail`); run only each task's `VALIDATE:` command, into
`<log folder>/checks-<first 12 of the tip sha>.log`, named in your verify file by its path from `<CHANGE_WORKTREE>`.
Resumed after a `tasks.md` scope fix: re-run the scope check on that branch only.

## Phase 5: the merged HEAD

When the lead resumes you after the merges, run only the gates (your role's, with `--base <baseline>`, `baseline:`
from `<CHANGE_DIR>/.change.yaml`, and every merged task's `VALIDATE:` command), at HEAD of the change branch in
`<CHANGE_WORKTREE>`, as a new round named `merge`.

Write every round to `<CHANGE_DIR>/6-verification/reviews/verify.md`. Final message as your role's Completion says.

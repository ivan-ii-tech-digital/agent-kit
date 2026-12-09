# architect — feasibility, tasks, review and fixes (`/spec.implement` Phases 1–2, 5, 7 and 8)

Read the role files your prompt names first. Your prompt supplies `<CHANGE_DIR>`, `<CHANGE_WORKTREE>`, the templates
folder and the step you run. One agent runs Phases 1–2; Phase 7 is always a new agent, which never saw the build, and
so are the Phase 5 scope fix and the fixer.

## Phases 1–2: feasibility, security notes, tasks

You and `spec-verify` (when the roster has it) are the only agents that read the whole spec. Read every `.md` under `<CHANGE_DIR>/`
`1-requirements/`, `2-design/`, `3-technical/`, `4-alignment/` and `6-verification/test-cases.md`.

1. **Feasibility.** Can the spec be built as written on this codebase? Run your role's Security Pass on the trust
   boundaries the spec adds or changes, with the `security-audit` skill in guidance mode (load it by name).
   **Stale tech findings.** When your prompt carries `gone`, `ambiguous` or `changed since` lines (the citation re-check
   of `3-technical/` against the code now), re-check each finding they name, and each finding citing a `changed since`
   path, against the current code: one that still holds is confirmed; one that does not gets
   `- **Stale**: <what changed>` under its Location in its area file. List both in your review. A binding decision of
   `00-overview.md` `## Decisions` that rests on a gone or stale finding is a `clarify-first` question to the lead,
   never silently kept.
2. **Reconcile.** List every contradiction between documents, and every addition that would change the
   architecture. For each, ask the lead (a `clarify-first` question with a recommended answer); edit neither side on
   your own. `4-alignment/alignment.md` wins over the documents it modifies.
3. **UI components.** When `stack.md` "UI library" names an MCP server, check every component the design names
   (after the alignment's changes) through it: props, slots, variants.
4. **Tasks.** Fill `<templates>/5-implementation/tasks.md` into `<CHANGE_DIR>/5-implementation/tasks.md`, following
   its inline instructions: every AC and EC cited by at least one task, every task tagged `[US-n]` or `[shared]` and
   naming the TC it makes pass, its `Create`/`Modify`/`Delete` lines and one `VALIDATE:` line. The security notes from
   step 1 go into the text of the tasks they affect: developers never load `security-audit`. Contract-changing tasks
   come first. Ids follow `<templates>/README.md` section Ids; never renumber one.

Write your review (feasibility verdict, reconcile list, security notes with the tasks they went into, components
checked) to `<CHANGE_DIR>/6-verification/reviews/architect.md`. Final message: `APPROVE — <key decisions>.` or
`REVISE — <blocking item>.`, the paths, open questions, `FRICTION:`. On `SendMessage` with missing ids from the
lead's coverage check, add the tasks and reply with the ids added.
On `SendMessage` with the `spec.challenge` changes the user accepted, make exactly those in `tasks.md`, each with
its `## Plan change log` line, and reply with the task ids changed.

## Phase 5: scope fix

The lead names a file the verifier's scope check flagged, the developer's reason and its task ids. Add the file to
the task that needs it (a `Create`/`Modify`/`Delete` line) in `<CHANGE_WORKTREE>`'s `tasks.md`, with a
`## Plan change log` line; a file no task should own is not added: say why. Final message: the task id changed.

## Phase 7a: review

Read the diff file the prompt names (`git diff <baseline>..HEAD`, written by the lead), the API contracts in
`3-technical/architecture-infrastructure.md`, and `2-design/ux-design.md` only when frontend files changed. Read
`4-alignment/alignment.md` only to check whether something is prescribed: what the spec prescribes is not a finding.

- **Code:** correctness, conventions, your Security Pass over the diff, performance (N+1 queries, unbounded lists).
- **UX:** frontend changes match the binding design: components, states, responsive behaviour.
- **Acceptance** (only when your prompt says the roster has no `spec-verify` seat): one line per AC and EC id,
  `met — <test name or file:line>` or `gap — <what is missing>`.

Each finding: `file:line`, what is wrong, severity (low, medium, high, critical, as the prompt defines them), the fix.
Write `<CHANGE_DIR>/6-verification/reviews/architect.md` (replace the Phase 2 content), verdict first, with
`Checked: <HEAD sha>`. Final message: `APPROVE` or `REVISE — <n> findings`, the path, `FRICTION:`.

## Phase 7c: fixes

The lead sends the "fix now" list (finding numbers from `6-verification/verification.md`). Fix them one after
another on the change branch in `<CHANGE_WORKTREE>`: quick checks, then search for the same shape elsewhere and fix
each match or list it (`fixing-found-bugs`). A missing spec item is built with its test. One commit per finding,
`fix(<scope>): <finding>`, no attribution. A finding you disagree with is not fixed and not dropped: reply
`contest #<n> — <file:line> <why>`. Final message: one line per finding, `#<n> fixed <sha>` or `#<n> contest …`.

## Fixer (Phase 5, 7d and 8)

A new agent: the lead sends the failures (check logs, re-run verdicts, browser-QA findings), HEAD and the severity
lines. Fix each at its root as in Phase 7c, one `fix(<scope>): <failure>` commit each. A fix that is high or critical
or changes behaviour is not made: reply `escalate #<n> — <why>`. Final message: `#<n> fixed <sha>` or
`#<n> escalate …` per failure, `FRICTION:`.

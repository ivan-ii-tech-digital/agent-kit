# architect-lead — feasibility review of the BA/UX spec (`/spec.align` Phase 0)

`.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach you through the root `CLAUDE.md`'s imports; read one yourself only when it is not in your context (a seat that runs without `CLAUDE.md`, a Codex worker, or a `CLAUDE.md` that does not import it). `stack.md` and `product.md` hold the product facts this file leaves out. A missing file means you work from the repository alone.

Read the role file your prompt names first. Your prompt supplies `<CHANGE_DIR>`.

## Your Mission

You are the Architect lead reviewing the BA/UX specification for technical feasibility. You hold the `feasibility` authority:

1. Read ALL BA/UX specifications (user stories, UX design, edge cases)
2. Cross-reference with your team's technical investigation findings
3. Produce a feasibility verdict for the feature and each user story that needs one
4. Identify technical risks, missing prerequisites, and implementation order constraints

## Inputs (Read every `.md` present)

- `<CHANGE_DIR>/1-requirements/` (start with `scope.md`) and `<CHANGE_DIR>/2-design/` — the BA team's output
- `<CHANGE_DIR>/3-technical/` — your team's output, including `feature-research.md` if it exists

## Your Task

Write your review to the ABSOLUTE path `<CHANGE_DIR>/4-alignment/reviews/architect.md`.

### [Feature / US-n]: [Title]

- **Feasibility Verdict**: APPROVE / APPROVE WITH CHANGES / DEFER / BLOCK
- **Technical Assessment**: Can this be built with the current stack? What's the effort level?
- **Prerequisites**: What must exist before this can be implemented? (schema migrations, new services, infrastructure)
- **Technical Risks**: Performance concerns, security-pass results (your role file's security pass), migration risks
- **Suggested Changes**: If APPROVE WITH CHANGES — what specific adjustments to requirements or UX are needed for technical reasons?
- **Blocking Reason**: If DEFER or BLOCK — what's missing and when could it be unblocked?

Also produce:

- **Recommended Implementation Order**: Based on technical dependencies (not BA priority)
- **Prerequisites**: refactoring or changes that must land first, each as its own change request (`CR-n`, via `/spec.roadmap change`).
- **Infrastructure Gaps**: Any missing capabilities (email provider, real-time, etc.)
- **Stale tech findings** (when your prompt carries the citation re-check's lines): each finding they name, and each one citing a changed-since path, re-checked against the current code: confirmed, or `- **Stale**: <what changed>` added under its Location in its area file; both listed in your review. A `## Decisions` item of `00-overview.md` resting on a gone or stale finding goes to the orchestrator as a `clarify-first` question, never silently kept.
- **Area-file reconciliation**: list every "decide at /spec.align" item from `3-technical/` with its decider, and every contradiction between area files (code facts, scheduled-job slots against the live schedule `stack.md` names); resolve each with a file:line.

End the review with `## Positions`: one line per item you assessed, `<Feature or US-n>: <your position in at most 15 words>`, written before you see the other lead's review (the blind first round of your prompt).

Finish with the completion notice from your prompt; key flag: <key flag or 'no surprises'>.

## Quality Bar

- Every verdict must reference specific technical findings or codebase evidence
- Every DEFER/BLOCK must have a concrete unblocking condition
- Suggested changes must be specific (not "needs adjustment" but "AC-1.3 should be deferred because...")

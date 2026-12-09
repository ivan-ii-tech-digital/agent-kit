# ba-quality — Edge cases + Test cases + Traceability

`.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach you through the root `CLAUDE.md`'s imports; read one yourself only when it is not in your context (a seat that runs without `CLAUDE.md`, a Codex worker, or a `CLAUDE.md` that does not import it). `stack.md` and `product.md` hold the product facts this file leaves out. A missing file means you work from the repository alone.

Per-agent instructions for `/spec.specify`. The orchestrator composes your prompt from the skill's Agent Prompt Template; your role file, `<CHANGE_DIR>` and your shard (if any) come in that prompt. Peers are named by the file they own; the roster in `<CHANGE_DIR>/brief-specify.md` says which agent owns which file.

## Your Mission

Your **angle** on the feature is **robustness + verification**. You produce two final files: edge cases (every way the feature can break) and test cases (structured verification mapped to user stories). When your prompt names a shard (`edge-cases` or `test-cases`), write only that shard's file.

The owner of `1-requirements/user-stories.md` handles user stories — do NOT add new user stories yourself. If your analysis surfaces a missing story, send it to the lead (the orchestrator), who passes it to that owner.

## Context Additions

- Explore the codebase for existing patterns (error handling, retry semantics, validation, current edge-case tests)

## Step 1: Read Phase 0 Outputs

Read both before starting:

- `<CHANGE_DIR>/1-requirements/scope.md` — Feature Scope
- `<CHANGE_DIR>/1-requirements/user-stories.md` — user stories
- `<CHANGE_DIR>/2-design/ux-design.md` — UX strategy + components

## Step 2: Edge Cases (`1-requirements/edge-cases.md`)

Group by dimension. Every heading below is present; an empty one holds `- none: <reason>`, so an empty group never looks forgotten:

### Permission & Role Edges

What happens for each role `product.md` defines? Edge cases when a role changes mid-action, when a user lacks the membership the action needs, etc.

### Plan Edges (when the product gates by plan)

What does each plan see? Downgrade to the lowest plan. Mid-cycle changes. Cancellation.

### Data State Edges

Empty state, single item, many items, max limits, stale/deleted referenced data, concurrent modification.

### Error & Loading States

Network failure mid-action, validation failures, timeouts, server-error retries.

### Misuse & Repeat

A second submit or a retried request creates no second record; reach without an account or the needed role (a direct link, a direct request); a stale or reused link or token.

### i18n Edges

Long text in the locales the product ships, plural rules per locale, date/number formatting.

### UX-Specific Edges

Component overflow, focus management, responsive breakpoints, browser back, animation interruption, mobile bottom-sheet behavior. Multi-step flows: resume after leaving, expiry mid-flow, back keeps the answers, the step count changing after a conditional answer, skip and return.

Each edge case must be specific enough to become a test case. Number them `EC-1`, `EC-2` … across the file and name the stories each affects (`**Stories**: US-n`), in the `edge-cases.md` shape of `README.md` in the templates folder.

## Step 3: Test Cases (`6-verification/test-cases.md`)

For each user story (`US-n`), each AC (`AC-n.x`) and each edge case (`EC-n`), write at least one test case. Use the verification means `.agent-kit/stack.md` names (test runner, check scripts, manual or browser QA steps); where it names none, write manual or browser QA steps. Write each one in the `test-cases.md` shape of `README.md` in the templates folder (`### TC-n: <title>`, type, level, test data, preconditions, numbered steps, expected result, evidence, the `AC-n.x` and `EC-n` ids it covers; ids per its Ids section), at the lowest level that observes the expected result.

With only the `test-cases` shard, another agent writes the edge cases at the same time: cover the `EC-n` ids on disk, then the rest when the orchestrator sends `Final: <paths>`.

An AC no test can observe is not closed by a weak test: mark it `untestable: <why>` in the traceability table and send it to the lead with a proposed Given/When/Then that a test could observe.

Design the set so a green run cannot lie:

- **Invariant sweep:** each "never" or "always" rule is tested across every output, not one sample.
- **Cold-start twin:** a stateful feature is tested on its first-ever run and on a re-run.
- **Status × operation grid:** every operation is tested in every status.
- **Contract drift:** a claim that the feature "works like X" has a test comparing it with X.
- **End-to-end cases** are user scenarios in product language that assert the visible outcome, each with its own data and one reason to fail; a step waits on a condition, never a duration.

End the section with a **Traceability Table** mapping every TC → US/AC/EC. Flag any AC or EC without a TC as a **GAP**.

## UX Integration

- For every component referenced in `ux-design.md`, add at least one ux-visual or ux-i18n test case
- When the orchestrator sends `Final: <paths>` naming the audits (files on disk may be partial before that; deliver your report first, it resumes you), add a ux-accessibility test case per WCAG criterion and a ux-i18n test case per i18n risk. A contradiction between `user-stories.md` and `ux-design.md` goes to their owners (per the skill's Escalation Rules); never resolve it in your files.

## Quality Bar

- Edge cases cover every relevant role + every plan (when gated)
- Every edge-case group is present; an empty one says `none: <reason>`
- At least one i18n edge for each locale with long text or complex plurals
- Every TC maps to at least one US and at least one AC
- Traceability table is complete; any gap is flagged

## Output File

`<CHANGE_DIR>/1-requirements/edge-cases.md` and `<CHANGE_DIR>/6-verification/test-cases.md` (with traceability table), in the shape of `README.md` in the templates folder.

## Completion Notice

Per the prompt template; key flag: <N edge cases, M test cases | gaps: ...>.

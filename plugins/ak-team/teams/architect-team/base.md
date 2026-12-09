# architect-team — shared orchestration pattern

> Shared plumbing for `/spec.tech` and `/tech.audit`. Both skills spawn the Architect agents the resolver lists in `team.resolved.json` (default flavors: infra, quality, perf, refactoring; `/spec.tech` can add architect-feature) that cover a topic or codebase from distinct angles and write their final per-area files; `/tech.audit` adds a cross-review; the orchestrator writes only the overview (and the audit's fix-queue). Each skill references the appropriate section of this file and adds only its unique pieces (output paths, Phase 0, synthesis specifics).

## Shared Execution Rules

- **Do NOT pre-read role files.** Each spawned architect reads its own files from the paths in its prompt; the orchestrator needs only `team.resolved.json`. There is no team-creation step; spawning follows `spawn-team-with-command-model`.
- **Architects can message each other** during the audit cross-review to debate findings (`/tech.audit` seats are locked to teammates). Subagent seats and Codex workers cannot; the lead relays.
- **Known limits** — facts that live outside the repository (live database state, dashboard settings) that an architect cannot read go under Needs Validation with the exact read-only check for the lead.

## Shared Agent Output Validation (core)

Validate each file (headings + Summary via `grep -n '^#'`; fixes until valid) before cross-review; stop per `runtimes/claude.md`; with these specifics:

1. **Format** — a Findings section in the `architect-findings.md` shape, plus a Summary section; a file with no findings lists the files reviewed and the patterns checked (architect-findings.md)
2. **Substance** — findings cite specific file paths and line numbers, not generic observations. Mechanical first: `ak-check-citations --root <repo root> <file>...` (this plugin's `bin/`) checks every finding's cited path exists, its lines lie inside the file and its Evidence line is found there; each `FAIL` line goes to that agent in its one retry round; one still failing after it is named in the overview as an unverified citation
3. **Role constraint** — the architect stayed within its assigned focus area(s)

## Shared Composing-Prompt Pattern

The skill substitutes `{MISSION_VERB}`, `{TOPIC}`, `{OUTPUT_LOCATION}` into the composed prompt below; every path comes from the agent's entry in `team.resolved.json`. A flavor `roleFile` (`architect-infra.md` …) carries Focus Area + instructions only and names its parent in `extends: architect.md`; the resolver puts that parent in the agent's `readFirst`.

The composed prompt **references role files by absolute path** instead of inlining their content; the agent Reads them itself. An agent with folded seats gets every folded `instructionsFile` and every folded output path too.

```
You are an Architect. **First, Read these files before doing anything else** — they define your authority and your area-specific focus:
  <each readFirst file, in order>
  <roleFile>
  [<paired roleFile> — /spec.tech small mode only: you also cover this flavor's area]
  <instructionsFile>
  [<folded[i].instructionsFile> ... — you also cover these areas, one after another]

## Mission
You are {MISSION_VERB} the codebase from the perspective of the focus area(s) above.

<topic>
{TOPIC}
</topic>

## Output Location
{OUTPUT_LOCATION} — write: <outputs, absolute> [and <folded[i].outputs, absolute>]

[Skill-specific appendices, if any — e.g., /spec.tech appends "Research Context from Lead Architect" + "Your Specific Tasks" when architect-feature ran in an earlier phase]

## Output

Write each final findings file to its absolute path above, in the shape of your instructions file (`architect-findings.md`), ending with its `## Summary`.

Your final message is your report: `Done. Output at <path(s)>. <N findings of severity X | one-line key flag>.` then `FRICTION:` (max 3 lines, or `FRICTION: none`). No chat recap.
```

## Per-architect findings file

Every flavor seat's `instructionsFile` is `architect-findings.md` (this folder): the shape of the final per-area file.

## Shared Phase 2: Cross-Review (`/tech.audit` only; paths only — NOT inline content)

Runs only when the resolved roster has two or more architects. After all of them complete their reports:

1. Each agent's file is at `<AUDIT_DIR>/<output>`. The orchestrator does NOT inline these into messages.
2. Send each architect a focused review message containing **paths to peer outputs**, not content:

   > "Phase 2 cross-review. Read the peer reports at:
   >
   > - `<AUDIT_DIR>/<peer output>`
   > - [... one line per peer output in the resolved roster]
   >
   > Verify: <focused review question, e.g. 'Does the perf finding about cursor pagination affect your endpoint design?'>. Add a finding you newly found under your own `## Findings`, as the next `### Finding N: <title> (cross-review) {#finding-<seat>-N}` in the architect-findings.md shape; put only disagreements with a peer's finding in a `## Cross-Review Notes` section of your own file. Reply with a ONE-LINE notice: 'Cross-review complete. <gaps flagged | aligned>.'"

3. Architects message each other directly to debate. Max 1 round of peer-to-peer resolution; unresolved → escalate to orchestrator.
4. Collect the final messages from every architect, then run `ak-check-citations --root <repo root>` again on every file the cross-review changed. Each FAIL line goes to its architect, fixed until it passes; a FAIL its architect cannot fix (no progress) is named in the overview as an unverified citation. Then `TaskStop` them all in parallel.

## Shared Cleanup Pattern

`TaskStop` (Claude) or `worker-stop` (Codex) any agent still running; stop any server an agent started and name its port; remove temporary files the run created. Commit only when the skill or the user says so. The final report names the location and findings count.

# `/spec.from-code refresh`: the drift report

Which phase 0 lines are no longer true? A report only: you edit no file under `docs/`, and commit nothing.

1. **Drift.** Run `ak-phase0-drift` at the repository root (read-only). Exit 2: say its message (no phase 0:
   `/spec.from-code` writes it first; `read-at:` not in this clone) and stop. `HEAD=$(git rev-parse HEAD)`.
2. **Holding epics.** A `holds` line: none of the epic's cited files (the `- **Location**:` lines of its
   `evidence.md`) changed since `read-at:`; it holds as it is (no agent); say so.
3. **Per `touched` line** (its changed cited `files:` and the ids `edited:` by a change request since the epic was
   added; those are reported, never proposed for overwrite):
   - `ak-check-citations --root . <epic>/evidence.md`: each `FAIL` line is a citation that moved or changed.
   - The team as in `SKILL.md` step 4 (`--project` is the repository root; no ids are taken); one `verifier` (`fresh`) per touched epic, `--parallel` at once (the next as one finishes, until every touched epic is checked),
     with mode `refresh`, `Checked: <HEAD>`, the line's files, its edited ids and its output
     `<scratchpad>/from-code/<area>.refresh.md`.
4. **Report** to `<scratchpad>/from-code-refresh-<YYYY-MM-DD>.md`, and show it: per epic `holds` (untouched) or its
   counts; per id `changed` (what the code does now, `path:line`, and the proposed new line) or `gone` (the proposed
   struck line, for an HR `- **HR-n**: ~~<text>~~ — dropped <date>: not in code at <first 12 of HEAD> · back when:
   never`, an AC or EC the same way); the ids edited by a change, apart; the citation `FAIL` lines.
5. **Next.** Fixes are made with `/spec.roadmap req EP-n` and this report: its edit protocol shows each line before
   and after and writes only what the user accepts. Once every changed and gone id is settled and its evidence block
   re-cited, the same protocol may move `read-at:` to `HEAD` (the untouched epics' cited files did not change, so
   their citations still hold).

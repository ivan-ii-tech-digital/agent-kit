# move <phase>

The open items of a phase, each finished, moved to the next phase or dropped, only on the user's
choice per item. Nothing moves by default.

1. Run `ak-roadmap check <phase>` and list the open items: stories without a task, unticked tasks,
   GAPs, unticked exit criteria, epics not yet Done (`ak-roadmap status`).
2. For each item, ask: finish it, move it to the next phase, or drop it. For a move or a drop, ask the
   reason and what brings it back (`never` is valid).
3. **Move** (the next phase must exist; else offer `/spec.roadmap phase`):
   - A whole epic: `git mv docs/phases/<phase>/<epic> docs/phases/<next>/<epic>`; its `EP-n` and every
     link stay (links are ids).
   - Part of an epic: a new epic in the next phase (`ak-roadmap next-id EP`, `Depends on:` the old
     one); cut the unfinished stories, with their ACs and the edge and test cases that cite them,
     and their HR lines into it. An `HR-n` exists once, so it is moved, not copied.
4. **Drop:** an HR line takes the struck form (`/spec.roadmap req`, Drop); a dropped story, task, AC,
   EC or exit criterion keeps its line in the closed form `~~<text>~~ — dropped <date>: <reason> · back
   when: <trigger>` (`${CLAUDE_PLUGIN_ROOT}/templates/README.md`, Ids), so `ak-roadmap check` no longer counts it
   open; its number stays retired.
5. Every move and drop adds a Log line to the phase it leaves:
   `- [<today>] Moved|Dropped <id>: <reason> · back when: <trigger>`.
6. Write through the edit protocol; `ak-roadmap check --links` covers both phases.

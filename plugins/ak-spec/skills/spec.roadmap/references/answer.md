# answer [<scope>]

The owner answers the open blocking questions, one at a time: the questions `/spec.implement` (or anyone) tagged
`Blocks:` and `State: open` in a folder's `clarifications.md` (`${CLAUDE_PLUGIN_ROOT}/templates/README.md`, section
`clarifications.md`). That file stays the source of truth: an answer written there by hand counts the same.

1. **Find.** `ak-roadmap questions [<scope>]` (`<scope>`: a change or epic folder, a `CR-n` or `EP-n` id, a phase; none:
   every folder) lists each open blocking question with its folder and the stories it blocks. None → say so and stop.
   Per folder, `ak-resolve-change-dir "<folder>" --json` gives `CHANGE_DIR` and `CHANGE_WORKTREE`, the folder's own
   branch: edit protocol rule 1 is met there.
2. **Ask,** one question per message, in `ak-roadmap questions`' order: the question as its heading and block word it, which
   stories wait for it in plain words (from its `Blocks:` line), its options with the recommended one first. A
   counter-question or a "not sure yet" is not an answer (`clarify-first` rule 5): the question stays open; offer to
   skip to the next.
3. **Record** each answer at once (edit protocol rule 2: the lines before and after): under the question
   `Answer <YYYY-MM-DD>: <the owner's words>`, and its `State: open` becomes `State: answered` (never a second `State:`
   line). An answer that changes a
   story, an AC or a scope line: show that edit too, written only on the owner's yes, with
   `Decided <YYYY-MM-DD>: <decision> (clarifications.md)` beside it.
4. **Commit** in that folder's worktree, `docs(<slug>): answer Q<n>[, Q<m>]`, and push its branch when it is already
   on the remote (a change branch), so `ak-roadmap` sees the answer; open no PR.
5. **Re-approve.** A folder whose last open blocking question this answered: write `approved: <the answer commit>` to
   its `.change.yaml` (the owner answering as Product Owner is the approval; the one place this skill writes
   `approved:`), commit `chore(<slug>): approved after answers` and push as in step 4, so `ak-roadmap ready` lists it.
6. **Report.** Each folder now unblocked and Selected for Development; next `/spec.implement <folder>`. The questions skipped stay open and are listed. Then edit protocol rule 4.

# split <folder>

A specified epic or change folder whose stories are only partly ready splits by readiness: the ready stories
stay in the folder with their design and alignment, the others move to a follow-up change request that
`depends` on it. Readiness is recorded per folder, never per story: no story gets a ready mark.

1. **Read.** `ak-resolve-change-dir "<folder>" --json` gives `CHANGE_DIR` and `CHANGE_WORKTREE` (the folder's own
   branch: edit protocol rule 1 is met there). Read `.change.yaml`, `1-requirements/`, `clarifications.md`,
   `2-design/ux-design.md`, `4-alignment/alignment.md` and `6-verification/test-cases.md`; run
   `ak-roadmap check <folder>`.
2. **Propose.** One row per story: `US-n` · ready or not · why, with the source line · the stories it needs. A
   story is not ready when the alignment defers or blocks it, a `(blocking)` open question or an open `Blocks:` question of `clarifications.md` names it, or the check
   reports a gap in it. A story needs another when its ACs, edge cases or Independent test need what the other
   builds; a story that needs an unready one is not ready and moves with it. The user decides each row. Every
   story ready, or none: no split; say so and stop.
3. **Follow-up folder,** on the user's yes, created as `change` "One request" step 3 creates one (`ak-roadmap
   next-id CR`, the line through the scratchpad, `ak-create-feature-branch --short-name CR-<n>-<name>`; with
   phases the epic lists the slug under `changes:`). Add to its `.change.yaml` one line `depends: <id>`, the
   first folder's id: the `EP-n` of an epic folder, the `CR-n` of a change request, else its slug.
4. **Move, cut not copied** (edit protocol rule 2), into the same files of the follow-up: each moving story with
   its ACs, the edge and test cases that cite only moving stories, the `ux-design.md` rows, alignment lines and
   open questions that name only them. Ids never change, so each id a folder cites resolves inside it: a case
   that cites both sides stays and goes too, narrowed in each folder to its own stories' ids; the `AC-0.x`
   lines the moving stories need are copied (each folder keeps its own). The follow-up's `scope.md` opens as a
   change request's does: why (the reasons the stories were not ready), what it changes (the `EP-n`, the
   `HR-n` lines, the moved ids). `HR-n` lines stay in the epic; the moved stories keep their `Epic:` line.
5. **Check and commit.** `ak-roadmap check --links` on both folders, then one commit in each worktree:
   `docs(<first slug>): split <ids> into CR-<n>-<name>` and `docs(CR-<n>-<name>): stories split from <id>`.
6. **Report.** The first folder keeps its `status:`; its spec files changed, so an `approved:` it holds no longer
   makes it Selected for Development until the owner sets `approved:` to the split commit. Never write
   `approved:`. The follow-up starts at its entry status; next: `/spec.specify <follow-up folder>`, then
   `/spec.align`.

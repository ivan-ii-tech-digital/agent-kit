# epics [<phase>]

Add, split and ready-check the epics of a phase (the only one, when `<phase>` is omitted and one is
active; otherwise ask which).

## Add

One epic per user-facing functional area, never a technical layer. Folder
`docs/phases/<phase>/<area>/requirements.md` from `${CLAUDE_PLUGIN_ROOT}/templates/phase/epic/requirements.md`,
`id:` from `ak-roadmap next-id EP`; then its lines with `/spec.roadmap req <EP-n>`. Edit protocol.

## Ready check (before `/spec.specify`)

An epic is ready when all four hold:

1. Problem, Outcome, Out of scope and Depends on are filled (not placeholders), and it has an HR line.
2. Every `Depends on:` id resolves (`ak-roadmap find <EP-n>`) and is Done or Released (`ak-roadmap status`),
   or planned earlier in the phase.
3. Its Outcome names part of the phase's success signal.
4. It fits one change folder: one `/spec.specify` run can cover every HR line.

On a failure, recommend one move and let the user choose:

- **clarify:** the missing line is a `clarify-first` question;
- **split:** the patterns below;
- **spike:** the open technical question goes to `/spec.tech` first;
- **park:** `/spec.roadmap move` takes it to a later phase.

Ready → next: `/spec.specify docs/phases/<phase>/<epic>/`, once the epic is on the development branch: its work
branches from there, so a plan branch that adds it is merged first (its PR on the user's word). Once specified,
an epic whose stories are only partly ready goes to `/spec.roadmap split <epic folder>`.

## Split

Value first: a part with no user value on its own (a table, an endpoint) is not split off; it rides
with the slice that uses it. Then try, in this order, and stop at the first that works:

1. Workflow steps: the simplest end-to-end path first, thin; the later steps after.
2. Operations: "manage X" hides create, view, change, remove.
3. Business-rule variants: the common rule first, the exceptions later.
4. Data variants: one kind of data first (one currency, one file type).
5. Entry methods: one way in first (a form before an import).
6. Major effort: the first case carries the setup; the rest come cheap after it.
7. Simple, then complex: the core case first, the complications later.
8. Performance later: working first, fast second.
9. Spike last: when nothing above splits it, a time-boxed `/spec.tech` question first.

Keep a split only if it lets a low-value part be dropped or moved, or makes the parts closer in size;
otherwise keep the epic whole. Each new epic gets its own `EP-n`; HR lines move with their ids (cut,
not copied: an `HR-n` exists once). Edit protocol.

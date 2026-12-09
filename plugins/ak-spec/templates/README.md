# Spec file formats

Paths are relative to the change folder: an epic folder `docs/phases/<phase>/<epic>/` or a change folder `docs/changes/<slug>/` (layout below). Written directly by the agents in this final shape; consumed by the implementation command that fills `5-implementation/tasks.md`.

## Ids

The one id format for every spec file, skill and agent; others point here instead of repeating it.

| Id | Names | Written as (in) | Unique per |
|---|---|---|---|
| `HR-n` | high-level requirement | `- **HR-n**:` (the epic's `requirements.md`) | project |
| `EP-n` | epic | front matter `id:` (the epic's `requirements.md`) | project |
| `CR-n` | change request | folder name `docs/changes/CR-n-<name>/` | project |
| `US-n` | user story | `## US-n: <title>` (`user-stories.md`) | change folder |
| `AC-n.x` | acceptance criterion `x` of story `n`; `AC-0.x` for an AC shared by every story | `- **AC-n.x**:` under its story; `AC-0.x` in `scope.md` | change folder |
| `EC-n` | edge case | `- **EC-n**:` (`edge-cases.md`), with the stories it affects | change folder |
| `TC-n` | test case | `### TC-n: <title>` (`test-cases.md`), with the ACs and ECs it covers | change folder |
| `T<NNN>` | task, e.g. `T012` | `- [ ] T012 …` (`tasks.md`), tagged `[US-n]` or `[shared]`, naming the `TC-n` it makes pass | change folder |

- `n` and `x` are plain numbers from 1, no padding (`US-2`, `AC-2.1`, `EC-5`, `TC-7`). Links are ids, never paths.
- Ids are never renumbered or reused. A dropped item keeps its number retired; a new one takes the next free number. A dropped `HR-n` keeps its line in the form `templates/phase/epic/requirements.md` gives (text struck, id not).
- **Closed items.** A dropped or moved task, story, AC, EC or exit criterion keeps its line: its text struck, its id not, then the decision: `— dropped <date>: <reason> · back when: <trigger>` or `— moved to CR-<n>-<name> <date>` (or `EP-n`, `<phase>`). For example `- [ ] T002 [US-1] ~~Show the coupon line~~ — moved to CR-3-coupons 2026-11-26`, `## US-2: ~~Remove a product~~ (P2) — dropped 2026-11-26: no shop asked · back when: a shop asks`, `- **AC-1.2**: ~~<text>~~ — moved to …`, `- **EC-1**: ~~<text>~~ — dropped … — **Stories**: US-1`, `- [ ] ~~Launch in Spain~~ — dropped …`. `ak-roadmap check` (and so `ak-archive`) reads any line with a `~~…~~` span and the word `dropped` or `moved to` as closed (a struck id, `- [ ] ~~T003 …~~ dropped: …`, reads the same): never open work or a GAP; the ACs and ECs of closed stories only are closed with them, and a closed task does not count as a task of its story. Its links are still checked.
- An `AC-n.x` id names its story `US-n`, so a test case citing `AC-2.1` cites `US-2`; a test case has no separate story line.
- `HR-n`, `EP-n` and `CR-n` numbers come from `ak-roadmap next-id HR|EP|CR`, which scans every local and remote branch and worktree, the archive included.
- `ak-roadmap check --links` (the CI gate) follows these links: every HR sits in an epic with an `EP-n` id; when the project has `docs/phases/`, every story sits in an epic folder or in a change an epic lists; every task is tagged; every test case covers an AC or EC; no id is unknown or defined twice. `ak-roadmap check` (the archive gate) also reports open work and GAPs (an AC or EC with no test case).
- Change folders written before this format may tag tasks `[US1]` and cite `TC-NN.N`, and may have edge cases without ids. They stay valid: read `[US1]` as `[US-1]`; cite an unnumbered edge case by its text. To rewrite a `tasks.md` anyway: `sed -E -i 's/\[US([0-9]+)\]/[US-\1]/g' tasks.md`.

## Folders

```
docs/
├── phases/<phase>/                 optional; projects without phases use docs/changes/ only
│   ├── phase.md                    templates/phase/phase.md: status, goal, exit criteria, log
│   └── <epic>/                     one per functional area
│       ├── requirements.md         templates/phase/epic/requirements.md: EP-n, HR-n lines, changes it lists
│       ├── .change.yaml            once the epic's work starts
│       └── 1-requirements/ … 6-verification/
├── changes/<slug>/                 a change request (CR-n-<name>) or, without phases, any change;
│   ├── .change.yaml                written by ak-create-feature-branch (status: backlog); pr: <n> and merged: <commit> below
│   └── 1-requirements/ … 6-verification/
└── archive/                        mirrors phases/ and changes/; written only by ak-archive
```

`.change.yaml` records delivery for `ak-roadmap status`. Whoever opens the change's PR adds `pr: <n>` (the PR number; on GitLab `pr: "!<n>"`, the MR iid) and commits it on the change branch, so it lands with the merge; `ak-roadmap status` then finds the merge commit on the development branch, offline: for a PR (`pr: <n>` or `pr: "#<n>"`) the subject ending in `(#n)`, for an MR the subject ending in `(!n)` or the body line `See merge request <path>!n`. The prefix keeps the two apart: GitLab numbers restart at 1 after a move from GitHub. A `merged: <commit>` line, when present, wins. `/spec.implement` writes it right after it opens the PR; a PR opened another way adds it by hand. Its other one-line keys (the status list, the plugin README): `status:`, `approved: <commit>` (typed by the owner, never an agent, except the blocked-stories split of `/spec.implement` and `/spec.roadmap answer` after the last open blocking question (section `clarifications.md`): the folder is Selected for Development while no spec file changed after that commit) and `depends: <ids>` (a change request's dependencies; an epic's are its `Depends on:` line).

A change request is `docs/changes/CR-n-<name>/`: `1-requirements/scope.md` opens with why the change is needed, what it changes (which epic, which HR lines, which stories), the requester's success criteria and the hard negatives (what must not happen), then the usual sections; the same `1-` … `6-` folders follow. The change updates the epic's `requirements.md` and stories in place, and the epic lists the change's slug under `changes:`. Folder names `archive`, `changes` and `phases` are reserved.

Agents never read `docs/archive/` directly: `/ak-init` writes a `Read(/docs/archive/**)` deny rule and `docs/archive/.ignore`. Archived work is read only through `ak-archive show <id>`, and only when the user asks. Known gap: a Bash `grep -r` from the repository root still reaches the archive.

## Phase 0: written from the code

`/spec.from-code` writes `docs/phases/phase0-current-system/`: a `phase.md` with `source: code` and `read-at: <sha>` (`templates/phase/phase.md`), and one epic folder per functional area with `requirements.md`, `1-requirements/` (`scope.md`, `user-stories.md`, `edge-cases.md`) and `evidence.md`. Its ACs say what the code does at `read-at`: what could not be read is a `GAP:` line in `scope.md`, never a guess; behaviour that looks wrong keeps its AC with `(suspect: <why>)`; a doc that disagrees is listed in `scope.md` `## Docs vs code`, and the AC follows the code. It has no `5-implementation/` or `6-verification/`: `ak-roadmap check` asks no task or test case of it. Change requests update it in place, like any epic.

## `evidence.md`

Phase 0 only: one block per id of the epic, in the findings shape `ak-check-citations` checks, so a re-run can prove every citation still holds. Line numbers drift with every edit, so it is a snapshot at `read-at`, not a CI gate; spec readers skip it.

```
# Evidence: <area>

read-at: <full sha>

## Findings

### AC-1.2: <title>

- **Location**: `<path:line>` or `<path:start-end>`, from the repository root (comma-separated when several)
- **Evidence**: `<one line copied verbatim from a cited file>`
```

## `1-requirements/scope.md`

Feature name and one-line description, personas (user, buyer and approver named apart when they differ; each trait marked `(evidence: <source>)` or `(assumed)`), in scope, out of scope (each line ends `— because <reason>`), must not change (existing behaviour beside the feature that the work could break, one line each, each pinned by an "as before" AC in the story it borders), ACs shared by every story (`- **AC-0.x**:`), decisions cited, open questions (each `(blocking|later) — <who answers>`), dependencies. Written first. In an epic, or a change an epic lists, it cites the epic's `EP-n` instead of restating its Problem and Outcome lines; without phases it carries those two lines itself.

## `1-requirements/user-stories.md`

Opens with a one-line pointer to `scope.md`, then one block per story:

```
## US-n: <title> (P1|P2|P3)

> As a <role>, I want <action>, so that <benefit>.

Epic: EP-n · HR-n[, HR-m]
Independent test: <how this story alone, without the others, shows its value>

- **AC-n.1**: Given <context>, When <action>, Then <result>
```

An AC names what a user or caller observes at the outermost surface (the screen, the API response, the file
written), never an inner function: `spec.verify` grades its evidence at that surface.

The `Epic:` line names the epic and the high-level requirements the story serves; it is left out when the project has no `docs/phases/`. An AC has one When and one Then; two are two ACs. A `scope.md` must-not-change line becomes an AC whose Then says the behaviour works as before.

## `clarifications.md`

The change's questions and the owner's answers, in `clarify-first`'s blocks, a dated block per round. A question that
stops stories from being built (a product question only the owner can answer) is a **blocking question**: its own
heading (`#` to `######`; it runs to the next heading) with two tag lines at the start of a line directly under it.

```
### Q3. Can a guest reorder from the order history?
Blocks: US-2 (AC-2.1, AC-2.3), US-4
State: open
...
```

`Blocks:` names each story it stops, with the ACs in parentheses when only some of them; `State:` is `open` or
`answered` (absent reads as `open`). The answer goes under the question as `Answer <YYYY-MM-DD>: <text>`, and `State:`
turns `answered` (`/spec.roadmap answer` writes both; by hand works too). The file is the source of truth: while one is
open the folder shows Blocked (`ak-roadmap status`, computed, never stored in `.change.yaml`) and `ak-roadmap ready`
leaves it out; once every one is answered it has its status again (`/spec.roadmap answer` then stamps `approved:` at
the answer commit, so `ready` lists it). `ak-roadmap questions` lists the open ones and `ak-roadmap
check --links` reports a malformed tag line. A question with no `Blocks:` line blocks nothing.

## `2-design/ux-design.md`

User Flows (with ASCII wireframes), Component Specifications (component of the UI library named in `.agent-kit/stack.md`, props, slots, verified against its docs or MCP server; per element its states, exact copy and, for a field, when it validates; visual values as design tokens, never raw hex or px), UX Recommendations, New Components Needed, New Backend Endpoints Needed, Stories → screens (a table: each `US-n` → its flow or screen, or `none: <reason>`).

## `1-requirements/edge-cases.md`

Grouped by dimension: Permission & Role, Plan (when `.agent-kit/product.md` defines plans or tiers), Data State, Error & Loading, Misuse & Repeat, i18n, UX-Specific. Every heading is present; an empty one holds `- none: <reason>`. Each entry is one line, numbered across the file:

```
- **EC-n**: <what happens> — **Stories**: US-n[, US-m]
```

## `6-verification/test-cases.md`

```
### TC-n: <title>
- **Type**: happy-path | negative | boundary | permission | plan-gating | ux-accessibility | ux-i18n | ux-visual
- **Level**: unit | integration | e2e | manual — the lowest level that observes the expected result, and why
- **Test data**: the exact values used
- **Preconditions** / **Steps** / **Expected Result**
- **Evidence**: what a pass leaves (the runner line, report or screenshot)
- **Acceptance Criteria Covered**: AC-n.1[, EC-m]
```

End with a traceability table (TC → US/AC/EC); an AC or EC with no TC is marked **GAP**, or `untestable: <why, and what would make it testable>` when no test can observe it. `ak-roadmap check` reports a GAP line as GAP; an `untestable:` line (a traceability row, or a TC's `Acceptance Criteria Covered` line) covers every AC and EC it names, since `/spec.verify` grades it by code.

## Audits

`2-design/accessibility.md` and `2-design/i18n.md`, plus any audit the project's team config adds (in `2-design/`). One file per audit; free-form findings, each naming the story or AC it affects.

## `3-technical/privacy.md`

Written by `/spec.tech` (`architect-quality`), not `/spec.specify`. Per role: which protected fields each endpoint, response, log and storage exposes, checked against the privacy rules in `.agent-kit/product.md`. Each item is PASS or a concern with `file:line`. Free-form findings, each naming the story or AC it affects.

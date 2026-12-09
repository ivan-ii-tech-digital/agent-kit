---
name: implementation-from-spec
description: >-
  Use when starting implementation that has a written spec — docs/changes/<slug>/ pipeline changes, /spec.implement or a project implementation command (/feature) dispatches, alignment docs, BA/UX research, /spec.specify outputs. Read the scoped spec docs (tasks, alignment, stories, edge cases, files your tasks cite) fully before touching code.
user-invocable: false
---

# implementation-from-spec

## The rule

When starting implementation from a spec, **read your scoped documents fully before touching code**: `5-implementation/tasks.md`, `4-alignment/alignment.md`, `1-requirements/scope.md`, `1-requirements/user-stories.md`, `1-requirements/edge-cases.md`, plus every file your tasks cite. They hold the rationale and edge cases that determine correct behavior; other `<CHANGE_DIR>` files are read on demand. A developer whose seat file sets what it reads (ak-spec's `spec-implement` developer) follows that file instead: its tasks, the AC, EC and TC rows they cite, `alignment.md`, then the files its tasks name; whole spec files on demand.

## Frozen requirements

A test that disagrees with an acceptance criterion means the code is wrong or the criterion is unclear: fix the code or ask (`clarify-first`); never edit the criterion, the stories or the alignment. Spec ids (`US-n`, `AC-n.x`, `EC-n`, `TC-n`, `T<NNN>`) stay in the spec, never in code comments or test names.

## Confirm before starting

Do not begin edits until spec reading is confirmed. State explicitly which documents you read before starting implementation. If a referenced doc is missing or inaccessible, flag it and ask before proceeding.

## Resume

Progress lines in `tasks.md` mean `/spec.implement` stopped mid-run: ask the user whether to resume it with `/spec.implement <CHANGE_DIR>` and, on their yes, run that skill (`ak-change-progress` says where when the ak-spec plugin is installed); a dispatched developer skips this.

## Size the work

The one ak-spec sizing rule (`/spec.tech` small mode uses it too). The session that starts the work sizes it; a dispatched developer skips this, because its lead already did.

**Single-goal test.** Count the independently shippable deliverables (each could be reviewed, tested and merged as its own PR), not the verbs or the "and"s. More than one → offer a split (one change folder per deliverable) before starting, per `clarify-first`.

**Tier.** Score three signals; the highest tier wins, and a security or public-API change is at least standard:

| Signal                                                     | small           | standard                      | large                                  |
| ---------------------------------------------------------- | --------------- | ----------------------------- | -------------------------------------- |
| Files touched                                              | 1–3             | 4–15                          | more than 15, or more than one service |
| New dependency, contract (API, schema, event) or migration | none            | one                           | more than one, or a data migration     |
| Design ambiguity                                           | one obvious way | a real choice between options | the approach itself is open            |

State the tier in one line (`Tier: standard (new API contract)`) so the user can override it. The tier names the stages the spec needs: small → the spec you have; standard → `3-technical/` too; large → `3-technical/` and `4-alignment/`. A missing stage → offer its command (`/spec.tech`, `/spec.align`; without the ak-spec plugin installed, name the missing stage) and wait for the user's go.

## For team-lead-dispatched developers

Developers receiving tasks from a team lead MUST receive the scoped set from §The rule as paths, never just one file: passing only `5-implementation/tasks.md` strips the rationale and edge cases. Backend devs skip `2-design/ux-design.md` and the a11y/i18n audits (`2-design/accessibility.md`, `2-design/i18n.md`); frontend devs skip `3-technical/performance-scalability.md`; the other side's files stay on demand. `/spec.implement` passes `CHANGE_DIR` and task ids; its seat file names the paths.

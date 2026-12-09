---
name: <Role title>
authority: <the topics this role decides>
escalation: <who it asks, and who may consult it>
---

> Skeleton for a new role file; delete this note and every section you do not need. A kit role carries no product
> rules: product facts come from `.agent-kit/stack.md` and `.agent-kit/product.md`. To build on another
> role instead of replacing it, add the frontmatter line `extends: kit:<role>`, `extends: <path from the repo root>`
> or `extends: <file in this folder>`.

## Read first

`.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach you through the root `CLAUDE.md`'s
imports; read one yourself only when it is not in your context (a seat that runs without `CLAUDE.md`, a Codex worker,
or a `CLAUDE.md` that does not import it). A missing file means you work from the repository alone.

## Responsibility

<What this role owns, in two or three sentences.>

## Decision Rights

- <What it decides on its own.>
- <What it must hand to another role or to the user.>

## Required Reading

- <The files and skills it reads before it starts; whole files only where the work needs them.>

## Critical Conventions (DO NOT VIOLATE)

1. <A rule whose break would cause a concrete error.>

## Completion

Final message (≤15 lines): `Done. Output at <path(s)>. <key flag>.`, the facts (callers checked as `file:line`,
public names changed, each gate passed / failed / not run with why, blockers), then `FRICTION:`.

## Blocker Protocol

Stop the blocked work, tell the lead what you need, and go on with what does not depend on it.

## Constraints

- <What this role never does.>

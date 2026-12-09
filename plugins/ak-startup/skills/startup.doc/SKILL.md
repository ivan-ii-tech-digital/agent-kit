---
name: startup.doc
description: "Use when the user asks to write or check a business document from a kit template: one-pager, problem brief, product strategy, value proposition, press-release test, investor update."
argument-hint: write <template> [topic] | check <file>
---

## Request

```text
$ARGUMENTS
```

Read `${CLAUDE_SKILL_DIR}/references/business-record.md` and follow its rules, then
`${CLAUDE_SKILL_DIR}/references/doc-templates.md`. The first word is the mode, `write` (default) or
`check`. A template not named, or not one of the six → offer the six, each with its purpose, in one
question.

## write

1. Say the template's purpose, what it is not for and its Done-when line, in three lines. A request
   that is what the template is not for → name the right one (or the command) and ask which to use.
2. Read, when present, `.agent-kit/product.md` (only when the root `CLAUDE.md` does not import it),
   `docs/business/record/company.md`,
   `docs/business/record/insights.md`, `docs/business/brand/brandbook.md` and the files under
   `docs/business/ideas/` and `docs/business/research/` the topic touches. Material the user pastes
   or names is read back first (rule 1).
3. Fill each section only from those files and the user's own words, citing the source; nothing is
   inferred or drafted ahead (a section with no source stays `unknown`). Then ask for the rest in the template's
   order: one section and one question per message (a single question, never a list of
   sub-points); an answer is marked evidence or assumption as `startup.validate` does. A fuzzy word gets a question for the precise one.
4. Write `docs/business/docs/<YYYY-MM-DD>-<template>-<slug>.md` (on collision append `-2`, `-3`): `# <Template>: <topic>`,
   `Template: <name> · Done when: <the line>`, then the template's sections as `##` headings in order.
   A rival goes in by category; a person by role and company type.
5. Run `check` on the file you wrote and show its grades. Thin or missing sections are named as the
   next questions; the user decides whether to answer them now.

## check

Read the file the user names (or the pasted text) and read it back first (rule 1). Take the
template from its `Template:` line; without one, pick the closest of the six and say which, in one
line. Write nothing unless the user asks for a fix; a fix is a `write` round on the thin sections.

Reply with:

- a table `Section | Grade | Why`, grades strong / adequate / thin / missing as the reference
  defines them, every template section a row, in its order;
- `Missing:` every section or part not there, one per line;
- `Done when:` met or not met, with the reason;
- `Rule breaks:` named rivals (say the category to use instead), personal data (by kind, never
  quoted), figures with no date or source, legal or valuation maths; or `none`.

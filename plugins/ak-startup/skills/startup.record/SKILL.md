---
name: startup.record
description: "Use when the user asks to record a business fact, file raw material or count customer evidence: keeps the business record true, one fact in one place."
argument-hint: <fact> | intake <file or pasted text> | customers
---

## Request

```text
$ARGUMENTS
```

Read `${CLAUDE_SKILL_DIR}/references/business-record.md` and follow its rules. Read
`docs/business/record/company.md` and `docs/business/record/insights.md` when present.

## A fact (default)

The argument, or the user's answer to "What changed?", is a fact for `record/company.md` (create it
from the reference's headings when absent). Put it under its heading with today's date and its
source. A fact that replaces an older one: show the old and the new line, and replace it only on
the user's yes; ask whether it is a turning point, and only then move the old line to `## History`.
A fact that contradicts another record file is a `clarify-first` C-item before anything is written.

## `intake`

1. Unless `git check-ignore -q docs/business/raw/x` succeeds, append `docs/business/raw/` to
   `.gitignore` and say so.
2. Keep the material as given in `docs/business/raw/<YYYY-MM-DD>-<source>-<what>.<ext>`; material
   holding rule 5 data goes to a path outside the repository the user gives instead.
3. Read it back first (rule 1): Known / Assumed / Missing / Conflicting, each with its source. Then
   file what the user confirms into `record/company.md` or `record/insights.md`, each line ending
   `(raw: <file name>)`. Ask before filing anything ambiguous.

## `customers`

Read `${CLAUDE_SKILL_DIR}/references/evidence-methods.md` (what each method writes back), then
rebuild `record/insights.md` from the interview notes and survey reports in `raw/` or pasted here.
First list the beliefs held going in (from `ideas/` and `company.md`), so the notes are read
against them.

- Group by the need behind what people did or complained about, not by the feature they named.
- Patterns as counts: `<n> of <N> interviewed did … · against: <m> · segments: <role, company
  type>`, never "customers want …". Fewer than 3 people → the line ends `tentative`.
- Keep **did** (behaviour, workarounds), **paid** and **said** in separate sections; compliments and
  "I would pay" go under said and count as nothing.
- Quotes keep their source (`raw/` file) and name the person by role and company type only.
- A pattern that contradicts `company.md` goes to the user as a C-item first.
- `## Contradictions`: notes that disagree with a pattern or with each other, both sides cited.
- `## Not shown`: beliefs held going in that no note supports, and claims only one person made.
- `## Not reached`: who was asked and how many answered, and the segments nobody spoke to.

End with the lines changed, one per line, and the paths written.

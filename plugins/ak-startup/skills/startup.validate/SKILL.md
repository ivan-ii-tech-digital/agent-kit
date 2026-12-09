---
name: startup.validate
description: "Use when the user asks to validate or pressure-test a business idea: one question at a time, ending in go, no-go or needs evidence."
argument-hint: <the idea in one line>
---

## Idea

```text
$ARGUMENTS
```

Read `${CLAUDE_PLUGIN_ROOT}/references/business-record.md` and follow its rules. Then read, when
present, `.agent-kit/product.md`, `docs/business/record/company.md` and `docs/business/record/insights.md`.
No idea given → ask for it in one line and stop until it comes. Notes or a document pasted with the
idea are read back first (rule 1), before question 1.

## Interview

Ask these in order, skipping any the record already answers (cite the line). One question per
message: a single question, no sub-questions or bullet list of points to cover; wait for the answer.

1. **Who** has the problem, and who is deliberately out? Name the user, the buyer and the payer when
   they differ.
2. **The pain**: how often, how bad, and what they do about it today (the workaround and its cost).
3. **Proof of want**: what have they done that shows it — paid, signed up, asked more than once,
   built a workaround?
4. **Why now**: what changed that makes this possible or urgent?
5. **Smallest paid version**: the least someone would pay for, and what it deliberately leaves out.
6. **Success metric**: the number and pass mark that would prove it, and the counter-signal that
   must not get worse while it moves, fixed before any test.
7. **Riskiest assumption**: rank the assumptions marked so far, plus any unspoken one found by
   walking the user, buyer and payer and five risks (they want it, can use it, it pays for the
   business, it can be built, it breaks no trust: legal or data), by "the idea dies if this is wrong"
   against how weak its evidence is. Offer the top one as the riskiest, in one question; the user
   confirms it or names another.

After each answer, mark it `Evidence (<strength>): <source>`, strength `paid` or `observed` above
`stated` above `opinion`, or `Assumption — validate via <method>`. Name a fuzzy word ("users",
"many", "easy") and ask for the precise one. Check claims against the record and the repository; a
contradiction is a `clarify-first` C-item. No praise, no "interesting".

## Verdict

Recommend one: **GO** (the riskiest assumption has `paid` or `observed` evidence), **NEEDS
EVIDENCE** (the cheapest test of the riskiest assumption), or **NO-GO** (evidence against, or nobody
with the pain). Ask the user to choose, your recommendation first; their choice is the verdict. For
NEEDS EVIDENCE, read `${CLAUDE_PLUGIN_ROOT}/references/evidence-methods.md`, pick the method by the
question the assumption raises, and agree its pass, fail and sample lines with the user before
writing.

Write `docs/business/ideas/<YYYY-MM-DD>-<slug>.md` (on collision append `-2`, `-3`): `# Idea: <one line>`, `Verdict: <the user's>`,
a table `Question | Answer | Evidence or assumption`, `Riskiest assumption:`, `Other assumptions:`
(the rest of the ranking, one line, highest first), and `Next:` — for NEEDS EVIDENCE the test card
`Next: <method> · pass <mark> · fail <mark> · sample <minimum> · due <YYYY-MM-DD>`, followed by the
method's plan (for interviews: who to talk to and the questions); for GO the project's spec flow
(`/spec.roadmap req` when ak-spec has it) or `/startup.board <topic>` for a contested call; for
NO-GO what was learned. A due date given as a span comes from `ak-startup-numbers date --from
<today> --add <N>d|<N>w`; it is also the `Review on:` date. A NEEDS EVIDENCE file also gets, on its own line, `Review on: <the due
date> · open`, spelled exactly so: `/startup.checkin` finds it and asks for the result.

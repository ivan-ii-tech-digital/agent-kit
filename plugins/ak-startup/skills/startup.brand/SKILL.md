---
name: startup.brand
description: "Use when the user asks to work on positioning, voice or the brandbook: an interview, one question at a time and resumable, ending in a brandbook in docs/business/brand/."
argument-hint: "[notes or a section to revise]"
---

## Request

```text
$ARGUMENTS
```

Read `${CLAUDE_SKILL_DIR}/references/business-record.md` and follow its rules. Then read, when
present, `.agent-kit/product.md`, `docs/business/record/company.md`,
`docs/business/record/insights.md` and the newest GO idea in `docs/business/ideas/`. Material the
user pastes or names is read back first (rule 1).

**Resume.** When `docs/business/brand/brandbook.md` exists: `Status: draft · next: <step>` → say
which steps are done, then ask the next step's question. `Status: done <date>` → ask which section
to revise and run only that step. Otherwise start at step 1.

## Interview

One question per message (a single question, never a list of sub-points), skipping what the record
answers (cite the line). The question asks only what its step names: nothing from the read-back's
Missing list (size, region, price, who orders) is folded in, and no menu of example answers. This
rule wins over `clarify-first`'s list of open questions: a Conflicting item, a missing fact or any
other open point met during a step is kept, neither asked nor listed next to the step's question, and
raised one at a time once the user confirms the step's answer (as the next question, or inside the
step it belongs to); none is dropped. After each answer the user confirms, write its section into the brandbook
and set `Status: draft · next: <the next step>`, so a stopped session resumes there.

1. **Audience**: who it is for, and who is deliberately out.
2. **Alternative**: what they use today instead, by category (direct, adjacent, substitute,
   do-it-yourself, doing nothing). A rival named in the answer is written as its category.
3. **Position**: one statement, `For <who> who <need>, <product> is the <category> that <benefit>.
   Unlike <the alternative's category>, it <difference>.` With it: **Proof** (what shows it is true),
   **Rejects** (what it turns down to stay true), **Risk** (what would make it false).
4. **Proof points**: each with its source and date, or marked `Assumption — validate via <method>`.
   A point without proof is marked `internal only`: it stays out of anything sent outside.
5. **Truth lists**: `True now`, `Aspirational` (not yet true: never stated as fact) and `Stop saying`.
6. **Voice**: 3 to 5 pairs, `We are <X>, not <Y>`.
7. **Tone by context**: one sample line each for onboarding, success, error, empty state and a
   destructive confirmation (deletion).
8. **Name** (only when the user wants one): candidates against the position; trademark and domain
   checks are listed as questions for a lawyer (rule 6), never answered.

**Rival test (the CMO seat rule).** Before writing any line of steps 3 to 7, ask: would it work
unchanged for a rival in the same category? If yes, reject it, say why in one line, and ask for the
specific version (a number, a who, a thing only this product does). A superlative ("best", "fastest",
"leading") is a claim of fact: it needs proof from step 4 or it is cut. No visuals: colours, logos
and typefaces are out of scope.

## Brandbook

`docs/business/brand/brandbook.md`: `# Brandbook`, the `Status:` line, `## Audience`,
`## Alternative`, `## Position` (statement, Proof, Rejects, Risk), `## Proof points`, `## Truth
lists`, `## Voice`, `## Tone by context`, `## Name` (when run), `## Lawyer questions` (when any),
`## Rejected lines` (each line the rival test rejected, with why), and `## Next`: test the position
with five target customers by what they repeat back, not whether they like it.

When the last step is written, set `Status: done <YYYY-MM-DD>`. Then ask once whether to add to
`.agent-kit/product.md` a `## Voice` section holding only a link to the brandbook (one fact in one
place); the Designer and the CMO roles read `product.md`, so UI copy and outward copy follow it.

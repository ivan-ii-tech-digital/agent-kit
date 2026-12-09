---
name: team.decide
description: "Use when the user asks for a decision review on one choice that is expensive to undo: three fresh agents each give a blind view; one synthesis names the pick, the runner-up and when it would win, the strongest argument against, the cheapest hedge, kill criteria and a review date. The user decides."
argument-hint: <question> [--set <seat>.<field>=<value> ...]
model: opus
---

## Question

```text
$ARGUMENTS
```

You are the **lead**. Three agents of the `team-decide` team (`skeptic`, `pragmatist`, `critic`; `spawn: fresh` by
default, so none has seen `CLAUDE.md`, memory or this conversation) each give a view on the question without seeing
the others'; you write one decision file from them. The agents recommend; the user decides. A business decision
that needs the officers (pricing, marketing, operations) belongs to `/startup.board` (ak-startup).

Kit files are under `${CLAUDE_PLUGIN_ROOT}` (ak-team): `teams/team-decide/` (team, `view.md`). Seat names, role and instruction files and models come from the resolved roster
only.

## Steps

1. **Frame.** No question in the input: ask for it and stop. Read the titles of `docs/decisions/*.md` (`grep -m1
   '^# '`) for an earlier decision on the same question. Then declare, in one message: the question as the seats
   will get it (one decision, the options the user named, no lean of yours), the context files each seat gets
   (paths only: what the user named, `.agent-kit/stack.md` and `.agent-kit/product.md` when present), the review
   date (default 30 days from today), and the earlier decision file this one would supersede, if any. Wait for the
   user's go; they may change any of it.
2. **Team.** `ak-resolve-team team-decide --project <repo root>` plus any `--set` from the input, to
   `<scratchpad>/team.resolved.json`; print its summary line and any warning. Non-zero exit: print every error,
   spawn nothing, stop.
3. **Your position first.** Before any spawn, write your own pick and its reason (one paragraph) to
   `<scratchpad>/lead.md`. It goes into the decision file unchanged.
4. **Blind views.** Blind: no seat sees another's view, and a seat's question is answered from the sources or by
   the user (the same answer to every seat), never with another seat's view, so the synthesis is the only one. Invoke
   the `spawn-team-with-command-model` skill, then spawn every `agents[]` entry in one message, as advisory seats
   (`runtimes/claude.md` or `runtimes/codex.md`, *Advisory seats*). Each prompt carries paths and the question
   only: its `readFirst`, `roleFile` and `instructionsFile`, its seat name, the question as declared and the
   context paths. Never this conversation, your position, or another seat's view.
5. **Check each reply** against `view.md` (four sections, 300 words). A reply near the cap: save it to the scratchpad
   and count with `sed '/^FRICTION:/,$d' <file> | wc -w`. Fix requests until the reply fits; when a fix makes no progress, use
   the reply as it is and note the gap under its heading. A seat that never delivers is named under `Missing`. Then stop every
   seat.
6. **Synthesis.** Write `docs/decisions/<YYYY-MM-DD>-decide-<slug>.md` (slug from the question; on a collision
   append `-2`, `-3`; create `docs/decisions/` only now), in the shape below. The pick is the option the views
   carry best, not a count of votes; say which views carry it. Where your own position differs from the pick, that
   is a dissent line too.
7. **Report.** Final message: the path, the pick and the runner-up, the review date, the open questions, then one
   question: take the pick, the runner-up, or neither? On the user's answer, rewrite the `Decided:` line. Leave the
   file uncommitted; name `/commit-pr` as the next step when ak-git is enabled and you are on the default branch in
   the primary checkout, otherwise commit it your usual way, either only on the user's go. Delete the scratchpad
   files.

## Decision file

```markdown
# Decision: [the question]

> **Date**: [YYYY-MM-DD]
> **Views**: [seat — model, for each agent in team.resolved.json]
> **Missing**: [seat that never delivered; omit when complete]
> **Supersedes**: [the decision file this one replaces; omit when none]

## Decision

- **Pick**: [option] — [why, in one or two sentences, naming the views that carry it]
- **Runner-up**: [option] — wins when [the condition]
- **Strongest argument against**: [the best case against the pick, in its strongest form]
- **Cheapest hedge**: [the smallest step that limits the damage if the pick is wrong, or keeps the runner-up open]
- **Decided**: open — the user picks (then: `[option] — the user, YYYY-MM-DD`)

Kill criteria: [the observable result, with a number, the minimum sample it needs and a date, that reverses the pick]

Review on: [YYYY-MM-DD, the date declared in step 1] · open

## Views

### Lead (written before the views)

[`<scratchpad>/lead.md`, unchanged]

### [seat]

[the seat's reply, unchanged; a gap noted here]

## Dissent

[One line per point where the seats' `## Position` picks differed: each seat's position and how the
synthesis settled it, or "open — the user decides". None: `none — the views agreed`.]

## Open Questions

[Each question with its decider; omit when none]
```

## Rules

- **Recommend, never act**: the lead writes only the decision file, the `Decided:` line on the user's answer and its
  scratchpad files; seats write nothing.
- `Kill criteria:` and `Review on: <YYYY-MM-DD> · open` start their own lines, spelled exactly so:
  `/startup.checkin` (ak-startup) finds due reviews with `ak-startup-reviews`. Only the user closes a
  review (`· open` → `· done <YYYY-MM-DD>`) or moves its date, also on the decision this one supersedes.
- Pause only for the step 1 go and the step 7 question.

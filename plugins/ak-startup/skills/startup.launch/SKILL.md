---
name: startup.launch
description: "Use when the user asks to plan a launch: a success metric, side-effect checks and a stop threshold fixed before it starts, every claim checked against what shipped; copy drafts only on request, nothing sent."
argument-hint: <what is launching> [drafts]
---

## Request

```text
$ARGUMENTS
```

Read `${CLAUDE_PLUGIN_ROOT}/references/business-record.md` and follow its rules. Then read, when
present, `.agent-kit/product.md`, `docs/business/record/company.md`, the idea file in
`docs/business/ideas/` for what is launching, and `docs/business/brand/brandbook.md`. Material the
user pastes or names is read back first (rule 1). The plan is the output; nothing here is sent,
posted or scheduled (rule 8).

## What shipped

When `command -v ak-roadmap` finds it, run `ak-roadmap status` (read only; never edit roadmap, phase
or epic files): Released or Archived items count as shipped. Otherwise ask, in one question, where
shipped work is recorded (release notes, a CHANGELOG, a release page) and read it. Every claim in the
plan and in any draft is checked against it: a claim with no shipped item behind it is marked `not
shipped` and kept out of drafts.

## Interview

One question per message (a single question, never a list of sub-points), skipping what the record
answers (cite the line). An owner, date or number
the user does not give is written `unknown`, never guessed.

1. **What and for whom**: what launches, to which segment, and the four dates (announce, available,
   first delivery, full support), each with its owner. The available date is the launch date every
   later step counts from.
2. **Success metric**: one number with its pass mark, judged at launch + 4 weeks, never on the
   launch-week spike; the idea file's metric when there is one. And a retention check (e.g. still
   active at launch + 90 days) with its pass mark, judged at the 90-day review.
3. **Side-effect checks**: at most 3 things that must not get worse (support load, churn, refunds,
   error rate), each with a pass mark. More offered → the user keeps three; the rest are dropped by
   name.
4. **Stop threshold**: one number that pauses or rolls back the launch, and who calls it.
5. **Go / no-go**: must-pass criteria and watch items, fixed now, before any status is seen. A
   rollback that has not been tried ("we would revert") is a must-pass item: `rollback rehearsed`.
6. **Pre-mortem**: "It is four weeks after launch and it failed: why?" Sort each reason real,
   overblown or unspoken (ask for the unspoken one). Every real reason becomes a must-pass criterion
   or a risk with an owner.

## Plan

Write `docs/business/launches/<YYYY-MM-DD>-<slug>.md` (on collision append `-2`, `-3`): `# Launch: <what>`, `Shipped from: <ak-roadmap
status <date> | the source the user named>`, `## Dates` (date, owner), `Success metric: <metric> ·
pass <mark> · judged <date>`, `Retention check: <metric> · pass <mark> · judged <launch + 90 days>`,
`## Side-effect checks` (at most 3, one `- <check> · pass <mark>` line each, right under the heading;
`/startup.checkin` reads only those lines),
`Stop threshold: <number> · called by <owner>`, `## Go / no-go` (must-pass, watch), `## Pre-mortem`
(reason, class, owner), `## Claims` (claim, shipped item or `not shipped`), and two lines, each
at the start of a line, so `/startup.checkin` finds them:

```text
Review on: <launch + 4 weeks> · open
Review on: <launch + 90 days> · open
```

Every date here comes from `ak-startup-numbers date --from <available date> --add 4w` (the judged date and the
first review) and `--add 90d` (this plugin's `bin/`), never from your own calendar arithmetic.

## Drafts (only on request)

Only when the request says `drafts` or the user asks: one draft per channel the user names, under
`## Drafts` in the plan file, each headed `DRAFT — not sent`. Only claims marked shipped; the
brandbook's voice and tone when it exists; a line that would work unchanged for a rival is rewritten.
Never send, post, schedule or fetch a recipient list; the user sends.

---
name: startup.checkin
description: "Use when the user asks for a business check-in: decisions past their review date, roadmap movement, the last assignment, and one dated assignment."
---

Read `${CLAUDE_PLUGIN_ROOT}/references/business-record.md` and follow its rules. Today is the
session's current date (`YYYY-MM-DD`).

## Gather (read only)

1. **Reviews**: run `ak-startup-reviews --today <today>` (this plugin's `bin/`; read only) from the repo
   root. It prints one JSON object: `due[]` (each with `kind`, `title`, `superseded_by` — decision files
   whose `> **Supersedes**:` line names it — and `kill_criteria` for a decision, the newest `next` test
   card above the line for an idea, or `launch` with `success_metric`, `side_effects`, `stop_threshold`,
   `retention_check` and `judges`, the one this line reviews); `unknown[]`, each listed as "review date
   unknown", never skipped (`line: null`: the file has no `Review on:` line; a decision file counts only when named
   `*-board-*` / `*-decide-*` or holding a `Kill criteria:` or `Review on:` line, so an engineering ADR is never asked about); `last_checkin`, the newest
   check-in before today with its `Assignment:` text, or `null`; `today_checkin`, today's file or `null`.
   A non-zero exit: show its error line and stop.
2. **Roadmap**: when `command -v ak-roadmap` finds it, run `ak-roadmap status` and compare with the
   roadmap section of `last_checkin`'s file. Never edit roadmap, phase or epic files.

## Ask

One question per message, through `clarify-first`:

- Per decision review due: were the kill criteria met, with what evidence? The user picks: keep (and
  the next review date), kill, or done. A review whose file another decision supersedes is shown as
  superseded, with done suggested; only the user closes it. Only then rewrite that decision's line to
  `Review on: <new date> · open` or `Review on: <date> · done <today>`.
- Per idea test due: did it run, on how many people, and what did it show against its marks? Pass
  → GO, fail → NO-GO, not run, below its sample or in between → a new test or NO-GO, never GO. The
  user picks; then the idea's line becomes `Review on: <date> · done <today>` and `Verdict:` takes the new verdict. A new test, or a
  changed pass mark, is a new `Next:` line with its own `Review on: <date> · open`; the old lines stay.
- Per launch review due: did the success metric reach its pass mark, did each side-effect check
  hold, was the stop threshold hit? When its `judges` is `retention_check` (the later line), ask
  instead whether the retention check reached its pass mark. The user picks keep (and the next date) or done; only then
  rewrite that one `Review on:` line.
- Per review date unknown: the date it should have, or none; on the user's answer write
  `Review on: <date> · open`, or `Review on: none · <today>` for none.
- The last assignment: done, partly, or not — and what it showed.
- A stall (an open assignment or roadmap item that has not moved since the last check-in) is named
  with its evidence, never "keep going".

Then recommend **one** real-world assignment for the coming period (talk to N customers, ship X,
run the test from an idea file) with a due date; the user confirms or changes it. A date given as a span (N days or weeks) — the
assignment's due date or a kept review's next date — comes from `ak-startup-numbers date --from <today>
--add <N>d|<N>w` (this plugin's `bin/`), never your own calendar arithmetic.

## Write

`docs/business/checkins/<YYYY-MM-DD>.md` (when `today_checkin` is set, show it and update it only on
the user's yes; never a second file for one day): `# Check-in <date>`, `## Reviews due` (decision, idea or
launch, kill criteria or pass mark, the user's call; then each review date unknown), `## Roadmap` (what
moved, by id; "not available" without `ak-roadmap`), `## Last assignment`, `## Stalls`, and the line
`Assignment: <task> · due <YYYY-MM-DD> · open`.

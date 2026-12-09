---
name: clarify-first
description: >-
  Use whenever you or a spawned agent are about to assume something the user has not said: a requirement, a scope edge, a UX choice, a data or business rule, a priority, a name; whenever a requirement appears that the user never asked for; and whenever two sources (docs, user decisions, code, the user's latest message) contradict each other — also when told "don't ask, make reasonable assumptions" (then each default is stated and recorded, never picked silently). Post every unclear point, contradiction and unrequested requirement as a numbered block as soon as it surfaces, each with a concrete scenario, end every message with the full numbered list of the questions still open, record the answers. Applies in every flow (pipelines such as /spec.specify, /spec.tech, /spec.align, and free-form work).
---

# clarify-first

An unasked assumption compounds across stages; one early batch is cheaper. The user is the only decision maker. Agents, leads and advisory reviews recommend; nothing they wrote is a decision until the user said so.

## The rule

1. **Never invent a requirement, scope edge, UX choice, data rule, priority or name.** If the answer is not in the sources below, it is a question.
2. **Post questions as they surface.** One numbered block per agent report or stage, numbered continuously across the run (never restart at 1); in a team run an agent prefixes its ids with its seat (ba-Q1), and the lead's merged batch renumbers continuously and keeps the seat id in brackets for citing back. An agent sends its block the moment it forms; in a team run the lead holds the user-facing batch until every dispatched agent has reported (Procedure 3).
3. **Never block work that does not depend on the answer.** Finish everything else first, then ask.
4. **Asked for a solution, give one.** When the user asks to investigate, verify or find the best solution, or asks "how is it better?", research it and answer with one recommendation and its reasons, not a lettered batch. Nothing is decided until the user approves.
5. **A counter-question is not an answer.** When the user's reply to a question challenges its premise, asks a question back, or reads as rhetorical or sarcastic ("and what if we get 1k a day?"), nothing was decided: answer it with investigated facts first, then re-ask the decision. Never dispatch work from such a reply as if it had chosen an option.

## Check these sources before asking

A question whose answer is already written down is not a question. In this order:

- `CHANGE_DIR`: the active change folder when a pipeline provides one (its brief's "Decisions already taken" and "Open decisions", `clarifications.md`, and the stage artifacts such as `1-requirements/` and `4-alignment/`); otherwise the `clarifications.md` beside the work
- the project's decision log, if it keeps one (for example `docs/TODO.md`, where decided items are ticked and dated)
- the user's own messages in this session
- the project's agent rules files (`CLAUDE.md`, `AGENTS.md`), its principles and development guides, the code itself

Not a source of decisions: any advisory output (strategy or board documents) and any officer, lead or agent recommendation. Advice is something the user may overrule at any time; never treat it as settled, never raise a conflict between the user and an adviser as a contradiction, never ask the user to "confirm the adviser's decision".

If the answer is there, cite it and move on.

Before a question or an S-item about behaviour, grep the code for it. A proposal for something the code already does cites the file instead of asking.

## Contradictions

Reading the sources is also a contradiction check. Before writing anything, compare what you found across these pairs:

- the user's latest instruction against the user's recorded decisions (the decision log, the brief's "Decisions already taken", `clarifications.md`)
- the brief against the user's recorded decisions
- one pipeline artifact against another (`1-requirements/` against `4-alignment/`, `5-implementation/tasks.md` against `1-requirements/user-stories.md`)
- a document against the code or schema it describes
- two agents' outputs in the same stage

A contradiction is never resolved silently, by recency, or by picking the more convenient reading. It becomes a question in the same batch, in this shape:

```
C1. <what source A says> (A: path or message, date) vs <what source B says> (B: path, date)
Why it matters: <what changes in the work>
Recommendation: <which one, and why in one clause>
If unanswered: the recommendation, applied only after the user says "all rec" / "decide yourself"; until then, work that depends on it waits and neither source is marked stale.
```

When the user resolves it, record the answer in `clarifications.md` and update the stale source in the same change, so the contradiction cannot come back. The user's newest explicit instruction wins over older documents by default, but the user still gets told that an older decision is being overturned.

A recommendation against something the user already decided cites the decision; reopen it only as a C-item with new evidence.

## What qualifies as a question

Ask when different answers lead to materially different work, or when the choice is visible to users or customers. Examples: which roles may see a page, what happens on claim, whether a field is required, which countries ship first, how a conflict between two sources resolves, what a public page promises.

Do not ask about things with a conventional default that the user does not care about: file names, internal helper names, test structure, formatting. Decide those and state the choice in one line.

## Procedure

1. Do all work that does not depend on the answers.
2. Write the questions to `<CHANGE_DIR>/clarifications.md` (create it; append a dated block per round). Without a pipeline change folder, `CHANGE_DIR` is the folder of the work itself: put the block in your reply too, and record each answer where the next step reads it (that `clarifications.md`, or the project's decision log). Name the file in the reply. Never write "(verify)" next to a guess in a user-facing artifact: ask it, or record it here as an open question with your default.
   - **A blocking question in a pipeline change** (some stories cannot be built until it is answered) is written in its `clarifications.md` as its own heading (`### Q3. <the question>`) with two lines at the start of a line directly under it: `Blocks: US-n (AC-n.m), …` (each story it stops, the ACs in parentheses when only some) and `State: open`. The work on every other story goes on.
3. Ask the user:
   - **Main session or orchestrator, working alone**: send each block as one chat message in the Batch shape below as soon as it forms, and keep working on what does not depend on it; while any question is open, every message to the user ends with the full open list (Batch shape).
   - **Lead of a team run**: hold the questions until every dispatched agent has reported, then send ONE merged, de-duplicated batch — and send nothing else to the user until the answers arrive: no progress, status or finding messages while the batch is open (a question the user asks is still answered, with the open batch re-posted in full). Keep dispatching and collecting the work that does not depend on the answers while you wait.
   - In both modes, when the host has a question dialog (`AskUserQuestion`), every user decision goes through it — a question living only in prose gets scrolled past and never answered. The dialog takes at most 4 questions with clean options per call: a larger batch goes through consecutive calls, most consequential first, with the whole batch posted once in prose above the first call. Prose still carries the context and the re-posted open list; the dialog carries the decision.
   - **Teammate or subagent**: you cannot reach the user. `SendMessage` the block to `team-lead` (or the agent that spawned you) and continue with the independent work. Once every agent has reported, the lead merges the blocks from all agents into one batch, removes duplicates, strikes every question that the decision log, the brief or `clarifications.md` already answers (citing the line back to the asking agent), and asks the user the rest.
4. Record every answer in `clarifications.md` under the question, with the date. Later stages read the file first and never re-ask. A blocking question's answer is the line `Answer <YYYY-MM-DD>: <text>`, and its `State: open` becomes `State: answered`.
   - An answer about a value that is also rendered is recorded as two facts — stored (how many values exist) and displayed (where each appears) — and the confirmation back to the user includes one concrete rendered example ("the hourly row will show '€30 · gross / hour'"). "One X" in an answer is ambiguous between the two; never collapse them.
5. If the user says "decide yourself" (or "don't ask me anything", "make reasonable assumptions"), still write
   each block, then take its stated default, record it as a decision (`clarifications.md` or the decision
   log), and move on; the reply names every default taken. Not asking never means not saying.
   "Fix all" / "all recommended" answers only the questions in that batch; later questions are asked
   again, never auto-decided.
6. After a round's answers are folded into two or more spec files, run (or dispatch) a cross-file contradiction sweep over the touched files before reporting the round done — the user never has to ask for it.

In a team run, one more rule: whenever `clarifications.md` changes (new answers, amendments), the lead `SendMessage`s the path to every active teammate right away; an agent re-reads it before building further on affected spec text.

## Unrequested requirements

Every requirement, field, state, role, edge case or feature in an artifact must trace to the user's request or to a recorded user decision. Anything else is an addition by an agent. Additions are not written in and flagged later; they go into the batch as a scope question, default "leave it out":

```
S1. Add <the thing>? Not in the request; <where the idea came from>.
Why it matters: <what it costs to build or to leave out>
Scenario: <persona> does <action>; with it <what they get>, without it <what they get>.
(a) leave it out — recommended: not asked for
(b) add it as described
(c) add it later as its own change
If unanswered: (a), applied only after the user says "all rec" / "decide yourself".
```

Edge cases the code must handle to be correct (empty states, permission denials, error paths) are not additions; list them without asking.

## Question format

One block per question:

```
Q3. <the question, one sentence ending in ?>
Why it matters: <one line: what changes in the work depending on the answer>
Checked: <decision-log line, brief section or clarifications.md entry that does not answer it; or "none">
Scenario: <persona> does <action>; today <what happens>.
(a) <what the persona sees or gets> — recommended: <why, one clause>
(b) <what the persona sees or gets>
If unanswered: (a), applied only after the user says "all rec" / "decide yourself"; until then, work that depends on it waits.
```

Each question stands alone: open the batch with the feature's one-line purpose; each item names who does what and what happens in plain words, never a bare id (H-4, C2, a ticket number). Check its premise against recorded decisions.

Put the recommended option first and say why in one clause. Group questions by topic, most consequential first, no more than ten per round; if you have more, you have not checked the sources.

## Batch shape

The batch is one contiguous block: context above it, the numbered questions, nothing between them, no commentary after. While any question is open, every message to the user ends with that one block holding every question still open, not only the new ones: earlier rounds' unanswered questions with their ids, then the new ones; answered ones dropped. Questions spread over several replies get lost. A question without a `Checked:` line was not checked against the sources and does not go out.

Pipelines: a pipeline's own authorization rules cover its mechanics (branches, commits, pull requests); content decisions still come here.

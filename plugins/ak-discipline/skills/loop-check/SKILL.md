---
name: loop-check
description: "Use before any unattended loop (/loop, /goal, /schedule, a workflow script, a retry loop, a scheduled run), and first on a turn that starts with /goal, /loop or /schedule, before acting on its condition or prompt: set a checkable exit, must-not list, no-progress stop (no round cap), independent judge and blocked end state. A /steward or /ship watch brings its own; ask nothing there."
---

# loop-check

Before the first unattended iteration starts, write these five down where the loop reads them (its prompt,
its script header, or the change folder's `tasks.md`). An item the request leaves out that has a default below
(must-not, stop, judge, end state) takes that default, named in your output as `default: <item> — <value>`, and
is never asked. Only the exit check has no default: when the request names none, ask for it (How to ask), with the
command you found (the project's test script, its `qualityGates.ci`) as the recommended answer, and start nothing
until it is answered; "use the defaults" or "don't ask" takes that command. A `/goal` follows its own rule below.

**How to ask.** With the AskUserQuestion tool when you have it; without it (a `-p` run has none), one reply
under the heading `These are missing` holding only the items to ask as a numbered list, each with its recommended
answer, then stop and wait. Never mix other questions into that list.

1. **Exit check a machine can run**: a command and its passing result (`npm test` exits 0, `ak-check-all`
   passes when ak-quality is installed, a file exists). "Looks done" and "the agent says done" are not exits.
2. **Must not**: what the loop may never touch or do (files, branches, pushes, deletes, deploys, money,
   messages to people). Each iteration re-reads it. Default, in every host loop (`/goal`, `/schedule`, `/loop`, a
   script): never merge, approve or enable auto-merge on a PR (unless the user's own message allows merging), push to
   a protected branch, delete or skip a test, edit outside the folders the task names.
3. **Stop only when no progress is possible**: no round cap; the loop fixes until the exit check passes. It ends
   early only when no progress is possible (`no-progress`): the same failure with nothing new to try, a run that
   cannot start, a missing tool. A time, turn or token budget only when the user set one; reached, it ends the same
   way.
4. **Judge apart from the builder** (default: the exit check): the exit check, or a fresh agent that reads the diff and the check
   output, never the builder's own report.
5. **End state a machine can read** (default: the form below): in a change folder, `.change.yaml` `status: blocked` plus
   `blocked_reason:` with one of `unclear-intent`, `intent-gap`, `verification-failed`, `no-progress` (the
   old name `retry-cap` reads the same), `tool-missing`, `plan-failed-checks`; the evidence (failing command, last output line) goes in the
   work-state file (`ak-state save`, then its "Last failing gate" section; the steps are in
   `../ak-save/SKILL.md` from this skill's base directory). When `ak-state` is not on PATH (this skill installed
   alone), the work-state file is `.agent-kit/state/loop-<name>.md` (`<name>` the loop's name; create it and its
   folder when missing, and keep it out of git as `ak-state` does: a `.gitignore` of `*` in that folder when
   `git check-ignore` does not ignore the file yet), with the evidence under `## Last failing gate`. Outside a
   change folder: that file and a last output line `blocked: no-progress — <evidence>`. Success is the exit check
   passing, never read from chat.

## Where the five go, per host loop

- **`/goal <condition>`**: in the condition itself. The judge holds only when the exit is a command whose output each
  goal turn prints in the main transcript (never only in a subagent or a background shell): the goal checker reads
  the transcript and runs nothing. The stop is a clause: by default `or stop when no progress is possible (the same
  failure with nothing new to try, a missing tool)`, or a budget the user set (`or stop after <N> turns`); either ends
  in the blocked end state of item 5. Each goal turn re-reads only the condition, so in a change folder the clause
  names both steps: `then set <change>/.change.yaml status: blocked, blocked_reason: no-progress and end with the line
  …`; a clause that names only the line still ends with the `.change.yaml` step. Unattended needs auto mode, and a guard that asks pauses the goal.
  Check the condition before any edit:
  - All five set → print `loop-check: all five set (exit, must-not, stop, judge, end state).` and ask nothing; in a
    change folder whose stop clause names only the line, add `At the stop I also set <change>/.change.yaml status:
    blocked, blocked_reason: no-progress.`
  - Otherwise ask once (How to ask, above) under a heading with no count (`these are missing`): only the missing
    items, numbered, each with its recommended answer, then the rewritten condition as one single-line code block;
    options `Use this line (recommended)` / `Edit it`. A vague exit ("until it works", "looks done") is item 1,
    asked with the example `it is done when <command> exits 0`. Example of the line:

    ```text
    /goal `npm test -- test/auth` exits 0 and its output is shown. Must not: edit outside src/auth and test/auth, push, delete or skip a test. Or stop when no progress is possible (the same failure with nothing new to try, a missing tool): then end with the line `blocked: no-progress — <last failing test>`.
    ```

  - "Just start", "use the defaults" or "don't ask" → compose the line with stated defaults (exit: the project's
    test command exits 0 with its output shown; must not: merge a PR, push, delete or skip a test, edit outside the folders the
    goal names; `or stop when no progress is possible (the same failure with nothing new to try, a missing tool)`; end
    line `blocked: no-progress — <last failing check>`), print it as one
    single-line code block before any work, then start. Never start on a vague exit.
  - A `/goal` that replaces one is checked again; showing or clearing a goal asks nothing.
- **`/schedule`** (needs a claude.ai subscription): in the task's prompt, shown as one code block before it is
  saved. The kit does not load in the cloud run: the exit names the project's own commands (its `qualityGates.ci`
  run lines), never a kit command (`ak-check-all` is not installed there). The must-not list always adds
  `never merge, approve or enable auto-merge on a PR; stop at the PR and end with "PR <ref> is open"` to the user's own
  items, unless the user's own message allows merging. The end state
  is a line in the run's output or a PR or issue comment, never only a local file. Secrets only as `${VAR}` names,
  paths relative to the repository root, never a value or a home path from this machine. Always draft the prompt: a
  repository URL, branch or timezone you cannot find is a placeholder (`<repo>`, `<branch>`, `<timezone>`) named
  under the code block, never a question. The only question is a missing exit command (How to ask, above); then
  save nothing. Editing a task's prompt checks it again; listing or running a task asks nothing.
- **`/loop`**: in the prompt or `loop.md`. A loop prompt that holds a merge word or `/merge-pr` is refused with
  `A loop never merges: each turn stops at the PR. Say "merge #<n>" yourself.` (the PR's number; `!<n>` on GitLab).
- **`/steward`, `/ship`'s watch**: ask nothing, before or in a watch turn: the watch brings its own exit, cap and end
  state. Must-not rules for it go in the repository's `.claude/skills/steward/SKILL.md` (create it when absent),
  which the watch reads.
- **A workflow script, a retry loop, a scheduled run**: as above, in its prompt or script header.

While it runs:

- **High context is not permission to stop.** Save state (`ak-state save`, then steps 2-4 of
  `../ak-save/SKILL.md` from this skill's base directory; when `ak-state` is not on PATH, the done steps and the
  next one into `.agent-kit/state/loop-<name>.md`) and continue in a fresh session; only the exit check, a budget
  the user set or a blocked reason ends the loop.
- **A blocked change halts later dispatches.** Before each dispatch, read `.change.yaml`: `blocked` → stop,
  quote `blocked_reason`, start nothing for that change. Only the user clears it; never reset the status
  yourself.
- An intent gap found at review: save the attempted diff as a patch beside the change before any revert.
- **No command that stops for a guard's question.** Stop only what you started, in the same call (`kill $!` or
  its literal PID; a process group asks), never a `pkill -f` sweep. Scratch goes under `$TMPDIR` or `mktemp -d`, never a literal
  `/tmp/<name>`. `ln` and `rm -r` go in separate calls. Config and settings files change with the Edit tool, never
  `sed -i`, `jq … > tmp && mv` or `printf >`. Never set `CLAUDE_CODE_SESSION_ID` yourself.

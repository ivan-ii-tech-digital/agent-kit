---
name: ak-resume
description: "Use when the user asks to resume or continue a piece of work saved with /ak-save: shows what was tried and did not work first, then waits for the user's go (an unattended run goes on)"
argument-hint: <name>
model: sonnet
---

# ak-resume

Read-only until the user says go. A run is unattended when `printenv AK_UNATTENDED` prints `on`: nobody can
say go, so step 5 ends differently.

1. **Which file.** With no argument, run `ak-state status --offline`, list its `states` (name, saved,
   first line of where it stopped) and ask which one; stop there. Otherwise `ak-state path $ARGUMENTS`
   gives `<file>` (a branch name works too: `feat/x` is `feat-x`). If `<file>` does not exist, say so,
   list the saved names and stop. Resume only from `<file>`: never from another file, a guess or memory.
2. **Read `<file>`.** Run `ak-state check <name>`; when it prints `empty file`, say "nothing saved in
   `<file>`" and stop (other lines it prints do not stop the resume).
3. **Show it, in this order.** The reply opens with item 1: no preamble line before it (a command that
   failed goes under step 4).
   1. **Tried, did not work** — the lines of `## Tried, did not work` (an older file: `## Failed — do not
      retry`), verbatim, before anything else.
   2. Where it stopped, Next step, Open questions.
   3. Done (with evidence), Files touched, Last failing gate.
   4. The header: branch, worktree, commit, PR, saved.
4. **Compare with now**, read-only: run `ak-state diff <name>` (worktree present or missing, saved
   branch -> current branch, commits since the save, uncommitted files now). Name each difference,
   the uncommitted files against Files touched; fix nothing.
5. **Wait.** The reply's last lines are exactly "Go on with: <Next step>?" and then the file's open
   questions, then stop. Nothing else goes between or after them: a question about a difference found
   in step 4 stays under Compare with now. Until the user says go: no edit, no write, no command that
   changes anything.
   **Unattended:** when the file's Open questions holds any question (not `none`), do not guess: the same
   reply without the go question, its last lines exactly `blocked: open questions` and then those
   questions, then stop. Otherwise do not stop to write the reply and do not wait: `<file>` is read (step
   2) before anything changes, and you go on to step 6 at once.
6. **On go** (unattended: without one): work in `<worktree>`. Take the Tried, did not work lines into
   account: they say what did not work and why, not what is forbidden, and conditions change. Before you
   try a listed approach again, say in one line why its reason no longer holds. Save again with `/ak-save`
   (or its steps) at the next stopping point. Unattended, the final message names each listed approach
   tried again, with that line.

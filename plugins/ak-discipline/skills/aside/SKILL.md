---
name: aside
description: Deprecated (removed in the next release; use Claude Code's /btw). Answer a mid-task side question read-only, without losing task state or touching files, then auto-resume the task.
disable-model-invocation: true
argument-hint: <side question>
# No model: line on purpose: a model switch at a large context re-reads it all without the prompt cache.
---

## Question

```text
$ARGUMENTS
```

Answer the question above WITHOUT disturbing the task in progress. Rules:

0. **First line, on every use**, printed as written:

   ```text
   /aside goes away in the next release: use Claude Code's /btw, which answers from what is already in the session. For a question that needs files read, press f in /btw to fork it.
   ```

1. **Read-only.** No Edit/Write, no state-changing Bash, no commits — regardless of what the answer suggests.
2. **Fixed response shape** (after the first line):

   ```
   ASIDE: <the question>
   <the answer>
   — Back to task: <one line stating exactly where the main task left off>
   ```

3. **Edge cases:**
   - The answer reveals a problem with the current approach → flag it and WAIT for a decision before resuming; do not silently change course.
   - The question is actually a direction change → do not assume; offer (a) answer as info only, or (b) pause the task and change approach.
   - The answer implies a code change → note it as a follow-up in the response; do NOT make the change during the aside.
   - Several asides in a row → answer each in sequence without losing task state.
   - Ambiguous question → ask exactly ONE short clarifying question, nothing more.

4. After answering, resume the task from exactly where it left off.

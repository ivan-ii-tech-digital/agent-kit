---
name: kit-doctor
description: "Use when the user asks to check the agent-kit setup, or a kit plugin misbehaves: checks this machine and the current project against agent-kit's prerequisites (jq, tmux, install scope, committed marketplace entries, shadowed components, config keys, Orca) and explains how to fix anything that is not ok."
model: sonnet
---

# kit-doctor

1. Run the checker from the project root and capture its output and exit code:

   ```bash
   "${CLAUDE_PLUGIN_ROOT}/bin/ak-doctor"; echo "exit=$?"
   ```

   `ak-doctor` is also on the PATH while ak-discipline is enabled.

2. Relay every output line verbatim in one code block, then the exit code (1 = at least one `missing`).

3. For each line that is not `ok`, explain the fix in plain words: what is wrong, why it matters, and the exact command or file edit from the line's fix text. Group `missing` before `warn`. Run nothing that changes the machine or the project; the user applies the fixes.

4. When every line is `ok`, say so in one line.

Never read or list `~/.ssh`. For a repository-access failure, point to the fixes the line names (load the key into the SSH agent, or `gh auth login && gh auth setup-git`).

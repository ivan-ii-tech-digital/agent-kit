# Runtime: Claude

How the lead runs an agent from `team.resolved.json` whose `runtime` is `claude`.

## Spawn

One call per agent, all agents of a phase in one message. The agent's `spawn` picks the call:

```
Agent({
  name: "<agent>",          // teammate only, e.g. "ba-requirements" or "ba-requirements-2" for a shard
  subagent_type: "ak-team:fresh-reviewer",   // fresh only; "ak-team:advisor" for a /team.decide or /startup.board seat (Advisory seats)
  model: "<model>",          // from the agent's entry; never omitted, never a literal
  effort: "<effort>",        // only when the entry's effort is not null
  description: "<seat> — <workflow>",
  prompt: "<composed prompt>"
})
```

| `spawn`    | Call                                                   | Talks to peers | Stopped                                   |
| ---------- | ------------------------------------------------------ | -------------- | ----------------------------------------- |
| `teammate` | with `name`: an addressable teammate in its own pane   | yes            | `TaskStop` once its output is validated and the skill's last round that uses it is done (the `/tech.audit` cross-review); a code agent once `ak-fold` took its branch |
| `subagent` | no `name`; keep the agent id the call returns          | no, only the lead | never before its phase ends; resumed with `SendMessage` to that id |
| `fresh`    | no `name`, `subagent_type: "ak-team:fresh-reviewer"`   | no, only the lead | as `subagent`                          |

- No `isolation` and no `cwd`: the agent works in the lead's checkout or worktree; a code agent on a branch, in the worktree the lead made from its own branch before the spawn (`agent-team-lead-workflow` §Agent branches), named in the prompt.
- `model` is always passed: plugin agent frontmatter `model` may be ignored, so the call is the source of truth.
- A seat with `shards` runs as several agents; each one gets only its own `outputs`.
- **Subagent and fresh seats** cannot message each other. Whatever a peer would have sent (a conflict, a missing story) goes to the lead in a message or the final report, and the lead resumes the owning agent with it.
- **Fresh seats** start without the project's `CLAUDE.md`, auto-memory and the lead's conversation; hook output still arrives. The prompt therefore carries every project rule the reviewer needs. The agent has only Read, Grep, Glob, Write and Skill.
- **Turn cap:** a fresh seat stops after 30 model turns (`maxTurns` in its agent file; tested on Claude Code 2.1.332). Its result then reads "stopped at its 30-turn limit before finishing … had produced no report". Resume it with `SendMessage` until it delivers (each resume gets 30 more turns); report the seat `blocked` only when a resume makes no progress (nothing new written).
- **`tools`** (not null): the Agent call takes no tool list, so the prompt names the tools the agent may use. Only the fresh agent file enforces its tools.

## Composed prompt

1. `.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach a seat through the root `CLAUDE.md`'s imports (`/ak-init` writes them); a seat reads one itself only when it is not in its context: a seat that skips `CLAUDE.md` (`fresh`, and advisory seats on `ak-team:advisor`: both `omitClaudeMd`) first reads each one present, as a Codex seat does (`runtimes/codex.md`), and so does a seat whose `CLAUDE.md` does not import one. Then every `readFirst` file in order, then `roleFile`, then `instructionsFile`.
2. For each `folded[]` entry: read its `instructionsFile` and produce its `outputs` after your own, one after another.
3. Write only your `outputs` (and folded ones), at absolute paths under the output directory. A non-empty `scope` lists the globs of the repository the agent may change; it changes nothing outside them.
4. Ask questions with `SendMessage` to the lead; never assume a requirement.
5. Blocked: stop and tell the lead what you need; never wait or poll. No reports about reports.

## Completion

The agent's final message is its report: `Done. Output at <path(s)>. <key flag>.` (a code agent on a branch: `Done. <branch> <sha>. CI green: <run url>.`), the facts (callers checked as `file:line`, public names changed, each gate passed / failed / not run with why, blockers), then `FRICTION:` (max 3 lines, or `FRICTION: none`). The lead validates the headings (`grep -n '^#'`), sends fixes until it is valid (or `blocked`: a fix makes no progress), then stops the agent as the table above says.

## Advisory seats (`outputs: []`)

An advisory seat writes no files: its final reply IS its deliverable, in the format its `instructionsFile` defines (then `FRICTION:` as above). The lead skips output-path and heading validation and checks the reply against that format instead. A seat of a skill that spawns it as an advisory seat (`/team.decide`, ak-startup's `/startup.board`) runs, with `spawn` `subagent` or `fresh`, as `subagent_type: "ak-team:advisor"` (in place of the general-purpose agent or `fresh-reviewer`): tools Read, Grep, Glob, WebSearch and WebFetch only, so a page it reads cannot make it write or run anything; no `CLAUDE.md`, memory or lead history, so the prompt carries every project rule the seat needs; the same 30-turn cap as a fresh seat. Everything else — `model` passing, fixes until valid, stopping — is unchanged. A seat with `outputs: []` that changes code (ak-spec `spec-implement`'s developers) is not advisory: it gets the call its `spawn` picks in the table above.

## Answer agent

An agent (the lead, a teammate, a pipeline session) stuck on one technical question that the code or docs settle —
how this code behaves, which of two approaches the codebase already uses, what an API returns — asks the answer
agent once and goes on: `Agent({ subagent_type: "ak-team:answer", model: "<model>", description: "answer: <topic>",
prompt: "<the question>" })`. It is no seat: nothing in `team.resolved.json` names it, so the caller passes `model` by
the work's tier (`spawn-team-with-command-model`, When to skip); an agent fixing its branch's CI asks through the project's answer skill when one is installed, and spawns this agent only without one. The prompt is the question alone, with any path the
caller already knows. The reply is the answer and the `file:line` it rests on, or `Cannot answer: <what is missing>`;
no `Done.` line, no `FRICTION:`. It reads with Read, Grep and Glob only, skips `CLAUDE.md` and memory, and never
reviews, advises on a decision or researches an open question: those go to a fresh seat, `/team.decide` or a
researcher.

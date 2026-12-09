# Context rules

Every session starts by loading rules, skill descriptions, memory, tool names and hook output. A subagent or teammate loads its own copy again. These rules keep that load small without losing quality.

Two things go with these rules:
- **Measurement:** `ak-context-audit` (plugin `ak-quality`) measures each rule. The `context-audit` skill reads the numbers.
- **Strict rules:** the rules a project must never break live in its constitution. The template is ak-discipline's `templates/constitution.md`; `/ak-init` offers to create it as `docs/constitution.md` and imports it into `CLAUDE.md`. These context rules never override it.

**Proposals only.** The `context-audit` skill and its review subagents never edit configs, settings, skill files or models automatically. Every recommendation under these rules is a proposal the user approves first. That covers a lower model, a plugin disable, an autocompact value and a description trim.

No rule here has a fixed number. Each project sets its own targets in `.agent-kit/config.json`, in the optional `context.budgets` object (shape below; the old name `contextBudgets` is read until the next release). An absent key means no target. The audit still reports the measured value.

## 1. The root rules file holds universal rules only

The root `CLAUDE.md` (or `AGENTS.md`) is loaded into every session and every agent. It holds only rules that apply to all work in the repo. Domain content goes in nested rules files next to the code they govern, or in skills that load on demand. Examples of domain content: one app's conventions, one service's runbook, a single workflow.

- **Measured by:** the "Session-start context" section, line `instructions by file`, which shows the tokens per loaded file.
- **Target:** `context.budgets.rootInstructionsTokens`.

## 2. A skill description is one tight sentence plus triggers

Every skill's description is in the skill listing of every session, even when the skill never runs. A description says what the skill does in one sentence and names the phrases that should trigger it. Detail belongs in the skill body.

- **Measured by:** the "Session-start context" section's `skills` row, and the "Skills" section:
  - the `## Skills` table: tokens, uses, est. USD and flag per skill (`unused`, `few-sessions`, `built-in`), the
    top 12 by tokens plus a tail line for the rest;
  - the `skill listing by source` line, which shows tokens per plugin.
- **Target:** `context.budgets.skillListingTokens` (whole listing) and `context.budgets.skillDescriptionTokens` (each description).

## 3. Memory holds decisions, not history

Auto-memory is loaded at every start. An entry records a decision or a durable fact and how to apply it. It is not a log of what happened. When an entry stops being true, rewrite it or delete it, never add to it.

- **Measured by:** the "Session-start context" section, line `instructions by file`, the `AutoMem` entries.
- **Target:** `context.budgets.memoryTokens`.

## 4. A skill that can be a script becomes a script

A skill that always runs the same commands in the same order costs its full body every time it loads, and again when it is re-invoked after a compaction. Move the fixed steps into a script. The skill then only runs the script and reads the result. A prompt the user types again and again is a candidate for a skill or a script.

- **Measured by:** the "Skill candidates" section, in two lists:
  - repeated prompts;
  - invocations with re-invocation counts.
- **Target:** `context.budgets.maxRepeatedPrompt`, the repeat count at which a prompt is worth a skill.

## 5. Use pointer briefs and cheaper models for routine agents

An agent starts with its own boot context plus its brief.
- **Pointer briefs:** a brief names the files and paths the agent should read. It does not paste their contents.
- **Model choice:** routine agents run on a cheaper model, chosen under rule 7. Routine work includes renames, gate runs, translations and file moves.

- **Measured by:** the "Agents" section: spend per agent type, top agents, and per-lead rollup. These are shares of the session totals, already included in them.
- **Target:** `context.budgets.agentShareOfSession`, the share of a session's spend its agents may take.

## 6. Hook output is budgeted

Text that a hook prints back to the model is context for the rest of the session. A SessionStart hook's text is loaded at every start and again after each compaction. A hook prints only what the model must act on: no banners, no repeated full rule texts, no success chatter.

- **Measured by:** the "Session-start context" section:
  - the `SessionStart hook context` component;
  - the `Hook output` line, which shows the median per session and the top hooks.
- **Target:** `context.budgets.hookOutputTokensPerSession`.

## 7. Some skills can run on a lower model, always proposed to the user first

A skill or agent whose runs are mostly routine tool calls with short outputs may run well on a cheaper model. Detecting such a candidate is heuristic. Changing its model is the user's decision:
- **Ask first:** the proposal names the skill, the proposed model and the expected quality effect.
- **Then change:** the `model:` line changes only after the user approves.

- **Measured by:** the "Lower-model candidates" section, which is labelled heuristic.
- **Target:** `context.budgets.lowerModel`, a map from skill or agent name to the model the user approved.

## 8. Autocompact near 400,000 tokens

Cost is context size times wake-ups: every model call re-reads the whole context. A session that grows to 700k tokens pays for 700k on every call until it compacts. Compacting too early loses working state and adds a summary pass. About 400,000 tokens is the recommended point. A project may choose its own.

- **Setting:** env `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` in the project's `.claude/settings.json`. Its value is a percentage of the context window of the model in use, not a token count.
- **Translate:** pct = 100 × target tokens / window of the model in use. A 1,000,000-token window and the 400k default give `"40"`. A 200,000-token window cannot reach 400k; leave the default there.
- **Example:** a project on a 1M window that sets `"35"` compacts at about 350k tokens.
- **Check it works:** compactions should fire near the target. If the measured `preTokens` sit far below or above it, the setting is not doing what the percentage suggests; report the gap, do not guess why.

- **Measured by:** the "Compaction" section, line `auto compactions by model` (count, median and max tokens before each compaction) and line `autocompact setting` (the configured value and the tokens it means). The "Session-start context" table closes with the headroom: `free until autocompact`, `autocompact buffer` and the line `Boot takes X% of the room before compaction`.
- **Target:** `context.budgets.autocompactTokens`. When absent, compare with 400,000.

## 9. A global plugin or MCP server the project does not use is disabled for that project

A plugin installed at user scope loads into every project: its skill descriptions, MCP server instructions and tool names cost boot tokens in every session, used or not. An MCP server does the same with its instructions and tool names. When a project never uses one, propose disabling it, with the mechanism for its source:

- **Plugin:** disable it for that project only. The line goes in the project's `.claude/settings.json`:

  ```json
  { "enabledPlugins": { "<plugin>@<marketplace>": false } }
  ```

- **Server in the project's `.mcp.json`:** add its name to `disabledMcpjsonServers` in the project's `.claude/settings.json`.
- **claude.ai connector:** the user disables it in their claude.ai settings. That is account-wide, not per project, and the proposal says so.

A plugin-owned MCP server is covered by its plugin: propose the plugin, never the server too.

Each one is always a proposal to the user with the boot tokens and the API-equivalent USD it would save. Never write it without the user's approval. A plugin whose use cannot be measured (hook-only plugins) is named as such, not proposed.

Low use is a symptom with three different causes, and the proposal must say which one the evidence supports:

- **Redundant:** the project's own rules, skills or pipelines already do what the plugin's skills do (planning, debugging flows, review steps). Evidence: the project flow that covers it, named. Remedy: disable.
- **Mis-triggered:** users do ask for what the plugin offers, but the model handles it natively without invoking the skill. Evidence: user requests for the capability far outnumber invocations. Remedy: the user chooses between fixing the triggering (sharper description, or a project rule naming the skill for that request) and disabling.
- **Genuinely unused:** nobody asks for it. Remedy: disable.

Checking the cause is the review subagents' job, not the script's: they compare the plugin's skill descriptions with the project's rules and flows.

- **Measured by:** the "Plugin usage" section, the `boot cost vs uses` table and its `flag` column: `unused`, `near-zero` (under 0.05 uses per loaded session), `hook-only`, or `few-sessions` (loaded in under 20 sessions, too early to judge, not proposed). For servers, the "MCP servers" section: boot tokens now, the `if all loaded` ceiling, calls, and the same flags.
- **Target:** `context.budgets.keepPlugins`, a list of `<plugin>@<marketplace>` names the user decided to keep. They are not proposed again.

## 10. Guardrail: discipline is never traded for context

Some rules are never trimmed, shortened or moved out of reach to save tokens:
- discipline rules such as `clarify-first` and `fixing-found-bugs`;
- the project's constitution.

Quality is never traded for context. A saving that would weaken a check, a review or a question to the user is not a saving.

- **Measured by:** nothing. Apply this rule when reading the "Top savings" section. An item that would touch a discipline rule is dropped.
- **Target:** none. This rule has no budget.

## 11. Agent usage and worktree configuration match the measured spend

Agents are the biggest spend after boot context, and how they are configured is itself auditable: which work runs as a named teammate versus an unnamed subagent, which model each agent type gets, how many seats a team config declares, and whether worktrees isolate the agents that need isolation. The audit compares the measured agent spend with the project's agent configuration — team configs, the agent-tier rules in the root rules file, and worktree settings — and proposes adjustments: routine fan-out on a cheaper model (rule 7's ask-first applies), seat counts matched to observed use, worktree isolation added where agents collide or dropped where it is unused ceremony.

- **Measured by:** the "Agents" section (subagent and teammate counts, spend by type, top agents). Model per agent type and worktree settings come from the project's agent configuration, not the report.
- **Target:** `context.budgets.agentShareOfSession`. When absent, report the measured share without a verdict.

## `context.budgets` shape

All keys are optional. The values are the project's own choice.

```json
{
  "context": { "budgets": {
    "bootTokens": "<tokens: median session-start context>",
    "rootInstructionsTokens": "<tokens: root rules file>",
    "skillListingTokens": "<tokens: whole skill listing>",
    "skillDescriptionTokens": "<tokens: one skill description>",
    "memoryTokens": "<tokens: auto-memory index>",
    "maxRepeatedPrompt": "<count>",
    "agentShareOfSession": "<fraction of a session's spend>",
    "hookOutputTokensPerSession": "<tokens>",
    "autocompactTokens": "<tokens: target context size at compaction>",
    "lowerModel": { "<skill or agent name>": "<approved model>" },
    "keepPlugins": ["<plugin>@<marketplace>"]
  } }
}
```

Token values are numbers, `agentShareOfSession` is a number between 0 and 1, and `lowerModel` and `keepPlugins` hold only entries the user approved. The `context-audit` skill compares the report with these keys. The script reads Claude Code settings but no agent-kit config.

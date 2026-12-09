# Code health workflow — setup guide

The ak-git plugin ships a GitHub Actions template that runs a scheduled Claude agent against
the repository: it scans for code-health issues (incrementally each night, the whole project
weekly), fixes what it finds and opens PRs. The `run-code-health` skill dispatches the same
workflow from the terminal (`/run-code-health`, with `watch` and `--full`).

The dependency audit (`dependency-audit.yml`, set up by `/ak-init`) is a separate workflow from code
health. When it fails, fix it by the [Dependency audit guide (ak-git README)](https://github.com/ivan-ii-tech-digital/agent-kit/blob/main/plugins/ak-git/README.md#dependency-audit).

## What you need

- A GitHub repository with Actions enabled, and a runner that can run the project's toolchain
  (`ubuntu-latest`, or a self-hosted runner for heavier stacks).
- A Claude Code OAuth token: run `claude setup-token` locally and store the result as the
  repository secret `CLAUDE_CODE_OAUTH_TOKEN`. Never commit the value anywhere.
- `gh` authenticated locally for the `run-code-health` skill (it runs `ak-forge workflow run`, which runs gh as the
  repository's account: `github.user` in [CONFIGURATION.md](../CONFIGURATION.md)).

## Setup

1. Copy the template into the project:

   ```bash
   ak_git=$(claude plugin list --json | jq -r '.[] | select(.id == "ak-git@agent-kit" and .scope == "user") | .installPath')
   mkdir -p .github/workflows && cp "$ak_git/templates/workflows/code-health.yml" .github/workflows/
   ```

2. Resolve every `FILL-IN` mark in the copy:
   - the two cron schedules (nightly incremental, weekly full). Keep the weekly cron string
     identical in the `SCAN MODE` expression — it is how the run detects a full scan;
   - the runner label;
   - the project setup steps (install dependencies, toolchains, codegen) before the agent step.

3. Write the instruction file the prompt points at (`.github/git-agent/code-health.md`): the
   phases the agent executes, scope rules for incremental runs (the `agent-last-analyzed` tag),
   the per-run issue cap, and how it ships fixes (branch + PR, never direct pushes). This file
   is project-owned — the template only tells the agent to follow it.
   If the project runs the dependency audit, tell the agent to fix a failing audit by the
   [Dependency audit guide (ak-git README)](https://github.com/ivan-ii-tech-digital/agent-kit/blob/main/plugins/ak-git/README.md#dependency-audit), in its own PR.

4. Add the repository secret `CLAUDE_CODE_OAUTH_TOKEN` (step above) and, if the project uses
   one, a settings file for the action (`settings:` input).

5. Point the kit at the workflow in `.agent-kit/config.json`:

   ```json
   { "git": { "codeHealthWorkflow": "Agent Code Health" } }
   ```

   The `run-code-health` skill reads this key; without it the skill reports that no
   code-health workflow is configured and stops.

## Notes

- The `full_scan` workflow input must stay declared: the skill's `--full` flag passes
  `-f full_scan=true`.
- Incremental scope is tracked with the `agent-last-analyzed` git tag; the first full run
  creates it, later runs move it.
- The attribution rules in the prompt are deliberate: the agent's commits and PRs carry no
  AI or tool attribution. Keep them when editing the prompt.

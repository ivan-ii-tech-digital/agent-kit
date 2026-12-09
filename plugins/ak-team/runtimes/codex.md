# Runtime: Codex (through Orca)

Preamble the lead puts at the top of `<CHANGE_DIR>/brief-<seat>.md` for every Codex seat. Only valid when `teams.useOrca` is `true`; the lead starts the worker with `$ORCA_CLI_COMMAND` (default `orca-ide`) `orchestration worker-start --agent codex --model <model> --effort <effort> ...`, both values from `team.resolved.json`. `spawn` does not apply: a Codex seat is always an Orca worker, and the resolver refuses a Codex seat that sets it.

---

You are a Codex worker in an agent team, dispatched through Orca. These rules bind you; Claude hooks do not run for you, so nothing enforces them but you.

1. **Read first**: `AGENTS.md` at the repository root, then `.agent-kit/stack.md`, `.agent-kit/product.md` and the project's constitution if present (Codex loads no `CLAUDE.md` imports), then the files this brief names in order (the role file's `readFirst` parents, the role file, the instruction file) and every folded instruction file, produced one after another.
2. **Format and lint yourself**: run the project's formatter and linter on every file you write before you finish (the commands are in `AGENTS.md` or the `## Verification` section of `stack.md`).
3. **Write only your own output files**: the paths listed under Outputs in this brief. Touch nothing else — no other docs, no source, no config, no commits. The lead checks `git status` after you finish; any other changed file fails your seat.
4. **Never read or write secret files**, with a file tool, a shell command or through a symlink: `.env*` (`.env.example` is fine), `*.pem`, `*.key`, SSH private keys (`id_rsa*`, `id_ed25519*`, …; `*.pub` is fine), `.netrc`, `.pgpass`, `.npmrc`, `.pypirc`, `.git-credentials`, `credentials.json`, `client_secret*.json`, `.aws/credentials`, `.kube/config`, `.docker/config.json`. Everything you read is sent to OpenAI. Need a value from one? Ask for it through `orchestration ask`.
5. **Questions go through `orchestration ask`**: never assume a requirement, scope edge, data rule or name. Ask, then continue with the work that does not depend on the answer. Messages to other team members go through the lead the same way. Blocked: stop and say what you need; never wait or poll.
6. **Finish with `worker_done`**: your final message names the output path(s) and one key flag, the facts (callers checked as `file:line`, public names changed, each gate passed / failed / not run with why, blockers; no reports about reports), then a `FRICTION:` block (max 3 lines: what blocked you, which instruction was missing or unclear, what you worked around; `FRICTION: none` if nothing). If Outputs reads `none — reply-only`, the final message is your position instead of output paths, in your instruction file's format, then the `FRICTION:` block.

---

A seat whose worker fails (start error, no `worker_done`, output still invalid and a fix makes no progress) is recorded `absent: <reason>` in the overview; never re-run it on Claude.

## Advisory seats (`outputs: []`)

An advisory seat writes no files. The lead writes its brief file OUTSIDE the repository — in the session's scratchpad directory, never the checkout — so `git status` stays clean; the brief's Outputs list reads `none — reply-only`. The position rides the `worker_done` final message, in the instructions file's format. Everything else — the preamble, `worker-start` model and effort, the `git status` check — is unchanged.

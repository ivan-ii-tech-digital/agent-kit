# Changelog

## 0.3.0 (2026-12-09)

### Behavior

- `agent-team-lead-workflow`: agents now run the full CI on their branch. A code agent works in a worktree made from
  the lead's branch, finishes with `ak-branch-ci` until its run is green (no round cap; a stuck technical question goes
  to the project's answer skill when one is installed, else the `answer` agent; `blocked` only when nothing new can be
  pushed or a run cannot start; the full check set locally when the project has no manual CI trigger) and reports its local branch and sha. Locally an agent runs only fast checks and the test file it wrote or changed,
  never a whole test suite; after a red run, only the failing tests. One wait per CI run polls every 15 s, never
  `gh run watch`'s 3 s default, since every agent shares the forge's API limit; a forge error is not a CI result. The lead folds each green
  branch with `ak-fold`, stops that agent at once and opens the PR (not a draft) when all are folded; the PR's CI is
  the final full run, fixed until green. Gone: the 3-fix-round cap, the full check set once right before the PR, and
  an agent merging the others' branches into its own. The `verifier` takes gates from each folded branch's green run
  (`CI:` in its brief) and runs only the tasks' `VALIDATE:` commands then; the `developer` role finishes with
  `ak-branch-ci` and may spawn the answer agent.
- Every fix loop in ak-team runs until green or valid, with no round cap: a member's output (lead workflow, `/tech.audit`
  and `/spec.tech` validation, citation fixes, `/team.decide` replies, Codex seats), verify, review and CI; a fresh seat
  at its turn limit is resumed until it delivers. The one stop is `blocked` when no progress is possible (nothing new to
  try, a run cannot start, a missing tool, a decision only the user can take). Gone: "max 1 fix round", "max 1 retry",
  "resume it once", the 3-fix-round and churn stops.
- `/team.decide` and `/tech.audit` are model-invocable: the agent runs one when you ask in plain words; each description opens with "Use when the user asks…", so neither fires on its own. The deprecated `/tech.investigate` stays user-only.
- The team resolver reads `teams.useOrca` (and `teams.<workflow>.useOrca`); `useOrca` cannot name a team. Its output field is `useOrca`.
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level; outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.
- `agent-team-lead-workflow`: one job, one agent named after it, independent jobs started at once, never queued
  behind a busy agent, each with its own branch and draft PR unless the user asked for one PR; the plan's risk,
  security and design decisions are asked in one batch before the build, and a later finding on a decision already
  taken is applied, not asked again; live checks run the shortest scenario that proves the point, with the time said
  first; the lead answers agents' questions itself and passes the user only results and decisions. "Decompose only
  when the work cannot fit in one context" and "name an agent only when the lead will message it again" are gone.
- `agent-team-lead-workflow`: the agent with the context does the whole job, the lines its change needs in shared
  files (docs, CHANGELOGs, registries) included, and hands no notes or findings to another agent unless the user asked
  for a report only; shared files are edited in parallel and conflicts settled at the merge; when several branches land
  as one PR, one of their agents merges the others into its own and opens it (the lead only when none is left).

### Fixed

- `src/lib.ts` synced: a new `items()` export (jq's `.[]?`).

### Added

- `ak-check-citations --relocate`: re-checks findings written earlier against the code now. A finding whose Evidence
  is no longer on its cited lines is searched in the tracked files: found at one line, it prints `moved` and rewrites
  the finding's Location to that `path:line` (renamed files included); found nowhere, `gone`; at several lines,
  `ambiguous`. When a given file names `Investigated at: <sha>`, every cited path changed since that commit prints
  `changed since <sha>: <path>`. Exit 1 when anything is gone or ambiguous.
- `agents/answer.md`, the answer agent (`subagent_type: "ak-team:answer"`; tools Read, Grep, Glob; `omitClaudeMd: true`;
  `maxTurns: 30`): an agent stuck on one technical question the code or docs settle asks it once and goes on. It
  replies with one plain answer and the `file:line` it rests on, adds no other case, caveat, advice or follow-up
  question, and says `Cannot answer: <what is missing>` instead of guessing. The caller passes the model at the spawn
  (`runtimes/claude.md`, Answer agent). Eval case `answer-one-fact`.

### Changed

- `agent-team-lead-workflow`: agents write no CHANGELOG line (each report carries its lines and the lead writes them
  all once, after the last fold, before the PR); every brief says never to pipe `ak-branch-ci` and settles the
  decisions several agents share before the dispatch, and one that comes up mid-run goes to every agent at once; on
  `ak-branch-ci`'s exit 6 (superseded) an agent runs it again only with a newer commit, else reads the newer run's
  result.
- Role files, `architect-feature.md`, `runtimes/claude.md` and the investigation workflow's prompt no longer tell an
  agent to read `.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution: they reach it through the
  root `CLAUDE.md`'s imports, and it reads one only when it is not in its context (a seat without `CLAUDE.md`, a Codex
  worker, a `CLAUDE.md` that does not import it). Fresh, advisor and Codex seats still read them; Codex now also reads
  the project's constitution.
- `agent-team-lead-workflow`: in shared files (SPEC, READMEs, CHANGELOGs, the Reference source, tests/README) an agent
  adds or changes only its own rows, never another agent's; the lead folds first the delivered branch that touches the
  most shared files, a fold conflict goes back to that agent (merge the lead's branch, green again), and nothing that
  conflicts with it is folded before it returns.
- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- `src/lib.ts` synced: the Windows-only paths are gone (drive-letter `fsPath()`, the PATHEXT lookup, `cmdShim()`, the
  Git Bash search, `AK_PROC_SOURCE=win`); `gitBash()` is now `bashBin()` (`AK_BASH`, else `bash`). No change on Linux or
  macOS.
- `src/lib.ts` synced: the shared config tables know the new `hooks.unattendedMerge` switch.
- agent-team-lead-workflow: the slow-rounds example names macOS hosted runners only.
- `src/lib.ts` synced: the shared config tables know the new `hooks.weakenedTests` switch and the `qualityGates.testFiles` key.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- `src/lib.ts` synced: `runHooks()` skips the checks marked `gate` while the kit config sets `"godMode": true`.
- `ak-resolve-team --print-config-keys` lists `godMode`.
- `src/lib.ts` synced: `pathChecklists()`.

### Deprecated

- `iUseOrca` (top level and per team): use `teams.useOrca`; still read, with a warning, until the next release.

### Removed

- `skills.providers`: it never had an effect.
- The deprecated `tech.investigate` stub: type `/spec.tech`.
- `ak-resolve-team` no longer reads the retired keys `teams.baux-specify`, `teams.align`, `teams.tech-investigate` and
  `teams.tech-investigate-feature`; each still warns with its new name. Rename the key to keep its settings.
- `ak-resolve-team` no longer reads role or instruction files from `.claude/teams/` (`.claude/teams/<old-id>/`
  included): move them to `.agent-kit/teams/` (same layout). A file left in `.claude/teams/roles/` or
  `.claude/teams/<workflow>/` warns with its new place.
- `ak-audit-dir` no longer reads earlier fix queues under the old `docs/audit/` and drops its `legacy` output field:
  move old audits with `mkdir -p docs/tech-audit && mv docs/audit/*/ docs/tech-audit/ && rmdir docs/audit`.

## 0.2.0 (2026-12-02)

### Behavior

- `agent-team-lead-workflow`: work that changes code, plain parallel subagents included, runs all five steps however
  small the change, and the lead never takes over a check itself (eval runs showed the lead skipping verify and the
  security review for a two-file fix and checking the code itself).
- `agent-team-lead-workflow` step 4: one new subagent on Opus that wrote none of the code runs the security and
  performance review (it said only "run", read as the lead reviewing the diff itself); its findings go to the dev or a
  fixer, and verify runs again when a fix moves HEAD.
- The `verifier` role checks uncommitted work: a brief with `Branch: uncommitted` skips the commits check and takes the
  worktree's changes against the base plus untracked files, so the lead workflow's verify step passes outside a
  pipeline, where nothing is committed without the user's word. ak-spec's seats never send it and keep their checks.
- The `developer` and `verifier` roles run the change's checks (`ak-check-all --changed --base <base>`, else the
  `stack.md` quick checks, plus each task's `VALIDATE:` command), never the full check set; the verifier re-runs a
  gate red at the tip at the base on the files that exist there. The lead workflow's verify step does the same, and
  the full check set runs once, right before the PR (`/commit-pr`'s `check-all`, or the pipeline's own step); the
  `architect` role's quality gate says the same.

### Fixed

- The `verifier` role says `ak-check-all --changed --files` takes a file of paths, one per line (it read `--files <list>`).
- `src/lib.ts` synced: on Windows `which()` tries PATHEXT extensions before the bare name (see ak-git); a new `items()` export (jq's `.[]?`).
- `ak-resolve-team` refuses a Codex seat whose model is a Claude one (`opus`, `sonnet`, `haiku`, `fable`): a seat
  switched to `runtime: "codex"` without its own `model` inherited the kit's `opus` and failed only at Orca's
  `worker-start`. Resolver fixture `codex-model-effort`.
- `src/lib.ts` synced with ak-guard (`ownPid()` judges a macOS process whose environment `ps` hides by its nearest
  parent; the tokenizer records each command's separator and subshell depth); no hook here uses it.
- `src/lib.ts` synced with ak-guard (heredoc, `--trailer` and shell tokenizer reading); no hook here uses it.

### Added

- `ak-check-citations [--root <dir>] <findings.md>...`: every architect finding's `path:line` exists and lies inside the file, and its Evidence snippet is found there (Node). Paths may hold `[ ] ( ) $` (`pages/jobs/[id].vue:5`, `app/(auth)/page.tsx:2`); a Markdown link, parenthesis or bold around a cite is dropped; a line holding a backtick goes in double backticks; headings inside a code fence do not count (a 3-backtick line does not close a 4-backtick fence), and an unclosed fence or `### Finding` headings in a file with no `## Findings` section fail; `teams/architect-team/base.md` runs it first in its output validation, each failure going to the agent's one retry. The findings shape (`architect-findings.md`) gains the `path:line` form and an Evidence line. Tested in `tests/citations/citations.test.ts` (`node scripts/ci-local.ts citations`).

### Changed

- `runtimes/claude.md` and the README cite the fresh seat's 30-turn cap as tested on Claude Code 2.1.332 (they
  named a retired research doc).
- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- `agent-team-lead-workflow`: the contract rules that each said what a brief says are one "Every brief carries" list
  (same rules); first eval cases `lead-workflow-trigger` and `lead-workflow-briefs`.
- `agent-team-lead-workflow`: while an agent still runs the lead ends its turn and waits for the completion notice
  (the old "never end a turn" read as a ban on that, against the Codex flow); step 2 points advisory seats at their
  reply format; step 3 leaves what the verifier checks to `verifier.md`; the closing BLOCKED line, which repeated the
  fix loop's stop rules, is gone.
- `agent-team-lead-workflow`: the shell-habits brief says `kill $!` or its literal PID; a process group now asks (ak-guard's one stop rule).
- `src/lib.ts` no longer carries ak-guard's shell reader (moved to ak-guard's `src/shell.ts`); it gains `runCheck()`
  (a check marked `closed` denies when it throws) and the `AK_UNATTENDED` switch in `ask()`. No hook here uses them.
- `agent-team-lead-workflow` (its brief list) and the `developer` role carry the shell habits that run without a
  guard's question: stop only what you started, in the same call (never a `pkill -f` sweep), scratch under
  `$TMPDIR`/`mktemp -d`, `ln` and `rm -r` in separate calls, config edits through the Edit tool, never a hand-set
  `CLAUDE_CODE_SESSION_ID`.
- `ak-resolve-team`: the comment above `WORKFLOWS` names `scripts/test-resolver.ts`, the Node port of the resolver test runner.
- `agent-team-lead-workflow` also fires when the lead dispatches several subagents that work in the same repository at
  once (plain parallel Agent calls). Big work is split from the first dispatch into one agent per independent unit;
  before dispatching the lead lists the units and their files, and a file in two units gets one owner (shared files now
  name SPEC and spec docs, CHANGELOGs, shared test scripts and READMEs). Briefs carry the user's rules word for word
  with no invented exception; one background wait per PR or CI run, never `sleep N`; a slow test round (remote CI of
  15–30 minutes) gets all fixes first, then one combined round, and an extra diagnostic round needs the user's yes; a
  one-shot helper stays an unnamed subagent.

## 0.1.0 (2026-11-30)

### Behavior

- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can.
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1, instead of dying on a SyntaxError (`node:module` is imported whole).
- `src/lib.ts` gains `gitBash()` and `startTime()` (see ak-quality).
- Node.js 24 or later is now required: `ak-check-citations`, `ak-evidence-status` and `ak-audit-dir` are Node
  launchers for `src/bin/<name>.ts` (same arguments, output and exit codes; no bash, awk, sed or jq; git still answers
  `ak-evidence-status`'s `git log -S`). `ak-audit-dir` keeps the `topic-<cksum>` slug of a topic with no a-z0-9, so a
  re-run still finds the earlier folder.

### Fixed

- Windows: `ak-audit-dir` passes `-b` to a native `jq.exe` under Git Bash, so its output has no CRLF.
- macOS: `ak-check-citations` names an unclosed code fence in its `FAIL` line and `--list` row again (BSD awk read
  `\x1ff` as one character).
- `ak-audit-dir`: two `/tech.audit` runs of the same topic started at once got the same folder (test, then `mkdir -p`); a folder name is now claimed with an exclusive `<name>.claim` file first (`mkdir` alone is no lock: uutils' `mkdir` lets two callers succeed).
- `/tech.audit` cross-review: a finding an architect adds goes under its own `## Findings` with an anchor (only disagreements go to `## Cross-Review Notes`), and the changed files are checked with `ak-check-citations` again, so the finding reaches the fix queue with a checked citation.
- `/tech.audit` cross-review: the architects are no longer stopped at validation, before the cross-review that messages them; `base.md`, `spawn-team-with-command-model` and `agent-team-lead-workflow` stop an agent as the table in `runtimes/claude.md` says (after the skill's last round that uses it), instead of each rewording it.
- `spawn-team-with-command-model` step 1 uses the resolve command the calling skill names (with `--team` for an ak-spec or ak-startup team) and is skipped when the skill already resolved the team.
- `investigation-gather-engine` passes each seat's roster `effort` to its Find agent, and refuses a roster with a lead seat (`architect-feature`), whose research brief and tasks for the others a return-only agent cannot write.
- `requires: mcp:<name>` error names the files searched and says that servers from plugins and claude.ai connectors are not seen.
- `/tech.audit` dedup says what "overlap" means: one evidence snippet contains the other (whitespace-normalized, case-insensitive), the gather engine's rule.
- `investigation-gather-engine`: a finding whose verifier died or returned no verdict for it is kept
  as `UNVERIFIED` (own section, own overview column) instead of being dropped silently; duplicate
  findings merge into one with a `reported_by` list and the strictest severity.
- `investigation-gather-engine`: two different claims quoting the same lines no longer collapse
  into one before Verify. Every finding is verified first; then only true duplicates merge (same
  file, one snippet containing the other, same `category` — a new required finding field), keeping
  every reporter, the strictest severity and the strongest verdict. `/tech.audit`'s dedup uses the same
  file and containment test, with the kind of problem judged by the lead.
- `ak-resolve-team` config-key list (used by `ak-doctor`'s config check): `branchStrategy` and
  `release` are known top-level keys; the kit's own config no longer warns.
- `ak-resolve-team` accepts `contextBudgets` (read by ak-quality `/context-audit`): a project that set
  it could run no team command, and `ak-doctor` warned. SPEC §4.1 lists the key; `test-resolver.sh`
  now fails when SPEC §4.1 and `--print-config-keys` disagree.
- `ak-resolve-team` reads `.claude.json` (MCP servers for `requires: mcp:<name>`) from
  `$CLAUDE_CONFIG_DIR` when set, where Claude Code keeps it; `~/.claude.json` otherwise.

### Added

- `src/lib.ts` (identical in every plugin, the TypeScript twin of the shared `_lib.sh` helpers) for the bins' move to
  TypeScript on Node.js 24; no bin runs it yet, nothing changes for users.
- `ak-resolve-team` accepts the top-level config key `reflect` (`reflect.extraSessionPaths`, read by ak-discipline `/reflect deep`), so `ak-doctor` and the resolver no longer reject it.
- `ak-resolve-team` (and so `ak-doctor`) accepts the top-level config key `spec` (ak-spec's `spec.fromCodeReminder`).
- `ak-resolve-team` knows the workflow id `spec-from-code` (ak-spec's `/spec.from-code` team), so `teams.spec-from-code` in a project config does not warn as a typo.
- `team.decide` user-only skill (`/team.decide "<question>"`): for one decision that is expensive to undo, the lead frames the question (no lean of its own, the context files, the review date, an earlier decision it would supersede) and waits for the go, writes its own position first, then three fresh agents of the new `team-decide` team (`skeptic`, `pragmatist`, `critic`) each give a view without seeing the others' (`teams/team-decide/view.md`: position, options with the cost to undo each, the strongest argument against their own pick, what would change their mind; no frozen `## Positions` line, since there is one item and no later round). The lead writes `docs/decisions/<YYYY-MM-DD>-decide-<slug>.md`: the pick, the runner-up and when it would win, the strongest argument against, the cheapest hedge, `Kill criteria:` with a number, sample and date, `Review on: <date> · open` (the spelling `/startup.checkin`'s scan, `ak-startup-reviews`, finds), `> **Supersedes**:` when it replaces a decision, every view unchanged and every dissent; then asks the user to pick and records it on a `Decided:` line. The seats are blind (no seat sees another's view; a question is answered from the sources or by the user, alike for every seat); a reply near the 300-word cap is counted with `wc -w`. User-only, so it adds nothing to the skill listing.
- Team `teams/team-decide/` (three seats on the `architect` role, Opus, `spawn: fresh`, locked to `fresh` or `subagent` so no seat can message another); the resolver knows the workflow id `team-decide`. `view.md` keeps only the role's Responsibility and Critical Convention 3 (no Security Pass, output formats, commit or PR rules; a security risk goes in that option's `against:` line), has a framework-API claim cite its official docs page or be marked `Assumption:`, has the seat read an earlier decision's file before arguing to reverse it, and puts a point only the user can settle on a `Q: <question> — decider: the user` line. Resolver fixtures `team-decide-default` and `team-decide-locked`.
- `references/blind-first-round.md`: `/spec.align`'s blind first round (blind prompts, no relay, `## Positions` frozen before any output is shared, dissent recorded with who decided), moved here from ak-spec beside the team files; `spec.align` now reads it.
- `agents/fresh-reviewer.md` sets `maxTurns: 30`: a looping fresh review seat stops after 30 model turns instead of spending tokens until the lead notices. Trial A10 shows the cap holds for plugin subagents (the lead's result says the agent stopped at its turn limit; a `SendMessage` resume gets a new budget); the fresh seats of the #78 and #82 end-to-end runs took 4–7 turns. `runtimes/claude.md`: resume a capped seat once, then report it stuck.
- `ak-resolve-team` knows the workflow id `spec-challenge` (ak-spec's `/spec.challenge` team), so `teams.spec-challenge` in a project config no longer warns as a typo.
- `teams/roles/verifier.md`: proves work from the repository and gate output at one SHA, never from the builder's report; its Branch checks (commits, diff and untracked files inside the scope, claimed files in the diff, the full check set with the whole log kept and the tasks' test names looked up in it, a red gate re-run at the base) append one round per run with `Checked: <sha>`; the gates run inside the builder's worktree (and at the base inside the temporary detached one). Used by ak-spec's `verifier` and `spec-verify` seats.
- `agent-team-lead-workflow` step 3 runs that verifier (a Sonnet subagent that wrote none of the work) instead of a bare check-all subagent; its brief is a fixed block (`Base`, `Branch`, `Worktree`, `Scope`, `Claimed files`, `Verify file`, `Log`, and `Tasks` and `Tasks file` when there are tasks) and nothing else, since requirement and acceptance checks belong to the pipeline's spec verifier; the lead merges or ships only while its `Checked:` SHA is HEAD, and a gate also red at the base is a found bug with its own task. Rule 7: a read never widens the work.
- `ak-check-citations [--root <dir>] <findings.md>...`: every architect finding's `path:line` exists and lies inside the file, and its Evidence snippet is found there (bash, `grep -F`). Paths may hold `[ ] ( ) $` (`pages/jobs/[id].vue:5`, `app/(auth)/page.tsx:2`); a Markdown link, parenthesis or bold around a cite is dropped; a line holding a backtick goes in double backticks; headings inside a code fence do not count (a 3-backtick line does not close a 4-backtick fence), and an unclosed fence or `### Finding` headings in a file with no `## Findings` section fail; `teams/architect-team/base.md` runs it first in its output validation, each failure going to the agent's one retry. The findings shape (`architect-findings.md`) gains the `path:line` form and an Evidence line. Tested in `tests/citations/check.sh` (`ci-local.sh citations`).
- `ak-evidence-status [--root <dir>] <rows.tsv>`: per `<file>[,<file>…]\t<evidence>` row, `present` when the whitespace-normalized evidence is in one of the files (newlines count as spaces, so evidence may span lines), else `gone` with the newest `git log -S` commit (`<sha> "<subject>"`) or `commit not found`. `/tech.audit`'s follow-through runs it once instead of pasting repository code into `grep -F` and `git log -S'…'` shell commands.
- `ak-audit-dir --root <dir> [<topic>]`: creates `/tech.audit`'s `docs/tech-audit/<DD_MM_YYYY>-<slug>[-N]/` and finds the newest earlier `fix-queue.md` of the same slug (date in the name, then the suffix; also under the old `docs/audit/`); a topic with no a-z0-9 gets its own `topic-<cksum>` slug, never `general-audit`'s queue. The slug and the ordering are no longer worked out by hand.
- `ak-check-citations --list`: one tab-separated row per finding (file, heading line, title, Location, Severity, Evidence, `{#…}` anchor); `/tech.audit` builds the fix queue and its `Detail:` links from it instead of a grep that also caught Needs Validation items and Cross-Review Notes, and its follow-through takes each earlier finding's Evidence and files from the earlier files' rows instead of reading them.
- `ak-check-citations --dups`: the pairs of findings that cite the same first file where one Evidence contains the other (lower-cased); `/tech.audit`'s cross-architect dedup merges only those pairs, and only when both report the same kind of problem.
- Resolver fixtures for ak-team's own teams: `spec-tech-default`, `spec-tech-feature-default`, `tech-audit-default` and `spec-tech-small-mode`.
- Roles `business-analyst`, `designer` and `product-owner`, moved from ak-spec: every kit role lives in `teams/roles/`.
- Generic developer roles for ak-spec's `spec-implement` team: `developer.md` (read `stack.md` and `product.md` first, frozen requirements, no pipeline ids in code, own worktree, completion report with commit SHAs) and `backend-developer`, `frontend-developer`, `fullstack-developer`, each `extends: developer.md`. No product rules. `_template.md`: the skeleton for a new role.
- The resolver knows the workflow `spec-implement`, so a `teams.spec-implement` key does not warn.
- The resolver accepts the top-level config key `context` (ak-discipline's `context.warnTokens` and
  `context.stopTokens`), so a project that sets them still resolves its teams.
- Team schema: seat `spawn` (`teammate` default, `subagent`, `fresh`; Claude seats only), seat `scope` (globs the seat may change), seat `tools`, optional Claude `effort` (`low`, `medium`, `high`, `xhigh`, `max`), team `developers: { mode, splitAbove }`; the roster carries `developers` and each agent's `readFirst`, `scope`, `spawn`, `tools` and `effort`.
- `spawnOptions` in the kit team file locks a seat's `spawn`; the resolver refuses a locked value and says why. `tech-audit` and `spec-align` lock every seat to `teammate`; `spec-tech`, `spec-tech-feature` and `board` default to `subagent`.
- `agents/fresh-reviewer.md` (tools Read, Grep, Glob, Write; `omitClaudeMd: true`): a `spawn: "fresh"` seat runs as this subagent, without `CLAUDE.md`, auto-memory or the lead's history (trial A9). `fresh` on a teammate-only lock is refused.
- Project overrides move to `.agent-kit/teams/`: `<workflow>/roles/<role>.md` (one team), `roles/<role>.md` (every team), `<workflow>/<instructions>`. `.claude/teams/` is still read for one release, with a warning naming each file and its new place.
- Formal `extends:` in role files: `kit:<role>`, a path from the repo root, or a same-folder file. The resolver follows the chain into `readFirst`, and fails on a missing target, a loop or a path outside the repository. Agents no longer look up parents themselves.
- The resolver warns on a `teams.<workflow>` key that names no kit workflow, and on a seat whose `tools` list Bash next to Grep or Glob (on Claude Code 2.1.332 Bash hides both).
- `runtimes/codex.md` preamble rule: never read or write secret files (the `block-sensitive-files.sh` list); Claude hooks do not run for Codex seats, and what a seat reads goes to OpenAI.
- Officer roles: `teams/roles/{ceo,cfo,cmo,coo,seo-specialist}.md`, used by ak-startup's board team; they name `/startup.board`.
- Advisory seats (`outputs: []`) in `runtimes/claude.md` and `runtimes/codex.md`: reply-only, no output files. A seat with `outputs: []` that changes code (ak-spec `spec-implement`'s developers) is not advisory and keeps its spawn's call.
- `agents/advisor.md` (tools Read, Grep, Glob, WebSearch, WebFetch; `omitClaudeMd: true`; `maxTurns: 30`): a Claude advisory seat with `spawn` `subagent` or `fresh` (only the board, `/team.decide`) runs as `subagent_type: "ak-team:advisor"`, so a page it reads cannot make it write a file or run a command; read-only was only a prompt rule before. The resolver checks such a seat's `tools` against the advisor's list, not the fresh reviewer's (fixtures `advisor-tools-ok`, `advisor-tools-write`).
- `teams/roles/cto.md`: the CTO officer role for ak-startup's board — technology direction, build vs buy
  vs partner, feasibility and effort ranges, technical risk and security posture, reliability, debt
  priorities, technology cost and team capacity; verdict FEASIBLE / FEASIBLE-WITH-CONDITIONS / NOT-NOW.
  Code-level design stays with the `architect` role (`/spec.tech`, `/tech.audit`). The CEO role hands
  technical execution to it.
- `bin/ak-resolve-team` team resolver (layering, fail-closed validation, summary line).
- Architect team: `teams/roles/architect*.md`, `teams/architect-team/`, default teams `tech-investigate`, `tech-investigate-feature`, `tech-audit`.
- `runtimes/claude.md` and the Codex brief preamble `runtimes/codex.md`.
- `agent-team-lead-workflow` and `spawn-team-with-command-model` skills.
- `tech.investigate` and `tech.audit` user skills; seats come from the resolver.
- `workflows/investigation-gather-engine.js`; the roster arrives in `args.team`.
- Listing icon.

### Changed

- `runtimes/claude.md` step 1: only a seat that skips `CLAUDE.md` (`fresh-reviewer` and `advisor`, both `omitClaudeMd`, like a Codex seat) reads `.agent-kit/stack.md` and `.agent-kit/product.md` first; every other seat has them through the project's `CLAUDE.md` imports, which ak-discipline's `/ak-init` now writes.
- License is now MIT (`"license": "MIT"` in the manifest).
- `/tech.audit` writes `docs/tech-audit/<DD_MM_YYYY>-<slug>/` (was `docs/audit/`). Migration: `mkdir -p docs/tech-audit && mv docs/audit/*/ docs/tech-audit/ && rmdir docs/audit` (a plain `mv`, since `git mv` aborts when any old audit folder is uncommitted; `ak-doctor` warns until it is done); until then a re-run still finds the previous `fix-queue.md` under `docs/audit/` and says to move it.
- Renamed company references to II-Tech Digital (owner, homepage and repository URLs).
- `ak-resolve-team`: an unknown top-level config key is a warning (`config.json: unknown top-level key "x"; ak-doctor lists it`), no longer an error that stopped every team command whenever another plugin added a key; an unknown key inside a `teams.<workflow>` object stays an error.
- `ak-resolve-team`: a top-level `iUseOrca: false` in `config.local.json` vetoes Codex for every team, even over a committed `teams.<workflow>.iUseOrca: true`; every other precedence is unchanged. Resolver fixture `orca-local-veto`.
- `tech.audit` description names its neighbour `/spec.tech` (one topic); no longer than before.
- `runtimes/codex.md` rule 2 points a Codex seat at the `## Verification` section of `stack.md` for the
  format and lint commands.
- Designer role: checklist item 12, UI copy follows the tone `product.md` links to (its `## Voice`,
  written by ak-startup's `/startup.brand`). CMO role: a line that would work unchanged for a rival
  is rewritten.
- `architect` role, Critical Convention 7: before recommending the removal or reversal of existing code or an earlier decision, read its history (`git log -L`, `git log -S`, `docs/decisions/`) and cite the reason as `<sha> "<subject>"`, or "no reason found" ("history not read" without shell access).
- `/tech.audit` follow-through: a re-run reads the newest earlier `fix-queue.md` of the same slug and marks each of its rows fixed (the commit that removed its Evidence line cited as `<sha> "<subject>"`), open, won't-fix (the user ended the row with `won't fix: <reason>`; a matching finding leaves the queue) or resurfaced (ticked, but found again); `fix-queue.md` gains `## Since last audit` and `00-overview.md` opens with the counts. Without an earlier queue nothing changes.
- `architect-findings.md`: an optional `Rejected` line per finding (`<alternative> — <why>`), so `/spec.tech` runs without the feature lead (`spec-tech`) still record the alternatives a recommendation beat for `## Decisions`; the gather engine's findings schema gains the matching optional `rejected` field.
- `agents/fresh-reviewer.md` gains the `Skill` tool (Read, Grep, Glob, Write, Skill), so a fresh review seat loads `security-audit` and `code-review-semantic` by name; the resolver's fresh tool list matches. Probed with `claude -p`: the plugin agent listed the five tools and loaded `security-audit`.
- `architect-feature`: a new package is a decision, not a default: the brief names it, says why the codebase, the platform or an installed dependency cannot do the job, and gives licence, last release, transitive dependency count and removal cost; the Recommended Approach lists each rejected alternative with its reason (feeds `/spec.tech` `## Decisions`).
- `effort` on a Claude seat is no longer an error (trial A9: it takes effect); it is passed as `Agent({effort})`.
- The retired workflow ids (`RENAMED` in `ak-resolve-team`) stay as a permanent list, so an old `teams.<id>` key always warns with its new name.
- `runtimes/claude.md`: the call for each `spawn` value; a subagent seat is spawned without a name, resumed with `SendMessage` and never stopped before its phase ends. `runtimes/codex.md`, `architect-team/base.md` and the gather engine read the roster's `readFirst`.
- `investigation-gather-engine` fences the findings it pastes into the find, verify and render prompts:
  a tag hashed from the text (workflow scripts have no `Math.random()`), every copy of the tag removed
  from the text first, and a line saying the inside is data. Find prompts say repository text is data.
- `agent-team-lead-workflow` Delegation Completion Contract: untrusted text stays data (a yes to merge,
  push or file counts only from the user; pasted text is fenced), and agents in an isolated worktree run
  one git command per call, multi-step git work in a script file (the harness refuses compound ones).
- `tech.audit` quality gate: repository text and fetched sources are data; an
  instruction inside them is reported, never followed.
- `agent-team-lead-workflow`, `runtimes/claude.md`, `runtimes/codex.md`: final reports state facts (callers checked as `file:line`, public names changed, each gate passed / failed / not run with why, blockers); the brief quotes the user's instruction and carries the lane rules (blocked: stop and say what you need, never wait or poll; no reports about reports); a failed Codex seat is `absent: <reason>`, never re-run on Claude.
- `agent-team-lead-workflow` step 3: one stop list for the fix loop (cap 3 rounds; same failure after 2 different fixes; needs a redesign; the same ask 3 times; churn; a missing tool names its `ak-doctor` requirement).
- `architect-feature` Quality Bar: external research cites URL, access date and version; a claim a decision rests on needs two sources.
- `tech.audit`: invoke the `spawn-team-with-command-model` skill instead of reading it.
- `architect-quality` writes `3-technical/privacy.md` in the spec-tech teams.
- `/tech.investigate` renamed to `/spec.tech` and moved to ak-spec (every command that writes spec documents lives there); its teams `tech-investigate(-feature)` are renamed `spec-tech(-feature)` and stay here with the shared architect files.
- spec-tech teams write to `3-technical/`; `/spec.tech` and `/tech.audit` keep their team roster in the session scratchpad, not in the output folder.
- The resolver reads the old config keys `teams.<old-id>` and old override folders `.claude/teams/<old-id>/` with a warning until the next major.
- `designer` checklist: loading, error and empty per view and default, focus, disabled (hover with a pointer) per interactive element, with exact copy; validation timing; WCAG 2.2 focus not obscured (2.4.11), target size 24 × 24 CSS px (2.5.8) and a drag alternative (2.5.7); design tokens, never raw hex or px. `business-analyst` checklist: out-of-scope lines say why, and what must not change is pinned by an "as before" AC.
- `architect-findings.md` gains the quality bar `architect.md` points flavor seats to: Current State describes or quotes the actual code, and a Recommendation needs no re-investigation.
- `/tech.audit` Setup resolves the team before it creates the audit folder, passes the topic's words unquoted to `ak-audit-dir` (an apostrophe broke the quoted form) and removes the folder on a stop before any agent writes.
- README and `teams/roles/_template.md` name no internal spec section; the README says that an unknown key inside a `teams.<workflow>` object is an error and a `teams.<workflow>` naming no workflow warns.
- `ak-resolve-team`: `--json` flag replaced by `--print-config-keys`; every call site lives in this
  repo and was updated in the same change (no external callers).
- Unused `schemas/team.schema.json` dropped; resolver, README and skill text slimmed.
- Manifest metadata: license, homepage, repository, keywords.

### Deprecated

- `tech.investigate` (names `/spec.tech`): a stub that tells the user to type `/spec.tech` (`argument-hint` `<same arguments as /spec.tech>`), removed in the next major release.

### Removed

- `architect-team/base.md`: the unused Revision-Round Pattern, and §Common Setup, which repeated each skill's Setup (its "do not pre-read role files" rule moves to Shared Execution Rules).
- `architect.md` §For Investigations: an outdated copy of the findings shape (no Evidence line); it now points to the seat's instructions file. The no-quota rule moves to `architect-findings.md`.
- `agent-team-lead-workflow`: teams that change no code (`/tech.audit`, `/spec.tech`, `/team.decide`, document stages) skip the verifier and the security/performance review.
- `architect-team/base.md` Shared Execution Rules no longer repeat the roster, runtime, folded-seat and output-path rules of `spawn-team-with-command-model` and `runtimes/claude.md`.
- `/tech.audit`: the No-padding check (a clean area already shows its evidence per `architect-findings.md`, which base.md's Format check now names) and the `How to Use This Report` boilerplate of `00-overview.md`.
- `/tech.audit` workflow mode ("use a workflow") and the gather engine's audit mode: /tech.audit always runs named teammates.

### Security

- `ak-resolve-team` refuses a role, instruction or `readFirst` file outside the repository, the team file's parent folder and ak-team's `teams/` (a project `instructions: "../../../x.md"` or `extends: kit:../x`), and a role name with `/` or `..`. Those files go into every agent's prompt, and a Codex seat sends them to OpenAI.


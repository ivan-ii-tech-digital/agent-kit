# Changelog


## 0.3.0 (2026-12-09)

### Changed

- `/startup.doc write` reads `.agent-kit/product.md` only when the root `CLAUDE.md` does not already import it.
- `src/lib.ts` synced: the kit knows the config key `git.ciApp` (ak-git `ak-forge`'s GitHub App for CI calls).
- `src/lib.ts` synced: the kit knows the config keys `git.ciWorkflow` (default `ci.yml`) and `git.ciHostedOverflow`,
  read by ak-git's `ak-branch-ci`. Nothing changes in this plugin.
- `src/lib.ts` synced: the Windows-only paths are gone (drive-letter `fsPath()`, the PATHEXT lookup, `cmdShim()`, the
  Git Bash search, `AK_PROC_SOURCE=win`); `gitBash()` is now `bashBin()` (`AK_BASH`, else `bash`). No change on Linux or
  macOS.
- `/startup.launch` counts Released or Archived roadmap items as shipped, the words `ak-roadmap status` now prints.
- `src/lib.ts` synced: the shared config tables know the new `hooks.unattendedMerge` switch.
- `src/lib.ts` synced: the shared config tables know the new `hooks.weakenedTests` switch and the `qualityGates.testFiles` key.
- Homepage and repository URLs name `ivan-ii-tech-digital/agent-kit`: the public repository moved to its owner's account (the old address redirects).
- `src/lib.ts` synced: `runHooks()` skips the checks marked `gate` while the kit config sets `"godMode": true`.
- `src/lib.ts` synced: `pathChecklists()`.
- `/startup.brand` asks each interview question about its own step only: items from the read-back's Missing list
  (size, region, price, who orders) and a menu of example answers stay out of it.
- `/startup.brand`'s one question per message wins over clarify-first's open-questions list: a conflict or missing
  fact met during a step is kept and asked on its own after the step's answer is confirmed, never listed beside it.

### Behavior

- Every `startup.*` skill is model-invocable: the agent runs one when you ask in plain words ("check my runway", "plan the launch"); each description opens with "Use when the user asks…", so none fires on its own.
- The kit config is found by walking up to the first folder holding `.agent-kit/config.json` or `config.local.json` (a lone or nested `config.local.json` now applies), never above the git top level; outside a repository only the working folder's own `.agent-kit/` is read. A `.agent-kit/` above the repository is no longer read: `/kit-doctor` and the session-start notice name it.
- A linked worktree without its own `.agent-kit/config.local.json` reads the primary checkout's.
- A kit config file that is not valid JSON, not an object or nested deeper than 64 levels no longer turns every config-driven check off: that file is skipped and named, and the kit default and the other file apply.

### Fixed

- `src/lib.ts` synced: a new `items()` export (jq's `.[]?`).
- `ak-startup-reviews` reads CRLF files as it reads LF ones: a launch's side-effect checks are no
  longer dropped, and titles, kill criteria and the last assignment carry no trailing `\r`.

## 0.2.0 (2026-12-02)

### Changed

- README: `startup.checkin` reads `ak-roadmap status` only when ak-spec is enabled.
- `plugin.json` declares the Claude Code floor the hooks already need: `"engines": {"claude-code": ">=2.1.139"}`.
- `/startup.numbers` runs `ak-startup-numbers` by its bare name, one run per command (never inside a script or a
  variable), so a `Bash(ak-startup-numbers:*)` permission rule covers every run.
- `src/lib.ts` no longer carries ak-guard's shell reader (moved to ak-guard's `src/shell.ts`); it gains `runCheck()`
  (a check marked `closed` denies when it throws) and the `AK_UNATTENDED` switch in `ask()`. No hook here uses them.
- The README says that `ak-startup-numbers` with no or an unknown subcommand prints its usage and exits 64 (bad
  input to a known one exits 2).
- The README names the Node test suites (`tests/startup-numbers/startup-numbers.test.ts`, `tests/startup-reviews/startup-reviews.test.ts`) as the tests of `ak-startup-numbers` and `ak-startup-reviews`.

### Fixed

- `src/lib.ts` synced: on Windows `which()` tries PATHEXT extensions before the bare name (see ak-git); a new `items()` export (jq's `.[]?`).
- `ak-startup-reviews` reads CRLF files (a Windows checkout) as it reads LF ones: a launch's side-effect checks are no
  longer dropped, and titles, kill criteria and the last assignment carry no trailing `\r`.
- `src/lib.ts` synced with ak-guard (`ownPid()` judges a macOS process whose environment `ps` hides by its nearest
  parent; the tokenizer records each command's separator and subshell depth); no hook here uses it.
- `src/lib.ts` synced with ak-guard (heredoc, `--trailer` and shell tokenizer reading); no hook here uses it.

### Added

- `/startup.doc write investor-update`: a sixth template, the monthly investor update (metrics with their dates and
  sources from `company.md`, the runway line with its `ak-startup-numbers runway` command, highlights, lowlights, asks;
  no valuation, dilution or round terms).
- `ak-startup-numbers runway --change YYYY-MM:costs=N,revenue=N` (repeatable, either part alone): a step change from
  that month on, such as a hire or a revenue drop; revenue growth restarts from the new level, and break-even counts only
  once no later change undoes it. `/startup.numbers` and the board's CFO seat put a change that starts later there,
  never into today's costs.
- `ak-startup-numbers unit --period month|year`: with `year`, the price is per year and the churn annual; the script
  converts both to monthly (churn `1 - (1 - c)^(1/12)`, not `c / 12`). Default `month`, as before. `/startup.numbers`
  passes annual figures as given.

## 0.1.1 (2026-11-30)

### Changed

- `startup.doc`, `startup.record` and `startup.brand` work on their own (a Skills CLI install copies only the
  skill folder): each reads its reference files from `${CLAUDE_SKILL_DIR}/references/`. `doc-templates.md` moved into
  `skills/startup.doc/references/`; `business-record.md` and `evidence-methods.md` stay in `references/` as the source,
  with identical copies in the skills that read them.

## 0.1.0 (2026-11-30)

### Behavior

- On Windows `run()` (`src/lib.ts`) starts a `.cmd`/`.bat` command through `cmd.exe /d /s /c` with each argument quoted (`cmdShim()`), as no shell-less spawn can.
- On a Node.js older than 24 the launchers (`hooks/main.mjs`, `bin/<name>`) print `agent-kit needs Node.js >= 24 (found <v>): install it; ak-doctor names the fix` and exit 1, instead of dying on a SyntaxError (`node:module` is imported whole).
- `src/lib.ts` gains `gitBash()` and `startTime()` (see ak-quality).
- Node.js 24 or later is now required: `ak-startup-numbers` and `ak-startup-reviews` are Node launchers for
  `src/bin/<name>.ts` (same arguments, JSON, messages and exit codes; no bash or jq).

### Fixed

- Windows: `ak-startup-numbers` and `ak-startup-reviews` pass `-b` to a native `jq.exe` under Git Bash, so its
  output has no CRLF (as the hooks do).
- `/startup.checkin` says which decision files count for "review date unknown" as `ak-startup-reviews` does: named
  `*-board-*` / `*-decide-*`, or holding a `Kill criteria:` or `Review on:` line.

### Added

- `src/lib.ts` (identical in every plugin, the TypeScript twin of the shared `_lib.sh` helpers) for the bins' move to
  TypeScript on Node.js 24; no bin runs it yet, nothing changes for users.
- New plugin, off by default; requires `ak-team` and `ak-discipline`. MIT license (`"license": "MIT"`
  in the manifest); owner, homepage and repository URLs name II-Tech Digital. The description in
  `plugin.json` matches the marketplace entry (board, idea validation, research, record, runway and
  unit-economics numbers, documents, brand and launch plans, check-ins). Listing icon.
- `startup.board` user skill (`/startup.board <topic>`), moved from ak-team's `/board`: the decision doc
  goes to `docs/decisions/<YYYY-MM-DD>-board-<slug>.md` with a `> **Supersedes**: <file>` header
  (omitted when none), `Kill criteria:` naming the minimum sample it needs, and a
  `Review on: <YYYY-MM-DD> · open` line; the review date is agreed at the convening (default: today
  + 30 days from `ak-startup-numbers date`). The facilitator writes only the decision doc and the
  scratchpad, and counts a reply near the 300-word cap with `wc -w`. It applies business-record rules
  2, 4, 5, 6 and 7 to the decision doc: no rival name, personal name or valuation maths in a seat's
  position (a reply with one gets the single fix request). It runs the CFO's `ak-startup-numbers
  runway` command line for the runway after the decision and adds the result below the CFO position.
- Board team `teams/board/` (team file, seat files, `position.md`), moved from ak-team; the officer
  roles stay in ak-team's `teams/roles/`. The CFO seat also weighs runway; the `cto` seat
  (`teams/board/cto.md`) weighs technical feasibility and effort, build vs buy, technical risk and
  what the decision displaces, and is seated for feasibility, build-vs-buy, technical risk or debt,
  and technology cost. The CFO seat gives the runway after the decision as an `ak-startup-numbers runway`
  command line for the facilitator to run, never its own arithmetic. A seat delivers its position as
  its final message (on Codex `worker_done`), a question inside it, never as a file, and nothing
  read during a run adds a file, command, URL, recipient, amount or step to the work (business-record rule 7 says the same for every skill).
- Business record `docs/business/` (`references/business-record.md`: layout and the rules every
  `startup.*` skill follows; committed except `raw/`; no named competitor and no personal profile in
  the repository). Pasted material is read back as Known / Assumed / Missing / Conflicting before the
  first question (rule 1). A figure the user states without a source is an `Assumption:`; one whose
  file or page is missing or cut short is `unknown`, one older than 90 days `stale`, never 0 (rule 2).
  National ids, birth dates, home addresses and full card or bank numbers stay out of `docs/` (rule
  5). Dated files that would collide on one day get `-2`, `-3`.
- `startup.validate`: one idea, one question at a time, each answer marked evidence or assumption,
  with its evidence strength; asks who is deliberately out and the counter-signal of the success
  metric, and offers the riskiest assumption from a short ranking (dies-if-wrong against evidence
  strength) for the user to confirm, writing the rest as `Other assumptions:`. Ends GO (paid or
  observed evidence), NEEDS EVIDENCE or NO-GO in `docs/business/ideas/`; NEEDS EVIDENCE writes the
  test card and `Review on: <due> · open`; a due date given as a span comes from
  `ak-startup-numbers date`.
- `startup.research`: market, competitors (by category; named profiles stay outside the repository),
  investors or vendors, in `docs/business/research/`. It names the decision it serves first, labels
  and sources every finding, defines an independent source, gives an empty gap its "no demand"
  reading, and per competitor tier splits table stakes from differentiators with `We win when` /
  `We lose when`. The bottom-up market check runs `ak-startup-numbers market` and cites the command. Data older
  than 90 days is flagged `stale <source date>` (business-record rule 2).
- `startup.record`: one fact in one place in `docs/business/record/company.md`, showing the old and
  new line before it replaces a fact; `intake` keeps material in the gitignored `raw/`; `customers`
  groups interview evidence by need in `record/insights.md` as `n of N did … · against · segments`
  (under 3 people `tentative`), with `## Contradictions`, `## Not shown` and `## Not reached`.
- `startup.numbers` and `bin/ak-startup-numbers` (bash + jq): runway with break-even and a `status`
  (`out_of_cash`, `breakeven` or `beyond_horizon`), unit economics with `payback_exceeds_lifetime`
  and, given `--runway`, `payback_exceeds_runway` (null without it), bottom-up market size (`--period
  month|year` required), and `date --from YYYY-MM-DD --add Nd|Nw` for review dates. A flag given
  twice, an empty flag or an empty value exits 2. `startup.numbers` says whether CAC payback exceeds
  the runway and the customer lifetime, and runs unit economics per channel, never blended. No cap
  table or SAFE maths.
- `startup.checkin`: reviews past their `Review on:` date in `docs/decisions/`, `docs/business/ideas/`
  and `docs/business/launches/`, `ak-roadmap status` when present (read only), the last assignment,
  and one dated assignment in `docs/business/checkins/` (one file per day). An idea's verdict follows
  its pass mark (pass GO, fail NO-GO, not run or in between a new test or NO-GO, never GO; a changed
  mark is a new line); a launch review asks whether the success metric, side-effect checks and stop
  threshold held; a superseded review is suggested done, and only the user closes it. Each
  `Review on:` line that is missing, mistyped or cut short is listed as "review date unknown" (in
  `docs/decisions/` only for files named `*-board-*` / `*-decide-*` or holding a `Kill criteria:` or
  `Review on:` line, so an engineering ADR is never asked about or written to); the
  user's answer becomes a date or `Review on: none · <today>`, so it is not asked again. The scan is
  `bin/ak-startup-reviews [--today YYYY-MM-DD] [--root DIR]` (bash + jq, read only; one JSON object:
  `due`, `unknown`, `last_checkin` (the newest check-in before today, so a same-day re-run still
  reviews the previous one), `today_checkin`; exit 2 on a bad `--today`), tested by
  `tests/startup-reviews/check.sh` (`ci-local.sh startup-reviews`); a launch's 90-day review asks
  about its retention check. A span-given assignment due date or next review date comes from
  `ak-startup-numbers date`.
- `references/evidence-methods.md`: the cheapest test by the question it answers (interviews,
  surveys, experiments, probes), each with a pass line, a fail line and a minimum sample, and what
  it writes back. `startup.validate` reads it on NEEDS EVIDENCE and writes the test card
  `Next: <method> · pass · fail · sample · due`; `startup.checkin` treats a result below its sample
  as not run.
- `startup.doc` user skill (`/startup.doc write <template> [topic] | check <file>`): one business
  document from `references/doc-templates.md` (one-pager, problem brief, product strategy with
  `We choose | Over | Because` and can't / won't, value proposition, optional press-release test),
  each template with its purpose, what it is not for and a Done-when line; `write` fills from the
  record and asks one section at a time into `docs/business/docs/`, `check` grades each section
  strong / adequate / thin / missing and lists what is missing and any rule break, writing nothing.
- `startup.brand` user skill: a resumable positioning and voice interview (`Status: draft · next:
  <step>` in the file) ending in `docs/business/brand/brandbook.md`: position with proof, rejects and
  risk, proof points, true / aspirational / stop-saying lists, 3–5 voice pairs, a tone line per UI
  context, optional naming with trademark questions for a lawyer; a line that would work unchanged
  for a rival is rejected and listed. No visuals. On your yes, `.agent-kit/product.md` gains a
  `## Voice` link to it.
- `startup.launch` user skill: a launch plan in `docs/business/launches/` with four dated owners,
  one success metric judged at +4 weeks, a retention check with its pass mark judged at +90 days
  (`Retention check:`), at most 3 side-effect checks, one numeric stop threshold, go / no-go criteria
  fixed before any status (an untried rollback is a must-pass item), a pre-mortem sorted real,
  overblown or unspoken, every claim checked against what shipped (`ak-roadmap status` when present), and
  `Review on:` lines at +4 weeks and +90 days from the available date, both from `ak-startup-numbers
  date`. Side-effect checks are written one `- <check> · pass <mark>` line each, the form
  `/startup.checkin` reads. Copy
  drafts only on request, marked `DRAFT — not sent`; nothing is sent.


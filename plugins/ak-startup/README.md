# ak-startup

Startup and business decisions: the executive advisory board and the business record. Default off; depends on `ak-team`
(team resolver, officer roles, runtimes) and `ak-discipline` (`clarify-first`).

## Install

```bash
claude plugin install ak-startup@agent-kit
```

User scope only; enabling it in a project is in the kit's `docs/setup.md` §6.

## Skills

| Skill           | Invoked by                    | What it does                                                                                              |
| --------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `startup.board` | user (`/startup.board`) or model       | The resolved board gives independent positions; the facilitator writes a decision doc with `Kill criteria:` and `Review on: <date> · open` under `docs/decisions/`; never acts |
| `startup.validate` | user (`/startup.validate`) or model | One idea, one question at a time, each answer marked evidence or assumption; GO / NEEDS EVIDENCE / NO-GO in `docs/business/ideas/` |
| `startup.research` | user (`/startup.research`) or model | `market`, `competitors`, `investors` or `vendors`: sub-questions first, every finding labelled and sourced; `docs/business/research/` |
| `startup.record`   | user (`/startup.record`) or model   | One fact in one place in `docs/business/record/company.md`; `intake` files raw material; `customers` counts interview evidence |
| `startup.numbers`  | user (`/startup.numbers`) or model  | Runway, unit economics, bottom-up market size, all from `ak-startup-numbers`; results back to `company.md` |
| `startup.checkin`  | user (`/startup.checkin`) or model  | Decision, idea-test and launch reviews past due (`docs/decisions/`, `docs/business/ideas/`, `docs/business/launches/`, found by `ak-startup-reviews`), roadmap movement (`ak-roadmap status` when ak-spec is enabled, read only), the last assignment, one dated assignment |
| `startup.doc`      | user (`/startup.doc`) or model      | `write` one document from a kit template (one-pager, problem brief, product strategy, value proposition, press-release test, monthly investor update) or `check` one: sections graded strong / adequate / thin / missing; `docs/business/docs/` |
| `startup.brand`    | user (`/startup.brand`) or model    | Resumable positioning and voice interview; lines that would fit a rival unchanged are rejected; brandbook in `docs/business/brand/`, a `## Voice` link in `product.md` on your yes |
| `startup.launch`   | user (`/startup.launch`) or model   | Launch plan: one success metric, at most 3 side-effect checks, one stop threshold, a retention check judged at + 90 days, claims checked against what shipped, two `Review on:` lines; copy drafts only on request, never sent; `docs/business/launches/` |

The agent runs each one when you ask for it in plain words ("check my runway", "plan the launch"); every
description starts with "Use when the user asks…", so none fires on its own. The `startup.*` skills other than the board are interviews in the main session through `clarify-first`;
they spawn no agents and leave their files uncommitted.

## Business record

`docs/business/` in the project: `record/` (`company.md`, `insights.md`), `ideas/`, `research/`,
`checkins/`, `docs/`, `brand/`, `launches/`, and `raw/` (gitignored; `/ak-init` and `startup.record intake` add the line). The layout
and the rules every skill follows are in `references/business-record.md`: figures carry a date and a
source, one fact lives in one place, no named competitor and no personal profile is written into the
repository, no legal or tax maths, nothing is sent outside. How to run the cheapest test
(interviews, surveys, experiments, probes; pass, fail and sample fixed first) is in
`references/evidence-methods.md`, read by `startup.validate` on NEEDS EVIDENCE and by
`startup.record customers`. The six document templates, each with its purpose, what it is not for
and a Done-when line, and the check grades are in `skills/startup.doc/references/doc-templates.md`.
`startup.doc`, `startup.record` and `startup.brand` carry copies of the reference files they read in their own
`references/`, so each works alone from a Skills CLI install; `references/` stays the one source and the
`standalone-skills` gate fails when a copy differs.

## Executables

`bin/ak-startup-numbers` (on the PATH while the plugin is enabled), Node.js, one JSON object out,
exit 2 with one reason line on bad input (no or an unknown subcommand prints the usage and exits 64):

```
ak-startup-numbers runway --cash N --costs N [--revenue N] [--growth PCT] [--start YYYY-MM] [--change YYYY-MM:costs=N,revenue=N ...]
ak-startup-numbers unit   --price N --margin PCT --churn PCT --cac N [--runway MONTHS] [--period month|year]
ak-startup-numbers market --customers N --price N --period month|year [--reach PCT]
ak-startup-numbers date   --from YYYY-MM-DD --add Nd|Nw
```

`runway` simulates month by month for at most 120 months: `status` (`out_of_cash`, `breakeven` or
`beyond_horizon`), `runway_months`, `zero_cash_month`, `breakeven_month`. Each `--change` (repeatable, a month after
`--start`, `costs=` and/or `revenue=`) sets the new monthly figure from that month on, revenue growth restarting from it;
break-even counts only once no later change undoes it. `unit` also says whether the CAC payback exceeds the customer
lifetime and, given `--runway`, the runway (null without it: unknown, never false); `--period year` takes the price per
year and the annual churn and converts them to monthly inside the script (churn `1 - (1 - c)^(1/12)`; default `month`). `date` adds days or weeks to a date (review
dates). Tested by `tests/startup-numbers/startup-numbers.test.ts`.

`bin/ak-startup-reviews [--today YYYY-MM-DD] [--root DIR]` (Node.js, read only) is `/startup.checkin`'s scan:
`{today, due[], unknown[], last_checkin, today_checkin}`. `due` holds every `Review on: <date> · open` line dated today or earlier
under `docs/decisions/`, `docs/business/ideas/` and `docs/business/launches/` (file, line, kind, date, title,
`superseded_by`, and `kill_criteria`, the newest `next` test card above the line, or the launch's checks with
`judges`); `unknown` every `Review on:` line not spelled `<date> · open`, `<date> · done <date>` or `none · <date>`
with a real date, and every file without one (launches, NEEDS EVIDENCE ideas, and decisions named `*-board-*` / `*-decide-*` or holding a
`Kill criteria:` line; an engineering ADR is skipped); `last_checkin` the newest
check-in before today with its `Assignment:` text; `today_checkin` today's check-in file or null. Exit 2 with one reason line on a bad `--today` or `--root`. Tested by
`tests/startup-reviews/startup-reviews.test.ts`.

## Team files

| Path                     | What it is                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| `teams/board/team.json`  | Default team: six advisory seats (`ceo` required, five officers incl. `cto`) in one phase       |
| `teams/board/<seat>.md`  | Each seat's position focus (the CFO seat also weighs runway)                                   |
| `teams/board/position.md`| Shared reply format, 300-word cap, read-only session and record rules (no rival or personal names) |

The officer roles (`ceo`, `cfo`, `cmo`, `coo`, `seo-specialist`, `cto`) live in ak-team's
`teams/roles/`; the resolver finds them by its last lookup step. The skill calls
`ak-resolve-team board --team "${CLAUDE_PLUGIN_ROOT}/teams/board/team.json" …`; a project changes the
board in `.agent-kit/config.json` under `teams.board`, and seat overrides go in `.agent-kit/teams/board/`.

## Config keys read

| Key           | Read by                               | Absent means     |
| ------------- | ------------------------------------- | ---------------- |
| `teams.board` | `ak-resolve-team` (ak-team)           | Kit default team |
| `teams.useOrca`    | `ak-resolve-team` (ak-team)           | Codex seats rejected |

## Switches

None. The plugin ships no hooks.

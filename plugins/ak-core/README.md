# ak-core

A meta-bundle with no files of its own. Installing it pulls in and enables the four default-on
bundles through its dependency list — `ak-guard`, `ak-git`, `ak-quality` and `ak-discipline` — so a
new machine needs exactly two commands:

```sh
claude plugin marketplace add ivan-ii-tech-digital/agent-kit
claude plugin install ak-core@agent-kit
```

`ak-team`, `ak-spec` and `ak-startup` stay separate: they are off by default and only wanted in projects
that run agent teams, the spec pipeline or the business board.

Uninstalling `ak-core` leaves the four dependencies installed; remove unused ones afterwards with
`claude plugin prune`.

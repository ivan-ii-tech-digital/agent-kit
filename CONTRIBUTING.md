# Contributing to agent-kit

agent-kit is maintained by II-Tech Digital. Development happens in the maintainers' own repository; this
one receives one commit per release, holding the plugins, the CI and test tooling and the guides. Issues
and pull requests are welcome here. The maintainers apply an accepted pull request in their repository
and it ships in the next release; the pull request is then closed with a pointer to that release.

## Set up

`docs/setup.md` is the user guide (what a machine needs to run the plugins); this section adds what a
contributor needs to run the checks. The plugins' hooks and bins are TypeScript run by Node.js >= 24; the gates
and test runners are Node. agent-kit supports Linux and macOS; see [platform status](INSTALL.md#platform-status). On macOS: `brew install bash jq node` (Homebrew first on PATH, for the bash >= 4.4 of `docs/setup.md`)
and PyYAML.

| Tool | Used by | Linux (apt / dnf) | macOS |
|---|---|---|---|
| git | everything | `apt install git` / `dnf install git` | `xcode-select --install` |
| jq >= 1.6 | most gates and tests, `ak-config` | `apt install jq` / `dnf install jq` | `brew install jq` |
| python3 with PyYAML | the `context-audit`, `reflect`, `graders` and `gate-selftests` gates (`graders` imports `yaml`) | `apt install python3 python3-yaml` / `dnf install python3 python3-pyyaml` | `brew install python`, then `python3 -m pip install --break-system-packages pyyaml` |
| lsof | the hook fixtures that start a process (worktree cleanup, the stray-listener check, the kill guard) | `apt install lsof` / `dnf install lsof` | ships with macOS |
| Node.js >= 24 | every TypeScript hook and bin, the gate runner `node scripts/ci-local.ts` and nearly every gate and test (`npm ci` at the kit root first, for `ts-typecheck`) | your distro or NodeSource, or `nvm install 24` | `brew install node` |
| Claude Code CLI | the `manifests`, `modules` and `smoke-install` gates (`claude plugin validate`, `claude plugin test`, an install) | `npm install -g @anthropic-ai/claude-code` | the same |
| gitleaks 8.24.3, ripgrep 14.1.1 | the `secrets` and `vet-static` gates | fetched into the primary checkout's `.tools/` (shared by its worktrees) by `node scripts/tools.ts` (x86_64, sha256-pinned) | fetched into the primary checkout's `.tools/` by `node scripts/tools.ts` (sha256-pinned) |
| gh; glab (optional) | the merge, sync and release flows, not the gates (their tests stub them) | [cli.github.com](https://cli.github.com); `snap install glab` | `brew install gh glab` |

Verify with `/kit-doctor` in Claude Code, or `plugins/ak-discipline/bin/ak-doctor --tools` in a shell:
no `missing` line, and in your kit checkout `ok` for `gitleaks` (the gate tool).

- Try a plugin change in place: `claude --plugin-dir <checkout>/plugins/<plugin>`.

## Make a change

- One topic per pull request, on a branch, with Conventional Commits (`feat(ak-guard): ...`,
  `fix(ak-git): ...`, `docs: ...`). No AI or tool attribution in commits or pull requests.
- A `plugins/<name>/` change adds a line under `## Unreleased` in that plugin's `CHANGELOG.md` and leaves
  `plugin.json` versions alone; the maintainers' publish step sets versions.
- Hooks fail open (no `node`, bad input or a script error allows the action), and a missing
  `.agent-kit/config.json` key means the asset does nothing.
- A hook change brings a fixture under `tests/hooks/`; a `fix:` commit to a hook brings one that fails on
  the old hook. A new skill brings eval cases under `tests/evals/<plugin>/`, with a good and a decoy sample under
  `tests/graders/` for each deterministic grader. An edit to existing skill or instruction text re-runs the evals
  of that skill and of the skills sharing its rules; name them with their scores in the pull request. See
  `tests/README.md`.

## Check

- `node scripts/ci-local.ts` runs every CI gate, in order; `node scripts/ci-local.ts <gate>` runs one. A few gates
  check files only the maintainers' repository holds; here they print `skipped` and pass.
- CI runs every gate on Linux for each pull request (`.github/workflows/ci.yml`, the `gates` job). The
  macOS job (the `platforms` job) runs on a manual dispatch (Actions → CI → Run workflow, "platforms"
  ticked). If your change touches paths, processes or spawning, run `node scripts/ci-local.ts` on your macOS
  machine and say so in the pull request. Without `claude` on PATH, `modules` prints `SKIP` locally.
- Say in the pull request how you proved the change: the command you ran and what it printed.

## Security

Report a vulnerability privately through GitHub (the repository's Security tab, "Report a
vulnerability"), never in a public issue.

## License

agent-kit is MIT-licensed (`LICENSE`). By opening a pull request you license your contribution
under the same MIT license. No sign-off or other commit trailer is needed or accepted.

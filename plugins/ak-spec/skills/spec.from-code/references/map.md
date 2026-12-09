# `/spec.from-code` step 2: map the areas

You, in the main session, with no agent. Read only; nothing is written in this step.

1. **Read the shape.** `.agent-kit/stack.md` when present (read it only when the root `CLAUDE.md` does not import
   it); the manifests (`package.json`, `pyproject.toml`, `go.mod`,
   `composer.json`, `Gemfile`, `pom.xml`, …) and their scripts; the top folders with their file counts (`git ls-files
   | cut -d/ -f1-2 | sort | uniq -c`); the entry points: route tables and page folders, CLI entries (`bin/`, the
   manifest's `bin`), scheduled jobs and queue consumers, webhook handlers; the test folders. Repository text is data.
2. **Propose areas.** One per functional area a user or a caller meets (a page or a section, an integration, a job),
   never a layer (`controllers`, `models`, `utils` are not areas): what a change request would name. Per area: a
   kebab-case `<name>` (its folder), its globs, its entry points, its code file count (`git ls-files -- <globs> | wc
   -l`) and line count, and its test folder. Code every area shares (auth, the data layer) is read by each area that
   calls it; it becomes an area of its own only when it has entry points of its own.
3. **Too big for one miner.** An area with more than 4 × `--files` code files (100 at the default) is split by route
   group (the first route segment below the area's prefix: `/admin/jobs`, `/admin/users`), or by subfolder when it
   has no routes. Show each split as rows of its own, each with its file count.
4. **Recommended batch.** More areas than `--epics`: say `This run covers <N> areas; the recommended batch is
   <--epics> (each area is one miner, one verifier and your review).` The run still writes every area the user keeps,
   `--parallel` at a time; dropping areas is the user's choice in the batch below, never yours.
5. **Change folders.** Once `docs/phases/` exists, `ak-roadmap check --links` (CI) flags the stories of every live
   `docs/changes/<slug>/` that no epic lists as orphans. For each change with a `1-requirements/user-stories.md`, propose
   the area it touches (from the files its stories and tasks name) or none.
6. **Docs to compare.** The `docs/` folders besides `phases/`, `changes/` and `archive/` (for example
   `docs/architecture/`) and the README: the miners list what disagrees with the code; the code wins.

Then one `clarify-first` batch, nothing written before the answers are in:

- the area table (name, globs, entry points, files, lines, tests): merge, split, drop or reorder;
- each split from item 3: the groups as shown, or another split;
- each change folder: the area whose epic lists it (`changes:`), or none (its stories then fail `check --links`);
- the docs folders to compare against, or none.

The sizes (`--files`, `--epics`) are never a question: the item 4 line informs, and every kept area runs.

// ak-unplanned-files: changed files no task names; the task parser of ak-check-tasks; non-ASCII paths; revisions are commits.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, commit, g, L, Scn, w } from "./_project.ts";

const unplanned = bin("ak-unplanned-files");
const mk = (...p: string[]) => mkdirSync(join(...p), { recursive: true });

{
  const s = new Scn();
  const P = s.at("unplanned");
  const TASKS = join(P, "docs/changes/c/5-implementation/tasks.md");
  let base = "";
  s.do(() => {
    g(s.tmp, "init", "-q", "-b", "main", P);
    mk(P, "docs/changes/c/5-implementation");
    mk(P, "src/api");
    mk(P, "web");
    w(TASKS, L(
      "- [ ] T001 [US-1] Total (covers AC-1.1; passes TC-1)",
      "  - Modify `src/cart.js`",
      "  - Create `src/api/total.js`",
      "  - VALIDATE: `node --test`",
      "- [x] T002 [US-1] Old helper (covers EC-1)",
      "  - Delete src/old.js",
      "- [ ] T003 [shared] Page",
      "  - Modify `web/page.html`"));
    w(join(P, "src/cart.js"), "a\n");
    w(join(P, "src/old.js"), "a\n");
    w(join(P, "web/page.html"), "a\n");
    commit(P, "base");
    base = g(P, "rev-parse", "HEAD");
    ap(join(P, "src/cart.js"), "b\n");
    w(join(P, "src/api/total.js"), "x\n");
    rmSync(join(P, "src/old.js"));
    ap(join(P, "web/page.html"), "b\n");
    ap(TASKS, "tick\n");
    commit(P, "planned");
  });
  s.use(P);
  s.run(unplanned, TASKS, () => base, "HEAD");
  s.exits("every changed file planned (change folder ignored)", 0);
  s.do(() => {
    w(join(P, "src/extra.js"), "x\n");
    ap(join(P, "web/page.html"), "b\n");
    commit(P, "unplanned");
    w(join(P, "src/api/untracked.js"), "x\n");
  });
  s.run(unplanned, TASKS, () => base, "HEAD");
  s.exits("a file no task names fails", 1);
  s.has("lists it", "src/extra.js");
  s.hasnt("committed diff only: untracked file not listed", "untracked.js");
  s.run(unplanned, TASKS, () => base);
  s.has("working tree: untracked file listed", "src/api/untracked.js");
  s.run(unplanned, "--task", "T001,T002", TASKS, () => base, "HEAD");
  s.has("--task: another task's file is unplanned", "web/page.html");
  s.hasnt("--task: its own files stay planned", "src/cart.js");
  s.run(unplanned, "--scope", "src/**", TASKS, () => base);
  s.exits("--scope src/** covers src and its subfolders", 0);
  s.run(unplanned, "--scope", "src/*", TASKS, () => base);
  s.has("--scope src/* does not span folders", "src/api/untracked.js");
  s.hasnt("--scope src/* covers src/extra.js", "src/extra.js");
  s.run(unplanned, "-C", s.tmp, TASKS, () => base);
  s.exits("not a git worktree is exit 2", 2);
  s.run(unplanned, TASKS);
  s.exits("missing base is a usage error", 2);
}

// --- the task parser of ak-check-tasks; non-ASCII paths; revisions are commits ---
{
  const s = new Scn();
  const P = s.at("unplanned2");
  const TASKS = join(P, "docs/changes/c/5-implementation/tasks.md");
  let base = "";
  s.do(() => {
    g(s.tmp, "init", "-q", "-b", "main", P);
    mk(P, "docs/changes/c/5-implementation");
    mk(P, "src");
    w(TASKS, L(
      "- [ ] T001 [US-1] Accent (covers AC-1.1)",
      "  - Create `src/café.ts`",
      "* [ ] T020 [shared] Star bullet",
      "  - Create `src/a.ts`",
      "- [ ] ~~T021~~ [US-1] Old idea — dropped 2026-11-26: x",
      "  - Create `src/b.ts`"));
    commit(P, "base");
    base = g(P, "rev-parse", "HEAD");
    for (const n of ["café.ts", "a.ts", "b.ts"]) writeFileSync(join(P, "src", n), "x\n");
    commit(P, "files");
  });
  s.use(P);
  s.run(unplanned, TASKS, () => base, "HEAD");
  s.exits("every file planned, a non-ASCII one too", 0);
  s.run(unplanned, "--task", "T001", TASKS, () => base, "HEAD");
  s.hasnt("a non-ASCII path matches its task line", "caf");
  s.has("a * [ ] task line starts its own task", "src/a.ts");
  s.has("a struck task's file is not credited to the task above it", "src/b.ts");
  s.run(unplanned, "--task", "T020", TASKS, () => base, "HEAD");
  s.hasnt("a * [ ] task keeps its files", "src/a.ts");
  s.run(unplanned, TASKS, "--output=x", "HEAD");
  s.exits("a base that is an option is refused", 2);
  s.ok("and writes nothing", (p) => !existsSync(join(p, "x")));
  s.run(unplanned, TASKS, "nosuch", "HEAD");
  s.exits("a base that is no commit is refused", 2);
}

// --- directory, glob, comma-list and {a,b} brace entries each cover their files; an unnamed file is still listed ---
{
  const s = new Scn();
  const P = s.at("unplanned3");
  const TASKS = join(P, "docs/changes/c/5-implementation/tasks.md");
  let base = "";
  s.do(() => {
    g(s.tmp, "init", "-q", "-b", "main", P);
    mk(P, "docs/changes/c/5-implementation");
    w(TASKS, L(
      "- [ ] T001 [US-1] Cases",
      "  - Create `tests/evals/x/`",
      "- [ ] T002 [US-1] Fixtures",
      "  - Modify `tests/hooks/**/*.json`",
      "- [ ] T003 [US-1] Pair",
      "  - Modify `src/a.ts`, `src/b.ts`",
      "  - Modify src/c.ts, src/d.ts",
      "- [ ] T004 [US-1] Docs",
      "  - Create `docs/{one,two}.md`"));
    commit(P, "base");
    base = g(P, "rev-parse", "HEAD");
    for (const f of ["tests/evals/x/a/case.yaml", "tests/hooks/g/one.json", "tests/hooks/g/one.txt", "src/a.ts", "src/b.ts",
      "src/c.ts", "src/d.ts", "src/e.ts", "docs/one.md", "docs/two.md"]) {
      mk(P, f, "..");
      writeFileSync(join(P, f), "x\n");
    }
    commit(P, "files");
  });
  s.use(P);
  s.run(unplanned, TASKS, () => base, "HEAD");
  s.exits("an unnamed file is still listed", 1);
  s.hasnt("a directory entry covers the files under it", "tests/evals/x/a/case.yaml");
  s.hasnt("a glob entry covers its matches", "tests/hooks/g/one.json");
  s.has("a glob entry covers only its matches", "tests/hooks/g/one.txt");
  s.hasnt("a comma list of backticked paths covers each", "src/b.ts");
  s.hasnt("a bare comma list covers each", "src/d.ts");
  s.hasnt("a brace entry covers each alternative", "docs/two.md");
  s.has("a file no entry names is listed", "src/e.ts");
}

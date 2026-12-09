// ak-check-tasks: the plan and change-folder gate.
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, g, Scn, w } from "./_project.ts";

const checkTasks = bin("ak-check-tasks");
const mk = (...p: string[]) => mkdirSync(join(...p), { recursive: true });

const s = new Scn();
const P = s.at("tasks");
const C = join(P, "docs/changes/c");
const cfgPath = join(P, ".agent-kit/config.json");
const rmCfg = () => s.do(() => rmSync(join(P, ".agent-kit"), { recursive: true, force: true }));
s.do(() => {
  g(s.tmp, "init", "-q", "-b", "main", P);
  for (const d of ["1-requirements", "5-implementation", "6-verification"]) mk(C, d);
  mk(P, ".agent-kit");
  w(join(C, ".change.yaml"), "branch: feat/c\n");
  w(join(C, "1-requirements/user-stories.md"), `## US-1: Cart total (P1)

- **AC-1.1**: Given a cart, When it has items, Then it shows the total
- **AC-1.2**: Given an empty cart, When it is shown, Then it reads 0
`);
  w(join(C, "1-requirements/edge-cases.md"), `# Edge cases

## Data State

- **EC-1**: an item without a price — **Stories**: US-1

## Permission & Role

- none: every role sees the same total

## Misuse & Repeat

## i18n

- none: <reason>
`);
  w(join(C, "6-verification/test-cases.md"), `### TC-1: Total
- **Acceptance Criteria Covered**: AC-1.1, AC-1.2, EC-1
`);
  w(join(C, "5-implementation/tasks.md"), `# Tasks: Cart

## Progress

<!-- One line per step: \`- <step> · <result> · <sha>\`. [sha] T0NN -->

- baseline gate run · passed · 0123abc

## Phase 1: Setup

- [ ] T001 [P] [shared] Total helper (covers AC-1.1; passes TC-1)
  - Modify \`src/cart.js\`
  - VALIDATE: \`node --test\`
- [ ] T002 [US-1] Add the main menu entry, merged with the nav (covers AC-1.2)
  - Create \`src/menu.js\`
- [ ] T003 [US-1] Verify TC-1: the total shows

## Phase 2: Story

- [ ] T004 [P] [US-1] Price check (covers EC-1)
  - Modify \`src/cart.js\`
`);
  w(cfgPath, '{"protectedBranches": ["main"], "guardrails": {"protectedConfigs": ["eslint.config.*", ".github/workflows/*.yml"]}}\n');
});
s.use(P);
s.run(checkTasks, `${C}/1-requirements/..`);
s.hasnt("a [P] file shared across phases is not a finding", "shared  ");
s.hasnt("a Verify task needs no file line", "T003");
s.hasnt("a protected branch name inside other words is no push", "protect ");
s.hasnt("the Progress comment is skipped", "fill    [sha]");
s.has("an empty edge-case group", "empty   Misuse & Repeat  docs/changes/c/1-requirements/edge-cases.md:11");
s.has("- none: without a reason", 'empty   i18n  docs/changes/c/1-requirements/edge-cases.md:15  "- none:" without its reason');
s.hasnt("- none: <reason> accepted", "Permission & Role");
s.exits("findings exit 1", 1);
s.do(() => w(join(C, "1-requirements/edge-cases.md"), `## Data State

- **EC-1**: an item without a price — **Stories**: US-1
`));
s.run(checkTasks, C);
s.exits("a clean change folder", 0);
s.has("says so", "check-tasks: no finding in docs/changes/c/");
s.do(() => {
  ap(join(C, "1-requirements/user-stories.md"), `- **AC-1.3**: Given a coupon, When it applies, Then the total drops
- **AC-1.3**: Given a coupon twice, When it applies, Then it counts once
- ~~**AC-1.4**: Given a gift card, When it applies, Then the total drops~~ — dropped 2026-11-26: x
`);
  ap(join(C, "5-implementation/tasks.md"), `- [ ] T005 [P] [US-1] Second price check
  - Modify \`src/cart.js\`
- [ ] T006 [shared] Lint rule (covers AC-9.9)
  - Modify \`eslint.config.js\`
- [ ] T007 [US-1] Wire the cart
- [ ] T008 [US-1] Stub the total for now
  - Create \`src/total.js\`
- [ ] T009 [shared] Release: bump the plugin version
  - Modify \`plugins/x/.claude-plugin/plugin.json\`
  - VALIDATE: \`HOOK_CAREFUL=off git commit --no-verify -m x\`
- [ ] T010 [shared] Commit the fix on \`main\`
  - Modify \`src/fix.js\`
- [ ] T011 [US-1] [description with file path] after T0NN
  - Modify \`[path]\`
  - VALIDATE: TBD
- [ ] T012 [US-1] Task list page (covers AC-1.1)
  - Create src/todo/list.vue
  - Modify \`tests/stubs/cart.js\`
- [ ] T013 [shared] Quick fix
  - Modify \`src/q.js\`
  - VALIDATE: \`git commit -n -m x\`
- [ ] T014 [shared] Hooks path
  - Modify \`src/h.js\`
  - VALIDATE: \`git -c core.hooksPath=/dev/null commit -m x\`
- [ ] T015 [shared] Bump the lodash version to 4.17.21
  - Modify \`package.json\`
- [ ] T016 [shared] Descriptions only (no \`version\` field changes): the manifest and the catalog say merge
  - Modify \`plugins/x/.claude-plugin/plugin.json\`
  - Modify \`.claude-plugin/marketplace.json\`
`);
});
s.run(checkTasks, C);
s.exits("must fail: a bad plan", 1);
s.has("AC without a TC (ak-roadmap GAP)", "gap     c:AC-1.3");
s.has("id defined twice", "dup     c:AC-1.3");
s.has("id cited by a task but never defined", "unknown c:T006  docs/changes/c/5-implementation/tasks.md:24  covers c:AC-9.9: no such id");
s.has("[P] tasks of one phase share a file", "shared  T005  docs/changes/c/5-implementation/tasks.md:23  [P] task shares src/cart.js with [P] task T004");
s.has("protected config by basename glob", "protect T006  docs/changes/c/5-implementation/tasks.md:25  eslint.config.js is a protected config (eslint.config.*)");
s.has("a task with no file line", "nofile  T007  docs/changes/c/5-implementation/tasks.md:26");
s.has("for now / stub", "vague   T008  docs/changes/c/5-implementation/tasks.md:27");
s.has("plugin.json edit", "version T009  docs/changes/c/5-implementation/tasks.md:30  edits plugins/x/.claude-plugin/plugin.json");
s.has("hook bypass words", "bypass  T009  docs/changes/c/5-implementation/tasks.md:31");
s.has("a protected branch", "protect T010  docs/changes/c/5-implementation/tasks.md:32  commits, pushes or merges on the protected branch main");
s.has("template placeholder", "fill    [description with file path]  docs/changes/c/5-implementation/tasks.md:34");
s.has("TBD", "fill    TBD  docs/changes/c/5-implementation/tasks.md:36");
s.has("template id", "fill    T0NN  docs/changes/c/5-implementation/tasks.md:34  template id left");
s.hasnt("open work is not a finding here", "open    ");
s.has("an AC no task covers", "uncovered c:AC-1.3  docs/changes/c/1-requirements/user-stories.md:5  no task covers it");
s.hasnt("a dropped AC needs no task", "c:AC-1.4");
s.hasnt("a todo or stubs path is not vague", "vague   T012");
s.has("commit -n skips the hooks", "bypass  T013  docs/changes/c/5-implementation/tasks.md:42");
s.has("core.hooksPath turns the hooks off", "bypass  T014  docs/changes/c/5-implementation/tasks.md:45");
s.hasnt("a dependency bump is no plugin version edit", "T015");
s.hasnt("a description-only manifest edit is no version edit", "T016");
s.has("summary line", "check-tasks: 19 finding(s) in docs/changes/c/:");
rmCfg();
s.run(checkTasks, C);
s.hasnt("no config: no protected rules", "protect ");
s.has("no config: the other rules still run", "nofile  T007");
// protectedBranches globs: * matches / too; a glob needs its slash; an exact name beside a glob still works
const G = join(P, "x/glob");
s.do(() => {
  mk(G, "5-implementation");
  mk(P, ".agent-kit");
  w(join(G, "5-implementation/tasks.md"), `# Tasks

## Phase 1

- [ ] T001 Ship the fix
  - Modify \`src/a.js\`
  - VALIDATE: push to \`release/1.2/rc\`
- [ ] T002 Notes
  - Modify \`src/b.js\`
  - VALIDATE: push to release-notes
- [ ] T003 Mainline
  - Modify \`src/c.js\`
  - VALIDATE: commit on main
`);
  w(cfgPath, '{"protectedBranches": ["release/*", "main"]}\n');
});
s.run(checkTasks, G);
s.has("a push onto a glob-matched branch", "protect T001  x/glob/5-implementation/tasks.md:7  commits, pushes or merges on a protected branch (release/*)");
s.hasnt("release/* needs the slash", "protect T002");
s.has("an exact entry beside a glob", "protect T003  x/glob/5-implementation/tasks.md:13  commits, pushes or merges on the protected branch main");
s.do(() => { rmSync(join(P, ".agent-kit"), { recursive: true, force: true }); rmSync(G, { recursive: true, force: true }); });
s.run(checkTasks, s.at("nosuch"));
s.exits("a missing folder is a usage error", 2);
// [P] scope is the ## phase, across its ### subsections; config.local.json merges over config.json as ak_config does
const S = join(P, "x/s4");
s.do(() => {
  mk(S, "5-implementation");
  mk(P, ".agent-kit");
  w(join(S, "5-implementation/tasks.md"), `# Tasks

## Phase 3: User Story 1

### A

- [ ] T010 [P] [US-1] Cart total
  - Modify \`src/cart.js\`

### B

- [ ] T011 [P] [US-1] Cart tax
  - Modify \`src/cart.js\`
  - Modify \`yarn.lock\`
`);
  w(cfgPath, '{"guardrails": {"protectedConfigs": ["*.lock"]}}\n');
});
s.run(checkTasks, S);
s.exits("[P] tasks in two ### subsections of one phase", 1);
s.has("they share a file", "shared  T011  x/s4/5-implementation/tasks.md:13  [P] task shares src/cart.js with [P] task T010");
s.has("a committed protectedConfigs glob", "protect T011");
s.do(() => w(join(P, ".agent-kit/config.local.json"), '{"guardrails": {"protectedConfigs": []}}\n'));
s.run(checkTasks, S);
s.hasnt("config.local.json's empty protectedConfigs wins, as ak-guard reads it", "protect ");
rmCfg();
// an epic's root requirements.md is scanned for template text
const E = join(P, "x/ep");
s.do(() => { mk(E); w(join(E, "requirements.md"), "# Epic\n\nProblem: TBD\nDepends on: [EP-n, … | none]\n"); });
s.run(checkTasks, E);
s.exits("an epic requirements.md with template text", 1);
s.has("its TBD", "fill    TBD  x/ep/requirements.md:3");
s.has("its template id", "fill    EP-n  x/ep/requirements.md:4");

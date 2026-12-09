// ak-roadmap, ak-resolve-change-dir, ak-archive and ak-create-feature-branch on one project, edited step by step:
// status, check, find/trace, next-id, the resolver, the archive gates, moves and dates, show.
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, commit, fmArchived, fullyStaged, g, hasLine, rd, Scn, sed, TODAY, w } from "./_project.ts";

const s = new Scn();
const P = s.newproj("p");
const f = (rel: string) => join(P, rel);
const roadmap = bin("ak-roadmap"), archive = bin("ak-archive"), resolver = bin("ak-resolve-change-dir"), cfb = bin("ak-create-feature-branch");
const cfg = (json: string) => s.do(() => { mkdirSync(f(".agent-kit"), { recursive: true }); w(f(".agent-kit/config.json"), json + "\n"); });
let x = "", y = "", z = "", b = "";

// --- ak-roadmap status: the status list per folder (merges, the archive; status.test.ts has the rest) ---
s.run(roadmap, "status");
s.exits("status", 0);
s.has("status: phase with its status", "phase1-mvp [active]");
s.has("status: no merge recorded: the stored word (planning with stories: In Refinement)", "  EP-1 cart: In Refinement, 2 stories");
s.has("status: change listed under its epic", "    CR-1-cart-rounding: In Refinement, 1 story");
s.has("status: change without an epic", "  wishlist: In Refinement, 1 story");
s.hasnt("status: no note on folders without a merge: each shows its status", "record neither merged:");
s.hasnt("status: no config, development falls back to origin/HEAD (main)", "branch main not found");
// rounding (x) is released to main; cart (y) is on develop only; a merged: commit not in develop
s.do(() => {
  x = g(P, "commit-tree", "-p", "main", "-m", "rounding", "main^{tree}");
  y = g(P, "commit-tree", "-p", x, "-m", "cart", "main^{tree}");
  g(P, "merge", "-q", "--ff-only", x);
  g(P, "push", "-q", "origin", "main", `${y}:refs/heads/develop`);
});
cfg('{"branchStrategy": {"development": "develop", "production": "main"}}');
s.do(() => {
  ap(f("docs/changes/CR-1-cart-rounding/.change.yaml"), `merged: ${x}\n`);
  ap(f("docs/phases/phase1-mvp/cart/.change.yaml"), `merged: "${y}"  # squash commit\n`);
  ap(f("docs/changes/wishlist/.change.yaml"), "merged: 0123456\n");
});
s.run(roadmap, "status");
s.has("status: merged into development, not released, is Done", "  EP-1 cart: Done, 2 stories");
s.has("status: merge in production is Released", "    CR-1-cart-rounding: Released, 1 story");
s.has("status: an epic not started", "  EP-2 account: In Refinement, 2 stories");
s.has("status: merged: commit not in development is no merge, said", "  wishlist: In Refinement (merged: 0123456 is not in develop), 1 story");
s.hasnt("status: no count of folders without a merge", "record neither merged:");
s.hasnt("status: both branches found", "not found");
// built vs shipped without a merged: line: pr: <n> finds the squash commit "<subject> (#n)" on develop, offline
s.do(() => {
  z = g(P, "commit-tree", "-p", y, "-m", "feat: x (#12)", "main^{tree}");
  g(P, "push", "-q", "origin", `${z}:refs/heads/develop`);
  w(f("docs/phases/phase1-mvp/account/.change.yaml"), "branch: feat/account\npr: 12\n");
  w(f("docs/phases/phase1-mvp/loose/.change.yaml"), 'pr: "13"  # opened, not merged\n');
});
s.run(roadmap, "status");
s.has("status: pr: <n> finds its squash commit on develop", "  EP-2 account: Done, 2 stories");
s.has("status: pr: <n> with no squash commit is Code Review, said", "  phase1-mvp/loose: Code Review (pr: 13 has no commit ending (#13) in develop; a merged: <sha> line resolves it)");
s.hasnt("status: a pr: line counts as recorded", "record neither merged:");
s.do(() => { g(P, "merge", "-q", "--ff-only", z); g(P, "push", "-q", "origin", "main"); });
s.run(roadmap, "status");
s.has("status: pr: squash commit in production is Released", "  EP-2 account: Released, 2 stories");
s.has("status: merged: still wins and works", "  EP-1 cart: Released, 2 stories");
cfg('{"branchStrategy": {"development": "nosuch", "production": "release"}}');
s.run(roadmap, "status");
s.has("status: missing production branch is said", "note: production branch release not found (no origin/release or release); nothing counts Released");
s.has("status: missing development branch is said", "note: development branch nosuch not found");
s.has("status: without either branch a merge does not count", () => `    CR-1-cart-rounding: In Refinement (merged: ${x} is not in nosuch), 1 story`);
cfg('{"branchStrategy": {"development": "develop", "production": "release"}}');
s.run(roadmap, "status");
s.has("status: without a production branch a merge counts Done", "    CR-1-cart-rounding: Done, 1 story");
s.do(() => {
  g(P, "checkout", "-q", "--", ".");
  for (const r of [".agent-kit", "docs/phases/phase1-mvp/account/.change.yaml", "docs/phases/phase1-mvp/loose/.change.yaml"]) rmSync(f(r), { recursive: true, force: true });
});

// --- ak-roadmap check: one finding per rule ---
s.run(roadmap, "check");
s.exits("check with findings", 1);
s.has("HR without epic", "orphan  HR-4  docs/phases/phase1-mvp/loose/requirements.md:3");
s.has("epic folder without EP id", "orphan  phase1-mvp/loose  docs/phases/phase1-mvp/loose/");
s.has("story without epic when phases are used", "orphan  wishlist:US-1  docs/changes/wishlist/1-requirements/user-stories.md:1  story without an epic");
s.has("task without [US-n]/[shared]", "orphan  EP-2:T001");
s.has("TC without an AC", "orphan  EP-2:TC-1");
s.has("AC without a TC is a GAP", "gap     EP-2:AC-1.1");
s.has("EC without a TC is a GAP", "gap     EP-2:EC-1");
s.has("duplicate HR id", "dup     HR-1  docs/phases/phase1-mvp/account/requirements.md:7");
s.has("TC cites an unknown AC", "unknown EP-2:TC-2  docs/phases/phase1-mvp/account/6-verification/test-cases.md:5  tests EP-2:AC-7.1");
s.has("EC names an unknown story", "unknown EP-2:EC-1");
s.has("task passes an unknown TC", "unknown EP-2:T003");
s.has("open task", "open    EP-2:T002");
s.has("story without a task is open", "open    wishlist:US-1");
s.hasnt("AC-0.x covered by a TC", "EP-1:AC-0.1");
s.hasnt("legacy [US2] tag reads as [US-2]", "EP-1:T003");
s.hasnt("TC reaches its story through its AC", "orphan  EP-1:TC");
s.run(roadmap, "check", "--links");
s.exits("check --links with structural findings", 1);
s.has("--links: orphan", "orphan  HR-4");
s.has("--links: dup", "dup     HR-1");
s.has("--links: unknown", "unknown EP-2:TC-2");
s.hasnt("--links: a GAP is not structural", "gap     ");
s.hasnt("--links: open work is not structural", "open    ");
s.has("--links summary", "check --links: ");
s.run(roadmap, "check", "--links", "CR-1-cart-rounding");
s.exits("check --links of a clean change", 0);
s.has("--links clean", "check --links: no structural finding in docs/changes/CR-1-cart-rounding/");
s.run(roadmap, "check", "CR-1-cart-rounding");
s.exits("check of a clean change", 0);
s.has("clean change reports nothing open", "check: nothing open in docs/changes/CR-1-cart-rounding/");
s.run(roadmap, "check", "nosuch");
s.exits("check of an unknown scope", 2);

// duplicate story id inside a change; an epic listing a change that does not exist
s.do(() => {
  ap(f("docs/changes/wishlist/1-requirements/user-stories.md"), "\n## US-1: Again (P3)\n");
  sed(f("docs/phases/phase1-mvp/cart/requirements.md"), /^changes: \[CR-1-cart-rounding\]/, "changes: [CR-1-cart-rounding, CR-9-gone]");
});
s.run(roadmap, "check");
s.has("duplicate story id in a change", "dup     wishlist:US-1");
s.has("epic lists an unknown change", "unknown EP-1  docs/phases/phase1-mvp/cart/requirements.md:3  lists CR-9-gone");
s.do(() => g(P, "checkout", "-q", "--", "."));

// --- ak-roadmap find / trace ---
s.run(roadmap, "find", "EP-1");
s.has("find epic", "EP-1\tdocs/phases/phase1-mvp/cart/");
s.run(roadmap, "find", "phase1-mvp/cart");
s.has("find <phase>/<epic>", "EP-1\tdocs/phases/phase1-mvp/cart/");
s.run(roadmap, "find", "CR-1");
s.has("find CR-n", "CR-1-cart-rounding\tdocs/changes/CR-1-cart-rounding/");
s.run(roadmap, "find", "HR-2");
s.has("find a dropped HR (template form: text struck, id not)", "HR-2\tdocs/phases/phase1-mvp/cart/requirements.md:8");
s.run(roadmap, "trace", "HR-2");
s.has("trace a dropped HR up to its epic", "  EP-1  docs/phases/phase1-mvp/cart/");
s.run(roadmap, "find", "US-1");
s.holds("find bare id lists every match", () => s.out.split("\n").filter((l) => l.includes(":US-1\t")).length === 4);
s.run(roadmap, "find", "EP-99");
s.exits("find unknown id", 1);
s.run(roadmap, "trace", "EP-1:TC-2");
s.has("trace up: AC", "  EP-1:AC-2.1  docs/phases/phase1-mvp/cart/1-requirements/user-stories.md:12");
s.has("trace up: story", "  EP-1:US-2  ");
s.has("trace up: epic", "  EP-1  docs/phases/phase1-mvp/cart/");
s.has("trace up: phase", "  phase1-mvp  docs/phases/phase1-mvp/");
s.has("trace down: task", "  EP-1:T003  ");

// --- ak-roadmap next-id: local and remote branches, worktrees ---
s.run(roadmap, "next-id", "HR");
s.has("next-id HR from the working tree", "HR-5");
s.run(roadmap, "next-id", "CR");
s.has("next-id CR from folder names", "CR-2");
s.do(() => {
  g(P, "checkout", "-q", "-b", "other");
  mkdirSync(f("docs/phases/phase2"), { recursive: true });
  w(f("docs/phases/phase2/phase.md"), "- **HR-9**: later\n");
  commit(P, "hr9");
  g(P, "checkout", "-q", "main");
});
s.run(roadmap, "next-id", "HR");
s.has("next-id HR sees another local branch", "HR-10");
const wt = s.at("p-wt");
s.do(() => {
  g(P, "worktree", "add", "-q", "-b", "wt", wt, "main");
  mkdirSync(join(wt, "docs/phases/phase3"), { recursive: true });
  w(join(wt, "docs/phases/phase3/phase.md"), "- **HR-12**: uncommitted\n");
});
s.run(roadmap, "next-id", "HR");
s.has("next-id HR sees uncommitted work in a worktree", "HR-13");
s.do(() => {
  g(P, "checkout", "-q", "-b", "feat/CR-5-x");
  g(P, "push", "-q", "origin", "feat/CR-5-x");
  g(P, "checkout", "-q", "main");
  g(P, "branch", "-q", "-D", "feat/CR-5-x");
  g(P, "checkout", "-q", "-b", "remote-only");
  sed(f("docs/phases/phase1-mvp/account/requirements.md"), /id: EP-2/, "id: EP-7");
  g(P, "commit", "-qam", "ep7");
  g(P, "push", "-q", "origin", "remote-only");
  g(P, "checkout", "-q", "main");
  g(P, "branch", "-q", "-D", "remote-only");
});
s.run(roadmap, "next-id", "EP");
s.has("next-id EP sees a remote-only branch", "EP-8");
s.run(roadmap, "next-id", "CR");
s.has("next-id CR sees a branch name", "CR-6");
s.run(roadmap, "next-id", "US");
s.exits("next-id of a change-scoped kind", 2);
s.do(() => g(P, "worktree", "remove", "--force", wt));

// --- ak-resolve-change-dir ---
s.do(() => g(P, "checkout", "-q", "-b", "feat/cart"));
s.run(resolver);
s.has("resolves an epic folder from its .change.yaml branch", `"CHANGE_DIR":"${P}/docs/phases/phase1-mvp/cart"`);
const bx = f(".claude/worktrees/baux-x");
s.do(() => {
  g(P, "checkout", "-q", "main");
  g(P, "worktree", "add", "-q", "-b", "feat/x", ".claude/worktrees/baux-x", "main");
  // the worktree inherits the fixture's change folders (wishlist, CR-1, the cart epic): merged work, not its own
  mkdirSync(join(bx, "docs/changes/x"), { recursive: true });
  mkdirSync(join(bx, "docs/changes/archive/old"), { recursive: true });
  w(join(bx, "docs/changes/x/.change.yaml"), "branch: feat/x\n");
});
s.run(resolver);
s.exits("fallback skips folders without .change.yaml and folders of other branches", 0);
s.has("fallback resolves the worktree's own change folder", `"CHANGE_DIR":"${bx}/docs/changes/x"`);
s.has("resolver: no config, the development branch is origin/HEAD", '"DEV_BRANCH":"main"');
s.has("resolver: the worktrees root", `"WORKTREES_ROOT":"${P}/.claude/worktrees"`);
s.do(() => { rmSync(f(".claude"), { recursive: true, force: true }); g(P, "worktree", "prune"); });

// --- ak-archive: gates, moves, dates ---
s.run(archive, "change", "wishlist");
s.exits("archive refused while open", 1);
s.has("refusal: one header per item", "blocked  change  wishlist  docs/changes/wishlist/");
s.has("refusal: a link problem, kind id path message", "  orphan    wishlist:US-1  docs/changes/wishlist/1-requirements/user-stories.md:1  story without an epic");
s.has("refusal: never merged", "  unmerged  wishlist  docs/changes/wishlist/.change.yaml  not merged: no merged: <commit> or pr: <n> in .change.yaml");
s.ok("nothing moved on refusal", (p) => existsSync(join(p, "docs/changes/wishlist")) && !existsSync(join(p, "docs/archive")));
// one argument (/spec.archive): a folder path (relative to the cwd or absolute, trailing / optional) or an id
for (const a of ["docs/changes/wishlist", `${P}/docs/changes/wishlist/`, "wishlist"]) {
  s.run(archive, a);
  s.has(`path or id '${a.startsWith(`${P}/`) ? a.slice(P.length + 1) : a}' resolves to change wishlist (same gate)`, "blocked  change  wishlist");
}
// plan (/spec.archive with no argument): every item bottom-up, ready or blocked with its findings
s.run(archive, "plan");
s.exits("plan with anything blocked", 1);
s.has("plan: a change", "blocked  change  CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/");
s.has("plan: an epic waits for its blocked change", "  child     CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/  change blocked (above)");
s.has("plan: a phase waits for its blocked epics", "  child     phase1-mvp/cart  docs/phases/phase1-mvp/cart/  epic blocked (above)");
s.has("plan: an epic's open work", "  open      EP-2:T002  docs/phases/phase1-mvp/account/5-implementation/tasks.md:2  task not done");
s.has("plan: summary", "plan: 0 ready, 6 blocked, 0 skipped (source: code)");
s.holds("plan: changes, then epics, then phases", () => {
  const kinds: string[] = [];
  for (const l of s.out.split("\n")) {
    const m = /^(?:ready|blocked) +([a-z]+)/.exec(l);
    if (m && kinds[kinds.length - 1] !== m[1]) kinds.push(m[1]!);
  }
  return kinds.join(" ") === "change epic phase";
});
s.do(() => {
  g(P, "rm", "-rq", "docs/phases/phase1-mvp/account", "docs/phases/phase1-mvp/loose", "docs/changes/wishlist");
  g(P, "commit", "-qm", "drop open work");
});
s.run(archive, "epic", "phase1-mvp/cart");
s.exits("epic refused while a change it lists is live", 1);
s.has("names the live change", "  child     CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/  change not archived yet");
s.has("epic work (its own .change.yaml) is refused while unmerged", "  unmerged  phase1-mvp/cart  docs/phases/phase1-mvp/cart/.change.yaml  not merged");
s.ok("epic not moved", (p) => existsSync(join(p, "docs/phases/phase1-mvp/cart")));
for (const a of ["EP-1", "docs/phases/phase1-mvp/cart/", "phase1-mvp/cart"]) {
  s.run(archive, a);
  s.has(`path or id '${a}' resolves to epic phase1-mvp/cart`, "blocked  epic  phase1-mvp/cart  docs/phases/phase1-mvp/cart/");
}
s.runIn(f("docs/phases"), archive, "phase1-mvp/cart");
s.has("a path is relative to the cwd", "blocked  epic  phase1-mvp/cart");
s.run(archive, "docs/phases/phase1-mvp");
s.has("a phase path resolves to the phase", "blocked  phase  phase1-mvp  docs/phases/phase1-mvp/");
s.run(archive, "docs/phases/phase1-mvp/cart/1-requirements");
s.exits("a folder inside a change is refused", 1);
s.has("names what it takes", "not a change, epic or phase folder");
s.run(archive, "nosuch");
s.exits("an unknown id is refused", 1);
s.has("says nothing matched", "no nosuch under docs/");
// delivery gate: every task ticked is not enough; the change must be merged (Done or Released; no release needed)
s.run(archive, "change", "CR-1-cart-rounding");
s.exits("an all-ticked change that was never merged is refused", 1);
s.has("names it unmerged", "  unmerged  CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/.change.yaml  not merged: no merged: <commit> or pr: <n> in .change.yaml");
s.ok("unmerged change not moved", (p) => existsSync(join(p, "docs/changes/CR-1-cart-rounding")) && !existsSync(join(p, "docs/archive")));
s.do(() => {
  b = g(P, "commit-tree", "-p", "HEAD", "-m", "feat: rounding (#7)", "HEAD^{tree}");
  g(P, "merge", "-q", "--ff-only", b);
  g(P, "push", "-q", "origin", `${b}:refs/heads/develop`);
  ap(f("docs/changes/CR-1-cart-rounding/.change.yaml"), `merged: ${b}\npr: 7\n`);
  ap(f("docs/phases/phase1-mvp/cart/.change.yaml"), `merged: ${b}\n`);
  commit(P, "record the merge");
});
cfg('{"branchStrategy": {"development": "develop", "production": "main"}}');
s.run(roadmap, "status", "--tsv");
s.has("the change is Done: in develop, not in main", "change\tCR-1-cart-rounding\tdone\t7");
s.run(archive, "plan", "EP-1");
s.exits("plan of an epic whose change is built, not shipped", 0);
s.has("plan: a built change is ready (no release needed)", "ready    change  CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/");
s.do(() => { g(P, "push", "-q", "origin", "main"); rmSync(f(".agent-kit"), { recursive: true, force: true }); });
s.run(archive, "plan", "EP-1");
s.exits("plan of an epic whose change shipped", 0);
s.has("plan: the shipped change is ready", "ready    change  CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/");
s.has("plan: its epic is ready after it", "ready    epic  phase1-mvp/cart  docs/phases/phase1-mvp/cart/");
s.has("plan: an epic scope lists no phase", "plan: 2 ready, 0 blocked");
s.run(archive, `${P}/docs/changes/CR-1-cart-rounding`);
s.exits("change archived", 0);
s.ok("change moved under docs/archive/changes/", (p) => existsSync(join(p, "docs/archive/changes/CR-1-cart-rounding/.change.yaml")) && !existsSync(join(p, "docs/changes/CR-1-cart-rounding")));
s.ok("archive .ignore written", (p) => existsSync(join(p, "docs/archive/.ignore")));
s.holds("archive date in .change.yaml", () => hasLine(f("docs/archive/changes/CR-1-cart-rounding/.change.yaml"), `archived: ${TODAY}`));
s.holds("archive is fully staged", () => fullyStaged(P));
s.do(() => { commit(P, "archive CR-1"); g(P, "push", "-q", "origin", "main"); });
for (const a of ["CR-1", "docs/archive/changes/CR-1-cart-rounding"]) {
  s.run(archive, a);
  s.has(`'${a}' is already archived`, "already archived: docs/archive/changes/CR-1-cart-rounding/");
}

s.do(() => {
  mkdirSync(f("docs/changes/dupe"), { recursive: true });
  mkdirSync(f("docs/archive/changes/dupe"), { recursive: true });
  const y = `branch: feat/dupe\nmerged: ${b}\n`;
  w(f("docs/changes/dupe/.change.yaml"), y);
  w(f("docs/archive/changes/dupe/.change.yaml"), y);
  commit(P, "dupe");
});
s.run(archive, "change", "dupe");
s.exits("archive refused when the destination exists", 1);
s.has("names the destination", "docs/archive/changes/dupe already exists");
s.ok("source kept", (p) => existsSync(join(p, "docs/changes/dupe/.change.yaml")));
s.do(() => ap(f("docs/changes/dupe/.change.yaml"), "status: changed\n"));
s.run(archive, "change", "dupe");
s.has("archive refused with uncommitted changes", "uncommitted changes");
s.do(() => {
  g(P, "checkout", "-q", "--", ".");
  g(P, "rm", "-rq", "docs/changes/dupe", "docs/archive/changes/dupe");
  g(P, "commit", "-qm", "undupe");
});
// a folder name with a space stays one name: refused by name, never read as the change "my"
s.do(() => {
  mkdirSync(f("docs/changes/my change"), { recursive: true });
  w(f("docs/changes/my change/.change.yaml"), "branch: feat/x\n");
  commit(P, "spaced");
});
for (const a of ["docs/changes/my change", "plan docs/changes/my change"]) {
  if (a.startsWith("plan ")) s.run(archive, "plan", a.slice(5));
  else s.run(archive, a);
  s.hasnt(`'${a}': a name with a space is not split`, "docs/changes/my is not a folder");
}
s.run(archive, "docs/changes/my change");
s.has("a name with a space is refused by name", "bad name 'my change'");
s.do(() => { g(P, "rm", "-rq", "docs/changes/my change"); g(P, "commit", "-qm", "unspaced"); });
// an empty phase.md still gets its archived: date (front matter added)
s.do(() => { mkdirSync(f("docs/phases/p-empty"), { recursive: true }); w(f("docs/phases/p-empty/phase.md"), ""); commit(P, "empty phase"); });
s.run(archive, "phase", "p-empty");
s.exits("an empty phase is archived", 0);
s.holds("archive date added to an empty phase.md", () => hasLine(f("docs/archive/phases/p-empty/phase.md"), `archived: ${TODAY}`));
s.do(() => { g(P, "rm", "-rqf", "docs/archive/phases/p-empty"); g(P, "commit", "-qm", "unempty"); });

s.run(archive, "phase", "phase1-mvp");
s.exits("phase refused while an epic is live", 1);
s.has("names the live epic", "  child     phase1-mvp/cart  docs/phases/phase1-mvp/cart/  epic not archived yet");
s.run(archive, "epic", "phase1-mvp/cart");
s.exits("epic archived after its changes", 0);
s.ok("epic moved under its phase name", (p) => existsSync(join(p, "docs/archive/phases/phase1-mvp/cart/requirements.md")) && !existsSync(join(p, "docs/phases/phase1-mvp/cart")));
s.holds("archive date in the epic front matter", () => fmArchived(f("docs/archive/phases/phase1-mvp/cart/requirements.md")) === `archived: ${TODAY}`);
s.do(() => commit(P, "archive EP-1"));

s.do(() => { ap(f("docs/phases/phase1-mvp/phase.md"), "- [ ] Launch\n"); commit(P, "exit criterion"); });
s.run(archive, "phase", "phase1-mvp");
s.exits("phase refused with an unticked exit criterion", 1);
s.has("open exit criterion", "exit criterion not ticked");
s.do(() => { sed(f("docs/phases/phase1-mvp/phase.md"), /^- \[ \] Launch/, "- [x] Launch"); commit(P, "tick"); });
s.run(archive, "phase", "phase1-mvp");
s.exits("phase archived after its epics", 0);
s.ok("phase.md moved next to the archived epic", (p) => existsSync(join(p, "docs/archive/phases/phase1-mvp/phase.md")) && existsSync(join(p, "docs/archive/phases/phase1-mvp/cart")) && !existsSync(join(p, "docs/phases/phase1-mvp")));
s.holds("archive date in phase.md", () => rd(f("docs/archive/phases/phase1-mvp/phase.md")).split("\n").some((l) => l.startsWith(`archived: ${TODAY}`)));
s.do(() => commit(P, "archive phase1-mvp"));
s.run(roadmap, "status");
s.has("status: archived phase", "phase1-mvp [archived]");
s.has("status: archived epic", "  EP-1 cart: Archived, 2 stories");
s.has("status: archived change under its epic", "    CR-1-cart-rounding: Archived, 1 story");
s.run(roadmap, "find", "EP-1");
s.has("find reports the archived path", "EP-1\tdocs/archive/phases/phase1-mvp/cart/");

// --- ak-archive show ---
s.run(archive, "show", "EP-1");
s.has("show folder: file list", "  1-requirements/user-stories.md");
s.has("show folder: main document", "- **HR-1**: A shopper adds a product and sees the total.");
s.run(archive, "show", "EP-1", "1-requirements/user-stories.md");
s.has("show one file", "## US-1: Add a product (P1)");
s.run(archive, "show", "EP-1", "../../../../.git/config");
s.exits("show refuses a path outside the folder", 1);
s.run(archive, "show", "HR-2");
s.has("show a dropped HR with its reason and trigger", "- **HR-2**: ~~A shopper removes a product.~~ — dropped 2026-11-20: no pilot shop asked for it · back when: a pilot shop asks");
s.run(archive, "show", "EP-1:US-2");
s.has("show a story block", "- **AC-2.1**: Given a cart item");
s.hasnt("story block stops at its end", "US-1");
s.do(() => { mkdirSync(f("docs/changes/live"), { recursive: true }); w(f("docs/changes/live/.change.yaml"), "branch: feat/live\n"); });
s.run(archive, "show", "live");
s.has("show refuses live work", "live is not archived; it lives at docs/changes/live/");
s.run(resolver, `${P}/docs/archive/changes/CR-1-cart-rounding`);
s.exits("resolver refuses an archived folder", 1);

// --- ak-create-feature-branch ---
s.run(cfb, "--short-name", "archive", "x");
s.has("reserved name refused", "reserved name");
s.run(cfb, "--short-name", "CR-1-cart-rounding", "x");
s.has("archived slug counts as taken", "docs/archive/changes/CR-1-cart-rounding exists");
s.run(cfb, "--plan", "phase2");
s.exits("plan mode", 0);
s.has("plan branch", '"BRANCH":"plan/phase2"');
s.ok("plan worktree without a change folder", (p) => existsSync(join(p, ".claude/worktrees/plan-phase2")) && !existsSync(join(p, ".claude/worktrees/plan-phase2/docs/changes/phase2")));
s.run(cfb, "--short-name", "cr-2-tax", "tax");
s.has("CR prefix keeps its case", '"BRANCH":"feat/CR-2-tax"');

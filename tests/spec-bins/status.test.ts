// ak-roadmap status (the status list: stored words old and new, approved, progress lines, the PR, merges, an epic
// built on its branch) and ak-roadmap ready [--json] (selected, dependencies Done, not taken, not blocked).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, commit, g, L, Scn, w } from "./_project.ts";

const roadmap = bin("ak-roadmap");
const mk = (...p: string[]) => mkdirSync(join(...p), { recursive: true });
// change(P, slug, yaml): a change folder with one story and its .change.yaml
const change = (P: string, slug: string, yaml: string) => {
  mk(P, "docs/changes", slug, "1-requirements");
  w(join(P, "docs/changes", slug, "1-requirements/user-stories.md"), "## US-1: x (P1)\n\n- **AC-1.1**: Given a, When b, Then c\n");
  w(join(P, "docs/changes", slug, ".change.yaml"), yaml);
};
// approve(P, dir): the owner's approved: <commit> line for the folder as committed now
const approve = (P: string, dir: string) => {
  const a = g(P, "rev-parse", "HEAD");
  ap(join(P, dir, ".change.yaml"), `approved: ${a}\n`);
  commit(P, `approve ${dir}`);
};
const progress = (P: string, slug: string, ...lines: string[]) => {
  mk(P, "docs/changes", slug, "5-implementation");
  const sha = g(P, "rev-parse", "HEAD");
  w(join(P, "docs/changes", slug, "5-implementation/tasks.md"), L("## Progress", "", ...lines.map((l) => `- ${l} · ${sha}`), "", "## Phase 1"));
};

// --- status: the old words read onto the new list, the new words as written ---
{
  const s = new Scn();
  const P = s.newproj("words");
  s.do(() => {
    const words: [string, string][] = [
      ["o-specified", "specified"], ["o-aligned", "aligned"], ["o-progress", "in-progress"], ["o-built", "built"], ["o-shipped", "shipped"],
      ["n-backlog", "backlog"], ["n-refining", "in-refinement"], ["n-refined", "refined"], ["n-wont", "wont-do"], ["n-blocked", "blocked"],
    ];
    for (const [slug, word] of words) change(P, slug, `branch: feat/${slug}\nstatus: ${word}\n`);
    mk(P, "docs/changes/o-planning-aligned/4-alignment");
    w(join(P, "docs/changes/o-planning-aligned/.change.yaml"), "status: planning\n");
    w(join(P, "docs/changes/o-planning-aligned/4-alignment/alignment.md"), "# Alignment\n");
    mk(P, "docs/changes/o-none");
    w(join(P, "docs/changes/o-none/.change.yaml"), "branch: feat/o-none\n");
    commit(P, "folders");
  });
  s.run(roadmap, "status");
  s.exits("status", 0);
  s.has("old planning with stories: inferred In Refinement", "  wishlist: In Refinement, 1 story");
  s.has("old planning with alignment.md: inferred Refined", "  o-planning-aligned: Refined, 0 stories");
  s.has("no status key and no files: Backlog", "  o-none: Backlog, 0 stories");
  s.has("old specified reads In Refinement", "  o-specified: In Refinement, 1 story");
  s.has("old aligned reads Refined", "  o-aligned: Refined, 1 story");
  s.has("old in-progress reads In Progress", "  o-progress: In Progress, 1 story");
  s.has("old built (PR opened) reads Code Review", "  o-built: Code Review, 1 story");
  s.has("old shipped reads Released", "  o-shipped: Released, 1 story");
  s.has("new backlog is read from the files too: stories written", "  n-backlog: In Refinement, 1 story");
  s.has("new in-refinement", "  n-refining: In Refinement, 1 story");
  s.has("new refined", "  n-refined: Refined, 1 story");
  s.has("wont-do", "  n-wont: Won't Do, 1 story");
  s.has("blocked shows what it was", "  n-blocked: Blocked (was In Refinement), 1 story");
  s.run(roadmap, "status", "--tsv");
  s.has("--tsv: the stored word of the list, same columns", "change\to-built\tcode-review\t");
  s.has("--tsv: blocked", "change\tn-blocked\tblocked\t");
}

// --- status: approved, the build stages from the Progress lines and the PR, merges ---
{
  const s = new Scn();
  const P = s.newproj("stages");
  const f = (r: string) => join(P, r);
  s.do(() => {
    change(P, "sel", "branch: feat/sel\nstatus: refined\n");
    change(P, "stale", "branch: feat/stale\nstatus: refined\n");
    change(P, "nocommit", "branch: feat/nocommit\nstatus: refined\napproved: 0123456789abcdef0123456789abcdef01234567\n");
    commit(P, "folders");
    approve(P, "docs/changes/sel");
    approve(P, "docs/changes/stale");
    ap(f("docs/changes/stale/1-requirements/user-stories.md"), "- **AC-1.2**: Given d, When e, Then f\n");
    ap(f("docs/changes/sel/.change.yaml"), "depends: CR-9\n"); // .change.yaml is no spec file: approval holds
    commit(P, "edit after approval");
  });
  s.run(roadmap, "status");
  s.has("approved and no spec file changed since: Selected for Development", "  sel: Selected for Development, 1 story");
  s.has("a spec file changed after approved: back to its stored status, said why", "  stale: Refined (approval stale: docs/changes/stale/1-requirements/user-stories.md changed after ");
  s.has("approved: not a commit: said", "  nocommit: Refined (approved: 0123456 is not a commit), 1 story");
  s.do(() => {
    for (const slug of ["claimed", "draft", "reviewed", "qa", "qa-done", "qa-failed", "refixed", "stuck"]) change(P, slug, `branch: feat/${slug}\nstatus: in-progress\n`);
    commit(P, "claims");
    ap(f("docs/changes/draft/.change.yaml"), "pr: 31\n");
    progress(P, "reviewed", "code review · started", "review · approve");
    ap(f("docs/changes/reviewed/.change.yaml"), "pr: 32\n");
    progress(P, "qa", "code review · started", "review · approve", "aqa · started");
    progress(P, "qa-done", "code review · started", "review · approve", "aqa · started", "aqa · passed");
    progress(P, "qa-failed", "code review · started", "review · approve", "aqa · started", "aqa · failed: AC-1.1", "build fullstack-developer · done");
    ap(f("docs/changes/qa-failed/.change.yaml"), "pr: 33\n");
    progress(P, "refixed", "review · approve", "aqa · failed: AC-1.1", "code review · started");
    w(f("docs/changes/stuck/.change.yaml"), "branch: feat/stuck\nstatus: blocked\nblocked_reason: retry-cap\nbaseline: abc\npr: 34\n");
    commit(P, "stages");
  });
  s.run(roadmap, "status");
  s.has("claimed, no PR: In Progress", "  claimed: In Progress, 1 story");
  s.has("draft PR open: Code Review", "  draft: Code Review (pr: 31 has no commit ending (#31) in main; a merged: <sha> line resolves it), 1 story");
  s.has("exit review done: Ready for AQA", "  reviewed: Ready for AQA (pr: 32");
  s.has("agent QA started: AQA In Progress", "  qa: AQA In Progress, 1 story");
  s.has("agent QA passed: AQA Done", "  qa-done: AQA Done, 1 story");
  s.has("agent QA failed: back to In Progress with the criteria", "  qa-failed: In Progress (agent QA failed: AC-1.1; pr: 33");
  s.has("a new code review round after the fix", "  refixed: Code Review, 1 story");
  s.has("blocked during the build", "  stuck: Blocked (was Code Review; pr: 34");
  s.do(() => {
    // develop: ... (#32) -> (#31); main: ... (#32)
    const r = g(P, "commit-tree", "-p", "HEAD", "-m", "feat: reviewed (#32)", "HEAD^{tree}");
    const d = g(P, "commit-tree", "-p", r, "-m", "feat: draft (#31)", "HEAD^{tree}");
    g(P, "merge", "-q", "--ff-only", r);
    g(P, "push", "-q", "origin", "main", `${d}:refs/heads/develop`);
    mk(f(".agent-kit"));
    w(f(".agent-kit/config.json"), '{"git": {"branches": {"development": "develop", "production": "main"}}}\n');
    ap(f("docs/changes/stuck/.change.yaml"), `merged: ${d}\n`);
  });
  s.run(roadmap, "status");
  s.has("merged into the development branch: Done", "  draft: Done, 1 story");
  s.has("merged into the production branch: Released", "  reviewed: Released, 1 story");
  s.has("a merge wins over blocked", "  stuck: Done, 1 story");
  s.run(roadmap, "status", "--tsv");
  s.has("--tsv: done", "change\tdraft\tdone\t31");
  s.has("--tsv: released", "change\treviewed\treleased\t32");
}

// --- status: an epic being built on its own branch, a claim on the branch of a folder this tree has ---
{
  const s = new Scn();
  const P = s.newproj("epic");
  const cfb = bin("ak-create-feature-branch");
  s.run(cfb, "--epic", "phase1-mvp/account");
  s.exits("epic work started in its worktree", 0);
  s.run(roadmap, "status");
  s.has("an epic whose .change.yaml is only on its branch: read there (backlog with stories reads In Refinement)", "  EP-2 account: In Refinement (branch feat/account), 2 stories");
  s.do(() => {
    const Y = join(P, ".claude/worktrees/baux-account/docs/phases/phase1-mvp/account/.change.yaml");
    w(Y, "branch: feat/account\nstatus: in-progress\n");
  });
  s.run(roadmap, "status");
  s.has("an epic being built (uncommitted in its worktree)", "  EP-2 account: In Progress (branch feat/account)");
  s.do(() => {
    g(P, "branch", "-q", "feat/cart", "main");
    g(P, "switch", "-q", "feat/cart");
    w(join(P, "docs/phases/phase1-mvp/cart/.change.yaml"), "branch: feat/cart\nstatus: in-progress\n");
    commit(P, "claim cart");
    g(P, "push", "-q", "origin", "feat/cart");
    g(P, "switch", "-q", "main");
    g(P, "branch", "-q", "-D", "feat/cart");
  });
  s.run(roadmap, "status");
  s.has("a claim pushed on the branch of a folder this tree has wins", "  EP-1 cart: In Progress (branch origin/feat/cart)");
}

// --- ready: selected, dependencies Done, not taken, not blocked; branch-only folders too ---
{
  const s = new Scn();
  const P = s.newproj("ready");
  const f = (r: string) => join(P, r);
  s.do(() => {
    change(P, "CR-2-base", "branch: feat/CR-2-base\ndescription: \"the base\"\nstatus: in-progress\npr: 21\n");
    change(P, "CR-3-next", "branch: feat/CR-3-next\ndescription: \"needs the base\"\nstatus: refined\ndepends: CR-2\n");
    change(P, "CR-4-free", "branch: feat/CR-4-free\ndescription: \"free \\\"one\\\"\"\nstatus: refined\n");
    change(P, "CR-5-taken", "branch: feat/CR-5-taken\nstatus: in-progress\n");
    change(P, "CR-6-stuck", "branch: feat/CR-6-stuck\nstatus: blocked\nblocked_reason: unclear-intent\n");
    change(P, "CR-7-stale", "branch: feat/CR-7-stale\nstatus: refined\n");
    w(f("docs/phases/phase1-mvp/account/.change.yaml"), "branch: feat/account\nstatus: refined\n");
    ap(f("docs/phases/phase1-mvp/account/requirements.md"), "\nDepends on: EP-1\n");
    commit(P, "folders");
    for (const d of ["CR-3-next", "CR-4-free", "CR-5-taken", "CR-6-stuck", "CR-7-stale"]) approve(P, `docs/changes/${d}`);
    approve(P, "docs/phases/phase1-mvp/account");
    ap(f("docs/changes/CR-7-stale/1-requirements/user-stories.md"), "- **AC-1.2**: Given d, When e, Then f\n");
    commit(P, "edit after approval");
    // a change folder only on a pushed branch, approved there
    g(P, "switch", "-q", "-c", "feat/CR-8-remote");
    change(P, "CR-8-remote", "branch: feat/CR-8-remote\nstatus: refined\n");
    commit(P, "remote folder");
    approve(P, "docs/changes/CR-8-remote");
    g(P, "push", "-q", "origin", "feat/CR-8-remote");
    g(P, "switch", "-q", "main");
    g(P, "branch", "-q", "-D", "feat/CR-8-remote");
  });
  s.run(roadmap, "ready", "--json");
  s.exits("ready --json", 0);
  s.has("a selected piece is ready, with its fields", () =>
    `{"id":"CR-4-free","dir":"docs/changes/CR-4-free","branch":"feat/CR-4-free","title":"free \\"one\\"","approved":"${g(P, "rev-parse", "HEAD~6")}"}`);
  s.has("a folder only on a pushed branch counts", '"id":"CR-8-remote","dir":"docs/changes/CR-8-remote","branch":"feat/CR-8-remote"');
  s.hasnt("not ready: its dependency is not Done", "CR-3-next");
  s.hasnt("not ready: taken", "CR-5-taken");
  s.hasnt("not ready: blocked", "CR-6-stuck");
  s.hasnt("not ready: a spec file changed after approved", "CR-7-stale");
  s.hasnt("not ready: an epic whose Depends on: epic is not Done", "EP-2");
  s.run(roadmap, "ready");
  s.exits("ready", 0);
  s.has("ready: one line per ready piece", "ready  CR-4-free  docs/changes/CR-4-free/  feat/CR-4-free");
  s.has("ready: an approved piece that waits names its dependency", "waits  CR-3-next  docs/changes/CR-3-next/  depends on CR-2-base (Code Review");
  s.has("ready: an epic waits on its Depends on: line", "waits  EP-2  docs/phases/phase1-mvp/account/  depends on EP-1 (In Refinement)");
  s.has("ready: taken", "waits  CR-5-taken  docs/changes/CR-5-taken/  taken (In Progress)");
  s.has("ready: blocked", "waits  CR-6-stuck  docs/changes/CR-6-stuck/  Blocked (was Selected for Development)");
  s.has("ready: stale approval", "waits  CR-7-stale  docs/changes/CR-7-stale/  approval stale: docs/changes/CR-7-stale/1-requirements/user-stories.md changed after");
  s.do(() => {
    const m = g(P, "commit-tree", "-p", "HEAD", "-m", "feat: base (#21)", "HEAD^{tree}");
    g(P, "merge", "-q", "--ff-only", m);
    g(P, "push", "-q", "origin", "main");
  });
  s.run(roadmap, "ready", "--json");
  s.has("a dependency merged: the piece becomes ready", '"id":"CR-3-next"');
  s.do(() => {
    g(P, "switch", "-q", "-c", "feat/CR-4-free");
    w(f("docs/changes/CR-4-free/.change.yaml"), "branch: feat/CR-4-free\nstatus: in-progress\n");
    commit(P, "claim");
    g(P, "push", "-q", "origin", "feat/CR-4-free");
    g(P, "switch", "-q", "main");
    g(P, "branch", "-q", "-D", "feat/CR-4-free");
  });
  s.run(roadmap, "ready", "--json");
  s.hasnt("a claim pushed on its branch takes the piece", "CR-4-free");
}

// --- ready: nothing ready is [] and exit 0 ---
{
  const s = new Scn();
  s.newproj("none");
  s.run(roadmap, "ready", "--json");
  s.exits("nothing ready", 0);
  s.has("an empty array", "[]");
  s.run(roadmap, "ready");
  s.exits("nothing ready, text", 0);
  s.has("says so", "ready: nothing is ready");
}

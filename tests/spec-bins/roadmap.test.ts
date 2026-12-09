// ak-roadmap (with ak-check-tasks, ak-archive and ak-create-feature-branch where they read the same folders): a repository
// without docs, struck-out closed items, GitLab merge requests, a phase 0 written from code.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, commit, delLines, g, gIn, L, rd, Scn, sed, w } from "./_project.ts";

const roadmap = bin("ak-roadmap"), archive = bin("ak-archive"), checkTasks = bin("ak-check-tasks");
const mk = (...p: string[]) => mkdirSync(join(...p), { recursive: true });

// --- no docs at all: nothing to check; changes only: no epic rules ---
{
  const s = new Scn();
  const P = s.at("empty");
  s.do(() => g(s.tmp, "init", "-q", "-b", "main", P));
  s.use(P);
  s.run(roadmap, "check");
  s.exits("no docs folders", 0);
  s.has("says nothing to check", "nothing to check");
  s.do(() => {
    mk(P, "docs/changes/w/1-requirements");
    w(join(P, "docs/changes/w/.change.yaml"), "branch: feat/w\n");
    w(join(P, "docs/changes/w/1-requirements/user-stories.md"), "## US-1: x\n");
  });
  s.run(roadmap, "check");
  s.hasnt("no docs/phases: no story-without-epic rule", "story without an epic");
  s.has("no docs/phases: other rules still run", "story has no task");
  s.exits("open work fails the full check", 1);
  s.run(roadmap, "check", "--links");
  s.exits("open work alone passes check --links", 0);
}

// --- closed items: a struck line with "dropped" or "moved to" is closed, not open work or a GAP ---
{
  const s = new Scn();
  const P = s.newproj("struck");
  const S = join(P, "docs/changes/strike");
  s.do(() => { g(P, "rm", "-rq", "docs"); g(P, "commit", "-qm", "empty docs"); });
  s.do(() => {
    for (const d of ["1-requirements", "5-implementation", "6-verification"]) mk(S, d);
    w(join(S, ".change.yaml"), "branch: feat/strike\n");
    w(join(S, "1-requirements/user-stories.md"), L(
      "## US-1: See the total (P1)",
      "",
      "- **AC-1.1**: Given two items, When the cart opens, Then the total is their sum",
      "- **AC-1.2**: ~~Given a coupon, When it applies, Then the total drops~~ — moved to CR-3-coupons 2026-11-26",
      "",
      "## US-2: ~~Remove a product~~ (P2) — dropped 2026-11-26: no pilot shop asked · back when: a shop asks",
      "",
      "- **AC-2.1**: Given a cart item, When it is removed, Then the cart is empty"));
    w(join(S, "1-requirements/edge-cases.md"), L(
      "## Data State",
      "",
      "- **EC-1**: ~~An empty cart totals 0~~ — dropped 2026-11-26: covered by AC-1.1 · back when: never — **Stories**: US-1",
      "- **EC-2**: A cart of 100 items still totals — **Stories**: US-1"));
    w(join(S, "5-implementation/tasks.md"), L(
      "- [x] T001 [US-1] Sum the prices (passes TC-1)",
      "- [ ] T002 [US-1] ~~Show the coupon line~~ — moved to CR-3-coupons 2026-11-26",
      "- [ ] ~~T003 [US-1] Polish the header~~ dropped: not needed",
      "- [ ] T004 [US-1] Handle 100 items"));
    w(join(S, "6-verification/test-cases.md"), "### TC-1: Sums\n- **Acceptance Criteria Covered**: AC-1.1\n");
    commit(P, "struck items");
  });
  s.run(roadmap, "check", "docs/changes/strike");
  s.hasnt("a task moved to a CR is closed", "strike:T002");
  s.hasnt("a task struck with its id inside is closed", "strike:T003");
  s.hasnt("a dropped story is closed", "strike:US-2");
  s.hasnt("an AC of a dropped story is closed", "strike:AC-2.1");
  s.hasnt("a struck AC moved to a CR is closed", "strike:AC-1.2");
  s.hasnt("a dropped EC is closed", "strike:EC-1");
  s.has("an open task stays open", "open    strike:T004");
  s.has("an EC not struck is still a GAP", "gap     strike:EC-2");
  s.do(() => ap(join(S, "6-verification/test-cases.md"), "\n## Traceability\n\n| — | US-1 | EC-2 | untestable: no store holds 100 items |\n"));
  s.run(roadmap, "check", "docs/changes/strike");
  s.hasnt("an untestable: EC is no GAP (spec.verify grades it by code)", "gap     strike:EC-2");
  s.do(() => {
    delLines(join(S, "5-implementation/tasks.md"), /T004/, /EC-2/);
    delLines(join(S, "1-requirements/edge-cases.md"), /T004/, /EC-2/);
  });
  s.run(roadmap, "check", "docs/changes/strike");
  s.exits("a folder whose open items are all struck is clean", 0);
  s.run(roadmap, "check", "--links", "docs/changes/strike");
  s.exits("struck items keep their links", 0);
  s.run(archive, "plan", "strike");
  s.hasnt("plan: struck items do not block", "open ");
  s.has("plan: delivery still blocks", "  unmerged  strike");
  s.do(() => {
    mk(P, "docs/phases/p2");
    w(join(P, "docs/phases/p2/phase.md"), "---\nstatus: active\n---\n# Phase\n\n## Exit criteria\n\n- [ ] ~~Launch in Spain~~ — dropped 2026-11-26: no partner · back when: a partner signs\n- [ ] Launch at home\n");
  });
  s.run(roadmap, "check", "p2");
  s.hasnt("a dropped exit criterion is closed", "p2:exit-8");
  s.has("an exit criterion not struck stays open", "p2:exit-9");
}

// --- status, GitLab MRs: pr: !n (the namespace lives in the value), offline ---
{
  const s = new Scn();
  const P = s.newproj("gl");
  const f = (r: string) => join(P, r);
  s.do(() => { mk(P, ".agent-kit"); w(f(".agent-kit/config.json"), '{"branchStrategy": {"development": "develop", "production": "main"}}\n'); });
  s.do(() => {
    const a = g(P, "commit-tree", "-p", "main", "-m", "feat: old github work (#5)", "main^{tree}");
    const b = g(P, "commit-tree", "-p", a, "-m", "feat: gh (#11)", "main^{tree}");
    const sq = g(P, "commit-tree", "-p", b, "-m", "feat: account (!14)", "main^{tree}");
    const fx = g(P, "commit-tree", "-p", sq, "-m", "wip", "main^{tree}");
    const m = gIn(P, "Merge branch 'feat/cart' into 'develop'\n\nfeat: cart\n\nSee merge request grp/sub/proj!15\n", "commit-tree", "-p", sq, "-p", fx, "main^{tree}");
    g(P, "push", "-q", "origin", `${m}:refs/heads/develop`);
    w(f("docs/phases/phase1-mvp/account/.change.yaml"), "pr: !14\n");
    ap(f("docs/phases/phase1-mvp/cart/.change.yaml"), 'pr: "!15"  # the MR\n');
    ap(f("docs/changes/CR-1-cart-rounding/.change.yaml"), "pr: #11\n");
    w(f("docs/phases/phase1-mvp/loose/.change.yaml"), "pr: 14\n");
    ap(f("docs/changes/wishlist/.change.yaml"), "pr: !5\n");
    commit(P, "record the MRs");
  });
  s.run(roadmap, "status");
  s.has("status: pr: !n resolves through a GitLab squash subject ending (!n)", "  EP-2 account: Done, 2 stories");
  s.has("status: pr: \"!n\" resolves through a merge commit body 'See merge request <path>!n'", "  EP-1 cart: Done, 2 stories");
  s.has("status: pr: #n resolves through a GitHub (#n) subject", "    CR-1-cart-rounding: Done, 1 story");
  s.has("status: a bare pr: n is a GitHub PR, never an MR's (!n)", "  phase1-mvp/loose: Code Review (pr: 14 has no commit ending (#14) in develop; a merged: <sha> line resolves it)");
  s.has("status: an open MR !5 is not merged by an old GitHub (#5); the fallback names merged: <sha>", "  wishlist: Code Review (pr: !5 has no commit ending (!5) or saying See merge request <path>!5 in develop; a merged: <sha> line resolves it), 1 story");
  s.run(roadmap, "status", "--tsv");
  s.has("status --tsv: the pr: value as written", "change\twishlist\tcode-review (pr: !5 has no commit ending (!5) or saying See merge request <path>!5 in develop; a merged: <sha> line resolves it)\t!5");
  s.run(archive, "change", "wishlist");
  s.has("archive: pr: !n names the MR", "  unmerged  wishlist  docs/changes/wishlist/.change.yaml  not merged (MR !5): (pr: !5 has no commit");
  s.do(() => { sed(f("docs/changes/wishlist/.change.yaml"), /^pr: !5$/, "pr: 16"); commit(P, "a GitHub PR"); });
  s.run(archive, "change", "wishlist");
  s.has("archive: pr: n names the PR", "not merged (PR #16): (pr: 16 has no commit ending (#16) in develop");
}

// --- status: a change on its feat/* branch or in its worktree, not yet on this tree, is read there ---
{
  const s = new Scn();
  const P = s.newproj("fly");
  const cfb = bin("ak-create-feature-branch");
  s.run(cfb, "--short-name", "CR-9-tip", "x");
  s.exits("a change worktree, its .change.yaml not committed", 0);
  s.do(() => {
    const W = join(P, "side-wt");
    g(P, "worktree", "add", "-q", "-b", "feat/side", W, "main");
    mk(W, "docs/changes/side");
    w(join(W, "docs/changes/side/.change.yaml"), "branch: feat/side\n");
    commit(W, "side");
    g(P, "worktree", "remove", W);
    sed(join(P, "docs/phases/phase1-mvp/cart/requirements.md"), /^changes: \[CR-1-cart-rounding\]/, "changes: [CR-1-cart-rounding, CR-9-tip]");
    // 300 stale feat/* refs: the in-flight scan reads them in a bounded number of git calls, not one per ref
    gIn(P, Array.from({ length: 300 }, (_, i) => `create refs/heads/feat/stale-${i} main\n`).join(""), "update-ref", "--stdin");
    s.env.GIT_TRACE = join(s.tmp, "fly.trace");
  });
  s.run(roadmap, "status");
  s.do(() => { delete s.env.GIT_TRACE; });
  s.holds("status: 300 stale feat/* refs cost a bounded number of git calls", () =>
    rd(join(s.tmp, "fly.trace")).split("\n").filter((l) => l.includes("trace: built-in: git ")).length < 50);
  s.has("status: an epic's change in its worktree is read there", "    CR-9-tip: Backlog (branch feat/CR-9-tip)");
  s.has("status: a change on a feat/* branch only is read there", "  side: Backlog (branch feat/side)");
  s.has("status: a change on this tree keeps its state", "  wishlist: In Refinement, 1 story");
  s.run(roadmap, "status", "--tsv");
  s.hasnt("status --tsv: in-flight changes are not delivery rows", "side");
}

// --- phase 0 written from code (source: code): a record, not a plan ---
{
  const s = new Scn();
  const P = s.newproj("z");
  const Z = join(P, "docs/phases/phase0-current-system");
  s.do(() => {
    mk(Z, "search/1-requirements");
    w(join(Z, "phase.md"), "---\nstatus: closed\nsource: code\nread-at: 0123456789abcdef0123456789abcdef01234567\n---\n# Phase: current system\n");
    w(join(Z, "search/requirements.md"), "---\nid: EP-7\nchanges: []\n---\n# Epic: Search\n\n- **HR-7**: A visitor searches jobs by keyword.\n");
    w(join(Z, "search/1-requirements/user-stories.md"), L(
      "## US-1: Search jobs (P1)",
      "",
      '- **AC-1.1**: Given two open jobs, When a visitor searches "chef", Then only the chef job is listed'));
    w(join(Z, "search/1-requirements/edge-cases.md"), "## Data State\n\n- **EC-1**: An empty keyword lists every open job — **Stories**: US-1\n");
    commit(P, "phase 0");
  });
  s.run(roadmap, "check", "phase0-current-system");
  s.exits("check: a code phase has no open work or GAP", 0);
  s.hasnt("code phase: a story without a task is not open", "open    EP-7:US-1");
  s.hasnt("code phase: an AC without a test case is not a GAP", "gap     EP-7:AC-1.1");
  s.run(roadmap, "check", "phase1-mvp");
  s.has("a planned phase still reports its GAPs", "gap     EP-2:AC-1.1");
  s.run(checkTasks, join(Z, "search"));
  s.exits("check-tasks: a code-phase epic is clean", 0);
  s.run(roadmap, "status");
  s.has("status: a code-phase epic is documented at its read-at sha", "  EP-7 search: documented @ 0123456789ab, 1 story");
  s.has("status: the planned phase is unchanged", "  EP-1 cart: In Refinement, 2 stories");
  s.hasnt("status: a code-phase epic gets no status of the list", "EP-7 search: Backlog");
  s.run(archive, "epic", "phase0-current-system/search");
  s.exits("archive refuses an epic of a code phase", 1);
  s.has("says why", "source: code");
  s.run(archive, "phase", "phase0-current-system");
  s.exits("archive refuses a code phase", 1);
  s.ok("nothing moved", (p) => existsSync(join(p, "docs/phases/phase0-current-system/phase.md")) && !existsSync(join(p, "docs/archive/phases/phase0-current-system")));
  s.run(archive, "plan");
  s.has("plan: a code phase is skipped, never blocked", "skip     phase  phase0-current-system  docs/phases/phase0-current-system/  source: code");
  s.hasnt("plan: nor its epics", "phase0-current-system/search");
  s.do(() => ap(join(Z, "search/1-requirements/edge-cases.md"), "\n- **EC-2**: A keyword of one letter is refused — **Stories**: US-9\n"));
  s.run(roadmap, "check", "--links", "phase0-current-system");
  s.has("code phase: links are still checked", "unknown EP-7:EC-2");
}

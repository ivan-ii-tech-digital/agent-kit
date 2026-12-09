// ak-create-feature-branch --epic, from the development branch, taken names, quoted descriptions, linked local config.
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { linkLocalConfig } from "../../plugins/ak-spec/src/bin/_spec-common.ts";
import { bin, commit, g, hasLine, rd, Scn, w } from "./_project.ts";

const cfb = bin("ak-create-feature-branch"), resolver = bin("ak-resolve-change-dir");
const isLink = (p: string): boolean => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

// --- --epic: epic work gets its branch, worktree and .change.yaml ---
{
  const s = new Scn();
  const P = s.newproj("q");
  const Y = `${P}/.claude/worktrees/baux-account/docs/phases/phase1-mvp/account/.change.yaml`;
  s.run(cfb, "--epic", "docs/phases/phase1-mvp/account/");
  s.exits("epic mode", 0);
  s.has("epic branch named after the epic", '"BRANCH":"feat/account"');
  s.has("epic change folder is the epic folder in the worktree", 'baux-account/docs/phases/phase1-mvp/account"');
  s.holds("epic .change.yaml names the branch, entry status backlog", () => hasLine(Y, "status: backlog"));
  s.holds("epic .change.yaml branch line", () => hasLine(Y, "branch: feat/account"));
  s.run(resolver, `${P}/docs/phases/phase1-mvp/account`);
  s.has("epic path in the primary checkout resolves to its worktree", `"CHANGE_DIR":"${P}/.claude/worktrees/baux-account/docs/phases/phase1-mvp/account"`);
  s.has("and to its branch", '"CHANGE_BRANCH":"feat/account"');
  s.run(cfb, "--epic", "phase1-mvp/cart");
  s.exits("epic with a .change.yaml refused", 1);
  s.has("says its work started", "already has a .change.yaml");
  s.run(cfb, "--epic", "phase1-mvp/nosuch");
  s.exits("unknown epic refused", 1);
  s.has("names the missing requirements.md", "no epic docs/phases/phase1-mvp/nosuch/requirements.md");
  s.has("says an epic on an unmerged plan branch must land first", "merge the plan branch that adds it");
  s.run(cfb, "--epic", "../x");
  s.exits("malformed epic refused", 1);
}

// --- starts from the development branch; a branch taken on origin; a quoted description ---
{
  const s = new Scn();
  const P = s.newproj("dev");
  let d = "";
  const cfg = (json: string) => s.do(() => { mkdirSync(join(P, ".agent-kit"), { recursive: true }); w(join(P, ".agent-kit/config.json"), json + "\n"); });
  s.do(() => {
    d = g(P, "commit-tree", "-p", "main", "-m", "on develop", "main^{tree}");
    g(P, "push", "-q", "origin", `${d}:refs/heads/develop`, "main:refs/heads/feat/taken");
  });
  cfg('{"branchStrategy": {"development": "develop"}}');
  s.run(cfb, "--short-name", "devbase", 'Add a "Save" button\nmerged: 0123456789');
  s.exits("branch from the development branch", 0);
  s.holds("feat/<slug> starts at origin/develop, not at origin/HEAD (main)", () => g(P, "rev-parse", "feat/devbase") === d);
  const Y = `${P}/.claude/worktrees/baux-devbase/docs/changes/devbase/.change.yaml`;
  s.holds("a newline in the description adds no merged: line", () => rd(Y).split("\n").filter((l) => l.startsWith("merged:")).length === 0);
  s.holds("quotes in the description are escaped", () => hasLine(Y, 'description: "Add a \\"Save\\" button merged: 0123456789"'));
  const dir = `${P}/.claude/worktrees/baux-devbase/docs/changes/devbase`;
  s.run(resolver, dir);
  s.has("resolver: DEV_BRANCH from branchStrategy.development", '"DEV_BRANCH":"develop"');
  // the change folder exists only in its baux-* worktree; a user in the primary checkout types the repo-relative path
  s.run(resolver, "docs/changes/devbase/");
  s.exits("resolver: a change path in the primary checkout", 0);
  s.has("resolves to its worktree's copy", `"CHANGE_DIR":"${dir}"`);
  s.run(resolver, "docs/changes/nosuch");
  s.exits("resolver: an unknown change path is still refused", 1);
  cfg('{"protectedBranches": ["release/*", "develop", "main"]}');
  s.run(resolver, dir);
  s.has("resolver: no branchStrategy, origin/HEAD (main) before the first protectedBranches name", '"DEV_BRANCH":"main"');
  s.do(() => g(P, "remote", "set-head", "origin", "-d"));
  s.run(resolver, dir);
  s.has("resolver: no origin/HEAD, DEV_BRANCH skips a protectedBranches glob for the first name", '"DEV_BRANCH":"develop"');
  s.do(() => g(P, "remote", "set-head", "origin", "main"));
  cfg('{"branchStrategy": {"development": "develop"}}');
  s.run(cfb, "--short-name", "taken", "x");
  s.exits("a branch only on origin is taken", 1);
  s.has("says so", "is taken");
}

// --- no origin, or origin without the development branch: the local branch, with a warning ---
{
  const s = new Scn();
  const P = s.newproj("loc");
  let d = "";
  s.do(() => {
    mkdirSync(join(P, ".agent-kit"), { recursive: true });
    w(join(P, ".agent-kit/config.json"), '{"branchStrategy": {"development": "develop"}}\n');
    d = g(P, "commit-tree", "-p", "main", "-m", "local develop", "main^{tree}");
    g(P, "branch", "develop", d);
  });
  s.run(cfb, "--short-name", "nodev", "x");
  s.exits("origin lacks the development branch: local develop", 0);
  s.has("warns it starts from the local branch", "starting from the local develop");
  s.holds("feat/<slug> starts at the local develop", () => g(P, "rev-parse", "feat/nodev") === d);
  s.do(() => g(P, "remote", "set-url", "origin", join(P, "unreachable.git")));
  s.run(cfb, "--short-name", "offline", "x");
  s.exits("origin unreachable (offline, auth): refused, no local fallback", 1);
  s.has("names the failed fetch", "git fetch origin develop failed");
  s.do(() => g(P, "remote", "remove", "origin"));
  s.run(cfb, "--plan", "noorigin");
  s.exits("no origin: plan mode from the local branch", 0);
  s.has("warns there too", "starting from the local develop");
  s.holds("plan/<slug> starts at the local develop", () => g(P, "rev-parse", "plan/noorigin") === d);
  s.do(() => { w(join(P, ".agent-kit/config.json"), '{"branchStrategy": {"development": "nosuch"}}\n'); });
  s.run(cfb, "--short-name", "nobase", "x");
  s.exits("no development branch anywhere: refused", 1);
  s.has("says it is neither on origin nor local", "no local nosuch");
}

// --- ignored local config is linked into the new worktree, never overwritten ---
{
  const s = new Scn();
  const P = s.newproj("lnk");
  let W = `${P}/.claude/worktrees/baux-lnk`;
  s.do(() => {
    w(join(P, ".gitignore"), ".claude/settings.local.json\n.agent-kit/config.local.json\n");
    commit(P, "ignore");
    g(P, "push", "-q", "origin", "main");
    mkdirSync(join(P, ".claude"), { recursive: true });
    mkdirSync(join(P, ".agent-kit"), { recursive: true });
    w(join(P, ".claude/settings.local.json"), "{}\n");
    w(join(P, ".agent-kit/config.local.json"), "{}\n");
  });
  s.run(cfb, "--short-name", "lnk", "x");
  s.exits("create with local config", 0);
  s.holds("settings.local.json linked to the primary's", () => readlinkSync(join(W, ".claude/settings.local.json")) === `${P}/.claude/settings.local.json`);
  s.holds("config.local.json linked to the primary's", () => readlinkSync(join(W, ".agent-kit/config.local.json")) === `${P}/.agent-kit/config.local.json`);
  s.do(() => {
    w(join(P, ".gitignore"), ".claude/settings.local.json\n");
    g(P, "commit", "-qam", "unignore");
    g(P, "push", "-q", "origin", "main");
  });
  s.run(cfb, "--plan", "lnk2");
  s.exits("plan worktree with local config", 0);
  s.do(() => { W = `${P}/.claude/worktrees/plan-lnk2`; });
  s.holds("plan worktree links its ignored settings", () => isLink(join(W, ".claude/settings.local.json")));
  s.ok("a file the worktree does not ignore is not linked", () => !existsSync(join(W, ".agent-kit/config.local.json")) && !isLink(join(W, ".agent-kit/config.local.json")));
  const mine = () => join(W, ".claude/settings.local.json");
  s.do(() => { rmSync(mine()); w(mine(), "mine\n"); linkLocalConfig(P, W); });
  s.holds("an existing file is not touched", () => hasLine(mine(), "mine"));
  s.holds("nor replaced by a link", () => !isLink(mine()));
}

// Proves ak-fold (ak-git) offline: each case is a lead clone of a bare origin on feat/lead with an agent worktree on
// flow/a taken from it (pushed to origin). Covers a clean fold (merge commit, worktree, local and remote branch gone), a
// dirty lead refused, a conflict (merge aborted, exit 2, the files listed, nothing removed), a branch the merge did not
// bring in (a post-merge hook moves HEAD back: refused, nothing removed), a dirty agent worktree kept with its branch,
// the refusals (no such branch, the lead's own branch, a protected branch) and usage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, gitEnv, kitRoot, run as exec, tempDir } from "../../scripts/lib/harness.ts";

const tmp = tempDir("ak-fold");
const BIN = join(kitRoot(), "plugins/ak-git/bin/ak-fold");
let n = 0;
let L = ""; // the lead's checkout
let A = ""; // the agent's worktree
function fresh(): void {
  const F = join(tmp, `case${++n}`);
  L = join(F, "lead");
  A = join(F, "agent");
  mkdirSync(F);
  git(F, "init", "-q", "--bare", "-b", "main", join(F, "bare.git"));
  git(F, "init", "-q", "-b", "main", L);
  git(L, "remote", "add", "origin", join(F, "bare.git"));
  mkdirSync(join(L, ".agent-kit"));
  writeFileSync(join(L, ".agent-kit/config.json"), '{"git": {"branches": {"development": "develop", "production": "main"}}}\n');
  writeFileSync(join(L, "f.txt"), "one\n");
  git(L, "add", ".");
  git(L, "commit", "-q", "-m", "base");
  git(L, "branch", "develop");
  git(L, "checkout", "-q", "-b", "feat/lead");
  git(L, "worktree", "add", "-q", "-b", "flow/a", A, "feat/lead");
  writeFileSync(join(A, "a.txt"), "agent\n");
  git(A, "add", ".");
  git(A, "commit", "-q", "-m", "agent work");
  git(A, "push", "-q", "-u", "origin", "flow/a");
}
let out = "";
let rc = 0;
function fold(...args: string[]): void {
  const r = exec(BIN, args, { cwd: L, env: gitEnv() });
  out = (r.out + r.err).trim();
  rc = r.code;
}
const has = (ref: string) => exec("git", ["rev-parse", "-q", "--verify", ref], { cwd: L, env: gitEnv() }).code === 0;
const remoteHas = (b: string) => git(L, "ls-remote", "origin", `refs/heads/${b}`) !== "";
const agentSha = () => git(L, "rev-parse", "flow/a");

test("clean fold: merged with a merge commit, worktree and branches removed", () => {
  fresh();
  const sha = agentSha();
  fold("flow/a");
  assert.equal(rc, 0, out);
  assert.ok(out.includes(`folded flow/a ${sha} into feat/lead`), out);
  assert.equal(git(L, "rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 3, "a merge commit (--no-ff)");
  assert.equal(git(L, "merge-base", "--is-ancestor", sha, "HEAD"), "");
  assert.ok(!existsSync(A), "the agent worktree is gone");
  assert.ok(!has("refs/heads/flow/a"), "the local branch is gone");
  assert.ok(!remoteHas("flow/a"), "the remote branch is gone");
  for (const l of [`removed worktree ${A}`, "deleted branch flow/a", "deleted remote branch flow/a"]) assert.ok(out.includes(l), `${l} not in ${out}`);
});

test("a dirty lead worktree is refused, nothing merged", () => {
  fresh();
  const head = git(L, "rev-parse", "HEAD");
  writeFileSync(join(L, "f.txt"), "changed\n");
  fold("flow/a");
  assert.equal(rc, 1, out);
  assert.ok(out.includes("uncommitted changes"), out);
  assert.equal(git(L, "rev-parse", "HEAD"), head);
  assert.ok(existsSync(A) && has("refs/heads/flow/a"));
});

test("conflict: merge aborted, exit 2, the files listed, nothing removed", () => {
  fresh();
  writeFileSync(join(A, "f.txt"), "agent\n");
  git(A, "commit", "-q", "-am", "agent edit");
  writeFileSync(join(L, "f.txt"), "lead\n");
  git(L, "commit", "-q", "-am", "lead edit");
  const head = git(L, "rev-parse", "HEAD");
  fold("flow/a");
  assert.equal(rc, 2, out);
  assert.ok(out.includes("conflict") && out.split("\n").some((l) => l.trim() === "f.txt"), out);
  assert.ok(!has("MERGE_HEAD"), "the merge was aborted");
  assert.equal(git(L, "status", "--porcelain"), "");
  assert.equal(git(L, "rev-parse", "HEAD"), head);
  assert.ok(existsSync(A) && has("refs/heads/flow/a") && remoteHas("flow/a"));
});

test("a branch the merge did not bring in is refused, nothing removed", () => {
  fresh();
  const hooks = join(L, ".git/hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, "post-merge"), "#!/bin/sh\ngit reset -q --hard HEAD~1\n");
  chmodSync(join(hooks, "post-merge"), 0o755);
  fold("flow/a");
  assert.equal(rc, 1, out);
  assert.ok(out.includes("is not in feat/lead"), out);
  assert.ok(existsSync(A) && has("refs/heads/flow/a") && remoteHas("flow/a"));
});

test("a dirty agent worktree is kept with its branch; the fold still lands", () => {
  fresh();
  writeFileSync(join(A, "scratch.txt"), "x");
  fold("flow/a");
  assert.equal(rc, 0, out);
  assert.ok(out.includes(`kept worktree ${A}`), out);
  assert.ok(existsSync(A) && has("refs/heads/flow/a"));
});

test("refused: no such branch, the lead's own branch, a protected branch", () => {
  fresh();
  for (const [b, why] of [["flow/none", "no local branch flow/none"], ["feat/lead", "the lead's own branch"], ["develop", "develop is protected"]]) {
    fold(b);
    assert.equal(rc, 1, out);
    assert.ok(out.includes(why), out);
  }
  assert.ok(has("refs/heads/develop"));
});

test("usage: exit 64", () => {
  fresh();
  fold();
  assert.equal(rc, 64, out);
  fold("flow/a", "extra");
  assert.equal(rc, 64, out);
});

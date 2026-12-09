// ak-branch-guard (ak-git) and its two git hooks (gate ts-unit), on temporary repositories with a local bare remote:
// a protected branch moves only to origin/<branch>, is never deleted and is never pushed to, from every worktree.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitEnv, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const BIN = join(kitRoot(), "plugins/ak-git/bin/ak-branch-guard");
const TPL = join(kitRoot(), "plugins/ak-git/templates/git-hooks");
const HOOKS = ["reference-transaction", "pre-push"];
const tmp = tempDir("ak-branch-guard");
const env = gitEnv();
const g = (cwd, ...a) => run("git", a, { cwd, env });
const ok = (cwd, ...a) => {
  const r = g(cwd, ...a);
  assert.equal(r.code, 0, `git ${a.join(" ")}: ${r.err}`);
  return r.out.trim();
};
const guard = (cwd, ...a) => run("node", [BIN, ...a], { cwd, env });
const commit = (cwd, f, ...flags) => {
  writeFileSync(join(cwd, f), `${f} ${Math.random()}\n`);
  ok(cwd, "add", f);
  return g(cwd, "commit", "-q", "-m", f, ...flags);
};
const CONFIG = { git: { branches: { development: "develop", production: "main", protected: ["release/*"] } } };

let n = 0;
// repo(): a clone of a bare origin holding main, develop and release/1, on develop, the guard installed; type: a root
// package.json with that "type" (Node takes an extension-less file's module type from it)
function repo({ install = true, type } = {}) {
  const d = join(tmp, `r${++n}`);
  const bare = `${d}.git`;
  ok(tmp, "init", "-q", "--bare", "-b", "main", bare);
  ok(tmp, "init", "-q", "-b", "main", d);
  mkdirSync(join(d, ".agent-kit"));
  writeFileSync(join(d, ".agent-kit/config.json"), JSON.stringify(CONFIG));
  if (type) writeFileSync(join(d, "package.json"), JSON.stringify({ type }));
  ok(d, "add", ".");
  ok(d, "commit", "-q", "-m", "init");
  ok(d, "remote", "add", "origin", bare);
  ok(d, "branch", "develop");
  ok(d, "branch", "release/1");
  ok(d, "push", "-q", "origin", "main", "develop", "release/1");
  ok(d, "fetch", "-q", "origin");
  ok(d, "checkout", "-q", "develop");
  if (install) assert.equal(guard(d, "install").code, 0);
  return d;
}
// remoteMoves(d, b): origin/<b> gains a commit made in another clone, fetched into d.
function remoteMoves(d, b, fetch = true) {
  const o = join(tmp, `o${++n}`);
  ok(tmp, "clone", "-q", "-b", b, `${d}.git`, o);
  assert.equal(commit(o, "remote.txt").code, 0);
  ok(o, "push", "-q", "origin", b);
  if (fetch) ok(d, "fetch", "-q", "origin");
}
// decides(d, x, why): on develop, through the git runner x, the guard's own decisions (never a crash): a commit on
// develop refused with its message, a fast-forward to origin/develop passes, a feature push passes, a push to develop
// refused with its message; ends on develop
function decides(d, x, why) {
  const must = (...a) => {
    const r = x(...a);
    assert.equal(r.code, 0, `${why}: git ${a.join(" ")}: ${r.err}`);
    return r.out.trim();
  };
  writeFileSync(join(d, "decides.txt"), `${Math.random()}\n`);
  must("add", "decides.txt");
  const c = x("commit", "-q", "-m", "decides");
  assert.notEqual(c.code, 0, `${why}: a commit on develop is refused`);
  assert.match(c.err, /refused: 'develop' is a protected branch and changes only by pull request/, `${why}: the guard's own message`);
  must("reset", "-q", "--hard");
  remoteMoves(d, "develop");
  const f = x("merge", "-q", "--ff-only", "origin/develop");
  assert.equal(f.code, 0, `${why}: a fast-forward to origin/develop passes: ${f.err}`);
  must("checkout", "-q", "-b", `feat/d${++n}`);
  writeFileSync(join(d, "feature.txt"), `${Math.random()}\n`);
  must("add", "feature.txt");
  must("commit", "-q", "-m", "feature");
  const q = x("push", "-q", "origin", "HEAD");
  assert.equal(q.code, 0, `${why}: a feature push passes: ${q.err}`);
  const p = x("push", "-q", "origin", "HEAD:develop");
  assert.notEqual(p.code, 0, `${why}: a push to develop is refused`);
  assert.match(p.err, /refused: 'develop' is a protected branch and changes only by pull request/, `${why}: the guard's own message`);
  must("checkout", "-q", "develop");
}

// the hooks are extension-less files: Node would take their module type from the project's package.json
for (const type of ["module", "commonjs"]) {
  test(`a project whose package.json says "type": "${type}": the guard decides in the shared hooks folder and in a core.hooksPath folder; status ok`, () => {
    const d = repo({ type });
    assert.equal(guard(d, "status").code, 0);
    decides(d, (...a) => g(d, ...a), `type ${type}, shared folder`);
    const h = repo({ install: false, type });
    writeFileSync(join(h, ".gitignore"), ".hooks/\n");
    ok(h, "add", ".gitignore");
    ok(h, "commit", "-q", "-m", "ignore");
    ok(h, "push", "-q", "origin", "HEAD:refs/heads/develop");
    ok(h, "config", "core.hooksPath", ".hooks");
    assert.equal(guard(h, "install").code, 0);
    const s = guard(h, "status");
    assert.equal(s.code, 0, s.out + s.err);
    decides(h, (...a) => g(h, ...a), `type ${type}, core.hooksPath folder`);
  });
}

test("status: a hook whose Node part cannot start is broken, with its first error line; exit 1", () => {
  const d = repo({ type: "module" });
  // a node first on PATH that fails the way a crashing Node part does
  const bad = join(tmp, `bad-node${++n}`);
  mkdirSync(bad);
  writeFileSync(join(bad, "node"), "#!/bin/sh\necho 'boom: the Node part cannot start' >&2\necho 'second line' >&2\nexit 7\n");
  chmodSync(join(bad, "node"), 0o755);
  const s = run(process.execPath, [BIN, "status"], { cwd: d, env: { ...env, PATH: `${bad}:${env.PATH}` } });
  assert.equal(s.code, 1, s.out);
  assert.equal(s.out, "broken  reference-transaction — boom: the Node part cannot start\nbroken  pre-push — boom: the Node part cannot start\nok  protected list\n");
  assert.equal(guard(d, "status").code, 0, "with a working node it is ok again");
});

test("the hook templates are a POSIX sh front part and Node logic in one file, with the kit's marker", () => {
  for (const h of HOOKS) {
    const t = readFileSync(join(TPL, h), "utf8");
    assert.match(t.split("\n")[0], /^#!\/bin\/sh$/);
    assert.match(t, /agent-kit: ak-branch-guard/);
    // sh -n reads to the end of a file, past the exit, so it gets the sh part only (up to the comment's close)
    const front = t.slice(0, t.indexOf("\n*/\n") + 1);
    assert.match(front, /\nexit \$\?\n$/, "the sh part ends in an exit before the Node part");
    assert.equal(run("sh", ["-n"], { input: front }).code, 0, "sh parses its part");
    assert.equal(run("bash", ["-n"], { input: front }).code, 0, "bash parses its part");
    assert.equal(run("node", ["--check", join(TPL, h)]).code, 0, "node parses it");
  }
});

// noNode: PATH holding git (a link to the real one) and no node
const noNodeDir = join(tmp, "no-node");
mkdirSync(noNodeDir);
const realGit = run("sh", ["-c", "command -v git"], { env }).out.trim();
run("ln", ["-s", realGit, join(noNodeDir, "git")]);
const noNode = { ...env, PATH: noNodeDir };
// countNode: a node first on PATH that records each start, then runs the real one
const countDir = join(tmp, "count-node");
mkdirSync(countDir);
const realNode = process.execPath;
writeFileSync(join(countDir, "node"), `#!/bin/sh\necho "$*" >> "${countDir}/calls"\nexec "${realNode}" "$@"\n`);
chmodSync(join(countDir, "node"), 0o755);
const counted = { ...env, PATH: `${countDir}:${env.PATH}` };
const calls = () => (existsSync(join(countDir, "calls")) ? readFileSync(join(countDir, "calls"), "utf8").split("\n").filter(Boolean).length : 0);

test("without node on PATH: a commit on an unprotected branch, a tag and a feature push pass; a protected branch fails closed, naming the fix", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  const ng = (...a) => run("git", a, { cwd: d, env: noNode });
  writeFileSync(join(d, "a.txt"), "a\n");
  assert.equal(ng("add", "a.txt").code, 0);
  const c = ng("commit", "-q", "-m", "a");
  assert.equal(c.code, 0, c.err);
  assert.equal(ng("tag", "v1").code, 0);
  const p = ng("push", "-q", "origin", "feat/x");
  assert.equal(p.code, 0, p.err);
  ng("checkout", "-q", "develop");
  writeFileSync(join(d, "b.txt"), "b\n");
  ng("add", "b.txt");
  const r = ng("commit", "-q", "-m", "b");
  assert.notEqual(r.code, 0);
  assert.match(r.err, /ak-branch-guard: node is not on PATH, so protected branches cannot be checked/);
  assert.match(r.err, /ak-branch-guard remove/);
  const pp = ng("push", "-q", "origin", "feat/x:develop");
  assert.notEqual(pp.code, 0);
  assert.match(pp.err, /ak-branch-guard: node is not on PATH/);
});

test("a rebase of several commits on an unprotected branch starts node zero times; a protected branch starts it", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  for (let i = 0; i < 5; i++) assert.equal(commit(d, `f${i}.txt`).code, 0);
  ok(d, "checkout", "-q", "main");
  ok(d, "checkout", "-q", "-b", "feat/base");
  assert.equal(commit(d, "base.txt").code, 0);
  ok(d, "checkout", "-q", "feat/x");
  const before = calls();
  const r = run("git", ["rebase", "-q", "feat/base"], { cwd: d, env: counted });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls() - before, 0);
  run("git", ["checkout", "-q", "develop"], { cwd: d, env: counted });
  writeFileSync(join(d, "c.txt"), "c\n");
  ok(d, "add", "c.txt");
  assert.notEqual(run("git", ["commit", "-q", "-m", "c"], { cwd: d, env: counted }).code, 0);
  assert.ok(calls() - before > 0, "the protected branch went through node");
});

test("install: both hooks in the shared hooks folder, executable, and the protected names in git config", () => {
  const d = repo();
  for (const h of HOOKS) {
    const f = join(d, ".git/hooks", h);
    assert.equal(readFileSync(f, "utf8"), readFileSync(join(TPL, h), "utf8"));
    assert.ok(statSync(f).mode & 0o100);
  }
  assert.deepEqual(ok(d, "config", "--get-all", "agentkit.protected").split("\n").sort(), ["develop", "main", "release/*"]);
  const s = guard(d, "status");
  assert.equal(s.code, 0, s.out);
  assert.equal(s.out, "ok  reference-transaction\nok  pre-push\nok  protected list\n");
});

test("a commit, a merge and a --no-verify commit on a protected branch are refused", () => {
  const d = repo();
  const before = ok(d, "rev-parse", "develop");
  const c = commit(d, "a.txt");
  assert.notEqual(c.code, 0);
  assert.match(c.err, /'develop' is a protected branch/);
  assert.notEqual(g(d, "commit", "-q", "--no-verify", "-m", "x").code, 0);
  ok(d, "checkout", "-q", "-b", "feat/x");
  assert.equal(commit(d, "b.txt").code, 0);
  ok(d, "checkout", "-q", "develop");
  assert.notEqual(g(d, "merge", "-q", "--no-ff", "-m", "m", "feat/x").code, 0);
  assert.notEqual(g(d, "merge", "-q", "--ff-only", "feat/x").code, 0);
  assert.equal(ok(d, "rev-parse", "develop"), before);
});

test("a fast-forward to origin/<branch> passes; a pull lands it", () => {
  const d = repo();
  remoteMoves(d, "develop");
  const r = g(d, "merge", "-q", "--ff-only", "origin/develop");
  assert.equal(r.code, 0, r.err);
  assert.equal(ok(d, "rev-parse", "develop"), ok(d, "rev-parse", "origin/develop"));
  remoteMoves(d, "develop", false);
  const p = g(d, "pull", "-q", "--ff-only", "origin", "develop");
  assert.equal(p.code, 0, p.err);
  assert.equal(ok(d, "rev-parse", "develop"), ok(d, "rev-parse", "origin/develop"));
});

test("deleting or force-moving a protected branch is refused", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  assert.equal(commit(d, "b.txt").code, 0);
  const del = g(d, "branch", "-D", "main");
  assert.notEqual(del.code, 0);
  assert.match(del.err, /not deleted/);
  assert.notEqual(g(d, "branch", "-f", "main", "feat/x").code, 0);
  assert.notEqual(g(d, "update-ref", "refs/heads/main", "feat/x").code, 0);
  assert.equal(ok(d, "rev-parse", "main"), ok(d, "rev-parse", "origin/main"));
});

test("a push to a protected branch is refused, also with a refspec or a delete; a feature branch pushes", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  assert.equal(commit(d, "b.txt").code, 0);
  const p = g(d, "push", "-q", "origin", "HEAD:develop");
  assert.notEqual(p.code, 0);
  assert.match(p.err, /'develop' is a protected branch/);
  assert.notEqual(g(d, "push", "-q", "origin", ":main").code, 0);
  assert.notEqual(g(d, "push", "-q", "origin", "HEAD:release/1").code, 0);
  assert.equal(g(d, "push", "-q", "origin", "feat/x").code, 0);
  assert.equal(ok(d, "ls-remote", "origin", "refs/heads/develop").split("\t")[0], ok(d, "rev-parse", "origin/develop"));
});

test("a release/* glob protects release/1", () => {
  const d = repo();
  ok(d, "checkout", "-q", "release/1");
  assert.notEqual(commit(d, "a.txt").code, 0);
  ok(d, "checkout", "-q", "-b", "release-notes");
  assert.equal(commit(d, "b.txt").code, 0, "release-notes is not release/*");
});

test("from a linked worktree: a commit on a protected branch there and a move of one elsewhere are refused", () => {
  const d = repo();
  const wt = join(tmp, `wt${++n}`);
  ok(d, "worktree", "add", "-q", wt, "main");
  assert.notEqual(commit(wt, "a.txt").code, 0);
  const wt2 = join(tmp, `wt${++n}`);
  ok(d, "worktree", "add", "-q", "-b", "feat/y", wt2);
  assert.equal(commit(wt2, "b.txt").code, 0);
  assert.notEqual(g(wt2, "update-ref", "refs/heads/develop", "HEAD").code, 0);
  assert.equal(guard(wt2, "status").code, 0, "status from a linked worktree reads the shared hooks");
});

test("an unprotected branch is untouched: commit, reset, delete", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  assert.equal(commit(d, "a.txt").code, 0);
  ok(d, "reset", "-q", "--hard", "HEAD~1");
  ok(d, "checkout", "-q", "develop");
  ok(d, "branch", "-D", "feat/x");
});

test("install keeps a foreign hook of the same name as <name>.ak-chain and runs it after the check", () => {
  const d = repo({ install: false });
  const f = join(d, ".git/hooks/pre-push");
  writeFileSync(f, recorder(d));
  chmodSync(f, 0o755);
  const r = guard(d, "install");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /pre-push\.ak-chain/);
  assert.equal(readFileSync(`${f}.ak-chain`, "utf8"), recorder(d));
  assert.equal(guard(d, "status").code, 0);
  chained(d);
});

test("install again replaces the kit's own older hook; status names it stale first", () => {
  const d = repo();
  const f = join(d, ".git/hooks/pre-push");
  writeFileSync(f, `${readFileSync(f, "utf8")}// older\n`);
  const edited = `${readFileSync(f, "utf8")}// older\n`;
  writeFileSync(f, edited);
  assert.match(guard(d, "status").out, /^stale {2}pre-push$/m);
  const r = guard(d, "install");
  assert.equal(r.code, 0);
  assert.equal(readFileSync(`${f}.ak-prev`, "utf8"), edited, "the hand-edited kit hook is kept aside");
  assert.match(r.out, /pre-push\.ak-prev/);
  assert.equal(guard(d, "status").code, 0);
});

test("remove keeps a hand-edited kit hook aside as <name>.ak-prev; an unedited one just goes", () => {
  const d = repo();
  const f = join(d, ".git/hooks/reference-transaction");
  const edited = `${readFileSync(f, "utf8")}// mine\n`;
  writeFileSync(f, edited);
  assert.equal(guard(d, "remove").code, 0);
  assert.ok(!existsSync(f));
  assert.equal(readFileSync(`${f}.ak-prev`, "utf8"), edited);
  assert.ok(!existsSync(join(d, ".git/hooks/pre-push.ak-prev")));
});

test("core.hooksPath into a folder the repository tracks: install refuses (exit 1) naming it, writes nothing; status is not ok", () => {
  // the one folder the guard cannot use: writing there would change the project's committed files
  const d = repo({ install: false });
  ok(d, "config", "core.hooksPath", ".husky");
  const r = guard(d, "install");
  assert.equal(r.code, 1);
  assert.match(r.err, /core\.hooksPath .*\.husky is inside the repository and git does not ignore it/);
  assert.ok(!existsSync(join(d, ".git/hooks/reference-transaction")));
  assert.ok(!existsSync(join(d, ".husky/reference-transaction")));
  assert.equal(guard(d, "status").code, 1);
});

test("core.hooksPath set after install: status is not ok, as git no longer runs the kit's hooks", () => {
  const d = repo();
  assert.equal(guard(d, "status").code, 0);
  ok(d, "config", "core.hooksPath", ".husky");
  const s = guard(d, "status");
  assert.equal(s.code, 1);
  assert.doesNotMatch(s.out, /^ok {2}(reference-transaction|pre-push)$/m);
  assert.match(s.out + s.err, /core\.hooksPath/);
  assert.equal(guard(d, "remove").code, 0);
  assert.ok(!existsSync(join(d, ".git/hooks/reference-transaction")), "remove still takes the kit's hooks it wrote");
});

test("git fetch origin develop:develop lands a protected develop that is behind; moving it elsewhere in one transaction is refused", () => {
  const d = repo();
  ok(d, "checkout", "-q", "-b", "feat/x");
  remoteMoves(d, "develop", false);
  const f = g(d, "fetch", "-q", "origin", "develop:develop");
  assert.equal(f.code, 0, f.err);
  assert.equal(ok(d, "rev-parse", "develop"), ok(d, "rev-parse", "origin/develop"));
  // origin/develop and develop in one transaction, develop elsewhere: refused, origin/develop untouched too
  assert.equal(commit(d, "b.txt").code, 0);
  const here = ok(d, "rev-parse", "HEAD");
  const before = ok(d, "rev-parse", "origin/develop");
  const t = run("git", ["update-ref", "--stdin"], { cwd: d, env, input: `update refs/remotes/origin/develop ${here}\nupdate refs/heads/develop ${before}~1\n` });
  assert.notEqual(t.code, 0);
  assert.equal(ok(d, "rev-parse", "origin/develop"), before);
});

test("status reports a changed protected list as stale; install brings it up to date", () => {
  const d = repo();
  writeFileSync(join(d, ".agent-kit/config.json"), JSON.stringify({ git: { branches: { ...CONFIG.git.branches, protected: ["release/*", "hotfix"] } } }));
  const s = guard(d, "status");
  assert.equal(s.code, 1);
  assert.match(s.out, /^stale {2}protected list$/m);
  assert.equal(guard(d, "install").code, 0);
  assert.equal(guard(d, "status").code, 0);
});

test("remove takes only the kit's hooks and the config key; a foreign hook stays", () => {
  const d = repo();
  const foreign = "#!/bin/sh\nexit 0\n";
  writeFileSync(join(d, ".git/hooks/pre-push"), foreign);
  writeFileSync(join(d, ".git/hooks/post-commit"), foreign);
  chmodSync(join(d, ".git/hooks/post-commit"), 0o755);
  const r = guard(d, "remove");
  assert.equal(r.code, 0, r.err);
  assert.ok(!existsSync(join(d, ".git/hooks/reference-transaction")));
  assert.equal(readFileSync(join(d, ".git/hooks/pre-push"), "utf8"), foreign);
  assert.equal(readFileSync(join(d, ".git/hooks/post-commit"), "utf8"), foreign);
  assert.equal(g(d, "config", "--get-all", "agentkit.protected").out, "");
  assert.equal(commit(d, "a.txt").code, 0, "develop is no longer guarded");
});

test("bad usage is exit 2; outside a repository install fails", () => {
  for (const a of [[], ["bogus"], ["install", "x"]]) assert.equal(guard(tmp, ...a).code, 2, a.join(" "));
  const plain = join(tmp, `plain${++n}`);
  mkdirSync(plain);
  assert.equal(guard(plain, "install").code, 1);
});

test("install with no protected branch in the config refuses (exit 1) and writes nothing", () => {
  const d = repo({ install: false });
  writeFileSync(join(d, ".agent-kit/config.json"), "{}");
  const r = guard(d, "install");
  assert.equal(r.code, 1);
  assert.ok(!existsSync(join(d, ".git/hooks/reference-transaction")));
});

// recorder(d): a project hook that records its arguments and stdin in <d>/.called and exits with <d>/.rc (default 0)
function recorder(d) {
  return `#!/bin/sh\n{ echo "args: $*"; cat; } >> "${d}/.called"\nexit $(cat "${d}/.rc" 2>/dev/null || echo 0)\n`;
}
// chained(d): the guard's check first, then the project's pre-push with the same arguments and stdin and its exit code
function chained(d) {
  const called = join(d, ".called");
  ok(d, "checkout", "-q", "-b", `feat/c${++n}`);
  assert.equal(commit(d, "c.txt").code, 0);
  const sha = ok(d, "rev-parse", "HEAD");
  const b = ok(d, "branch", "--show-current");
  const p = g(d, "push", "-q", "origin", `${b}:develop`);
  assert.notEqual(p.code, 0);
  assert.match(p.err, /refused: 'develop' is a protected branch/);
  assert.ok(!existsSync(called), "the project's hook never ran for a refused push");
  const q = g(d, "push", "-q", "origin", b);
  assert.equal(q.code, 0, q.err);
  const rec = readFileSync(called, "utf8");
  assert.match(rec, new RegExp(`^args: origin ${d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.git$`, "m"));
  assert.match(rec, new RegExp(`^refs/heads/${b} ${sha} refs/heads/${b} 0{40}$`, "m"), "the same stdin");
  writeFileSync(join(d, ".rc"), "3");
  assert.equal(commit(d, "d.txt").code, 0);
  assert.notEqual(g(d, "push", "-q", "origin", b).code, 0, "the project's exit code is the result");
  writeFileSync(join(d, ".rc"), "0");
  ok(d, "checkout", "-q", "develop");
}

test("a custom core.hooksPath folder: install writes there, chains its hooks, status ok; remove restores them", () => {
  const d = repo({ install: false });
  writeFileSync(join(d, ".gitignore"), ".hooks/\n.called\n.rc\n");
  ok(d, "add", ".gitignore");
  ok(d, "commit", "-q", "--no-verify", "-m", "ignore");
  ok(d, "push", "-q", "origin", "HEAD:refs/heads/main");
  mkdirSync(join(d, ".hooks"));
  ok(d, "config", "core.hooksPath", ".hooks");
  const f = join(d, ".hooks/pre-push");
  writeFileSync(f, recorder(d));
  chmodSync(f, 0o755);
  const r = guard(d, "install");
  assert.equal(r.code, 0, r.err);
  assert.ok(!existsSync(join(d, ".git/hooks/pre-push")), "nothing in the folder git does not run");
  assert.equal(guard(d, "status").code, 0);
  chained(d);
  writeFileSync(join(d, "x.txt"), "x\n");
  ok(d, "add", "x.txt");
  assert.notEqual(g(d, "commit", "-q", "-m", "x").code, 0, "a commit on develop is refused");
  ok(d, "reset", "-q", "--hard");
  assert.equal(guard(d, "remove").code, 0);
  assert.equal(readFileSync(f, "utf8"), recorder(d), "the project's own hook is back");
  assert.ok(!existsSync(`${f}.ak-chain`) && !existsSync(join(d, ".hooks/reference-transaction")));
});

test("a hooks manager that rewrote its hook: status says replaced; install repairs it; two different foreign hooks are refused", () => {
  const d = repo({ install: false });
  const f = join(d, ".git/hooks/pre-push");
  writeFileSync(f, "#!/bin/sh\nexit 0\n");
  assert.equal(guard(d, "install").code, 0);
  writeFileSync(f, "#!/bin/sh\nexit 0\n"); // the manager writes its stub again
  const s = guard(d, "status");
  assert.equal(s.code, 1);
  assert.match(s.out, /^replaced {2}pre-push$/m);
  assert.equal(guard(d, "install").code, 0);
  assert.equal(guard(d, "status").code, 0);
  writeFileSync(f, "#!/bin/sh\necho other\n");
  const r = guard(d, "install");
  assert.equal(r.code, 1);
  assert.match(r.err, /pre-push and .*pre-push\.ak-chain are both another tool's hooks and differ/);
  assert.equal(readFileSync(f, "utf8"), "#!/bin/sh\necho other\n", "nothing overwritten");
});

test("core.hooksPath set outside this repository (global config): install refuses, as that folder serves other repositories", () => {
  const d = repo({ install: false });
  const glob = join(tmp, `global${++n}`);
  writeFileSync(glob, `[core]\n\thooksPath = ${join(tmp, "global-hooks")}\n`);
  const r = run("node", [BIN, "install"], { cwd: d, env: { ...env, GIT_CONFIG_GLOBAL: glob } });
  assert.equal(r.code, 1);
  assert.match(r.err, /core\.hooksPath is set in the global git config/);
  assert.ok(!existsSync(join(tmp, "global-hooks")));
});

// real husky 9.1.7 and 8.0.3 from npm: skipped with the reason when npm or the network is not there
const npm = run("sh", ["-c", "command -v npm"], { env }).out.trim();
const HUSKY = { 9: "9.1.7", 8: "8.0.3" };
const huskyBin = {};
let huskyWhy = npm ? "" : "npm is not on PATH";
for (const [major, v] of Object.entries(HUSKY)) {
  if (huskyWhy) break;
  const dir = join(tmp, `husky-${major}`);
  mkdirSync(dir);
  writeFileSync(join(dir, "package.json"), "{}");
  const i = run(npm, ["install", "--silent", "--no-audit", "--no-fund", `husky@${v}`], { cwd: dir, env, timeoutMs: 120_000 });
  if (i.code !== 0) huskyWhy = `npm install husky@${v} failed (no network?): ${i.err.trim().split("\n").pop()}`;
  huskyBin[major] = join(dir, "node_modules/husky", major === "9" ? "bin.js" : "lib/bin.js");
}

// huskyCase(major, own, type): a project on husky <major>, with or without its own committed .husky/pre-push (a
// recorder), and a committed .husky/pre-commit, its package.json with that "type" (none: no package.json); HOME is a
// temp folder, so husky's user-level rc files are the test's own
function huskyCase(major, own, type) {
  const d = repo({ install: false, type });
  const home = join(tmp, `home${++n}`);
  mkdirSync(home);
  const henv = { ...env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") };
  const hg = (...a) => run("git", a, { cwd: d, env: henv });
  const hok = (...a) => {
    const r = hg(...a);
    assert.equal(r.code, 0, `git ${a.join(" ")}: ${r.err}`);
    return r.out.trim();
  };
  const head = major === "8" ? `#!/usr/bin/env sh\n. "$(dirname -- "$0")/_/husky.sh"\n` : "";
  writeFileSync(join(d, ".gitignore"), ".called\n.rc\n.pc\n");
  mkdirSync(join(d, ".husky"));
  writeFileSync(join(d, ".husky/pre-commit"), `${head}echo ran >> "${d}/.pc"\n`);
  chmodSync(join(d, ".husky/pre-commit"), 0o755);
  if (own) {
    writeFileSync(join(d, ".husky/pre-push"), `${head}{ echo "args: $*"; cat; } >> "${d}/.called"\nexit $(cat "${d}/.rc" 2>/dev/null || echo 0)\n`);
    chmodSync(join(d, ".husky/pre-push"), 0o755);
  }
  hok("add", ".");
  hok("commit", "-q", "--no-verify", "-m", "husky");
  hok("push", "-q", "origin", "HEAD:refs/heads/main", "HEAD:refs/heads/develop"); // develop even with origin/develop
  const husky = () => {
    const h = run("node", major === "8" ? [huskyBin[8], "install"] : [huskyBin[9]], { cwd: d, env: henv });
    assert.equal(h.code, 0, h.err);
  };
  husky();
  const committed = Object.fromEntries(["pre-commit", "pre-push"].map((f) => [f, read(join(d, ".husky", f))]));
  const r = run("node", [BIN, "install"], { cwd: d, env: henv });
  assert.equal(r.code, 0, r.err);
  const clean = () => assert.equal(hg("status", "--porcelain").out, "", "nothing the repository tracks or shows changed");
  const status = () => run("node", [BIN, "status"], { cwd: d, env: henv });
  // both run, neither blocks the other
  const both = (round) => {
    const why = `${round}, husky ${major}, ${own ? "own" : "no"} pre-push, package.json ${type ? `type ${type}` : "none"}`;
    assert.equal(status().code, 0, `${why}: ${status().out}`);
    clean();
    writeFileSync(join(d, "x.txt"), `${round}\n`);
    hok("add", "x.txt");
    const c = hg("commit", "-q", "-m", "x");
    assert.notEqual(c.code, 0, `${why}: a commit on develop is refused`);
    assert.match(c.err, /refused: 'develop' is a protected branch and changes only by pull request/, `${why}: by the guard, not a crash`);
    hok("reset", "-q", "--hard");
    remoteMoves(d, "develop");
    const f = hg("merge", "-q", "--ff-only", "origin/develop");
    assert.equal(f.code, 0, `${why}: a fast-forward of develop to origin/develop passes: ${f.err}`);
    hok("checkout", "-q", "-b", `feat/${round}${++n}`);
    rmSync(join(d, ".pc"), { force: true });
    writeFileSync(join(d, `${round}.txt`), "y\n");
    hok("add", `${round}.txt`);
    hok("commit", "-q", "-m", round);
    assert.match(read(join(d, ".pc")) ?? "", /ran/, `${why}: the project's pre-commit runs`);
    const b = hok("branch", "--show-current"), sha = hok("rev-parse", "HEAD");
    rmSync(join(d, ".called"), { force: true });
    const p = hg("push", "-q", "origin", `${b}:develop`);
    assert.notEqual(p.code, 0, `${why}: a push to develop is refused`);
    assert.match(p.err, /refused: 'develop' is a protected branch/);
    assert.ok(!existsSync(join(d, ".called")), `${why}: the project's pre-push never ran for a refused push`);
    const q = hg("push", "-q", "origin", b);
    assert.equal(q.code, 0, `${why}: ${q.err}`);
    if (own) {
      const rec = read(join(d, ".called")) ?? "";
      assert.match(rec, /^args: origin \S+\.git$/m, `${why}: its arguments`);
      assert.match(rec, new RegExp(`^refs/heads/${b} ${sha} refs/heads/${b} 0{40}$`, "m"), `${why}: its stdin`);
      writeFileSync(join(d, ".rc"), "3");
      writeFileSync(join(d, `${round}2.txt`), "z\n");
      hok("add", `${round}2.txt`);
      hok("commit", "-q", "-m", `${round}2`);
      assert.notEqual(hg("push", "-q", "origin", b).code, 0, `${why}: its failure fails the push`);
      writeFileSync(join(d, ".rc"), "0");
    }
    hok("checkout", "-q", "develop");
    clean();
  };
  both("first");
  husky(); // npm install's prepare runs husky again; no reinstall of the guard follows
  both("after-husky");
  const rm = run("node", [BIN, "remove"], { cwd: d, env: henv });
  assert.equal(rm.code, 0, rm.err);
  clean();
  for (const [f, text] of Object.entries(committed)) assert.equal(read(join(d, ".husky", f)), text, `${f} as it was`);
  assert.ok(!existsSync(join(d, ".husky/reference-transaction")) && !existsSync(join(d, ".husky/_/reference-transaction")));
  assert.doesNotMatch(read(join(d, ".git/info/exclude")) ?? "", /ak-branch-guard/);
  hok("checkout", "-q", "-b", `feat/after${++n}`);
  writeFileSync(join(d, "after.txt"), "a\n");
  hok("add", "after.txt");
  hok("commit", "-q", "-m", "after");
  assert.equal(hg("push", "-q", "origin", "HEAD:refs/heads/develop").code, 0, "after remove nothing of the guard is left");
  if (own) assert.match(read(join(d, ".called")) ?? "", /^args: origin /m, "the project's pre-push runs as before");
}
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : undefined);
for (const major of ["9", "8"]) {
  for (const own of [false, true]) {
    for (const type of [undefined, "module", "commonjs"]) {
      const pkg = type ? `, package.json "type": "${type}"` : "";
      test(`husky ${major}, ${own ? "with" : "without"} the project's own pre-push${pkg}: the guard and the project's hooks both run, before and after husky runs again; remove restores the project`, { skip: huskyWhy || false }, () => huskyCase(major, own, type));
    }
  }
}

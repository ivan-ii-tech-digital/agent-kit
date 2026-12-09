// Proves ak-pr-wait (ak-git) offline: a gh stub replays one scripted JSON line per call (the last line repeats)
// and AK_PR_WAIT_SLEEP_LOG logs each wait. Covers green after pending (one line per state change), fail fast, zero checks
// then start, zero checks forever (CI expected, not expected, or not told: "no checks expected" only when every workflow
// at the head skips the PR's files), a late-registering check after green, timeout, merged / closed meanwhile,
// --sync with an ak-git-sync stub that succeeds or fails, --sync's remote head delete (a merged feature branch goes;
// develop, main, a moved tip, a fork and an already-gone branch stay), gh not authenticated, gh or node not installed,
// checks output that is not a list (a forge failure, never green), and bad arguments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { git, gitEnv, gitPath, kitRoot, run as exec, tempDir } from "../../scripts/lib/harness.ts";
import { fakeBin, pathOnly } from "../../scripts/lib/fakes.ts";

const tmp = tempDir("ak-pr-wait");
const KIT = kitRoot();

// The bin under test runs from a copy of the plugin whose ak-git-sync is a stub (it calls the sibling by path).
cpSync(join(KIT, "plugins/ak-git"), join(tmp, "ak-git"), { recursive: true, verbatimSymlinks: true });
const B = join(tmp, "ak-git/bin");
const BIN = join(B, "ak-pr-wait");
fakeBin(B, "ak-git-sync", `
require("fs").writeFileSync(process.env.FAKE + "/synced", "");
console.log("done: landed develop");
process.exit(Number(process.env.SYNC_RC || 0));`);
const stub = join(tmp, "stub");
fakeBin(stub, "gh", `
const fs = require("fs"), cp = require("child_process");
const F = process.env.FAKE, a = process.argv.slice(2);
const key = a[0] + " " + a[1];
if (key === "auth status") process.exit(fs.existsSync(F + "/noauth") ? 1 : 0);
if (key === "pr diff") { const d = fs.existsSync(F + "/diff") ? fs.readFileSync(F + "/diff", "utf8") : null; if (d === null) process.exit(1); process.stdout.write(d); process.exit(0); }
if (a[0] === "api" && /[/]annotations$/.test(a[1])) { const p = F + "/notes." + a[1].split("/").at(-2); process.stdout.write(fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "[]\\n"); process.exit(0); }
const k = key === "pr view" ? "view" : key === "pr checks" ? "checks" : null;
if (!k) process.exit(1);
let f = ".";
for (let i = 0; i < a.length; i++) if (a[i] === "--jq") f = a[i + 1];
const rd = (n) => { try { return fs.readFileSync(F + "/" + n, "utf8"); } catch { return null; } };
const n = Number(rd(k + ".n") || 0) + 1;
fs.writeFileSync(F + "/" + k + ".n", n + "\\n");
const jq = (s) => process.stdout.write(cp.spawnSync("jq", ["-r", f], { input: s + "\\n", encoding: "utf8" }).stdout);
const text = rd(k);
if (text === null) { jq('{"state":"OPEN","mergeCommit":null,"headRefOid":"aaa111"}'); process.exit(0); }
const lines = text.replace(/\\n$/, "").split("\\n");
let line = lines[n - 1];
if (!line) line = lines[lines.length - 1];
if (line === "NOCHECKS") { console.error("no checks reported on the 'feat/x' branch"); process.exit(1); }
jq(line);
process.exit(k === "checks" && line.includes('"pending"') ? 8 : 0); // gh exits 8 while a check is pending`);

// Every run's cwd: a clone of a bare origin holding main, develop, feat/x, feat/moved (a commit pushed after the
// merge) and fork-x; delete-head cases read their remote tips.
const P = join(tmp, "proj");
const origin = join(tmp, "origin.git");
git(tmp, "init", "-q", "--bare", "-b", "main", origin);
git(tmp, "init", "-q", "-b", "main", P);
git(P, "remote", "add", "origin", origin);
mkdirSync(join(P, ".agent-kit"));
const CFG = join(P, ".agent-kit/config.json");
writeFileSync(CFG, '{"branchStrategy": {"development": "develop", "production": "main"}, "protectedBranches": ["develop", "hotfix/*"]}\n');
git(P, "commit", "-q", "--allow-empty", "-m", "base");
for (const b of ["develop", "feat/x", "feat/moved", "fork-x", "hotfix/1/a", "release/2", "release/3"]) git(P, "branch", b);
git(P, "push", "-q", "origin", "main", "develop", "feat/x", "feat/moved", "fork-x", "hotfix/1/a", "release/2", "release/3");
const base = git(P, "rev-parse", "main");
git(P, "checkout", "-q", "feat/moved");
git(P, "commit", "-q", "--allow-empty", "-m", "late");
git(P, "push", "-q", "origin", "feat/moved");
git(P, "checkout", "-q", "main");
// wfHead(files): a commit (off main, not on any branch) holding these .github/workflows files; its sha
function wfHead(files: Record<string, string>): string {
  git(P, "checkout", "-q", "--detach", "main");
  mkdirSync(join(P, ".github/workflows"), { recursive: true });
  for (const [f, s] of Object.entries(files)) writeFileSync(join(P, ".github/workflows", f), s);
  git(P, "add", ".github");
  git(P, "commit", "-q", "-m", "workflows");
  const sha = git(P, "rev-parse", "HEAD");
  git(P, "checkout", "-q", "main");
  return sha;
}
const ciSkipsDocs = wfHead({ "ci.yml": "on:\n  pull_request:\n    paths-ignore: ['docs/**']\n  workflow_dispatch:\n", "nightly.yml": "on:\n  schedule:\n    - cron: '0 3 * * *'\n" });
const ciUnread = wfHead({ "ci.yml": "on:\n  pull_request:\n    paths: ['src/?.ts']\n" });
const viewAt = (sha: string) => `{"state":"OPEN","mergeCommit":null,"headRefOid":"${sha}","headRefName":"feat/x","baseRefName":"develop"}`;
const remoteHas = (b: string) => git(P, "ls-remote", "origin", `refs/heads/${b}`) !== "";

// Scenario steps are deferred to the next test, so each test runs its scenario in order.
const steps: (() => void)[] = [];
const act = (fn: () => void) => void steps.push(fn);
function t(name: string, fn: () => void): void {
  const mine = steps.splice(0);
  test(name, () => {
    for (const s of mine) s();
    fn();
  });
}
let n = 0;
let F = "";
let out = "";
let rc = 0;
const stubPath = `${stub}${delimiter}${gitPath()}`;
function call(env: Record<string, string>, path: string, args: string[]): void {
  const r = exec(BIN, args, { cwd: P, env: { ...gitEnv(), ...env, PATH: path } });
  out = r.out + r.err;
  rc = r.code;
}
// run(checks lines, view lines | null, args): sets out, rc, F (the case's stub dir)
function run(checks: string, view: string | null, ...args: string[]): void {
  F = join(tmp, `case${++n}`);
  mkdirSync(F);
  writeFileSync(join(F, "checks"), checks + "\n");
  if (view !== null) writeFileSync(join(F, "view"), view + "\n");
  call({ FAKE: F, AK_PR_WAIT_SLEEP_LOG: join(F, "sleep.log") }, stubPath, args);
}
function expectRun(want: number, ...texts: string[]): void {
  assert.equal(rc, want, out);
  for (const t of texts) assert.ok(out.includes(t), `${t} not in:\n${out}`);
}
const count = (s: string, re: RegExp) => s.split("\n").filter((l) => re.test(l)).length;
const sleepLog = () => readFileSync(join(F, "sleep.log"), "utf8").split("\n");
const calls = (k: string) => readFileSync(join(F, `${k}.n`), "utf8").trim();

const L = "https://github.com/o/r/actions/runs/1/job/2";
const pend = `[{"name":"gates","bucket":"pending","link":"${L}"}]`;
const pass = `[{"name":"gates","bucket":"pass","link":"${L}"}]`;
const merged = '{"state":"MERGED","mergeCommit":{"oid":"abcdef1234567890"},"headRefName":"feat/gone","headRefOid":"0","isCrossRepository":false}';
// a MERGED view line
const mhead = (head: string, oid: string, cross = "false") =>
  `{"state":"MERGED","mergeCommit":{"oid":"abcdef1234567890"},"headRefName":"${head}","headRefOid":"${oid}","isCrossRepository":${cross}}`;
const open = '{"state":"OPEN","mergeCommit":null}';

act(() => run(`${pend}\n${pend}\n${pend}\n${pass}`, null, "7", "--interval", "0"));
t("green after pending", () => expectRun(0, "pending: gates (1/1)", "green: 1/1 checks at aaa111"));
t("green: one pending line for three pending polls", () => assert.equal(count(out, /^pending:/), 1));
t("green: the verdict is the last line, with the head sha it checked", () =>
  assert.equal(out.replace(/\n+$/, "").split("\n").at(-1), "green: 1/1 checks at aaa111"));
t("green: re-read after a 30 s wait", () => assert.ok(sleepLog().includes("30")));

act(() => run(`[{"name":"gates","bucket":"fail","link":"${L}"},{"name":"lint","bucket":"pending","link":"x"},{"name":"e2e","bucket":"cancel","link":"${L}"}]`, null, "7", "--interval", "0", "--timeout", "1")); // a lost fail fast ends in timeout, not a hang
t("fail fast", () => expectRun(1, `FAIL gates ${L}`, `FAIL e2e ${L} (cancelled)`));
t("fail fast: one checks call, no wait", () => {
  assert.equal(calls("checks"), "1");
  assert.ok(!existsSync(join(F, "sleep.log")));
});

act(() => {
  F = join(tmp, `case${++n}`);
  mkdirSync(F);
  writeFileSync(join(F, "checks"), `[{"name":"gates","bucket":"fail","link":"${L}"},{"name":"e2e","bucket":"cancel","link":"${L}"}]\n`);
  writeFileSync(join(F, "notes.2"), '[{"message":"Process completed with exit code 1."},{"message":"FAIL public-export"},{"message":"FAIL ts-unit"}]\n');
  call({ FAKE: F, AK_PR_WAIT_SLEEP_LOG: join(F, "sleep.log") }, stubPath, ["7"]);
});
t("fail: a failed job's FAIL line names the gates its annotations name; a cancelled one stays as it was", () =>
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL gates ${L} (public-export, ts-unit)`, `FAIL e2e ${L} (cancelled)`], out));

act(() => {
  F = join(tmp, `case${++n}`);
  mkdirSync(F);
  writeFileSync(join(F, "checks"), `[{"name":"gates","bucket":"fail","link":"${L}"}]\n`);
  writeFileSync(join(F, "notes.2"), '[{"message":"FAIL pins"},{"message":"FAIL audit, secrets, pins"}]\n');
  call({ FAKE: F, AK_PR_WAIT_SLEEP_LOG: join(F, "sleep.log") }, stubPath, ["7"]);
});
t("fail: a packed annotation (past GitHub's 10 per step) names each of its gates once", () =>
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL gates ${L} (pins, audit, secrets)`], out));

act(() => run(`NOCHECKS\n${pass}`, null, "7"));
t("zero checks, then CI starts", () => expectRun(0, "no checks yet", "green: 1/1 checks"));
t("zero checks: waited 60 s once", () => assert.equal(sleepLog().filter((l) => l === "60").length, 1));

act(() => run("[]", null, "7"));
t("zero checks forever", () => expectRun(3, "no checks: CI has not started"));

act(() => run("[]", viewAt(ciSkipsDocs), "7"));
t("zero checks, no diff readable: cannot tell", () => expectRun(3, "no checks: CI has not started"));
function runDiff(view: string, diff: string): void {
  F = join(tmp, `case${++n}`);
  mkdirSync(F);
  writeFileSync(join(F, "checks"), "[]\n");
  writeFileSync(join(F, "view"), view + "\n");
  writeFileSync(join(F, "diff"), diff);
  call({ FAKE: F, AK_PR_WAIT_SLEEP_LOG: join(F, "sleep.log") }, stubPath, ["7"]);
}
act(() => runDiff(viewAt(ciSkipsDocs), "docs/a.md\ndocs/b.md\n"));
t("zero checks, every workflow skips the files: none expected (exit 9) with the head", () =>
  expectRun(9, `no checks expected at ${ciSkipsDocs}: no GitHub Actions workflow runs for this change`));
act(() => runDiff(viewAt(ciSkipsDocs), "docs/a.md\nsrc/a.ts\n"));
t("zero checks, a workflow matches: names it, exit 3", () =>
  expectRun(3, "no checks: workflows match this change (.github/workflows/ci.yml), but none started; see the forge's status page"));
act(() => runDiff(viewAt(ciUnread), "docs/a.md\n"));
t("zero checks, a workflow it cannot read: cannot tell, exit 3", () => expectRun(3, "no checks: CI has not started"));

act(() => run(`${pass}\n[{"name":"gates","bucket":"pass","link":"${L}"},{"name":"late","bucket":"pending","link":"${L}"}]\n[{"name":"gates","bucket":"pass","link":"${L}"},{"name":"late","bucket":"skipping","link":"${L}"}]`, null, "7", "--interval", "0"));
t("late-registering check after green", () => expectRun(0, "pending: late (1/2)", "green: 2/2 checks"));

act(() => run(pend, null, "7", "--interval", "0", "--timeout", "1"));
t("timeout", () => expectRun(2, "still pending: gates"));

act(() => run(`[{"name":null,"bucket":"pending","link":"${L}"}]`, null, "7", "--interval", "0", "--timeout", "1"));
t("a nameless pending check: never green, timeout", () => expectRun(2, "(1/1)"));

// The head moves between the view before the green checks and the one after: no green for the old sha; the checks
// of the new head are read and settled, and the verdict names the new sha.
act(() => run(pass, '{"state":"OPEN","mergeCommit":null,"headRefOid":"aaa111"}\n{"state":"OPEN","mergeCommit":null,"headRefOid":"aaa111"}\n{"state":"OPEN","mergeCommit":null,"headRefOid":"bbb222"}', "7", "--interval", "0"));
t("head moved after green checks: green only for the new head", () => expectRun(0, "head moved to bbb222", "green: 1/1 checks at bbb222"));
t("head moved: never green at the old sha", () => assert.ok(!/green: .* at aaa111/.test(out)));
act(() => run(pass, '{"state":"OPEN","mergeCommit":null}', "7", "--interval", "0"));
t("green without a head sha: exit 4, no green line", () => expectRun(4, "printed no head sha"));
t("no head sha: no green line", () => assert.ok(!/^green/m.test(out)));

act(() => run(pend, `${open}\n${merged}`, "7", "--interval", "0"));
t("merged mid-wait", () => expectRun(5, "merged: abcdef1"));
t("merged without --sync: ak-git-sync not run", () => assert.ok(!existsSync(join(F, "synced"))));

act(() => run(pend, '{"state":"CLOSED","mergeCommit":null}', "7"));
t("closed without merge", () => expectRun(6, "closed without merge"));

act(() => run(pend, merged, "7", "--sync"));
t("merged, --sync succeeds", () => expectRun(5, "merged: abcdef1", "done: landed develop"));
t("--sync ran ak-git-sync", () => assert.ok(existsSync(join(F, "synced"))));

act(() => call({ SYNC_RC: "3", FAKE: F }, stubPath, ["7", "--sync"]));
t("merged, --sync fails", () => expectRun(7, "sync failed: ak-git-sync exited 3"));

act(() => run(pend, mhead("feat/x", base), "7", "--sync"));
t("--sync deletes the merged feature branch", () => expectRun(5, "deleted remote branch feat/x", "done: landed develop"));
t("feat/x is gone from origin", () => assert.ok(!remoteHas("feat/x")));
act(() => run(pend, mhead("develop", base), "7", "--sync"));
t("--sync keeps develop", () => expectRun(5, "kept remote branch develop: protected"));
act(() => run(pend, mhead("main", base), "7", "--sync"));
t("--sync keeps main (production)", () => expectRun(5, "kept remote branch main: protected"));
t("develop and main stay on origin", () => assert.ok(remoteHas("develop") && remoteHas("main")));
act(() => run(pend, mhead("hotfix/1/a", base), "7", "--sync"));
t("--sync keeps a branch a protectedBranches glob matches", () => expectRun(5, "kept remote branch hotfix/1/a: protected"));
act(() => run(pend, mhead("release/2", base), "7", "--sync"));
t("--sync keeps release/* (not in protectedBranches)", () => expectRun(5, "kept remote branch release/2: protected"));
act(() => renameSync(CFG, join(tmp, "config.json")));
act(() => run(pend, mhead("release/3", base), "7", "--sync"));
t("--sync keeps release/* without a config", () => expectRun(5, "kept remote branch release/3: protected"));
act(() => renameSync(join(tmp, "config.json"), CFG));
t("hotfix/1/a, release/2 and release/3 stay on origin", () =>
  assert.ok(remoteHas("hotfix/1/a") && remoteHas("release/2") && remoteHas("release/3")));
act(() => run(pend, mhead("feat/moved", base), "7", "--sync"));
t("--sync keeps a branch whose tip moved", () => expectRun(5, "kept remote branch feat/moved: its tip moved after the merge"));
t("feat/moved stays on origin", () => assert.ok(remoteHas("feat/moved")));
act(() => run(pend, mhead("fork-x", base, "true"), "7", "--sync"));
t("--sync keeps a fork PR's branch", () => expectRun(5, "kept remote branch fork-x: the PR comes from a fork"));
t("fork-x stays on origin", () => assert.ok(remoteHas("fork-x")));
act(() => run(pend, mhead("feat/x", base), "7", "--sync"));
t("--sync on an already-deleted branch", () => expectRun(5, "kept remote branch feat/x: already gone", "done: landed develop"));
act(() => run(pend, mhead("feat/$(x)", base), "7", "--sync"));
t("--sync refuses a head name with shell characters", () => expectRun(5, "the name holds shell characters"));

act(() => run('""', null, "7", "--interval", "0"));
t("empty checks output is a forge failure, never green", () => expectRun(4, "failed"));
act(() => run(pass, null, "7"));
act(() => writeFileSync(join(F, "noauth"), ""));
act(() => call({ FAKE: F }, stubPath, ["7"]));
t("gh not authenticated", () => expectRun(4, "ak-doctor requirement"));

// node, then gh, missing from PATH (ak-forge exits 3 for a missing gh).
const nogh = join(tmp, "nogh");
pathOnly(["bash", "mktemp", "rm", "head", "tail", "grep", "cat", "dirname", "readlink", "sed"], nogh);
symlinkSync(join(stub, "gh"), join(nogh, "gh"));
act(() => call({}, nogh, ["7"]));
t("node not installed: the launcher cannot start", () => expectRun(127, "node"));
act(() => pathOnly(["jq", "node"], nogh));
act(() => exec("rm", ["-f", join(nogh, "gh")]));
act(() => call({}, nogh, ["7"]));
t("gh not installed", () => expectRun(4, "gh not found; ak-doctor requirement 'gh present'"));

// A blocking manual job (GitLab's when: manual, allow_failure: false) is pending with blocking: true; the CLI name in
// the messages comes from ak-forge which (git.forge set in the case's config, restored after).
const blk = '{"name":"deploy","bucket":"pending","link":"x","blocking":true}';
act(() => run(`[{"name":"build","bucket":"pass","link":"${L}"},${blk}]`, null, "7", "--interval", "0", "--timeout", "1"));
t("a blocking manual job ends the wait", () => expectRun(8, "manual job deploy blocks the pipeline"));
t("blocking manual job: one poll, no wait", () => {
  assert.equal(calls("checks"), "1");
  assert.ok(!existsSync(join(F, "sleep.log")));
});
act(() => run(`[{"name":"lint","bucket":"pending","link":"${L}"},${blk}]\n[{"name":"lint","bucket":"pass","link":"${L}"},${blk}]`, null, "7", "--interval", "0", "--timeout", "5"));
t("a blocking manual job beside a pending check: exit 8 once the rest is done", () => expectRun(8, "manual job deploy blocks the pipeline"));
t("blocking manual job beside a pending check: two polls", () => assert.equal(calls("checks"), "2"));
act(() => run(`[{"name":"build","bucket":"pass","link":"${L}"},${blk},{"name":"verify","bucket":"pending","link":"x","blocking":true,"held":true}]`, null, "7", "--interval", "0", "--timeout", "1"));
t("exit 8 names the manual job, not the jobs it holds back", () => expectRun(8, "manual job deploy blocks the pipeline"));

const keep = readFileSync(CFG, "utf8");
const withForge = (forge: string) => writeFileSync(CFG, JSON.stringify({ ...JSON.parse(keep), git: { forge } }));
const noglab = join(tmp, "noglab");
pathOnly(["node", "bash", "mktemp", "rm", "head", "tail", "grep", "cat", "dirname", "readlink", "sed", "jq", "git"], noglab);
act(() => withForge("gitlab"));
act(() => call({}, noglab, ["7"]));
const glabLine = "glab not found; ak-doctor requirement 'glab present': install the GitLab CLI and run glab auth login --hostname gitlab.com";
t("gitlab, glab not installed", () => expectRun(4, glabLine));
t("gitlab, glab not installed: exactly one line", () => assert.equal(out.replace(/\n$/, ""), glabLine));
act(() => withForge("svn"));
act(() => call({}, stubPath, ["7"]));
const svnLine = 'git.forge is "svn"; set github or gitlab in .agent-kit/config.json';
t("an invalid git.forge", () => expectRun(4, svnLine));
t("an invalid git.forge: exactly ak-forge's line", () => assert.equal(out.replace(/\n$/, ""), svnLine));
act(() => writeFileSync(CFG, keep));

for (const a of ["", "12a", "#5", "-1", "7 8", "7 --interval x", "7 --timeout", "7 --bogus"]) {
  act(() => run(pass, null, ...a.split(" ").filter(Boolean)));
  t(`bad argument '${a}'`, () => expectRun(64, "usage: ak-pr-wait"));
}

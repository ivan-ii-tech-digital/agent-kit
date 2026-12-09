// Proves ak-branch-ci (ak-git) offline: each case is a fresh clone of a bare origin, on a work branch whose commit holds
// the CI file. GitHub: a gh stub logs its argv to $FAKE/gh.log, prints a run URL for `workflow run` and replays $FAKE/view
// one line per `run view` call (the last repeats). GitLab: origin git@gitlab.com:acme/widget.git served by a fake ssh,
// the file-driven glab fake. AK_BRANCH_CI_SLEEP_LOG logs each wait. Covers green (remote branch deleted, the verdict
// last), red (one FAIL line per failed job, with the gates its annotations name, the run itself when no job failed), no workflow_dispatch and no CI file
// (exit 3, nothing pushed), git.ciWorkflow, a failed run view retried, timeout, gh not authenticated, the refusals (detached, protected, dirty),
// GitLab's pipeline trigger with an allowed failure, usage, and the hosted overflow (git.ciHostedOverflow): an idle
// self-hosted runner, all busy with fewer or as many hosted runs as the key, a billing refusal, a workflow without the
// runner input, unreadable runners, the key absent or 0; the GitHub App (git.ciApp): one token minted for the whole wait,
// handed to every ak-forge call, minted once more after a refusal, then the login; older manual runs of the workflow on
// the branch cancelled after the dispatch (GitHub and GitLab), PR, push and newer runs left alone, every call on origin
// beside an upstream remote, a failed cancel, a cancelled run superseded by a newer one (exit 6, also when the newer run
// is listed only at the second read) and one cancelled with no newer run (FAIL).
import { test } from "node:test";
import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { git, gitEnv, gitPath, kitRoot, run as exec, tempDir } from "../../scripts/lib/harness.ts";
import { fakeBin, fakeForge } from "../../scripts/lib/fakes.ts";

const tmp = tempDir("ak-branch-ci");
const BIN = join(kitRoot(), "plugins/ak-git/bin/ak-branch-ci");
const RUN = "https://github.com/o/r/actions/runs/55";
const stub = join(tmp, "stub");
fakeBin(stub, "gh", `
const fs = require("fs"), F = process.env.FAKE, a = process.argv.slice(2);
fs.appendFileSync(F + "/gh.log", a.join(" ") + "\\n");
const key = a[0] + " " + a[1];
if (["run list", "run cancel", "workflow run"].includes(key)) fs.appendFileSync(F + "/repo.log", key + " " + (process.env.GH_REPO || "unset") + "\\n");
if (key === "run view") fs.appendFileSync(F + "/tok.log", (process.env.GH_TOKEN || "unset") + "\\n");
if (key === "run view" && process.env.GH_TOKEN === "ghs_APPTOKEN" && fs.existsSync(F + "/deny")) { console.error("HTTP 403: Resource not accessible by integration"); process.exit(1); }
if (key === "api rate_limit") { console.log(fs.existsSync(F + "/rate") ? fs.readFileSync(F + "/rate", "utf8") : '{"resources":{"core":{"remaining":5000,"reset":0}}}'); process.exit(0); }
if (key === "auth status") process.exit(fs.existsSync(F + "/noauth") ? 1 : 0);
const rd = (n, d) => (fs.existsSync(F + "/" + n) ? fs.readFileSync(F + "/" + n, "utf8") : d);
if (key === "workflow run") {
  if (a.includes("runner=ubuntu-latest") && fs.existsSync(F + "/noinput")) { console.error('HTTP 422: Unexpected inputs provided: ["runner"]'); process.exit(1); }
  const n = Number(rd("dispatch.n", "0")) + 1;
  fs.writeFileSync(F + "/dispatch.n", String(n));
  console.error("Created workflow_dispatch event for " + a[2]); console.log("https://github.com/o/r/actions/runs/" + (54 + n)); process.exit(0);
}
if (a[0] === "api" && a[1].startsWith("orgs/")) { console.log(rd("runners", '{"runners":[]}')); process.exit(fs.existsSync(F + "/runners.rc") ? 1 : 0); }
if (a[0] === "api" && /[/]jobs$/.test(a[1])) { console.log(rd("jobs." + a[1].split("/").at(-2), '{"jobs":[]}')); process.exit(0); }
if (a[0] === "api" && /[/]annotations$/.test(a[1])) { console.log(rd("notes." + a[1].split("/").at(-2), "[]")); process.exit(0); }
if (key === "run list" && a.includes("--branch")) {
  const n = Number(rd("branch.n", "0")) + 1;
  fs.writeFileSync(F + "/branch.n", String(n));
  const ev = a.includes("--event") ? a[a.indexOf("--event") + 1] : "";
  console.log(JSON.stringify(JSON.parse(rd("branch.runs." + n, rd("branch.runs", "[]"))).filter((r) => !ev || (r.event || "workflow_dispatch") === ev))); process.exit(0);
}
if (key === "run cancel") { if (fs.existsSync(F + "/cancel.rc")) { console.error("HTTP 409: Cannot cancel a workflow run that is completed."); process.exit(1); } process.exit(0); }
if (key === "run list") { console.log(rd("active." + a[a.indexOf("--status") + 1], "[]")); process.exit(0); }
if (key === "run view") {
  const n = Number(fs.existsSync(F + "/view.n") ? fs.readFileSync(F + "/view.n", "utf8") : 0) + 1;
  fs.writeFileSync(F + "/view.n", String(n));
  const lines = fs.readFileSync(F + "/view", "utf8").trim().split("\\n");
  const line = lines[Math.min(n, lines.length) - 1];
  if (line === '"ERR"') { console.error("HTTP 502: Bad Gateway"); process.exit(1); }
  if (line === '"RATE"') { console.error("HTTP 403: API rate limit exceeded for user ID 1."); process.exit(1); }
  console.log(line);
  process.exit(0);
}
process.exit(1);`);
const glabStub = join(tmp, "glab");
fakeForge(glabStub, "glab", { apiKey: true });
// The fake ssh serves $FAKE/bare.git for the GitLab origin: its last argument is `git-upload-pack 'path'`.
fakeBin(tmp, "fakessh", `
const a = process.argv.slice(2), c = a[a.length - 1];
const m = /^(\\S+) '[^']*'$/.exec(c);
const r = require("child_process").spawnSync(m ? m[1] : c, m ? [process.env.FAKE + "/bare.git"] : [], { stdio: "inherit" });
process.exit(r.status ?? 1);`);

const DISPATCH = "on:\n  push:\n    branches: [main]\n  workflow_dispatch:\n    inputs:\n      platforms:\n        type: boolean\n";
let n = 0;
let F = "";
let P = "";
// fresh(files, origin): a bare origin with main and develop, a clone on flow/x whose commit holds files
function fresh(files: Record<string, string>, origin = ""): void {
  F = join(tmp, `case${++n}`);
  P = join(F, "proj");
  const bare = join(F, "bare.git");
  mkdirSync(F);
  Object.assign(process.env, { FAKE: F, GIT_SSH_COMMAND: join(tmp, "fakessh") }); // the harness's git reaches the GitLab origin too
  git(F, "init", "-q", "--bare", "-b", "main", bare);
  git(F, "init", "-q", "-b", "main", P);
  git(P, "remote", "add", "origin", origin || bare);
  mkdirSync(join(P, ".agent-kit"));
  writeFileSync(join(P, ".agent-kit/config.json"), '{"git": {"branches": {"development": "develop", "production": "main"}}}\n');
  git(P, "add", ".");
  git(P, "commit", "-q", "-m", "base");
  git(P, "branch", "develop");
  git(P, "push", "-q", "origin", "main", "develop");
  git(P, "checkout", "-q", "-b", "flow/x");
  for (const [f, s] of Object.entries(files)) {
    mkdirSync(join(P, f, ".."), { recursive: true });
    writeFileSync(join(P, f), s);
  }
  git(P, "add", ".");
  git(P, "commit", "-q", "--allow-empty", "-m", "work");
}
let out = "";
let rc = 0;
function ci(env: Record<string, string> = {}, ...args: string[]): void {
  const r = exec(BIN, args, {
    cwd: P,
    env: { ...gitEnv(), AK_BRANCH_CI_SLEEP_LOG: join(F, "sleep.log"), PATH: `${stub}${delimiter}${glabStub}${delimiter}${gitPath()}`, ...env },
  });
  out = (r.out + r.err).trim();
  rc = r.code;
}
const view = (...lines: unknown[]) => writeFileSync(join(F, "view"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
const remoteHas = (b: string) => git(P, "ls-remote", "origin", `refs/heads/${b}`) !== "";
const ghLog = () => (existsSync(join(F, "gh.log")) ? readFileSync(join(F, "gh.log"), "utf8") : "");
const sha = () => git(P, "rev-parse", "HEAD");
const job = (name: string, conclusion: string | null, steps: unknown[] = [{}]) => ({ name, conclusion, url: `${RUN}/job/${name}`, steps, databaseId: 7 });
const done = (conclusion: string, jobs: unknown[]) => ({ id: "55", status: "completed", conclusion, url: RUN, headSha: sha(), jobs });

test("green: exit 0, the verdict last, the remote branch deleted", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view({ status: "queued", conclusion: null, url: RUN, jobs: [] }, { status: "in_progress", conclusion: null, url: RUN, jobs: [] },
    done("success", [job("gates", "success"), job("macos", "skipped")]));
  ci();
  assert.equal(rc, 0, out);
  assert.equal(out.split("\n").at(-1), `green ${sha()} ${RUN}`);
  assert.ok(out.includes("deleted remote branch flow/x"), out);
  assert.ok(!remoteHas("flow/x"), "the remote branch is gone");
  assert.ok(ghLog().includes("workflow run ci.yml --ref flow/x\n"), ghLog());
  assert.ok(!ghLog().includes("-f "), "no workflow inputs: the paid platforms job stays off");
  assert.deepEqual(readFileSync(join(F, "sleep.log"), "utf8").trim().split("\n"), ["15", "15"], "the default poll: 15 s");
});

test("red: one FAIL line per failed job, exit 1, the remote branch kept", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view(done("failure", [job("gates", "failure"), job("lint", "success"), job("e2e", "cancelled"), job("macos", "skipped")]));
  ci();
  assert.equal(rc, 1, out);
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL gates ${RUN}/job/gates`, `FAIL e2e ${RUN}/job/e2e`]);
  assert.ok(remoteHas("flow/x"), "the branch stays for the next push");
});

test("red on GitHub: a failed job's FAIL line names the gates its annotations name, other annotations ignored", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view(done("failure", [job("gates", "failure"), job("lint", "success")]));
  writeFileSync(join(F, "notes.7"), '[{"message":"Process completed with exit code 1."},{"message":"FAIL public-export"},{"message":"FAIL ts-unit"}]');
  ci();
  assert.equal(rc, 1, out);
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL gates ${RUN}/job/gates (public-export, ts-unit)`]);
});

test("red with no failed job: the run itself is the FAIL line", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view(done("startup_failure", []));
  ci();
  assert.equal(rc, 1, out);
  assert.ok(out.includes(`FAIL run ${RUN} (startup_failure)`), out);
});

// branchRuns(runs, n): the gh run list --branch reply (the nth call's when n is given), gh's JSON shape
const branchRuns = (runs: { id: number; status: string; conclusion?: string; event?: string }[], n?: number) =>
  writeFileSync(join(F, n ? `branch.runs.${n}` : "branch.runs"), JSON.stringify(runs.map((r) => ({ databaseId: r.id, name: "CI", status: r.status, conclusion: r.conclusion ?? "", url: `https://github.com/o/r/actions/runs/${r.id}`, event: r.event }))));
const RUNS = "https://github.com/o/r/actions/runs/";

test("older manual runs on the branch: queued and running ones cancelled after the dispatch; PR, push and newer runs left alone", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  branchRuns([{ id: 57, status: "queued" }, { id: 53, status: "queued", event: "push" }, { id: 52, status: "in_progress", event: "pull_request" },
    { id: 51, status: "queued" }, { id: 50, status: "in_progress" }, { id: 40, status: "completed", conclusion: "success" }]);
  view(done("success", [job("gates", "success")]));
  ci();
  assert.equal(rc, 0, out);
  const calls = ghLog().split("\n").filter((l) => /^(run (list --branch|cancel)|workflow run)/.test(l));
  assert.deepEqual(calls, [
    "workflow run ci.yml --ref flow/x",
    "run list --branch flow/x --workflow ci.yml --event workflow_dispatch --limit 20 --json databaseId,name,status,conclusion,url",
    "run cancel 51", "run cancel 50",
  ]);
  assert.ok(out.includes(`cancelled ${RUNS}51: an older run of flow/x`), out);
});

test("a cancel the forge refuses is one line, not the end", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  branchRuns([{ id: 50, status: "in_progress" }]);
  writeFileSync(join(F, "cancel.rc"), "");
  view(done("success", [job("gates", "success")]));
  ci();
  assert.equal(rc, 0, out);
  assert.ok(out.includes(`gh failed: HTTP 409: Cannot cancel a workflow run that is completed.; ${RUNS}50 not cancelled`), out);
});

test("superseded: its run cancelled while a newer run is on the branch: exit 6, no FAIL, the branch kept", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  branchRuns([], 1);
  branchRuns([{ id: 60, status: "in_progress" }, { id: 55, status: "completed", conclusion: "cancelled" }], 2);
  view(done("cancelled", [job("gates", "cancelled")]));
  ci();
  assert.equal(rc, 6, out);
  assert.equal(out.split("\n").at(-1), `superseded ${RUNS}60`);
  assert.ok(!out.includes("FAIL"), out);
  assert.ok(remoteHas("flow/x"));
});

test("superseded: the newer run listed only at the second read still ends superseded, an interval later", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  branchRuns([], 1);
  branchRuns([{ id: 55, status: "completed", conclusion: "cancelled" }], 2);
  branchRuns([{ id: 61, status: "queued" }, { id: 55, status: "completed", conclusion: "cancelled" }], 3);
  view(done("cancelled", [job("gates", "cancelled")]));
  ci();
  assert.equal(rc, 6, out);
  assert.equal(out.split("\n").at(-1), `superseded ${RUNS}61`);
  assert.equal(readFileSync(join(F, "sleep.log"), "utf8"), "15\n");
});

test("cancelled with no newer run on the branch: FAIL, exit 1, after one more read; a newer PR run does not count", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  branchRuns([{ id: 60, status: "in_progress", event: "pull_request" }, { id: 55, status: "completed", conclusion: "cancelled" }]);
  view(done("cancelled", [job("gates", "cancelled")]));
  ci();
  assert.equal(rc, 1, out);
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL gates ${RUN}/job/gates`]);
  assert.equal(ghLog().split("\n").filter((l) => l.startsWith("run list --branch")).length, 3);
});

test("beside an upstream remote: every list, cancel and dispatch on origin's repository", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH }, "git@github.com:o/r.git");
  git(P, "remote", "add", "upstream", "git@github.com:up/r.git");
  branchRuns([{ id: 50, status: "queued" }]);
  view(done("success", [job("gates", "success")]));
  ci({ GH_TOKEN: "gho_T" });
  assert.equal(rc, 0, out);
  assert.equal(readFileSync(join(F, "repo.log"), "utf8"),
    "workflow run github.com/o/r\nrun list github.com/o/r\nrun cancel github.com/o/r\n");
});

test("no workflow_dispatch: exit 3 no-trigger, nothing pushed or dispatched", () => {
  fresh({ ".github/workflows/ci.yml": "on: [push, pull_request]\n" });
  ci();
  assert.equal(rc, 3, out);
  assert.ok(out.startsWith("no-trigger: ci.yml has no workflow_dispatch trigger"), out);
  assert.ok(!remoteHas("flow/x"));
  assert.ok(!ghLog().includes("workflow run"));
});

test("no CI file: exit 3 no-trigger", () => {
  fresh({});
  ci();
  assert.equal(rc, 3, out);
  assert.ok(out.startsWith("no-trigger: .github/workflows/ci.yml is not at HEAD"), out);
});

test("git.ciWorkflow names the workflow file", () => {
  fresh({ ".github/workflows/gates.yml": "on:\n  workflow_dispatch:\n", ".agent-kit/config.json": '{"git": {"ciWorkflow": "gates.yml"}}\n' });
  view(done("success", [job("gates", "success")]));
  ci();
  assert.equal(rc, 0, out);
  assert.ok(ghLog().includes("workflow run gates.yml --ref flow/x\n"), ghLog());
});

test("a failed run view is retried, not the end of the wait", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view("ERR", "ERR", done("success", [job("gates", "success")]));
  ci({}, "--interval", "5");
  assert.equal(rc, 0, out);
  assert.equal(out.split("\n").filter((l) => l.includes("Bad Gateway")).length, 1, "the error line once");
  assert.ok(out.includes("retrying"), out);
  assert.deepEqual(readFileSync(join(F, "sleep.log"), "utf8").trim().split("\n"), ["5", "5"]);
});

test("a rate limit waits until the reset gh api rate_limit names, then reads again", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  writeFileSync(join(F, "rate"), JSON.stringify({ resources: { core: { remaining: 0, reset: Math.floor(Date.now() / 1000) + 600 } } }));
  view("RATE", done("success", [job("gates", "success")]));
  ci();
  assert.equal(rc, 0, out);
  assert.ok(/rate limit: waiting until \S+ \(\d+ s\)/.test(out), out);
  const waits = readFileSync(join(F, "sleep.log"), "utf8").trim().split("\n").map(Number);
  assert.equal(waits.length, 1, String(waits));
  assert.ok(waits[0] >= 590 && waits[0] <= 610, `waited ${waits[0]} s, the reset is 600 s away`);
  assert.ok(ghLog().includes("api rate_limit\n"), ghLog());
});

test("timeout: exit 2 naming the run", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  view({ status: "in_progress", conclusion: null, url: RUN, jobs: [] });
  ci({}, "--timeout", "0");
  assert.equal(rc, 2, out);
  assert.ok(out.includes(`run ${RUN} is still in_progress`), out);
});

test("gh not authenticated: exit 4, nothing pushed", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  writeFileSync(join(F, "noauth"), "");
  ci();
  assert.equal(rc, 4, out);
  assert.ok(out.includes("gh is not authenticated"), out);
  assert.ok(!remoteHas("flow/x"));
});

test("refused: uncommitted changes, a protected branch, a detached HEAD (exit 5)", () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH });
  writeFileSync(join(P, "new.txt"), "x");
  ci();
  assert.equal(rc, 5, out);
  assert.ok(out.includes("uncommitted changes"), out);
  git(P, "checkout", "-q", "develop");
  ci();
  assert.equal(rc, 5, out);
  assert.ok(out.includes("develop is protected"), out);
  git(P, "checkout", "-q", "--detach", "flow/x");
  ci();
  assert.equal(rc, 5, out);
  assert.ok(out.includes("not on a branch"), out);
  assert.ok(!remoteHas("flow/x"));
});

test("usage: exit 64", () => {
  fresh({});
  ci({}, "--interval", "x");
  assert.equal(rc, 64, out);
  ci({}, "extra");
  assert.equal(rc, 64, out);
});

// GitLab: glab fake replies keyed on the API endpoint (every character outside [A-Za-z0-9._-] turned into _)
const GL = "projects_acme_2Fwidget";
const gl = (key: string, v: unknown) => writeFileSync(join(F, `out.api_${key}`), JSON.stringify(v));
const PIPE = "https://gitlab.com/acme/widget/-/pipelines/77";

test("GitLab red: a new pipeline on the branch; an allowed failure is no FAIL line", () => {
  fresh({ ".gitlab-ci.yml": "test:\n  script: [true]\n" }, "git@gitlab.com:acme/widget.git");
  gl(`${GL}_pipeline_ref_flow_2Fx`, { id: 77, web_url: PIPE });
  gl(`${GL}_pipelines_77`, { id: 77, status: "failed", web_url: PIPE, sha: sha() });
  gl(`${GL}_pipelines_77_jobs_per_page_100`, [
    { name: "test", status: "failed", allow_failure: false, web_url: `${PIPE}/j1` },
    { name: "lint", status: "failed", allow_failure: true, web_url: `${PIPE}/j2` },
  ]);
  ci();
  assert.equal(rc, 1, out);
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("FAIL")), [`FAIL test ${PIPE}/j1`]);
  const log = readFileSync(join(F, "glab.log"), "utf8");
  assert.ok(log.includes(`api --hostname gitlab.com -X POST 'projects/acme%2Fwidget/pipeline?ref=flow%2Fx'`), log);
});

test("GitLab green: exit 0, the remote branch deleted", () => {
  fresh({ ".gitlab-ci.yml": "test:\n  script: [true]\n" }, "git@gitlab.com:acme/widget.git");
  gl(`${GL}_pipeline_ref_flow_2Fx`, { id: 77, web_url: PIPE });
  gl(`${GL}_pipelines_77`, { id: 77, status: "success", web_url: PIPE, sha: sha() });
  gl(`${GL}_pipelines_77_jobs_per_page_100`, [{ name: "test", status: "success", allow_failure: false, web_url: `${PIPE}/j1` }]);
  ci();
  assert.equal(rc, 0, out);
  assert.equal(out.split("\n").at(-1), `green ${sha()} ${PIPE}`);
  assert.ok(!remoteHas("flow/x"));
});

test("GitLab: a running API pipeline of the branch cancelled after the new one", () => {
  fresh({ ".gitlab-ci.yml": "test:\n  script: [true]\n" }, "git@gitlab.com:acme/widget.git");
  writeFileSync(join(F, "out.ci_list"), JSON.stringify([{ id: 70, status: "running", web_url: `${PIPE}0` }, { id: 69, status: "success", web_url: "u" }]));
  gl(`${GL}_pipeline_ref_flow_2Fx`, { id: 77, web_url: PIPE });
  gl(`${GL}_pipelines_77`, { id: 77, status: "success", web_url: PIPE, sha: sha() });
  gl(`${GL}_pipelines_77_jobs_per_page_100`, [{ name: "test", status: "success", allow_failure: false, web_url: `${PIPE}/j1` }]);
  ci();
  assert.equal(rc, 0, out);
  const log = readFileSync(join(F, "glab.log"), "utf8");
  assert.ok(log.includes(`api --hostname gitlab.com -X POST projects/acme%2Fwidget/pipelines/70/cancel\n`), log);
  assert.ok(!log.includes("pipelines/69/cancel"), log);
  assert.ok(log.includes("ci list -R gitlab.com/acme/widget --ref flow/x --source api -P 20 -F json"), log);
  assert.ok(log.indexOf("pipeline?ref=") < log.indexOf("pipelines/70/cancel"), "cancelled after the new pipeline");
});

test("GitLab without .gitlab-ci.yml: exit 3 no-trigger", () => {
  fresh({}, "git@gitlab.com:acme/widget.git");
  ci();
  assert.equal(rc, 3, out);
  assert.ok(out.startsWith("no-trigger: no .gitlab-ci.yml at HEAD"), out);
});

// Hosted overflow: origin on github.com (served by the fake ssh), GH_TOKEN set so ak-forge asks no ssh greeting.
const GH = "git@github.com:acme/widget.git";
const over = (n: number | null) => fresh({ ".github/workflows/ci.yml": DISPATCH, ".agent-kit/config.json": JSON.stringify(n === null ? {} : { git: { ciHostedOverflow: n } }) }, GH);
const busy = (idle = false) => writeFileSync(join(F, "runners"), JSON.stringify({ runners: [{ name: "r1", status: "online", busy: !idle }, { name: "r2", status: "online", busy: true }] }));
// hosted(k): k in-progress runs of the workflow on a GitHub-hosted image, plus one on the self-hosted pool
function hosted(k: number): void {
  const ids = [...Array(k).keys()].map((i) => 900 + i);
  writeFileSync(join(F, "active.in_progress"), JSON.stringify([...ids, 999].map((databaseId) => ({ databaseId }))));
  for (const id of ids) writeFileSync(join(F, `jobs.${id}`), JSON.stringify({ jobs: [{ labels: ["ubuntu-latest"] }] }));
  writeFileSync(join(F, "jobs.999"), JSON.stringify({ jobs: [{ labels: ["self-hosted", "ii-tech-local"] }] }));
}
const TOK = { GH_TOKEN: "t" };
const dispatches = () => ghLog().split("\n").filter((l) => l.startsWith("workflow run"));

test("overflow: an idle self-hosted runner: the default pool, no run lookups", () => {
  over(3); busy(true); hosted(3);
  view(done("success", [job("gates", "success")]));
  ci(TOK);
  assert.equal(rc, 0, out);
  assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x"]);
  assert.ok(ghLog().includes("api orgs/acme/actions/runners"), ghLog());
  assert.ok(!ghLog().includes("--status"), ghLog());
});

for (const k of [0, 2]) {
  test(`overflow: every self-hosted runner busy and ${k} of 3 hosted runs: ubuntu-latest`, () => {
    over(3); busy(); hosted(k);
    view(done("success", [job("gates", "success")]));
    ci(TOK);
    assert.equal(rc, 0, out);
    assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x -f runner=ubuntu-latest"]);
    assert.ok(out.includes(`on a GitHub-hosted runner (${k + 1}/3)`), out);
    assert.ok(!ghLog().includes("platforms"), "never the paid macOS job");
  });
}

test("overflow: every self-hosted runner busy and 3 of 3 hosted runs: the self-hosted pool", () => {
  over(3); busy(); hosted(3);
  view(done("success", [job("gates", "success")]));
  ci(TOK);
  assert.equal(rc, 0, out);
  assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x"]);
  assert.ok(out.includes("3/3 hosted runs"), out);
});

test("overflow: a hosted run refused by billing is dispatched again on the self-hosted pool", () => {
  over(3); busy(); hosted(0);
  writeFileSync(join(F, "notes.7"), JSON.stringify([{ message: "The job was not started because your account's spending limit needs to be increased." }]));
  view(done("failure", [job("gates", "failure", [])]), done("success", [job("gates", "success")]));
  ci(TOK);
  assert.equal(rc, 0, out);
  assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x -f runner=ubuntu-latest", "workflow run ci.yml --ref flow/x"]);
  assert.ok(out.includes("hosted overflow unavailable: The job was not started because your account's spending limit"), out);
  assert.equal(out.split("\n").at(-1), `green ${sha()} ${RUN}`);
});

test("overflow: a workflow without the runner input: the self-hosted pool", () => {
  over(3); busy(); hosted(0);
  writeFileSync(join(F, "noinput"), "");
  view(done("success", [job("gates", "success")]));
  ci(TOK);
  assert.equal(rc, 0, out);
  assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x -f runner=ubuntu-latest", "workflow run ci.yml --ref flow/x"]);
  assert.ok(out.includes('hosted overflow unavailable: HTTP 422: Unexpected inputs provided'), out);
});

test("overflow: the runners cannot be read: the self-hosted pool", () => {
  over(3); busy(); writeFileSync(join(F, "runners.rc"), "");
  view(done("success", [job("gates", "success")]));
  ci(TOK);
  assert.equal(rc, 0, out);
  assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x"]);
});

for (const n of [null, 0]) {
  test(`overflow: git.ciHostedOverflow ${n === null ? "absent" : "0"}: never hosted, the runners never read`, () => {
    over(n); busy(); hosted(0);
    view(done("success", [job("gates", "success")]));
    ci(TOK);
    assert.equal(rc, 0, out);
    assert.deepEqual(dispatches(), ["workflow run ci.yml --ref flow/x"]);
    assert.ok(!ghLog().includes("orgs/"), ghLog());
  });
}

// The GitHub App: the token endpoint runs in its own process (ak-branch-ci runs synchronously here), logging each request
// line to $FAKE/api.log; the gh stub logs each run view's GH_TOKEN to $FAKE/tok.log and refuses the app's token there
// while $FAKE/deny exists.
const SERVER = join(tmp, "api.mjs");
writeFileSync(SERVER, `import { createServer } from "node:http"; import { appendFileSync, writeFileSync } from "node:fs";
const [log, portFile] = process.argv.slice(2);
const s = createServer((req, res) => { appendFileSync(log, req.method + " " + req.url + "\\n"); res.setHeader("content-type", "application/json");
  if (req.url === "/app") return res.end('{"slug":"ci-runners"}'); res.statusCode = 201; res.end('{"token":"ghs_APPTOKEN"}'); });
s.listen(0, "127.0.0.1", () => writeFileSync(portFile, String(s.address().port)));`);
async function withApp(fn: (env: Record<string, string>) => void): Promise<void> {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  writeFileSync(join(F, "app.pem"), pem);
  writeFileSync(join(F, "app.env"), "APP_ID=777\nINSTALLATION_ID=42\n");
  const port = join(F, "port");
  const srv = spawn(process.execPath, [SERVER, join(F, "api.log"), port], { stdio: "ignore" });
  try {
    for (let i = 0; i < 100 && !existsSync(port); i++) await new Promise((ok) => setTimeout(ok, 50));
    fn({ GITHUB_API_URL: `http://127.0.0.1:${readFileSync(port, "utf8")}` });
  } finally {
    srv.kill();
  }
}
const appRepo = () => {
  fresh({ ".github/workflows/ci.yml": DISPATCH }, GH);
  writeFileSync(join(P, ".agent-kit/config.local.json"), JSON.stringify({ git: { ciApp: { envFile: join(F, "app.env"), keyFile: join(F, "app.pem") } } }));
  git(P, "add", ".");
  git(P, "commit", "-q", "-m", "app");
};
const posts = () => readFileSync(join(F, "api.log"), "utf8").split("\n").filter((l) => l.startsWith("POST")).length;
const toks = () => readFileSync(join(F, "tok.log"), "utf8").trim().split("\n");

test("app: one token minted for the whole wait, every run view as the app", async () => {
  appRepo();
  view({ status: "queued", conclusion: null, url: RUN, jobs: [] }, { status: "in_progress", conclusion: null, url: RUN, jobs: [] }, done("success", [job("gates", "success")]));
  await withApp((env) => ci(env));
  assert.equal(rc, 0, out);
  assert.equal(posts(), 1);
  assert.deepEqual(toks(), ["ghs_APPTOKEN", "ghs_APPTOKEN", "ghs_APPTOKEN"]);
});

test("app: a refused token is minted once more, then every call is the login's", async () => {
  appRepo();
  writeFileSync(join(F, "deny"), "");
  view({ status: "queued", conclusion: null, url: RUN, jobs: [] }, { status: "in_progress", conclusion: null, url: RUN, jobs: [] }, done("success", [job("gates", "success")]));
  await withApp((env) => ci(env));
  assert.equal(rc, 0, out);
  assert.equal(posts(), 2);
  assert.deepEqual(toks(), ["ghs_APPTOKEN", "unset", "ghs_APPTOKEN", "unset", "unset"]);
});

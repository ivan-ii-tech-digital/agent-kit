// ak-pr-wait: waits for a PR's checks and ends with one verdict line an agent acts on (merge-pr Step 2).
// Usage: ak-pr-wait <PR> [--interval <s>] [--timeout <s>] [--sync]   (defaults: 15 s, 1800 s)
// Each poll runs the sibling `ak-forge pr view <PR>` (state, mergeCommit), then `ak-forge pr checks <PR>`.
// Prints a line only when the state changes, so a background run's tail is the verdict. Never merges.
// Exit: 0 green (all pass/skipping, re-read after 30 s; "green: <n>/<n> checks at <headSha>", the head the PR view read
//       before and after those checks: merge-pr merges only that sha), 1 a check failed or was cancelled (FAIL <name> <link>;
//       a failed GitHub Actions job adds " (<gate>, …)" when its annotations name failed gates: _git-common's failedGates),
//       2 timeout (the pending names), 3 no checks after a 60 s wait ("workflows match this change (<files>), but none
//       started" when the head's GitHub Actions workflows would run, else "CI has not started"), 4 gh missing, not authenticated or failing,
//       5 merged meanwhile (with --sync: ak-git-sync next to this script ran and succeeded), 6 closed without merge,
//       7 merged but --sync's ak-git-sync failed, 8 every pending check is a manual job that blocks the pipeline
//       (GitLab; "manual job <names> blocks the pipeline"), 9 no checks after a 60 s wait and none expected: every GitHub
//       Actions workflow at the head skips this PR by its events or filters ("no checks expected at <headSha>: …";
//       merge-pr asks before merging), 64 usage. The CLI named in messages (gh or glab) comes from
//       `ak-forge which`; exit 4 also covers an unset or invalid forge (ak-forge's own line).
// --sync on a merged PR first deletes its remote head branch (GitHub auto-delete stays off: a promotion PR's head is
// develop): kept when protected (git.branches.protected, .development, .production, release/*), a fork, already
// gone, or its tip is no longer headSha; prints `deleted remote branch <head>` or `kept remote branch <head>: <why>`.
// A failed delete does not change the exit code.
// AK_PR_WAIT_SLEEP_LOG (tests): each wait appends its seconds to that file and lasts 0.05 s instead.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, at, run, runBin, text } from "../lib.ts";
import { workflowRuns } from "./_ci-expect.ts";
import { type Ctx, deleteRemoteHead, failedGates, gitDefaults, isProtected } from "./_git-common.ts";

const say = (s: string) => process.stdout.write(`${s}\n`);
const usage = (): never => {
  process.stderr.write("usage: ak-pr-wait <PR> [--interval <s>] [--timeout <s>] [--sync]\n");
  process.exit(64);
};
let pr = "";
let interval = "15";
let timeout = "1800";
let sync = false;
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i++) {
  if (a[i] === "--interval" || a[i] === "--timeout") {
    if (i + 1 >= a.length) usage();
    if (a[i] === "--interval") interval = a[++i];
    else timeout = a[++i];
  } else if (a[i] === "--sync") sync = true;
  else if (pr) usage();
  else pr = a[i];
}
if (![pr, interval, timeout].every((v) => /^[0-9]+$/.test(v))) usage();
const here = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin");
const forge = (...args: string[]) => runBin(path.join(here, "ak-forge"), args);
// jq's "\(x)" of a JSON value, and join's element (null is "")
const str = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? null));
const joined = (v: unknown) => (v == null ? "" : str(v));

const [kind, host] = forge("which").stdout.split("\n")[0].split(/\s+/);
const [cli, cliName, login] = kind === "gitlab" ? ["glab", "GitLab CLI", `glab auth login --hostname ${host}`] : ["gh", "GitHub CLI", "gh auth login"];
const need = `ak-doctor requirement '${cli} present': install the ${cliName} and run ${login}`;
const auth = forge("auth");
if (auth.status === 3) (say(`${cli} not found; ${need}`), process.exit(4));
if (auth.status === 5) (say(auth.stderr.split("\n")[0].replace(/^ak-forge: /, "")), process.exit(4));
if (auth.status !== 0) (say(`${cli} is not authenticated; ${need}`), process.exit(4));

// shortcut: any gh/glab error ends the wait (exit 4), no retry; add retries if transient API errors show up in practice.
const ghLine = (stderr: string) => stderr.split("\n")[0].replace(/^ak-forge: /, ""); // the CLI's error line from ak-forge
const ghFail = (stderr: string): never => (say(`${cli} failed: ${ghLine(stderr)}`), process.exit(4));
const parse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

const log = process.env.AK_PR_WAIT_SLEEP_LOG;
const start = Date.now();
const elapsed = () => Math.floor((Date.now() - start) / 1000);
function wait(s: number): void {
  if (log) fs.appendFileSync(log, `${s}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, log ? 50 : s * 1000);
}

// checks(): the checks array; any other output is a forge failure, never "no pending checks"
function checks(): Record<string, unknown>[] {
  const r = forge("pr", "checks", pr);
  if (r.status !== 0) ghFail(r.stderr);
  const json = r.stdout.replace(/\n+$/, "");
  const v = parse(json);
  if (!Array.isArray(v)) (say(`${cli} failed: pr checks returned no checks list: ${json.slice(0, 80)}`), process.exit(4));
  return v as Record<string, unknown>[];
}

// deleteHead(): the merged PR's remote head branch goes, unless protected, a fork, gone or moved since the merge
function deleteHead(): void {
  const r = forge("pr", "view", pr);
  if (r.status !== 0) return void say(`kept remote branch: ${cli} failed: ${ghLine(r.stderr)}`);
  const v = parse(r.stdout);
  const [head, oid, cross] = `${str(at(v, "head"))} ${str(at(v, "headSha"))} ${str(at(v, "crossRepo"))}`.split(" ");
  if (!/^[A-Za-z0-9._/-]+$/.test(head)) return void say(`kept remote branch ${head}: the name holds shell characters`);
  if (cross !== "false") return void say(`kept remote branch ${head}: the PR comes from a fork`);
  const primary = /^worktree (.*)$/m.exec(run("git", ["worktree", "list", "--porcelain"]).stdout)?.[1] ?? "";
  const pb = at(akConfig(primary), "git", "branches", "protected");
  const c: Ctx = { primary, protected: Array.isArray(pb) ? pb.map(text) : [], ...gitDefaults(primary, primary) };
  if (isProtected(head, c)) return void say(`kept remote branch ${head}: protected`);
  say(deleteRemoteHead(head, oid, false));
}

let sha = "";
let view: unknown;
// state(): merged or closed by hand meanwhile: that verdict wins over the checks; sets sha, the head it read
function state(): void {
  const r = forge("pr", "view", pr);
  if (r.status !== 0) ghFail(r.stderr);
  const v = parse(r.stdout);
  view = v;
  sha = text(at(v, "headSha"));
  const st = str(at(v, "state"));
  const mc = at(v, "mergeCommit");
  if (st.startsWith("MERGED")) {
    say(`merged: ${(mc == null || mc === false ? "" : str(mc)).slice(0, 7)}`);
    if (!sync) process.exit(5);
    deleteHead();
    const s = runBin(path.join(here, "ak-git-sync"), []);
    const out = (s.stdout + s.stderr).replace(/\n+$/, "");
    if (out) say(out.split("\n").slice(-20).join("\n"));
    if (s.status === 0) process.exit(5);
    say(`sync failed: ak-git-sync exited ${s.status ?? 127}`);
    process.exit(7);
  }
  if (st.startsWith("CLOSED")) (say("closed without merge"), process.exit(6));
}

// expected(): with no checks, the head's GitHub Actions workflows that run for this PR (their files, comma-joined), false
// when none does, "" when that cannot be told (GitLab, the head not in this clone, a workflow outside what
// _ci-expect reads, a failed diff).
function expected(): string | false {
  if (kind !== "github" || !/^[0-9a-f]{7,64}$/.test(sha) || run("git", ["cat-file", "-e", `${sha}^{commit}`]).status !== 0) return "";
  const d = forge("pr", "diff", pr, "--name-only");
  if (d.status !== 0) return "";
  const p = { files: d.stdout.split("\n").filter(Boolean), base: text(at(view, "base")), head: text(at(view, "head")) };
  const wfs = run("git", ["ls-tree", "--name-only", sha, ".github/workflows/"]).stdout.split("\n").filter((f) => /\.ya?ml$/.test(f));
  const runs = wfs.map((f) => [f, workflowRuns(run("git", ["show", `${sha}:${f}`]).stdout, p)] as const);
  const yes = runs.filter(([, r]) => r === true).map(([f]) => f);
  if (yes.length) return yes.join(", ");
  return runs.some(([, r]) => r === undefined) ? "" : false;
}

// gates(link): a failed GitHub Actions job's " (<gate>, …)" from its annotations (one call, only once a check failed)
function gates(link: string): string {
  const job = /\/actions\/runs\/[0-9]+\/job\/([0-9]+)/.exec(link)?.[1];
  const n = job ? forge("run", "notes", job) : undefined;
  return n?.status === 0 ? failedGates(n.stdout) : "";
}

let last = "";
let emptyWaited = false;
const once = (s: string) => {
  if (s !== last) say(s);
  last = s;
};
for (;;) {
  state();
  const all = checks();
  const total = all.length;
  if (total === 0) {
    if (emptyWaited) {
      const e = expected();
      if (e === false) (say(`no checks expected at ${sha}: no GitHub Actions workflow runs for this change (its events or filters skip it)`), process.exit(9));
      say(e ? `no checks: workflows match this change (${e}), but none started; see the forge's status page` : "no checks: CI has not started");
      process.exit(3);
    }
    once("no checks yet: re-reading in 60 s");
    emptyWaited = true;
    wait(60);
    continue;
  }
  const fails = all
    .filter((x) => x.bucket === "fail" || x.bucket === "cancel")
    .map((x) => `FAIL ${str(x.name)} ${str(x.link)}${x.bucket === "cancel" ? " (cancelled)" : gates(str(x.link))}`);
  if (fails.length) (say(fails.join("\n")), process.exit(1));
  const pending = all.filter((x) => x.bucket !== "pass" && x.bucket !== "skipping");
  if (pending.length && pending.every((x) => x.blocking === true)) {
    const m = pending.filter((x) => x.held !== true);
    const blocked = (m.length ? m : pending).map((x) => joined(x.name)).join(", ");
    if (blocked) (say(`manual job ${blocked} blocks the pipeline`), process.exit(8));
  }
  const names = pending.map((x) => joined(x.name)).join(", ");
  if (!pending.length) {
    if (last === "settle") {
      // green only for the head both views around these checks name
      const seen = sha;
      state();
      if (!sha) (say(`${cli} failed: pr view printed no head sha`), process.exit(4));
      if (sha === seen) (say(`green: ${total}/${total} checks at ${sha}`), process.exit(0));
      once(`head moved to ${sha}: re-reading its checks`);
      continue;
    }
    say(`all ${total} pass: re-reading in 30 s for late checks`);
    last = "settle";
    wait(30);
    continue;
  }
  once(`pending: ${names} (${pending.length}/${total})`);
  if (elapsed() >= Number(timeout)) (say(`timeout after ${elapsed()} s; still pending: ${names}`), process.exit(2));
  wait(Number(interval));
}

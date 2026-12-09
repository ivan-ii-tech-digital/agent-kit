// Run every qualityGates.ci gate from .agent-kit/config.json in order, CI-parity, continuing past
// failures. Consecutive gates marked "parallel": true form a group that runs AK_PARALLEL_JOBS at a time
// (default: half the CPUs; 1 = serial), each buffered and printed whole in config order; an unmarked gate
// runs alone, after everything before it. Each gate's command string runs in bash from the
// config directory. Output is compact (a pass is one line, a failure its last 30 lines plus the log path)
// when Claude Code runs it (CLAUDECODE=1) with stdout not a TTY; AK_CHECK_OUTPUT=compact|full forces either (the old
// AK_COMPACT_QUALITY_LOGS=1 and AK_VERBOSE=1 still do, with a warning). Exit codes never change. If a change set (vs the development branch, plus the
// working tree) contains only files matching the qualityGates.skipChecksWhenOnly globs (the kit default's list unless the project sets its own), the full
// checks are skipped: CI on the PR remains the authoritative full run.
// --changed-files prints that change set instead (one path per line, exit 1 when empty); --base <ref> takes
// the merge-base with <ref> (origin/<ref> first) instead of the development branch's; --checklists prints
// `<glob>\t<checklist>\t<n matched>` per review.pathChecklists entry the change set touches.
// --stop runs the qualityGates.endOfTurn gates (and qualityGates.formatCheck) on that change set instead, with
// no time limit, and keeps the result as a stamp for the current file state, which the Stop hook reads;
// --stamp prints that stamp's path (see "--stop / --stamp" below).
// --changed runs only the qualityGates.ci gates the change set touches (since --base <ref>, or the list in
// --files <file>, one path per line): a gate with a `paths` glob list runs when a changed file matches one, else it
// is skipped; a gate without `paths` runs as in the full run (the skip rule included). No stamp, no lock.
// The full run and --changed (not with --files) also run the weakened-tests step (hooks.weakenedTests): one
// summary line (PASS, FAIL when "strict" finds any, SKIP without a merge-base) and the findings block after the count
// line; with no config or no CI gates only the block, before that early exit's line. Never under docsOnly's skip.
// A gate marked "network": true adds " (needs the network)" to its FAIL line, and the skip rule never skips it while a
// changed file matches its `paths` (a requirements.txt fix still runs the dependency audit).
// On GitHub Actions (GITHUB_ACTIONS=true) the run ends with one `::error title=<gate>::FAIL <gate>` annotation per failed
// gate (_compact's gateAnnotations: past 10, the 10th holds the rest), which ak-pr-wait and ak-branch-ci read.
// Usage: ak-check-all [--stop | --stamp | --changed-files [--base <ref>] [--checklists] | --changed [--base <ref> | --files <file>]]
import { spawn, spawnSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { akConfig, alive, at, branches, configDir, git, bashBin, hookMode, pathChecklists, pretty, startTime, text, tmpDir, truthy } from "../lib.ts";
import { compactMode, gateAnnotations, runGate } from "./_compact.ts";
import { BUDGET, findings, globNotice, mergeBase, NOTE, pathGlobRe as globRe, render, testGlobs, visible } from "../weakened-tests.ts";

const say = (fd: number, s: string | Buffer): void => void (typeof s === "string" ? fs.writeSync(fd, s) : fs.writeSync(fd, s));
const exists = (p: string): boolean => fs.existsSync(p);
const isFile = (p: string): boolean => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const nap = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const cat = (p: string): string => {
  try {
    return fs.readFileSync(p, "utf8").replace(/\n+$/, "");
  } catch {
    return "";
  }
};
// rows(v): jq's `.[]?` over a config value: an array's items, an object's values, nothing else.
const rows = (v: unknown): unknown[] => (Array.isArray(v) ? v : v !== null && typeof v === "object" ? Object.values(v) : []);
const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");

const usage = (): never => {
  say(2, "usage: ak-check-all [--stop | --stamp | --changed-files [--base <ref>] [--checklists] | --changed [--base <ref> | --files <file>]]\n");
  process.exit(2);
};
let changed = false;
let baseRef = "";
let checklists = false;
let stop = false;
let stampOnly = false;
let changedRun = false;
let filesArg = "";
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--changed-files") changed = true;
  else if (argv[i] === "--stop") stop = true;
  else if (argv[i] === "--changed") changedRun = true;
  else if (argv[i] === "--files" && argv[i + 1]) filesArg = argv[++i];
  else if (argv[i] === "--stamp") stampOnly = true;
  else if (argv[i] === "--checklists") checklists = true;
  else if (argv[i] === "--base" && argv[i + 1]) baseRef = argv[++i];
  else usage();
}
if ((!changed && !changedRun && baseRef) || (!changed && checklists) || (!changedRun && filesArg)) usage();
if ((baseRef && filesArg) || Number(changed) + Number(changedRun) + Number(stop) + Number(stampOnly) > 1) usage();

// base(root, ref): the merge-base, computed once per run (the change set and the weakened-tests step share it).
const bases = new Map<string, ReturnType<typeof mergeBase>>();
const base = (root: string, ref: string): ReturnType<typeof mergeBase> => {
  if (!bases.has(`${root}\0${ref}`)) bases.set(`${root}\0${ref}`, ref ? mergeBase(root, ref, Infinity) : undefined);
  return bases.get(`${root}\0${ref}`);
};
// changeSet(root, ref): the paths changed since the merge-base of HEAD with origin/<ref> (else <ref>), plus the working
// tree: uncommitted changes and untracked files one by one, paths raw as git stores them, byte-sorted and unique;
// undefined when no base is found.
function changeSet(root: string, ref: string): string[] | undefined {
  const b = base(root, ref);
  if (!b) return undefined;
  const all = [
    ...lines(git(["-c", "core.quotePath=false", "-C", root, "diff", "--name-only", b.sha, "--"]).stdout),
    ...lines(git(["-c", "core.quotePath=false", "-C", root, "ls-files", "--others", "--exclude-standard", "--full-name", "--", ":/"]).stdout),
  ];
  return [...new Set(all)].sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y)));
}
// devBranch(root): git.branches.development, else origin/HEAD, else the first protected name (no glob), else main
const devBranch = (root: string): string => branches(akConfig(root), root).development;
const toplevel = (): string | undefined => {
  const r = git(["rev-parse", "--show-toplevel"]);
  return r.status === 0 ? r.stdout.replace(/\n$/, "") : undefined;
};

// weakened(root): the weakened-tests step: its summary line, the block printed after the count line, and whether it fails
// the run ("strict" with a finding). The config comes from root, the scan from root's checkout top level (a config may
// sit in a package folder below it), under the Stop check's budget. SKIP reasons are fixed phrases (never git's text: a
// remote URL can hold a token).
function weakened(root: string): { line?: string; block?: string; notes?: string; fail: boolean } {
  const mode = hookMode("weakenedTests", root).mode;
  if (mode === "off") return { fail: false };
  const { res, bad } = testGlobs(at(akConfig(root), "qualityGates", "testFiles"));
  const notes = bad.map(([g, why]) => `${globNotice(g, why)}\n`).join("");
  const ref = baseRef || devBranch(root);
  const top = git(["-C", root, "rev-parse", "--show-toplevel"]).stdout.replace(/\n$/, "") || root;
  const mb = base(top, ref);
  if (!mb) return { line: `SKIP weakened-tests (no merge-base with ${visible(ref || "?")})`, notes, fail: false };
  const deadline = Date.now() + BUDGET;
  const f = findings(top, mb.sha, res, deadline);
  if (!f) return { line: `SKIP weakened-tests (${Date.now() > deadline ? "over the 10 s budget" : "cannot read the change set"})`, notes, fail: false };
  const skipped = f.over.length + f.unreadable.length;
  if (!f.findings.length && !skipped) return { line: "PASS weakened-tests", notes, fail: false };
  const hard = f.findings.filter((x) => x.kind !== NOTE).length; // a replaced test is a note (decision 48): never a failure
  const fail = mode === "strict" && (hard > 0 || f.broke.length > 0); // a file this change broke fails too (decision 58)
  const replaced = f.findings.length - hard;
  return {
    notes,
    line: fail
      ? "FAIL weakened-tests"
      : hard
        ? `PASS weakened-tests (${hard} findings, report only)`
        : replaced
          ? `PASS weakened-tests (${replaced} replaced)`
          : `PASS weakened-tests (${skipped} not checked)`,
    block: render(fail ? "ci-strict" : "ci-report", [{ base: mb.label, findings: f.findings, over: f.over, unreadable: f.unreadable, broke: f.broke }]),
    fail,
  };
}
const stepRuns = !stop && !stampOnly && !(changedRun && filesArg);
// earlyExit(root, msg): a run with no gates still runs the step: its block (no summary line), then msg; strict findings exit 1.
function earlyExit(root: string | undefined, msg: string): never {
  const w: ReturnType<typeof weakened> = root && stepRuns ? weakened(root) : { fail: false };
  if (w.notes) say(1, w.notes);
  if (w.block) say(1, `${w.block}\n`);
  say(1, msg);
  process.exit(w.fail ? 1 : 0);
}

if (changed) {
  const root = configDir() ?? toplevel();
  if (!root) {
    say(2, "ak-check-all: not in a git repository\n");
    process.exit(2);
  }
  const ref = baseRef || devBranch(root);
  const files = changeSet(root, ref);
  if (!files) {
    say(2, `ak-check-all: no merge-base with '${ref || "?"}': pass --base <ref> (or set git.branches.development)\n`);
    process.exit(2);
  }
  if (files.length === 0) {
    say(2, "ak-check-all: empty change set\n");
    process.exit(1);
  }
  if (!checklists) {
    say(1, files.map((f) => `${f}\n`).join(""));
    process.exit(0);
  }
  // Same glob syntax and case-insensitivity as skipChecksWhenOnly; a glob that cannot compile is listed with n "?".
  for (const [g, v] of pathChecklists(akConfig(root))) {
    const list = typeof v === "string" ? v : JSON.stringify(v);
    const re = globRe(g);
    if (!re) {
      say(2, `ak-check-all: cannot read pathChecklists glob '${g}'; open its checklist by hand\n`);
      say(1, `${g}\t${list}\t?\n`);
      continue;
    }
    const n = files.filter((f) => re.test(f)).length;
    if (n) say(1, `${g}\t${list}\t${n}\n`);
  }
  process.exit(0);
}

let root = configDir();
if (!root) {
  if (stampOnly) process.exit(1);
  earlyExit(toplevel(), "agent-kit: no quality gates configured\n");
}

// stateHash(top): one hash of the file state of the checkout at top, cheap and with no git object, index or file
// written: the HEAD tree, the binary diff of every tracked path against it (staged and unstaged), each untracked,
// non-ignored file's name and blob hash, and the stop-gate config (config.local.json is ignored).
function stateHash(top: string): string {
  const bytes = (args: string[], input?: string): Buffer =>
    spawnSync("git", ["-C", top, ...args], { input, maxBuffer: 1 << 30, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"] }).stdout ?? Buffer.alloc(0);
  const base = git(["-C", top, "rev-parse", "-q", "--verify", "HEAD^{tree}"]).stdout.trim() || bytes(["hash-object", "-t", "tree", "--stdin"], "").toString().trim();
  const u = bytes(["ls-files", "-z", "-o", "--exclude-standard"]).toString().split("\0").filter((f) => f && isFile(path.join(top, f)));
  const parts = [Buffer.from(`${base}\n`), bytes(["diff", "--binary", "--no-color", "--no-ext-diff", "--no-textconv", base, "--"])];
  if (u.length) parts.push(Buffer.from(u.map((f) => `${f}\0`).join("")), bytes(["hash-object", "--stdin-paths"], u.map((f) => `${f}\n`).join("")));
  // only a project with its own config hashes its stop-gate settings (the kit default is the same for every project)
  const qg = at(akConfig(top), "qualityGates");
  if (configDir(top) !== undefined && (qg === undefined || (typeof qg === "object" && !Array.isArray(qg))))
    parts.push(Buffer.from(`${JSON.stringify({ stop: at(qg, "endOfTurn") ?? null, formatCheck: at(qg, "formatCheck") ?? null })}\n`));
  const data = Buffer.concat(parts);
  return crypto.createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex"); // git hash-object --stdin
}

// --- --stop / --stamp: one background run per file state, its result kept for the Stop hook ---
// The stamp is <primary checkout>/.agent-kit/state/checks/<state hash>.json, {result: "pass" | "fail", failed:
// [gate names], log}, with the run's output in <hash>.log; <hash>.lock holds "<pid> <start time>" while a run goes. The
// primary checkout holds them (as ak-state does its files): the lead, its agents in other worktrees and the
// Stop hook read one folder, and a stamp outlives the agent that started the run.
if ((stop || stampOnly) && !process.env.AK_CHECK_ALL_PARENT) {
  const top = toplevel();
  if (!top) {
    say(2, "ak-check-all: --stop and --stamp need a git checkout\n");
    process.exit(2);
  }
  const primary = /^worktree (.*)$/m.exec(git(["-C", top, "worktree", "list", "--porcelain"]).stdout)?.[1] ?? "";
  const dir = `${primary}/.agent-kit/state/checks`;
  const hash = stateHash(top);
  const [stamp, lock, log] = [`${dir}/${hash}.json`, `${dir}/${hash}.lock`, `${dir}/${hash}.log`];
  if (stampOnly) {
    say(1, `${stamp}\n`);
    process.exit(0);
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    process.exit(1);
  }
  // The folder ignores itself, so a stamp never changes the file state it describes.
  if (!exists(`${dir}/.gitignore`)) fs.writeFileSync(`${dir}/.gitignore`, "*\n");
  // A stamp only serves the file state it hashes, which the next edit replaces; one older than 24 hours is dead
  // (a lost one costs a single gate run), so the folder stays a handful of files.
  for (const f of fs.readdirSync(dir)) {
    const st = fs.statSync(`${dir}/${f}`, { throwIfNoEntry: false });
    if (f !== ".gitignore" && st?.isFile() && Date.now() - st.mtimeMs > 86400000) fs.rmSync(`${dir}/${f}`, { force: true });
  }
  // The lock is written whole, then linked into place (atomic, fails when it exists). A second caller waits
  // for the pid in it, then reuses its stamp; a lock whose pid is dead, or now names a process started at another
  // time (the pid was reused), is stale and is taken over. A lock without a start time (no ps) checks the pid.
  const held = (s: string): [string, string] => {
    const m = /^\s*(\S*)\s*(.*?)\s*$/s.exec(s) as RegExpExecArray;
    return [m[1], m[2]];
  };
  const mine = `${lock}.${process.pid}`;
  fs.writeFileSync(mine, `${process.pid} ${startTime(process.pid)}\n`);
  const link = (): boolean => {
    try {
      fs.linkSync(mine, lock);
      return true;
    } catch {
      return false;
    }
  };
  let waited = false;
  while (!isFile(stamp) && !link()) {
    const h = cat(lock);
    const [pid, pst] = held(h);
    if (pid && alive(pid) && (!pst || startTime(pid) === pst)) {
      if (!waited) say(1, `ak-check-all: pid ${pid} is running the stop gates for these files; waiting for it (${log})\n`);
      waited = true;
      await sleep(1000);
    } else if (pid && cat(lock) === h) {
      // shortcut: a caller that takes the lock between this read and the rm loses it; both then run the gates (same stamp)
      fs.rmSync(lock, { force: true });
      say(1, `ak-check-all: took over the stale lock of pid ${pid} (no longer running, or the pid now names another process)\n`);
    }
  }
  fs.rmSync(mine, { force: true });
  if (isFile(stamp)) {
    if (held(cat(lock))[0] === String(process.pid)) fs.rmSync(lock, { force: true });
    try {
      say(1, fs.readFileSync(log));
    } catch {
      // no log
    }
    say(1, `ak-check-all: reused the result for these files (${stamp}; delete it to run again)\n`);
    let result: unknown;
    try {
      result = at(JSON.parse(fs.readFileSync(stamp, "utf8")), "result");
    } catch {
      // unreadable: not a pass
    }
    process.exit(result === "pass" ? 0 : 1);
  }
  const caller = process.ppid;
  let grp = 0;
  // killGroup: TERM to every process left in the gates' group (a test server, a worker), KILL 5 s later.
  const killGroup = (): void => {
    if (!grp) return;
    try {
      process.kill(-grp, "SIGTERM");
    } catch {
      return;
    }
    for (let i = 0; i < 10; i++) {
      try {
        process.kill(-grp, 0);
      } catch {
        return;
      }
      nap(500);
    }
    try {
      process.kill(-grp, "SIGKILL");
    } catch {
      // gone
    }
  };
  process.on("exit", () => {
    killGroup();
    fs.rmSync(lock, { force: true });
  });
  process.on("SIGTERM", () => process.exit(143));
  process.on("SIGINT", () => process.exit(130));
  process.on("SIGHUP", () => process.exit(129));
  say(1, `ak-check-all: running the stop gates for these files; output: ${log}\n`);
  // detached: the child (which runs the gates) and everything it starts get a process group of their own.
  const out = fs.openSync(log, "w");
  const child = spawn(process.execPath, [process.argv[1], "--stop"], {
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, AK_CHECK_ALL_PARENT: String(process.pid), AK_CHECK_ALL_FILES: `${dir}/${hash}.files` },
  });
  fs.closeSync(out);
  grp = child.pid ?? 0;
  const rc = await new Promise<number>((resolve) => {
    child.on("error", () => resolve(127));
    child.on("exit", (code, sig) => resolve(code ?? 128 + (sig ? (os.constants.signals[sig] ?? 0) : 0)));
    setInterval(() => {
      if (alive(caller)) return;
      say(2, `ak-check-all: the caller (pid ${caller}) is gone; stopped the gates\n`);
      process.exit(129);
    }, 1000).unref();
  });
  // Gate names from the last summary only: a gate's own output may hold FAIL lines (jest does).
  const summary = cat(log).split("\n");
  const last = summary.lastIndexOf("=== summary");
  const failed = last < 0 ? [] : summary.slice(last + 1).filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5)).filter(Boolean);
  fs.writeFileSync(`${stamp}.${process.pid}`, pretty({ result: rc === 0 ? "pass" : "fail", failed, log }));
  fs.renameSync(`${stamp}.${process.pid}`, stamp);
  say(1, fs.readFileSync(log));
  if (stateHash(top) !== hash)
    say(1, "ak-check-all: files changed during the run (an edit, or a gate writing files git does not ignore); the Stop hook asks for a new run\n");
  process.exit(rc);
}

let gates: unknown[];
if (stop) {
  // The child of a --stop run, leader of the gates' process group. A watchdog kills all of it when the parent dies
  // without its exit handler (SIGKILL): TERM to the group (this process ignores it), KILL 5 s later.
  const parent = process.env.AK_CHECK_ALL_PARENT as string;
  setInterval(() => {
    if (alive(parent)) return;
    process.on("SIGTERM", () => {});
    try {
      process.kill(0, "SIGTERM");
    } catch {
      // the group is gone
    }
    nap(5000); // blocks: no further gate starts
    try {
      process.kill(0, "SIGKILL");
    } catch {
      // the group is gone
    }
    process.exit(129);
  }, 1000).unref();
  // Gates run from the checkout root, where the changed paths resolve (a worktree may use a config above it).
  root = toplevel() ?? root;
  const cfg = akConfig(root);
  gates = rows(at(cfg, "qualityGates", "endOfTurn"));
  // The changed files are the change set, else (no base branch) the working tree's changes; deleted ones are left out.
  const files = changeSet(root, devBranch(root)) ?? [
    ...lines(git(["-c", "core.quotePath=false", "-C", root, "diff", "--name-only", "HEAD", "--"]).stdout),
    ...lines(git(["-c", "core.quotePath=false", "-C", root, "ls-files", "-o", "--exclude-standard"]).stdout),
  ];
  const list = files.filter((f) => isFile(path.join(root as string, f))).map((f) => `${f}\n`).join("");
  if (!list) {
    say(1, "ak-check-all: no changed files; nothing for the stop gates to check\n");
    process.exit(0);
  }
  const listFile = process.env.AK_CHECK_ALL_FILES as string;
  fs.writeFileSync(listFile, list);
  process.env.AK_EDITED_FILES_FILE = listFile;
  const sh = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`; // jq's @sh
  const bytes = Buffer.byteLength(list);
  if (bytes <= 100000) process.env.AK_EDITED_FILES = list;
  else {
    // One environment string over 128 KB makes exec fail (E2BIG): a gate that reads AK_EDITED_FILES fails with the
    // cause instead; one that reads only AK_EDITED_FILES_FILE runs as usual.
    const msg = `not run: the ${lines(list).length} changed paths (${bytes} bytes) are over the 100000-byte limit for AK_EDITED_FILES (the OS refuses one environment variable over 128 KB); read the list from AK_EDITED_FILES_FILE=${listFile} instead`;
    const usesEnv = (g: unknown): boolean => /AK_EDITED_FILES(?!_FILE)/.test(text(at(g, "run")));
    gates = gates.map((g) => (usesEnv(g) ? { ...(g as object), run: `echo ${sh(msg)}; exit 1` } : g));
  }
  const fmt = text(at(cfg, "qualityGates", "formatCheck"));
  if (fmt) gates.push({ name: "formatCheck", run: `tr '\\n' '\\0' <"$AK_EDITED_FILES_FILE" | xargs -0 bash -c ${sh(`${fmt} "$@"`)} formatCheck` });
} else gates = rows(at(akConfig(root), "qualityGates", "ci"));
if (gates.length === 0) earlyExit(stop ? undefined : root, "agent-kit: no quality gates configured\n");
// --changed: the change set the `paths` globs are matched against.
let cset: string[] = [];
if (changedRun) {
  if (filesArg) {
    try {
      // An absolute path inside the checkout becomes its repository path, as git prints it (real paths: /var vs /private/var).
      const top = git(["-C", root, "rev-parse", "--show-toplevel"]).stdout.trim();
      const real = (p: string): string => {
        try {
          return fs.realpathSync(p);
        } catch {
          return p; // a deleted folder: compared as written
        }
      };
      const repoPath = (f: string): string => {
        const n = f;
        if (!top || !path.isAbsolute(n)) return f;
        const rel = path.relative(real(top), path.join(real(path.dirname(n)), path.basename(n)));
        return rel.startsWith("..") || path.isAbsolute(rel) ? f : rel.split(path.sep).join("/");
      };
      cset = lines(fs.readFileSync(filesArg, "utf8").replace(/\r/g, "")).map((f) => repoPath(f).replace(/^\.\//, ""));
    } catch {
      say(2, `ak-check-all: cannot read ${filesArg}\n`);
      process.exit(2);
    }
  } else {
    const ref = baseRef || devBranch(root);
    const got = changeSet(root, ref);
    if (!got) {
      say(2, `ak-check-all: no merge-base with '${ref || "?"}': pass --base <ref> (or set git.branches.development)\n`);
      process.exit(2);
    }
    cset = got;
  }
  if (cset.length === 0) {
    say(1, "ak-check-all: empty change set; no gate to run\n");
    process.exit(0);
  }
}
// the kit default's list unless the project sets its own; [] never skips
const skipped0 = at(akConfig(root), "qualityGates", "skipChecksWhenOnly");
const SKIP = Array.isArray(skipped0) ? skipped0.filter((g): g is string => typeof g === "string") : [];
// A glob that cannot compile fails closed: every gate runs, with a notice.
let skipRes: RegExp[] = [];
for (const g of SKIP) {
  const re = globRe(g);
  if (!re) {
    say(1, `ak-check-all: cannot read skipChecksWhenOnly glob '${g}'; running every gate\n`);
    skipRes = [];
    break;
  }
  skipRes.push(re);
}

// docsOnly: the change set is non-empty and every file matches a SKIP glob (case-insensitive).
// Any doubt (no git, no base branch, odd path) falls back to the full run.
const set = stop ? undefined : changedRun ? cset : changeSet(root, devBranch(root));
const docsOnly = !!set && set.length > 0 && set.every((f) => skipRes.some((re) => re.test(f)));

const compact = compactMode("ak-check-all");
const shell = bashBin();
const cwd = root;
const want = process.env.AK_PARALLEL_JOBS ?? String(Math.floor(os.availableParallelism() / 2)); // default: half the CPUs, leaving the rest for the user
const JOBS = /^[1-9][0-9]*$/.test(want) ? Number(want) : 1;
const d = fs.mkdtempSync(path.join(tmpDir(), "ak-check-all."));
process.on("exit", () => fs.rmSync(d, { recursive: true, force: true }));

const results: string[] = []; // one slot per gate, so the summary keeps config order
let failed = 0;
let skipped = 0;
let group: number[] = []; // indexes of the pending parallel group
const names: string[] = [];
const runs: string[] = [];
const nets: boolean[] = []; // "network": true (the JSON value only): a FAIL line gains " (needs the network)"
const record = (i: number, name: string, rc: number): void => {
  if (rc === 0) results[i] = `PASS ${name}`;
  else {
    results[i] = `FAIL ${name}${nets[i] ? " (needs the network)" : ""}`;
    failed++;
  }
};
// runGroup: runs the pending group JOBS at a time, then prints each gate's buffered output in config order
async function runGroup(): Promise<void> {
  const rcs = new Map<number, number>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < group.length) {
      const i = group[next++];
      const fd = fs.openSync(`${d}/${i}.log`, "w");
      rcs.set(i, await runGate(names[i], compact, shell, ["-c", runs[i]], { cwd }, fd));
      fs.closeSync(fd);
    }
  };
  await Promise.all(Array.from({ length: Math.min(JOBS, group.length) }, worker));
  for (const i of group) {
    say(1, `=== ${names[i]}\n`);
    say(1, fs.readFileSync(`${d}/${i}.log`));
    record(i, names[i], rcs.get(i) ?? 1);
  }
  group = [];
}
for (const [i, row] of gates.entries()) {
  const n = at(row, "name");
  const name = truthy(n) ? text(n) : "gate";
  const cmd = text(at(row, "run"));
  names.push(name);
  runs.push(cmd);
  nets.push(at(row, "network") === true);
  const paths = at(row, "paths");
  // hits(files): a changed file matches one of the gate's paths; a glob that cannot compile counts as a match (fail-safe), with a notice.
  const hits = (files: string[]): boolean =>
    Array.isArray(paths) &&
    paths.some((g) => {
      const re = typeof g === "string" ? globRe(g) : undefined;
      if (!re) say(2, `ak-check-all: cannot read paths glob '${String(g)}' of ${name}; running it\n`);
      return !re || files.some((f) => re.test(f));
    });
  if (changedRun && Array.isArray(paths)) {
    if (!hits(cset)) {
      results[i] = `SKIP ${name} (no changed file matches its paths)`;
      skipped++;
      continue;
    }
  } else if (docsOnly && !(nets[i] && hits(set ?? []))) {
    // a network check whose paths match a change runs anyway: a requirements.txt fix is a *.txt change
    results[i] = `SKIP ${name} (only qualityGates.skipChecksWhenOnly files changed)`;
    skipped++;
    continue;
  }
  if (!cmd) {
    if (group.length) await runGroup(); // an unmarked gate is a barrier, as before
    results[i] = `FAIL ${name} (no run command)`;
    failed++;
    continue;
  }
  if (at(row, "parallel") === true) {
    group.push(i);
    continue;
  }
  if (group.length) await runGroup();
  say(1, `=== ${name}\n`);
  record(i, name, await runGate(name, compact, shell, ["-c", cmd], { cwd }));
}
if (group.length) await runGroup();
const w: ReturnType<typeof weakened> = stepRuns ? weakened(root) : { fail: false };
if (w.notes) say(1, w.notes);
say(1, `=== summary\n${[...results, w.line].filter((r) => r).map((r) => `${r}\n`).join("")}`);
say(1, `check-all: ${gates.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped\n`);
if (w.block) say(1, `${w.block}\n`);
const failedNames = [...names.filter((_, i) => results[i]?.startsWith("FAIL ")), ...(w.fail ? ["weakened-tests"] : [])];
if (process.env.GITHUB_ACTIONS === "true") say(1, gateAnnotations(failedNames));
process.exit(failed === 0 && !w.fail ? 0 : 1);

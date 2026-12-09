// Proves ak-check-all's output modes on a toy passing gate and a toy failing gate (40 output lines): compact (agent,
// no TTY), AK_COMPACT_QUALITY_LOGS override, AK_VERBOSE, human default; exit codes never change. Then gate rows read
// verbatim, ak-config's lookup, "parallel": true groups (overlap, barrier, config order, failure, AK_PARALLEL_JOBS=1
// serial) and the skip rule: qualityGates.skippedFiles globs on toy change sets. Then --stop: stamps,
// AK_EDITED_FILES, reuse, the --stamp hash, the lock and the gates' process group (before them, --changed: the ci gates whose
// paths match the change set, --base, --files). Last, the record-edits hook appends
// the edited path the stop gate reads. It runs the script by path, as the check-all skill does, so a lost executable
// bit fails here. The tests share state (toy projects) and run in file order.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { git, gitPath, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const KIT = kitRoot();
const BIN = join(KIT, "plugins/ak-quality/bin/ak-check-all");
const CONFIG = join(KIT, "plugins/ak-quality/bin/ak-config");
const tmp = tempDir("ak-check-all");
mkdirSync(join(tmp, "tmp"), { recursive: true });

const lingering = new Set<number>();
after(() => {
  for (const pid of lingering) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
});

type R = { code: number; out: string; err: string };
const envFor = (extra: Record<string, string> = {}, tmpdir = join(tmp, "tmp")): NodeJS.ProcessEnv =>
  ({ PATH: gitPath(), HOME: tmp, TMPDIR: tmpdir, ...extra });
/** ak-check-all in cwd with a bare environment (env -i), plus extra variables. */
const bin = (cwd: string, args: string[] = [], extra: Record<string, string> = {}, timeoutMs?: number): R =>
  run(BIN, args, { cwd, env: envFor(extra), timeoutMs });
const has = (s: string, sub: string) => s.includes(sub);
const hasLine = (s: string, line: string) => s.split("\n").includes(line);
const chomp = (s: string) => s.replace(/\n+$/, "");
const cfgPath = (dir: string) => join(dir, ".agent-kit/config.json");
const putJson = (file: string, v: unknown) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(v)); };
const fresh = (dir: string) => { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); };
const append = (file: string, s: string) => writeFileSync(file, (existsSync(file) ? readFileSync(file, "utf8") : "") + s);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(cond: () => boolean, ms = 10000): Promise<boolean> {
  for (let t = 0; t < ms; t += 100) { if (cond()) return true; await sleep(100); }
  return cond();
}
const gone = (pid: number) => until(() => !alive(pid));
/** A detached child that idles for five minutes; killed in after(). */
function idler(): ChildProcess {
  const c = spawn(process.execPath, ["-e", "setTimeout(()=>{},300000)"], { stdio: "ignore", detached: true });
  lingering.add(c.pid!);
  return c;
}
const exited = (c: ChildProcess) => new Promise<number | null>((res) => (c.exitCode !== null || c.signalCode ? res(c.exitCode) : c.once("exit", res)));

// --- output modes on the toy gates ---
const p = join(tmp, "p");
const toyConfig = (failRun: string) => ({ qualityGates: { ci: [
  { name: "toy-pass", run: "echo pass-line-1; echo pass-line-2" },
  { name: "toy-fail", run: failRun }] } });
putJson(cfgPath(p), toyConfig("for i in $(seq 40); do echo fail-line-$i; done; exit 3"));

test("compact: exit code 1 on a failing gate", () => {
  const r = bin(p, [], { CLAUDECODE: "1" });
  assert.equal(r.code, 1);
  compact = r;
});
let compact: R;
test("compact: a pass is one line", () => {
  assert.ok(hasLine(compact.out, "ok: toy-pass") && !has(compact.out, "pass-line-1"));
});
test("compact: last 30 lines of a failure", () => {
  assert.ok(has(compact.out, "fail-line-40") && /fail-line-11$/m.test(compact.out) && !/fail-line-10$/m.test(compact.out));
});
test("compact: omitted count", () => assert.ok(has(compact.out, "10 earlier lines omitted")));
test("compact: log holds the full output", () => {
  const log = compact.out.split("\n").map((l) => /full log: ([^\]]*)\]/.exec(l)?.[1]).filter(Boolean).join("\n");
  assert.ok(existsSync(log) && readFileSync(log, "utf8").split("\n").length - 1 === 40 && /fail-line-1$/m.test(readFileSync(log, "utf8")));
});
test("compact: passing gate's log removed", () => assert.ok(!readdirSync(join(tmp, "tmp")).some((f) => f.includes("toy-pass"))));
test("compact: says why on stderr", () => assert.ok(has(compact.err, "compact output")));
test("compact: summary intact", () => assert.ok(has(compact.out, "FAIL toy-fail") && has(compact.out, "check-all: 1 passed, 1 failed")));
test("AK_VERBOSE=1: full output, same exit", () => {
  const r = bin(p, [], { CLAUDECODE: "1", AK_VERBOSE: "1" });
  assert.ok(r.code === 1 && /fail-line-1$/m.test(r.out) && has(r.out, "pass-line-1") && !has(r.err, "compact"));
});
test("no agent var: full output", () => {
  const r = bin(p);
  assert.ok(r.code === 1 && /fail-line-1$/m.test(r.out) && !has(r.err, "compact"));
});
test("AK_COMPACT_QUALITY_LOGS=1: compact without CLAUDECODE", () => {
  const r = bin(p, [], { AK_COMPACT_QUALITY_LOGS: "1" });
  assert.ok(r.code === 1 && hasLine(r.out, "ok: toy-pass"));
});
test("AK_CHECK_OUTPUT=full: full output for an agent run", () => {
  const r = bin(p, [], { CLAUDECODE: "1", AK_CHECK_OUTPUT: "full" });
  assert.ok(r.code === 1 && /fail-line-1$/m.test(r.out) && !has(r.err, "compact") && !has(r.err, "old name"));
});
test("AK_CHECK_OUTPUT=compact: compact without CLAUDECODE, and it beats AK_VERBOSE", () => {
  const r = bin(p, [], { AK_CHECK_OUTPUT: "compact", AK_VERBOSE: "1" });
  assert.ok(r.code === 1 && hasLine(r.out, "ok: toy-pass") && !has(r.err, "old name"), r.err);
});
test("an old output variable warns with its new name", () => {
  const r = bin(p, [], { AK_VERBOSE: "1" });
  assert.ok(has(r.err, "AK_VERBOSE is an old name: use AK_CHECK_OUTPUT=full"), r.err);
});
test("an unknown AK_CHECK_OUTPUT keeps the automatic rule and names the values", () => {
  const r = bin(p, [], { CLAUDECODE: "1", AK_CHECK_OUTPUT: "loud" });
  assert.ok(hasLine(r.out, "ok: toy-pass") && has(r.err, 'AK_CHECK_OUTPUT=loud is not "full" or "compact"'), r.err);
});
test("GITHUB_ACTIONS=true: one error annotation per failed gate after the summary; none without it", () => {
  const on = bin(p, [], { GITHUB_ACTIONS: "true" });
  assert.ok(on.code === 1 && on.out.endsWith("::error title=toy-fail::FAIL toy-fail\n"), on.out);
  assert.ok(!has(bin(p).out, "::error"));
});
test("GITHUB_ACTIONS=true, 11 failed gates: nine single annotations, the 10th holds the rest", () => {
  const many = join(tmp, "many");
  fresh(many);
  putJson(cfgPath(many), { qualityGates: { ci: Array.from({ length: 11 }, (_, i) => ({ name: `g${i + 1}`, run: "exit 1" })) } });
  const notes = bin(many, [], { GITHUB_ACTIONS: "true" }).out.split("\n").filter((l) => l.startsWith("::error"));
  assert.deepEqual(notes, [...Array.from({ length: 9 }, (_, i) => `::error title=g${i + 1}::FAIL g${i + 1}`), "::error title=2 gates::FAIL g10, g11"]);
});
test("compact: exit 0 when all pass", () => {
  putJson(cfgPath(p), toyConfig("for i in $(seq 40); do echo fail-line-$i; done; exit 0"));
  const r = bin(p, [], { CLAUDECODE: "1" });
  assert.ok(r.code === 0 && hasLine(r.out, "ok: toy-fail"));
});

// gate rows are read verbatim: backslashes and newlines survive; a gate without a name or run is reported
const e = join(tmp, "e");
putJson(cfgPath(e), { qualityGates: { ci: [
  { name: "esc", run: "x='a\\b'; [ ${#x} = 3 ]" },
  { name: "multi", run: "true\necho second-line" },
  { run: "false" },
  { name: "norun" }] } });
const verbatim = bin(e);
test("a backslash in run reaches bash once", () => assert.ok(hasLine(verbatim.out, "PASS esc")));
test("a newline in run separates two commands", () => assert.ok(hasLine(verbatim.out, "PASS multi") && hasLine(verbatim.out, "second-line")));
test("a gate without a name runs, named gate", () => assert.ok(hasLine(verbatim.out, "FAIL gate") && verbatim.code === 1));
test("a gate without run fails", () => assert.ok(hasLine(verbatim.out, "FAIL norun (no run command)")));

// ak-config: walks up from $PWD (inside a repository: a .git entry bounds the walk) and merges config.local.json over
// config.json
const sub = join(tmp, "p/sub");
mkdirSync(sub, { recursive: true });
mkdirSync(join(p, ".git"));
writeFileSync(join(p, ".git/HEAD"), "ref: refs/heads/main\n"); // a .git git reads as a repository
const akConfig = (cwd: string) => chomp(run(CONFIG, [".qualityGates.ci | length"], { cwd, env: envFor() }).out);
test("ak-config: local file merged, found from a subfolder", () => {
  putJson(join(p, ".agent-kit/config.local.json"), { qualityGates: { ci: [] } });
  assert.equal(akConfig(sub), "0");
});
test("ak-config: config.json alone", () => {
  rmSync(join(p, ".agent-kit/config.local.json"));
  assert.equal(akConfig(sub), "2");
});
test("ak-config: no config prints nothing for a key the kit default lacks, and the kit default for one it holds", () => {
  assert.equal(chomp(run(CONFIG, [".qualityGates.ci"], { cwd: tmp, env: envFor() }).out), "");
  assert.equal(chomp(run(CONFIG, [".release.requirePassingChecks"], { cwd: tmp, env: envFor() }).out), "true");
});

// --- parallel groups: a and b only pass if they overlap (each waits up to 5 s for the other's marker) ---
const q = join(tmp, "q");
putJson(cfgPath(q), { qualityGates: { ci: [
  { name: "a", parallel: true, run: "touch a.on; for i in $(seq 50); do [ -e b.on ] && break; sleep 0.1; done; [ -e b.on ] || exit 1; sleep 0.3; echo a-out; touch a.done" },
  { name: "b", parallel: true, run: "touch b.on; for i in $(seq 50); do [ -e a.on ] && break; sleep 0.1; done; [ -e a.on ] || exit 1; echo b-out; touch b.done" },
  { name: "mid", run: "[ -e a.done ] && [ -e b.done ] && [ ! -e c.on ] && touch mid.done" },
  { name: "c", parallel: true, run: "touch c.on; [ -e mid.done ]" },
  { name: "d", parallel: true, run: "echo d-out; exit 4" },
  { name: "e", run: "grep -q '^a\\.b$' <<<a.b" }] } });
/** Like bin, in a fresh copy of dir's config: markers cleared first. */
function runq(dir: string, extra: Record<string, string>): R {
  for (const f of readdirSync(dir)) if (/\.(on|done)$/.test(f)) rmSync(join(dir, f));
  return bin(dir, [], extra);
}
let par: R;
test("parallel: a group's gates overlap", () => {
  par = runq(q, { AK_PARALLEL_JOBS: "4" });
  assert.ok(hasLine(par.out, "PASS a") && hasLine(par.out, "PASS b"));
});
test("parallel: an unmarked gate is a barrier between groups", () => assert.ok(hasLine(par.out, "PASS mid") && hasLine(par.out, "PASS c")));
test("parallel: output in config order, each gate's output under its header", () => {
  const got = par.out.split("\n").filter((l) => /^(=== ([a-e]|mid)|[a-d]-out)$/.test(l)).join(" ") + " ";
  assert.equal(got, "=== a a-out === b b-out === mid === c === d d-out === e ");
});
test("parallel: a failing gate in a group fails the run", () => {
  assert.ok(par.code === 1 && hasLine(par.out, "FAIL d") && has(par.out, "check-all: 5 passed, 1 failed, 0 skipped"));
});
test("a backslash in a run command reaches bash unchanged", () => assert.ok(hasLine(par.out, "PASS e")));
test("parallel: compact mode per gate", () => {
  const r = runq(q, { AK_PARALLEL_JOBS: "4", CLAUDECODE: "1" });
  assert.ok(r.code === 1 && hasLine(r.out, "ok: a") && hasLine(r.out, "d-out") && hasLine(r.out, "FAIL d"));
});
const s = join(tmp, "s");
// gate x fails once y's marker appears while it polls (0.1 s each); serial runs can never fail it
const xy = (polls: number) => putJson(cfgPath(s), { qualityGates: { ci: [
  { name: "x", parallel: true, run: `for i in $(seq ${polls}); do [ -e y.on ] && exit 1; sleep 0.1; done` },
  { name: "y", parallel: true, run: "touch y.on" }] } });
test("AK_PARALLEL_JOBS=1: a group runs serially", () => { xy(5); assert.equal(runq(s, { AK_PARALLEL_JOBS: "1" }).code, 0); });
test("AK_PARALLEL_JOBS invalid: serial", () => assert.equal(runq(s, { AK_PARALLEL_JOBS: "abc" }).code, 0));
test("AK_PARALLEL_JOBS=2: the same group overlaps", () => { xy(100); assert.equal(runq(s, { AK_PARALLEL_JOBS: "2" }).code, 1); });

// --- skip rule: every changed file matches a qualityGates.skippedFiles glob -> SKIP; else the gates run ---
const g = join(tmp, "g");
let lastOut = "";
/** skips(label, want, extra qualityGates keys, changed files...) */
function skips(label: string, want: "SKIP" | "RUN", extra: Record<string, unknown>, ...files: string[]): void {
  test(`${label} (${want})`, () => {
    fresh(g);
    putJson(cfgPath(g), { protectedBranches: ["main"], qualityGates: { ci: [{ name: "g", run: "true" }], ...extra } });
    git(g, "init", "-q", "-b", "main"); git(g, "add", "-A"); git(g, "commit", "-qm", "base");
    for (const f of files) { mkdirSync(dirname(join(g, f)), { recursive: true }); writeFileSync(join(g, f), "x\n"); }
    const r = bin(g);
    lastOut = r.out;
    assert.equal(/^SKIP g/m.test(r.out) ? "SKIP" : "RUN", want);
  });
}
skips("default list: a Markdown file", "SKIP", {}, "README.md");
skips("default list: case-insensitive, any depth", "SKIP", {}, "docs/guide/Intro.MD", "img/Logo.PNG");
skips("default list: one code file runs everything", "RUN", {}, "README.md", "src/app.ts");
skips("untracked folder: its files count one by one", "RUN", {}, "docs/new/a.md", "docs/new/b.ts");
skips("no change set: gates run", "RUN", {});
skips("the new name: a project list replaces the kit default", "RUN", { skipChecksWhenOnly: ["*.txt"] }, "README.md");
skips("the new name: [] never skips", "RUN", { skipChecksWhenOnly: [] }, "README.md");
skips("the new name wins over the old one", "SKIP", { skipChecksWhenOnly: ["*.md"], skippedFiles: [] }, "README.md");
skips("no slash: basename at any depth", "SKIP", { skippedFiles: ["*.md"] }, "a/b/c.md");
skips("no slash: a folder named like the glob is no match", "RUN", { skippedFiles: ["*.md"] }, "a/b.md/c.ts");
skips("slash: anchored at the root", "SKIP", { skippedFiles: ["docs/**"] }, "docs/a/b/c.ts");
skips("slash: not under another folder", "RUN", { skippedFiles: ["docs/**"] }, "src/docs/x.ts");
skips("trailing slash: everything under it", "SKIP", { skippedFiles: ["docs/"] }, "docs/a/b.ts");
skips("* stays inside one segment", "RUN", { skippedFiles: ["docs/*.md"] }, "docs/sub/a.md");
skips("* within a segment", "SKIP", { skippedFiles: ["docs/*.md"] }, "docs/a.md");
skips("**/ matches zero or more folders", "SKIP", { skippedFiles: ["**/fixtures/**"] }, "fixtures/a.json", "t/x/fixtures/b.json");
skips("? is one character, not /", "RUN", { skippedFiles: ["a?b.txt"] }, "a/b.txt");
skips("[...] is a class", "SKIP", { skippedFiles: ["[ab].txt"] }, "b.txt");
skips("[...] class: other names do not match", "RUN", { skippedFiles: ["[ab].txt"] }, "c.txt");
skips("[...] class with code changed runs", "RUN", { skippedFiles: ["[ab].txt"] }, "b.txt", "src/app.ts");
skips("[!...] negates", "RUN", { skippedFiles: ["[!a].txt"] }, "a.txt");
skips("[!...] matches the others", "SKIP", { skippedFiles: ["[!a].txt"] }, "b.txt");
skips(". is literal", "RUN", { skippedFiles: ["a.txt"] }, "abtxt");
skips("skippedFiles replaces the default list", "RUN", { skippedFiles: ["docs/**"] }, "README.md");
skips("skippedFiles [] never skips", "RUN", { skippedFiles: [] }, "README.md");
skips("spaced and non-ASCII Markdown names skip", "SKIP", {}, "docs/my notes.md", "docs/café.md");
skips("backslash escapes a bracket", "SKIP", { skippedFiles: ["app/\\[locale\\]/**"] }, "app/[locale]/page.tsx");
skips("backslash-escaped bracket is literal", "RUN", { skippedFiles: ["app/\\[locale\\]/**"] }, "app/l/page.tsx");
skips("an invalid class runs every gate", "RUN", { skippedFiles: ["[z-a].md"] }, "README.md");
test("an invalid skippedFiles glob prints its notice", () => assert.ok(has(lastOut, "cannot read skipChecksWhenOnly glob '[z-a].md'")));

// no branch keys in the config: the development branch falls back to origin/HEAD, then main
test("no branch keys: --changed-files diffs against main", () => {
  fresh(g);
  putJson(cfgPath(g), { qualityGates: { ci: [{ name: "g", run: "true" }] } });
  git(g, "init", "-q", "-b", "main"); git(g, "add", "-A"); git(g, "commit", "-qm", "base"); git(g, "checkout", "-qb", "feat");
  writeFileSync(join(g, "README.md"), "x\n");
  const r = bin(g, ["--changed-files"]);
  assert.ok(r.code === 0 && chomp(r.out) === "README.md");
});
test("no branch keys: the skip rule still applies", () => assert.ok(/^SKIP g/m.test(bin(g).out)));

// origin/HEAD before the first protectedBranches name: a develop-default origin, protectedBranches [main, develop]
test("no branchStrategy: --changed-files diffs against origin/HEAD (develop), not protectedBranches[0]", () => {
  fresh(g);
  putJson(cfgPath(g), { protectedBranches: ["main", "develop"] });
  git(g, "init", "-q", "-b", "main"); git(g, "add", "-A"); git(g, "commit", "-qm", "base"); git(g, "checkout", "-qb", "develop");
  writeFileSync(join(g, "dev.txt"), "d\n"); git(g, "add", "dev.txt"); git(g, "commit", "-qm", "dev"); git(g, "checkout", "-qb", "feat");
  writeFileSync(join(g, "README.md"), "x\n");
  git(g, "update-ref", "refs/remotes/origin/develop", "develop"); git(g, "update-ref", "refs/remotes/origin/main", "main");
  git(g, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  const r = bin(g, ["--changed-files"]);
  assert.ok(r.code === 0 && chomp(r.out) === "README.md");
});

// --- --changed-files: the change set (committed since the merge-base + working tree), --base, --checklists ---
const cf = (...args: string[]) => bin(g, args);
test("--changed-files: committed since main plus untracked", () => {
  fresh(g);
  putJson(cfgPath(g), { protectedBranches: ["main"], review: { pathChecklists: { "src/**": "docs/src.md", "*.sql": "docs/db.md", "*.MD": "docs/md.md", "": "docs/empty.md" } } });
  mkdirSync(join(g, "src"));
  git(g, "init", "-q", "-b", "main"); git(g, "add", "-A"); git(g, "commit", "-qm", "base"); git(g, "checkout", "-qb", "feat");
  writeFileSync(join(g, "src/a.ts"), "x\n"); writeFileSync(join(g, "src/b.ts"), "x\n"); git(g, "add", "-A"); git(g, "commit", "-qm", "feat");
  writeFileSync(join(g, "README.md"), "x\n");
  const r = cf("--changed-files");
  assert.ok(r.code === 0 && chomp(r.out) === "README.md\nsrc/a.ts\nsrc/b.ts");
});
test("--checklists: touched entries with match counts, case-insensitive, untouched and empty globs left out", () => {
  const r = cf("--changed-files", "--checklists");
  assert.ok(r.code === 0 && chomp(r.out) === "src/**\tdocs/src.md\t2\n*.MD\tdocs/md.md\t1");
});
test("--base: the merge-base with that ref", () => {
  const r = cf("--changed-files", "--base", "HEAD");
  assert.ok(r.code === 0 && chomp(r.out) === "README.md");
});
test("--changed-files: empty change set exits 1", () => {
  git(g, "add", "-A"); git(g, "commit", "-qm", "readme");
  const r = cf("--changed-files", "--base", "HEAD");
  assert.ok(r.code === 1 && r.out === "" && has(r.err, "empty change set"));
});
test("--base: an unknown ref exits 2", () => {
  const r = cf("--changed-files", "--base", "no-such-ref");
  assert.ok(r.code === 2 && has(r.err, "no merge-base with 'no-such-ref'"));
});
test("--checklists without --changed-files is a usage error", () => {
  const r = cf("--checklists");
  assert.ok(r.code === 2 && has(r.err, "usage"));
});
test("--base without a ref is a usage error", () => {
  const r = cf("--changed-files", "--base");
  assert.ok(r.code === 2 && has(r.err, "usage"));
});
test("--changed-files: spaced and non-ASCII names print raw", () => {
  writeFileSync(join(g, "src/my file.ts"), "x\n"); writeFileSync(join(g, "src/café.ts"), "x\n");
  const r = cf("--changed-files", "--base", "HEAD");
  assert.ok(r.code === 0 && chomp(r.out) === "src/café.ts\nsrc/my file.ts");
});
test("--checklists: a glob bash cannot compile is listed with ? and a notice", () => {
  putJson(cfgPath(g), { protectedBranches: ["main"], review: { pathChecklists: { "[z-a].ts": "docs/bad.md" } } });
  const r = cf("--changed-files", "--checklists", "--base", "HEAD");
  assert.ok(r.code === 0 && chomp(r.out) === "[z-a].ts\tdocs/bad.md\t?" && has(r.err, "cannot read pathChecklists glob"));
});

// --- --changed: only the ci gates whose paths match the change set; a gate without paths runs on any change ---
const ch = join(tmp, "ch");
const chg = (...args: string[]) => bin(ch, args);
let chOut: R = { code: 0, out: "", err: "" };
test("--changed: a gate runs when a changed file matches its paths, else SKIP; a gate without paths runs", () => {
  fresh(ch);
  putJson(cfgPath(ch), { protectedBranches: ["main"], qualityGates: { ci: [
    { name: "src-gate", parallel: true, paths: ["src/**"], run: "echo src-ran" },
    { name: "docs-gate", paths: ["docs/**", "*.md"], run: "echo docs-ran; exit 5" },
    { name: "any-gate", run: "echo any-ran" },
    { name: "bad-glob", paths: ["[z-a].ts"], run: "echo bad-ran" },
    { name: "par-src", parallel: true, paths: ["src/*.ts"], run: "echo par-ran" }] } });
  mkdirSync(join(ch, "src")); mkdirSync(join(ch, "docs"));
  git(ch, "init", "-q", "-b", "main"); git(ch, "add", "-A"); git(ch, "commit", "-qm", "base"); git(ch, "checkout", "-qb", "feat");
  writeFileSync(join(ch, "src/a.ts"), "x\n"); git(ch, "add", "-A"); git(ch, "commit", "-qm", "feat");
  chOut = chg("--changed");
  const r = chOut;
  assert.ok(r.code === 0 && hasLine(r.out, "=== src-gate") && hasLine(r.out, "PASS src-gate") && hasLine(r.out, "PASS any-gate") &&
    hasLine(r.out, "PASS par-src") && hasLine(r.out, "SKIP docs-gate (no changed file matches its paths)") && !has(r.out, "docs-ran"));
});
test("--changed: a paths glob that cannot compile runs its gate, with a notice", () =>
  assert.ok(hasLine(chOut.out, "PASS bad-glob") && has(chOut.err, "cannot read paths glob '[z-a].ts' of bad-glob")));
test("--changed: the full run's summary", () =>
  assert.ok(hasLine(chOut.out, "=== summary") && hasLine(chOut.out, "check-all: 4 passed, 0 failed, 1 skipped")));
test("--changed: the summary keeps config order, skipped gates included", () => {
  const sum = chOut.out.split("\n");
  const names = sum.slice(sum.indexOf("=== summary") + 1, sum.indexOf("=== summary") + 6).map((l) => l.split(" ")[1]);
  assert.deepEqual(names, ["src-gate", "docs-gate", "any-gate", "bad-glob", "par-src"]);
});
test("--changed: an uncommitted file counts; a failing gate exits 1", () => {
  writeFileSync(join(ch, "docs/a.txt"), "x\n");
  const r = chg("--changed");
  assert.ok(r.code === 1 && hasLine(r.out, "FAIL docs-gate") && has(r.out, "docs-ran"));
});
test("--changed --base: the change set since that ref", () => {
  const r = chg("--changed", "--base", "HEAD");
  assert.ok(r.code === 1 && /^SKIP src-gate/m.test(r.out) && hasLine(r.out, "FAIL docs-gate"));
});
test("--changed --files: the given list, not git's", () => {
  writeFileSync(join(tmp, "flist"), "src/a.ts\n");
  const r = chg("--changed", "--files", join(tmp, "flist"));
  assert.ok(r.code === 0 && hasLine(r.out, "PASS src-gate") && /^SKIP docs-gate/m.test(r.out));
});
test("--changed --files: an absolute path inside the checkout matches as its repository path", () => {
  writeFileSync(join(tmp, "flist-abs"), `${join(ch, "src/a.ts")}\n`);
  const r = chg("--changed", "--files", join(tmp, "flist-abs"));
  assert.ok(r.code === 0 && hasLine(r.out, "PASS src-gate") && /^SKIP docs-gate/m.test(r.out));
});
test("--changed: a docs-only change runs the gates whose paths match it, and skips the ones without paths", () => {
  rmSync(join(ch, "docs/a.txt")); writeFileSync(join(ch, "README.md"), "x\n");
  const r = chg("--changed", "--base", "HEAD");
  assert.ok(r.code === 1 && hasLine(r.out, "FAIL docs-gate") && hasLine(r.out, "SKIP any-gate (only qualityGates.skipChecksWhenOnly files changed)"));
});
test("--changed: an empty change set runs nothing", () => {
  rmSync(join(ch, "README.md"));
  const r = chg("--changed", "--base", "HEAD");
  assert.ok(r.code === 0 && has(r.out, "empty change set") && !/^===/m.test(r.out));
});
test("--changed --base: an unknown ref exits 2", () => {
  const r = chg("--changed", "--base", "no-such-ref");
  assert.ok(r.code === 2 && has(r.err, "no merge-base with 'no-such-ref'"));
});
test("--changed --files: an unreadable list exits 2", () => {
  const r = chg("--changed", "--files", join(tmp, "no-such-list"));
  assert.ok(r.code === 2 && has(r.err, "cannot read"));
});
test("--files without --changed is a usage error", () => {
  const r = chg("--files", join(tmp, "flist"));
  assert.ok(r.code === 2 && has(r.err, "usage"));
});
test("--changed with --stop is a usage error", () => {
  const r = chg("--changed", "--stop");
  assert.ok(r.code === 2 && has(r.err, "usage"));
});
test("--changed: no stamp, no lock", () => assert.ok(!existsSync(join(ch, ".agent-kit/state"))));
test("--changed: no config does nothing", () => {
  const nocfg = join(tmp, "nocfg");
  fresh(nocfg);
  const r = bin(nocfg, ["--changed"]);
  assert.ok(r.code === 0 && has(r.out, "no quality gates configured"));
});

// --- --stop: qualityGates.stop on the change set, one stamp per file state, lock, process group ---
const st = join(tmp, "st");
const sr = (timeoutMs?: number) => bin(st, ["--stop"], {}, timeoutMs);
/** The --stamp path (no TMPDIR in the environment, as the caller of --stamp has none). */
const stamp = () => chomp(run(BIN, ["--stamp"], { cwd: st, env: { PATH: gitPath(), HOME: tmp } }).out);
const setcfg = (v: unknown) => putJson(cfgPath(st), v);
const countLines = () => readFileSync(join(tmp, "count"), "utf8").split("\n").filter(Boolean).length;
const rmf = (f: string) => rmSync(f, { force: true });
/** --stop in the background, output to the out/err files; returns the child and its exit code promise. */
function srbg(outFile: string, errFile: string): { child: ChildProcess; done: Promise<number | null> } {
  const o = openSync(outFile, "w"), er = openSync(errFile, "w");
  const child = spawn(BIN, ["--stop"], { cwd: st, env: envFor(), stdio: ["ignore", o, er] });
  closeSync(o); closeSync(er);
  lingering.add(child.pid!);
  return { child, done: exited(child) };
}
const bgOut = join(tmp, "bg.out"), bgErr = join(tmp, "bg.err");
const fileHas = (f: string, sub: string) => existsSync(f) && has(readFileSync(f, "utf8"), sub);
const logOf = (stampPath: string) => stampPath.replace(/\.json$/, ".log");
const logLine = (stampPath: string, line: string) => hasLine(readFileSync(logOf(stampPath), "utf8"), line);
const result = (stampPath: string) => JSON.parse(readFileSync(stampPath, "utf8")).result;

fresh(st);
writeFileSync(join(st, ".gitignore"), ".agent-kit/config.json\n");
writeFileSync(join(st, "tracked.txt"), "a\n"); writeFileSync(join(st, "deleted.txt"), "d\n");
git(st, "init", "-q", "-b", "main"); git(st, "add", "-A"); git(st, "commit", "-qm", "base");
append(join(st, "tracked.txt"), "b\n"); writeFileSync(join(st, "new.txt"), "n\n"); rmSync(join(st, "deleted.txt"));
setcfg({ qualityGates: { stop: [
  { name: "lists", run: "printf %s \"$AK_EDITED_FILES\" | cmp -s - \"$AK_EDITED_FILES_FILE\" && printf 'new.txt\\ntracked.txt\\n' | cmp -s - \"$AK_EDITED_FILES_FILE\"" },
  { name: "stdin-eater", run: "cat >/dev/null; echo FAIL not-a-gate" },
  { name: "count", run: "echo run >>\"$HOME/count\"; exit 3" }],
  formatCheck: "printf 'fmt:%s\\n'" } });
let p0: string;
test("--stop: failing stamp names the failed gate only (gate output FAIL lines ignored)", () => {
  p0 = stamp();
  const r = sr();
  const j = JSON.parse(readFileSync(p0, "utf8"));
  assert.ok(r.code === 1 && JSON.stringify([j.result, j.failed]) === '["fail",["count"]]');
});
test("--stop: AK_EDITED_FILES = AK_EDITED_FILES_FILE = the changed files, deleted ones left out", () => assert.ok(logLine(p0, "PASS lists")));
test("--stop: a gate reading stdin gets /dev/null; later gates still run", () => assert.ok(logLine(p0, "PASS stdin-eater") && logLine(p0, "FAIL count")));
test("--stop: formatCheck gets the changed files as arguments", () => assert.ok(logLine(p0, "fmt:new.txt") && logLine(p0, "fmt:tracked.txt")));
test("--stop: the stamp folder ignores itself, so the file state is unchanged", () => {
  assert.equal(readFileSync(join(st, ".agent-kit/state/checks/.gitignore"), "utf8").replace(/\n$/, ""), "*");
  assert.equal(git(st, "status", "--porcelain", "--ignored=no", "--", ".agent-kit/state"), "");
  assert.equal(stamp(), p0);
});
test("--stop: the same file state reuses its stamp (gates not run again)", () => {
  const r = sr();
  assert.ok(r.code === 1 && has(r.out, "reused the result") && countLines() === 1);
});
// Old stamps go at the next run: older than 24 hours deleted, a fresh one and the current one kept.
const d = join(st, ".agent-kit/state/checks");
test("--stop: a stamp older than 24 hours is deleted at the next run; younger ones and .gitignore stay", () => {
  const aged = (name: string, hours: number) => {
    writeFileSync(join(d, name), "{}");
    const t = new Date(Date.now() - hours * 3600 * 1000);
    utimesSync(join(d, name), t, t);
  };
  aged("old.json", 25); aged("fresh.json", 23);
  append(join(st, "new.txt"), "d\n");
  sr();
  assert.ok(!existsSync(join(d, "old.json")) && existsSync(join(d, "fresh.json")) && existsSync(p0) && existsSync(join(d, ".gitignore")));
});
test("--stamp: an untracked file's content changes the hash", () => {
  rmf(join(d, "fresh.json"));
  append(join(st, "new.txt"), "c\n");
  assert.notEqual(stamp(), p0);
});
let p1: string;
test("--stamp: staging a tracked change keeps the hash", () => {
  p1 = stamp(); git(st, "add", "tracked.txt");
  assert.equal(stamp(), p1);
});
test("--stamp: a stop-gate change in config.local.json changes the hash", () => {
  putJson(join(st, ".agent-kit/config.local.json"), { qualityGates: { stop: [] } });
  assert.notEqual(stamp(), p1);
});
// lock: a live pid is waited for, a dead one taken over
test("--stop: waits on a live lock, takes it over once its pid is dead, releases it", async () => {
  rmf(join(st, ".agent-kit/config.local.json")); rmf(join(tmp, "count"));
  setcfg({ qualityGates: { stop: [{ name: "ok", run: "echo run >>\"$HOME/count\"" }] } });
  const p2 = stamp();
  mkdirSync(dirname(p2), { recursive: true });
  const lp = idler();
  writeFileSync(`${p2.replace(/\.json$/, "")}.lock`, `${lp.pid}\n`);
  const bg = srbg(bgOut, bgErr);
  await until(() => fileHas(bgOut, "waiting for it")); // the live pid was seen; only then does it die
  lp.kill("SIGKILL");
  await exited(lp);
  const rc = await bg.done;
  assert.ok(rc === 0 && fileHas(bgOut, "waiting for it") && fileHas(bgOut, "took over the stale lock") && result(p2) === "pass" && !existsSync(`${p2.replace(/\.json$/, "")}.lock`));
});
// a lock whose pid now names another process (reused: its start time differs) is stale: taken over, never waited for
test("--stop: a lock naming a live pid with another start time (pid reused) is taken over at once", () => {
  append(join(st, "new.txt"), "reuse\n"); rmf(join(tmp, "count"));
  const p4 = stamp();
  const reused = idler();
  writeFileSync(`${p4.replace(/\.json$/, "")}.lock`, `${reused.pid} Mon Jan  1 00:00:00 2001\n`);
  const r = sr(20000);
  reused.kill("SIGKILL");
  assert.ok(r.code === 0 && !has(r.out, "waiting for it") && has(r.out, "took over the stale lock") && result(p4) === "pass");
});
// a second caller waits for the running one and reuses its result
let second: { rc: number | null; out: string; hst: string; want: string; runs: number };
async function secondCaller() {
  append(join(st, "new.txt"), "c\n"); rmf(join(tmp, "count")); rmf(join(tmp, "release"));
  setcfg({ qualityGates: { stop: [{ name: "slow", run: "for i in $(seq 100); do [ -e \"$HOME/release\" ] && break; sleep 0.1; done; echo run >>\"$HOME/count\"" }] } });
  const p4 = stamp();
  const lock = `${p4.replace(/\.json$/, "")}.lock`;
  const firstFd = openSync(join(tmp, "first"), "w");
  const first = spawn(BIN, ["--stop"], { cwd: st, env: envFor(), stdio: ["ignore", firstFd, firstFd] });
  closeSync(firstFd);
  lingering.add(first.pid!);
  const firstDone = exited(first);
  await until(() => existsSync(lock) && readFileSync(lock, "utf8").trim() !== ""); // the first run holds the lock
  const [hpid, ...rest] = readFileSync(lock, "utf8").trim().split(/\s+/);
  const hst = rest.join(" ");
  const want = run("ps", ["-o", "lstart=", "-p", hpid!]).out.trim().split(/\s+/).join(" ");
  const bg = srbg(bgOut, bgErr);
  await until(() => fileHas(bgOut, "waiting for it"));
  writeFileSync(join(tmp, "release"), "");
  const rc = await bg.done;
  await firstDone;
  second = { rc, out: readFileSync(bgOut, "utf8"), hst, want, runs: countLines() };
}
test("--stop: the lock holds the running pid and its start time", async () => {
  await secondCaller();
  assert.ok(second.hst !== "" && second.hst === second.want);
});
test("--stop: one run per file state: a second caller waits and reuses it", () => {
  assert.ok(second.rc === 0 && has(second.out, "waiting for it") && has(second.out, "reused the result") && second.runs === 1);
});
// parallel stop gates finish (the in-group watchdog is no job the group's wait waits for)
test("--stop: parallel stop gates run and finish", () => {
  append(join(st, "new.txt"), "par\n");
  setcfg({ qualityGates: { stop: [{ name: "pa", run: "echo pa", parallel: true }, { name: "pb", run: "echo pb", parallel: true }] } });
  const r = sr(20000);
  assert.ok(r.code === 0 && result(stamp()) === "pass");
});
// process group: the gates and what they start die with the run (stopped, caller gone, parent killed outright)
const srvUp = () => until(() => existsSync(join(tmp, "srv")) && readFileSync(join(tmp, "srv"), "utf8").trim() !== "", 10000);
for (const how of ["TERM", "caller", "KILL"] as const) {
  let p3 = "", srv = 0, runPid = 0;
  test(`--stop: ${how}: the gates' process group is killed, no stamp written`, async () => {
    setcfg({ qualityGates: { stop: [{ name: "server", run: "sleep 300 & echo $! >\"$HOME/srv\"; sleep 300" }] } });
    rmf(join(tmp, "srv")); append(join(st, "new.txt"), `${how}\n`);
    p3 = stamp();
    if (how === "caller") {
      const caller = spawn("bash", ["-c", `"$0" --stop >/dev/null 2>&1 & echo $! >"$HOME/run"
        for i in $(seq 100); do [ -s "$HOME/srv" ] && break; sleep 0.1; done`, BIN], { cwd: st, env: envFor(), stdio: "ignore" });
      await exited(caller); // the caller leaves once the gate is up
      if (existsSync(join(tmp, "srv"))) runPid = Number(readFileSync(join(tmp, "run"), "utf8").trim());
    } else {
      const c = spawn(BIN, ["--stop"], { cwd: st, env: envFor(), stdio: "ignore" });
      runPid = c.pid!;
      if (await srvUp()) c.kill(`SIG${how}`);
      await exited(c);
    }
    srv = Number(existsSync(join(tmp, "srv")) ? readFileSync(join(tmp, "srv"), "utf8").trim() : 0);
    if (srv) lingering.add(srv);
    assert.ok(srv > 0 && (await gone(srv)) && (await gone(runPid)) && !existsSync(p3));
  });
  test(`--stop: ${how}: the lock is released (a KILLed run leaves a stale one)`, () => {
    assert.ok(how === "KILL" || !existsSync(`${p3.replace(/\.json$/, "")}.lock`));
  });
}

// a change set over the 100000-byte environment limit fails the gates that read AK_EDITED_FILES with the cause (never
// an exec error); a gate that reads only AK_EDITED_FILES_FILE still runs over every path
test("--stop: an oversized change set fails the AK_EDITED_FILES gates naming the limit", () => {
  setcfg({ qualityGates: { stop: [{ name: "lint-all", run: 'printf %s "$AK_EDITED_FILES" >/dev/null' }] } });
  mkdirSync(join(st, "gen"), { recursive: true });
  for (let i = 1; i <= 2500; i++) writeFileSync(join(st, "gen", `module-${String(i).padStart(4, "0")}-with-a-long-descriptive-name.txt`), "");
  const r = sr();
  assert.ok(r.code === 1 && fileHas(logOf(stamp()), "over the 100000-byte limit for AK_EDITED_FILES"));
});
test("--stop: an oversized change set still runs a gate that reads AK_EDITED_FILES_FILE", () => {
  setcfg({ qualityGates: { stop: [{ name: "count", run: 'test "$(grep -c "^gen/module-" "$AK_EDITED_FILES_FILE")" -eq 2500' }] } });
  const r = sr();
  assert.equal(r.code, 0);
});
test("--stop: no changed files is a pass", () => {
  rmSync(join(st, "gen"), { recursive: true, force: true });
  git(st, "add", "-A"); git(st, "commit", "-qm", "all");
  const r = sr();
  assert.ok(r.code === 0 && has(r.out, "no changed files") && result(stamp()) === "pass");
});

// the record-edits hook feeds stop-quality-gate.sh: its hook fixtures only see a pass, so prove the append here
const re = (project: string, file: string) => run("node", [join(KIT, "plugins/ak-quality/hooks/main.mjs"), "PostToolUse", "record-edits"], {
  env: envFor({}, join(tmp, "re")),
  input: JSON.stringify({ session_id: "s1", tool_name: "Edit", tool_input: { file_path: file }, cwd: project }),
});
test("record-edits: appends each edited path (a Windows one in Git Bash form) where the stop gate reads it", () => {
  mkdirSync(join(tmp, "re"), { recursive: true });
  assert.equal(re(st, join(st, "a.txt")).code, 0);
  assert.equal(re(st, "C:\\w\\b.txt").code, 0);
  assert.equal(chomp(readFileSync(join(tmp, "re/agent-kit-edited-s1.txt"), "utf8")), `${join(st, "a.txt")}\n/c/w/b.txt`);
});
test("record-edits: no qualityGates.stop or formatCheck records nothing", () => {
  rmSync(join(tmp, "re"), { recursive: true, force: true });
  mkdirSync(join(tmp, "re"), { recursive: true });
  assert.equal(re(p, join(p, "a.txt")).code, 0);
  assert.ok(!existsSync(join(tmp, "re/agent-kit-edited-s1.txt")));
});

// --- "network": true on a ci row: ` (needs the network)` on its FAIL line only; a full run never skips it for
// skipChecksWhenOnly when a changed file matches its paths. Added tests only: the rows above stay as they were. ---
const nw = join(tmp, "nw");
const nwRun = (cfg: unknown, args: string[] = [], extra: Record<string, string> = {}): R => {
  fresh(nw);
  putJson(cfgPath(nw), cfg);
  return bin(nw, args, extra);
};
const advisory = "printf 'minimist  critical  GHSA-xvch-5gv4-984h\\n'; exit 1";
test("network: a failing marked check shows the tool's lines and the suffix (full output)", () => {
  const r = nwRun({ qualityGates: { ci: [{ name: "audit", run: advisory, network: true }] } });
  assert.ok(r.code === 1 && has(r.out, "GHSA-xvch-5gv4-984h") && hasLine(r.out, "FAIL audit (needs the network)"), r.out);
});
test("network: the same in compact output", () => {
  const r = nwRun({ qualityGates: { ci: [{ name: "audit", run: advisory, network: true }] } }, [], { AK_CHECK_OUTPUT: "compact" });
  assert.ok(r.code === 1 && has(r.out, "GHSA-xvch-5gv4-984h") && hasLine(r.out, "FAIL audit (needs the network)"), r.out);
});
test("network: a passing marked check has no suffix; an unmarked failing check has none", () => {
  const r = nwRun({ qualityGates: { ci: [{ name: "audit", run: "true", network: true }, { name: "toy", run: "exit 1" }] } });
  assert.ok(hasLine(r.out, "PASS audit") && hasLine(r.out, "FAIL toy") && !has(r.out, "network"), r.out);
});
test("network: many lines in compact output: the last 30 and the log path, the log holds all", () => {
  const r = nwRun({ qualityGates: { ci: [{ name: "audit", network: true,
    run: "for i in $(seq 60); do echo adv-$i; done; exit 1" }] } }, [], { AK_CHECK_OUTPUT: "compact" });
  const log = r.out.split("\n").map((l) => /full log: ([^\]]*)\]/.exec(l)?.[1]).filter(Boolean).join("\n");
  assert.ok(/^adv-31$/m.test(r.out) && /^adv-60$/m.test(r.out) && !/^adv-30$/m.test(r.out) && has(r.out, "30 earlier lines omitted") &&
    hasLine(r.out, "FAIL audit (needs the network)"), r.out);
  assert.ok(existsSync(log) && /^adv-1$/m.test(readFileSync(log, "utf8")) && /^adv-60$/m.test(readFileSync(log, "utf8")));
});
test("network: only the JSON value true marks a check; no run command keeps its own suffix only", () => {
  const r = nwRun({ qualityGates: { ci: [
    { name: "n-yes", run: "exit 1", network: "yes" }, { name: "n-one", run: "exit 1", network: 1 },
    { name: "n-str", run: "exit 1", network: "true" }, { name: "n-false", run: "exit 1", network: false },
    { name: "audit", network: true }] } });
  for (const n of ["n-yes", "n-one", "n-str", "n-false"]) assert.ok(hasLine(r.out, `FAIL ${n}`), `${n}:\n${r.out}`);
  assert.ok(hasLine(r.out, "FAIL audit (no run command)") && !has(r.out, "network") && !has(r.err, "network"), r.out + r.err);
});
test("network: a missing tool shows the shell's error and the suffix", () => {
  const r = nwRun({ qualityGates: { ci: [{ name: "audit-go", run: "govulncheck-not-installed ./...", network: true }] } });
  assert.ok(r.code === 1 && has(r.out + r.err, "command not found") && hasLine(r.out, "FAIL audit-go (needs the network)"), r.out);
});
const depPaths = ["pnpm-lock.yaml", "package.json", "**/package.json", "pnpm-workspace.yaml"];
const nwChanged = (files: string[], run = "exit 1"): R => {
  fresh(nw);
  putJson(cfgPath(nw), { qualityGates: { ci: [{ name: "audit", run, network: true, paths: depPaths }] } });
  writeFileSync(join(tmp, "nw-list"), files.map((f) => `${f}\n`).join(""));
  return bin(nw, ["--changed", "--files", join(tmp, "nw-list")]);
};
test("network: --changed skips the check when no dependency file changed, with no suffix", () => {
  const r = nwChanged(["src/a.ts", "README.md"]);
  assert.ok(r.code === 0 && hasLine(r.out, "SKIP audit (no changed file matches its paths)") && !has(r.out, "network"), r.out);
});
test("network: --changed runs the check on a lockfile change", () => {
  const r = nwChanged(["pnpm-lock.yaml"]);
  assert.ok(r.code === 1 && hasLine(r.out, "=== audit") && hasLine(r.out, "FAIL audit (needs the network)"), r.out);
});
test("network: --changed runs the check on a nested package.json", () => {
  const r = nwChanged(["packages/web/package.json"]);
  assert.ok(r.code === 1 && hasLine(r.out, "=== audit") && hasLine(r.out, "FAIL audit (needs the network)"), r.out);
});
/** A git project on main with the given qualityGates and one uncommitted file; the full run's output. */
const nwFull = (qg: Record<string, unknown>, file: string): R => {
  fresh(nw);
  putJson(cfgPath(nw), { protectedBranches: ["main"], qualityGates: qg });
  git(nw, "init", "-q", "-b", "main"); git(nw, "add", "-A"); git(nw, "commit", "-qm", "base");
  writeFileSync(join(nw, file), "x\n");
  return bin(nw);
};
test("network: a docs-only change set skips the marked check like every check", () => {
  const r = nwFull({ ci: [{ name: "audit", run: "exit 1", network: true, paths: depPaths }] }, "README.md");
  assert.ok(r.code === 0 && hasLine(r.out, "SKIP audit (only qualityGates.skipChecksWhenOnly files changed)"), r.out);
});
test("network: a skipped-files change that matches a marked check's paths still runs it in the full run", () => {
  const r = nwFull({ skipChecksWhenOnly: ["*.txt"], ci: [
    { name: "audit", run: "echo audited", network: true, paths: ["requirements*.txt"] },
    { name: "plain", run: "echo plain-ran", paths: ["requirements*.txt"] }] }, "requirements.txt");
  assert.ok(hasLine(r.out, "PASS audit") && has(r.out, "audited") &&
    hasLine(r.out, "SKIP plain (only qualityGates.skipChecksWhenOnly files changed)") && !has(r.out, "plain-ran"), r.out);
});
test("network: an unreadable paths glob runs the marked check in a skipped-files full run, with the notice, as --changed does", () => {
  const r = nwFull({ skipChecksWhenOnly: ["*.txt"], ci: [{ name: "audit", run: "echo audited", network: true, paths: ["[z-a].txt"] }] }, "requirements.txt");
  assert.ok(hasLine(r.out, "PASS audit") && has(r.err, "cannot read paths glob '[z-a].txt' of audit"), r.out + r.err);
});
test("network: the --stop stamp names a failing marked endOfTurn check first, then the suffix", () => {
  const sd = join(tmp, "nw-stop");
  fresh(sd);
  writeFileSync(join(sd, ".gitignore"), ".agent-kit/\n");
  git(sd, "init", "-q", "-b", "main"); git(sd, "add", "-A"); git(sd, "commit", "-qm", "base");
  writeFileSync(join(sd, "a.txt"), "x\n");
  putJson(cfgPath(sd), { qualityGates: { endOfTurn: [{ name: "audit", run: "exit 1", network: true }] } });
  const r = bin(sd, ["--stop"]);
  const sp = chomp(run(BIN, ["--stamp"], { cwd: sd, env: { PATH: gitPath(), HOME: tmp } }).out);
  assert.ok(r.code === 1 && existsSync(sp), r.out);
  assert.deepEqual(JSON.parse(readFileSync(sp, "utf8")).failed, ["audit (needs the network)"]);
});

// Proves ak-state (ak-discipline): path and save resolve to the primary checkout from any worktree, a re-save keeps
// every section, a branch without a PR or without gh saves "PR: none", bad names exit 2, check names unfilled
// sections, diff lists what changed since the save, and status rows carry uncommitted, unpushed, merged, PR (with
// its #n or !n ref), fresh, state, protected (main by default), primary and current per row, a named save on its
// branch's row, with the counts, and read config.local.json over config.json. Also the context-limit hook.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fakeBin, pathOnly } from "../../scripts/lib/fakes.ts";
import { git, gitEnv, gitPath, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const KIT = kitRoot();
const BIN = join(KIT, "plugins/ak-discipline/bin/ak-state");
const AKGIT = join(KIT, "plugins/ak-git/bin");
const tmp = tempDir("ak-work-state");
const P = join(tmp, "proj");
const WTA = join(tmp, "wt-a");
const STATE = join(P, ".agent-kit/state");
const J = JSON.stringify;

// origin (bare) <- primary on develop; feat/a in a worktree (1 unpushed commit, 1 uncommitted file);
// feat/done merged into develop and pushed; feat/local never pushed, no worktree.
git(tmp, "init", "-q", "--bare", "-b", "develop", join(tmp, "origin.git"));
git(tmp, "init", "-q", "-b", "develop", P);
git(P, "remote", "add", "origin", join(tmp, "origin.git"));
mkdirSync(join(P, ".agent-kit"), { recursive: true });
writeFileSync(join(P, ".agent-kit/config.json"), '{"protectedBranches": ["develop"]}\n');
git(P, "commit", "-q", "--allow-empty", "-m", "base");
git(P, "push", "-q", "-u", "origin", "develop");
git(P, "checkout", "-q", "-b", "feat/done");
git(P, "commit", "-q", "--allow-empty", "-m", "done");
git(P, "push", "-q", "-u", "origin", "feat/done");
git(P, "checkout", "-q", "develop");
git(P, "merge", "-q", "--ff-only", "feat/done");
git(P, "push", "-q", "origin", "develop");
git(P, "checkout", "-q", "-b", "feat/local");
git(P, "commit", "-q", "--allow-empty", "-m", "local only");
git(P, "checkout", "-q", "develop");
git(P, "worktree", "add", "-q", "-b", "feat/a", WTA, "origin/develop");
git(WTA, "push", "-q", "-u", "origin", "feat/a");
git(WTA, "commit", "-q", "--allow-empty", "-m", "a unpushed");
writeFileSync(join(WTA, "new.txt"), "x\n");

// gh stub: feat/a has PR #7 open and an older closed #3; feat/done has #5 merged; any other --head has none.
// A --jq filter runs on the canned JSON, as gh does.
const ghDir = join(tmp, "bin");
fakeBin(ghDir, "gh", `
const a = process.argv.slice(2);
if (a[0] + " " + a[1] !== "pr list") process.exit(1);
let head = "", f = ".";
for (let i = 0; i < a.length; i++) { if (a[i] === "--head") head = a[++i]; else if (a[i] === "--jq") f = a[++i]; }
const o = !head ? '[{"number":3,"state":"CLOSED","headRefName":"feat/a"},{"number":7,"state":"OPEN","headRefName":"feat/a"},{"number":5,"state":"MERGED","headRefName":"feat/done"}]'
  : head === "feat/a" ? '[{"number":7,"state":"OPEN"}]' : "[]";
const r = require("child_process").spawnSync("jq", ["-r", f], { input: o, encoding: "utf8" });
process.stdout.write(r.stdout);`);
const BASEPATH = [AKGIT, ghDir, gitPath()].join(delimiter); // ak-state reaches gh through ak-forge (ak-git)

const envOf = (pathv: string = BASEPATH) => ({ ...gitEnv(), PATH: pathv });
const ak = (cwd: string, args: string[], pathv?: string) => run(BIN, args, { cwd, env: envOf(pathv) });
const trim = (s: string) => s.replace(/\n+$/, "");
const lineOf = (s: string) => s.split("\n");
const status = (args: string[] = [], pathv?: string): any => {
  const r = ak(P, ["status", ...args], pathv);
  assert.equal(r.code, 0, r.err);
  return JSON.parse(r.out);
};
const f = join(STATE, "feat-a.md");

test("path: branch name, slash to dash, in the primary checkout", () => {
  assert.equal(trim(ak(WTA, ["path"]).out), `${STATE}/feat-a.md`);
});
test("path: named work", () => {
  assert.equal(trim(ak(WTA, ["path", "other/x"]).out), `${STATE}/other-x.md`);
});
test("path: '..' refused", () => {
  const r = ak(WTA, ["path", "../x"]);
  assert.equal(r.code, 2);
  assert.match(r.out + r.err, /bad name/);
});
test("save: creates the file, lists uncommitted files", () => {
  assert.equal(trim(ak(WTA, ["save"]).out), `created ${f}\nuncommitted: ?? new.txt`);
});
test("save: a project without /ak-init's ignore line still never commits the state file", () => {
  assert.equal(run("git", ["check-ignore", "-q", ".agent-kit/state/feat-a.md"], { cwd: P, env: envOf() }).code, 0);
});
test("save: header facts and sections", () => {
  const ls = lineOf(readFileSync(f, "utf8"));
  assert.ok(ls.includes("- Branch: feat/a"));
  assert.ok(ls.includes(`- Worktree: ${WTA}`));
  assert.ok(ls.includes("- PR: #7 OPEN"));
  assert.ok(ls.some((l) => /^- Commit: [0-9a-f]* a unpushed$/.test(l)));
  assert.ok(ls.includes("## Tried, did not work"));
  assert.ok(!ls.some((l) => /do not retry/i.test(l)));
});
test("save again: updates in place", () => {
  writeFileSync(f, lineOf(readFileSync(f, "utf8")).map((l) =>
    /^_One or two lines: the task/.test(l) ? "Wiring the hook; fixtures half done." : l.replace(/^- Commit: .*/, "- Commit: old")).join("\n"));
  git(WTA, "commit", "-q", "--allow-empty", "-m", "second \\ commit");
  assert.equal(ak(WTA, ["save"]).out.split("\n")[0], `updated ${f}`);
});
test("save again: sections kept, header refreshed", () => {
  const ls = lineOf(readFileSync(f, "utf8"));
  assert.ok(ls.some((l) => l.startsWith("Wiring the hook")));
  assert.ok(ls.some((l) => /^- Commit: [0-9a-f]* second \\ commit$/.test(l)));
  assert.equal(ls.filter((l) => l.startsWith("- Commit: ")).length, 1);
});

test("status: development branch from config", () => {
  const s = status();
  assert.equal(s.development, "develop");
  assert.equal(s.base, "origin/develop");
  assert.equal(s.prs_known, true);
});
test("status: state file row", () => {
  const s = status();
  assert.ok(s.states[0].saved);
  assert.deepEqual(s.states, [{ name: "feat-a", file: f, branch: "feat/a", saved: s.states[0].saved, stopped: "Wiring the hook; fixtures half done." }]);
});
test("status: feat/a worktree row", () => {
  const w = status().worktrees.find((x: any) => x.branch === "feat/a");
  assert.equal(w.uncommitted, 1);
  assert.equal(w.unpushed, 2);
  assert.equal(w.merged, false);
  assert.deepEqual(w.pr, { number: 7, state: "OPEN", ref: "#7" });
  assert.equal(w.state, "feat-a");
  assert.equal(w.missing, false);
});
test("status: primary row", () => {
  const w = status().worktrees[0];
  assert.equal(w.path, P);
  assert.equal(w.branch, "develop");
  assert.equal(w.unpushed, 0);
  assert.equal(w.pr, null);
});
test("status: merged branch row", () => {
  const b = status().branches.find((x: any) => x.branch === "feat/done");
  assert.equal(b.merged, true);
  assert.equal(b.unpushed, 0);
  assert.deepEqual(b.pr, { number: 5, state: "MERGED", ref: "#5" });
  assert.equal(b.state, null);
});
test("status: never-pushed branch row", () => {
  const b = status().branches.find((x: any) => x.branch === "feat/local");
  assert.equal(b.unpushed, "no upstream");
  assert.equal(b.merged, false);
  assert.equal(b.pr, null);
});
test("status: worktree branches not repeated", () => {
  const names = status().branches.map((x: any) => x.branch);
  assert.ok(!names.includes("feat/a"));
  assert.ok(!names.includes("develop"));
});
test("status: protected, primary and current flags", () => {
  const s = status();
  const w0 = s.worktrees[0];
  assert.ok(w0.protected && w0.primary && w0.current);
  const wa = s.worktrees.find((x: any) => x.branch === "feat/a");
  assert.equal(wa.protected, false);
  assert.equal(wa.primary, false);
  assert.equal(wa.current, false);
  assert.equal(s.branches.find((x: any) => x.branch === "feat/local").protected, false);
});
test("status: counts from the rows", () => {
  assert.deepEqual(status().counts, { rows: 4, uncommitted: 2, unpushed: 2, merged: 2, saved: 1 });
});
test("status: a fresh branch is fresh, not merged (as ak-git-sync keeps it)", () => {
  // A branch with no commits of its own is not "merged" (ak-git-sync keeps it as fresh): fresh, not merged.
  git(P, "branch", "feat/new", "origin/develop");
  const s = status();
  const nw = s.branches.find((x: any) => x.branch === "feat/new");
  assert.equal(nw.merged, false);
  assert.equal(nw.fresh, true);
  const dn = s.branches.find((x: any) => x.branch === "feat/done");
  assert.equal(dn.merged, true);
  assert.equal(dn.fresh, false);
  git(P, "branch", "-q", "-D", "feat/new");
});
test("status: a GitLab MR row's ref is !n", () => {
  // On GitLab a PR row's ref is !n (an MR), from ak-forge which.
  const d = join(tmp, "glstatus");
  fakeBin(d, "ak-forge", `
const a = process.argv.slice(2);
if (a[0] === "which") console.log("gitlab gitlab.com acme/widget");
else if (a[0] === "pr") console.log('[{"number":9,"state":"OPEN","head":"feat/a"}]');
else process.exit(1);`);
  const w = status([], `${d}${delimiter}${BASEPATH}`).worktrees.find((x: any) => x.branch === "feat/a");
  assert.deepEqual(w.pr, { number: 9, state: "OPEN", ref: "!9" });
});
test("status: config.local.json wins over config.json", () => {
  writeFileSync(join(P, ".agent-kit/config.local.json"), '{"branchStrategy": {"development": "trunk"}}\n');
  assert.equal(status(["--offline"]).development, "trunk");
});
test("status: no branchStrategy, origin/HEAD (develop) before the first protectedBranches name", () => {
  writeFileSync(join(P, ".agent-kit/config.local.json"), '{"protectedBranches": ["main", "develop"]}\n');
  git(P, "remote", "set-head", "origin", "develop");
  assert.equal(status(["--offline"]).development, "develop");
  git(P, "remote", "set-head", "origin", "-d");
  rmSync(join(P, ".agent-kit/config.local.json"));
});

// check: a fresh template is all hints; filled, it prints nothing. diff: commits and files since the save.
test("check: fresh template is an empty file", () => {
  ak(WTA, ["save", "tmpl"]);
  const r = ak(WTA, ["check", "tmpl"]);
  const ls = lineOf(r.out);
  assert.equal(r.code, 1);
  assert.ok(ls.includes("empty file"));
  assert.ok(ls.includes("hint: Tried, did not work"));
});
// A file saved before the rename keeps its "## Failed — do not retry" heading: check reads it, save never rewrites it.
test("check and save: an older file's heading is read and kept", () => {
  const old = join(STATE, "old.md");
  writeFileSync(old, "# Work state: old\n\n- Branch: feat/a\n- Saved: x\n\n## Next step\n\nWrite the test.\n\n" +
    "## Failed — do not retry\n\n- jose v5 — ERR_REQUIRE_ESM.\n");
  assert.deepEqual([ak(WTA, ["check", "old"]).code, ak(WTA, ["check", "old"]).out], [0, ""]);
  ak(WTA, ["save", "old"]);
  assert.ok(lineOf(readFileSync(old, "utf8")).includes("## Failed — do not retry"));
  rmSync(old);
});
test("check: filled file prints nothing, exit 0", () => {
  const t = join(STATE, "tmpl.md");
  writeFileSync(t, lineOf(readFileSync(t, "utf8")).map((l) => (/^_.*_$/.test(l) ? "filled" : l)).join("\n"));
  const r = ak(WTA, ["check", "tmpl"]);
  assert.equal(r.code, 0);
  assert.equal(r.out, "");
});
test("diff: new commit and uncommitted file listed", () => {
  git(WTA, "commit", "-q", "--allow-empty", "-m", "after the save");
  const ls = lineOf(ak(WTA, ["diff", "tmpl"]).out);
  assert.ok(ls.includes(`worktree: present ${WTA}`));
  assert.ok(ls.includes("branch: feat/a -> feat/a"));
  assert.ok(ls.some((l) => /^  [0-9a-f]* after the save$/.test(l)));
  assert.ok(ls.includes("  ?? new.txt"));
  rmSync(join(STATE, "tmpl.md"));
});

// The PR line when the lookup cannot run, on feat/a (the gh stub has #7): no gh (ak-forge exits 3) is none; gh without
// ak-forge (ak-git not installed) or ak-forge printing no JSON is unknown.
const nogh = pathOnly("bash node git jq awk sed head tail grep cat mv rm mkdir mktemp date dirname readlink".split(" "), join(tmp, "nogh"));
const badforge = join(tmp, "badforge");
fakeBin(badforge, "ak-forge", `console.log("garbage");`);
const nopr = join(STATE, "nopr.md");
const prLine = (pathv: string) => {
  ak(WTA, ["save", "nopr"], pathv);
  const t = readFileSync(nopr, "utf8");
  rmSync(nopr, { force: true });
  return lineOf(t);
};
for (const [want, dir, label] of [
  ["none", AKGIT, "gh not installed"],
  ["unknown", ghDir, "gh without ak-forge"],
  ["unknown", badforge, "ak-forge output not JSON"],
] as const) {
  test(`save: ${label} saves PR: ${want}`, () => {
    assert.ok(prLine(`${dir}${delimiter}${nogh}`).includes(`- PR: ${want}`));
  });
}
test("save: a GitLab MR saves PR: !9 OPEN", () => {
  // which --offline cannot see a self-hosted GitLab (the glab probe finds it), so the prefix comes from which itself.
  const d = join(tmp, "glforge");
  fakeBin(d, "ak-forge", `
const a = process.argv.slice(2), k = a[0] + " " + (a[1] ?? "");
if (k === "which --offline") console.log("github gl.example.com acme/widget");
else if (a[0] === "which") console.log("gitlab gl.example.com acme/widget");
else if (a[0] === "pr") console.log('[{"number":9,"state":"OPEN"}]');`);
  assert.ok(prLine(`${d}${delimiter}${nogh}`).includes("- PR: !9 OPEN"));
});
test("save: a hanging forge probe times out, the prefix comes from the offline read", () => {
  // An unreachable forge host: which (with the glab probe) hangs past the 20 s limit; the save finishes on the offline read.
  const d = join(tmp, "hangforge");
  fakeBin(d, "ak-forge", `
const a = process.argv.slice(2), k = a[0] + " " + (a[1] ?? "");
if (k === "which --offline") console.log("gitlab gitlab.com acme/widget");
else if (a[0] === "which") setTimeout(() => console.log("github x -"), 25000);
else if (a[0] === "pr") console.log('[{"number":9,"state":"OPEN"}]');`);
  // the 20 s limit becomes 1 s here: the timeout path is the same, the case no longer waits 20 s
  fakeBin(d, "timeout", `
const a = process.argv.slice(3);
const r = require("child_process").spawnSync(a[0], a.slice(1), { stdio: "inherit", timeout: 1000 });
process.exit(r.error ? 124 : r.status ?? 1);`);
  const t0 = Date.now();
  const ls = prLine(`${d}${delimiter}${nogh}`);
  assert.ok(Date.now() - t0 < 25000);
  assert.ok(ls.includes("- PR: !9 OPEN"));
});
test("status --offline: PR state unknown, gh not called", () => {
  const s = status(["--offline"]);
  assert.equal(s.prs_known, false);
  assert.equal(s.worktrees[0].pr, "unknown");
});
test("status: deleted worktree folder is marked missing", () => {
  rmSync(WTA, { recursive: true, force: true });
  const w = status(["--offline"]).worktrees.find((x: any) => x.branch === "feat/a");
  assert.ok(w.missing);
  assert.equal(w.uncommitted, null);
});

test("save: a branch without a PR saves PR: none", () => {
  const wt = join(tmp, "wt-nopr");
  git(P, "worktree", "add", "-q", "-b", "feat/nopr", wt, "origin/develop");
  ak(wt, ["save"]);
  assert.ok(lineOf(readFileSync(join(STATE, "feat-nopr.md"), "utf8")).includes("- PR: none"));
});

// A named save (/ak-save <name>) joins its branch's row by the Branch header; main is protected by default.
test("status: a named save fills its branch's row", () => {
  const wt = join(tmp, "wt-login");
  git(P, "worktree", "add", "-q", "-b", "feat/login", wt, "origin/develop");
  git(P, "branch", "main", "develop");
  ak(wt, ["save", "fix-login"]);
  const s = status(["--offline"]);
  assert.equal(s.worktrees.find((x: any) => x.branch === "feat/login").state, "fix-login");
  assert.deepEqual(s.unjoined, []);
  assert.equal(s.counts.rows, s.worktrees.length + s.branches.length);
});
test("status: main is protected when production is not set", () => {
  assert.ok(status(["--offline"]).branches.find((x: any) => x.branch === "main").protected);
});
// protectedBranches globs: * matches / too, a glob needs its slash, the development fallback skips a glob;
// no config keeps main protected only
test("status: a protectedBranches glob marks its branches protected", () => {
  git(P, "branch", "hotfix/1/a", "develop");
  git(P, "branch", "hotfix-notes", "develop");
  writeFileSync(join(P, ".agent-kit/config.json"), '{"protectedBranches": ["hotfix/*", "develop"]}\n');
  const s = status(["--offline"]);
  assert.ok(s.branches.find((x: any) => x.branch === "hotfix/1/a").protected);
  assert.equal(s.branches.find((x: any) => x.branch === "hotfix-notes").protected, false);
  assert.equal(s.development, "develop");
});
test("status: no config, main protected and a hotfix branch not", () => {
  const c = join(P, ".agent-kit/config.json");
  renameSync(c, join(tmp, "config.json"));
  const s = status(["--offline"]);
  assert.ok(s.branches.find((x: any) => x.branch === "main").protected);
  assert.equal(s.branches.find((x: any) => x.branch === "hotfix/1/a").protected, false);
  renameSync(join(tmp, "config.json"), c);
});
test("outside git: exit 2", () => {
  const r = ak(tmp, ["status"]);
  assert.equal(r.code, 2);
  assert.match(r.out + r.err, /not inside a git repository/);
});

// the context-limit hook warns once per session and agent (the hook fixtures cannot assert an empty output).
test("context-limit: warns once per session, separately per subagent", () => {
  const H = join(KIT, "plugins/ak-discipline/hooks/main.mjs");
  const h = join(tmp, "h");
  mkdirSync(join(h, ".agent-kit"), { recursive: true });
  mkdirSync(join(h, "tmp"), { recursive: true });
  mkdirSync(join(h, "s/subagents"), { recursive: true });
  writeFileSync(join(h, ".agent-kit/config.json"), '{"context": {"warnTokens": 600000, "stopTokens": 700000}}\n');
  const tr = '{"type":"assistant","message":{"usage":{"input_tokens":650000}}}\n';
  writeFileSync(join(h, "s.jsonl"), tr);
  writeFileSync(join(h, "s/subagents/agent-x1.jsonl"), tr);
  const warnOnce = (agent: string) => run("node", [H, "PostToolUse", "context-limit"], {
    env: { ...envOf(gitPath()), TMPDIR: join(h, "tmp") },
    input: J({ hook_event_name: "PostToolUse", session_id: "s", cwd: h, transcript_path: `${h}/s.jsonl`, tool_name: "Bash",
      tool_input: { command: "ls" }, ...(agent ? { agent_id: agent } : {}) }),
  }).out;
  const first = warnOnce(""), second = warnOnce(""), sub = warnOnce("x1");
  assert.match(first, /ak-state save/);
  assert.equal(second, "");
  assert.match(sub, /ak-state save/);
});

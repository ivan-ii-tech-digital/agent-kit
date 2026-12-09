// ak-forge (ak-git) offline on GitHub: a file-driven gh stub (scripts/lib/fakes.ts fakeForge) logs each call's argv to
// $FAKE/gh.log, replies from $FAKE/out.<arg1>_<arg2> / err.<…> / rc.<…> and applies --jq with real jq.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fakeBin, fakeForge, pathOnly } from "../../scripts/lib/fakes.ts";
import { git, gitEnv, gitPath, kitRoot, run as spawn, tempDir } from "../../scripts/lib/harness.ts";

const B = join(kitRoot(), "plugins/ak-git/bin/ak-forge");
const tmp = tempDir("ak-forge");
const stub = join(tmp, "stub");
fakeForge(stub, "gh");
fakeForge(stub, "glab", { prefix: "g" });
fakeBin(stub, "ssh", `const fs = require("fs"), F = process.env.FAKE;
fs.appendFileSync(F + "/ssh.log", process.argv.slice(2).join(" ") + "\\n");
try { process.stderr.write(fs.readFileSync(F + "/ssh.err", "utf8")); } catch {}
process.exitCode = 1;`);
const farm = (name: string, extra: string[] = []) =>
  pathOnly(["node", "bash", "jq", "mktemp", "rm", "head", "tail", "grep", "cat", "dirname", "readlink", "sed", ...extra], join(tmp, name));
const nogh = farm("nogh");
const noforge = farm("noforge", ["git"]);

let n = 0;
const fresh = (): string => { const F = join(tmp, `case${++n}`); mkdirSync(F, { recursive: true }); return F; };
const w = (F: string, name: string, s: string) => { mkdirSync(join(F, name, ".."), { recursive: true }); writeFileSync(join(F, name), s); };
const nl = (s: string) => s.replace(/\n+$/, "");

type R = { rc: number; out: string; err: string };
function run(F: string, args: string[], o: { path?: string; cwd?: string; env?: Record<string, string> } = {}): R {
  // TMPDIR: the ssh-login cache stays in the case; gitEnv() already hides the developer's ~/.gitconfig
  const env: NodeJS.ProcessEnv = { ...gitEnv(), FAKE: F, TMPDIR: F, PATH: o.path ?? `${stub}${delimiter}${gitPath()}` };
  delete env.GH_TOKEN; delete env.GITHUB_TOKEN; // the outer session's gh token never reaches a case
  Object.assign(env, o.env);
  const r = spawn(B, args, { cwd: o.cwd ?? F, env });
  return { rc: r.code, out: nl(r.out), err: nl(r.err) };
}
// the fakes' argv line: words of safe characters bare, others single-quoted
const qq = (s: string) => (/^[A-Za-z0-9_/.:=@%+,-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
const q = (...a: string[]) => a.map(qq).join(" ");
const raw = (F: string, f: string) => (existsSync(join(F, f)) ? readFileSync(join(F, f), "utf8") : "");
const log = (F: string) => nl(raw(F, "gh.log"));
const nlog = (F: string) => raw(F, "gh.log").split("\n").length - 1;
const logGrep = (F: string, re: RegExp) => log(F).split("\n").filter((l) => re.test(l));
const glog = (F: string) => nl(raw(F, "glab.log"));
const calls = (F: string) => raw(F, "glab.log").split("\n").length - 1;
const eq = (want: unknown, got: unknown) => assert.equal(got, want);

const VIEW = "number,title,url,state,isDraft,author,headRefName,baseRefName,headRefOid,isCrossRepository,mergeCommit,mergeable,mergeStateStatus";
const j = (s: string) => JSON.parse(s);

// pr view
{
  const F = fresh();
  w(F, "out.pr_view", '{"number":12,"title":"t","url":"u","state":"OPEN","isDraft":false,"author":{"login":"a"},"headRefName":"feat/x","baseRefName":"develop","headRefOid":"abc","isCrossRepository":false,"mergeCommit":null,"mergeable":"UNKNOWN","mergeStateStatus":"CLEAN"}');
  const r = run(F, ["pr", "view", "12"]);
  test("pr view: gh args", () => eq(q("pr", "view", "12", "--json", VIEW), log(F)));
  test("pr view: keys", () => eq('["author","base","crossRepo","draft","head","headSha","mergeCommit","mergeState","number","state","title","url"]', JSON.stringify(Object.keys(j(r.out)).sort())));
  test("pr view: not MERGEABLE + CLEAN is UNKNOWN", () => eq("UNKNOWN", j(r.out).mergeState));
  test("pr view: author login, no merge commit", () => eq('"a" null', `${JSON.stringify(j(r.out).author)} ${JSON.stringify(j(r.out).mergeCommit)}`));
  test("pr view: GH_PROMPT_DISABLED exported", () => eq("1", nl(raw(F, "prompt"))));
}
{
  const F = fresh();
  w(F, "out.pr_view", '{"state":"MERGED","mergeCommit":{"oid":"def"},"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN"}');
  const r = run(F, ["pr", "view"]);
  test("pr view (current branch): gh args", () => eq(q("pr", "view", "--json", VIEW), log(F)));
  test("pr view: merge commit oid, MERGEABLE + CLEAN stays CLEAN", () => {
    const o = j(r.out);
    eq('"MERGED" "def" "CLEAN"', `${JSON.stringify(o.state)} ${JSON.stringify(o.mergeCommit)} ${JSON.stringify(o.mergeState)}`);
  });
}
{
  const F = fresh();
  w(F, "out.pr_view", '{"mergeable":"UNKNOWN","mergeStateStatus":"HAS_HOOKS"}');
  const r = run(F, ["pr", "view", "12"]);
  test("pr view: not MERGEABLE + HAS_HOOKS is UNKNOWN", () => eq("UNKNOWN", j(r.out).mergeState));
}
for (const ref of ["#12", "https://github.com/o/r/pull/12", "https://github.com/o/r/pull/12/files?x#y", "https://github.com/o/r/pull/12#c"]) {
  const F = fresh(); run(F, ["pr", "view", ref]);
  test(`ref '${ref}'`, () => eq(q("pr", "view", "12"), log(F).split(" ").slice(0, 3).join(" ")));
}
for (const ref of ["12a", "../12", "", "https://github.com/o/r/pull/12x", "https://evil.example/o/r/pull/12", "#-1"]) {
  const F = fresh(); const r = run(F, ["pr", "view", ref]);
  test(`bad ref '${ref}': exit 64, gh not called`, () => eq("64 0", `${r.rc} ${nlog(F)}`));
}

// pr checks
{
  const F = fresh();
  w(F, "out.pr_checks", '[{"name":"gates","bucket":"pending","link":"https://github.com/o/r/actions/runs/123/job/9"}]'); w(F, "rc.pr_checks", "8\n");
  const r = run(F, ["pr", "checks", "5"]);
  test("pr checks: gh args", () => eq(q("pr", "checks", "5", "--json", "name,bucket,link"), log(F)));
  test("pr checks: gh exit 8 (pending) is success, id from the run link", () =>
    eq('0 [{"name":"gates","bucket":"pending","link":"https://github.com/o/r/actions/runs/123/job/9","id":"123"}]', `${r.rc} ${r.out}`));
}
{
  const F = fresh();
  w(F, "out.pr_checks", '[{"name":"ext","bucket":"pass","link":"https://example.com/check/1"}]');
  const r = run(F, ["pr", "checks", "5"]);
  test("pr checks: a link without a run id", () => eq("0 null", `${r.rc} ${JSON.stringify(j(r.out)[0].id)}`));
}
{
  const F = fresh(); w(F, "err.pr_checks", "no checks reported on the 'x' branch\n"); w(F, "rc.pr_checks", "1\n");
  const r = run(F, ["pr", "checks", "5"]);
  test("pr checks: no checks reported is []", () => eq("0 []", `${r.rc} ${r.out}`));
}
{
  const F = fresh(); w(F, "err.pr_checks", "HTTP 502: bad gateway\n"); w(F, "rc.pr_checks", "1\n");
  const r = run(F, ["pr", "checks", "5"]);
  test("pr checks: another gh error is exit 1 with its first line", () => eq("1 ak-forge: HTTP 502: bad gateway", `${r.rc} ${r.err}`));
}

// pr merge
const gitrepo = (F: string) => git(F, "init", "-q", F);
const V = { title: "fix: x", headRefName: "feat/x", headRefOid: "abc1234", isCrossRepository: false };
const Vs = JSON.stringify(V);
{
  const F = fresh(); gitrepo(F); w(F, "out.pr_view", Vs); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("pr merge: default subject '<title> (#n)', squash, only the green sha", () =>
    eq(q("pr", "merge", "12", "--squash", "--match-head-commit", "abc1234", "--subject", "fix: x (#12)", "--body-file", "b"), logGrep(F, /^pr merge/).join("\n")));
  test("pr merge: exit 0, no output, one pr view", () => eq("0  1", `${r.rc} ${r.out} ${logGrep(F, /^pr view/).length}`));
}
{
  const F = fresh(); w(F, "out.pr_view", Vs); w(F, "b", "body\n"); w(F, "err.pr_merge", "a note\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("pr merge: gh's stderr forwarded on success", () => eq("0 a note", `${r.rc} ${r.err}`));
}
{
  const F = fresh(); w(F, "out.pr_view", JSON.stringify({ ...V, headRefOid: "def5678" })); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("pr merge: a head other than --sha is exit 6, no pr merge", () =>
    eq("6 ak-forge: head moved: PR 12 is at def5678, not abc1234; wait for its checks again 0", `${r.rc} ${r.err} ${logGrep(F, /^pr merge/).length}`));
}
for (const a of ["--body-file b", "--sha abc --body-file b", "--sha ABC1234 --body-file b", "--sha abc1234;x --body-file b"]) {
  const F = fresh(); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", ...a.split(" ")]);
  test(`pr merge without a valid --sha (${a}): exit 64, gh not called`, () => eq("64 0", `${r.rc} ${nlog(F)}`));
}
for (const h of ["main", "develop", "release/1.2", "prod"]) { // the default, protectedBranches, release/*, the production branch
  const F = fresh(); gitrepo(F);
  w(F, ".agent-kit/config.json", '{"protectedBranches":["develop"],"branchStrategy":{"development":"main","production":"prod"}}\n');
  w(F, "out.pr_view", JSON.stringify({ ...V, headRefName: h })); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b", "--delete-branch"]);
  test(`pr merge --delete-branch on protected head ${h}: exit 2, no pr merge`, () =>
    eq(`2 ak-forge: refused, --delete-branch on protected branch ${h}; merge without it 0`, `${r.rc} ${r.err} ${logGrep(F, /^pr merge/).length}`));
}
{
  const F = fresh(); // not a git repo: ak-git-sync cannot tell, so the head counts as protected
  w(F, "out.pr_view", Vs); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b", "--delete-branch"]);
  test("pr merge --delete-branch where protection cannot be read: exit 2, no pr merge", () => eq("2 0", `${r.rc} ${logGrep(F, /^pr merge/).length}`));
}

// --delete-branch never reaches gh (gh would remove the linked worktree holding the head and git branch -D it; the
// stub does that when given the flag): ak-forge deletes the remote branch itself under ak-pr-wait --sync's guards.
function dr(head: string, cross = false): { F: string; S: string } {
  const F = fresh();
  git(F, "init", "-q", "--bare", join(F, "origin.git")); git(F, "init", "-q", join(F, "w"));
  const W = join(F, "w");
  git(W, "remote", "add", "origin", join(F, "origin.git"));
  w(W, ".gitignore", ".env.local\n"); git(W, "add", ".gitignore"); git(W, "commit", "-q", "-m", "base");
  git(W, "branch", head); git(W, "push", "-q", "origin", "HEAD", head);
  const X = join(W, ".claude/worktrees/x");
  git(W, "worktree", "add", "-q", X, head); w(X, ".env.local", "SECRET=1\n");
  w(F, "wt", `${X}\n`);
  const S = git(W, "rev-parse", head); w(F, "b", "body\n");
  w(F, "out.pr_view", JSON.stringify({ title: "fix: x", headRefName: head, headRefOid: S, isCrossRepository: cross }));
  return { F, S };
}
const drun = (F: string, S: string) => run(F, ["pr", "merge", "12", "--sha", S, "--body-file", "../b", "--delete-branch"], { cwd: join(F, "w") });
const remoteLines = (F: string) => { const o = git(join(F, "w"), "ls-remote", "origin", "refs/heads/feat/x"); return o ? o.split("\n").length : 0; };
{
  const { F, S } = dr("feat/x"); const r = drun(F, S);
  test("--delete-branch: gh pr merge never gets --delete-branch", () => eq("0 0", `${r.rc} ${logGrep(F, /^pr merge/).filter((l) => l.includes("--delete-branch")).length}`));
  test("--delete-branch: the linked worktree, its ignored .env.local and the local branch stay", () =>
    eq("SECRET=1 feat/x", `${nl(raw(F, "w/.claude/worktrees/x/.env.local"))} ${git(join(F, "w"), "branch", "--list", "feat/x").replace(/[ *+]/g, "")}`));
  test("--delete-branch: the remote branch is deleted", () => eq("deleted remote branch feat/x 0", `${r.err} ${remoteLines(F)}`));
}
{
  const { F, S } = dr("feat/x"); git(join(F, "w"), "push", "-q", "origin", "--delete", "feat/x"); const r = drun(F, S);
  test("--delete-branch, remote branch already gone: kept, exit 0", () => eq("0 kept remote branch feat/x: already gone", `${r.rc} ${r.err}`));
}
{
  const { F, S } = dr("feat/x"); const X = join(F, "w/.claude/worktrees/x");
  git(X, "commit", "-q", "--allow-empty", "-m", "late"); git(X, "push", "-q", "origin", "feat/x");
  const r = drun(F, S);
  test("--delete-branch, a push after the merge: kept, exit 0", () =>
    eq("0 1", `${r.rc} ${r.err.split("\n").filter((l) => l.startsWith("kept remote branch feat/x: its tip moved after the merge")).length}`));
}
{
  const { F, S } = dr("feat/x", true); const r = drun(F, S);
  test("--delete-branch on a fork's PR: kept, the branch stays", () =>
    eq("0 kept remote branch feat/x: the PR comes from a fork 1", `${r.rc} ${r.err} ${remoteLines(F)}`));
}
{
  const { F, S } = dr("feat/x"); w(F, "err.pr_merge", "Head branch was modified\n"); w(F, "rc.pr_merge", "1\n");
  const r = drun(F, S);
  test("--delete-branch, gh refuses the merge: exit 1, nothing deleted", () => eq("1 ak-forge: Head branch was modified 1", `${r.rc} ${r.err} ${remoteLines(F)}`));
}

{
  const F = fresh(); w(F, "err.pr_view", "HTTP 404\n"); w(F, "rc.pr_view", "1\n"); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("pr merge: a failing pr view is exit 1 with its line, no pr merge", () => eq("1 ak-forge: HTTP 404 0", `${r.rc} ${r.err} ${logGrep(F, /^pr merge/).length}`));
}
{
  const F = fresh(); w(F, "out.pr_view", JSON.stringify({ ...V, title: "Generated with x" })); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("attribution in the PR title (default subject): exit 2, no pr merge", () => eq("2 0", `${r.rc} ${logGrep(F, /^pr merge/).length}`));
}
{
  const F = fresh(); w(F, "s", "feat: y\n"); w(F, "b", "body\n"); w(F, "out.pr_view", Vs);
  run(F, ["pr", "merge", "#12", "--sha", "abc1234", "--subject-file", "s", "--body-file", "b"]);
  test("pr merge --subject-file: that subject", () =>
    eq(q("pr", "merge", "12", "--squash", "--match-head-commit", "abc1234", "--subject", "feat: y", "--body-file", "b"), logGrep(F, /^pr merge/).join("\n")));
}

// attribution refusal
{
  const F = fresh(); w(F, "b", "body\n\nco-authored-by: a <a@b>\n"); w(F, "out.pr_view", Vs);
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("attribution in the body: exit 2, no gh call (not even pr view)", () => eq("2 0", `${r.rc} ${nlog(F)}`));
}
for (const l of ["🤖 Generated with [Claude Code](https://claude.com/claude-code)", " Co-authored-by: a <a@b>", "Generated  with x", "- GENERATED WITH x"]) {
  const F = fresh(); w(F, "b", `body\n\n${l}\n`);
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test(`attribution line '${l}' in the body: exit 2, no gh call`, () => eq("2 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "b", "Regenerated with care.\nGenerated within limits.\n"); w(F, "out.pr_view", Vs);
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--body-file", "b"]);
  test("no attribution line: 'Regenerated with', 'Generated within' merge", () => eq("0 1", `${r.rc} ${logGrep(F, /^pr merge/).length}`));
}
{
  const F = fresh(); w(F, "s", "Generated with x\n"); w(F, "b", "body\n");
  const r = run(F, ["pr", "merge", "12", "--sha", "abc1234", "--subject-file", "s", "--body-file", "b"]);
  test("attribution in the subject file: exit 2, no pr merge", () => eq("2 0", `${r.rc} ${logGrep(F, /^pr merge/).length}`));
}
{
  const F = fresh(); w(F, "t", "Generated with x\n"); w(F, "b", "body\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
  test("attribution in the pr create title: exit 2, no gh call", () => eq("2 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "t", "feat: z\n"); w(F, "b", "body\n\nco-authored-by: a <a@b>\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
  test("attribution in the pr create body: exit 2, no gh call", () => eq("2 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "t", "Generated with x\n");
  const r = run(F, ["pr", "edit", "3", "--title-file", "t"]);
  test("attribution in the pr edit title: exit 2, no gh call", () => eq("2 0", `${r.rc} ${nlog(F)}`));
}

// pr create
{
  const F = fresh(); w(F, "t", "feat: z\n"); w(F, "b", "body\n"); w(F, "out.pr_create", "https://github.com/o/r/pull/41\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
  test("pr create: gh args", () => eq(q("pr", "create", "--base", "develop", "--head", "feat/x", "--title", "feat: z", "--body-file", "b"), log(F)));
  test("pr create: number from the printed URL", () => eq('{"number":41,"url":"https://github.com/o/r/pull/41"}', r.out));
}
{
  const F = fresh(); w(F, "t", "$(touch $FAKE/pwned)\n"); w(F, "b", "body\n"); w(F, "out.pr_create", "https://github.com/o/r/pull/42\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
  test("pr create: the title is not evaluated", () => eq("0 no", `${r.rc} ${existsSync(join(F, "pwned")) ? "yes" : "no"}`));
  test("pr create: the literal title reached gh", () => eq(q("pr", "create", "--base", "develop", "--head", "feat/x", "--title", "$(touch $FAKE/pwned)", "--body-file", "b"), log(F)));
}

// draft PRs: pr create --draft, pr ready
{
  const F = fresh(); w(F, "t", "feat: z\n"); w(F, "b", "body\n"); w(F, "out.pr_create", "https://github.com/o/r/pull/43\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b", "--draft"]);
  test("pr create --draft: gh args", () => eq(q("pr", "create", "--base", "develop", "--head", "feat/x", "--title", "feat: z", "--body-file", "b", "--draft"), log(F)));
  test("pr create --draft: number from the printed URL", () => eq('{"number":43,"url":"https://github.com/o/r/pull/43"}', r.out));
}
for (const ref of ["12", "#12", "https://github.com/o/r/pull/12"]) {
  const F = fresh(); const r = run(F, ["pr", "ready", ref]);
  test(`pr ready ${ref}: gh pr ready 12, nothing on stdout`, () => eq(`0 ${q("pr", "ready", "12")} `, `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh(); w(F, "err.pr_ready", "GraphQL: Could not mark the PR ready\n"); w(F, "rc.pr_ready", "1");
  const r = run(F, ["pr", "ready", "12"]);
  test("pr ready: a failing gh is exit 1 with its line", () => eq("1 ak-forge: GraphQL: Could not mark the PR ready", `${r.rc} ${r.err}`));
}
for (const a of ["pr ready", "pr ready 1 2", "pr ready x", "pr ready 1 --draft", "pr edit 3 --base d --draft"]) {
  const F = fresh(); const r = run(F, a.split(" "));
  test(`usage '${a}': exit 64, gh not called`, () => eq("64 0", `${r.rc} ${nlog(F)}`));
}

// pr list / edit / diff / checkout
{
  const F = fresh(); w(F, "out.pr_list", '[{"number":5,"state":"MERGED","headRefName":"feat/x","headRefOid":"abc","title":"x"}]');
  const r = run(F, ["pr", "list", "--state", "merged", "--head", "feat/x"]);
  test("pr list: gh args", () => eq(q("pr", "list", "--head", "feat/x", "--state", "merged", "--json", "number,title,url,state,headRefName,headRefOid"), log(F)));
  test("pr list: normalised", () => eq('[{"number":5,"title":"x","url":null,"state":"MERGED","head":"feat/x","headSha":"abc"}]', r.out));
}
{
  const F = fresh(); run(F, ["pr", "list", "--base", "x", "--state", "open", "--limit", "3"]);
  test("pr list --base --limit: gh args", () => eq(q("pr", "list", "--base", "x", "--state", "open", "--limit", "3", "--json", "number,title,url,state,headRefName,headRefOid"), log(F)));
}
{
  const F = fresh(); const r = run(F, ["pr", "edit", "3", "--base", "d"]);
  test("pr edit --base: gh args", () => eq(`0 ${q("pr", "edit", "3", "--base", "d")}`, `${r.rc} ${log(F)}`));
}
{
  const F = fresh(); w(F, "t", "feat: t\n"); w(F, "b", "body\n");
  const r = run(F, ["pr", "edit", "3", "--title-file", "t", "--body-file", "b"]);
  test("pr edit --title-file --body-file: gh args", () => eq(`0 ${q("pr", "edit", "3", "--title", "feat: t", "--body-file", "b")}`, `${r.rc} ${log(F)}`));
}
{
  const F = fresh(); w(F, "b", "body\n\nco-authored-by: a <a@b>\n");
  const r = run(F, ["pr", "edit", "3", "--body-file", "b"]);
  test("attribution in the pr edit body: exit 2, no gh call", () => eq("2 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "b", "");
  const r = run(F, ["pr", "edit", "3", "--body-file", "b"]);
  test("pr edit with an empty --body-file: exit 64, no gh call", () => eq("64 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "out.pr_diff", "a.sh\n");
  const r = run(F, ["pr", "diff", "3", "--name-only"]);
  test("pr diff --name-only: gh args, names on stdout", () => eq(`${q("pr", "diff", "3", "--name-only")}a.sh`, `${log(F)}${r.out}`));
}
{
  const F = fresh(); w(F, "err.pr_checkout", "Switched to branch 'feat/x'\n");
  const r = run(F, ["pr", "checkout", "3"]);
  test("pr checkout: gh args, gh's stderr forwarded", () => eq(`${q("pr", "checkout", "3")}Switched to branch 'feat/x'`, `${log(F)}${r.err}`));
}

// me, run, comments
{
  const F = fresh(); w(F, "out.api_user", '{"login":"ivan"}\n');
  const r = run(F, ["me"]);
  test("me: login", () => eq(`${q("api", "user", "--jq", ".login")}ivan`, `${log(F)}${r.out}`));
}
{
  const F = fresh(); w(F, "out.run_list", '[{"databaseId":7,"name":"ci","status":"completed","conclusion":"failure","url":"u","event":"push"}]');
  const r = run(F, ["run", "list", "--branch", "feat/x", "--limit", "3"]);
  test("run list: gh args", () => eq(q("run", "list", "--branch", "feat/x", "--limit", "3", "--json", "databaseId,name,status,conclusion,url"), log(F)));
  test("run list: normalised", () => eq('[{"id":"7","name":"ci","status":"completed","conclusion":"failure","url":"u"}]', r.out));
}
{
  const F = fresh(); w(F, "out.run_view", Array.from({ length: 200 }, (_, i) => i + 1).join("\n") + "\n");
  const r = run(F, ["run", "log", "7"]);
  const lines = r.out.split("\n");
  test("run log: last 150 lines of the failed steps", () => eq(`${q("run", "view", "7", "--log-failed")}150 51 200`, `${log(F)}${lines.length} ${lines[0]} ${lines.at(-1)}`));
}
{
  const F = fresh(); w(F, "out.run_list", "[]");
  run(F, ["run", "list", "--branch", "feat/x", "--workflow", "ci.yml", "--limit", "20"]);
  test("run list --workflow: gh args", () => eq(q("run", "list", "--branch", "feat/x", "--workflow", "ci.yml", "--limit", "20", "--json", "databaseId,name,status,conclusion,url"), log(F)));
}
{
  const F = fresh(); w(F, "out.run_list", "[]");
  run(F, ["run", "list", "--branch", "feat/x", "--workflow", "ci.yml", "--manual"]);
  test("run list --manual: only workflow_dispatch runs", () => eq(q("run", "list", "--branch", "feat/x", "--workflow", "ci.yml", "--event", "workflow_dispatch", "--limit", "20", "--json", "databaseId,name,status,conclusion,url"), log(F)));
}
{
  const F = fresh(); const r = run(F, ["run", "cancel", "7"]);
  test("run cancel: gh args", () => eq(`0 ${q("run", "cancel", "7")}`, `${r.rc} ${log(F)}`));
}
{
  const F = fresh(); run(F, ["run", "rerun", "7", "--failed"]);
  test("run rerun --failed", () => eq(q("run", "rerun", "7", "--failed"), log(F)));
}

// workflow run: the run's {id,url} from the URL gh prints, else the newest workflow_dispatch run created since the
// dispatch (polled 2 s apart, at most 60 s; this sleep stub logs each wait and returns at once)
const sleepStub = join(tmp, "sleep-stub");
fakeBin(sleepStub, "sleep", `require("fs").appendFileSync(process.env.FAKE + "/sleep.log", process.argv[2] + "\\n");`);
const withSleep = `${sleepStub}${delimiter}${stub}${delimiter}${gitPath()}`;
const sleeps = (F: string) => raw(F, "sleep.log").split("\n").length - 1;
{
  const F = fresh(); w(F, "out.workflow_run", "✓ Created workflow_dispatch event for code-health.yml at main\nhttps://github.com/o/r/actions/runs/4242\n");
  const r = run(F, ["workflow", "run", "code-health.yml", "-f", "full_scan=true", "-f", "a=b c"]);
  test("workflow run: gh args, the run from the printed URL, no run list", () =>
    eq(`0 ${q("workflow", "run", "code-health.yml", "-f", "full_scan=true", "-f", "a=b c")} {"id":"4242","url":"https://github.com/o/r/actions/runs/4242"}`, `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh(); w(F, "out.workflow_run", "✓ Created workflow_dispatch event for code-health.yml at main\n");
  w(F, "out.run_list", '[{"databaseId":9,"createdAt":"2099-01-01T00:00:00Z","url":"https://github.com/o/r/actions/runs/9"},{"databaseId":8,"createdAt":"2000-01-01T00:00:00Z","url":"u8"}]');
  w(F, "out.api_user", '{"login":"me"}'); w(F, "out.repo_view", '{"defaultBranchRef":{"name":"main"}}');
  const r = run(F, ["workflow", "run", "Code health"], { path: withSleep });
  test("workflow run, no URL printed: the newest dispatch run since the dispatch, on the default branch, by this account", () =>
    eq(`0 ${q("run", "list", "--workflow", "Code health", "--event", "workflow_dispatch", "--branch", "main", "--user", "me", "--limit", "5", "--json", "databaseId,createdAt,url")} {"id":"9","url":"https://github.com/o/r/actions/runs/9"} 0`,
      `${r.rc} ${logGrep(F, /^run list/)[0]} ${r.out} ${sleeps(F)}`));
}
{
  const F = fresh(); w(F, "out.workflow_run", "\n"); w(F, "out.run_list", '[{"databaseId":8,"createdAt":"2000-01-01T00:00:00Z","url":"u8"}]');
  const r = run(F, ["workflow", "run", "ci.yml"], { path: withSleep });
  test("workflow run, no new run within 60 s: exit 1, 30 reads 2 s apart", () =>
    eq("1 ak-forge: dispatched ci.yml, but no run of it appeared within 60 s 30 29", `${r.rc} ${r.err} ${logGrep(F, /^run list/).length} ${sleeps(F)}`));
}
{
  const F = fresh(); w(F, "out.workflow_run", "\n"); w(F, "out.api_user", '{"login":"me"}');
  w(F, "out.run_list", '[{"databaseId":9,"createdAt":"2099-01-01T00:00:00Z","url":"https://github.com/o/r/actions/runs/9"}]');
  const r = run(F, ["workflow", "run", "ci.yml", "--ref", "flow/x"], { path: withSleep });
  test("workflow run --ref: dispatched on the branch, the run looked up there, no default-branch read", () =>
    eq(`0 ${q("workflow", "run", "ci.yml", "--ref", "flow/x")} ${q("run", "list", "--workflow", "ci.yml", "--event", "workflow_dispatch", "--branch", "flow/x", "--user", "me", "--limit", "5", "--json", "databaseId,createdAt,url")} 0 {"id":"9","url":"https://github.com/o/r/actions/runs/9"}`,
      `${r.rc} ${logGrep(F, /^workflow run/)[0]} ${logGrep(F, /^run list/)[0]} ${logGrep(F, /^repo view/).length} ${r.out}`));
}
{
  const F = fresh(); w(F, "out.run_list", '[{"databaseId":5}]');
  w(F, "out.api_repos_{owner}_{repo}_actions_runs_5_jobs", '{"jobs":[{"labels":["self-hosted","ii-tech-local"]},{"labels":["ubuntu-latest"]}]}');
  w(F, "out.run_list", '[{"databaseId":5},{"databaseId":6}]');
  w(F, "out.api_repos_{owner}_{repo}_actions_runs_6_jobs", '{"jobs":[{"labels":["self-hosted"],"conclusion":null},{"labels":["macos-latest"],"conclusion":"skipped"}]}');
  const r = run(F, ["run", "active", "ci.yml"]);
  test("run active: in-progress and queued runs, hosted when a job not skipped asks for a GitHub image", () =>
    eq('0 [{"id":"5","hosted":true},{"id":"6","hosted":false},{"id":"5","hosted":true},{"id":"6","hosted":false}] 2', `${r.rc} ${r.out} ${logGrep(F, /^run list --workflow ci.yml --status (in_progress|queued) --limit 20 --json databaseId$/).length}`));
}
{
  const F = fresh(); git(F, "init", "-q"); git(F, "remote", "add", "origin", "https://github.com/acme/widget.git");
  w(F, "out.api_orgs_acme_actions_runners?per_page=100", '{"total_count":2,"runners":[{"id":1,"name":"r1","status":"online","busy":true,"labels":[]},{"name":"r2","status":"offline","busy":false}]}');
  const r = run(F, ["runners"], { env: { GH_TOKEN: "t" } });
  test("runners: the origin owner's self-hosted runners", () =>
    eq(`0 ${q("api", "orgs/acme/actions/runners?per_page=100")} [{"name":"r1","status":"online","busy":true},{"name":"r2","status":"offline","busy":false}]`, `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh(); const r = run(F, ["runners"]);
  test("runners without an origin: exit 1, no gh call", () => eq("1 ak-forge: no origin owner to read runners of 0", `${r.rc} ${r.err} ${nlog(F)}`));
}
{
  const F = fresh(); w(F, "out.api_repos_{owner}_{repo}_check-runs_7_annotations", '[{"message":"spending limit"},{"message":"x"}]');
  const r = run(F, ["run", "notes", "7"]);
  test("run notes: the job's annotation messages", () => eq('0 ["spending limit","x"]', `${r.rc} ${r.out}`));
}
{
  const F = fresh(); w(F, "out.api_rate_limit", '{"resources":{"core":{"limit":5000,"remaining":0,"reset":1700000000,"used":5000}}}');
  const r = run(F, ["rate"]);
  test("rate: gh api rate_limit, the core limit's remaining and reset", () => eq(`0 ${q("api", "rate_limit")} {"remaining":0,"reset":1700000000}`, `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh();
  w(F, "out.run_view", '{"status":"completed","conclusion":"failure","url":"u","headSha":"abc","jobs":[{"databaseId":7,"name":"gates","conclusion":"failure","url":"j1","steps":[{"name":"s"}]},{"name":"mac","conclusion":"","url":"j2","steps":[]}]}');
  const r = run(F, ["run", "view", "55"]);
  test("run view: gh args, normalised, gh's empty conclusion null", () =>
    eq(`0 ${q("run", "view", "55", "--json", "status,conclusion,url,headSha,jobs")} {"id":"55","status":"completed","conclusion":"failure","url":"u","headSha":"abc","jobs":[{"id":7,"name":"gates","conclusion":"failure","url":"j1","started":true},{"id":null,"name":"mac","conclusion":null,"url":"j2","started":false}]}`,
      `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh(); w(F, "err.workflow_run", "HTTP 422: Workflow does not have 'workflow_dispatch' trigger\n"); w(F, "rc.workflow_run", "1\n");
  const r = run(F, ["workflow", "run", "ci.yml"]);
  test("workflow run: gh's error is exit 1 with its line, no run list", () =>
    eq("1 ak-forge: HTTP 422: Workflow does not have 'workflow_dispatch' trigger 0", `${r.rc} ${r.err} ${logGrep(F, /^run list/).length}`));
}
{
  const F = fresh(); w(F, "out.run_watch", "✓ main Code health · 4242\n");
  const r = run(F, ["run", "watch", "4242"]);
  test("run watch: gh args, its output, exit 0 on success", () => eq(`0 ${q("run", "watch", "4242", "--exit-status")} ✓ main Code health · 4242`, `${r.rc} ${log(F)} ${r.out}`));
}
{
  const F = fresh(); w(F, "out.run_watch", "X main Code health · 4242\n"); w(F, "rc.run_watch", "1\n");
  const r = run(F, ["run", "watch", "4242"]);
  test("run watch: a failed run is exit 1, its output kept", () => eq("1 X main Code health · 4242 ak-forge: run 4242 did not succeed", `${r.rc} ${r.out} ${r.err}`));
}
{
  // --paginate prints one array per page (30 comments each), back to back
  const F = fresh(); w(F, "out.api_repos_{owner}_{repo}_pulls_9_comments", '[{"path":"a.sh","line":3,"body":"nit","id":1}]\n[{"path":"b.sh","line":null,"body":"x","id":2}]');
  const r = run(F, ["pr", "comments", "9"]);
  test("pr comments: gh args", () => eq(q("api", "repos/{owner}/{repo}/pulls/9/comments", "--paginate"), log(F)));
  test("pr comments: every page, normalised", () => eq('[{"path":"a.sh","line":3,"body":"nit"},{"path":"b.sh","line":null,"body":"x"}]', r.out));
}
{
  const F = fresh(); w(F, "err.pr_view", 'no pull requests found for branch "x"\n'); w(F, "rc.pr_view", "1\n");
  const r = run(F, ["pr", "view"]);
  test("gh fails: exit 1, its first stderr line", () => eq('1 ak-forge: no pull requests found for branch "x"', `${r.rc} ${r.err}`));
}

// auth
{
  const F = fresh(); const r = run(F, ["auth"], { path: nogh });
  test("gh not installed: exit 3", () => eq("3 yes", `${r.rc} ${r.err.includes("gh not found") ? "yes" : "no"}`));
}
{
  const F = fresh(); w(F, "rc.auth_status", "1\n"); const r = run(F, ["auth"]);
  test("auth: not authenticated is exit 4", () => eq(4, r.rc));
}
{
  const F = fresh(); const r = run(F, ["auth"]);
  test("auth: ok", () => eq(`0 ${q("auth", "status")}`, `${r.rc} ${log(F)}`));
}

// usage
for (const a of ["", "pr", "pr bogus 1", "bogus", "me x", "pr merge 12", "pr merge 12 --body-file missing", "pr list --state open2",
  "pr list --limit x", "pr create --base d --head h --title-file t", "pr edit 3", "pr view 1 2", "run log x", "run list",
  "pr checks", "pr view --bogus", "workflow", "workflow run", "workflow bogus x", "workflow run ci.yml x", "workflow run ci.yml -f", "workflow run ci.yml -f novalue",
  "workflow run -f a=b", "run watch", "run watch x", "run watch 1 2", "run cancel", "run cancel x", "run cancel 1 2", "run list --branch b --workflow"]) {
  const F = fresh(); w(F, "t", "t\n");
  const r = run(F, a.split(" ").filter(Boolean));
  test(`usage '${a}': exit 64, gh not called`, () => eq("64 0", `${r.rc} ${nlog(F)}`));
}
for (const args of [["pr", "list", ""], ["run", "list", "--branch", "x", ""], ["pr", "diff", "1", ""], ["pr", "merge", "1", "--sha", "abc1234", "--body-file", "t", ""],
  ["pr", "merge", "1", "--sha", "", "--body-file", "t"], ["pr list"], ["pr", "list", "--base", "", "--state", "open"], ["pr", "edit", "3", "--base", ""],
  ["run", "list", "--branch", "", "--limit", "3"]]) {
  const F = fresh(); w(F, "t", "t\n");
  const r = run(F, args);
  test(`usage with an empty argument: ${q(...args)}`, () => eq("64 0", `${r.rc} ${nlog(F)}`));
}

// Forge detection (git.forge, git.forgeHost, the origin host, the glab probe): the glab stub logs to $FAKE/glab.log
// and answers from $FAKE/gout|gerr|grc.<arg1>_<arg2>; repo makes $F a git repo with an origin and a config.
function repo(origin: string, config?: string): string {
  const F = fresh(); git(F, "init", "-q", F);
  if (origin !== "-") git(F, "remote", "add", "origin", origin);
  if (config) w(F, ".agent-kit/config.json", `${config}\n`);
  return F;
}
for (const c of ["git@gitlab.com:grp/sub/proj.git|gitlab gitlab.com grp/sub/proj", "git@gitlab.com-acct:acme/widget.git|gitlab gitlab.com acme/widget",
  "git@github.com-acct:o/r.git|github github.com o/r", "https://github.com/o/r|github github.com o/r", "/srv/x.git|github github.com -", "file:///srv/x.git|github github.com -"]) {
  const [o, want] = c.split("|") as [string, string];
  const F = repo(o); const r = run(F, ["which"]);
  test(`which: origin ${o}`, () => eq(`0 ${want} 0`, `${r.rc} ${r.out} ${calls(F)}`));
}
{
  const F = repo("-"); const r = run(F, ["which"]);
  test("which: no origin is github (gh decides)", () => eq("0 github github.com -", `${r.rc} ${r.out}`));
}
{
  const F = repo("ssh://git@gitlab.example.com:2222/grp/proj.git", '{"git":{"forge":"gitlab"}}'); const r = run(F, ["which"]);
  test("which: git.forge gitlab on a self-hosted ssh:// origin, glab not called", () => eq("gitlab gitlab.example.com grp/proj 0", `${r.out} ${calls(F)}`));
}
{
  const F = repo("https://oauth2:tok123@gitlab.example.com/grp/proj.git"); const r = run(F, ["which"]);
  test("which: self-hosted host, glab logged in there", () => eq("gitlab gitlab.example.com grp/proj", r.out));
  test("which: no credentials in the output", () => eq(0, `${r.out}${r.err}`.split("tok123").length - 1));
  test("which: glab probe args", () => eq(q("auth", "status", "--hostname", "gitlab.example.com"), glog(F)));
}
{
  const F = repo("https://oauth2:tok123@gitlab.example.com/grp/proj.git"); w(F, "grc.auth_status", "1\n"); const r = run(F, ["which"]);
  test("which: an unknown host glab is not logged in to is github (gh decides, as before)", () => eq("github gitlab.example.com grp/proj", r.out));
}
{
  const F = repo("https://oauth2:tok123@gitlab.example.com/grp/proj.git"); w(F, "grc.auth_status", "1\n"); const r = run(F, ["auth"]);
  test("unknown host, glab not logged in there: the verb runs gh, glab only probed", () => eq(`0 1 ${q("auth", "status")}`, `${r.rc} ${calls(F)} ${log(F)}`));
}
{
  const F = repo("https://oauth2:tok123@gitlab.example.com/grp/proj.git"); const r = run(F, ["which", "--offline"]);
  test("which --offline: no probe, github", () => eq("github gitlab.example.com grp/proj 0", `${r.out} ${calls(F)}`));
}
// GitHub origins whose host is not github.com stay github (PR 1 parity): an SSH alias, GitHub's SSH-over-443 host, GHE.
for (const c of ["git@github-work:o/r.git|github github-work o/r", "ssh://git@ssh.github.com:443/o/r.git|github github.com o/r", "https://ghe.example.com/o/r.git|github ghe.example.com o/r"]) {
  const [o, want] = c.split("|") as [string, string];
  const F = repo(o); w(F, "grc.auth_status", "1\n"); w(F, "out.pr_list", "[]\n");
  const r = run(F, ["which"]);
  test(`which: GitHub origin ${o}`, () => eq(want, r.out));
  const r2 = run(F, ["pr", "list"]);
  test(`pr list on ${o}: gh runs`, () => eq("0 []", `${r2.rc} ${r2.out}`));
}
{
  const F = repo("-", '{"git":{"forge":"gitlab"}}'); const r = run(F, ["me"]);
  test("git.forge gitlab without an origin: a verb exits 5, no glab call", () => eq("5 ak-forge: no origin remote; cannot name the GitLab project 0", `${r.rc} ${r.err} ${calls(F)}`));
}
{
  const F = repo("git@work-gl:grp/proj.git", '{"git":{"forge":"gitlab","forgeHost":"gitlab.example.com"}}'); const r = run(F, ["which"]);
  test("which: git.forgeHost replaces an SSH alias host", () => eq("gitlab gitlab.example.com grp/proj", r.out));
}
{
  const F = repo("git@gitlab.com:acme/widget.git", '{"git":{"forge":"bitbucket"}}'); const r = run(F, ["which"]);
  test("which: an invalid git.forge is none", () => eq("0 none gitlab.com acme/widget", `${r.rc} ${r.out}`));
  const r2 = run(F, ["me"]);
  test("invalid git.forge: a verb exits 5 naming the value", () => eq('5 ak-forge: git.forge is "bitbucket"; set github or gitlab in .agent-kit/config.json', `${r2.rc} ${r2.err}`));
}
{
  const F = repo("git@gitlab.com:acme/widget.git");
  const a = run(F, ["auth"], { path: noforge });
  test("gitlab, glab not installed: exit 3", () => eq("3 ak-forge: glab not found; ak-doctor requirement 'glab present'", `${a.rc} ${a.err}`));
  const b = run(F, ["which"], { path: noforge });
  test("which needs neither gh nor glab", () => eq("0 gitlab gitlab.com acme/widget", `${b.rc} ${b.out}`));
  w(F, "grc.auth_status", "1\n"); const c = run(F, ["auth"]);
  test("gitlab auth: not authenticated is exit 4 with glab's login line", () => eq("4 ak-forge: glab is not authenticated; run glab auth login --hostname gitlab.com", `${c.rc} ${c.err}`));
  rmSync(join(F, "glab.log"), { force: true }); rmSync(join(F, "grc.auth_status"), { force: true });
  const d = run(F, ["auth"]);
  test("gitlab auth: ok, glab args", () => eq(`0 ${q("auth", "status", "--hostname", "gitlab.com")}`, `${d.rc} ${glog(F)}`));
  const e = run(F, ["which", "extra"]);
  test("usage 'which extra': exit 64", () => eq(64, e.rc));
}
{
  const F = fresh(); const r = run(F, ["pr", "rebase", "12"]);
  test("pr rebase on GitHub: exit 64, gh not called", () => eq("64 0", `${r.rc} ${nlog(F)}`));
}
{
  const F = repo("git@github.com:o/r.git"); const r = run(F, ["project"]);
  test("project on GitHub: the path, no gh call", () => eq('0 {"path":"o/r"} 0', `${r.rc} ${r.out} ${nlog(F)}`));
}
{
  const F = fresh(); const r = run(F, ["project"]);
  test("project without an origin: path null", () => eq('{"path":null}', r.out));
}
{
  const F = fresh(); w(F, "t", "feat: z\n"); w(F, "b", "body\n"); w(F, "out.pr_create", "https://github.com/o/r/pull/41\n");
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b", "--no-squash"]);
  test("pr create --no-squash on GitHub: accepted, no gh flag", () => eq(`0 ${q("pr", "create", "--base", "develop", "--head", "feat/x", "--title", "feat: z", "--body-file", "b")}`, `${r.rc} ${log(F)}`));
}

// The repo's gh account: git's github.user, else the login in GitHub's ssh greeting for an SSH origin (cached 24 h
// under $TMPDIR, here the case dir); its gh auth token is GH_TOKEN for every gh call; never for which or project.
// The ssh stub logs its argv to $FAKE/ssh.log and prints $FAKE/ssh.err on stderr, exit 1 (as GitHub's ssh does).
const token = (F: string) => nl(raw(F, "token"));
const slog = (F: string) => nl(raw(F, "ssh.log"));
const HI = "Hi ivan-ii! You've successfully authenticated, but GitHub does not provide shell access.\n";
const SSH = (...t: string[]) => q("-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", ...t);
const user = (F: string, u: string) => git(F, "config", "github.user", u);
// an SSH host alias (an unknown host): glab not logged in there, so the forge is github
const aliasRepo = () => { const F = repo("git@github-ii:o/r.git"); w(F, "grc.auth_status", "1\n"); return F; };
{
  const F = aliasRepo(); user(F, "work-acct"); w(F, "out.auth_token", "tok123\n"); w(F, "ssh.err", HI);
  const r = run(F, ["pr", "view", "12"]);
  test("github.user: gh auth token --user it first, then the call with its token, no ssh", () =>
    eq(`0 ${q("auth", "token", "--user", "work-acct")}\n${q("pr", "view", "12", "--json", VIEW)} tok123 `, `${r.rc} ${log(F)} ${token(F)} ${slog(F)}`));
  test("github.user: the token is never printed", () => eq(0, `${r.out}${r.err}`.split("tok123").length - 1));
}
{
  const F = aliasRepo(); w(F, "out.auth_token", "tok123\n"); w(F, "ssh.err", HI);
  const r = run(F, ["pr", "view", "12"]); // each run's state is read before the next run
  const first = `${r.rc} ${slog(F)} ${logGrep(F, /^auth token/).join("|")} ${token(F)} ${r.err}`;
  test("no github.user, SSH origin: ssh greeting's login, then its token", () =>
    eq(`0 ${SSH("git@github-ii")} ${q("auth", "token", "--user", "ivan-ii")} tok123 `, first));
  const r2 = run(F, ["pr", "view", "12"]);
  const second = `${r2.rc} ${raw(F, "ssh.log").split("\n").length - 1} ${logGrep(F, /^auth token --user ivan-ii$/).length} ${token(F)}`;
  test("no github.user, SSH origin: a second run reads the cache, no second ssh", () => eq("0 1 2 tok123", second));
  const old = new Date(Date.now() - 25 * 3600 * 1000);
  for (const c of readdirSync(F).filter((x) => x.startsWith("ak-forge-ssh"))) utimesSync(join(F, c), old, old);
  run(F, ["pr", "view", "12"]);
  test("no github.user, SSH origin: a cache older than 24 h asks ssh again", () => eq(2, raw(F, "ssh.log").split("\n").length - 1));
}
{
  const F = repo("ssh://git@ssh.github.com:443/o/r.git"); w(F, "ssh.err", HI);
  run(F, ["pr", "view", "12"]);
  test("ssh:// origin with a port: ssh -p", () => eq(SSH("-p", "443", "git@ssh.github.com"), slog(F)));
}
for (const o of ["https://github.com/o/r.git", "-"]) {
  const F = repo(o); w(F, "ssh.err", HI);
  const r = run(F, ["pr", "view", "12"]);
  test(`no github.user, origin ${o}: no ssh, no auth token, active account`, () =>
    eq("0  0 unset", `${r.rc} ${slog(F)} ${logGrep(F, /^auth token/).length} ${token(F)}`));
}
{
  const F = repo("git@github.com:o/r.git"); w(F, "ssh.err", "git@github.com: Permission denied (publickey).\n");
  const r = run(F, ["pr", "view", "12"]);
  test("ssh reply without 'Hi <login>!': no auth token, no warning", () =>
    eq("0 1 0 unset ", `${r.rc} ${raw(F, "ssh.log").split("\n").length - 1} ${logGrep(F, /^auth token/).length} ${token(F)} ${r.err}`));
}
{
  const F = repo("git@github.com:o/r.git"); w(F, "ssh.err", "git@github.com: Permission denied (publickey).\n");
  run(F, ["pr", "view", "12"]); run(F, ["pr", "view", "12"]);
  const cached = raw(F, "ssh.log").split("\n").length - 1;
  test("a failed ssh lookup is cached: the second run makes no ssh call", () => eq(1, cached));
  const old = new Date(Date.now() - 61 * 60 * 1000);
  for (const c of readdirSync(F).filter((x) => x.startsWith("ak-forge-ssh"))) utimesSync(join(F, c), old, old);
  run(F, ["pr", "view", "12"]);
  const again = raw(F, "ssh.log").split("\n").length - 1;
  test("a failed ssh lookup older than 1 h asks ssh again", () => eq(2, again));
}
{
  const F = aliasRepo(); w(F, "out.auth_token", "tok123\n"); w(F, "ssh.err", HI);
  run(F, ["pr", "view", "12"]);
  const old = new Date(Date.now() - 23 * 3600 * 1000);
  for (const c of readdirSync(F).filter((x) => x.startsWith("ak-forge-ssh"))) utimesSync(join(F, c), old, old);
  run(F, ["pr", "view", "12"]);
  test("a found login still lasts 24 h (23 h old: no second ssh)", () => eq(1, raw(F, "ssh.log").split("\n").length - 1));
}
for (const [from, setup] of [["github.user", (F: string) => user(F, "work-acct")], ["ssh github-ii", (F: string) => w(F, "ssh.err", HI.replace("ivan-ii", "work-acct"))]] as const) {
  for (const [what, file, body] of [["fails", "rc.auth_token", "1\n"], ["prints nothing", "out.auth_token", ""]] as const) {
    const F = aliasRepo(); setup(F); w(F, file, body);
    const r = run(F, ["pr", "view", "12"]);
    test(`${from} account whose gh auth token ${what}: one stderr line naming it, the active account, the call still runs`, () =>
      eq(`0 ak-forge: gh account "work-acct" (from ${from}) is not logged in to gh (gh auth login); using the active account 1 unset`,
        `${r.rc} ${r.err} ${logGrep(F, /^pr view/).length} ${token(F)}`));
  }
}
for (const v of ["GH_TOKEN", "GITHUB_TOKEN"]) {
  const F = aliasRepo(); user(F, "work-acct"); w(F, "out.auth_token", "tok123\n"); w(F, "ssh.err", HI);
  const r = run(F, ["pr", "view", "12"], { env: { [v]: "pre", GIT_TRACE: join(F, "git.trace") } });
  test(`${v} already set: no github.user read, no ssh, no auth token; that token kept`, () =>
    eq(`0 0  0 ${v === "GH_TOKEN" ? "pre" : "unset"}`,
      `${r.rc} ${raw(F, "git.trace").split("github.user").length - 1} ${slog(F)} ${logGrep(F, /^auth token/).length} ${token(F)}`));
}
for (const verb of ["which", "project"]) {
  const F = aliasRepo(); w(F, "out.auth_token", "tok123\n"); w(F, "ssh.err", HI);
  const G = aliasRepo(); user(G, "work-acct");
  const r = run(F, [verb]); const s = run(G, [verb]);
  test(`${verb}: no ssh, no gh call (SSH origin, or github.user set)`, () =>
    eq("0 0 0 0 0", `${r.rc + s.rc} ${nlog(F)} ${nlog(G)} ${raw(F, "ssh.log").length} ${raw(G, "ssh.log").length}`));
}

// The repository gh works on: GH_REPO (gh's -R for every call, gh api's {owner}/{repo} too; `pr view` with -R and no
// ref refuses, with GH_REPO it reads the current branch) is <host>/<path> when the origin host is GitHub's or
// git.forgeHost names it; an SSH alias or another host is left to gh, as before. This gh stub records GH_REPO.
const repoStub = join(tmp, "repo-stub");
fakeBin(repoStub, "gh", `require("fs").writeFileSync(process.env.FAKE + "/repo", (process.env.GH_REPO || "unset") + "\\n"); console.log("[]");`);
for (const [o, cfg, want] of [
  ["git@github.com:o/r.git", "", "github.com/o/r"],
  ["https://github.com/grp/r", "", "github.com/grp/r"],
  ["git@github.com-acct:o/r.git", "", "github.com/o/r"],
  ["git@github-ii:o/r.git", "", "the caller's"],
  ["git@github-ii:o/r.git", '{"git":{"forgeHost":"ghe.example.com"}}', "ghe.example.com/o/r"],
  ["https://ghe.example.com/o/r.git", "", "the caller's"],
  ["-", "", "the caller's"],
]) {
  const F = repo(o, cfg || undefined);
  const r = run(F, ["pr", "list"], { path: `${repoStub}${delimiter}${gitPath()}`, env: { GH_REPO: "caller/repo", GH_TOKEN: "t" } });
  test(`GH_REPO, origin ${o}${cfg ? " with git.forgeHost" : ""}: ${want}`, () => eq(`0 ${want === "the caller's" ? "caller/repo" : want}`, `${r.rc} ${nl(raw(F, "repo"))}`));
}
// A fork clone (origin the fork, upstream the parent, no gh repo set-default): gh's own choice stands (the parent)
{
  const F = repo("git@github.com:me/r.git");
  git(F, "remote", "add", "upstream", "git@github.com:o/r.git");
  const r = run(F, ["pr", "list"], { path: `${repoStub}${delimiter}${gitPath()}`, env: { GH_TOKEN: "t" } });
  const left = `${r.rc} ${nl(raw(F, "repo"))}`;
  test("GH_REPO, origin beside another remote: left to gh", () => eq("0 unset", left));
  const o = run(F, ["pr", "list"], { path: `${repoStub}${delimiter}${gitPath()}`, env: { GH_TOKEN: "t", AK_FORGE_ORIGIN: "1" } });
  const pinned = `${o.rc} ${nl(raw(F, "repo"))}`;
  test("GH_REPO, origin beside another remote with AK_FORGE_ORIGIN=1: origin's", () => eq("0 github.com/me/r", pinned));
}
// pr create in that fork clone: gh's repository (gh repo view) is the parent, where a bare --head names the parent's
// branch, so the head goes as <origin owner>:<branch>; gh set to the fork itself keeps the bare branch.
for (const [ghRepo, head] of [["o/r", "me:feat/x"], ["Me/R", "feat/x"]] as const) {
  const F = repo("git@github.com:me/r.git");
  git(F, "remote", "add", "upstream", "git@github.com:o/r.git");
  w(F, "t", "feat: z\n"); w(F, "b", "body\n"); w(F, "out.pr_create", "https://github.com/o/r/pull/43\n");
  w(F, "out.repo_view", `{"nameWithOwner":"${ghRepo}"}`);
  const r = run(F, ["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"], { env: { GH_TOKEN: "t" } });
  test(`pr create, fork clone, gh repository ${ghRepo}: head ${head}`, () =>
    eq(`0 ${q("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner")}\n${q("pr", "create", "--base", "develop", "--head", head, "--title", "feat: z", "--body-file", "b")}`, `${r.rc} ${log(F)}`));
}

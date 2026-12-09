// Proves ak-forge's GitLab backend (ak-git) offline: each case is a git repo with origin git@gitlab.com:acme/widget.git;
// a glab fake logs each call's argv (one line) to $FAKE/glab.log, saves its stdin to $FAKE/stdin.<key> when an argument
// is "-", records GLAB_NO_PROMPT, prints $FAKE/out.<key> (else {}) and $FAKE/err.<key>, exits $FAKE/rc.<key>.
// key: <arg1>_<arg2>, for api api_<last argument>, every character outside [A-Za-z0-9._-] turned into _.
// Covers pr view's mapping (state, mergeState per detailed_merge_status, blockedBy, crossRepo, mergeCommit), ref forms
// (!n, MR URLs of this project only), pr checks' bucket per job status and pagination, pr create (body on stdin,
// squash flag per squash_option and --no-squash), pr list / edit, me, run rerun / log / list / cancel, comments, diff
// --name-only, project, the attribution refusal, and pr merge per merge method x squash option with the commit scan.
// Each case runs when the file loads; one test() per assertion reports it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeBin, fakeForge } from "../../scripts/lib/fakes.ts";
import { gitEnv, gitPath, git, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const B = join(kitRoot(), "plugins/ak-git/bin/ak-forge");
const tmp = tempDir("ak-forge-gl");
const stub = join(tmp, "stub");
fakeForge(stub, "glab", { apiKey: true });
fakeBin(stub, "gh", `require("fs").appendFileSync(process.env.FAKE + "/gh.log", "gh called\\n"); process.exit(1);`);
// sleep: logs each wait; when $FAKE/drop exists the first wait removes feat/x from the fake remote (the async removal)
fakeBin(stub, "sleep", `
const fs = require("fs"), F = process.env.FAKE;
fs.appendFileSync(F + "/sleep.log", process.argv[2] + "\\n");
if (fs.existsSync(F + "/drop")) { require("child_process").spawnSync("git", ["-C", F + "/bare.git", "update-ref", "-d", "refs/heads/feat/x"]); fs.rmSync(F + "/drop"); }`);
// The fake ssh serves $FAKE/bare.git: its last argument is `git-upload-pack 'path'`; the quoted path becomes the bare repo.
fakeBin(tmp, "fakessh", `
const a = process.argv.slice(2), c = a[a.length - 1];
const m = /^(\\S+) '[^']*'$/.exec(c);
const r = require("child_process").spawnSync(m ? m[1] : c, m ? [process.env.FAKE + "/bare.git"] : [], { stdio: "inherit" });
process.exit(r.status ?? 1);`);
const oldb64 = join(tmp, "oldb64");
fakeBin(oldb64, "base64", `console.error("base64: invalid option -- d"); process.exit(64);`);
process.env.GIT_SSH_COMMAND = join(tmp, "fakessh");
delete process.env.GLAB_NO_PROMPT;

const R = ["-R", "gitlab.com/acme/widget"];
const P = "projects/acme%2Fwidget";
const q = (...a: string[]) => a.map((s) => (/^[A-Za-z0-9_\/.:=@%+,-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'")).join(" ");
const chomp = (s: string) => s.replace(/\n+$/, "");
const jc = (x: unknown) => JSON.stringify(x ?? null);
const J = (s: string) => JSON.parse(s);

let n = 0;
let F = "";
let res = { rc: 0, out: "", err: "" };
const w = (name: string, s: string) => writeFileSync(join(F, name), s);
const rd = (name: string) => chomp(readFileSync(join(F, name), "utf8"));
const fresh = (origin = "git@gitlab.com:acme/widget.git") => {
  F = join(tmp, `case${++n}`);
  mkdirSync(F, { recursive: true });
  git(F, "init", "-q", F);
  git(F, "remote", "add", "origin", origin);
};
const ak = (args: string[], prefix?: string) => {
  const env: NodeJS.ProcessEnv = { ...gitEnv(), FAKE: F, PATH: `${prefix ? prefix + ":" : ""}${stub}:${gitPath()}` };
  const r = run(B, args, { cwd: F, env });
  res = { rc: r.code, out: chomp(r.out), err: chomp(r.err) };
  rmSync(join(F, "stderr"), { force: true });
};
const log = () => (existsSync(join(F, "glab.log")) ? chomp(readFileSync(join(F, "glab.log"), "utf8")) : "");
const logLines = () => (log() ? log().split("\n") : []);
const calls = () => (existsSync(join(F, "glab.log")) ? readFileSync(join(F, "glab.log"), "utf8").split("\n").length - 1 : 0);
const merged = () => { const t = chomp(readFileSync(join(F, "glab.log"), "utf8")); const i = t.search(/^mr merge/m); return i < 0 ? "" : t.slice(i); };
const mergeCount = () => (existsSync(join(F, "glab.log")) ? (readFileSync(join(F, "glab.log"), "utf8").match(/^mr merge/gm) ?? []).length : 0);
const scanned = () => logLines().filter((l) => l.includes("merge_requests/12/commits")).length;
// check(name, want, got): a test over values captured now.
const check = (name: string, want: unknown, got: unknown) => test(name, () => assert.equal(String(got), String(want)));

// pr view
fresh();
w("out.mr_view", '{"iid":12,"title":"t","web_url":"u","state":"opened","draft":false,"author":{"username":"a"},"source_branch":"feat/x","target_branch":"develop","sha":"abc","source_project_id":1,"target_project_id":1,"merge_commit_sha":null,"squash_commit_sha":null,"detailed_merge_status":"mergeable"}\n');
ak(["pr", "view", "12"]);
check("pr view: glab args", q("mr", "view", "12", ...R, "-F", "json"), log());
check("pr view: GLAB_NO_PROMPT exported", 1, rd("prompt"));
check("pr view: keys", '["author","base","blockedBy","crossRepo","draft","head","headSha","mergeCommit","mergeState","number","state","title","url"]', jc(Object.keys(J(res.out)).sort()));
check("pr view: fields", '{"number":12,"title":"t","url":"u","state":"OPEN","draft":false,"author":"a","head":"feat/x","base":"develop","headSha":"abc","crossRepo":false,"mergeCommit":null,"mergeState":"CLEAN","blockedBy":[]}', res.out);
for (const c of ["mergeable:CLEAN", "checking:UNKNOWN", "unchecked:UNKNOWN", "preparing:UNKNOWN", "approvals_syncing:UNKNOWN",
  "need_rebase:BEHIND", "conflict:DIRTY", "ci_must_pass:PENDING", "ci_still_running:PENDING", "not_approved:BLOCKED",
  "requested_changes:BLOCKED", "discussions_not_resolved:BLOCKED", "merge_request_blocked:BLOCKED", "jira_association_missing:BLOCKED",
  "status_checks_must_pass:BLOCKED", "security_policy_violations:BLOCKED", "draft_status:BLOCKED", "not_open:BLOCKED",
  "commits_status:BLOCKED", "merge_time:BLOCKED", "security_policy_pipeline_check:BLOCKED", "locked_paths:BLOCKED",
  "locked_lfs_files:BLOCKED", "title_regex:BLOCKED", "bogus_new_status:BLOCKED"]) {
  const [s, want] = c.split(":") as [string, string];
  fresh(); w("out.mr_view", `{"state":"opened","detailed_merge_status":"${s}"}\n`);
  ak(["pr", "view", "12"]);
  const o = J(res.out);
  check(`mergeState: ${s}`, `${want} ${want === "BLOCKED" ? `["${s}"]` : "[]"}`, `${o.mergeState} ${jc(o.blockedBy)}`);
}
{
  let got = "";
  for (const s of ["opened", "merged", "closed", "locked"]) {
    fresh(); w("out.mr_view", `{"state":"${s}"}\n`); ak(["pr", "view", "12"]); got += ` ${J(res.out).state}`;
  }
  check("state: opened merged closed locked", " OPEN MERGED CLOSED CLOSED", got);
}
fresh(); w("out.mr_view", '{"source_project_id":1,"target_project_id":2}\n'); ak(["pr", "view", "12"]);
check("crossRepo: source project != target project", true, jc(J(res.out).crossRepo));
for (const [c, want] of [
  ['{"state":"merged","merge_commit_sha":"m1","squash_commit_sha":"s1","sha":"h1"}', '"m1"'],
  ['{"state":"merged","merge_commit_sha":null,"squash_commit_sha":"s1","sha":"h1"}', '"s1"'],
  ['{"state":"merged","merge_commit_sha":"","squash_commit_sha":"s1","sha":"h1"}', '"s1"'],
  ['{"state":"merged","merge_commit_sha":null,"squash_commit_sha":null,"sha":"h1"}', '"h1"'],
  ['{"state":"merged","merge_commit_sha":"","squash_commit_sha":"","sha":"h1"}', '"h1"'],
  ['{"state":"opened","merge_commit_sha":null,"squash_commit_sha":null,"sha":"h1"}', "null"],
  ['{"state":"opened","merge_commit_sha":"","squash_commit_sha":"","sha":"h1"}', "null"],
] as const) {
  fresh(); w("out.mr_view", c + "\n"); ak(["pr", "view", "12"]);
  check(`mergeCommit of ${c}`, want, jc(J(res.out).mergeCommit));
}
fresh(); git(F, "checkout", "-q", "-b", "feat/cur"); ak(["pr", "view"]);
check("pr view (current branch): the branch name is the ref", q("mr", "view", "feat/cur", ...R, "-F", "json"), log());
fresh(); git(F, "commit", "-q", "--allow-empty", "-m", "x"); git(F, "checkout", "-q", "--detach"); ak(["pr", "view"]);
check("pr view, detached HEAD: exit 1, no glab call", "1 ak-forge: no current branch 0", `${res.rc} ${res.err} ${calls()}`);

// refs
for (const r of ["!12", "#12", "12", "https://gitlab.com/acme/widget/-/merge_requests/12", "https://gitlab.com/acme/widget/-/merge_requests/12/diffs?x#y"]) {
  fresh(); ak(["pr", "view", r]);
  check(`ref '${r}'`, q("mr", "view", "12"), log().split(" ").slice(0, 3).join(" "));
}
for (const r of ["https://gitlab.com/other/proj/-/merge_requests/12", "https://evil.example/acme/widget/-/merge_requests/12",
  "!12a", "https://gitlab.com/acme/widget/-/merge_requests/12x", "https://github.com/acme/widget/pull/12",
  "https://gitlab.com/acme/widgetx/-/merge_requests/12", "https://gitlab.com/acme.widget/-/merge_requests/12"]) {
  fresh(); ak(["pr", "view", r]);
  check(`bad ref '${r}': exit 64, glab not called`, "64 0", `${res.rc} ${calls()}`);
}
fresh("git@gitlab.com:grp/sub/proj.git"); ak(["pr", "view", "https://gitlab.com/grp/sub/proj/-/merge_requests/7"]);
check("ref: MR URL of a nested-group project", q("mr", "view", "7", "-R", "gitlab.com/grp/sub/proj", "-F", "json"), log());

// pr checks
const J1 = "out.api_projects_acme_2Fwidget_pipelines_77_jobs_per_page_100";
const BR = "out.api_projects_acme_2Fwidget_pipelines_77_bridges_per_page_100";
fresh();
w("out.mr_view", '{"head_pipeline":{"id":77}}\n');
{
  const jobs: string[] = [];
  let i = 900;
  for (const s of ["success:false", "failed:true", "failed:false", "canceled:false", "skipped:false", "manual:true", "manual:false", "created:false",
    "pending:false", "running:false", "waiting_for_resource:false", "preparing:false", "scheduled:false"]) {
    i++;
    const [st, af] = s.split(":");
    jobs.push(`{"id":${i},"name":"j${i}","status":"${st}","allow_failure":${af},"web_url":"https://gitlab.com/acme/widget/-/jobs/${i}"}`);
  }
  w(J1, `[${jobs.join(",")}]\n`);
}
ak(["pr", "checks", "5"]);
check("pr checks: glab calls", [q("mr", "view", "5", ...R, "-F", "json"), q("api", "--hostname", "gitlab.com", "--paginate", `${P}/pipelines/77/jobs?per_page=100`),
  q("api", "--hostname", "gitlab.com", "--paginate", `${P}/pipelines/77/bridges?per_page=100`)].join("\n"), log());
check("pr checks: bucket per job status", "pass pass fail cancel skipping skipping pending pending pending pending pending pending pending",
  J(res.out).map((c: any) => c.bucket).join(" "));
const idx = (a: any[], k: string) => a.flatMap((c, i) => (c[k] ? [i + 1] : []));
check("pr checks: allowedFailure on failed + allow_failure, blocking on a blocking manual job", "[2] [7]",
  `${jc(idx(J(res.out), "allowedFailure"))} ${jc(idx(J(res.out), "blocking"))}`);
check("pr checks: first check", '{"name":"j901","bucket":"pass","link":"https://gitlab.com/acme/widget/-/jobs/901","id":"901"}', jc(J(res.out)[0]));
fresh();
w("out.mr_view", '{"head_pipeline":{"id":77}}\n');
w(J1, '[{"id":1,"name":"a","status":"success","allow_failure":false,"web_url":"u"}]\n[{"id":2,"name":"b","status":"running","allow_failure":false,"web_url":"u"}]\n');
ak(["pr", "checks", "5"]);
check("pr checks: pages merged", "0 2", `${res.rc} ${J(res.out).length}`);
fresh(); w("out.mr_view", '{"head_pipeline":null}\n'); ak(["pr", "checks", "5"]);
check("pr checks: no head pipeline is [], no api call", "0 [] 1", `${res.rc} ${res.out} ${calls()}`);
fresh(); w("out.mr_view", '{"head_pipeline":{"id":77,"status":"manual"}}\n');
w(J1, '[{"id":1,"name":"gate","status":"manual","allow_failure":false,"web_url":"u"},{"id":2,"name":"deploy","status":"created","allow_failure":false,"web_url":"u"}]\n');
ak(["pr", "checks", "5"]);
check("pr checks: a pipeline held by a manual job marks its created jobs blocking", "[true,true]", jc(J(res.out).map((c: any) => c.blocking)));
check("pr checks: the held jobs say so (held), the manual one does not", "[null,true]", jc(J(res.out).map((c: any) => c.held)));
fresh(); w("out.mr_view", '{"head_pipeline":{"id":77,"status":"running"}}\n');
w(J1, '[{"id":2,"name":"deploy","status":"created","allow_failure":false,"web_url":"u"}]\n');
ak(["pr", "checks", "5"]);
check("pr checks: a created job in a running pipeline is not blocking", "[null]", jc(J(res.out).map((c: any) => c.blocking)));
fresh(); w("out.mr_view", '{"head_pipeline":{"id":77}}\n');
w(J1, '[{"id":1,"name":"build","status":"success","allow_failure":false,"web_url":"u"}]\n');
w(BR, '[{"id":950,"name":"child","status":"failed","allow_failure":false,"web_url":"b"}]\n');
ak(["pr", "checks", "5"]);
check("pr checks: trigger jobs (bridges) count", '[["build","pass"],["child","fail"]]', jc(J(res.out).map((c: any) => [c.name, c.bucket])));
w(BR, jc(Array.from({ length: 100 }, (_, i) => ({ id: i, name: "b".repeat(2000), status: "success", allow_failure: false, web_url: "b" }))) + "\n");
ak(["pr", "checks", "5"]);
check("pr checks: a bridges page of real size (over one argument's 128 KB)", "0 101", `${res.rc} ${J(res.out).length}`);
check("pr checks: the bridges call", q("api", "--hostname", "gitlab.com", "--paginate", `${P}/pipelines/77/bridges?per_page=100`), logLines()[2]);
fresh(); w("out.mr_view", '{"sha":"h2abcdef99","head_pipeline":{"id":77,"sha":"h1","ref":"feat/x","web_url":"pu"}}\n');
ak(["pr", "checks", "5"]);
check("pr checks: a head pipeline of an older sha is one pending check, no jobs read",
  '0 [{"name":"pipeline for h2abcde","bucket":"pending","link":"pu","id":null}] 1', `${res.rc} ${res.out} ${calls()}`);
fresh(); w("out.mr_view", '{"sha":"h2abcdef99","rebase_in_progress":true,"head_pipeline":{"id":77,"sha":"h2abcdef99","ref":"feat/x","web_url":"pu"}}\n');
ak(["pr", "checks", "5"]);
check("pr checks: a rebase in progress is one pending check", '[["pipeline for h2abcde","pending"]]', jc(J(res.out).map((c: any) => [c.name, c.bucket])));
fresh(); w("out.mr_view", '{"sha":"h2abcdef99","rebase_in_progress":true,"head_pipeline":null}\n');
ak(["pr", "checks", "5"]);
check("pr checks: a rebase in progress without a pipeline is one pending check", '["pending"]', jc(J(res.out).map((c: any) => c.bucket)));
// A merged-results pipeline runs on a merge commit: current only when that commit's parents hold the MR's head sha.
const CM = "out.api_projects_acme_2Fwidget_repository_commits_m9";
fresh(); w("out.mr_view", '{"iid":5,"sha":"h2","head_pipeline":{"id":77,"sha":"m9","ref":"refs/merge-requests/5/merge"}}\n');
w(J1, '[{"id":1,"name":"build","status":"success","allow_failure":false,"web_url":"u"}]\n');
w(CM, '{"id":"m9","parent_ids":["base1","h2"]}\n');
ak(["pr", "checks", "5"]);
check("pr checks: a merged-results pipeline of the current head sha is read as is", '["build"]', jc(J(res.out).map((c: any) => c.name)));
check("pr checks: the merge commit's parents are read once", q("api", "--hostname", "gitlab.com", `${P}/repository/commits/m9`),
  logLines().filter((l) => l.includes("repository/commits")).join("\n"));
fresh(); w("out.mr_view", '{"iid":5,"sha":"h2abcdef","head_pipeline":{"id":77,"sha":"m9","ref":"refs/merge-requests/5/merge","web_url":"pu"}}\n');
w(J1, '[{"id":1,"name":"build","status":"success","allow_failure":false,"web_url":"u"}]\n');
w(CM, '{"id":"m9","parent_ids":["base1","h1old"]}\n');
ak(["pr", "checks", "5"]);
check("pr checks: a merged-results pipeline of an older head sha is one pending check, no jobs read",
  '0 [{"name":"pipeline for h2abcde","bucket":"pending","link":"pu","id":null}] 0', `${res.rc} ${res.out} ${logLines().filter((l) => l.includes("/jobs")).length}`);
fresh(); w("out.mr_view", '{"head_pipeline":{"id":77,"project_id":5}}\n');
w("out.api_projects_5_pipelines_77_jobs_per_page_100", '[{"id":1,"name":"build","status":"success","allow_failure":false,"web_url":"u"}]\n');
ak(["pr", "checks", "5"]);
check("pr checks: a fork MR's pipeline is read from its project", `0 ["build"] ${q("api", "--hostname", "gitlab.com", "--paginate", "projects/5/pipelines/77/jobs?per_page=100")}`,
  `${res.rc} ${jc(J(res.out).map((c: any) => c.name))} ${logLines()[1]}`);

// pr create
const API = "out.api_projects_acme_2Fwidget";
fresh();
w("t", "feat: z\n"); w("b", "line1\n"); w(API, '{"squash_option":"default_on"}\n');
w("out.mr_create", "Creating merge request for feat/x into develop in acme/widget\n\nhttps://gitlab.com/acme/widget/-/merge_requests/41\n");
ak(["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
check("pr create: glab calls, body on stdin", [q("api", "--hostname", "gitlab.com", P),
  q("mr", "create", ...R, "-H", "gitlab.com/acme/widget", "--source-branch", "feat/x", "--target-branch", "develop", "--title", "feat: z", "--description-file", "-", "--yes", "--push=false", "--remove-source-branch=false", "--squash-before-merge=true")].join("\n"), log());
check("pr create: the body reached glab on stdin", "line1", rd("stdin.mr_create"));
check("pr create: no body path in glab's argv", 0, logLines().filter((l) => l.includes(`${F}/b`) || l.includes(" b ")).length);
check("pr create: number from the printed URL", '{"number":41,"url":"https://gitlab.com/acme/widget/-/merge_requests/41"}', res.out);
for (const [so, want] of [["default_off", ""], ["never", ""], ["always", "--squash-before-merge=true"]] as const) {
  fresh();
  w("t", "feat: z\n"); w("b", "line1\n"); w(API, `{"squash_option":"${so}"}\n`);
  w("out.mr_create", "https://gitlab.com/acme/widget/-/merge_requests/41\n");
  ak(["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
  check(`pr create: squash_option ${so}`, want, /--squash-before-merge=[a-z]*/.exec(logLines()[1] ?? "")?.[0] ?? "");
}
fresh();
w("t", "feat: z\n"); w("b", "line1\n"); w(API, '{"squash_option":"default_on"}\n');
w("out.mr_create", "https://gitlab.com/acme/widget/-/merge_requests/41\n");
ak(["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b", "--no-squash"]);
check("pr create --no-squash on default_on", "0 --squash-before-merge=false", `${res.rc} ${/--squash-before-merge=[a-z]*/.exec(logLines()[1] ?? "")?.[0] ?? ""}`);
fresh();
w("t", "feat: z\n"); w("b", "line1\n"); w(API, '{"squash_option":"default_off"}\n');
w("out.mr_create", "https://gitlab.com/acme/widget/-/merge_requests/44\n");
ak(["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b", "--draft"]);
check("pr create --draft: glab mr create --draft", `0 ${q("mr", "create", ...R, "-H", "gitlab.com/acme/widget", "--source-branch", "feat/x", "--target-branch", "develop", "--title", "feat: z", "--description-file", "-", "--yes", "--push=false", "--remove-source-branch=false", "--draft")}`,
  `${res.rc} ${logLines()[1]}`);
check("pr create --draft: number from the printed URL", '{"number":44,"url":"https://gitlab.com/acme/widget/-/merge_requests/44"}', res.out);
for (const ref of ["5", "!5", "https://gitlab.com/acme/widget/-/merge_requests/5"]) {
  fresh(); ak(["pr", "ready", ref]);
  check(`pr ready ${ref}: glab mr update --ready, nothing on stdout`, `0 ${q("mr", "update", "5", ...R, "--ready")} `, `${res.rc} ${log()} ${res.out}`);
}
fresh(); w("err.mr_update", "ERROR\n\n  404 Not Found\n"); w("rc.mr_update", "1"); ak(["pr", "ready", "5"]);
check("pr ready: a failing glab is exit 1 with its line", "1 ak-forge: 404 Not Found", `${res.rc} ${res.err}`);
fresh();
w("t", "feat: z\n"); w("b", "body\n\nCo-authored-by: a <a@b>\n");
ak(["pr", "create", "--base", "develop", "--head", "feat/x", "--title-file", "t", "--body-file", "b"]);
check("attribution in the pr create body: exit 2, glab not called", "2 0", `${res.rc} ${calls()}`);
fresh(); w("t", "Generated with x\n"); ak(["pr", "edit", "3", "--title-file", "t"]);
check("attribution in the pr edit title: exit 2, glab not called", "2 0", `${res.rc} ${calls()}`);

// pr list, edit, me
fresh();
w("out.mr_list", '[{"iid":5,"title":"x","web_url":"u","state":"merged","source_branch":"feat/x","sha":"abc","id":99}]\n');
ak(["pr", "list", "--state", "merged", "--head", "feat/x"]);
check("pr list: glab args", q("mr", "list", ...R, "-F", "json", "--source-branch", "feat/x", "--merged"), log());
check("pr list: normalised", '[{"number":5,"title":"x","url":"u","state":"MERGED","head":"feat/x","headSha":"abc"}]', res.out);
fresh(); w("out.mr_list", "[]\n"); ak(["pr", "list", "--state", "all", "--base", "d", "--limit", "3"]);
check("pr list --state all --base --limit", q("mr", "list", ...R, "-F", "json", "--target-branch", "d", "--all", "-P", "3"), log());
fresh(); // pages the size of real ones (over the 128 KB a single argument may hold)
w("out.mr_list", jc(Array.from({ length: 100 }, (_, i) => ({ iid: i, title: "t".repeat(2000), web_url: "u", state: "opened", source_branch: "b", sha: "s" }))) + "\n");
ak(["pr", "list", "--limit", "150"]);
check("pr list --limit over 100: pages of 100, cut to the limit", `0 150 ${q("mr", "list", ...R, "-F", "json", "-P", "100", "-p", "1")}\n${q("mr", "list", ...R, "-F", "json", "-P", "100", "-p", "2")}`,
  `${res.rc} ${J(res.out).length} ${log()}`);
fresh(); w("out.mr_list", '[{"iid":1,"state":"opened"}]\n'); ak(["pr", "list", "--state", "all", "--limit", "300"]);
check("pr list --limit 300: a short page ends the paging", "0 1 1", `${res.rc} ${J(res.out).length} ${calls()}`);
fresh(); ak(["pr", "view", "https://gitlab.com/ACME/Widget/-/merge_requests/12"]);
check("ref: the MR URL's project path matches whatever its case", q("mr", "view", "12"), log().split(" ").slice(0, 3).join(" "));
fresh(); w("out.mr_list", "[]\n"); ak(["pr", "list", "--state", "closed"]);
check("pr list --state closed", q("mr", "list", ...R, "-F", "json", "--closed"), log());
fresh(); ak(["pr", "edit", "3", "--base", "d"]);
check("pr edit --base: glab args", `0 ${q("mr", "update", "3", ...R, "--target-branch", "d")}`, `${res.rc} ${log()}`);
fresh(); w("t", "feat: t\n"); ak(["pr", "edit", "3", "--title-file", "t"]);
check("pr edit --title-file: glab args", `0 ${q("mr", "update", "3", ...R, "--title", "feat: t")}`, `${res.rc} ${log()}`);
fresh(); w("b", "body\n"); ak(["pr", "edit", "3", "--body-file", "b"]);
check("pr edit --body-file: glab args, the body on stdin", `0 ${q("mr", "update", "3", ...R, "--description-file", "-")}body`, `${res.rc} ${log()}${rd("stdin.mr_update")}`);
fresh(); w("b", "body\n\nCo-authored-by: a <a@b>\n"); ak(["pr", "edit", "3", "--body-file", "b"]);
check("attribution in the pr edit body: exit 2, glab not called", "2 0", `${res.rc} ${calls()}`);
fresh(); w("b", ""); ak(["pr", "edit", "3", "--body-file", "b"]);
check("pr edit with an empty --body-file: exit 64, glab not called", "64 0", `${res.rc} ${calls()}`);
fresh(); w("out.api_user", '{"username":"ivan","id":1}\n'); ak(["me"]);
check("me: username", `${q("api", "--hostname", "gitlab.com", "user")}ivan`, `${log()}${res.out}`);

// run rerun, log, list
fresh(); ak(["run", "rerun", "901"]);
check("run rerun: one job", `0 ${q("ci", "retry", "901", ...R)}`, `${res.rc} ${log()}`);
fresh(); w("out.api_projects_acme_2Fwidget_jobs_901", '{"pipeline":{"id":77}}\n'); ak(["run", "rerun", "901", "--failed"]);
check("run rerun --failed: retries the job's pipeline", `0 ${q("api", "--hostname", "gitlab.com", `${P}/jobs/901`)}\n${q("api", "--hostname", "gitlab.com", "-X", "POST", `${P}/pipelines/77/retry`)}`, `${res.rc} ${log()}`);
fresh(); ak(["run", "cancel", "77"]);
check("run cancel: cancels the pipeline", `0 ${q("api", "--hostname", "gitlab.com", "-X", "POST", `${P}/pipelines/77/cancel`)}`, `${res.rc} ${log()}`);
fresh(); w("out.api_projects_acme_2Fwidget_jobs_901_trace", Array.from({ length: 200 }, (_, i) => i + 1).join("\n") + "\n"); ak(["run", "log", "901"]);
{
  const ls = res.out.split("\n");
  check("run log: last 150 lines of the job trace", `${q("api", "--hostname", "gitlab.com", `${P}/jobs/901/trace`)}150 51 200`, `${log()}${ls.length} ${ls[0]} ${ls[ls.length - 1]}`);
}
fresh();
w("out.ci_list", '[{"id":7,"status":"failed","web_url":"u","ref":"develop"},{"id":8,"status":"running","name":"","web_url":"u"},{"id":9,"status":"canceled","name":"nightly","web_url":"u"},{"id":10,"status":"success","name":null,"web_url":"u"}]\n');
ak(["run", "list", "--branch", "develop", "--limit", "3"]);
check("run list: glab args", q("ci", "list", ...R, "--ref", "develop", "-P", "3", "-F", "json"), log());
check("run list: normalised", '[{"id":"7","name":"pipeline","status":"completed","conclusion":"failure","url":"u"},{"id":"8","name":"pipeline","status":"in_progress","conclusion":null,"url":"u"},{"id":"9","name":"nightly","status":"completed","conclusion":"cancelled","url":"u"},{"id":"10","name":"pipeline","status":"completed","conclusion":"success","url":"u"}]', res.out);
fresh();
w("out.ci_list", "[]\n");
ak(["run", "list", "--branch", "develop", "--manual"]);
check("run list --manual: only source api pipelines", q("ci", "list", ...R, "--ref", "develop", "--source", "api", "-P", "20", "-F", "json"), log());

// run watch: GitHub only; workflow run: a new pipeline on --ref (no -f inputs, no named workflow)
for (const a of [["runners"], ["run", "active", "ci.yml"], ["run", "notes", "7"]]) {
  fresh(); ak(a);
  check(`${a.slice(0, 2).join(" ")} on GitLab: exit 64, GitHub only, glab not called`, `64 ak-forge: ${a[0] === "runners" ? "runners" : a.slice(0, 2).join(" ")} is GitHub only 0`, `${res.rc} ${res.err} ${calls()}`);
}
fresh(); ak(["rate"]);
check("rate on GitLab: nulls, glab not called", '0 {"remaining":null,"reset":null} 0', `${res.rc} ${res.out} ${calls()}`);
fresh(); ak(["run", "watch", "7"]);
check("run watch on GitLab: exit 64, GitHub only, glab not called", "64 ak-forge: run watch is GitHub only 0", `${res.rc} ${res.err} ${calls()}`);
for (const a of [["workflow", "run", "ci.yml"], ["workflow", "run", "ci.yml", "--ref", "b", "-f", "k=v"]]) {
  fresh(); ak(a);
  check(`${a.join(" ")} on GitLab: exit 64, glab not called`, "64 ak-forge: workflow run on GitLab takes --ref and no -f 0", `${res.rc} ${res.err} ${calls()}`);
}
fresh();
w("out.api_projects_acme_2Fwidget_pipeline_ref_feat_2Fx", '{"id":77,"web_url":"https://gitlab.com/acme/widget/-/pipelines/77"}\n');
ak(["workflow", "run", "ci.yml", "--ref", "feat/x"]);
check("workflow run --ref: a pipeline on the branch", `0 {"id":"77","url":"https://gitlab.com/acme/widget/-/pipelines/77"} ${q("api", "--hostname", "gitlab.com", "-X", "POST", `${P}/pipeline?ref=feat%2Fx`)}`, `${res.rc} ${res.out} ${log()}`);
fresh();
w("out.api_projects_acme_2Fwidget_pipelines_77", '{"id":77,"status":"failed","web_url":"u","sha":"abc"}\n');
w("out.api_projects_acme_2Fwidget_pipelines_77_jobs_per_page_100", '[{"id":1,"name":"t","status":"failed","allow_failure":false,"web_url":"j1","started_at":"2026-01-01T00:00:00Z"},{"id":2,"name":"l","status":"failed","allow_failure":true,"web_url":"j2","started_at":null},{"id":3,"name":"r","status":"running","web_url":"j3","started_at":"2026-01-01T00:00:00Z"}]\n');
ak(["run", "view", "77"]);
check("run view: the pipeline and its jobs, an allowed failure neutral", '{"id":"77","status":"completed","conclusion":"failure","url":"u","headSha":"abc","jobs":[{"id":1,"name":"t","conclusion":"failure","url":"j1","started":true},{"id":2,"name":"l","conclusion":"neutral","url":"j2","started":false},{"id":3,"name":"r","conclusion":null,"url":"j3","started":true}]}', res.out);

// comments, diff, checkout, project
fresh();
w("out.api_projects_acme_2Fwidget_merge_requests_9_notes_per_page_100", '[{"body":"nit","position":{"new_path":"a.sh","new_line":3}},{"body":"general","position":null}]\n[{"body":"x"}]\n');
ak(["pr", "comments", "9"]);
check("pr comments: glab args", q("api", "--hostname", "gitlab.com", "--paginate", `${P}/merge_requests/9/notes?per_page=100`), log());
check("pr comments: notes with a position", '[{"path":"a.sh","line":3,"body":"nit"}]', res.out);
fresh(); w("out.api_projects_acme_2Fwidget_merge_requests_3_diffs_per_page_100", '[{"new_path":"a.sh","old_path":"a.sh"}]\n');
ak(["pr", "diff", "3", "--name-only"]);
check("pr diff --name-only", `${q("api", "--hostname", "gitlab.com", "--paginate", `${P}/merge_requests/3/diffs?per_page=100`)}a.sh`, `${log()}${res.out}`);
fresh(); w("out.mr_diff", "diff --git a/a b/a\n"); ak(["pr", "diff", "3"]);
check("pr diff: raw", `${q("mr", "diff", "3", ...R, "--raw")}diff --git a/a b/a`, `${log()}${res.out}`);
// pr checkout fetches with git, not glab (a snap glab cannot read ~/.ssh): the fake ssh serves $FAKE/bare.git.
const bare = () => { // bare: $F/bare.git with main and feat/x (one commit past main); $F gets main
  process.env.FAKE = F;
  git(F, "init", "-q", "--bare", "-b", "main", join(F, "bare.git"));
  git(F, "checkout", "-q", "-b", "main"); git(F, "commit", "-q", "--allow-empty", "-m", "base");
  git(F, "push", "-q", "origin", "main"); git(F, "checkout", "-q", "-b", "feat/x"); git(F, "commit", "-q", "--allow-empty", "-m", "feat");
  git(F, "push", "-q", "origin", "feat/x"); git(F, "checkout", "-q", "main"); git(F, "branch", "-q", "-D", "feat/x");
};
const bg = (...a: string[]) => git(join(F, "bare.git"), ...a);
fresh(); bare(); w("out.mr_view", '{"source_branch":"feat/x","source_project_id":1,"target_project_id":1}\n');
ak(["pr", "checkout", "3"]);
check("pr checkout: the MR branch from origin, tracking it, no glab checkout",
  `0 feat/x ${bg("rev-parse", "feat/x")} origin/feat/x ${q("mr", "view", "3", ...R, "-F", "json")}`,
  `${res.rc} ${git(F, "branch", "--show-current")} ${git(F, "rev-parse", "HEAD")} ${git(F, "rev-parse", "--abbrev-ref", "@{u}")} ${log()}`);
check("pr checkout: says where it switched", "Switched to branch 'feat/x'", res.err);
git(F, "checkout", "-q", "main"); git(F, "reset", "-q", "--hard", "HEAD"); git(F, "branch", "-q", "-f", "feat/x", "main");
ak(["pr", "checkout", "3"]);
check("pr checkout: an existing local branch fast-forwards", `0 feat/x ${bg("rev-parse", "feat/x")}`, `${res.rc} ${git(F, "branch", "--show-current")} ${git(F, "rev-parse", "HEAD")}`);
fresh(); bare(); w("out.mr_view", '{"source_branch":"feat/x","source_project_id":2,"target_project_id":1}\n');
bg("update-ref", "refs/merge-requests/3/head", bg("rev-parse", "feat/x"));
ak(["pr", "checkout", "3"]);
check("pr checkout of a fork MR: its merge-requests head ref, on its own local name", `0 mr-3 ${bg("rev-parse", "feat/x")}`,
  `${res.rc} ${git(F, "branch", "--show-current")} ${git(F, "rev-parse", "HEAD")}`);
fresh(); bare(); w("out.mr_view", '{"source_branch":"main","source_project_id":2,"target_project_id":1}\n');
bg("update-ref", "refs/merge-requests/3/head", bg("rev-parse", "feat/x"));
{
  const before = git(F, "rev-parse", "main"); ak(["pr", "checkout", "3"]);
  check("pr checkout of a fork MR from its main: the local main does not move", `0 mr-3 ${before}`, `${res.rc} ${git(F, "branch", "--show-current")} ${git(F, "rev-parse", "main")}`);
}
fresh();
w(API, '{"path_with_namespace":"acme/widget","merge_method":"ff","squash_option":"always","merge_commit_template":null,"squash_commit_template":"%{title}","id":3}\n');
ak(["project"]);
check("project: glab args, mapped settings", `${q("api", "--hostname", "gitlab.com", P)}{"path":"acme/widget","mergeMethod":"ff","squashOption":"always","mergeTemplate":null,"squashTemplate":"%{title}"}`, `${log()}${res.out}`);
fresh("git@gitlab.com:grp/sub/proj.git"); ak(["project"]);
check("project: nested groups are encoded", q("api", "--hostname", "gitlab.com", "projects/grp%2Fsub%2Fproj"), log());
fresh(); w("err.api_projects_acme_2Fwidget", "404 Not Found\n"); w("rc.api_projects_acme_2Fwidget", "1\n"); ak(["project"]);
check("project: a failing glab call is exit 1 with its first line", "1 ak-forge: 404 Not Found", `${res.rc} ${res.err}`);
fresh(); w("err.api_projects_acme_2Fwidget_merge_requests_9_notes_per_page_100", "500 Internal Server Error\n");
w("rc.api_projects_acme_2Fwidget_merge_requests_9_notes_per_page_100", "1\n"); ak(["pr", "comments", "9"]);
check("a failing paginated call is exit 1 with its first line, no output", "1 ak-forge: 500 Internal Server Error ", `${res.rc} ${res.err} ${res.out}`);

// pr merge: the project's merge method and squash option, the MR's squash flag, the commit scan; pr rebase
const C = "api_projects_acme_2Fwidget_merge_requests_12_commits_per_page_100";
const mr = (method: string, squashOpt: string, mrSquash: boolean, title = "fix: x") => { // a case with that project and MR
  fresh();
  w("out.mr_view", jc({ iid: 12, title, source_branch: "feat/x", target_branch: "develop", sha: "a1b2c3d", squash: mrSquash }) + "\n");
  w(API, `{"merge_method":"${method}","squash_option":"${squashOpt}"}\n`);
  w(`out.${C}`, '[{"short_id":"aaa1111","message":"feat: a\\n\\nRoot cause: z\\n"}]\n');
  w("b", "Root cause: y\n");
};
const M = "Merge branch 'feat/x' into 'develop'\n\nfix: x\n\nRoot cause: y\n\nSee merge request acme/widget!12";
const S = "fix: x (!12)\n\nRoot cause: y";
const G = ["mr", "merge", "12", ...R, "--auto-merge=false", "--yes", "--sha", "a1b2c3d"];
const merge = (...extra: string[]) => ak(["pr", "merge", "12", "--sha", "a1b2c3d", "--body-file", "b", ...extra]);
mr("merge", "default_off", false); merge();
check("merge x default_off, MR squash false: merge commit message", `0 ${q(...G, "--message", M)}`, `${res.rc} ${merged()}`);
check("merge x default_off: commits scanned before the merge", "4 5", `${logLines().findIndex((l) => l.includes("merge_requests/12/commits")) + 1} ${logLines().findIndex((l) => l.startsWith("mr merge")) + 1}`);
mr("merge", "default_off", true); merge();
check("merge x default_off, MR squash true: squash and merge messages, no scan", `0 ${q(...G, "--squash", "--squash-message", S, "--message", M)} 0`, `${res.rc} ${merged()} ${scanned()}`);
mr("merge", "default_on", false); merge();
check("merge x default_on, MR squash false (unticked): merge commit, commits scanned", `0 ${q(...G, "--message", M)} 1`, `${res.rc} ${merged()} ${scanned()}`);
mr("merge", "default_on", true); merge();
check("merge x default_on, MR squash true: squash, no scan", `0 ${q(...G, "--squash", "--squash-message", S, "--message", M)} 0`, `${res.rc} ${merged()} ${scanned()}`);
mr("merge", "never", true); merge();
check("merge x never, MR squash true: no squash, commits scanned", `0 ${q(...G, "--message", M)} 1`, `${res.rc} ${merged()} ${scanned()}`);
mr("ff", "always", false); merge();
check("ff x always: squash message only", `0 ${q(...G, "--squash", "--squash-message", S)} 0`, `${res.rc} ${merged()} ${scanned()}`);
mr("ff", "default_off", false); merge();
check("ff x default_off: neither message, commits scanned", `0 ${q(...G)} 1`, `${res.rc} ${merged()} ${scanned()}`);
mr("rebase_merge", "never", false); merge();
check("rebase_merge x never: merge message only, commits scanned", `0 ${q(...G, "--message", M)} 1`, `${res.rc} ${merged()} ${scanned()}`);
mr("ff", "always", false); w("s", "feat: y\n"); merge("--subject-file", "s");
check("--subject-file on a squash: the squash message's first line", `0 ${q(...G, "--squash", "--squash-message", "feat: y\n\nRoot cause: y")}`, `${res.rc} ${merged()}`);
mr("merge", "default_off", false); bare(); git(F, "push", "-q", "origin", ":feat/x"); w("err.mr_merge", "Removed branch\n"); merge("--delete-branch");
check("--delete-branch: -d last, glab's stderr forwarded, the gone branch reported", `0 ${q(...G, "--message", M, "-d")} Removed branch|deleted remote branch feat/x`,
  `${res.rc} ${merged()} ${res.err.split("\n").join("|")}`);
mr("merge", "default_off", false); bare(); merge("--delete-branch");
check("--delete-branch: a branch still on origin after 5 checks is reported kept, exit 0", "0 kept remote branch feat/x: still on origin after the merge 4",
  `${res.rc} ${res.err} ${readFileSync(join(F, "sleep.log"), "utf8").split("\n").length - 1}`);
mr("merge", "default_off", false); bare(); w("drop", ""); merge("--delete-branch");
check("--delete-branch: a branch removed before the 2nd check is reported deleted after one 2 s wait", "0 deleted remote branch feat/x 2", `${res.rc} ${res.err} ${rd("sleep.log")}`);
mr("merge", "default_off", false); merge("--delete-branch");
check("--delete-branch: a failed remote check keeps exit 0", "0 1", `${res.rc} ${res.err.split("\n").filter((l) => l.startsWith("kept remote branch feat/x: git ls-remote failed")).length}`);
for (const l of ["Co-authored-by: a <a@b>", "Generated with x"]) {
  mr("merge", "never", false);
  w(`out.${C}`, jc([{ short_id: "bbb2222", message: "x\n" }]) + "\n" + jc([{ short_id: "abc1234", message: `x\n\n${l}\n` }]) + "\n");
  merge();
  check(`commit scan: '${l}' in a commit on page 2 refuses, no mr merge`,
    `2 ak-forge: refused, commit abc1234 has an attribution line: ${l}; rewrite that commit (this project merges without squash, so every commit lands) 0`,
    `${res.rc} ${res.err} ${mergeCount()}`);
}
mr("merge", "never", false); w(`out.${C}`, jc([{ short_id: "abc1234", message: "x\n\nCo-authored-by: a <a@b>\n" }]) + "\n");
ak(["pr", "merge", "12", "--sha", "a1b2c3d", "--body-file", "b"], oldb64);
check("commit scan without base64 -d (older macOS has only -D): still refuses, no mr merge", "2 0", `${res.rc} ${mergeCount()}`);
mr("merge", "never", false); w(`out.${C}`, '[{"short_id":"ccc3333","message":"x\\n\\nRegenerated with care\\n"}]\n'); merge();
check("commit scan: 'Regenerated with care' merges", "0 1", `${res.rc} ${mergeCount()}`);
mr("merge", "never", false); w(`err.${C}`, "500 boom\n"); w(`rc.${C}`, "1\n"); merge();
check("commit scan: a failing commits call is exit 1, no mr merge", "1 ak-forge: 500 boom 0", `${res.rc} ${res.err} ${mergeCount()}`);
mr("merge", "default_on", false, "Generated with x"); merge();
check("attribution in the MR title: exit 2, no mr merge", "2 0", `${res.rc} ${mergeCount()}`);
mr("merge", "default_on", false); w("err.api_projects_acme_2Fwidget", "404 Not Found\n"); w("rc.api_projects_acme_2Fwidget", "1\n"); merge();
check("project read fails: exit 1 with its line, no mr merge", "1 ak-forge: 404 Not Found 0", `${res.rc} ${res.err} ${mergeCount()}`);
mr("merge", "default_on", false); w("err.mr_merge", "Merge request is not mergeable\n"); w("rc.mr_merge", "1\n"); merge();
check("mr merge fails: exit 1 with glab's line", "1 ak-forge: Merge request is not mergeable", `${res.rc} ${res.err}`);
const patchView = (f: (o: any) => void) => { const o = J(readFileSync(join(F, "out.mr_view"), "utf8")); f(o); w("out.mr_view", jc(o) + "\n"); };
mr("merge", "default_off", false); patchView((o) => { o.source_branch = "develop"; });
mkdirSync(join(F, ".agent-kit")); w(".agent-kit/config.json", '{"protectedBranches":["develop"]}\n');
merge("--delete-branch");
check("--delete-branch on a protected source branch: exit 2, no mr merge", "2 ak-forge: refused, --delete-branch on protected branch develop; merge without it 0", `${res.rc} ${res.err} ${mergeCount()}`);
mr("merge", "default_off", false); patchView((o) => { o.force_remove_source_branch = true; }); merge();
check("merge without --delete-branch: an MR set to remove its branch is switched off first, no -d",
  `0 ${q("api", "--hostname", "gitlab.com", "-X", "PUT", "-f", "remove_source_branch=false", `${P}/merge_requests/12`)} ${q(...G, "--message", M)}`,
  `${res.rc} ${logLines().filter((l) => l.includes("-X PUT")).join("\n")} ${merged()}`);
check("merge without --delete-branch: the switch-off precedes the merge", 1,
  logLines().filter((l) => l.includes("-X PUT") || l.startsWith("mr merge"))[0]!.includes("PUT") ? 1 : 0);
mr("merge", "default_off", false); patchView((o) => { o.should_remove_source_branch = true; }); merge("--delete-branch");
check("merge --delete-branch: no switch-off, -d", `0 0 ${q(...G, "--message", M, "-d")}`, `${res.rc} ${logLines().filter((l) => l.includes("-X PUT")).length} ${merged()}`);
mr("merge", "default_off", false); merge();
check("merge, MR not set to remove its branch: no switch-off", "0 0", `${res.rc} ${logLines().filter((l) => l.includes("-X PUT")).length}`);
mr("weird", "default_off", false); merge();
check("an unknown merge method refuses, no mr merge", '1 ak-forge: project merge method "weird" is unknown; not merging (GitLab would write its default message) 0', `${res.rc} ${res.err} ${mergeCount()}`);
mr("merge", "default_off", false); w(API, '{"merge_method":"merge","squash_option":"default_off","path_with_namespace":"grp/renamed"}\n'); merge();
check("merge message names the project by its GitLab path", 1, merged().split("\n").filter((l) => l.includes("See merge request grp/renamed!12")).length);
mr("merge", "default_off", false); ak(["pr", "merge", "12", "--sha", "a0b0c0d", "--body-file", "b"]);
check("--sha other than the MR's head: exit 6, no mr merge", "6 ak-forge: head moved: PR 12 is at a1b2c3d, not a0b0c0d; wait for its checks again 0", `${res.rc} ${res.err} ${mergeCount()}`);
fresh(); ak(["pr", "rebase", "!12"]);
check("pr rebase: glab args, no output", `0 ${q("mr", "rebase", "12", ...R)}`, `${res.rc} ${log()}${res.out}`);
fresh(); w("err.mr_rebase", "conflict\n"); w("rc.mr_rebase", "1\n"); ak(["pr", "rebase", "12"]);
check("pr rebase fails: exit 1 with glab's line", "1 ak-forge: conflict", `${res.rc} ${res.err}`);
// glab 1.133 prints errors in a box: a blank line, "ERROR", a blank line, then the message (indented, padded).
fresh(); w("err.mr_view", "          \n   ERROR  \n          \n  failed to get merge request 999: 404 Not Found.          \n\n"); w("rc.mr_view", "1\n"); ak(["pr", "view", "999"]);
check("glab's boxed error: the message line", "1 ak-forge: failed to get merge request 999: 404 Not Found.", `${res.rc} ${res.err}`);
fresh(); w("t", "t\n"); w("b", "b\n"); w(API, "{}\n");
w("err.mr_create", "Failed to create merge request. Created recovery file: /x/mr.json\nRun the command again.\n   ERROR  \n\n  none of the git remotes point to a known GitLab host.\n");
w("rc.mr_create", "1\n"); ak(["pr", "create", "--base", "d", "--head", "h", "--title-file", "t", "--body-file", "b"]);
check("glab's boxed error after a notice: the box's message", "1 ak-forge: none of the git remotes point to a known GitLab host.", `${res.rc} ${res.err}`);
check("gh never called", 0, readdirSync(tmp).filter((d) => d.startsWith("case") && existsSync(join(tmp, d, "gh.log"))).length);

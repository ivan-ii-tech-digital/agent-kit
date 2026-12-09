// ak-forge's GitHub backend (the twin of _forge-gitlab.ts): one function per verb and the only code that runs gh.
// ak-forge parses and checks the arguments; an empty one means "not given". A failing gh call ends in fail (exit 1 with
// its first stderr line); a text built here (the default merge subject) goes through clean.
import { run } from "../lib.ts";
import { app, asLogin, refused, toLogin } from "./_forge-app.ts";
import { alt, clean, cut, die, err, fail, forge, json, list, nul, out, sleep2, tail150 } from "./_forge.ts";

type Obj = Record<string, unknown>;
// ghRun(args): gh; a call the app's token is refused on goes once more as the login (toLogin's one line). A 404 the
// login gets too is a real one: the app stays, no line.
function ghRun(args: string[]): ReturnType<typeof run> {
  const r = run("gh", args);
  if (r.status === 0 || !app.on || !refused(r.stderr)) return r;
  const tok = process.env.GH_TOKEN;
  asLogin();
  const again = run("gh", args);
  if (again.status !== 0 && /HTTP 404\b/.test(r.stderr) && /HTTP 404\b/.test(again.stderr)) {
    [process.env.GH_TOKEN, app.on] = [tok, true];
    return again;
  }
  toLogin(`app refused: ${r.stderr.split("\n").find((l) => /\S/.test(l))?.trim()}`);
  return again;
}
// gh(args): ghRun's stdout, or exit 1 (fail) when it fails.
function gh(args: string[]): { stdout: string; stderr: string } {
  const r = ghRun(args);
  if (r.status !== 0) fail("gh", r.stderr);
  return r;
}
const opt = (flag: string, v: string): string[] => (v ? [flag, v] : []);

export const cli = "gh";
export const login = (): string => "gh auth login";
process.env.GH_PROMPT_DISABLED = "1";

// forgeRef(ref): the PR number of a PR URL, else undefined.
export const forgeRef = (ref: string): string | undefined =>
  /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/([0-9]+)([/?#].*)?$/.exec(ref)?.[1];

export const forgeAuth = (): boolean => run("gh", ["auth", "status"]).status === 0;

export const forgeMe = (): void => out(gh(["api", "user", "--jq", ".login"]).stdout);

// forgeRate(): the core API limit, {remaining,reset}; gh api rate_limit itself never counts against it. As the app
// (git.ciApp), the app's limit, the login's under login (null when unread).
export function forgeRate(): void {
  const core = (s: string) => {
    const c = (JSON.parse(s) as { resources?: { core?: Obj } }).resources?.core ?? {};
    return { remaining: nul(c.remaining), reset: nul(c.reset) };
  };
  const r = core(gh(["api", "rate_limit"]).stdout);
  if (!app.on) return json(r);
  const env = { ...process.env, GH_TOKEN: app.login };
  if (!app.login) delete env.GH_TOKEN;
  const l = run("gh", ["api", "rate_limit"], { env });
  json({ ...r, login: l.status === 0 ? core(l.stdout) : null });
}

const VIEW = "number,title,url,state,isDraft,author,headRefName,baseRefName,headRefOid,isCrossRepository,mergeCommit,mergeable,mergeStateStatus";

// forgePrView(n): the normalised PR view; n empty: the current branch's PR.
export function forgePrView(n: string): Obj {
  const v = JSON.parse(gh(["pr", "view", ...(n ? [n] : []), "--json", VIEW]).stdout) as Obj;
  const ms = v.mergeStateStatus;
  return {
    number: nul(v.number),
    title: nul(v.title),
    url: nul(v.url),
    state: nul(v.state),
    draft: nul(v.isDraft),
    author: nul((v.author as Obj | null)?.login),
    head: nul(v.headRefName),
    base: nul(v.baseRefName),
    headSha: nul(v.headRefOid),
    crossRepo: nul(v.isCrossRepository),
    mergeCommit: alt((v.mergeCommit as Obj | null)?.oid, null),
    mergeState: v.mergeable !== "MERGEABLE" && (ms === "CLEAN" || ms === "HAS_HOOKS") ? "UNKNOWN" : nul(ms),
  };
}

export function forgePrList(head: string, base: string, state: string, limit: string): void {
  const args = ["pr", "list", ...opt("--head", head), ...opt("--base", base), ...opt("--state", state), ...opt("--limit", limit)];
  const l = JSON.parse(gh([...args, "--json", "number,title,url,state,headRefName,headRefOid"]).stdout) as Obj[];
  json(l.map((p) => ({ number: nul(p.number), title: nul(p.title), url: nul(p.url), state: nul(p.state), head: nul(p.headRefName), headSha: nul(p.headRefOid) })));
}

// forgePrCreate: noSquash is ignored (GitHub PRs carry no squash flag). When gh's repository is not origin's (a fork
// clone, where gh picks the parent), a bare --head names the parent's branch: it goes as <origin owner>:<head>.
// shortcut: gh refuses an organization as that owner (its pr create --help), so an org-owned fork still fails there.
export function forgePrCreate(base: string, head: string, title: string, bodyFile: string, _noSquash: boolean, draft: boolean): void {
  if (forge.path !== "-" && !head.includes(":") && process.env.GH_REPO !== `${forge.host}/${forge.path}`) {
    const repo = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).stdout.trim();
    if (repo.toLowerCase() !== forge.path.toLowerCase()) head = `${forge.path.split("/")[0]}:${head}`;
  }
  const url = cut(gh(["pr", "create", "--base", base, "--head", head, "--title", title, "--body-file", bodyFile, ...(draft ? ["--draft"] : [])]).stdout).split("\n").pop() ?? "";
  const m = /\/pull\/([0-9]+)$/.exec(url) ?? die(`ak-forge: gh pr create printed no PR URL: ${url}`, 1);
  json({ number: Number(m[1]), url });
}

export const forgePrEdit = (n: string, title: string, base: string, bodyFile: string): void => {
  gh(["pr", "edit", n, ...opt("--title", title), ...opt("--body-file", bodyFile), ...opt("--base", base)]);
};

// forgePrReady(n): marks a draft PR ready for review.
export const forgePrReady = (n: string): void => {
  gh(["pr", "ready", n]);
};

// forgePrChecks: gh exits 8 while a check is pending; "no checks reported" is no checks, not an error.
export function forgePrChecks(n: string): void {
  const r = run("gh", ["pr", "checks", n, "--json", "name,bucket,link"]);
  if (r.status !== 0 && r.status !== 8) {
    if (r.stderr.includes("no checks reported")) return out("[]\n");
    fail("gh", r.stderr);
  }
  json((JSON.parse(r.stdout) as Obj[]).map((c) => ({ ...c, id: /\/actions\/runs\/([0-9]+)\//.exec(String(c.link ?? ""))?.[1] ?? null })));
}

// forgePrComments: every page (GitHub sends 30 per page; --paginate prints one array per page)
export function forgePrComments(n: string): void {
  const l = list(gh(["api", `repos/{owner}/{repo}/pulls/${n}/comments`, "--paginate"]).stdout);
  json(l.map((c) => ({ path: nul(c.path), line: nul(c.line), body: nul(c.body) })));
}

// forgePrMerge(n, subject, bodyFile, deleteBranch, sha, view): squash; subject empty: "<title> (#<n>)".
export async function forgePrMerge(n: string, subject: string, bodyFile: string, deleteBranch: boolean, sha: string, view: Obj): Promise<void> {
  if (!subject) {
    const title = typeof view.title === "string" ? cut(view.title) : "";
    if (!title) die(`ak-forge: PR #${n} has no title to build the merge subject from`, 1);
    subject = `${title} (#${n})`;
    clean(subject); // a title from gh can hold one too
  }
  // never gh's --delete-branch: it also removes the linked worktree holding the head and runs git branch -D on it
  err(gh(["pr", "merge", n, "--squash", "--match-head-commit", sha, "--subject", subject, "--body-file", bodyFile]).stderr); // gh's notes
  if (!deleteBranch) return;
  const { deleteRemoteHead } = await import("./_git-common.ts");
  err(`${deleteRemoteHead(typeof view.head === "string" ? view.head : "", sha, view.crossRepo !== false)}\n`); // a failed delete keeps exit 0
}

export const forgePrRebase = (_n: string): never => die("ak-forge: pr rebase is GitLab only", 64);

export const forgePrCheckout = (n: string): void => err(gh(["pr", "checkout", n]).stderr);

export function forgePrDiff(n: string, nameOnly: boolean): void {
  const r = run("gh", ["pr", "diff", n, ...(nameOnly ? ["--name-only"] : [])]);
  out(r.stdout);
  if (r.status !== 0) fail("gh", r.stderr);
}

export const forgeRunRerun = (id: string, failed: boolean): void => {
  gh(["run", "rerun", id, ...(failed ? ["--failed"] : [])]);
};

export const forgeRunLog = (id: string): void => out(tail150(gh(["run", "view", id, "--log-failed"]).stdout));

export const forgeRunCancel = (id: string): void => void gh(["run", "cancel", id]);

export function forgeRunList(branch: string, limit: string, wf: string, manual: boolean): void {
  const l = JSON.parse(gh(["run", "list", "--branch", branch, ...opt("--workflow", wf), ...(manual ? ["--event", "workflow_dispatch"] : []), "--limit", limit, "--json", "databaseId,name,status,conclusion,url"]).stdout) as Obj[];
  json(l.map((r) => ({ id: String(r.databaseId), name: nul(r.name), status: nul(r.status), conclusion: nul(r.conclusion), url: nul(r.url) })));
}

// forgeWorkflowRun(wf, fields, ref): dispatches wf on ref (-f k=v each; no ref: gh's default branch); {id,url} of its
// run: the run URL gh prints, else the newest workflow_dispatch run of wf on that ref by this gh account created since
// the dispatch second (as the app: its bot), read up to 30 times 2 s apart.
export function forgeWorkflowRun(wf: string, fields: string[], ref: string): void {
  const since = Math.floor(Date.now() / 1000) * 1000;
  const r = gh(["workflow", "run", wf, ...opt("--ref", ref), ...fields.flatMap((f) => ["-f", f])]);
  const url = /https:\/\/\S+\/actions\/runs\/([0-9]+)/.exec(`${r.stdout}${r.stderr}`);
  if (url) return json({ id: url[1], url: url[0] });
  const branch = ref || gh(["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"]).stdout.trim();
  const me = app.on ? app.bot : gh(["api", "user", "--jq", ".login"]).stdout.trim();
  for (let t = 1; t <= 30; t++) {
    if (t > 1) sleep2();
    const l = JSON.parse(
      gh(["run", "list", "--workflow", wf, "--event", "workflow_dispatch", "--branch", branch, ...opt("--user", me), "--limit", "5", "--json", "databaseId,createdAt,url"]).stdout,
    ) as Obj[];
    const hit = l.find((x) => Date.parse(String(x.createdAt)) >= since);
    if (hit) return json({ id: String(hit.databaseId), url: nul(hit.url) });
  }
  die(`ak-forge: dispatched ${wf}, but no run of it appeared within 60 s`, 1);
}

// forgeRunView(id): {id,status,conclusion,url,headSha,jobs:[{name,conclusion,url}]}; gh's "" conclusion (not ended) is null.
export function forgeRunView(id: string): void {
  const v = JSON.parse(gh(["run", "view", id, "--json", "status,conclusion,url,headSha,jobs"]).stdout) as Obj;
  const c = (x: unknown): unknown => (x === "" ? null : nul(x));
  const jobs = (Array.isArray(v.jobs) ? v.jobs : []) as Obj[];
  json({
    id, status: nul(v.status), conclusion: c(v.conclusion), url: nul(v.url), headSha: nul(v.headSha),
    jobs: jobs.map((j) => ({ id: nul(j.databaseId), name: nul(j.name), conclusion: c(j.conclusion), url: nul(j.url), started: Array.isArray(j.steps) && j.steps.length > 0 })),
  });
}

// forgeRunners(): the self-hosted runners of the origin's owner (an organization), [{name,status,busy}].
export function forgeRunners(): void {
  if (forge.path === "-") die("ak-forge: no origin owner to read runners of", 1);
  const v = JSON.parse(gh(["api", `orgs/${forge.path.split("/")[0]}/actions/runners?per_page=100`]).stdout) as { runners?: Obj[] };
  json((v.runners ?? []).map((r) => ({ name: nul(r.name), status: nul(r.status), busy: nul(r.busy) })));
}

// forgeRunActive(wf): wf's queued and in-progress runs, [{id,hosted}]; hosted: a job asks for a GitHub-hosted image
// (an ubuntu-, macos- or windows- label) and is not skipped (an optional job such as a skipped macOS one), read from
// the run's jobs.
export function forgeRunActive(wf: string): void {
  const ids = ["in_progress", "queued"].flatMap((st) =>
    (JSON.parse(gh(["run", "list", "--workflow", wf, "--status", st, "--limit", "20", "--json", "databaseId"]).stdout) as Obj[]).map((r) => String(r.databaseId)),
  );
  json(ids.map((id) => {
    const jobs = ((JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${id}/jobs`]).stdout) as { jobs?: Obj[] }).jobs ?? []);
    return { id, hosted: jobs.some((j) => j.conclusion !== "skipped" && (Array.isArray(j.labels) ? j.labels : []).some((l) => /^(ubuntu|macos|windows)-/.test(String(l)))) };
  }));
}

// forgeRunNotes(job): the job's check-run annotation messages (a job GitHub never started names why there).
export function forgeRunNotes(job: string): void {
  json((JSON.parse(gh(["api", `repos/{owner}/{repo}/check-runs/${job}/annotations`]).stdout) as Obj[]).map((a) => nul(a.message)));
}

// forgeRunWatch(id): waits for the run to end; its last 150 lines; a run that did not succeed is exit 1.
export function forgeRunWatch(id: string): void {
  const r = ghRun(["run", "watch", id, "--exit-status"]);
  out(tail150(r.stdout));
  if (r.status !== 0) fail("gh", r.stderr.trim() ? r.stderr : `run ${id} did not succeed`);
}

export const forgeProject = (): void => json({ path: forge.path === "-" ? null : forge.path }); // no gh call

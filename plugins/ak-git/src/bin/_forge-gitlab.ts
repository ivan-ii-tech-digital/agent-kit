// ak-forge's GitLab backend (the twin of _forge-github.ts): one function per verb and the only code that runs glab.
// Every glab call names the project (-R <host>/<path>) or the host (--hostname <host>), never glab's own remote
// detection (SSH alias hosts); a glab api call ends with its endpoint. glab is a snap on Linux: it cannot read /tmp or
// hidden dirs, so text reaches it on stdin or as an argument, never as a file path. GitLab's words are mapped onto the
// GitHub ones the skills use; glab prints "" for an absent sha or name (nz makes it null). A failing call ends in fail.
import * as fs from "node:fs";
import { run } from "../lib.ts";
import { alt, attribution, call, clean, cut, die, err, forge, json, list, nul, out, raw, sleep2, tail150 } from "./_forge.ts";

type Obj = Record<string, unknown>;
const opt = (flag: string, v: string): string[] => (v ? [flag, v] : []);
const R = (): string[] => ["-R", `${forge.host}/${forge.path}`];
// enc: grp/sub/proj -> grp%2Fsub%2Fproj (jq's @uri)
const enc = (): string => encodeURIComponent(forge.path).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const nz = (v: unknown): unknown => (v === "" ? null : nul(v));
const STATE: Obj = { opened: "OPEN", merged: "MERGED", closed: "CLOSED", locked: "CLOSED" };
const state = (s: unknown): unknown => alt(STATE[typeof s === "string" ? s : ""], nul(s));

export const cli = "glab";
export const login = (): string => `glab auth login --hostname ${forge.host}`;
Object.assign(process.env, { GLAB_NO_PROMPT: "1", GLAB_CHECK_UPDATE: "false" });

const glab = (args: string[], input?: string) => call("glab", args, { input }).stdout;
const api = (...args: string[]): string => glab(["api", "--hostname", forge.host, ...args]); // api [flags] <endpoint>
const apiJson = (...args: string[]): Obj => JSON.parse(api(...args)) as Obj;
const pages = (endpoint: string): Obj[] => list(api("--paginate", endpoint)); // every page, one array
const mrView = (ref: string): Obj => JSON.parse(glab(["mr", "view", ref, ...R(), "-F", "json"])) as Obj;

export const forgeAuth = (): boolean => run("glab", ["auth", "status", "--hostname", forge.host]).status === 0;

// forgeRef(ref): the MR number of !n or an MR URL of this project (any letter case), else undefined.
export function forgeRef(ref: string): string | undefined {
  const bang = /^!([0-9]+)$/.exec(ref);
  if (bang) return bang[1];
  const pre = `https://${forge.host}/${forge.path}/-/merge_requests/`;
  if (!ref.toLowerCase().startsWith(pre.toLowerCase())) return undefined;
  return /^([0-9]+)([/?#].*)?$/.exec(ref.slice(pre.length))?.[1];
}

export const forgeMe = (): void => out(`${raw(apiJson("user").username)}\n`);

// forgeRate(): GitLab's limits are per endpoint and carry no reset read; none, without a glab call.
export const forgeRate = (): void => json({ remaining: null, reset: null });

const MERGE_STATE: Obj = {
  mergeable: "CLEAN", checking: "UNKNOWN", unchecked: "UNKNOWN", preparing: "UNKNOWN", approvals_syncing: "UNKNOWN",
  need_rebase: "BEHIND", conflict: "DIRTY", ci_must_pass: "PENDING", ci_still_running: "PENDING",
};

// forgePrView(n): the normalised MR view; n empty: the current branch's MR.
export function forgePrView(n: string): Obj {
  const ref = n || cut(run("git", ["branch", "--show-current"]).stdout);
  if (!ref) die("ak-forge: no current branch", 1);
  const v = mrView(ref);
  const dms = v.detailed_merge_status;
  const m = alt(MERGE_STATE[typeof dms === "string" ? dms : ""], "BLOCKED");
  return {
    number: nul(v.iid),
    title: nul(v.title),
    url: nul(v.web_url),
    state: state(v.state),
    draft: alt(v.draft, false),
    author: nul((v.author as Obj | null)?.username),
    head: nul(v.source_branch),
    base: nul(v.target_branch),
    headSha: nul(v.sha),
    crossRepo: nul(v.source_project_id) !== nul(v.target_project_id),
    mergeCommit: alt(nz(v.merge_commit_sha), alt(nz(v.squash_commit_sha), v.state === "merged" ? nz(v.sha) : null)),
    mergeState: m,
    blockedBy: m === "BLOCKED" ? [alt(dms, "unknown")] : [],
  };
}

// forgePrList: GitLab caps a page at 100: a larger limit reads pages of 100.
export function forgePrList(head: string, base: string, st: string, limit: string): void {
  const flag = ({ merged: ["--merged"], closed: ["--closed"], all: ["--all"] } as Record<string, string[]>)[st] ?? [];
  const page = (...more: string[]) =>
    JSON.parse(glab(["mr", "list", ...R(), "-F", "json", ...opt("--source-branch", head), ...opt("--target-branch", base), ...flag, ...more])) as Obj[];
  const max = Number(limit || 0);
  let l: Obj[];
  if (max <= 100) l = page(...opt("-P", limit));
  else {
    l = [];
    for (let p = 1; ; p++) {
      const got = page("-P", "100", "-p", String(p));
      l.push(...got);
      if (got.length < 100 || l.length >= max || p >= Math.floor(max / 100) + 1) break;
    }
    l = l.slice(0, max);
  }
  json(l.map((r) => ({ number: nul(r.iid), title: nul(r.title), url: nul(r.web_url), state: state(r.state), head: nul(r.source_branch), headSha: nul(r.sha) })));
}

// forgePrCreate: the body goes to glab on stdin; the squash flag per the project's squash_option, or off (noSquash);
// draft: a draft MR.
export function forgePrCreate(base: string, head: string, title: string, bodyFile: string, noSquash: boolean, draft: boolean): void {
  const proj = apiJson(`projects/${enc()}`);
  const squash = noSquash
    ? ["--squash-before-merge=false"]
    : proj.squash_option === "always" || proj.squash_option === "default_on" ? ["--squash-before-merge=true"] : [];
  // -H names the source project too: without it glab resolves it from the git remotes and fails on an SSH alias host;
  // the merge decides deletion (-d)
  const o = glab(
    ["mr", "create", ...R(), "-H", `${forge.host}/${forge.path}`, "--source-branch", head, "--target-branch", base, "--title", title,
      "--description-file", "-", "--yes", "--push=false", "--remove-source-branch=false", ...squash, ...(draft ? ["--draft"] : [])],
    fs.readFileSync(bodyFile, "utf8"),
  );
  const url = o.match(/https?:\/\/\S+\/-\/merge_requests\/[0-9]+/g)?.pop() ?? "";
  const m = /\/([0-9]+)$/.exec(url) ?? die(`ak-forge: glab mr create printed no MR URL: ${cut(o).split("\n").pop()}`, 1);
  json({ number: Number(m[1]), url });
}

// forgePrEdit: a new body goes to glab on stdin, as pr create's does.
export const forgePrEdit = (n: string, title: string, base: string, bodyFile: string): void => {
  const body = bodyFile ? fs.readFileSync(bodyFile, "utf8") : undefined;
  const desc = bodyFile ? ["--description-file", "-"] : [];
  glab(["mr", "update", n, ...R(), ...opt("--title", title), ...desc, ...opt("--target-branch", base)], body);
};

// forgePrReady(n): marks a draft MR ready.
export const forgePrReady = (n: string): void => {
  glab(["mr", "update", n, ...R(), "--ready"]);
};

const BUCKET: Obj = { success: "pass", canceled: "cancel", skipped: "skipping" };

// forgePrChecks: the head pipeline's jobs and trigger jobs as checks.
export function forgePrChecks(n: string): void {
  const v = mrView(n);
  const hp = (v.head_pipeline ?? null) as Obj | null;
  const proj = raw(alt(hp?.project_id, enc())); // a fork MR's pipeline runs in the fork
  // The head pipeline counts only for the MR's current head sha: a rebase still running, or a pipeline of an older
  // sha, is one pending check (the pipeline that checks this sha has not started). A merged-results pipeline runs on
  // the merge ref's merge commit: current only when that commit's parents hold the head sha.
  let stale =
    v.rebase_in_progress === true ? "yes"
    : hp === null || nul(hp.sha) === nul(v.sha) ? "no"
    : hp.ref === `refs/merge-requests/${raw(v.iid)}/merge` ? "merge-ref"
    : "yes";
  if (stale === "merge-ref") {
    const mc = apiJson(`projects/${proj}/repository/commits/${raw(hp?.sha)}`);
    stale = (alt(mc.parent_ids, []) as unknown[]).includes(raw(alt(v.sha, ""))) ? "no" : "yes";
  }
  if (stale === "yes") {
    const sha = typeof v.sha === "string" ? v.sha : "";
    return json([{ name: `pipeline for ${sha.slice(0, 7)}`, bucket: "pending", link: alt(hp?.web_url, nul(v.web_url)), id: null }]);
  }
  const pid = alt(hp?.id, "");
  if (pid === "") return out("[]\n");
  const jobs = [...pages(`projects/${proj}/pipelines/${raw(pid)}/jobs?per_page=100`), ...pages(`projects/${proj}/pipelines/${raw(pid)}/bridges?per_page=100`)];
  const ps = hp?.status;
  // A pipeline held by a blocking manual job (status manual) also holds its created jobs: they block too.
  json(
    jobs.map((j) => {
      const s = j.status;
      const af = alt(j.allow_failure, false) !== false;
      const bucket = s === "failed" ? (af ? "pass" : "fail") : s === "manual" ? (af ? "skipping" : "pending") : alt(BUCKET[typeof s === "string" ? s : ""], "pending");
      return {
        name: nul(j.name),
        bucket,
        link: nul(j.web_url),
        id: raw(j.id),
        ...(s === "failed" && af ? { allowedFailure: true } : {}),
        ...(s === "manual" && !af ? { blocking: true } : s === "created" && ps === "manual" ? { blocking: true, held: true } : {}),
      };
    }),
  );
}

// forgePrComments: diff notes (those with a position).
export function forgePrComments(n: string): void {
  json(
    pages(`projects/${enc()}/merge_requests/${n}/notes?per_page=100`)
      .filter((c) => alt(c.position, false) !== false)
      .map((c) => ({ path: nul((c.position as Obj).new_path), line: nul((c.position as Obj).new_line), body: nul(c.body) })),
  );
}

// forgePrMerge(n, subject, bodyFile, deleteBranch, sha, view): the project's way. subject empty: "<title> (!<n>)".
export function forgePrMerge(n: string, subject: string, bodyFile: string, deleteBranch: boolean, sha: string, view: Obj): void {
  const v = mrView(n);
  const proj = apiJson(`projects/${enc()}`);
  const method = typeof proj.merge_method === "string" ? proj.merge_method : "";
  if (!["merge", "rebase_merge", "ff"].includes(method))
    die(`ak-forge: project merge method "${method}" is unknown; not merging (GitLab would write its default message)`, 1);
  const title = typeof v.title === "string" ? cut(v.title) : "";
  if (!title) die(`ak-forge: MR !${n} has no title to build the merge message from`, 1);
  clean(title);
  const body = cut(fs.readFileSync(bodyFile, "utf8"));
  const option = proj.squash_option;
  // always/never decide; default_on/default_off only pre-set the MR's squash box, which its author may change
  const squash = option === "always" ? true : option === "never" ? false : alt(v.squash, false) !== false;
  const msg: string[] = [];
  if (squash) {
    const m = `${subject || `${title} (!${n})`}\n\n${body}`;
    clean(m);
    msg.push("--squash", "--squash-message", m);
  } else {
    // every branch commit lands as written: refuse one with an attribution line
    for (const c of pages(`projects/${enc()}/merge_requests/${n}/commits?per_page=100`)) {
      const l = attribution(typeof c.message === "string" ? c.message : "");
      if (l !== undefined)
        die(`ak-forge: refused, commit ${raw(alt(c.short_id, c.id))} has an attribution line: ${l}; rewrite that commit (this project merges without squash, so every commit lands)`, 2);
    }
  }
  if (method === "merge" || method === "rebase_merge") {
    const path = raw(alt(proj.path_with_namespace, forge.path));
    const m = `Merge branch '${raw(v.source_branch)}' into '${raw(v.target_branch)}'\n\n${title}\n\n${body}\n\nSee merge request ${path}!${n}`;
    clean(m);
    msg.push("--message", m);
  }
  // GitLab deletes the source branch at merge when the MR says so (the project default), -d or not: only -d decides
  if (!deleteBranch && (v.force_remove_source_branch === true || v.should_remove_source_branch === true))
    api("-X", "PUT", "-f", "remove_source_branch=false", `projects/${enc()}/merge_requests/${n}`);
  // -d sets only the API's should_remove_source_branch: glab does no local git cleanup
  err(call("glab", ["mr", "merge", n, ...R(), "--auto-merge=false", "--yes", "--sha", sha, ...msg, ...(deleteBranch ? ["-d"] : [])]).stderr);
  if (!deleteBranch) return;
  // GitLab removes the branch server-side; report what origin shows, as the GitHub backend does (a failed check keeps exit 0)
  const head = raw(alt(view.head, ""));
  const say = (s: string) => err(`${s}\n`);
  if (!/^[A-Za-z0-9._/-]+$/.test(head)) return say(`kept remote branch ${head}: the name holds shell characters`);
  if (view.crossRepo !== false) return say(`kept remote branch ${head}: the MR comes from a fork`);
  for (let t = 1; t <= 5; t++) { // GitLab removes the branch asynchronously: up to 5 checks, 2 s apart
    if (t > 1) sleep2();
    const r = run("git", ["ls-remote", "origin", `refs/heads/${head}`]);
    if (r.status !== 0) return say(`kept remote branch ${head}: git ls-remote failed: ${r.stderr.split("\n")[0]}`);
    if (!cut(r.stdout)) return say(`deleted remote branch ${head}`);
  }
  say(`kept remote branch ${head}: still on origin after the merge`);
}

export const forgePrRebase = (n: string): void => {
  glab(["mr", "rebase", n, ...R()]); // GitLab rebases server-side
};

// forgePrCheckout: the MR's branch from origin with git (a snap glab cannot read the SSH keys to fetch).
export function forgePrCheckout(n: string): void {
  const v = mrView(n);
  let b = typeof v.source_branch === "string" ? v.source_branch : "";
  if (!/^[A-Za-z0-9._/-]+$/.test(b)) die(`ak-forge: MR !${n} has no usable source branch`, 1);
  const git = (...args: string[]) => call("git", args);
  let src: string;
  let track: string[] = [];
  if (nul(v.source_project_id) === nul(v.target_project_id)) {
    git("fetch", "-q", "origin", `+refs/heads/${b}:refs/remotes/origin/${b}`);
    src = `origin/${b}`;
    track = ["--track"];
  } else {
    // a fork's MR: its head is mirrored in this project; its own local name, so a same-named branch (main) never moves
    git("fetch", "-q", "origin", `refs/merge-requests/${n}/head`);
    src = "FETCH_HEAD";
    b = `mr-${n}`;
  }
  if (run("git", ["show-ref", "-q", "--verify", `refs/heads/${b}`]).status === 0) {
    git("checkout", "-q", b);
    git("merge", "-q", "--ff-only", src);
  } else git("checkout", "-q", ...track, "-b", b, src);
  err(`Switched to branch '${b}'\n`);
}

export function forgePrDiff(n: string, nameOnly: boolean): void {
  if (!nameOnly) return out(glab(["mr", "diff", n, ...R(), "--raw"]));
  const files = pages(`projects/${enc()}/merge_requests/${n}/diffs?per_page=100`).map((d) => `${raw(d.new_path)}\n`);
  out(files.join(""));
}

// forgeRunRerun(job, failed): one job; failed: GitLab's pipeline Retry (its failed and canceled jobs).
export function forgeRunRerun(id: string, failed: boolean): void {
  if (!failed) return void glab(["ci", "retry", id, ...R()]);
  const pid = alt((apiJson(`projects/${enc()}/jobs/${id}`).pipeline as Obj | null)?.id, "");
  if (pid === "") die(`ak-forge: job ${id} has no pipeline`, 1);
  api("-X", "POST", `projects/${enc()}/pipelines/${raw(pid)}/retry`);
}

export const forgeRunLog = (id: string): void => out(tail150(api(`projects/${enc()}/jobs/${id}/trace`)));

export const forgeRunCancel = (id: string): void => void api("-X", "POST", `projects/${enc()}/pipelines/${id}/cancel`);

const CONCLUSION: Obj = { success: "success", failed: "failure", canceled: "cancelled", skipped: "skipped" };

// forgeRunList: pipelines (GitLab has no named workflow: _wf is not read); manual: source api, what forgeWorkflowRun's POST makes.
export function forgeRunList(branch: string, limit: string, _wf: string, manual: boolean): void {
  const l = JSON.parse(glab(["ci", "list", ...R(), "--ref", branch, ...(manual ? ["--source", "api"] : []), "-P", limit, "-F", "json"])) as Obj[];
  json(
    l.map((p) => {
      const c = alt(CONCLUSION[typeof p.status === "string" ? p.status : ""], null);
      return { id: raw(p.id), name: alt(nz(p.name), "pipeline"), status: c ? "completed" : "in_progress", conclusion: c, url: nul(p.web_url) };
    }),
  );
}

// forgeWorkflowRun(_wf, fields, ref): a new pipeline on ref (glab ci run's API call); {id,url}. GitLab has no named
// workflow, so wf is not read; -f inputs and a missing ref are usage.
export function forgeWorkflowRun(_wf: string, fields: string[], ref: string): void {
  if (fields.length || !ref) die("ak-forge: workflow run on GitLab takes --ref and no -f", 64);
  const p = apiJson("-X", "POST", `projects/${enc()}/pipeline?ref=${encodeURIComponent(ref)}`);
  json({ id: raw(p.id), url: nul(p.web_url) });
}

// forgeRunView(pipeline): run list's mapping plus headSha and the jobs (every page); a failed job allowed to fail is neutral.
export function forgeRunView(id: string): void {
  const p = apiJson(`projects/${enc()}/pipelines/${id}`);
  const c = (s: unknown): unknown => alt(CONCLUSION[typeof s === "string" ? s : ""], null);
  const jobs = pages(`projects/${enc()}/pipelines/${id}/jobs?per_page=100`).map((j) => ({
    id: nul(j.id),
    name: nul(j.name),
    conclusion: j.status === "failed" && j.allow_failure === true ? "neutral" : c(j.status),
    url: nul(j.web_url),
    started: nz(j.started_at) !== null,
  }));
  json({ id, status: c(p.status) ? "completed" : "in_progress", conclusion: c(p.status), url: nul(p.web_url), headSha: nz(p.sha), jobs });
}
export const forgeRunWatch = (_id: string): never => die("ak-forge: run watch is GitHub only", 64);
export const forgeRunners = (): never => die("ak-forge: runners is GitHub only", 64);
export const forgeRunActive = (_wf: string): never => die("ak-forge: run active is GitHub only", 64);
export const forgeRunNotes = (_job: string): never => die("ak-forge: run notes is GitHub only", 64);

// forgeProject: the project's merge settings.
export function forgeProject(): void {
  const p = apiJson(`projects/${enc()}`);
  json({
    path: alt(p.path_with_namespace, forge.path),
    mergeMethod: nul(p.merge_method),
    squashOption: nul(p.squash_option),
    mergeTemplate: nul(p.merge_commit_template),
    squashTemplate: nul(p.squash_commit_template),
  });
}

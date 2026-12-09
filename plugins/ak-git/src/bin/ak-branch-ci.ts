// ak-branch-ci: an agent's finished branch through the full CI before it hands the branch to its lead. Run in the agent's
// worktree: pushes the current branch, starts the project's CI on it, waits, ends with one verdict line.
// Usage: ak-branch-ci [--interval <s>] [--timeout <s>]   (defaults: 15 s, 3600 s)
// GitHub: `ak-forge workflow run <git.ciWorkflow> --ref <branch>` (no inputs, so a workflow's optional paid jobs stay
// off) after checking that .github/workflows/<git.ciWorkflow> at HEAD has a workflow_dispatch trigger; GitLab: a new
// pipeline on the branch (`ak-forge workflow run --ref`, glab ci run's API call) when HEAD has a .gitlab-ci.yml. Then
// `ak-forge run view <id>` every interval until the run ends. Once its run has started, every queued or running manual
// run of the same workflow on the branch with a lower id is cancelled (`ak-forge run cancel`): it tests an older commit.
// Only manual runs (`ak-forge run list --manual`: GitHub workflow_dispatch, GitLab source api) of the repository it pushed
// to (AK_FORGE_ORIGIN=1: origin, beside an upstream remote too) are listed: a push or PR run is never touched. Prints a
// line when the run's status changes. The API limit
// is shared by every agent on the login: a call refused for the rate limit waits
// until the reset `ak-forge rate` names (`rate limit: waiting until <time> (<n> s)`), then goes again.
// Exit: 0 green: deletes the remote branch (kept, with the reason, when its tip moved), then `green <sha> <run url>`
//       last; 1 the run failed: one `FAIL <job> <log url>` per failed or cancelled job, GitHub adding ` (<gate>, …)` when
//       the job's annotations name failed gates (_git-common's failedGates) (`FAIL run <url> (<conclusion>)` when no job did); 2 timeout; 3 `no-trigger: <why>`: no manual CI trigger, nothing pushed, the agent runs the full
//       gate set locally instead; 4 gh or glab missing, not authenticated or failing before the run started (a failed
//       read of a started run is retried until the timeout), or the push failed; 5 refused: not
//       on a branch, a protected branch, or uncommitted changes (CI runs only what is pushed); 6 `superseded <run url>`:
//       its run ended cancelled and a newer manual run of the workflow is on the branch (a later ak-branch-ci cancelled it;
//       not listed at the first read, the list is read once more an interval later); 64 usage.
// Hosted overflow (GitHub, git.ciHostedOverflow above 0): when no self-hosted runner of the origin's organization is
// online and idle and fewer than that many runs of the workflow run on GitHub-hosted images, the dispatch adds
// `-f runner=ubuntu-latest` (never platforms); a refused dispatch, or a hosted run whose failed jobs never started (the
// included minutes spent: `hosted overflow unavailable: <annotation>`), goes again on the self-hosted pool.
// GitHub with git.ciApp: one installation token for the whole wait (ak-forge's _forge-app.ts), handed to every ak-forge
// call in its environment (AK_FORGE_APP_TOKEN, AK_FORGE_APP_BOT), minted again after 50 minutes or once after a call
// fell back to the login; one that cannot be minted: `CI calls use your gh login (<why>)` once, every call as the login.
// AK_BRANCH_CI_SLEEP_LOG (tests): each wait appends its seconds to that file and lasts 0.05 s instead.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, at, run, runBin, text } from "../lib.ts";
import { triggers } from "./_ci-expect.ts";
import { mint } from "./_forge-app.ts";
import { forge as forgeAt } from "./_forge.ts";
import { deleteRemoteHead, failedGates } from "./_git-common.ts";

const say = (s: string) => process.stdout.write(`${s}\n`);
const stop = (s: string, code: number): never => (say(s), process.exit(code));
const usage = (): never => {
  process.stderr.write("usage: ak-branch-ci [--interval <s>] [--timeout <s>]\n");
  process.exit(64);
};
let interval = "15";
let timeout = "3600";
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i++) {
  if (a[i] === "--interval" && i + 1 < a.length) interval = a[++i];
  else if (a[i] === "--timeout" && i + 1 < a.length) timeout = a[++i];
  else usage();
}
if (![interval, timeout].every((v) => /^[0-9]+$/.test(v))) usage();
const here = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin");
// env: each ak-forge call's environment (the app's token, below); every call on origin, the repository it pushes to
const env: NodeJS.ProcessEnv = { ...process.env, AK_FORGE_ORIGIN: "1" };
const forge = (...args: string[]) => runBin(path.join(here, "ak-forge"), args, { env });
const g = (...args: string[]) => run("git", args);
const first = (s: string) => (s.split("\n").find((l) => /\S/.test(l)) ?? "").replace(/^ak-forge: /, "").trim();
const log = process.env.AK_BRANCH_CI_SLEEP_LOG;
function pause(s: number): void {
  if (log) fs.appendFileSync(log, `${s}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, log ? 50 : s * 1000);
}
// app(): (re)mints the app's token into env; minted: when, retried: a refusal already led to a fresh one.
let minted = 0;
let retried = false;
async function app(): Promise<void> {
  const m = await mint(true, (Number(at(akConfig(), "git", "ciHostedOverflow")) || 0) > 0);
  minted = Date.now();
  if (typeof m === "object") Object.assign(env, { AK_FORGE_APP_TOKEN: m.token, AK_FORGE_APP_BOT: m.bot });
  else if (m !== undefined) {
    say(`CI calls use your gh login (${m.replace(/[\x00-\x1f\x7f-\x9f]/g, " ")})`);
    env.AK_FORGE_APP_TOKEN = "-";
  }
}
// api(args): an ak-forge call; refused for the API rate limit, it waits until the reset (60 s when none is named) and goes
// again, so a limit spent by other agents delays the verdict instead of ending it.
async function api(...args: string[]) {
  for (;;) {
    const tok = env.AK_FORGE_APP_TOKEN;
    if (tok && tok !== "-" && Date.now() - minted > 50 * 60e3) await app();
    const r = forge(...args);
    if (tok && tok !== "-" && r.stderr.includes("CI calls use your gh login (")) {
      // the app's token was refused: a fresh one once, then the login for good
      if (retried) env.AK_FORGE_APP_TOKEN = "-";
      else await app();
      retried = true;
    }
    if (r.status === 0 || !/rate limit/i.test(r.stderr)) return r;
    let reset = 0;
    try {
      reset = Number((JSON.parse(forge("rate").stdout) as { reset?: unknown }).reset) || 0;
    } catch {
      // no reset read: the 60 s floor below
    }
    const s = Math.max(60, reset - Math.floor(Date.now() / 1000) + 5);
    say(`rate limit: waiting until ${new Date(Date.now() + s * 1000).toISOString()} (${s} s)`);
    pause(s);
  }
}

const branch = g("symbolic-ref", "-q", "--short", "HEAD").stdout.trim() || stop("refused: not on a branch", 5);
if (runBin(path.join(here, "ak-git-sync"), ["--is-protected", branch]).status !== 1) stop(`refused: ${branch} is protected; run ak-branch-ci on a work branch`, 5);
if (g("status", "--porcelain").stdout.trim()) stop("refused: uncommitted changes; commit them first (CI runs only what is pushed)", 5);

const [kind, host = "", repoPath = "-"] = forge("which").stdout.trim().split(/\s+/);
const cli = kind === "gitlab" ? "glab" : "gh";
const auth = forge("auth");
if (auth.status === 3) stop(`${cli} not found; ak-doctor requirement '${cli} present'`, 4);
if (auth.status === 5) stop(first(auth.stderr), 4);
if (auth.status !== 0) stop(`${cli} is not authenticated; ak-doctor requirement '${cli} present'`, 4);

// the manual trigger, read at HEAD before anything is pushed
let wf = "pipeline";
if (kind === "gitlab") {
  if (g("cat-file", "-e", "HEAD:.gitlab-ci.yml").status !== 0) stop("no-trigger: no .gitlab-ci.yml at HEAD", 3);
} else {
  wf = text(at(akConfig(), "git", "ciWorkflow")) || "ci.yml";
  const y = g("show", `HEAD:.github/workflows/${wf}`);
  if (y.status !== 0) stop(`no-trigger: .github/workflows/${wf} is not at HEAD (git.ciWorkflow names the CI workflow file)`, 3);
  let manual: boolean;
  try {
    manual = triggers(y.stdout).has("workflow_dispatch");
  } catch {
    manual = /\bworkflow_dispatch\b/.test(y.stdout.replace(/#.*$/gm, "")); // shortcut: an `on:` form _ci-expect cannot read; a word match
  }
  if (!manual) stop(`no-trigger: ${wf} has no workflow_dispatch trigger`, 3);
}

const push = g("push", "-q", "-u", "origin", branch);
if (push.status !== 0) stop(`push failed: ${first(push.stderr)}`, 4);
const sha = g("rev-parse", "HEAD").stdout.trim();
// runs(what): the workflow's manual runs on the branch (ak-branch-ci's own kind), newest first; a failed read says
// `<cli> failed: <line>; <what>`.
type Run = { id: string; status: string; url: string | null };
async function runs(what: string): Promise<Run[] | undefined> {
  const r = await api("run", "list", "--branch", branch, ...(kind === "gitlab" ? [] : ["--workflow", wf]), "--manual", "--limit", "20");
  if (r.status === 0) return JSON.parse(r.stdout) as Run[];
  say(`${cli} failed: ${first(r.stderr)}; ${what}`);
  return undefined;
}
// cancelOlder(own): cancels every queued or running manual run of the workflow on the branch older than its own (a lower
// id): they test an older commit. Called after its own run exists, so a wait that sees an older run cancelled finds it.
async function cancelOlder(own: string): Promise<void> {
  for (const x of (await runs("older runs not cancelled")) ?? []) {
    if (x.status === "completed" || Number(x.id) >= Number(own)) continue;
    const c = await api("run", "cancel", x.id);
    say(c.status === 0 ? `cancelled ${x.url ?? x.id}: an older run of ${branch}` : `${cli} failed: ${first(c.stderr)}; ${x.url ?? x.id} not cancelled`);
  }
}
// superseded(run, v): a run that ended cancelled while a newer manual run of the workflow is on the branch: exit 6, not a
// FAIL. None listed yet: one more read an interval later (the list can lag the newer run's start).
async function superseded(run: { id: string }, v: { conclusion: string | null }): Promise<void> {
  if (v.conclusion !== "cancelled") return;
  for (let i = 0; i < 2; i++) {
    if (i) pause(Number(interval));
    const newer = (await runs("not read whether a newer run superseded it"))?.find((x) => Number(x.id) > Number(run.id));
    if (newer) stop(`superseded ${newer.url ?? newer.id}`, 6);
  }
}
// overflow(): the extra dispatch fields: `-f runner=ubuntu-latest` when git.ciHostedOverflow (GitHub) is above 0, no
// self-hosted runner of the origin's organization is online and idle, and fewer than that many runs of the workflow
// run on GitHub-hosted images; else none (the self-hosted pool, where the run queues). A read that fails keeps the pool.
async function overflow(): Promise<string[]> {
  const max = Number(at(akConfig(), "git", "ciHostedOverflow")) || 0;
  if (kind === "gitlab" || max <= 0) return [];
  const read = async (...args: string[]): Promise<Record<string, unknown>[] | undefined> => {
    const r = await api(...args);
    if (r.status === 0) return JSON.parse(r.stdout) as Record<string, unknown>[];
    say(`hosted overflow: ${first(r.stderr)}; the self-hosted pool`);
    return undefined;
  };
  const runners = await read("runners");
  if (!runners || runners.some((r) => r.status === "online" && r.busy === false)) return [];
  const active = await read("run", "active", wf);
  if (!active) return [];
  const hosted = active.filter((r) => r.hosted === true).length;
  if (hosted >= max) {
    say(`self-hosted runners busy and ${hosted}/${max} hosted runs: queued on the self-hosted pool`);
    return [];
  }
  say(`self-hosted runners busy: on a GitHub-hosted runner (${hosted + 1}/${max})`);
  return ["-f", "runner=ubuntu-latest"];
}

// dispatch(extra): starts the run; {id,url}. A hosted dispatch the forge refuses (a workflow without the runner input)
// goes again on the self-hosted pool.
async function dispatch(extra: string[]): Promise<{ id: string; url: string }> {
  let d = await api("workflow", "run", wf, "--ref", branch, ...extra);
  if (d.status !== 0 && extra.length) {
    say(`hosted overflow unavailable: ${first(d.stderr)}`);
    d = await api("workflow", "run", wf, "--ref", branch);
  }
  if (d.status !== 0) stop(`${cli} failed: ${first(d.stderr)}`, 4);
  const r = JSON.parse(d.stdout) as { id: string; url: string };
  say(`started ${r.url} at ${sha}`);
  return r;
}

const start = Date.now();
type Job = { id: number | null; name: string; conclusion: string | null; url: string; started: boolean };
type View = { status: string; conclusion: string | null; url: string | null; headSha: string | null; jobs: Job[] };
// wait(run): reads the run every interval until it ends
async function wait(run: { id: string; url: string }): Promise<View> {
  let v: View | undefined;
  let last = "";
  for (;;) {
    // a failed read (a rate limit, a network blip) is retried until the timeout: the run goes on without us
    const r = await api("run", "view", run.id);
    const line = r.status === 0 ? "" : `${cli} failed: ${first(r.stderr)}; retrying`;
    if (!line) {
      v = JSON.parse(r.stdout) as View;
      if (v.status === "completed") return v;
    }
    const now = line || `${v?.status}: ${run.url}`;
    if (now !== last) say(now);
    last = now;
    const s = Math.floor((Date.now() - start) / 1000);
    if (s >= Number(timeout)) stop(`timeout after ${s} s; run ${run.url} is still ${v?.status ?? "unread"}`, 2);
    pause(Number(interval));
  }
}

// as ak-forge: the app only where no token is set already
if (kind === "github" && !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
  Object.assign(forgeAt, { host, path: repoPath });
  await app();
}
const extra = await overflow();
let started = await dispatch(extra);
await cancelOlder(started.id);
let v = await wait(started);
await superseded(started, v);
// A hosted run whose failed jobs never started: GitHub refused the hosted minutes (the included allowance spent, no paid
// budget); the reason is in the job's annotations. The run goes again on the self-hosted pool.
const unstarted = v.jobs.filter((j) => j.conclusion && j.conclusion !== "success" && j.conclusion !== "skipped" && !j.started);
if (extra.length && v.conclusion !== "success" && unstarted.length) {
  const n = unstarted[0].id == null ? undefined : await api("run", "notes", String(unstarted[0].id));
  const note = n?.status === 0 ? (JSON.parse(n.stdout) as unknown[]).map(String).find(Boolean) : undefined;
  say(`hosted overflow unavailable: ${note ?? "the hosted jobs never started"}`);
  started = await dispatch([]);
  v = await wait(started);
  await superseded(started, v);
}
const url = v.url ?? started.url;
if (v.conclusion === "success") {
  const head = v.headSha || sha;
  say(deleteRemoteHead(branch, head, false));
  stop(`green ${head} ${url}`, 0);
}
const fails = v.jobs.filter((j) => j.conclusion && !["success", "skipped", "neutral"].includes(j.conclusion));
// a failed GitHub job's gates, from its annotations: one call per failed job, only now
const gates = async (j: Job) => {
  const n = kind === "github" && j.id != null ? await api("run", "notes", String(j.id)) : undefined;
  return n?.status === 0 ? failedGates(n.stdout) : "";
};
const lines = await Promise.all(fails.map(async (j) => `FAIL ${j.name} ${j.url}${await gates(j)}`));
stop(lines.length ? lines.join("\n") : `FAIL run ${url} (${v.conclusion})`, 1);

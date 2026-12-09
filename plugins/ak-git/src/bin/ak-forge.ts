// ak-forge: the one entry point for forge calls; skills and bins run it instead of gh or glab.
// Usage: ak-forge which [--offline] | auth | me | project | rate | runners (GitHub)
//   ak-forge pr view [<ref>] | pr list [--head b] [--base b] [--state open|merged|closed|all] [--limit n]
//   ak-forge pr create --base b --head h --title-file f --body-file f [--no-squash] [--draft] | pr ready <ref>
//   ak-forge pr edit <ref> [--title-file f] [--body-file f] [--base b]
//   ak-forge pr checks|comments|checkout <ref> | pr diff <ref> [--name-only]
//   ak-forge pr merge <ref> --sha s --body-file f [--subject-file f] [--delete-branch] | pr rebase <ref> (GitLab)
//   ak-forge run rerun <id> [--failed] | run log <id> | run list --branch b [--workflow wf] [--manual] [--limit n] | run view <id>
//   ak-forge run cancel <id> | run watch <id> (GitHub)
//   ak-forge run active <wf> | run notes <job id> (GitHub)
//   ak-forge workflow run <wf> [--ref b] [-f k=v]... (GitLab: --ref only, a new pipeline on it)
// The forge (backend _forge-github.ts or _forge-gitlab.ts): git.forge, else the origin host (github.com[-*],
// ssh.github.com, gitlab.com[-*]; no origin or no host: github), else gitlab when glab is logged in to that host, else
// github (gh resolves SSH aliases and GHE hosts itself); none only for an invalid git.forge. git.forgeHost replaces the
// host. which prints "<github|gitlab|none> <host> <path or ->" (--offline: no glab probe). GitHub, every verb but
// which and project, unless GH_TOKEN or GITHUB_TOKEN is set: gh runs as the repo's account (git config github.user,
// else the login GitHub's ssh greeting names for an SSH origin, cached 24 h under $TMPDIR, a miss 1 h) through its
// gh auth token --user as GH_TOKEN; an account gh has no token for: one stderr line, the active account. The CI verbs
// (rate, runners, run …, workflow run) run instead as the GitHub App git.ciApp names in .agent-kit/config.local.json
// only ({envFile, keyFile}: APP_ID and INSTALLATION_ID, the app's private key; github.com only): an installation token
// minted in Node for this repository alone (actions: write, metadata: read; runners adds organization_self_hosted_runners:
// read), gh's GH_TOKEN for this process only (AK_FORGE_APP_TOKEN, AK_FORGE_APP_BOT: one ak-branch-ci already minted, "-":
// the login, silently); unreadable files, a refused token, an unread app name for workflow run or a call the app may not
// make (a 404 the login gets too stays a 404): one stderr line `ak-forge: CI calls use your gh login (<reason>)`, then
// the login. rate as the app adds login: the login's {remaining,reset}.
// <ref>: n, #n, https://github.com/<o>/<r>/pull/<n>; GitLab: !n, https://<host>/<path>/-/merge_requests/<n> of this
// project (a trailing /…, ?… or #… is fine). project: the merge settings (GitHub: {path}). pr view without <ref>: the
// current branch's PR. JSON on stdout (pr view, list, create, checks, comments, run list, run view, workflow run), one-line
// errors on stderr. rate: {remaining,reset} of the API limit (GitHub core; reset in epoch seconds; GitLab: nulls, no
// glab call). runners: the origin owner's self-hosted runners [{name,status,busy}]; run active <wf>: its queued and
// in-progress runs [{id,hosted}] (hosted: a job label names a GitHub-hosted image); run notes <job>: the job's
// annotation messages. run list --workflow: that workflow's runs only (GitLab: not read, its pipelines); --manual: only the
// runs workflow run starts (GitHub: event workflow_dispatch; GitLab: source api). run cancel <id>:
// cancels a queued or running run (GitLab: a pipeline). run view <id> (GitLab: a pipeline id): {id,status,conclusion,url,headSha,jobs:[{id,name,conclusion,url,started}]}.
// pr merge: only the head --sha names merges (the one its checks passed on: ak-pr-wait's "green … at <sha>"); another
// head is exit 6 before the merge, and the forge refuses one that moves after (gh --match-head-commit, glab --sha).
// The backend picks the merge method and the default subject (GitHub: squash, "<title> (#<n>)" without
// --subject-file; GitLab: the project's merge method and squash option, "<title> (!<n>)", every MR commit scanned
// for an attribution line when it does not squash); --delete-branch on a head `ak-git-sync --is-protected` does not clear
// (exit 1) is refused (exit 2) before the merge. --delete-branch deletes only the remote branch (GitHub: ak-forge itself,
// after the merge, when the PR is not a fork's, the branch still exists and its tip is the merged sha; GitLab: the
// server, -d); local branches and worktrees are ak-git-sync's (gh's own local cleanup is never asked for).
// pr list: [{number,title,url,state,head,headSha}]. A title, subject or body holding an attribution line (the commit
// gate's rule: "co-authored-by:" or "generated with " after any non-alphanumeric prefix, any case) is refused before
// any gh or glab call.
// Exit: 0 ok, 1 the gh or glab call failed (its first stderr line), 2 refused (attribution line), 3 gh or glab not
//       installed, 4 auth only: not authenticated, 5 no forge (an invalid git.forge, or gitlab without an origin),
//       6 pr merge: the head is not --sha, 64 usage.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, at, onPath, run, runBin, text, tmpDir } from "../lib.ts";
import { clean, cut, die, err, forge, json, out } from "./_forge.ts";

const USAGE = ` Usage: ak-forge which [--offline] | auth | me | project | rate | runners (GitHub)
   ak-forge pr view [<ref>] | pr list [--head b] [--base b] [--state open|merged|closed|all] [--limit n]
   ak-forge pr create --base b --head h --title-file f --body-file f [--no-squash] [--draft] | pr ready <ref>
   ak-forge pr edit <ref> [--title-file f] [--body-file f] [--base b]
   ak-forge pr checks|comments|checkout <ref> | pr diff <ref> [--name-only]
   ak-forge pr merge <ref> --sha s --body-file f [--subject-file f] [--delete-branch] | pr rebase <ref> (GitLab)
   ak-forge run rerun <id> [--failed] | run log <id> | run list --branch b [--workflow wf] [--manual] [--limit n] | run view <id>
   ak-forge run cancel <id> | run watch <id> (GitHub)
   ak-forge run active <wf> | run notes <job id> (GitHub)
   ak-forge workflow run <wf> [--ref b] [-f k=v]... (GitLab: --ref only, a new pipeline on it)`;
const usage = (): never => die(USAGE, 64);

// resolve(probe): the forge, its host and path, bad (an invalid git.forge) and ssh (the SSH origin as ssh arguments).
function resolve(probe: boolean): { name: string; host: string; path: string; bad: string; ssh: string[]; repo: string } {
  const r = run("git", ["remote", "get-url", "origin"]);
  const url = r.status === 0 ? cut(r.stdout) : "";
  let host = "";
  let p = "";
  const m = url.includes("://")
    ? /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/@]*@)?([^/:@]+)(:[0-9]*)?\/(.+)$/.exec(url) // ssh://, https://: userinfo and port dropped
    : /^([^/@:]*@)?([^/:@]+):()(.+)$/.exec(url); // scp-like syntax: git@host:path
  if (m) [host, p] = [m[2], m[4]];
  p = p.replace(/\/$/, "").replace(/\.git$/, "");
  let name = "github";
  let unknown = false;
  if (host === "github.com" || host.startsWith("github.com-") || host === "ssh.github.com") host = "github.com";
  else if (host === "gitlab.com" || host.startsWith("gitlab.com-")) [name, host] = ["gitlab", "gitlab.com"];
  else if (host === "") p = "";
  else unknown = true; // gh resolves the host itself (SSH aliases, GHE), as before; gitlab only per the probe
  const cfg = akConfig();
  const want = text(at(cfg, "git", "forge"));
  let bad = "";
  if (want === "github" || want === "gitlab") name = want;
  else if (want) [name, bad] = ["none", want];
  const fh = text(at(cfg, "git", "forgeHost"));
  host = fh || host || (name === "gitlab" ? "gitlab.com" : "github.com");
  if (unknown && !want && probe && onPath("glab")) {
    const env = { ...process.env, GLAB_NO_PROMPT: "1", GLAB_CHECK_UPDATE: "false" };
    if (run("glab", ["auth", "status", "--hostname", host], { env }).status === 0) name = "gitlab";
  }
  // ssh: the ssh arguments that reach an SSH origin (scp-like or ssh://; host as written, so an alias), else []
  const ssh = m && (!url.includes("://") || /^ssh:\/\//i.test(url)) ? [...((m[3] ?? "").length > 1 ? ["-p", m[3].slice(1)] : []), `${m[1] ?? ""}${m[2]}`] : [];
  // repo: <host>/<path> when the host is known (GitHub's or git.forgeHost), else "" (an SSH alias: gh resolves it)
  return { name, host, path: p || "-", bad, ssh, repo: p && (!unknown || fh) ? `${host}/${p}` : "" };
}

// account(ssh): the repo's gh login and where it came from: git's github.user (an includeIf can set it per folder),
// else for an SSH origin the login in GitHub's ssh greeting, cached 24 h under the temp dir (a miss, stored as `-`, 1 h); none: ["", ""], silently.
function account(ssh: string[]): [string, string] {
  const u = cut(run("git", ["config", "--get", "github.user"]).stdout);
  if (u) return [u, "github.user"];
  const target = ssh.at(-1);
  if (!target) return ["", ""];
  const from = `ssh ${target.replace(/^.*@/, "")}`;
  const cache = path.join(tmpDir(), `ak-forge-ssh-${process.getuid?.() ?? 0}-${ssh.join("_").replace(/[^A-Za-z0-9._-]/g, "_")}`);
  const LOGIN = /^[A-Za-z0-9-]+$/;
  try {
    const hit = fs.readFileSync(cache, "utf8").trim();
    const age = Date.now() - fs.statSync(cache).mtimeMs;
    if (hit === "-") {
      if (age < 36e5) return ["", from]; // a remembered miss
    } else if (age < 864e5 && LOGIN.test(hit)) return [hit, from];
  } catch {
    // no cache yet
  }
  const r = run("ssh", ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", ...ssh], { timeoutMs: 10000 }); // GitHub exits 1
  const login = /Hi ([A-Za-z0-9-]+)! You've successfully authenticated/.exec(`${r.stderr}${r.stdout}`)?.[1] ?? "";
  try {
    fs.writeFileSync(cache, `${login || "-"}\n`); // a miss is kept too, so a dead host costs one lookup an hour
  } catch {
    // best effort: the next run asks ssh again
  }
  return [login, from];
}

const argv = process.argv.slice(2);
if (argv.length < 1) usage();
if (argv[0] === "which") {
  const rest = argv.slice(1).join(" ");
  if (rest !== "" && rest !== "--offline") usage();
  const f = resolve(rest === "");
  out(`${f.name} ${f.host} ${f.path}\n`);
  process.exit(0);
}
const f = resolve(true);
if (f.bad) die(`ak-forge: git.forge is "${f.bad}"; set github or gitlab in .agent-kit/config.json`, 5);
Object.assign(forge, { host: f.host, path: f.path });
const be = f.name === "gitlab" ? await import("./_forge-gitlab.ts") : await import("./_forge-github.ts");
if (!onPath(be.cli)) die(`ak-forge: ${be.cli} not found; ak-doctor requirement '${be.cli} present'`, 3);
if (f.name === "gitlab" && f.path === "-") die("ak-forge: no origin remote; cannot name the GitLab project", 5);
// GitHub: GH_REPO is gh's -R for every call (gh api too, which has no -R; pr view without a ref still reads the branch),
// only when origin is the only remote: beside another (a fork's upstream) gh's own choice stands (set-default, else upstream
// first), unless AK_FORGE_ORIGIN=1 (ak-branch-ci: CI on the repository it pushed to).
if (f.name === "github" && f.repo && (process.env.AK_FORGE_ORIGIN === "1" || cut(run("git", ["remote"]).stdout) === "origin")) process.env.GH_REPO = f.repo;
// GitHub: gh runs as the repo's account unless a token is already set (project on GitHub makes no gh call); a CI verb
// as the git.ciApp GitHub App when one is configured (_forge-app.ts).
if (f.name === "github" && argv[0] !== "project" && !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
  const [login, from] = account(f.ssh);
  const t = login ? run("gh", ["auth", "token", "--user", login]) : undefined;
  const tok = t?.status === 0 ? t.stdout.trim() : "";
  if (tok) process.env.GH_TOKEN = tok; // every later gh call inherits it
  else if (login) err(`ak-forge: gh account "${login}" (from ${from}) is not logged in to gh (gh auth login); using the active account\n`); // sync: a later exit loses nothing
  const key = ["pr", "run", "workflow"].includes(argv[0]) ? `${argv[0]} ${argv[1]}` : argv[0];
  if (/^(rate|runners|run (rerun|log|list|view|cancel|watch|active|notes)|workflow run)$/.test(key)) await (await import("./_forge-app.ts")).useApp(key === "workflow run", key === "runners");
}

// opts(val, bare, args): the flags with a value and the bare flags given (o), and the other arguments (pos).
const o: Record<string, string> = {};
const pos: string[] = [];
function opts(val: string[], bare: string[], args: string[]): void {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a && val.includes(a)) {
      if (!args[i + 1]) usage();
      o[a] = args[++i];
    } else if (a && bare.includes(a)) o[a] = "1";
    else if (a.startsWith("-")) usage();
    else pos.push(a);
  }
}
const count = (k: number): void => void (pos.length === k || usage()); // exactly that many positional arguments
// ref(r): the PR number (n, #n here; the backend's forgeRef the URL forms).
const ref = (r: string): string => /^#?([0-9]+)$/.exec(r)?.[1] ?? be.forgeRef(r) ?? usage();
// file(p): a readable file's text ($(cat)), else usage.
function file(p: string | undefined): string {
  try {
    if (!p || !fs.statSync(p).isFile()) return usage();
    return cut(fs.readFileSync(p, "utf8"));
  } catch {
    return usage();
  }
}
const num = (v: string | undefined): void => void (/^[0-9]+$/.test(v ?? "") || usage());

let verb = argv[0];
let args = argv.slice(1);
if (verb === "pr" || verb === "run" || verb === "workflow") {
  if (args.length < 1) usage();
  verb = `${verb} ${args[0]}`;
  args = args.slice(1);
} else if (!["auth", "me", "project", "rate", "runners"].includes(verb)) usage();

switch (verb) {
  case "auth":
  case "me":
  case "project":
  case "rate":
  case "runners":
    if (args.length) usage();
    if (verb === "me") be.forgeMe();
    else if (verb === "runners") be.forgeRunners();
    else if (verb === "rate") be.forgeRate();
    else if (verb === "project") be.forgeProject();
    else if (!be.forgeAuth()) die(`ak-forge: ${be.cli} is not authenticated; run ${be.login()}`, 4);
    break;
  case "pr view":
    opts([], [], args);
    if (pos.length > 1) usage();
    json(be.forgePrView(args.length ? ref(pos[0] ?? "") : ""));
    break;
  case "pr list": {
    opts(["--head", "--base", "--state", "--limit"], [], args);
    count(0);
    if (!/^(open|merged|closed|all)$/.test(o["--state"] ?? "open")) usage();
    if (o["--limit"]) num(o["--limit"]);
    be.forgePrList(o["--head"] ?? "", o["--base"] ?? "", o["--state"] ?? "", o["--limit"] ?? "");
    break;
  }
  case "pr create": {
    opts(["--base", "--head", "--title-file", "--body-file"], ["--no-squash", "--draft"], args);
    count(0);
    if (!o["--base"] || !o["--head"]) usage();
    const title = file(o["--title-file"]);
    const body = file(o["--body-file"]);
    if (!title) usage();
    clean(title);
    clean(body);
    be.forgePrCreate(o["--base"], o["--head"], title, o["--body-file"], !!o["--no-squash"], !!o["--draft"]);
    break;
  }
  case "pr edit": {
    opts(["--title-file", "--body-file", "--base"], [], args);
    count(1);
    const n = ref(pos[0]);
    let title = "";
    if (o["--title-file"]) {
      title = file(o["--title-file"]);
      if (!title) usage();
      clean(title);
    }
    if (o["--body-file"]) {
      const body = file(o["--body-file"]);
      if (!body) usage(); // an empty body would wipe the PR description
      clean(body);
    }
    if (!title && !o["--body-file"] && !o["--base"]) usage();
    be.forgePrEdit(n, title, o["--base"] ?? "", o["--body-file"] ?? "");
    break;
  }
  case "pr checks":
  case "pr comments":
  case "pr checkout":
  case "pr ready":
  case "pr rebase": {
    opts([], [], args);
    count(1);
    const n = ref(pos[0]);
    ({ "pr checks": be.forgePrChecks, "pr comments": be.forgePrComments, "pr checkout": be.forgePrCheckout, "pr ready": be.forgePrReady, "pr rebase": be.forgePrRebase })[verb](n);
    break;
  }
  case "pr diff":
    opts([], ["--name-only"], args);
    count(1);
    be.forgePrDiff(ref(pos[0]), !!o["--name-only"]);
    break;
  case "pr merge": {
    opts(["--body-file", "--subject-file", "--sha"], ["--delete-branch"], args);
    count(1);
    const n = ref(pos[0]);
    const sha = o["--sha"] ?? "";
    if (!/^[0-9a-f]{7,64}$/.test(sha)) usage();
    clean(file(o["--body-file"]));
    let subject = "";
    if (o["--subject-file"]) {
      subject = file(o["--subject-file"]);
      if (!subject) usage();
      clean(subject);
    }
    const view = be.forgePrView(n);
    const head = text(view.headSha); // only the sha the caller saw green merges (the forge checks it too)
    if (head !== sha) die(`ak-forge: head moved: PR ${n} is at ${head || "an unknown sha"}, not ${sha}; wait for its checks again`, 6);
    if (o["--delete-branch"]) {
      // never a protected head; ak-git-sync exit 1 is the only "not protected"
      const h = text(view.head);
      const sync = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/ak-git-sync");
      if (runBin(sync, ["--is-protected", h]).status !== 1) die(`ak-forge: refused, --delete-branch on protected branch ${h}; merge without it`, 2);
    }
    await be.forgePrMerge(n, subject, o["--body-file"], !!o["--delete-branch"], sha, view);
    break;
  }
  case "run rerun":
    opts([], ["--failed"], args);
    count(1);
    num(pos[0]);
    be.forgeRunRerun(pos[0], !!o["--failed"]);
    break;
  case "run log":
    opts([], [], args);
    count(1);
    num(pos[0]);
    be.forgeRunLog(pos[0]);
    break;
  case "run list":
    opts(["--branch", "--workflow", "--limit"], ["--manual"], args);
    count(0);
    if (!o["--branch"]) usage();
    num(o["--limit"] ?? "20");
    be.forgeRunList(o["--branch"], o["--limit"] ?? "20", o["--workflow"] ?? "", !!o["--manual"]);
    break;
  case "run cancel":
    opts([], [], args);
    count(1);
    num(pos[0]);
    be.forgeRunCancel(pos[0]);
    break;
  case "run view":
    opts([], [], args);
    count(1);
    num(pos[0]);
    be.forgeRunView(pos[0]);
    break;
  case "run active":
    opts([], [], args);
    count(1);
    be.forgeRunActive(pos[0]);
    break;
  case "run notes":
    opts([], [], args);
    count(1);
    num(pos[0]);
    be.forgeRunNotes(pos[0]);
    break;
  case "run watch":
    opts([], [], args);
    count(1);
    num(pos[0]);
    be.forgeRunWatch(pos[0]);
    break;
  case "workflow run": {
    // -f repeats, so not through opts
    const fields: string[] = [];
    let ref = "";
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--ref" && /^[A-Za-z0-9._/-]+$/.test(args[i + 1] ?? "")) ref = args[++i];
      else if (args[i] !== "-f") pos.push(args[i]);
      else if (/^[A-Za-z0-9_.-]+=/.test(args[i + 1] ?? "")) fields.push(args[++i]);
      else usage();
    }
    count(1);
    if (!pos[0] || pos[0].startsWith("-")) usage();
    be.forgeWorkflowRun(pos[0], fields, ref);
    break;
  }
  default:
    usage();
}

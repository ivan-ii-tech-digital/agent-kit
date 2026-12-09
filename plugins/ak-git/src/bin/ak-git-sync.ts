// Land origin/<default> in the primary checkout and the current worktree, then drop local branches
// and idle worktrees whose work is already in it.
// Usage: ak-git-sync [--dry-run | --print-config | --is-protected <branch> | --remove <path> [--branch <b>] [--landed <sha>]]
// --print-config prints the resolved config as key=value lines for the ak-git skills and exits (no fetch); its last line,
// pr_ci=yes|no, says whether CI runs on a PR into the default branch (prCi below).
// A sync ends with `warning:` lines (plugins changed: run /reload-plugins; a squashed promotion), exit code unchanged.
// --is-protected exits 0 when <branch> is the default, the production branch, release/* or matches a git.branches.protected
// entry or glob (never deleted: ak-forge pr merge --delete-branch asks it), 1 when not, 2 on a usage error or outside a
// repository (no fetch).
// --remove <path> [--branch <b>] removes one other worktree of this repository (never the primary or the current one, never
// forced) and then <b> when it is that worktree's own branch, through the sync's checks (a live process, ignored files,
// commits no other branch or remote-tracking ref holds keep both; a protected branch only stays) and its removal
// pre-check, and its unused start branch worktree-<folder> when landed; exit 1 when anything is kept. --landed <sha>:
// the caller saw the PR merged as <sha> (a squash leaves the worktree's commits in no ref); after a fetch that must
// succeed (--prune), a refs/remotes/origin/ ref must hold <sha> and merging the worktree into it change nothing;
// otherwise the worktree is kept with the reason.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, at, branchMatch, cwds, run as spawn, text } from "../lib.ts";
import { workflowRuns } from "./_ci-expect.ts";
import { type Ctx, fresh, gitDefaults, halfRemoved, isProtected, landed, RELEASE_GLOB, removeBlocked, startBranch, unlandedWhy, wtVerdict } from "./_git-common.ts";

const say = (s: string) => process.stdout.write(`${s}\n`);
const out = (args: string[]) => spawn("git", args).stdout.replace(/\n+$/, "");
// git with the terminal's stdout and stderr, as the bash script ran it; true on exit 0
const pass = (args: string[], quiet = false) =>
  spawnSync("git", args, { stdio: ["ignore", "inherit", quiet ? "ignore" : "inherit"] }).status === 0;

const a = process.argv.slice(2);
const dry = a[0] === "--dry-run";
const pc = a[0] === "--print-config";
const ip = a[0] === "--is-protected" ? (a[1] ?? "") : "";
if (a[0] === "--is-protected" && !ip) {
  process.stderr.write("usage: ak-git-sync --is-protected <branch>\n");
  process.exit(2);
}
const top = spawn("git", ["rev-parse", "--show-toplevel"]);
process.stderr.write(top.stderr);
if (top.status !== 0) process.exit(ip ? 2 : 1); // --is-protected: unknown is never "not protected"
const here = top.stdout.replace(/\n+$/, "");
const primary = /^worktree (.*)$/m.exec(out(["worktree", "list", "--porcelain"]))?.[1] ?? "";
const cfg = akConfig(here);
const pb = at(cfg, "git", "branches", "protected");
const c: Ctx = { primary, protected: Array.isArray(pb) ? pb.map(text) : [], ...gitDefaults(here, primary), dry };
if (ip) process.exit(isProtected(ip, c) ? 0 : 1);
if (pc) {
  const ci = at(cfg, "release", "requirePassingChecks") === false ? "false" : "true";
  say(
    [`default=${c.def}`, `production=${c.prod}`, `protected=${c.protected.join(" ")}`, `worktrees_root=${c.wtRoot}`,
      `code_health=${text(at(cfg, "git", "codeHealthWorkflow"))}`, `require_clean_ci=${ci}`, `primary=${primary}`,
      `pr_ci=${prCi() ? "yes" : "no"}`].join("\n"),
  );
  process.exit(0);
}
// prCi(): CI runs on a PR into the default branch, read at HEAD: the git.ciWorkflow file (default ci.yml) has a push,
// pull_request or pull_request_target event whose branch and path filters let such a PR through (_ci-expect's
// workflowRuns; the head a work branch, its files unknown, so a paths filter reads no), or a .gitlab-ci.yml exists
// (commit-pr then leaves the full gate set to the PR's CI). An `on:` form workflowRuns cannot read: no (the full local run).
function prCi(): boolean {
  if (spawn("git", ["-C", here, "cat-file", "-e", "HEAD:.gitlab-ci.yml"]).status === 0) return true;
  const y = spawn("git", ["-C", here, "show", `HEAD:.github/workflows/${text(at(cfg, "git", "ciWorkflow")) || "ci.yml"}`]);
  return y.status === 0 && workflowRuns(y.stdout, { base: c.def, head: "ak-work-branch", files: [] }) === true;
}
const didLines: string[] = [];
const keptLines: string[] = [];
const did = (s: string) => didLines.push(s);
const kept = (s: string) => keptLines.push(s);
// run: a git change, or under --dry-run the line naming it
const run = (args: string[], quiet = false) => (dry ? (say(`  would: git ${args.join(" ")}`), true) : pass(args, quiet));
const warnLines: string[] = [];
const cfgLeft: string[] = [];
// delBranch(b): git branch -D; a branch.<b> section left in .git/config (the sandbox keeps that file) is collected
const delBranch = (b: string) => {
  if (!run(["branch", "-D", "--quiet", b])) return false;
  if (!dry && out(["config", "--get-regexp", "^branch\\."]).split("\n").some((l) => l.startsWith(`branch.${b}.`))) cfgLeft.push(b);
  return true;
};

// The report: done and kept lines, then warnings, then the sandbox's settings line once.
function report(): void {
  say("done:");
  for (const l of didLines) say(`  ${l}`);
  say("kept:");
  if (keptLines.length) for (const l of keptLines) say(`  ${l}`);
  else say("  nothing");
  if (cfgLeft.length) {
    warnLines.push(`the sandbox kept .git/config sections of deleted branches ${cfgLeft.join(" ")}; clear them outside the ` +
      "sandbox with git config --remove-section branch.<name>");
  }
  for (const l of warnLines) say(`warning: ${l}`);
  if (keptLines.some((l) => l.endsWith(": sandbox blocked removal"))) {
    // git removes both the folder and its admin folder under <common dir>/worktrees
    const admins = path.join(out(["rev-parse", "--path-format=absolute", "--git-common-dir"]), "worktrees");
    say(`settings: allow it with {"sandbox": {"filesystem": {"allowWrite": [${JSON.stringify(c.wtRoot)}, ${JSON.stringify(admins)}]}}} in your Claude ` +
      "Code settings, or run /sync in the primary checkout");
  }
}

// keptWhy(w, br, v): the kept line for a wtVerdict that is not "remove"
function keptWhy(w: string, br: string, v: string): string {
  const kind = v.split("\t")[0];
  const why = v.slice(v.indexOf("\t") + 1);
  const msg: Record<string, string> = {
    protected: `worktree ${w}: on protected branch ${br}`,
    locked: `worktree ${w} (${br || "detached"}): locked (a running agent or git worktree lock holds it)`,
    held: `worktree ${w} (${br}): a process is running inside it`,
    dirty: `worktree ${w} (${br}): dirty: ${why}`,
    detached: `worktree ${w}: detached with commits not in ${c.def}`,
    unlanded: `worktree ${w} (${br}): ${why}`,
    recent: `worktree ${w} (${br || "detached"}): recently active (a file changed in the last 30 minutes)`,
    fresh: `worktree ${w} (${br}): fresh, no commits yet`,
    ignored: `worktree ${w} (${br}): holds ignored files that removing it would delete: ${why}`,
    unchecked: `worktree ${w} (${br || "detached"}): this OS cannot show whether a process uses it`,
  };
  return msg[kind];
}

if (a[0] === "--remove") {
  const p = a[1];
  const opt: Record<string, string> = {};
  for (let i = 2; i < a.length; i += 2) {
    if (!["--branch", "--landed"].includes(a[i]) || !a[i + 1] || a[i] in opt) opt.bad = "1";
    else opt[a[i]] = a[i + 1];
  }
  const b = opt["--branch"];
  const sha = opt["--landed"];
  if (!p || opt.bad || (sha !== undefined && !/^[0-9a-f]{7,64}$/.test(sha))) {
    process.stderr.write("usage: ak-git-sync --remove <path> [--branch <b>] [--landed <sha>]\n");
    process.exit(2);
  }
  // the model supplies the path: only a listed worktree that is neither the primary nor this one
  const real = (x: string) => {
    try {
      return fs.realpathSync(x);
    } catch {
      return path.resolve(x);
    }
  };
  const w = out(["worktree", "list", "--porcelain"]).split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9))
    .find((x) => real(x) === real(p));
  const no = !w ? "not a worktree of this repository" : w === primary ? "the primary checkout" : real(w) === real(here) ? "the current worktree" : "";
  if (!w || no) kept(`${p}: ${no}, not removed`);
  else {
    const br = out(["-C", w, "branch", "--show-current"]);
    c.cwds = cwds();
    c.unknown = c.cwds === undefined;
    // --landed, checked: a fresh fetch shows the merge on origin, and it holds every change of the worktree's HEAD
    let own: boolean | "landed" = true;
    let unchecked = "";
    if (sha) {
      if (!pass(["fetch", "--prune", "--quiet", "origin"], true)) unchecked = `git fetch origin failed, so --landed ${sha} is unchecked`;
      else if (out(["for-each-ref", "--contains", sha, "--format=%(refname)", "refs/remotes/origin/"]) === "") {
        unchecked = `--landed ${sha} is not on origin`;
      } else {
        const m = spawn("git", ["merge-tree", "--write-tree", sha, out(["-C", w, "rev-parse", "HEAD"])]);
        if (m.status === 0 && m.stdout.split("\n")[0] === out(["rev-parse", "-q", "--verify", `${sha}^{tree}`])) own = "landed";
      }
    }
    const v = unchecked ? `unchecked\t${unchecked}` : wtVerdict(w, br, c, own);
    const blocked = v === "remove" ? removeBlocked(w) : undefined;
    if (unchecked) kept(`worktree ${w} (${br || "detached"}): ${unchecked}`);
    else if (v !== "remove") kept(keptWhy(w, br, v));
    else if (blocked) kept(`worktree ${w} (${br || "detached"}): ${blocked}`);
    else if (!pass(["worktree", "remove", w])) kept(halfRemoved(w) ?? `worktree ${w}: git refused to remove it`);
    else {
      did(`removed worktree ${w}`);
      // its unused start branch goes with it when landed, as the sync's branch loop would delete it
      const sb = startBranch(w, br, c);
      if (sb?.keep) kept(`branch ${sb.name}: ${sb.keep}`);
      else if (sb) {
        if (delBranch(sb.name)) did(`deleted start branch ${sb.name}`);
        else kept(`branch ${sb.name}: git refused to delete it`);
      }
    }
    // the branch goes only with its own worktree, which the checks above found landed (or held by another ref)
    if (!b || !didLines.includes(`removed worktree ${w}`)) {
      if (b) kept(`branch ${b}: kept with its worktree`);
    } else if (b !== br) kept(`branch ${b}: not the branch of ${w}, not deleted`);
    else if (isProtected(b, c)) kept(`branch ${b}: protected, not deleted`);
    else if (delBranch(b)) did(`deleted branch ${b}`);
    else kept(`branch ${b}: git refused to delete it`);
  }
  report();
  process.exit(keptLines.length ? 1 : 0);
}

// gitBlocked(): why git cannot write its own folder or object store (the sandbox, a permission), else undefined; a
// failed fetch or merge names it instead of a credential or conflict cause.
function gitBlocked(): string | undefined {
  const common = out(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  for (const d of [common, path.join(common, "objects")]) {
    try {
      fs.rmdirSync(fs.mkdtempSync(path.join(d, ".ak-probe-")));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EROFS" || code === "EPERM") return `the sandbox blocks writes to ${d}: run /sync in the primary checkout`;
      if (code === "EACCES") return `no write permission in ${d}`;
    }
  }
  return undefined;
}

if (!pass(["fetch", "origin", "--prune", "--quiet"])) {
  const why = gitBlocked();
  say(`git fetch origin failed (${why ?? "credential prompts are off: load the SSH key into the agent, or run gh auth setup-git"})`);
  process.exit(1);
}
if (spawn("git", ["rev-parse", "-q", "--verify", c.up]).status !== 0) {
  say(`${c.up} not found (set git.branches.development in .agent-kit/config.json to a branch that exists on origin)`);
  process.exit(1);
}
if (!dry) pass(["worktree", "prune"]);

function installIfNeeded(d: string, before: string): void {
  const has = (f: string) => fs.existsSync(path.join(d, f));
  const cmd = has("pnpm-lock.yaml") ? "pnpm install --frozen-lockfile --silent"
    : has("package-lock.json") ? "npm ci --silent"
    : has("yarn.lock") ? "yarn install --frozen-lockfile --silent"
    : "";
  if (!cmd) return;
  const changed = out(["-C", d, "diff", "--name-only", before, "HEAD"]).split("\n");
  if (!changed.some((f) => /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(f))) return;
  const [bin, ...args] = cmd.split(" ");
  const r = spawnSync(bin, args, { cwd: d, env: { ...process.env, CI: "true" }, stdio: "inherit" });
  if (r.status === 0) did(`${d}: dependencies reinstalled (lockfile changed)`);
  else kept(`${d}: '${cmd}' failed, run it by hand`);
}

function mergeDefault(d: string): boolean {
  if (run(["-C", d, "merge", "--quiet", "--no-edit", c.up])) return true;
  pass(["-C", d, "merge", "--abort"], true);
  const why = gitBlocked();
  kept(why ? `${d}: could not merge ${c.up} (${why}), aborted` : `${d}: conflict merging ${c.up}, aborted and tree restored`);
  return false;
}

function land(d: string, label: string): void {
  const br = out(["-C", d, "branch", "--show-current"]);
  const before = out(["-C", d, "rev-parse", "HEAD"]);
  if (!br) return void kept(`${label}: detached HEAD, not touched`);
  if (br !== c.def && isProtected(br, c)) return void kept(`${label}: on protected branch ${br}, not touched`);
  // ff-only on the default branch is safe on a dirty tree: git refuses if a dirty file would change.
  const st = spawn("git", ["-C", d, "status", "--short"]).stdout;
  if (br !== c.def && st) return void kept(`${label} (${br}): dirty, not updated: ${st.replace(/\n/g, " ")}`);
  if (br === c.def) {
    // From a linked worktree the sandbox may refuse writes to the primary: name it and try nothing.
    const blocked = d !== here && !dry ? removeBlocked(path.join(d, ".git")) : undefined;
    if (blocked) {
      const why = blocked.startsWith("sandbox") ? "the sandbox blocks writes outside this worktree" : blocked;
      return void kept(`${label}: not updated (${why}): run /sync in the primary checkout`);
    }
    if (!run(["-C", d, "merge", "--ff-only", "--quiet", c.up], true)) {
      return void kept(`${label}: could not fast-forward ${c.def} (diverged, or uncommitted files overlap the incoming changes)`);
    }
  } else if (br.startsWith("worktree-")) {
    if (!mergeDefault(d)) return;
  } else if (landed(br, c) && !fresh(br, c)) {
    const host = `worktree-${path.basename(d)}`;
    if (spawn("git", ["rev-parse", "-q", "--verify", host]).status === 0) {
      if (run(["-C", d, "checkout", "--quiet", host]) && mergeDefault(d) && delBranch(br)) {
        did(`${label}: merged branch ${br} deleted, back on ${host}`);
      }
    } else if (run(["-C", d, "checkout", "--quiet", "--detach", c.up]) && delBranch(br)) {
      // No host branch to return to (session worktrees are born detached); the default itself is
      // checked out in the primary, so detach here, then the merged branch can be deleted.
      did(`${label}: merged branch ${br} deleted, detached at ${c.up}`);
    }
  } else if (!mergeDefault(d)) return;
  const after = out(["-C", d, "rev-parse", "HEAD"]);
  const cur = out(["-C", d, "branch", "--show-current"]) || "detached";
  if (before === after) did(`${label} (${cur}): already at ${after.slice(0, 8)}`);
  else {
    did(`${label} (${cur}): ${before.slice(0, 8)} -> ${after.slice(0, 8)}`);
    installIfNeeded(d, before);
    // the owner's marketplace loads plugins in place from the primary: a session keeps the old hook paths until a reload
    const plug = /^(plugins\/[^/]+\/(hooks|\.claude-plugin)\/|\.claude-plugin\/marketplace\.json$)/m;
    if (d === primary && plug.test(out(["-C", d, "diff", "--name-only", before, after]))) {
      warnLines.push("plugins changed: run /reload-plugins");
    }
  }
}

const onPrimary = out(["-C", primary, "branch", "--show-current"]);
if (onPrimary === c.def) land(primary, "primary");
else kept(`primary: on ${onPrimary}, not touched`);
if (here !== primary) land(here, "this worktree");

// [pid, cwd] of every process; unknown when the process list can't be read, so no worktree is removed.
c.cwds = cwds();
c.unknown = c.cwds === undefined;
const list = () => out(["worktree", "list", "--porcelain"]).split("\n");
for (const w of list().filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9))) {
  if (w === primary || w === here) continue;
  if (!w.startsWith(`${c.wtRoot}/`)) {
    kept(`worktree ${w}: outside ${c.wtRoot}, not touched`);
    continue;
  }
  const br = out(["-C", w, "branch", "--show-current"]);
  const v = wtVerdict(w, br, c);
  if (v !== "remove") {
    kept(keptWhy(w, br, v));
    continue;
  }
  const blocked = dry ? undefined : removeBlocked(w);
  if (blocked) {
    kept(`worktree ${w} (${br || "detached"}): ${blocked}`);
    continue;
  }
  if (!run(["worktree", "remove", w])) {
    kept(halfRemoved(w) ?? `worktree ${w}: git refused to remove it`);
    continue;
  }
  if (br) delBranch(br);
  did(`removed idle worktree ${w}${br ? ` and branch ${br}` : ""}`);
}

const checkedOut = list().filter((l) => l.startsWith("branch ")).map((l) => l.slice(7).replace("refs/heads/", ""));
for (const b of out(["for-each-ref", "--format=%(refname:short)", "refs/heads"]).split(/\s+/).filter(Boolean)) {
  if (branchMatch(b, [RELEASE_GLOB])) {
    kept(`branch ${b}: release branches are kept`);
    continue;
  }
  if (isProtected(b, c) || checkedOut.includes(b)) continue;
  if (!landed(b, c)) kept(`branch ${b}: ${unlandedWhy(b, c)}`);
  else if (fresh(b, c)) kept(`branch ${b}: fresh, no commits yet`);
  else if (delBranch(b)) did(`deleted branch ${b}`);
}

// A squashed promotion: origin/<prod> is not in the development branch, and its tree equals a development commit it
// does not contain (a merge-commit promotion contains that commit; the -s ours fix puts production into development).
// Only with git.branches.production set: c.prod falls back to main, and a missing key does nothing.
const prodRef = `origin/${c.prod}`;
if (text(at(cfg, "git", "branches", "production")) && c.prod !== c.def &&
  spawn("git", ["rev-parse", "-q", "--verify", prodRef]).status === 0) {
  const mb = out(["merge-base", prodRef, c.up]);
  const tree = out(["rev-parse", `${prodRef}^{tree}`]);
  // shortcut: only the last 500 development commits are compared, enough for a promotion not yet healed; a later
  // commit and its revert on development can recreate the promoted tree and warn falsely (needs an ancestry check)
  const trees = mb && mb !== out(["rev-parse", prodRef]) ? out(["log", "-n", "500", "--format=%T", `${mb}..${c.up}`]) : "";
  if (trees.split("\n").includes(tree)) {
    warnLines.push(`${prodRef} holds a squashed promotion of ${c.def}: merge it into ${c.def} with ` +
      `'git merge -s ours ${prodRef}' through a PR, and merge that PR with a merge commit, not /merge-pr (it squashes, ` +
      `which drops the second parent): on the owner's go, gh pr merge <n> --merge --match-head-commit <sha> ` +
      `--subject "<title> (#<n>)" --body "<body>"; promote with a merge commit too, never a squash`);
  }
}

say(`${c.up}: ${out(["rev-parse", "--short", c.up])} ${out(["log", "-1", "--format=%s", c.up])}`);
if (dry) say("(dry run: nothing changed but git fetch --prune; 'would:' lines above are the planned actions)");
report();

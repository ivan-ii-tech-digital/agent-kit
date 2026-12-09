// Imported by ak-git-sync and ak-cleanup-worktrees: config, default branch, landed and
// removal tests; ak-pr-wait and ak-forge's GitHub merge use deleteRemoteHead. git runs in process.cwd() (the primary
// checkout) unless a function names a dir. The caller's globals of the bash file are the Ctx fields.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, alive, at, branches, branchMatch, procSource, run, runBin, text, unattendedGit } from "../lib.ts";

unattendedGit(); // git and gh run unattended here (hooks, skills): fail instead of waiting on a credential prompt

export interface Ctx {
  primary: string; // the primary checkout
  def: string; // the default (development) branch
  up: string; // origin/<def>
  prod: string; // git.branches.production, else main
  wtRoot: string; // worktrees.root, absolute
  protected: string[]; // git.branches.protected entries
  dry?: boolean; // --dry-run: change nothing
  offline?: boolean; // no forge calls
  cwds?: [string, string][]; // [pid, cwd] of running processes (lib cwds())
  unknown?: boolean; // this OS cannot list processes: nothing is removed
}

const g = (args: string[], cwd?: string) => run("git", args, { cwd });
const out = (args: string[], cwd?: string) => g(args, cwd).stdout.replace(/\n+$/, "");
const ok = (args: string[], cwd?: string) => g(args, cwd).status === 0;

// gitDefaults(dir, primary): def, up, prod and wtRoot; a relative worktrees.root resolves under primary.
export function gitDefaults(dir: string, primary: string): Pick<Ctx, "def" | "up" | "prod" | "wtRoot"> {
  const cfg = akConfig(dir);
  const b = branches(cfg, dir);
  const def = b.development;
  const prod = b.production;
  // "./wt/" names the same folder as "wt": git lists worktree paths without either, and they are matched by prefix
  let wtRoot = (text(at(cfg, "worktrees", "root")) || ".claude/worktrees").replace(/^(\.\/)+|\/+$/g, "");
  if (!path.isAbsolute(wtRoot)) wtRoot = `${primary}/${wtRoot}`;
  return { def, up: `origin/${def}`, prod, wtRoot };
}

// RELEASE_GLOB: always protected here, config or not; a git.branches.protected entry adds to it.
export const RELEASE_GLOB = "release/*";
// isProtected(b): the default, the production branch, a git.branches.protected entry or glob, or a release/* branch; such a
// branch is never deleted, and the sync and cleanup never remove its worktree; ak-git-sync --remove, called for a worktree
// its caller made, removes the worktree and keeps the branch.
export const isProtected = (b: string, c: Ctx): boolean => branchMatch(b, [RELEASE_GLOB, c.def, c.prod, ...c.protected]);

// prTip(b): the head commit of its latest merged PR; "" when none, offline or the forge call fails.
export function prTip(b: string, c: Ctx): string {
  if (c.offline) return "";
  const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/ak-forge");
  try {
    return text(at(JSON.parse(runBin(forge, ["pr", "list", "--state", "merged", "--head", b]).stdout), 0, "headSha"));
  } catch {
    return "";
  }
}

// landed(b): the default branch contains it, its tree equals a recent default tree, or its remote is gone after a merged
// PR whose head is the tip (squash merges); feat/<slug>-<role> lands when the merged feature PR's tip has it. An
// ancestor with no commits of its own is not landed work: every caller also checks fresh().
export function landed(b: string, c: Ctx): boolean {
  if (ok(["merge-base", "--is-ancestor", b, c.up])) return true;
  // Its tree is the default's tip or a recent one's: squash-merged after the default was merged into it, found offline.
  // shortcut: a branch that only reverts the default's last commits matches too; rare.
  const tree = out(["rev-parse", "-q", "--verify", `${b}^{tree}`]);
  if (tree && out(["log", "-100", "--format=%T", c.up]).split("\n").includes(tree)) return true;
  if (out(["for-each-ref", "--format=%(upstream:track)", `refs/heads/${b}`]) === "[gone]") {
    const tip = prTip(b, c);
    if (tip === out(["rev-parse", b])) return true;
    // The forge rebased it before merging (GitLab ff/rebase_merge): new shas, but merging it into the default changes
    // nothing. A git without merge-tree --write-tree (before 2.38) fails it, so the branch is kept.
    if (tip) {
      const m = g(["merge-tree", "--write-tree", c.up, b]);
      if (m.status === 0 && m.stdout.split("\n")[0] === out(["rev-parse", "-q", "--verify", `${c.up}^{tree}`])) return true;
    }
  }
  let pre = b;
  while (/\/[\s\S]*-/.test(pre)) {
    pre = pre.slice(0, pre.lastIndexOf("-"));
    const tip = prTip(pre, c);
    if (tip && ok(["cat-file", "-e", `${tip}^{commit}`]) && ok(["merge-base", "--is-ancestor", b, tip])) return true;
  }
  return false;
}

// REGEN_DIRS: ignored output a build or install recreates, so worktree removal may drop it. Every other ignored file
// (.env.local, local config, notes) keeps the worktree: git worktree remove deletes it silently.
export const REGEN_DIRS = String.raw`node_modules|\.venv|venv|dist|build|\.next|target|__pycache__|\.turbo|coverage`;

// LOOP_LOCK: the lock Claude Code's scheduler (/loop, scheduled tasks) keeps in a session's folder; it names the holder's pid.
export const LOOP_LOCK = ".claude/scheduled_tasks.lock";

// staleLoopLock(file): its pid ("pid": n in the JSON, or the whole text a number) no longer runs. A lock without a pid,
// or where this OS cannot list processes, is not stale. shortcut: a pid reused since keeps the worktree until that
// process ends; compare the start time if that bites.
export function staleLoopLock(file: string): boolean {
  let s = "";
  try {
    s = fs.readFileSync(file, "utf8");
  } catch {
    return false;
  }
  const m = /"pid"\s*:\s*"?([0-9]+)|^\s*([0-9]+)\s*$/.exec(s);
  const pid = m?.[1] ?? m?.[2];
  return pid !== undefined && procSource() !== "none" && !alive(pid);
}

// ignoredLocal(wt): the first five ignored paths outside REGEN_DIRS, links to the primary copy (cleanup makes them)
// and a stale LOOP_LOCK, each followed by a space; "" = safe to remove.
export function ignoredLocal(wt: string, c: Ctx): string {
  const regen = new RegExp(`(^|/)(${REGEN_DIRS})/`);
  const paths = g(["-C", wt, "status", "--porcelain", "--ignored=matching", "--untracked-files=all"])
    .stdout.split("\n")
    .filter((l) => l.startsWith("!! "))
    .map((l) => l.slice(3))
    .filter((p) => !regen.test(p))
    .filter((p) => p !== LOOP_LOCK || !staleLoopLock(`${wt}/${p}`))
    .filter((p) => {
      try {
        return fs.readlinkSync(`${wt}/${p}`) !== `${c.primary}/${p}`;
      } catch {
        return true;
      }
    });
  return paths
    .slice(0, 5)
    .map((p) => `${p} `)
    .join("");
}

// recent(wt): a file changed in the last 30 minutes (node_modules and .git skipped); a new checkout counts as changed.
export function recent(wt: string): boolean {
  const since = Date.now() - 30 * 60 * 1000;
  const walk = (p: string): boolean => {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch {
      return false;
    }
    if (st.mtimeMs > since) return true;
    if (!st.isDirectory()) return false;
    let names: string[] = [];
    try {
      names = fs.readdirSync(p);
    } catch {
      return false;
    }
    return names.some((n) => n !== "node_modules" && n !== ".git" && walk(path.join(p, n)));
  };
  return walk(wt);
}

// fresh(b): it has no commits of its own: it never moved since it was created (one reflog entry, so a fast-forward-merged
// branch still counts as landed), no merged PR has it as head, and it is still the default tip or was created in the last
// 30 minutes. worktree-* session hosts are left to the live-process check.
// startBranch(w, br, c): the start branch worktree-<folder> of the worktree w just removed, left unused when its session
// switched to br; undefined when there is none or w was still on it, else its name and, when it must stay, why
export function startBranch(w: string, br: string, c: Ctx): { name: string; keep?: string } | undefined {
  const name = `worktree-${path.basename(w)}`;
  if (name === br || !ok(["rev-parse", "-q", "--verify", `refs/heads/${name}`])) return undefined;
  if (isProtected(name, c)) return { name, keep: "protected, not deleted" };
  if (out(["worktree", "list", "--porcelain"]).split("\n").includes(`branch refs/heads/${name}`)) return { name, keep: "checked out in another worktree" };
  if (!landed(name, c)) return { name, keep: unlandedWhy(name, c) };
  return { name };
}

export function fresh(b: string, c: Ctx): boolean {
  if (b.startsWith("worktree-")) return false;
  const log = out(["reflog", "show", "--date=unix", "--format=%gd", `refs/heads/${b}`, "--"]);
  if (log.split("\n").filter((l) => l !== "").length > 1) return false;
  const t = Number(log.slice(log.lastIndexOf("@{") + 2).replace(/\}$/, ""));
  const atTip = out(["rev-parse", "-q", "--verify", `${b}^{commit}`]) === out(["rev-parse", "-q", "--verify", `${c.up}^{commit}`]);
  if (!atTip && !(log.includes("@{") && Number.isInteger(t) && t > Date.now() / 1000 - 1800)) return false;
  return prTip(b, c) === "";
}

// locked(wt): git worktree list marks it locked (Claude Code locks a running agent's). A lock naming "(pid N" whose
// process is gone is stale: released (kept under dry), false. Kept as locked where this OS can't list processes.
export function locked(wt: string, c: Ctx): boolean {
  let p = "";
  let why: string | undefined;
  for (const l of out(["worktree", "list", "--porcelain"]).split("\n")) {
    if (l.startsWith("worktree ")) p = l.slice(9);
    else if (l.startsWith("locked") && p === wt && why === undefined) why = `x${l.slice(6)}`;
  }
  if (why === undefined) return false;
  const m = /\(pid ([0-9]+)/.exec(why);
  if (m && procSource() !== "none" && !alive(m[1]) && (c.dry || ok(["worktree", "unlock", wt]))) return false;
  return true;
}

// unlandedWhy(b): why an unlanded branch is kept, for the reports.
export const unlandedWhy = (b: string, c: Ctx): string =>
  `${out(["rev-list", "--count", `${c.up}..${b}`])} commit(s) not in ${c.def}, last: ${out(["log", "-1", "--format=%s", b])}`;

// wtHolders(wt): pids in c.cwds working inside it that still run.
export const wtHolders = (wt: string, c: Ctx): string[] =>
  (c.cwds ?? []).filter(([, d]) => d === wt || d.startsWith(`${wt}/`)).map(([pid]) => pid).filter((pid) => alive(pid));

// inRef(sha, self): a local branch other than self, or a remote-tracking ref, holds commit sha: deleting self loses nothing.
export const inRef = (sha: string, self = ""): boolean =>
  out(["for-each-ref", "--contains", sha, "--format=%(refname)", "refs/heads", "refs/remotes"]).split("\n")
    .some((r) => r !== "" && r !== `refs/heads/${self}`);

// wtVerdict(wt, br, own): the one removal ladder of ak-git-sync and ak-cleanup-worktrees: "remove", or "<kind>\t<reason>"
// (or "<kind>") for the first rule that keeps it: protected, locked, held (pids), dirty (first five status lines),
// detached (commits not in the default), unlanded, recent, fresh, ignored (paths), unchecked (c.unknown). own: the
// caller made it (ak-git-sync --remove): recent and fresh do not keep it, commits another ref holds count as landed, and
// a protected branch does not keep it (protection guards the branch delete, which the caller decides); "landed": the
// caller checked that its commits are in a merge on origin (ak-git-sync --remove --landed), so it counts as landed.
export function wtVerdict(wt: string, br: string, c: Ctx, own: boolean | "landed" = false): string {
  if (!own && br && isProtected(br, c)) return `protected\t${br}`;
  if (locked(wt, c)) return "locked";
  const held = wtHolders(wt, c).join(" ");
  if (held) return `held\t${held}`;
  const dirty = g(["-C", wt, "status", "--short"]).stdout.split("\n").filter((l) => l !== "").slice(0, 5).join(" ");
  if (dirty) return `dirty\t${dirty}`;
  if (!br) {
    if (!ok(["-C", wt, "merge-base", "--is-ancestor", "HEAD", c.up]) && !(own === "landed" || (own && inRef(out(["-C", wt, "rev-parse", "HEAD"]))))) {
      return "detached";
    }
  } else if (!landed(br, c) && !(own === "landed" || (own && inRef(br, br)))) return `unlanded\t${unlandedWhy(br, c)}`;
  if (!own && recent(wt)) return "recent";
  if (!own && br && fresh(br, c)) return "fresh";
  const ign = ignoredLocal(wt, c).replace(/ $/, "");
  if (ign) return `ignored\t${ign}`;
  if (c.unknown) return "unchecked";
  return "remove";
}

// removeBlocked(w): why removing worktree w would stop half way, else undefined. git deletes the folder and its admin
// folder (<common dir>/worktrees/<name>) one after the other, so each must be writable, and so must the folder holding
// it: probed with one empty folder made and removed again, then the folder itself. EROFS/EPERM is the sandbox, EACCES a
// permission. Any other error lets git try, as before. Never retries and never asks to leave the sandbox.
export function removeBlocked(w: string): string | undefined {
  const admin = out(["-C", w, "rev-parse", "--absolute-git-dir"]);
  let dir = "";
  try {
    for (const t of admin && admin !== w ? [w, admin] : [w]) {
      dir = path.dirname(t);
      fs.rmdirSync(fs.mkdtempSync(path.join(dir, ".ak-probe-")));
      dir = t;
      fs.accessSync(t, fs.constants.W_OK);
    }
    return undefined;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EROFS" || code === "EPERM") return "sandbox blocked removal";
    return code === "EACCES" ? `no write permission in ${dir}` : undefined;
  }
}

// halfRemoved(w): after a failed git worktree remove, the line for a folder left behind with its git entry gone.
export const halfRemoved = (w: string): string | undefined =>
  fs.existsSync(w) && !out(["worktree", "list", "--porcelain"]).split("\n").includes(`worktree ${w}`)
    ? `worktree ${w}: half removed (git entry gone); delete the folder by hand`
    : undefined;

// deleteRemoteHead(head, oid, crossRepo): after a merge, deletes origin's <head> unless it is a fork's, has shell
// characters, is already gone or its tip is no longer the merged sha. "deleted remote branch <head>" or "kept remote
// branch <head>: <why>". Protection is the caller's check; never touches a local branch or worktree.
export function deleteRemoteHead(head: string, oid: string, crossRepo: boolean): string {
  const kept = (why: string) => `kept remote branch ${head}: ${why}`;
  if (!/^[A-Za-z0-9._/-]+$/.test(head)) return kept("the name holds shell characters");
  if (crossRepo) return kept("the PR comes from a fork");
  const ls = g(["ls-remote", "origin", `refs/heads/${head}`]);
  if (ls.status !== 0) return kept(`git ls-remote failed: ${ls.stderr.split("\n")[0]}`);
  const tip = ls.stdout.split(/\s/)[0];
  if (!tip) return kept("already gone");
  if (tip !== oid) return kept(`its tip moved after the merge (${tip.slice(0, 7)})`);
  const p = g(["push", "-q", "origin", "--delete", head]);
  return p.status === 0 ? `deleted remote branch ${head}` : kept(`delete failed: ${p.stderr.split("\n")[0]}`);
}

// failedGates(notes): " (<gate>, …)" from `ak-forge run notes <job>` output: the failed gates a gate runner named in the
// job's annotations (`::error title=<gate>::FAIL <gate>`, one per failed gate; past 10, the 10th `FAIL <g10>, <g11>, …`);
// "" for none or output that does not parse. ak-pr-wait and ak-branch-ci append it to a failed GitHub job's FAIL line.
export function failedGates(notes: string): string {
  try {
    const g = (JSON.parse(notes) as unknown[]).flatMap((m) => /^FAIL ([^\s,]+(?:, [^\s,]+)*)/.exec(String(m))?.[1].split(", ") ?? []);
    return g.length ? ` (${[...new Set(g)].join(", ")})` : "";
  } catch {
    return "";
  }
}

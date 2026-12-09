// ak-guard hook check block-commit-on-main (hooks/main.mjs PreToolUse block-commit-on-main)
// event: PreToolUse matcher: Bash decisions: deny|pass fails: closed
// writes: none network: none switch: hooks.unattendedMerge
// Protected branches (git.branches.protected names or globs, git.branches.development/production; main, master and develop while config.json is broken) change only via PR/MR: denies `git commit` (also detached HEAD or a `$VAR` dir; behind env/nice/timeout/..., in sh -c), pushes to them and local merge, pull, rebase, cherry-pick, revert, am on them; with hooks.unattendedMerge "on" and AK_UNATTENDED=on also PR/MR merges (gh, glab, ak-forge, a pulls/<n>/merge or merge_requests/<n>/merge API path).

import {
  abspath,
  at,
  branchMatch,
  branches,
  brokenWhy,
  deny,
  git,
  grepE,
  homeDir,
  hookMode,
  loadConfig,
  type Payload,
  type Result,
  shellPwd,
  text,
} from "../lib.ts";
import { gitArgs, isGit, pushDests, read, type ShWord, skipWrappers } from "../shell.ts";

// A decision ends the check at once.
class Exit {
  r: Result | undefined;
  constructor(r: Result | undefined) {
    this.r = r;
  }
}
const stop = (r: Result | undefined): never => {
  throw new Exit(r);
};

const out = (r: { status: number | null; stdout: string }): string => (r.status === 0 ? r.stdout.replace(/\n+$/, "") : "");
const gitIn = (dir: string, ...args: string[]) => git(["-C", dir, ...args]);

// A PR or MR merge through the forge CLI or its API, quotes and backslashes removed (g''h is gh). shortcut: a literal
// match, so the same words inside an echo deny too and a URL built at run time passes; the server-side wall (branch
// protection, a team-lead token without merge rights) is what stops a determined run.
const FORGE_MERGE = [
  /(^|[^A-Za-z0-9_.-])gh\s+pr(\s+(-R|--repo)(=|\s+)\S+)?\s+merge(\s|$)/,
  /(^|[^A-Za-z0-9_.-])glab\s+mr(\s+(-R|--repo)(=|\s+)\S+)?\s+(merge|accept)(\s|$)/,
  /(^|[^A-Za-z0-9_.-])ak-forge\s+pr\s+merge(\s|$)/,
  /(^|[^A-Za-z0-9_])(pulls|merge_requests)\/[^/\s]+\/merge([^A-Za-z0-9_]|$)/,
];

export default function blockCommitOnMain(p: Payload): Result | undefined {
  const command = text(at(p, "tool_input", "command"));
  const cwd = text(at(p, "cwd"));
  if (
    process.env.AK_UNATTENDED === "on" &&
    FORGE_MERGE.some((re) => re.test(command.replace(/['"\\]/g, ""))) &&
    hookMode("unattendedMerge", cwd || shellPwd()).mode === "on"
  )
    return deny(
      "An unattended run never merges a PR or MR: leave it open for the person who merges (the PR is the run's output). Report `ready to merge <PR>` and stop.",
    );
  // quotes and case aside (g''it, "git", GIT, git.exe are git too)
  if (!/git/i.test(command.replace(/['"\\]/g, ""))) return;
  try {
    guard(command, cwd);
  } catch (e) {
    if (e instanceof Exit) return e.r;
    throw e;
  }
}

function guard(command: string, cwd: string): void {
  const session = cwd || shellPwd();
  const moved = new Map<string, string>();
  const genv = grepE(command.replace(/["']/g, ""), /(^|[;&|()\s])GIT_(DIR|WORK_TREE)=/);

  // abs <path> <dir>: <path> from <dir>; a bare ~ or $HOME is the home dir.
  const abs = (p: string, dir: string): string => abspath(["~", "$HOME", "${HOME}"].includes(p) ? homeDir() : p, dir);
  // protectedIn(dir): the protected names and globs; an unresolved `$VAR` dir has no config of its own, so the
  // session cwd's config decides.
  // A config.json that is present but cannot be read keeps the usual protected branches, and every deny names it.
  const seen = new Map<string, { names: string[]; note: string }>();
  const config = (from: string): { names: string[]; note: string } => {
    const dir = from.includes("$") ? session : from;
    let c = seen.get(dir);
    if (!c) {
      const L = loadConfig(dir);
      const bad = L.broken.find((b) => b.file === L.mainFile);
      c = bad
        ? { names: ["main", "master", "develop"], note: ` .agent-kit/config.json ${brokenWhy(bad)}: main, master and develop stay protected until it is fixed.` }
        : { names: branches(L.config).names, note: "" };
      seen.set(dir, c);
    }
    return c;
  };
  const protectedIn = (from: string): string[] => config(from).names;
  const symref = (dir: string): string => out(gitIn(dir, "symbolic-ref", "--short", "-q", "HEAD"));

  // check(dir, branch): deny a commit in dir when its branch (else the checked-out one) is protected, detached or
  // unresolved.
  const check = (dir: string, branch: string): void => {
    const prot = protectedIn(dir);
    if (!prot.length) return;
    if (dir.includes("$"))
      stop(deny(`Blocked git commit: cannot resolve the target repo (${dir}). Use a literal absolute path in \`git -C /abs/path commit\`.`));
    // symbolic-ref names unborn branches too (rev-parse prints HEAD there); empty = detached or non-repo.
    if (!branch) branch = symref(dir);
    if (!branch)
      stop(deny(`Blocked git commit in detached HEAD or a non-repo (${dir}). Checkout a branch first: \`git checkout -b feat/your-feature\`.`));
    if (branchMatch(branch, prot))
      stop(
        deny(
          `Blocked git commit on protected branch '${branch}' (${dir}). Work must happen on a feature branch. Work parked on '${branch}' ships with /commit-pr; otherwise create one: \`git checkout -b feat/your-feature\`.${config(dir).note}`,
        ),
      );
  };

  // refuse(dir, branch, hint): deny when branch is protected for dir.
  const refuse = (dir: string, b: string, hint = ""): void => {
    if (b && branchMatch(b, protectedIn(dir)))
      stop(deny(`Protected branch ${b} changes only through a PR/MR: work on a branch in your own worktree (/commit-pr moves work there).${hint}${config(dir).note}`));
  };

  // here(dir, sub): the branch git <sub> works on in dir: a checkout/switch earlier on the line, else HEAD's; empty
  // when detached. An unresolved dir denies once any branch is protected.
  const here = (dir: string, sub: string): string => {
    if (dir.includes("$")) {
      if (protectedIn(dir).length)
        stop(deny(`Blocked git ${sub}: cannot resolve the target repo (${dir}). Use a literal absolute path in \`git -C /abs/path ${sub}\`.`));
      return "";
    }
    return moved.get(dir) || symref(dir);
  };

  // guardPush(dir, args): deny a push whose destination is a protected branch: a refspec's <dst> (or its name, HEAD =
  // the current branch, also with --delete), the current branch's push target without a refspec, and every local
  // branch for --all, --branches, --mirror or a * refspec.
  const guardPush = (d: string, words: ShWord[]): void => {
    const { dsts, all } = pushDests(
      words.map((y) => y.v),
      () => here(d, "push"),
      (b) => {
        const r = gitIn(d, "rev-parse", "--abbrev-ref", "--symbolic-full-name", `${b}@{push}`);
        return r.status === 0 ? r.stdout.replace(/\n+$/, "").replace(/^[^/]*\//, "") : b;
      },
    );
    for (const dst of dsts) {
      if (/[$`]/.test(dst)) {
        if (protectedIn(d).length) stop(deny(`Blocked git push: cannot resolve the target branch (${dst}). Name the branch literally.`));
      } else refuse(d, dst);
    }
    if (!all) return;
    if (d.includes("$")) {
      here(d, "push");
      return;
    }
    for (const b of gitIn(d, "for-each-ref", "--format=%(refname:short)", "refs/heads").stdout.split("\n")) refuse(d, b);
  };

  // guardLocal(dir, sub, args): deny git merge|pull|rebase|cherry-pick|revert|am making commits on a protected
  // branch. Pass: --abort/--quit; merge and pull --ff-only; cherry-pick/revert -n; a merge of origin/<branch> that
  // fast-forwards; a rebase of another branch (its second argument) onto anything.
  const guardLocal = (d: string, sub: string, args: string[]): void => {
    let ff = false;
    let noff = false;
    let root = false;
    const pos: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "--abort" || a === "--quit") return;
      if (a === "--ff-only") ff = true;
      else if (a === "--no-ff") noff = true;
      else if (a === "--root") root = true;
      else if (a === "-n" || a === "--no-commit") {
        if (sub === "cherry-pick" || sub === "revert") return;
      } else if (["-m", "-F", "--file", "--message", "-s", "--strategy", "-X", "--strategy-option", "--onto", "-x", "--exec"].includes(a)) i++;
      else if (!a.startsWith("-")) pos.push(a);
    }
    if ((sub === "merge" || sub === "pull") && ff) return;
    let b = "";
    if (sub === "rebase") {
      if (pos.length >= 2) b = pos[1];
      else if (root && pos.length === 1) b = pos[0];
    }
    if (!b) b = here(d, sub);
    if (!b) return;
    if (sub === "merge" && !noff && pos.length === 1 && (pos[0] === `origin/${b}` || pos[0] === `refs/remotes/origin/${b}`)) {
      if (gitIn(d, "merge-base", "--is-ancestor", `refs/heads/${b}`, pos[0]).status === 0) return;
    }
    refuse(d, b, sub === "pull" || sub === "merge" ? " To catch up with the remote, `git pull --ff-only` passes." : "");
  };

  // Every command the reading finds (typed, in a $(…), in the code handed to a shell) is checked in its own dir: the
  // cd before it, then its -C options; an unknown dir is "$DIR" (denies once any branch is protected). Wrappers (env
  // and its options, command, exec, time, nohup, nice, timeout, xargs) are skipped. A command word with an expansion
  // left (`$GIT commit`) may be git. A git checkout or switch earlier on the line moves that dir's later commands:
  // -b/-B/-c/-C/--orphan <name> to that branch, a protected name to it; a path or any other name leaves it as it is.
  // Fail closed: a command nested deeper than the reader reads denies once any branch is protected (and a reader that
  // throws denies: main.ts marks this check closed).
  const reading = read(command, session);
  if (reading.deep && protectedIn(session).length)
    stop(deny("Blocked: this command nests shells or substitutions deeper than the guard reads. Run the git command directly."));
  for (const r of reading.runs) {
    const sw = skipWrappers(r.w.map((y) => y.v));
    const g = r.w[sw.k];
    if (!g || !(isGit(g.v) || g.x)) continue;
    const ga = gitArgs(r.w, sw.k, r.dir === undefined || sw.chdir ? "$DIR" : r.dir, abs);
    const d = genv ? "$GIT_DIR" : ga.dir;
    const rest = r.w.slice(ga.i + 1);
    switch (ga.sub) {
      case "checkout":
      case "switch":
        for (let i = 0; i < rest.length; i++) {
          const a = rest[i].v;
          if (["-b", "-B", "-c", "-C", "--orphan"].includes(a)) {
            const n = rest[i + 1];
            if (n && !n.x) moved.set(d, n.v);
            break;
          }
          if (a === "--") break;
          if (a.startsWith("-")) continue;
          if (branchMatch(a, protectedIn(d))) moved.set(d, a);
          break;
        }
        break;
      case "commit":
        check(d, moved.get(d) ?? "");
        break;
      case "push":
        guardPush(d, rest);
        break;
      case "merge":
      case "pull":
      case "rebase":
      case "cherry-pick":
      case "revert":
      case "am":
        guardLocal(d, ga.sub, rest.map((y) => y.v));
    }
  }
}

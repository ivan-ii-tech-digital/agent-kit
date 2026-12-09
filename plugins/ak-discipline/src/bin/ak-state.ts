// ak-state: the work-state files in <primary checkout>/.agent-kit/state/<name>.md (gitignored, one per
// piece of work; <name> = the branch, "/" -> "-") and the open-work rows /ak-status shows.
// Usage: ak-state path [<name>] | save [<name>] | check [<name>] | diff [<name>] | status [--offline]   (<name> defaults to the current branch)
import * as fs from "node:fs";
import { akConfig, at, branches, branchMatch, git, onPath, pretty, text } from "../lib.ts";
import { err, lines, out, runBinT, which } from "./_kit-common.ts";

const USAGE =
  "Usage: ak-state path [<name>] | save [<name>] | check [<name>] | diff [<name>] | status [--offline]   (<name> defaults to the current branch)\n";
const die = (m: string): never => {
  err(`ak-state: ${m}\n`);
  process.exit(2);
};
// $(git ...): stdout without its trailing newlines; ok: the exit status was 0.
const gout = (args: string[], cwd?: string): string => git(args, cwd).stdout.replace(/\n+$/, "");
const gok = (args: string[], cwd?: string): boolean => git(args, cwd).status === 0;
// jq's "\(v)": a string as is, anything else as JSON.
const interp = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v ?? null));

if (git(["rev-parse", "--show-toplevel"]).status !== 0) die("not inside a git repository");
// The primary checkout holds every state file, so a file outlives its worktree and every worktree sees it.
const primary = (lines(git(["worktree", "list", "--porcelain"]).stdout).find((l) => l.startsWith("worktree ")) ?? "").slice(9);
const dir = `${primary}/.agent-kit/state`;
const [cmd = "", arg = ""] = process.argv.slice(2);

function nameOf(a: string): string { // the state name, from the argument or the current branch
  let n = a || gout(["branch", "--show-current"]);
  if (!n) die(`detached HEAD: name the work (ak-state ${cmd} <name>)`);
  n = n.replaceAll("/", "-");
  if (!/^[A-Za-z0-9._@-]+$/.test(n) || n.startsWith(".")) die(`bad name '${n}': letters, digits, . _ @ - only`);
  return n;
}
const read = (f: string): string => fs.readFileSync(f, "utf8");
const field = (name: string, f: string): string =>
  lines(read(f)).find((l) => l.startsWith(`- ${name}: `))?.slice(name.length + 4) ?? "";
const NF = (l: string): boolean => /[^ \t]/.test(l); // awk's NF: a field on the line
const ind = (s: string): string => { // indent a list; "none" when empty
  const ls = lines(s).filter(NF);
  return ls.length ? ls.map((l) => `  ${l}\n`).join("") : "  none\n";
};
const uncommitted = (): void => out(lines(git(["status", "--short"]).stdout).map((l) => `uncommitted: ${l}\n`).join(""));

function save(): void {
  const n = nameOf(arg);
  const f = `${dir}/${n}.md`;
  let B = gout(["branch", "--show-current"]);
  const W = gout(["rev-parse", "--show-toplevel"]);
  const log = git(["log", "-1", "--format=%h %s"]);
  const C = log.status === 0 ? log.stdout.replace(/\n+$/, "") : "none";
  let P = "none";
  const forge = which("ak-forge");
  if (!B) {
    // detached: no PR lookup
  } else if (forge) { // ak-forge (ak-git): exit 3 = gh not installed
    // with the glab probe, as pr list itself (a self-hosted GitLab); an unreachable host: the offline read
    let fw = runBinT(20, forge, ["which"]);
    if (fw.status !== 0) fw = runBinT(20, forge, ["which", "--offline"]);
    const pfx = (fw.stdout.split("\n")[0].trim().split(/[ \t]+/)[0] ?? "") === "gitlab" ? "!" : "#"; // a GitLab MR is !n
    const r = runBinT(20, forge, ["pr", "list", "--state", "all", "--head", B]);
    if (r.status === 0) {
      try {
        const a: unknown = JSON.parse(r.stdout);
        if (!Array.isArray(a)) throw new Error();
        const p = a[0];
        if (p === undefined || p === null || p === false) P = "none";
        else if (typeof p !== "object" || Array.isArray(p)) throw new Error();
        else P = `${pfx}${interp(p.number)} ${interp(p.state)}`;
      } catch {
        P = "unknown";
      }
    } else P = r.status === 3 ? "none" : "unknown";
  } else if (onPath("gh")) P = "unknown"; // gh without ak-git: a PR may exist, unread
  const d = new Date();
  const p2 = (x: number) => String(x).padStart(2, "0");
  const S = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  B ||= "detached";
  if (fs.existsSync(f)) {
    // Refresh the header facts in place; every section below them stays as written. A temp file of its own, so
    // two sessions saving at once never write into one.
    const facts: Record<string, string> = { Branch: B, Worktree: W, Commit: C, PR: P, Saved: S };
    let body = false;
    const t = `${f}.${process.pid}${Math.random().toString(36).slice(2, 8)}`;
    try {
      const text = lines(read(f)).map((l) => {
        if (l.startsWith("## ")) body = true;
        const k = !body && /^- (Branch|Worktree|Commit|PR|Saved): /.exec(l)?.[1];
        return `${k ? `- ${k}: ${facts[k]}` : l}\n`;
      });
      fs.writeFileSync(t, text.join(""), { flag: "wx" });
      fs.renameSync(t, f);
    } catch {
      fs.rmSync(t, { force: true });
      die(`could not update ${f}`);
    }
    out(`updated ${f}\n`);
    uncommitted();
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  // a project without /ak-init's .gitignore line: the folder ignores itself, so no `git add -A` commits a state file
  if (!gok(["-C", primary, "check-ignore", "-q", `.agent-kit/state/${n}.md`])) fs.writeFileSync(`${dir}/.gitignore`, "*\n");
  fs.writeFileSync(
    f,
    `# Work state: ${n}

- Branch: ${B}
- Worktree: ${W}
- Commit: ${C}
- PR: ${P}
- Saved: ${S}

## Where it stopped

_One or two lines: the task, and the exact point it stopped at._

## Next step

_The first thing to do on resume, concrete enough to start without asking._

## Done (with evidence)

_One line each: what is done — the evidence (command and its result, commit, file:line)._

## Tried, did not work

_One line each: what was tried — why it did not work (the error, the condition). Resume shows this section first._

## Open questions

_Questions waiting for the user, numbered; "none" when there are none._

## Files touched

_Edited files not yet committed, and why._

## Last failing gate

_The gate, its command and the first error line; "none" when every gate passed._
`,
  );
  out(`created ${f}\n`);
  uncommitted();
}

// check: the sections /ak-save left unfilled: "hint: <section>" (a _..._ line left), "empty: <section>"
function check(): number {
  const f = `${dir}/${nameOf(arg)}.md`;
  if (!fs.existsSync(f)) die(`no state file ${f}`);
  let sec = "", n = 0, h = 0, none = 0, total = 0, idle = 0, bad = 0, o = "";
  const flush = () => {
    if (sec === "") return;
    total++;
    if (n === 0) (o += `empty: ${sec}\n`), (bad = 1);
    else if (h > 0) (o += `hint: ${sec}\n`), (bad = 1);
    if (h + none === n) idle++;
  };
  for (const l of lines(read(f))) {
    if (l.startsWith("## ")) {
      flush();
      sec = l.slice(3);
      n = h = none = 0;
    } else if (sec !== "" && NF(l)) {
      n++;
      if (/^_.*_$/.test(l)) h++;
      else if (/^ *none\.? *$/.test(l.toLowerCase())) none++;
    }
  }
  flush();
  if (total && idle === total) (o += "empty file\n"), (bad = 1);
  out(o);
  return bad;
}

// diff: the saved header facts against the worktree now; read-only
function diff(): void {
  const f = `${dir}/${nameOf(arg)}.md`;
  if (!fs.existsSync(f)) die(`no state file ${f}`);
  const wt = field("Worktree", f), sb = field("Branch", f), sc = field("Commit", f);
  if (!wt || !gok(["-C", wt, "rev-parse", "--git-dir"])) return out(`worktree: missing ${wt || "(none saved)"}\n`);
  let o = `worktree: present ${wt}\n`;
  o += `branch: ${sb} -> ${gout(["-C", wt, "branch", "--show-current"]) || "detached"}\n`;
  o += "commits since save:\n";
  const sha = sc.split(" ")[0];
  if (sha && sha !== "none" && gok(["-C", wt, "rev-parse", "-q", "--verify", `${sha}^{commit}`])) {
    o += ind(git(["-C", wt, "log", "--oneline", `${sha}..HEAD`]).stdout);
  } else o += "  saved commit not found\n";
  o += "uncommitted now:\n" + ind(git(["-C", wt, "status", "--short"]).stdout);
  out(o);
}

type Pr = { number: unknown; state: unknown; ref: string; headRefName: unknown };
type Row = Record<string, unknown>;

function status(): void {
  const offline = arg === "--offline";
  const cfg = akConfig(primary);
  const br = branches(cfg, primary);
  const dev = br.development;
  let base = `origin/${dev}`;
  if (!gok(["rev-parse", "-q", "--verify", base])) base = dev;
  if (!gok(["rev-parse", "-q", "--verify", base])) base = "";
  // protected: never pushed to from /ak-status (the protected list and its globs, development and production,
  // main by default); listed as the local branches that match
  const pb = at(cfg, "git", "branches", "protected");
  const pbList = Array.isArray(pb) ? pb : pb !== null && typeof pb === "object" ? Object.values(pb) : [];
  const pats = [...pbList.filter((v) => v !== null && v !== false).flatMap((v) => text(v).split("\n")),
    br.production, dev];
  const prot = lines(gout(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])).filter((b) => branchMatch(b, pats));
  const cur = gout(["rev-parse", "--show-toplevel"]);
  let prs: Pr[] | null = null; // null = unknown; ref "#n" (GitHub PR) or "!n" (GitLab MR)
  const forge = which("ak-forge");
  if (!offline && forge) {
    const w = runBinT(20, forge, ["which"], { cwd: primary }).stdout.replace(/\n+$/, "");
    const pfx = w.split("\n").map((l) => l.split(" ")[0]).join("\n") === "gitlab" ? "!" : "#";
    try {
      const a: unknown = JSON.parse(runBinT(20, forge, ["pr", "list", "--state", "all", "--limit", "300"], { cwd: primary }).stdout);
      if (!Array.isArray(a) || a.some((p) => p !== null && (typeof p !== "object" || Array.isArray(p)))) throw new Error();
      prs = a.map((p) => ({ number: p?.number ?? null, state: p?.state ?? null, ref: `${pfx}${interp(p?.number)}`, headRefName: p?.head ?? null }));
    } catch {
      prs = null;
    }
  }
  const stateName = (br: string) => br.replaceAll("/", "-");
  // fresh <branch>: ak-git-sync's rule (ak-git src/bin/_git-common.ts): no commits of its own, so not "merged" work:
  // never moved since created, still the base tip or created in the last 30 minutes, no merged PR with it as head
  const fresh = (b: string): boolean => {
    if (b.startsWith("worktree-") || branchMatch(b, pats)) return false;
    const log = git(["reflog", "show", "--date=unix", "--format=%gd", `refs/heads/${b}`, "--"]).stdout.replace(/\n+$/, "");
    if (lines(log).filter((l) => l !== "").length > 1) return false;
    const t = log.split("@{").pop()!.replace(/\}$/, ""); // ${log##*@\{}, then ${t%\}}
    const tip = (r: string) => gout(["rev-parse", "-q", "--verify", `${r}^{commit}`]);
    if (tip(b) !== tip(base) && !(/^\d+$/.test(t) && Number(t) > Math.floor(Date.now() / 1000) - 1800)) return false;
    return !(prs ?? []).some((p) => p.headRefName === b && p.state === "MERGED");
  };
  const row = (kind: string, p: string, br: string): Row => {
    let dirty: number | null = null, ahead: number | null = null, merged: boolean | null = null, missing = false, fr = false;
    if (kind === "worktree") {
      if (fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) dirty = lines(git(["-C", p, "status", "--porcelain"]).stdout).length;
      else missing = true;
    }
    if (br) {
      const up = git(["rev-parse", "-q", "--abbrev-ref", `${br}@{upstream}`]);
      if (up.status === 0) {
        const c = git(["rev-list", "--count", `${up.stdout.replace(/\n+$/, "")}..${br}`]);
        ahead = c.status === 0 ? Number(c.stdout.trim()) : null;
      }
      if (base) merged = gok(["merge-base", "--is-ancestor", br, base]);
      if (merged && fresh(br)) (merged = false), (fr = true);
    }
    let pr: unknown = "unknown";
    if (prs) {
      let best: Pr | null = null;
      for (const x of prs) if (x.headRefName === br && (!best || Number(x.number) >= Number(best.number))) best = x;
      pr = best ? { number: best.number, state: best.state, ref: best.ref } : null;
    }
    return {
      kind, path: p || null, branch: br || null, missing,
      protected: br !== "" && prot.includes(br), primary: p === primary, current: p === cur,
      uncommitted: dirty, unpushed: ahead === null && br !== "" ? "no upstream" : ahead,
      merged, fresh: fr, state: br && fs.existsSync(`${dir}/${stateName(br)}.md`) ? stateName(br) : null, pr,
    };
  };
  // one row per worktree, then per branch no worktree holds
  const rows: Row[] = [];
  const seen = new Set<string>();
  let wp = "", wb = "";
  for (const l of [...lines(git(["worktree", "list", "--porcelain"]).stdout), ""]) {
    if (l.startsWith("worktree ")) (wp = l.slice(9)), (wb = "");
    else if (l.startsWith("branch refs/heads/")) wb = l.slice(18);
    else if (l === "") {
      if (wp) rows.push(row("worktree", wp, wb)), seen.add(wb);
      wp = "";
    }
  }
  for (const b of lines(gout(["for-each-ref", "--format=%(refname:short)", "refs/heads/"]))) if (!seen.has(b)) rows.push(row("branch", "", b));
  const states = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((e) => e.endsWith(".md") && !e.startsWith(".") && fs.statSync(`${dir}/${e}`, { throwIfNoEntry: false })?.isFile()).sort()
        .map((e) => {
          const file = `${dir}/${e}`;
          let on = false, stopped = "";
          for (const l of lines(read(file))) {
            if (l.startsWith("## ")) on = l === "## Where it stopped";
            else if (on && NF(l)) { stopped = l; break; }
          }
          return { name: e.slice(0, -3), file, branch: field("Branch", file), saved: field("Saved", file), stopped };
        })
    : [];
  for (const r of rows) r.state ??= states.find((s) => r.branch !== null && s.branch === r.branch)?.name ?? null;
  const held = rows.map((r) => r.branch).filter((b) => typeof b === "string");
  const unjoined = states.filter((s) => !held.includes(s.branch));
  const omit = (r: Row, ...k: string[]) => Object.fromEntries(Object.entries(r).filter(([x]) => !k.includes(x)));
  const num = (v: unknown) => typeof v === "number" && v > 0;
  out(pretty({
    development: dev, base: base || null, prs_known: prs !== null,
    states, unjoined: unjoined.map((s) => s.name),
    worktrees: rows.filter((r) => r.kind === "worktree").map((r) => omit(r, "kind")),
    branches: rows.filter((r) => r.kind === "branch").map((r) => omit(r, "kind", "path", "missing", "uncommitted", "primary", "current")),
    counts: {
      rows: rows.length + unjoined.length,
      uncommitted: rows.filter((r) => num(r.uncommitted)).length,
      unpushed: rows.filter((r) => r.unpushed === "no upstream" || num(r.unpushed)).length,
      merged: rows.filter((r) => r.merged === true).length,
      saved: states.length,
    },
  }));
}

switch (cmd) {
  case "path":
    out(`${dir}/${nameOf(arg)}.md\n`);
    break;
  case "save":
    save();
    break;
  case "check":
    process.exitCode = check();
    break;
  case "diff":
    diff();
    break;
  case "status":
    status();
    break;
  default:
    err(USAGE);
    process.exitCode = 2;
}

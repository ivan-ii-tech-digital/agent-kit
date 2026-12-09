// Lists the files a change touched that no task names: each path of `git diff --name-only <base> [<head>]` (no
// <head>: the working tree, untracked files included) that no Create/Modify/Delete line of tasks.md names, no
// --scope glob matches and that is not inside the change folder holding tasks.md. No model tokens.
// Exit 0: nothing unplanned; 1: the files, one per line; 2: usage or git error.
import * as path from "node:path";
import { git, run } from "../lib.ts";
import { fileLine, pathGlobRe, taskLine } from "./_spec-common.ts";
import { fail, isFile, lines, out, print, real, warn } from "./_spec-io.ts";

const usage = (): never =>
  fail(
    `Usage: ak-unplanned-files [-C <dir>] [--task <id>[,<id>...]]... [--scope <glob>]... <tasks.md> <base> [<head>]

  -C <dir>       the git worktree to diff (default: the current directory)
  --task <ids>   count only these tasks' Create/Modify/Delete lines (default: every task)
  --scope <glob> a file matching it is planned too (a seat's scope; ** spans folders, * and ? do not)`,
    2,
  );

const args = process.argv.slice(2);
let dir = ".";
let want = "";
const scopes: RegExp[] = [];
while (args.length && args[0].startsWith("-")) {
  const [o, v] = args;
  if (o === "-h" || o === "--help") usage();
  if (o !== "-C" && o !== "--task" && o !== "--scope") {
    warn(`ak-unplanned-files: unknown option ${o}\n`);
    usage();
  }
  if (args.length < 2) usage();
  if (o === "-C") dir = v;
  else if (o === "--task") want += `,${v}`;
  else scopes.push(new RegExp(pathGlobRe(v)));
  args.splice(0, 2);
}
if (args.length < 2 || args.length > 3) usage();
const [tasks, base, head = ""] = args;
if (!isFile(tasks)) fail(`ak-unplanned-files: no file ${tasks}`, 2);
const t = out(["rev-parse", "--show-toplevel"], dir); // no such dir: git does not start
if (!t.ok) fail(`ak-unplanned-files: ${dir} is not a git worktree`, 2);
const top = real(t.s);
// <base> and <head> can come from .change.yaml (a branch under review): never an option, always a commit
for (const r of head ? [base, head] : [base]) {
  if (r.startsWith("-")) fail(`ak-unplanned-files: bad revision ${r}`, 2);
  if (git(["-C", top, "rev-parse", "-q", "--verify", `${r}^{commit}`]).status !== 0) fail(`ak-unplanned-files: no commit ${r}`, 2);
}

// The change folder (parent of 5-implementation/) relative to the repo root; its own files are never unplanned.
let change = real(path.join(path.dirname(tasks), ".."));
change = change.startsWith(`${top}/`) ? `${change.slice(top.length + 1)}/` : "";

// entries(line): every path a `- Create|Modify|Delete` line names: each backticked span (else the bare words up to the
// first one not ending in a comma), split at commas outside braces, each {a,b} expanded.
function entries(line: string): string[] {
  const spans = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  let raw = spans;
  if (!spans.length) {
    const words = line.replace(/^\s*[-*]\s+[A-Za-z]+[\s:]+/, "").split(/\s+/);
    const end = words.findIndex((x) => !x.endsWith(","));
    raw = [words.slice(0, end < 0 ? words.length : end + 1).join(" ")];
  }
  const split = (x: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let cur = "";
    for (const c of x) {
      if (c === "{") depth++;
      else if (c === "}") depth = Math.max(0, depth - 1);
      if (c === "," && !depth) (out.push(cur), (cur = ""));
      else cur += c;
    }
    return [...out, cur];
  };
  const brace = (x: string): string[] => {
    const m = /\{([^{}]*)\}/.exec(x);
    return m ? split(m[1]).flatMap((alt) => brace(x.slice(0, m.index) + alt + x.slice(m.index + m[0].length))) : [x];
  };
  return raw.flatMap(split).flatMap(brace).map((x) => x.trim().replace(/^\.\//, "").replace(/[.;]$/, "")).filter((x) => x && !x.startsWith("["));
}

// What the (selected) tasks name under a task line: a path, a folder (`dir/`: every file under it) or a glob.
want += ",";
const planned = new Set<string>();
const plannedRe: RegExp[] = [];
let id = "";
for (const l of lines(tasks)) {
  if (taskLine(l)) id = /T[0-9]+/.exec(l)![0];
  else if (fileLine(l) && id && (want === "," || want.includes(`,${id},`))) {
    for (const p of entries(l)) {
      if (p.endsWith("/")) plannedRe.push(new RegExp(pathGlobRe(`${p}**`)));
      else if (/[*?]/.test(p)) plannedRe.push(new RegExp(pathGlobRe(p)));
      else planned.add(p);
    }
  }
}

const diff = (a: string[]): string => {
  const r = run("git", ["-c", "core.quotePath=false", "-C", top, ...a]);
  warn(r.stderr);
  if (r.status !== 0) process.exit(2);
  return r.stdout;
};
let changed = diff(head ? ["diff", "--name-only", base, head, "--"] : ["diff", "--name-only", base, "--"]);
if (!head) changed += `\n${diff(["ls-files", "--others", "--exclude-standard"])}`;

let found = 0;
for (const f of [...new Set(changed.split("\n"))].sort()) {
  if (!f || (change && f.startsWith(change)) || planned.has(f) || [...plannedRe, ...scopes].some((re) => re.test(f))) continue;
  print(`${f}\n`);
  found = 1;
}
process.exitCode = found;

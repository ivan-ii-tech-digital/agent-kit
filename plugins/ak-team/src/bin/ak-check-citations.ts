// Mechanical check of architect findings files (the teams/architect-team/architect-findings.md shape), run before
// anyone reads them: each `### Finding` under `## Findings` cites `path:line` or `path:start-end` in its Location
// line, every cited path exists under the root, every line is inside the file, and the Evidence snippet (the first
// `…` span of its line, or a ``…`` span holding a backtick, whitespace-normalized) is found in a cited file. Headings
// inside a code fence do not count; an unclosed fence fails, and so do `### Finding` headings in a file with no
// `## Findings` section. No model tokens.
// `--list` checks nothing: it prints one tab-separated row per finding (findings file, heading line, title, Location,
// Severity lower-cased, normalized Evidence, the `{#…}` anchor or empty), the rows /tech.audit's fix queue is built from.
// `--dups` checks nothing: per pair of findings whose first cited path is the same and where one lower-cased Evidence
// contains the other, it prints `<fileA>\t<lineA>\t<fileB>\t<lineB>` (/tech.audit's dedup candidates).
// `--relocate` (root a git work tree) re-checks findings written earlier against the code now: a finding holds when every
// cite checks as above and the Evidence is on one of its cited lines. One that does not is searched in the tracked
// files: at exactly one line (one inside a cited file wins over others) it is `moved` and that `path:line` replaces
// the cites of its file in the Location (other files' cites that still check stay; the findings files and other
// findings' Evidence lines are never a place); nowhere it is `gone`, at several lines `ambiguous`. When a file names
// `Investigated at: <sha>`, each cited path `git diff --name-only <sha>..HEAD` lists prints `changed since <sha>: <path>`.
// Exit 0: every citation holds (with --list/--dups: every file reads; with --relocate: nothing gone or ambiguous);
// 1: one FAIL line per broken citation (--relocate: something gone or ambiguous); 2: usage.
import * as fs from "node:fs";
import { git } from "../lib.ts";

const say = (fd: number, s: string): void => void fs.writeSync(fd, s);
const usage = (): never => {
  say(2, "Usage: ak-check-citations [--root <repo root>] [--list | --dups | --relocate] <findings.md>...\n");
  process.exit(2);
};
const args = process.argv.slice(2);
let root = ".";
let list = false;
let dups = false;
let relocate = false;
for (;;) {
  if (args[0] === "--root") {
    if (args.length < 2) usage();
    root = args[1];
    args.splice(0, 2);
  } else if (args[0] === "--list") {
    list = true;
    args.shift();
  } else if (args[0] === "--dups") {
    list = dups = true;
    args.shift();
  } else if (args[0] === "--relocate") {
    relocate = true;
    args.shift();
  } else break;
}
if (args.length < 1 || (relocate && list)) usage();
if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
  say(2, `ak-check-citations: no folder ${root}\n`);
  process.exit(2);
}

const isFile = (p: string): boolean => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
// norm(s): each line's whitespace runs squeezed to one space, the line trimmed (sed, line by line).
const norm = (s: string): string => s.split("\n").map((l) => l.replace(/\s+/g, " ").replace(/^ /, "").replace(/ $/, "")).join("\n");
// unwrap(cite): the cite's path: a link, parenthesis or bold around a cite is dropped; a real (group)/ path exists as written.
function unwrap(cite: string): string {
  let p = cite.slice(0, cite.lastIndexOf(":"));
  while (!isFile(`${root}/${p}`) && /^[[(*"'<]/.test(p)) p = p.slice(1);
  return p;
}
// Any run without backtick, space, comma or colon before :line, so `pages/[id].vue:5` and `app/(g)/p.ts:2` count.
const CITE = /[^`\s,:]+:[0-9]+(-[0-9]+)?/g;

interface Rec { at: string; title: string; loc: string; li: number; ev: string; sev: string; flag: string; anc: string }
// records(text): one record per finding (heading line, title, Location line, Evidence, Severity, anchor); a record with
// a flag (fence, nosec) is a file-level failure, not a finding.
function records(text: string): Rec[] {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const out: Rec[] = [];
  let cur: Rec | undefined;
  let fence = false;
  let fch = "";
  let flen = 0;
  let fstart = 0;
  let inf = false;
  let seenF = false;
  let orphan = 0;
  const flush = (): void => {
    if (cur) out.push(cur);
    cur = undefined;
  };
  const run = (s: string, c: string): number => {
    let k = 0;
    while (s[k] === c) k++;
    return k;
  };
  lines.forEach((line, i) => {
    // A fence opens on ``` or ~~~ and closes only on a line that is a run of the same character at least as long.
    if (!fence && /^\s*(```|~~~)/.test(line)) {
      const m = line.replace(/^\s*/, "");
      fch = m[0];
      flen = run(m, fch);
      fence = true;
      fstart = i + 1;
      return;
    }
    if (fence) {
      const m = line.trim();
      const k = run(m, fch);
      if (k >= flen && k === m.length) fence = false;
      return;
    }
    if (line.startsWith("## ")) {
      flush();
      inf = line.startsWith("## Findings");
      if (inf) seenF = true;
      return;
    }
    if (inf && line.startsWith("### ")) {
      flush();
      let title = line.replace(/^### */, "");
      const a = /\{#[^}]*\}/.exec(title);
      title = title.replace(/ *\{#.*\}$/, "");
      cur = { at: String(i + 1), title, loc: "", li: -1, ev: "", sev: "", flag: "", anc: a ? a[0].slice(2, -1) : "" };
      return;
    }
    if (line.startsWith("### Finding")) orphan++;
    if (!cur) return;
    const value = (): string => line.replace(/^[^:]*:\s*/, "");
    if (/^\s*- \*\*Severity\*\*:/.test(line)) cur.sev = value().replace(/\s+$/, "").toLowerCase();
    if (/^\s*- \*\*Location\*\*:/.test(line)) {
      cur.loc = line;
      cur.li = i;
    }
    if (/^\s*- \*\*Evidence\*\*:/.test(line)) {
      const s = value();
      if (s.startsWith("``")) {
        const i = s.indexOf("``", 2);
        if (i >= 0) cur.ev = s.slice(2, i).replace(/^ /, "").replace(/ $/, "");
      } else {
        const m = /`[^`]+`/.exec(s);
        if (m) cur.ev = m[0].slice(1, -1);
      }
    }
  });
  flush();
  const flagged = (at: string, title: string, flag: string): Rec => ({ at, title, loc: "", li: -1, ev: "", sev: "", flag, anc: "" });
  if (fence) out.push(flagged(String(fstart), "unclosed code fence", "fence"));
  if (!seenF && orphan) out.push(flagged("", `${orphan} ### Finding heading(s) but no ## Findings section`, "nosec"));
  return out;
}

// check(loc, ev): why the finding's citation fails (none: it holds), whether the Evidence is on a cited line, and the
// cited paths that exist, and the cites (`path:range`) that check on their own.
function check(loc: string, ev: string): { fails: string[]; onLine: boolean; paths: string[]; ok: string[] } {
  const fails: string[] = [];
  const paths: string[] = [];
  const ok: string[] = [];
  let onLine = false;
  const cites = loc.match(CITE) ?? [];
  if (cites.length === 0) return { fails: ["no path:line in Location"], onLine, paths, ok };
  const snip = norm(ev);
  const files: string[] = [];
  for (const c of cites) {
    const p = unwrap(c);
    const range = c.slice(c.lastIndexOf(":") + 1);
    const dash = range.lastIndexOf("-");
    const from = Number(dash < 0 ? range : range.slice(0, dash));
    const to = Number(dash < 0 ? range : range.slice(dash + 1));
    if (/^\/|^\.\.\/|\/\.\.\//.test(p)) {
      fails.push(`${c} is not a path inside the repository`);
      continue;
    }
    if (!isFile(`${root}/${p}`)) {
      fails.push(`${p} does not exist`);
      continue;
    }
    files.push(`${root}/${p}`);
    paths.push(p);
    const text = fs.readFileSync(`${root}/${p}`, "utf8");
    const count = text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    if (from < 1 || to < from || to > count) {
      fails.push(`${c} is outside the file (${count} lines)`);
      continue;
    }
    ok.push(`${p}:${range}`);
    if (snip && text.split("\n").slice(from - 1, to).some((l) => norm(l).includes(snip))) onLine = true;
  }
  if (files.length === 0) return { fails, onLine, paths, ok };
  if (!snip) fails.push("no Evidence snippet");
  else if (!norm(files.map((f) => fs.readFileSync(f, "utf8")).join("")).split("\n").some((l) => l.includes(snip)))
    fails.push(`Evidence snippet not found in ${cites.join(" ")}`);
  return { fails, onLine, paths, ok };
}

// find(snip, docs): every `path:line` of a tracked file whose line holds snip, the findings files themselves and other
// findings' Evidence lines left out (they quote code, they are not it).
let tracked: { path: string; lines: string[] }[] | undefined;
function find(snip: string, docs: string[]): string[] {
  if (!tracked) {
    const skip = new Set(docs.filter(isFile).map((d) => fs.realpathSync(d)));
    tracked = git(["ls-files", "-z"], root)
      .stdout.split("\0")
      .filter((p) => p && isFile(`${root}/${p}`) && !skip.has(fs.realpathSync(`${root}/${p}`)))
      .flatMap((p) => {
        const t = fs.readFileSync(`${root}/${p}`, "utf8");
        return t.includes("\0") ? [] : [{ path: p, lines: t.split("\n").map(norm) }];
      });
  }
  return tracked.flatMap(({ path, lines }) =>
    lines.flatMap((l, i) => (l.includes(snip) && !l.startsWith("- **Evidence**:") ? [`${path}:${i + 1}`] : [])),
  );
}

let stamp = "";
let moved = 0;
let gone = 0;
let ambiguous = 0;
const cited = new Set<string>();
if (relocate && git(["rev-parse", "--show-toplevel"], root).status !== 0) {
  say(2, `ak-check-citations: --relocate needs a git work tree at ${root}\n`);
  process.exit(2);
}
let bad = 0;
let n = 0;
const fd = list ? 2 : 1; // --list keeps stdout for the rows
const dup: { file: string; line: string; path: string; ev: string }[] = [];
let rows = "";
for (const doc of args) {
  if (!isFile(doc)) {
    say(fd, `FAIL ${doc}: no such file\n`);
    bad++;
    continue;
  }
  const text = fs.readFileSync(doc, "utf8");
  const lines = text.split("\n");
  let edited = false;
  stamp ||= /Investigated at\W*([0-9a-f]{7,40})\b/.exec(text)?.[1] ?? "";
  for (const { at, title, loc, li, ev, sev, flag, anc } of records(text)) {
    if (flag) {
      say(fd, `FAIL ${doc}${at ? `:${at}` : ""}: ${title}\n`);
      bad++;
      continue;
    }
    n++;
    if (dups) {
      const first = loc.match(CITE)?.[0] ?? "";
      dup.push({ file: doc, line: at, path: first ? unwrap(first) : "", ev: norm(ev).toLowerCase() });
      continue;
    }
    if (list) {
      const k = loc.indexOf("**Location**:");
      rows += [doc, at, title, norm(k < 0 ? loc : loc.slice(k + 13)), sev, norm(ev), anc].join("\t") + "\n";
      continue;
    }
    const where = `${doc}:${at} ${title}`;
    const { fails, onLine, paths, ok } = check(loc, ev);
    if (!relocate) {
      for (const why of fails) say(1, `FAIL ${where}: ${why}\n`);
      bad += fails.length;
      continue;
    }
    if (fails.length === 0 && onLine) {
      for (const p of paths) cited.add(p);
      continue;
    }
    const snip = norm(ev);
    const hits = snip ? find(snip, args) : [];
    const mine = hits.filter((h) => paths.includes(h.split(":")[0]));
    const hit = hits.length === 1 ? hits[0] : mine.length === 1 ? mine[0] : "";
    if (hit) {
      const k = lines[li].indexOf("**Location**:") + 13;
      // The place found replaces the cites of its file; cites of other files that still check stay, dead ones go.
      const hp = hit.slice(0, hit.lastIndexOf(":"));
      const keep = ok.filter((c) => c.slice(0, c.lastIndexOf(":")) !== hp);
      lines[li] = `${lines[li].slice(0, k)} ${[hit, ...keep].map((c) => `\`${c}\``).join(", ")}`;
      edited = true;
      say(1, `moved ${where}: ${(loc.match(CITE) ?? []).join(" ") || "(no path:line)"} -> ${hit}\n`);
      for (const c of [hit, ...keep]) cited.add(c.slice(0, c.lastIndexOf(":")));
      moved++;
      continue;
    }
    for (const p of paths) cited.add(p);
    if (hits.length === 0) {
      say(1, `gone ${where}: ${snip ? "Evidence found in no tracked file" : fails.join("; ")}\n`);
      gone++;
    } else {
      say(1, `ambiguous ${where}: ${hits.length} places: ${hits.slice(0, 5).join(" ")}${hits.length > 5 ? " …" : ""}\n`);
      ambiguous++;
    }
  }
  if (edited) fs.writeFileSync(doc, lines.join("\n"));
}
for (let i = 0; i < dup.length; i++) {
  for (let j = i + 1; j < dup.length; j++) {
    const [a, b] = [dup[i].ev, dup[j].ev];
    if (!dup[i].path || dup[i].path !== dup[j].path || !a || !b) continue;
    if (a.includes(b) || b.includes(a)) rows += `${dup[i].file}\t${dup[i].line}\t${dup[j].file}\t${dup[j].line}\n`;
  }
}
say(1, rows);
if (list) process.exit(bad === 0 ? 0 : 1);
if (relocate) {
  if (stamp && git(["cat-file", "-t", stamp], root).stdout.trim() !== "commit")
    say(1, `changed since ${stamp}: unknown, not a commit in this clone\n`);
  else if (stamp) {
    const diff = git(["-c", "core.quotePath=false", "diff", "--no-renames", "--relative", "--name-only", `${stamp}..HEAD`, "--"], root);
    const changed = new Set(diff.stdout.split("\n"));
    for (const p of [...cited].sort()) if (changed.has(p)) say(1, `changed since ${stamp}: ${p}\n`);
  }
  say(1, `ak-check-citations: ${n} finding(s), ${moved} moved, ${gone} gone, ${ambiguous} ambiguous\n`);
  process.exit(bad + gone + ambiguous === 0 ? 0 : 1);
}
say(1, `ak-check-citations: ${n} finding(s), ${bad} broken citation(s)\n`);
process.exit(bad === 0 ? 0 : 1);

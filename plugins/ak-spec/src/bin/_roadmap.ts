// The ak-roadmap engine (bin/ak-roadmap runs it; ak-archive calls it in-process): the id graph of docs/phases/,
// docs/changes/ and docs/archive/, built fresh on every call, and the status, ready, check, find, trace and next-id
// readers over it. roadmap(argv) returns what the bin prints and its exit code; nothing is written.
import * as fs from "node:fs";
import * as path from "node:path";
import { git, shellPwd } from "../lib.ts";
import { closed, devBranch, kitString, progressSteps, safeBranch, safeName, taskLine, yamlKey } from "./_spec-common.ts";
import { catBatch } from "./_spec-io.ts";
import { type Delivery, type Facts, folderStatus, isDone, NAME, rank, show, type Status, tsvState, weight } from "./_status.ts";

export const USAGE = `Usage: ak-roadmap <command>

  status            phases -> epics -> changes, each epic and change folder with its status: Backlog, In Refinement,
                    Refined, Selected for Development, In Progress, Code Review, Ready for AQA, AQA In Progress,
                    AQA Done, Done, Released, Archived, Blocked (was <status>) or Won't Do, worked out from its
                    .change.yaml (status:, old words read onto the list; approved:; pr:; merged:; baseline:), the
                    Progress lines of tasks.md, the merge of its work (its merged: commit, else the commit that
                    merged its pr: a GitHub PR n or #n, subject ending in (#n); a GitLab MR !n, subject ending in
                    (!n) or body saying See merge request <path>!n) into the development branch (Done) and the
                    production branch (Released), and the archive. A folder is also read on its own feat/* branch
                    (local or origin) and in that branch's worktree: the copy that has come furthest wins, named
                    (branch <name>). An epic of a phase whose phase.md says source: code (phase 0, written from the
                    code) is documented @ <read-at sha>
  status --tsv      one "<kind><TAB><key><TAB><state><TAB><pr>" line per change (key: its slug) and epic (key: its
                    docs/phases/<phase>/<epic> folder; state: the stored word of the list, with the note in
                    parentheses when a pr: or merged: line does not count; pr: as written) of this tree instead
                    (the ak-archive gate)
  ready [--json]    the pieces to build now: Selected for Development (approved: <commit> and no spec file of the
                    folder changed since), every dependency Done (a change's depends: <ids>; an epic's Depends on:
                    line), neither taken (In Progress or later) nor Blocked; a folder only on its feat/* branch
                    counts too. One "ready  <id>  <dir>/  <branch>" line each, then one "waits  <id>  <dir>/  <why>"
                    line per other approved piece; --json: [{"id","dir","branch","title","approved"}], [] when none.
                    Exit 0 either way
  questions [<scope>] [--json]
                    every open blocking question (a clarifications.md heading with a "Blocks: US-n (AC-n.m, ...),
                    ..." line and "State: open" at column 0, open until State: answered) of the folders not Done or Won't Do, grouped
                    phase -> epic -> change -> story, one "<file>:<line>  <heading>  (<ACs>)" line each; --json:
                    [{"phase","epic","change","dir","branch","file","line","question","blocks":[{"story","acs"}]}].
                    Such a folder is Blocked (n open questions; was <status>) until Done; all answered, it has
                    its status again. Exit 0 either way
  check --links [<scope>]
                    structure only (CI): orphans, unknown and duplicate ids, malformed Blocks:/State: lines; exit 1
                    when any is found
  check [<scope>]   completeness (the ak-archive gate): the --links findings plus GAPs (an AC or EC no test case covers
                    or marks untestable:) and open work (none in a
                    source: code phase: it records the code, it plans nothing); exit 1 when any
  check --cover [<scope>]
                    the completeness findings plus, in a folder with tasks, each open AC or EC no open or done
                    task covers (uncovered; ak-check-tasks, the plan gate)
                    scope: <phase>, <phase>/<epic>, EP-n, <change slug> or a docs/... folder; none = all
  find <id>         current path of an id (archive included): EP-n, HR-n, CR-n, <phase>, <phase>/<epic>,
                    <slug>, <EP-n|slug>:US-n|AC-n.x|EC-n|TC-n|T<NNN>, or a bare US-n ... (every match)
  trace <id>        the id, what it belongs to (up) and what belongs to it (down)
  next-id <kind>    next free HR, EP or CR number across every local and remote branch and worktree

Id format: templates/README.md (section Ids). A project without docs/phases/ gets no phase or epic rules.
`;

// Exit: a bin's exit with its code, thrown so the output written so far is kept (and flushed) by the caller.
export class Exit extends Error {
  code: number;
  constructor(code: number) {
    super(`exit ${code}`);
    this.code = code;
  }
}

// The graph: records in file order.
//   N: { kind, key, loc, arch, folder, f7, f8, f9 }  kinds: phase epic change HR US AC EC TC T XC
//      phase: f7 status, f8 source, f9 read-at; epic and change: f7 status, f8 merged, f9 pr; the rest: f7 extra
//   E: { child, rel, parent, loc }  rels: in of tests does passes covers lists untestable
// Keys: phase = folder name; epic = EP-n (else <phase>/<folder>); change = slug; HR-n; change-scoped ids are
// <EP-n|slug>:<id>. Folder locs end in /, line locs are file:line.
export interface Node {
  t: "N";
  kind: string;
  key: string;
  loc: string;
  arch: boolean;
  folder: string;
  f7: string;
  f8: string;
  f9: string;
}
export interface Edge {
  t: "E";
  child: string;
  rel: string;
  parent: string;
  loc: string;
}
export type Rec = Node | Edge;

const SPEC_FILES = new Set(["phase.md", "requirements.md", ".change.yaml", "scope.md", "user-stories.md", "edge-cases.md", "test-cases.md", "tasks.md", "clarifications.md"]);

// A blocking question of a folder's clarifications.md: its heading (#..######, up to the next heading) with a
// "Blocks: US-n (AC-n.m, ...), ..." line and a "State: open|answered" line at column 0; open until State says answered.
// Lines in ``` fences are not read. bad: [line, why] of each tag line check reports (malformed).
export interface Question {
  line: number;
  title: string;
  blocks: { story: string; acs: string[] }[];
  open: boolean;
  at: number; // the Blocks: line
}
const BLOCKS = /^Blocks: *US-[0-9]+( *\([^)]*\))?( *, *US-[0-9]+( *\([^)]*\))?)* *$/;
export function clarQuestions(text: string | undefined): { qs: Question[]; bad: [number, string][] } {
  const qs: Question[] = [];
  const bad: [number, string][] = [];
  let cur: (Question & { state: number }) | undefined;
  let fence = false;
  const close = () => {
    if (cur?.at) {
      if (!cur.state) bad.push([cur.line, "Blocks: without a State: line (read as open)"]);
      qs.push({ line: cur.line, title: cur.title, blocks: cur.blocks, open: cur.open, at: cur.at });
    } else if (cur?.state) bad.push([cur.state, "State: without a Blocks: line"]);
  };
  textLines(text).forEach((l, i) => {
    const n = i + 1;
    if (/^```/.test(l)) fence = !fence;
    if (fence) return;
    const h = /^#{1,6}\s+(.*)$/.exec(l);
    if (h) {
      close();
      cur = { line: n, title: h[1].trim(), blocks: [], open: true, at: 0, state: 0 };
      return;
    }
    const tag = /^(Blocks|State):/.exec(l)?.[1];
    if (!tag) return;
    if (!cur) return void bad.push([n, `${tag}: line above any question heading`]);
    if (tag === "State") {
      if (cur.state) return void bad.push([n, "a second State: line in one question"]);
      cur.state = n;
      const v = l.slice(6).trim();
      if (v !== "open" && v !== "answered") bad.push([n, "State: line not read: State: open or State: answered"]);
      cur.open = v !== "answered";
      return;
    }
    if (cur.at) return void bad.push([n, "a second Blocks: line in one question"]);
    cur.at = n;
    // a malformed line still blocks (fail safe), with the stories it names; an over-long one blocks the question unread
    if (l.length > 2000) return void bad.push([n, "Blocks: line over 2000 characters, not read"]);
    if (!BLOCKS.test(l)) bad.push([n, "Blocks: line not read: Blocks: US-n (AC-n.m, ...), ..."]);
    for (const m of l.matchAll(/US-([0-9]+)(?: *\(([^()]*)\))?/g)) { // [^()]: linear on a line of unclosed "("
      const acs = (m[2] ?? "").split(",").map((a) => a.trim()).filter(Boolean);
      for (const a of acs)
        if (num(/^AC-([0-9]+)\.[0-9]+$/.exec(a)?.[1] ?? "-1") !== num(m[1])) bad.push([n, `${a} is not of US-${num(m[1])}`]);
      cur.blocks.push({ story: `US-${num(m[1])}`, acs: acs.filter((a) => /^AC-[0-9]+\.[0-9]+$/.test(a) && a.startsWith(`AC-${m[1]}.`)) });
    }
  });
  close();
  return { qs, bad };
}

// specFiles(): find docs/phases docs/changes docs/archive/{phases,changes} -type f -name <spec file>, byte-sorted
function specFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && SPEC_FILES.has(e.name)) out.push(p);
    }
  };
  for (const d of ["docs/phases", "docs/changes", "docs/archive/phases", "docs/archive/changes"]) walk(d);
  return out.sort(byteCmp);
}
const byteCmp = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

// records(file): awk's records: no trailing empty one, none at all for an empty file
function records(file: string): string[] {
  let s: string;
  try {
    s = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return s === "" ? [] : s.replace(/\n$/, "").split("\n");
}

// toks(s, re): ids matching re in s, not glued to a preceding letter or digit (a match right after the last one counts
// as at the start, as awk's cut-and-rematch loop reads it)
function toks(s: string, re: RegExp): string[] {
  const out: string[] = [];
  const g = new RegExp(re.source, "g");
  let last = 0;
  for (let m = g.exec(s); m; m = g.exec(s)) {
    const pre = m.index > last ? s[m.index - 1] : "";
    if (!/[A-Za-z0-9]/.test(pre)) out.push(m[0]);
    last = m.index + m[0].length;
  }
  return out;
}
const num = (s: string): string => String(Number(s)); // awk's s + 0 on digits

// yamlValue(line): the value after "<key>:", quotes gone, a trailing # comment and spaces cut
const cutComment = (v: string): string => v.replace(/\s*(#.*)?$/s, "");

// graph(): one pass over the spec files' facts (epic ids, statuses, listed changes), then the nodes and edges.
// closed() (TASKS_LIB): a struck line (~~...~~) that says dropped or moved to is a decision, not open work: a closed task,
// story, AC, EC or exit criterion is never open or a GAP, and an AC or EC of closed stories only is closed too
// (templates/README.md, Ids)
export function graph(): Rec[] {
  const files = specFiles();
  if (files.length === 0) return [];
  const epid = new Map<string, string>();
  const lists = new Map<string, string>();
  const lloc = new Map<string, string>();
  const pst = new Map<string, string>();
  const psrc = new Map<string, string>();
  const pat = new Map<string, string>();
  const cst = new Map<string, string>();
  const cmg = new Map<string, string>();
  const cpr = new Map<string, string>();
  const out: Rec[] = [];
  const seen = new Set<string>();

  for (const pass of [1, 2]) {
    for (const file of pass === 1 ? files.filter((f) => /\/(phase\.md|requirements\.md|\.change\.yaml)$/.test(f)) : files) {
      const lines = records(file);
      if (lines.length === 0) continue;
      // setup
      const arch = /^docs\/archive\//.test(file);
      const pre = arch ? "docs/archive/" : "docs/";
      const a = file.replace(/^docs\/(archive\/)?/, "").split("/");
      const n = a.length;
      const base = a[n - 1];
      let C = "";
      let P = "";
      let Q = "";
      let pdir = "";
      let ctype = "";
      let top = false;
      if (a[0] === "phases" && n >= 3) {
        P = a[1];
        pdir = `${pre}phases/${P}`;
        if (n >= 4) {
          C = `${pdir}/${a[2]}`;
          ctype = "epic";
          Q = epid.get(C) ?? `${P}/${a[2]}`;
          top = n === 4;
        } else {
          C = pdir;
          ctype = "phase";
          top = true;
        }
      } else if (a[0] === "changes" && n >= 3) {
        C = `${pre}changes/${a[1]}`;
        ctype = "change";
        Q = a[1];
        top = n === 3;
      }
      if (pass === 2 && ctype !== "") {
        // folders
        if (P !== "" && !seen.has(pdir)) {
          seen.add(pdir);
          out.push(nd("phase", P, `${pdir}/`, arch, pdir, pst.get(pdir) ?? "", psrc.get(pdir) ?? "", pat.get(pdir) ?? ""));
        }
        if (ctype !== "phase" && !seen.has(C)) {
          seen.add(C);
          out.push(nd(ctype, Q, `${C}/`, arch, C, cst.get(C) ?? "", cmg.get(C) ?? "", cpr.get(C) ?? ""));
          if (ctype === "epic") {
            out.push(ed(Q, "in", P, `${C}/`));
            for (const l of words(lists.get(C) ?? "")) out.push(ed(l, "lists", Q, lloc.get(C) ?? ""));
          }
        }
      }
      if (pass === 2 && base === "clarifications.md" && top && ctype !== "phase" && ctype !== "") {
        const { qs, bad } = clarQuestions(lines.join("\n"));
        for (const [ln, why] of bad) out.push(nd("QX", `${Q}:bad-${ln}`, `${file}:${ln}`, arch, C, why, "", ""));
        for (const q of qs) {
          out.push(nd("Q", `${Q}:Q@${q.line}`, `${file}:${q.line}`, arch, C, q.open ? "open" : "answered", "", ""));
          for (const b of q.blocks)
            for (const x of [b.story, ...b.acs]) out.push(ed(`${Q}:Q@${q.line}`, "blocks", `${Q}:${x}`, `${file}:${q.at}`));
        }
        continue;
      }
      let fm = false;
      let inlist = false;
      let tc = "";
      const node = (kind: string, key: string, ln: number, extra = "") =>
        out.push(nd(kind, key, `${file}:${ln}`, arch, C, extra, "", ""));
      const edge = (child: string, rel: string, parent: string, ln: number) => out.push(ed(child, rel, parent, `${file}:${ln}`));

      for (let i = 0; i < lines.length; i++) {
        const l = lines[i].replace(/\r$/, "");
        const fnr = i + 1;
        if (fnr === 1 && l === "---" && base !== ".change.yaml") {
          fm = true;
          continue;
        }
        if (fm) {
          if (l === "---") fm = false;
          else if (pass === 1) {
            // front
            let frontDone = false;
            if (ctype === "epic" && top && base === "requirements.md") {
              if (/^id:\s*EP-[0-9]+/.test(l)) epid.set(C, l.replace(/^id:\s*/, "").replace(/[^A-Z0-9-].*$/s, ""));
              if (/^changes:/.test(l)) {
                lloc.set(C, `${file}:${fnr}`);
                const v = l.replace(/^changes:\s*/, "").replace(/[\][,"']/g, " ");
                lists.set(C, `${lists.get(C) ?? ""} ${v}`);
                inlist = true;
                frontDone = true;
              } else if (inlist && /^\s+-\s/.test(l)) {
                const v = l.replace(/^\s+-\s*/, "").replace(/["']/g, "");
                lists.set(C, `${lists.get(C) ?? ""} ${v}`);
                frontDone = true;
              } else inlist = false;
            }
            if (!frontDone && ctype === "phase" && base === "phase.md" && /^(status|source|read-at):/.test(l)) {
              const v = cutComment(l.replace(/^[a-z-]+:\s*/, "").replace(/["']/g, ""));
              (/^status:/.test(l) ? pst : /^source:/.test(l) ? psrc : pat).set(C, v);
            }
          }
          continue;
        }
        if (pass === 1) {
          if (base === ".change.yaml" && top && /^(status|merged|pr):/.test(l)) {
            let v = l.replace(/^[a-z]+:\s*/, "").replace(/["']/g, "");
            const pr = /^#[0-9]+/.exec(v);
            v = /^pr:/.test(l) && pr ? pr[0] : cutComment(v); // pr: #n is a PR, not a comment
            (/^status:/.test(l) ? cst : /^pr:/.test(l) ? cpr : cmg).set(C, v);
          }
          continue;
        }
        if (ctype === "") break;
        if (base === "requirements.md" && ctype === "epic" && top && /^\s*[-*]\s+\*\*HR-[0-9]+\*\*/.test(l)) {
          const t = toks(l, /HR-[0-9]+/)[0];
          node("HR", t, fnr);
          if (epid.has(C)) edge(t, "in", epid.get(C) as string, fnr);
          continue;
        }
        if (base === "phase.md" && ctype === "phase") {
          if (/^\s*[-*]\s+\*\*HR-[0-9]+\*\*/.test(l)) node("HR", toks(l, /HR-[0-9]+/)[0], fnr);
          else if (/^\s*[-*]\s+\[\s\]/.test(l) && !closed(l)) node("XC", `${P}:exit-${fnr}`, fnr);
          continue;
        }
        if (ctype === "phase") break;
        const shut = closed(l) ? "closed" : "";
        if (base === "user-stories.md" && /^#+\s+(~~)?US-[0-9]+/.test(l)) {
          const id = `${Q}:${toks(l, /US-[0-9]+/)[0]}`;
          node("US", id, fnr, shut);
          edge(id, "in", Q, fnr);
          continue;
        }
        if ((base === "user-stories.md" || base === "scope.md") && /^\s*[-*]\s+(~~)?\*\*AC-[0-9]+\.[0-9]+\*\*/.test(l)) {
          const t = toks(l, /AC-[0-9]+\.[0-9]+/)[0];
          const s = num(t.replace(/^AC-/, "").replace(/\..*$/, ""));
          node("AC", `${Q}:${t}`, fnr, shut);
          edge(`${Q}:${t}`, "of", s === "0" ? Q : `${Q}:US-${s}`, fnr);
          continue;
        }
        if (base === "edge-cases.md" && /^\s*[-*]\s+(~~)?\*\*EC-[0-9]+\*\*/.test(l)) {
          const id = `${Q}:${toks(l, /EC-[0-9]+/)[0]}`;
          node("EC", id, fnr, shut);
          const at = l.indexOf("Stories");
          if (at >= 0) for (const u of toks(l.slice(at), /US-[0-9]+/)) edge(id, "of", `${Q}:${u}`, fnr);
          continue;
        }
        if (base === "test-cases.md") {
          // an AC or EC no test can observe (untestable: <why>, spec.verify grades it by code) is no GAP
          if (l.includes("untestable:")) for (const x of toks(l, /(AC-[0-9]+\.[0-9]+|EC-[0-9]+)/)) edge(`${Q}:${x}`, "untestable", Q, fnr);
          if (/^#+\s+TC-[0-9]+/.test(l)) {
            tc = `${Q}:${toks(l, /TC-[0-9]+/)[0]}`;
            node("TC", tc, fnr);
            continue;
          }
          if (/^##\s/.test(l)) {
            tc = "";
            continue;
          }
          if (tc !== "" && l.includes("Acceptance Criteria Covered")) {
            for (const x of toks(l, /(AC-[0-9]+\.[0-9]+|EC-[0-9]+)/)) edge(tc, "tests", `${Q}:${x}`, fnr);
            continue;
          }
        }
        if (base === "tasks.md" && taskLine(l)) {
          const id = `${Q}:${toks(l, /T[0-9]+/)[0]}`;
          node("T", id, fnr, shut || (/^\s*[-*]\s+\[[xX]\]/.test(l) ? "done" : "open"));
          for (const u of toks(l, /\[US-?[0-9]+\]/)) edge(id, "does", `${Q}:US-${num(u.replace(/[^0-9]/g, ""))}`, fnr);
          if (l.includes("[shared]")) edge(id, "does", Q, fnr);
          for (const x of toks(l, /TC-[0-9]+/)) edge(id, "passes", `${Q}:${x}`, fnr);
          for (const x of toks(l, /(AC-[0-9]+\.[0-9]+|EC-[0-9]+)/)) edge(id, "covers", `${Q}:${x}`, fnr);
        }
      }
    }
  }
  return out;
}
const nd = (kind: string, key: string, loc: string, arch: boolean, folder: string, f7: string, f8: string, f9: string): Node => ({
  t: "N",
  kind,
  key,
  loc,
  arch,
  folder,
  f7,
  f8,
  f9,
});
const ed = (child: string, rel: string, parent: string, loc: string): Edge => ({ t: "E", child, rel, parent, loc });
const words = (s: string): string[] => s.split(/[ \t\n]+/).filter(Boolean);
const dirname = (f: string): string => f.replace(/\/[^/]*$/, "");
const basename = (f: string): string => f.replace(/.*\//, "");

// tip(branch): commit id of origin/<branch>, else of <branch>; empty when neither exists
function tip(b: string): string {
  for (const ref of [`refs/remotes/origin/${b}^{commit}`, `refs/heads/${b}^{commit}`]) {
    const r = git(["rev-parse", "-q", "--verify", ref]);
    if (r.status === 0) return r.stdout.trim();
  }
  return "";
}

// A copy of an epic or change folder: this tree's, a worktree's of a feat/* branch (uncommitted too), or a feat/*
// branch's (local or origin). src: "" for this tree, else the branch it was read from.
interface Copy {
  src: string;
  dir: string;
  arch: boolean;
  read: (rel: string) => string | undefined;
  changedSince: (sha: string) => string | null;
}
// the files of a folder the status reads; the spec files are every other file but the build's own (tasks, verification)
const RELS = [".change.yaml", "4-alignment/alignment.md", "1-requirements/user-stories.md", "5-implementation/tasks.md", "requirements.md", "clarifications.md"];
// clarifications.md is no spec file: answering a question must not stale approved: (an answer that edits a story does)
const notSpec = (dir: string): string[] =>
  [".change.yaml", "clarifications.md", "5-implementation", "6-verification/verification.md", "6-verification/reviews", "6-verification/logs"].map((p) => `:(exclude)${dir}/${p}`);

// changed(cwd, sha, commit, dir): the first spec file of dir that differs between sha and commit (the working tree when
// null); "" none; null when sha is no commit here
function changed(cwd: string, sha: string, commit: string | null, dir: string): string | null {
  if (git(["-C", cwd, "cat-file", "-t", sha]).stdout.trim() !== "commit") return null;
  const r = git(["-C", cwd, "diff", "--name-only", sha, ...(commit ? [commit] : []), "--", dir, ...notSpec(dir)]);
  return r.status !== 0 ? `${dir} (git diff failed)` : (r.stdout.split("\n")[0] ?? "");
}
const fsCopy = (src: string, base: string, dir: string, arch: boolean): Copy => ({
  src,
  dir,
  arch,
  read: (rel) => {
    try {
      return fs.readFileSync(path.join(base, dir, rel), "utf8");
    } catch {
      return undefined;
    }
  },
  changedSince: (sha) => changed(base, sha, null, dir),
});

// ownBranch(yaml, dir): where a folder's work happens: its branch: key, else feat/<folder name>
const ownBranch = (y: string, dir: string): string => yamlKey(y, "branch") || `feat/${basename(dir)}`;
const FOLDER = /^(docs\/(?:changes\/[^/]+|phases\/[^/]+\/[^/]+))\/\.change\.yaml$/;

// branchCopies(root): every copy of an epic or change folder on its own feat/* branch (ownBranch; a copy another
// branch carries is stale): in the worktree of that branch, and on the branch itself, local or origin. One git grep
// per 200 commits names the .change.yaml files (a command line has a length cap) and two cat-file --batch
// calls read them, so stale branches cost no call each.
function branchCopies(root: string): Copy[] {
  const out: Copy[] = [];
  let wt = "";
  for (const l of git(["worktree", "list", "--porcelain"]).stdout.split("\n")) {
    if (l.startsWith("worktree ")) wt = l.slice(9);
    const b = l.startsWith("branch refs/heads/feat/") ? l.slice(18) : "";
    if (!b || path.resolve(wt) === path.resolve(root)) continue;
    const dirs = names(wt, "docs/changes").map((d) => `docs/changes/${d}`);
    for (const p of names(wt, "docs/phases")) dirs.push(...names(wt, `docs/phases/${p}`).map((e) => `docs/phases/${p}/${e}`));
    for (const d of dirs) {
      let y: string;
      try {
        y = fs.readFileSync(path.join(wt, d, ".change.yaml"), "utf8");
      } catch {
        continue;
      }
      if (ownBranch(y, d) === b) out.push(fsCopy(b, wt, d, false));
    }
  }
  const refs = new Map<string, string[]>(); // commit -> its feat/* ref names, local first
  for (const l of git(["for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads/feat", "refs/remotes/origin/feat"]).stdout.split("\n")) {
    const i = l.indexOf(" ");
    if (i > 0) refs.set(l.slice(0, i), [...(refs.get(l.slice(0, i)) ?? []), l.slice(i + 1)]);
  }
  const shas = [...refs.keys()];
  const hits: [string, string][] = [];
  for (let i = 0; i < shas.length; i += 200)
    for (const l of git(["grep", "-L", "-z", "-F", "-e", "\x01", ...shas.slice(i, i + 200), "--", "docs/changes/*/.change.yaml", "docs/phases/*/.change.yaml"]).stdout.split("\0")) {
      const m = /^([0-9a-f]+):(.+)$/.exec(l);
      const d = m ? FOLDER.exec(m[2]) : null;
      if (m && d) hits.push([m[1], d[1]]);
    }
  const yamls = catBatch(hits.map(([c, d]) => `${c}:${d}/.change.yaml`));
  const own: [string, string, string][] = [];
  hits.forEach(([c, d], i) => {
    const b = ownBranch(yamls[i] ?? "", d);
    const ref = (refs.get(c) ?? []).find((r) => r.replace(/^origin\//, "") === b);
    if (ref) own.push([c, d, ref]);
  });
  const blobs = catBatch(own.flatMap(([c, d]) => RELS.map((r) => `${c}:${d}/${r}`)));
  own.forEach(([c, d, ref], i) => {
    const m = new Map<string, string>();
    RELS.forEach((r, j) => {
      const v = blobs[i * RELS.length + j];
      if (v !== undefined) m.set(r, v);
    });
    out.push({ src: ref, dir: d, arch: false, read: (r) => m.get(r), changedSince: (sha) => changed(root, sha, c, d) });
  });
  return out;
}
// names(base, rel): the folder names in base/rel, byte-sorted
function names(base: string, rel: string): string[] {
  try {
    return fs
      .readdirSync(path.join(base, rel), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(byteCmp);
  } catch {
    return [];
  }
}

const textLines = (s: string | undefined): string[] => (s ? s.replace(/\n$/, "").split("\n").map((l) => l.replace(/\r$/, "")) : []);
function facts(c: Copy): Facts {
  const y = c.read(".change.yaml") ?? "";
  const k = (key: string) => yamlKey(y, key);
  return {
    arch: c.arch,
    stored: k("status"),
    open: clarQuestions(c.read("clarifications.md")).qs.filter((q) => q.open).length,
    approved: k("approved"),
    pr: k("pr"),
    merged: k("merged"),
    baseline: k("baseline"),
    aligned: c.read("4-alignment/alignment.md") !== undefined,
    stories: c.read("1-requirements/user-stories.md") !== undefined,
    progress: progressSteps(textLines(c.read("5-implementation/tasks.md"))).map(([s, r]): [string, string] => [s, r]),
    changedSince: c.changedSince,
  };
}

// delivery(root): when a folder's work merged (the branches as ak-git reads them: development, else origin/HEAD, else
// the first git.branches.protected name, else main; production, else main), from its merged: line, else the commit of
// the development branch that merged its pr: a GitHub PR (pr: n or #n) whose squash subject ends in (#n); a GitLab MR
// (pr: !n) whose subject ends in (!n) (squash) or whose body has "See merge request <path>!n" (merge commit). Offline.
function delivery(root: string) {
  const dev = devBranch(root);
  const prod = kitString(root, "git", "branches", "production") || "main";
  const devc = tip(dev);
  const prodc = tip(prod);
  let sq: Map<string, string> | undefined;
  const squash = (p: string): string => {
    if (!sq) {
      sq = new Map();
      if (devc !== "") {
        let h = "";
        for (let l of git(["log", "--format=%x01%H%x09%s%n%b", devc]).stdout.split("\n")) {
          let k = "";
          if (l.startsWith("\x01")) {
            const tab = l.indexOf("\t");
            h = l.slice(1, tab);
            l = l.slice(tab + 1);
            const m = /\([#!][0-9]+\)$/.exec(l);
            if (m) k = m[0][1] + num(m[0].slice(2, -1));
          } else if (/^See merge request \S+![0-9]+\s*$/.test(l)) k = `!${num(l.trimEnd().replace(/.*!/, ""))}`;
          if (k !== "" && !sq.has(k)) sq.set(k, h);
        }
      }
    }
    return sq.get((p.startsWith("!") ? "!" : "#") + num(p.replace(/^[#!]/, ""))) ?? "";
  };
  const anc = new Map<string, boolean>();
  const ancestor = (m: string, c: string): boolean => {
    const k = `${m} ${c}`;
    if (!anc.has(k)) anc.set(k, git(["merge-base", "--is-ancestor", m, c]).status === 0);
    return anc.get(k) === true;
  };
  const deliver = (m: string, p: string): Delivery => {
    if (m === "" && p !== "") {
      if (!/^[#!]?[0-9]+$/.test(p)) return { word: "", note: `pr: ${p} is not a PR number (n, #n) or an MR number (!n)` };
      m = squash(p);
      const n = p.replace(/^[#!]/, "");
      if (m === "")
        return {
          word: "",
          note: `pr: ${p} has no commit ending ${p.startsWith("!") ? `(!${n}) or saying See merge request <path>!${n}` : `(#${n})`} in ${dev}; a merged: <sha> line resolves it`,
        };
    }
    if (m === "") return { word: "", note: "" };
    if (!/^[0-9a-fA-F]+$/.test(m) || m.length < 7) return { word: "", note: `merged: ${m} is not a commit id` };
    if (prodc !== "" && ancestor(m, prodc)) return { word: "released", note: "" };
    if (devc !== "" && ancestor(m, devc)) return { word: "done", note: "" };
    return { word: "", note: `merged: ${m} is not in ${dev}` };
  };
  return { dev, prod, devc, prodc, deliver };
}

// A piece: an epic or change folder with its status, from the copy that has come furthest (weight; on a tie the first
// with a .change.yaml, this tree's before a branch's).
interface Piece {
  kind: string;
  key: string;
  dir: string;
  arch: boolean;
  tree: boolean; // this tree has the folder
  doc: string; // an epic of a source: code phase: its read-at, else ""
  s: Status;
  c: Copy;
}

// survey(root, tsv): the graph and every piece. --tsv reads this tree's copies only (the ak-archive gate).
function survey(root: string, tsv: boolean) {
  const del = delivery(root);
  const g = graph();
  const rat = new Map<string, string>();
  const pieces = new Map<string, Piece>();
  const order: Piece[] = [];
  const extra = new Map<string, Copy[]>();
  if (!tsv) for (const c of branchCopies(root)) extra.set(c.dir, [...(extra.get(c.dir) ?? []), c]);
  const put = (kind: string, key: string, dir: string, arch: boolean, tree: boolean, doc: string, copies: Copy[]) => {
    let best: Piece | undefined;
    let top = -1;
    for (const c of copies) {
      const s = folderStatus(facts(c), del.deliver);
      const wt = weight(s) + (c.read(".change.yaml") === undefined ? 0 : 0.25); // a tie goes to a copy with .change.yaml
      if (wt > top) [best, top] = [{ kind, key, dir, arch, tree, doc, s, c }, wt];
    }
    if (!best) return;
    order.push(best);
    if (!pieces.has(key) || !arch) pieces.set(key, best); // a live folder wins over an archived one of the same key
  };
  for (const r of g) {
    if (r.t !== "N") continue;
    if (r.kind === "phase" && r.f8 === "code") rat.set(r.folder, r.f9 === "" ? "no read-at" : r.f9.slice(0, 12));
    if (r.kind !== "epic" && r.kind !== "change") continue;
    const doc = r.kind === "epic" && !r.arch ? (rat.get(dirname(r.folder)) ?? "") : "";
    put(r.kind, r.key, r.folder, r.arch, true, doc, [fsCopy("", ".", r.folder, r.arch), ...(r.arch || doc ? [] : (extra.get(r.folder) ?? []))]);
  }
  const known = new Set(order.map((p) => (p.kind === "change" ? `docs/changes/${p.key}` : p.dir)));
  for (const [dir, copies] of extra)
    if (dir.startsWith("docs/changes/") && !known.has(dir)) put("change", basename(dir), dir, false, false, "", copies);
  return { del, g, pieces, order };
}

// pieceBranch(p, yaml): the branch ready hands out: the branch: key, else the branch the copy was read on, else
// feat/<folder name>
const pieceBranch = (p: Piece, y: string): string =>
  yamlKey(y, "branch") || (p.c.src ? p.c.src.replace(/^origin\//, "") : `feat/${basename(p.dir)}`);
// unsafe(p, check): the keys (branch, id, dir) of the values ready would hand out that fail safeBranch or safeName;
// such a piece is never listed by ready, and status names the keys (never the values). check: run git check-ref-format.
function unsafe(p: Piece, check: boolean): string[] {
  const b = pieceBranch(p, p.c.read(".change.yaml") ?? "");
  return [!safeBranch(b, check) && "branch", !safeName(p.key) && "id", !safeName(p.dir) && "dir"].filter((k): k is string => k !== false);
}

// status(tsv): phases -> epics -> changes, each folder with its status (section Status list of the ak-spec README)
function status(root: string, tsv: boolean, o: string[]): void {
  const { del, g, pieces, order } = survey(root, tsv);
  if (tsv) {
    const pr = new Map<string, string>();
    for (const r of g) if (r.t === "N" && (r.kind === "epic" || r.kind === "change")) pr.set(r.folder, r.f9);
    // the state of a key's live folder on every row of the key (an archived twin of a live change too)
    const row = (p: Piece) => {
      const q = pieces.get(p.key) ?? p;
      return `${p.kind}\t${p.kind === "change" ? p.key : p.dir}\t${q.doc ? `documented @ ${q.doc}` : tsvState(q.s)}\t${pr.get(p.dir) ?? ""}`;
    };
    for (const p of order) if (p.kind === "change") o.push(row(p));
    for (const p of order) if (p.kind === "epic") o.push(row(p));
    return;
  }
  const po: string[] = [];
  const pst = new Map<string, string>();
  const up = new Map<string, string>();
  const ns = new Map<string, number>();
  const lst = new Map<string, string[]>();
  const listed = new Set<string>();
  for (const r of g) {
    if (r.t === "N") {
      if (r.kind !== "phase") continue;
      if (!pst.has(r.key)) {
        po.push(r.key);
        pst.set(r.key, "archived");
      }
      if (!r.arch) pst.set(r.key, r.f7 === "" ? "no status" : r.f7);
    } else {
      if (r.rel === "in") {
        up.set(r.child, r.parent);
        if (r.child.includes(":")) ns.set(r.parent, (ns.get(r.parent) ?? 0) + 1);
      }
      if (r.rel === "lists") {
        lst.set(r.parent, [...(lst.get(r.parent) ?? []), r.child]);
        listed.add(r.child);
      }
    }
  }
  const line = (k: string) => {
    const p = pieces.get(k);
    if (!p) return "no such change";
    const n = ns.get(k) ?? 0;
    const u = p.doc || p.arch || isDone(p.s.word) || p.s.word === "wont-do" ? [] : unsafe(p, false);
    const extra = [...(p.c.src ? [`branch ${p.c.src}`] : []), ...(u.length ? [`unsafe ${u.join(", ")}: not listed by ready`] : [])];
    const text = p.doc ? `documented @ ${p.doc}` : show(p.s, extra);
    return p.tree ? `${text}, ${n} ${n === 1 ? "story" : "stories"}` : text;
  };
  const epics = order.filter((p) => p.kind === "epic");
  for (const p of po) {
    o.push(`${p} [${pst.get(p)}]`);
    for (const e of epics) {
      if (up.get(e.key) !== p) continue;
      o.push(`  ${e.key}${/^EP-/.test(e.key) ? ` ${basename(e.dir)}` : ""}: ${line(e.key)}`);
      for (const c of lst.get(e.key) ?? []) o.push(`    ${c}: ${line(c)}`);
    }
  }
  const changes = order.filter((p) => p.kind === "change");
  let h = 0;
  for (const c of changes) {
    if (listed.has(c.key) || c.arch) continue;
    if (!h++) o.push(po.length ? "changes without an epic" : "changes");
    o.push(`  ${c.key}: ${line(c.key)}`);
  }
  if (!po.length && !changes.length) {
    o.push("status: no docs/phases/ or docs/changes/ folders");
    return;
  }
  if (del.devc === "") o.push(`note: development branch ${del.dev} not found (no origin/${del.dev} or ${del.dev}); nothing counts Done`);
  if (del.prodc === "") o.push(`note: production branch ${del.prod} not found (no origin/${del.prod} or ${del.prod}); nothing counts Released`);
}

// ready(json): the pieces to build now: Selected for Development, every dependency Done (a change's depends: ids, an
// epic's Depends on: line and depends:), neither taken nor blocked; then why each other approved piece waits.
function ready(root: string, json: boolean, o: string[]): void {
  const { pieces, order } = survey(root, false);
  const all = [...pieces.values()];
  // dep(id): the piece an id names: EP-n, CR-n (its CR-n-<name> folder), a change slug or <phase>/<epic>
  const dep = (id: string): Piece | undefined =>
    pieces.get(id) ??
    all.find((p) => (p.kind === "change" && /^CR-[0-9]+$/.test(id) && p.key.startsWith(`${id}-`)) || (p.kind === "epic" && p.dir.endsWith(`/${id}`)));
  const list: { id: string; dir: string; branch: string; title: string; approved: string }[] = [];
  const waits: string[] = [];
  for (const p of order) {
    if (p.arch || p.doc || pieces.get(p.key) !== p) continue;
    const y = p.c.read(".change.yaml") ?? "";
    const approved = yamlKey(y, "approved");
    const w = p.s.word;
    if (approved === "" || isDone(w) || w === "wont-do") continue;
    if (unsafe(p, true).length) continue; // its branch, id or dir would be pasted into a command: status names it
    const req = p.kind === "epic" ? (p.c.read("requirements.md") ?? "") : "";
    const ids = yamlKey(y, "depends")
      .split(/[\s,[\]]+/)
      .filter((x) => x && x !== "none");
    for (const l of textLines(req)) if (/^[\s*_-]*Depends on[*_]*:/.test(l)) ids.push(...toks(l, /(EP|CR)-[0-9]+/));
    let why = "";
    if (w === "blocked") why = show({ ...p.s, details: [] });
    else if (rank(w) >= rank("in-progress")) why = `taken (${NAME[w]})`;
    else if (w !== "selected-for-development") why = p.s.details.find((d) => d.startsWith("appro")) ?? NAME[w];
    else
      for (const id of new Set(ids)) {
        const d = dep(id);
        if (!d) why = `depends on ${id} (no such id)`;
        else if (!d.doc && !isDone(d.s.word)) why = `depends on ${d.key} (${NAME[d.s.word]})`;
        if (why) break;
      }
    if (why) {
      waits.push(`waits  ${p.key}  ${p.dir}/  ${why}`);
      continue;
    }
    const branch = pieceBranch(p, y);
    const head = /^# +(?:Epic: *)?(.+)$/m.exec(req)?.[1].trim() ?? "";
    const desc = description(y);
    list.push({ id: p.key, dir: p.dir, branch, title: (p.kind === "epic" ? head || desc : desc) || p.key, approved });
  }
  if (json) {
    o.push(JSON.stringify(list));
    return;
  }
  for (const r of list) o.push(`ready  ${r.id}  ${r.dir}/  ${r.branch}`);
  if (!list.length) o.push("ready: nothing is ready");
  o.push(...waits);
}
// questions(scope, json): every open blocking question of the live folders not Done or Won't Do (their copy that has
// come furthest, as status reads it), grouped phase -> epic -> change -> story. Exit 0 either way.
function questions(root: string, prefix: string, json: boolean, o: string[]): void {
  const { g, pieces, order } = survey(root, false);
  const up = new Map<string, string>();
  const lister = new Map<string, string>();
  const phases: string[] = [];
  for (const r of g)
    if (r.t === "N") {
      if (r.kind === "phase" && !phases.includes(r.key)) phases.push(r.key);
    } else if (r.rel === "in") up.set(r.child, r.parent);
    else if (r.rel === "lists" && !lister.has(r.child)) lister.set(r.child, r.parent);
  const rows: { at: number[]; q: Question; p: Piece; phase: string; epic: string }[] = [];
  for (const p of order) {
    if (p.arch || p.doc || pieces.get(p.key) !== p || isDone(p.s.word) || p.s.word === "wont-do") continue;
    const epic = p.kind === "epic" ? p.key : (lister.get(p.key) ?? "");
    const phase = epic ? (up.get(epic) ?? "") : "";
    const e = pieces.get(epic);
    if (![`${p.dir}/`, e ? `${e.dir}/` : "", phase ? `docs/phases/${phase}/` : ""].some((x) => x && x.startsWith(prefix))) continue;
    const at = [phase ? phases.indexOf(phase) : phases.length, e ? order.indexOf(e) : order.length, p === e ? -1 : order.indexOf(p)]; // an epic's own first
    for (const q of clarQuestions(p.c.read("clarifications.md")).qs) if (q.open) rows.push({ at, q, p, phase, epic });
  }
  rows.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2]);
  const file = (p: Piece) => `${p.dir}/clarifications.md`;
  if (json) {
    const list = rows.map(({ q, p, phase, epic }) => ({
      phase,
      epic,
      change: p.key,
      dir: p.dir,
      branch: p.c.src,
      file: file(p),
      line: q.line,
      question: q.title,
      blocks: q.blocks,
    }));
    o.push(JSON.stringify(list));
    return;
  }
  if (!rows.length) {
    o.push(`questions: no open blocking question in ${prefix}`);
    return;
  }
  let head = "";
  for (let i = 0; i < rows.length; ) {
    const { p, phase, epic } = rows[i];
    const piece = rows.filter((r) => r.p === p);
    i += piece.length;
    const top = phase || (phases.length ? "changes without an epic" : "changes");
    const pad = phase ? "  " : "";
    const ep = phase ? `${epic}${/^EP-/.test(epic) ? ` ${basename(pieces.get(epic)?.dir ?? "")}` : ""}` : "";
    if (head !== `${top}\0${ep}`) {
      if (!head.startsWith(`${top}\0`)) o.push(top);
      if (phase) o.push(`  ${ep}`);
      head = `${top}\0${ep}`;
    }
    o.push(`${pad}  ${p.key}${p.c.src ? ` (branch ${p.c.src})` : ""}`);
    const stories = [...new Set(piece.flatMap((r) => (r.q.blocks.length ? r.q.blocks.map((b) => b.story) : ["(no story)"])))];
    stories.sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
    for (const st of stories) {
      o.push(`${pad}    ${st}`);
      for (const { q } of piece) {
        const b = q.blocks.find((x) => x.story === st);
        if (!b && !(st === "(no story)" && !q.blocks.length)) continue;
        o.push(`${pad}      ${file(p)}:${q.line}  ${q.title}${b?.acs.length ? `  (${b.acs.join(", ")})` : ""}`);
      }
    }
  }
}

// description(yaml): the description: value; a JSON-quoted one (ak-create-feature-branch writes it so) decoded
function description(y: string): string {
  const raw = /^description:[ \t]*(.*)$/m.exec(y)?.[1] ?? "";
  const q = /^"((?:[^"\\]|\\.)*)"/.exec(raw);
  if (q)
    try {
      return JSON.parse(`"${q[1]}"`) as string;
    } catch {
      // not JSON: read as any other key
    }
  return yamlKey(y, "description");
}

// scopePrefix(scope): the docs/ folder prefix a check is limited to
function scopePrefix(scope: string, fail: (m: string) => never): string {
  const s = scope.replace(/\/$/, "");
  if (s.includes("..")) fail(`scope '${scope}' must not contain ..`);
  if (s === "") return "docs/";
  if (s.startsWith("docs/") && isDir(s)) return `${s}/`;
  if (/^EP-[0-9]+$/.test(s)) {
    const r = graph().find((x): x is Node => x.t === "N" && x.kind === "epic" && x.key === s && !x.arch);
    if (!r) fail(`no live epic ${s}`);
    return r.loc;
  }
  if (isDir(`docs/phases/${s}`)) return `docs/phases/${s}/`;
  if (isDir(`docs/changes/${s}`)) return `docs/changes/${s}/`;
  fail(`unknown scope '${scope}' (a phase, <phase>/<epic>, EP-n or a change slug under docs/)`);
}
const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// check(scope, links, cover): the findings of a mode; 1 when any
function check(scope: string, links: boolean, cover: boolean, o: string[]): number {
  const K: string[] = [];
  const key: string[] = [];
  const L: string[] = [];
  const X: string[] = [];
  const F: string[] = [];
  const R: boolean[] = [];
  const D: string[] = [];
  const Xk = new Map<string, string>();
  const has = new Set<string>();
  const kindof = new Map<string, string>();
  const hasT = new Set<string>();
  const code = new Set<string>();
  const dn = new Map<string, number>();
  const dl = new Map<string, string>();
  const edges: Edge[] = [];
  const cnt = (m: Map<string, number>, k: string) => m.get(k) ?? 0;
  const inc = (m: Map<string, number>, k: string) => m.set(k, cnt(m, k) + 1);
  const out = new Map<string, number>(); // child \0 rel
  const inn = new Map<string, number>(); // parent \0 rel
  const up = new Map<string, string>();
  let phases = false;
  for (const r of graph()) {
    if (r.t === "N") {
      K.push(r.kind);
      key.push(r.key);
      L.push(r.loc);
      X.push(r.f7);
      F.push(r.folder);
      Xk.set(r.key, r.f7);
      has.add(r.key);
      kindof.set(r.key, r.kind);
      if (r.kind === "T") hasT.add(r.folder);
      if (r.kind === "phase") {
        phases = true;
        if (r.f8 === "code") code.add(r.folder);
      }
      R.push(code.has(dirname(r.folder))); // a phase written from code is a record: no open work, no GAP
      let d = "";
      if (r.kind === "HR" || (r.kind === "epic" && /^EP-/.test(r.key))) d = r.key;
      else if (r.kind === "change") d = /^CR-[0-9]+/.exec(r.key)?.[0] ?? "";
      else if (r.kind !== "phase" && r.kind !== "XC") d = `${r.folder}\x1c${r.key}`;
      D.push(d);
      if (d !== "") {
        inc(dn, d);
        dl.set(d, `${dl.get(d) ?? ""} ${r.loc}`);
      }
    } else {
      edges.push(r);
      inc(out, `${r.child}\0${r.rel}`);
      inc(inn, `${r.parent}\0${r.rel}`);
      if (r.rel === "in") up.set(r.child, r.parent);
    }
  }
  const counts = new Map<string, number>();
  let total = 0;
  const emit = (t: string, k: string, l: string, m: string) => {
    if (!l.startsWith(scope) || /^docs\/archive\//.test(l)) return;
    if (links && t !== "orphan" && t !== "dup" && t !== "unknown" && t !== "malformed") return; // a GAP is a missing test case: unfinished, not broken
    o.push(`${t.padEnd(7)} ${k}  ${l}  ${m}`);
    inc(counts, t);
    total++;
  };
  const live = new Map<string, number>();
  const nof = new Map<string, number>();
  const cof = new Map<string, number>();
  const cov = new Set<string>();
  for (const e of edges) {
    if (e.rel === "does" && Xk.get(e.child) !== "closed") inc(live, e.parent); // a closed task does not count as a task of the story
    if (e.rel === "of") {
      inc(nof, e.child);
      if (Xk.get(e.parent) === "closed") inc(cof, e.child);
    }
    if (e.rel === "covers" && Xk.get(e.child) !== "closed") cov.add(e.parent);
    const miss = e.rel === "lists" ? e.child : e.parent;
    if (!has.has(miss)) emit("unknown", e.rel === "lists" ? e.parent : e.child, e.loc, `${e.rel} ${miss}: no such id`);
  }
  const allClosed = (id: string) => cnt(nof, id) > 0 && cnt(cof, id) === cnt(nof, id);
  for (let i = 0; i < K.length; i++) {
    const k = K[i];
    const id = key[i];
    const o1 = (rel: string) => cnt(out, `${id}\0${rel}`) > 0;
    if (D[i] !== "" && cnt(dn, D[i]) > 1) emit("dup", id, L[i], `id defined more than once:${dl.get(D[i])}`);
    if (k === "HR" && !o1("in")) emit("orphan", id, L[i], "high-level requirement without an epic (no id: EP-n in its requirements.md)");
    if (k === "epic" && !/^EP-/.test(id)) emit("orphan", id, L[i], "epic folder without requirements.md front matter id: EP-n");
    if (k === "US") {
      const c = up.get(id) ?? "";
      if (phases && !/^EP-[0-9]+$/.test(c) && !(kindof.get(c) === "change" && cnt(out, `${c}\0lists`) > 0))
        emit("orphan", id, L[i], `story without an epic (no epic lists change ${c} in its changes:)`);
      if (!cnt(live, id) && !R[i] && X[i] !== "closed") emit("open", id, L[i], "story has no task");
    }
    const acec = k === "AC" || k === "EC";
    if (acec && !cnt(inn, `${id}\0tests`) && !o1("untestable") && !R[i] && X[i] !== "closed" && !allClosed(id))
      emit("gap", id, L[i], "GAP: no test case covers it");
    if (cover && acec && hasT.has(F[i]) && !cov.has(id) && !R[i] && X[i] !== "closed" && !allClosed(id)) emit("uncovered", id, L[i], "no task covers it");
    if (k === "TC" && !o1("tests")) emit("orphan", id, L[i], "test case covers no AC or EC");
    if (k === "T" && !o1("does")) emit("orphan", id, L[i], "task tagged neither [US-n] nor [shared]");
    if (k === "T" && X[i] === "open") emit("open", id, L[i], "task not done");
    if (k === "XC") emit("open", id, L[i], "exit criterion not ticked");
    if (k === "QX") emit("malformed", id, L[i], X[i]);
  }
  if (!total) {
    o.push(`${links ? "check --links: no structural finding in " : "check: nothing open in "}${scope}`);
    return 0;
  }
  o.push(`${links ? "check --links: " : "check: "}${total} finding(s) in ${scope}:${[...counts].map(([t, n]) => ` ${t} ${n}`).join("")}`);
  return 1;
}

// match(q, g): the nodes an id names (find and trace share it)
function match(q: string, g: Rec[]): Node[] {
  const bare = /^(US-|AC-|EC-|TC-|T[0-9])/.test(q);
  return g.filter(
    (r): r is Node =>
      r.t === "N" &&
      (r.key === q ||
        (bare && r.key.endsWith(`:${q}`)) ||
        (r.kind === "change" && /^CR-[0-9]+$/.test(q) && r.key.startsWith(`${q}-`)) ||
        (r.kind === "epic" && q.includes("/") && r.folder.endsWith(`/${q}`))),
  );
}

function trace(roots: string[], g: Rec[], o: string[]): void {
  const loc = new Map<string, string>();
  const par = new Map<string, string[]>();
  const kid = new Map<string, string[]>();
  for (const r of g) {
    if (r.t === "N") {
      if (!loc.has(r.key) || !r.arch) loc.set(r.key, r.loc);
    } else {
      par.set(r.child, [...(par.get(r.child) ?? []), r.parent]);
      kid.set(r.parent, [...(kid.get(r.parent) ?? []), r.child]);
    }
  }
  const walk = (map: Map<string, string[]>, title: string) => {
    const seen = new Set(roots);
    const q = [...seen];
    let n = 0;
    o.push(title);
    for (let h = 0; h < q.length; h++) {
      for (const a of map.get(q[h]) ?? []) {
        if (seen.has(a)) continue;
        seen.add(a);
        q.push(a);
        o.push(`  ${a}  ${loc.get(a) ?? ""}`);
        n++;
      }
    }
    if (!n) o.push("  (none)");
  };
  for (const x of new Set(roots)) o.push(`${x}  ${loc.get(x) ?? ""}`);
  walk(par, "up:");
  walk(kid, "down:");
}

// nextId(kind): next free HR, EP or CR number across every local and remote branch and worktree
function nextId(kind: string, root: string, fail: (m: string) => never): string {
  if (!/^(HR|EP|CR)$/.test(kind)) fail("next-id takes HR, EP or CR");
  const dirs = ["docs/phases", "docs/changes", "docs/archive"];
  const text: string[] = [];
  const refs = git(["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"]).stdout.split("\n").filter(Boolean);
  for (const ref of refs) {
    text.push(git(["ls-tree", "-r", "--name-only", ref, "--", ...dirs]).stdout);
    text.push(git(["grep", "-h", "-I", "-o", "-w", "-E", `${kind}-[0-9]+`, ref, "--", ...dirs]).stdout);
    text.push(ref);
  }
  const wts = new Set(
    git(["worktree", "list", "--porcelain"])
      .stdout.split("\n")
      .filter((l) => l.startsWith("worktree "))
      .map((l) => l.slice(9)),
  );
  wts.add(root);
  const walk = (p: string) => {
    text.push(p);
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const c = `${p}/${e.name}`;
      if (e.isDirectory()) walk(c);
      else {
        text.push(c);
        if (!e.isFile()) continue;
        try {
          const s = fs.readFileSync(c, "utf8");
          if (!s.includes("\0")) text.push(s); // grep -I: a binary file has no ids
        } catch {
          // unreadable: grep skips it too
        }
      }
    }
  };
  for (const wt of [...wts].sort(byteCmp)) for (const d of dirs) if (isDir(path.join(wt, d))) walk(`${wt}/${d}`);
  let max = 0n;
  const re = new RegExp(`(?<![A-Za-z0-9_])${kind}-([0-9]+)(?![A-Za-z0-9_])`, "g");
  for (const t of text) for (const m of t.matchAll(re)) if (BigInt(m[1]) > max) max = BigInt(m[1]);
  return `${kind}-${max + 1n}`;
}

// roadmap(argv): ak-roadmap run in the current directory's checkout: { out, err, code }. The cwd moves to its root.
export function roadmap(argv: string[]): { out: string; err: string; code: number } {
  const o: string[] = [];
  const e: string[] = [];
  const fail = (m: string): never => {
    e.push(`Error: ${m}`);
    throw new Exit(2);
  };
  let code = 0;
  try {
    // questions <absolute CHANGE_DIR>: the checkout that holds it (a change worktree too), its folder relative to it
    const at = argv[0] === "questions" ? argv.slice(1).find((a) => path.isAbsolute(a)) : undefined;
    const top = git([...(at ? ["-C", at] : []), "rev-parse", "--show-toplevel"]);
    const root = top.status === 0 ? top.stdout.replace(/\n+$/, "") : shellPwd();
    try {
      process.chdir(root);
    } catch {
      fail(`cannot enter ${root}`);
    }
    const [cmd = "", a1 = "", a2 = ""] = argv;
    switch (cmd) {
      case "status":
        status(root, a1 === "--tsv", o);
        break;
      case "ready":
        ready(root, a1 === "--json", o);
        break;
      case "questions": {
        const json = argv.includes("--json");
        const scope = argv.slice(1).find((a) => a !== "--json") ?? "";
        questions(root, scopePrefix(at ? path.relative(root, at) : scope, fail), json, o);
        break;
      }
      case "check": {
        const links = a1 === "--links";
        const cover = a1 === "--cover";
        const prefix = scopePrefix(links || cover ? a2 : a1, fail);
        if (!isDir("docs/phases") && !isDir("docs/changes") && !isDir("docs/archive")) {
          o.push("check: no docs/phases/ or docs/changes/ folders; nothing to check");
          break;
        }
        code = check(prefix, links, cover, o);
        break;
      }
      case "find":
      case "trace": {
        if (!a1) fail(`${cmd} needs an id`);
        const g = graph();
        const hits = match(a1, g);
        if (!hits.length) {
          e.push(`${cmd}: no ${a1} under docs/`);
          throw new Exit(1);
        }
        if (cmd === "find") for (const h of hits) o.push(`${h.key}\t${h.loc}`);
        else trace(hits.map((h) => h.key), g, o);
        break;
      }
      case "next-id":
        o.push(nextId(a1, root, fail));
        break;
      case "-h":
      case "--help":
      case "help":
        return { out: USAGE, err: "", code: 0 };
      default:
        return { out: "", err: USAGE, code: 2 };
    }
  } catch (x) {
    if (!(x instanceof Exit)) throw x;
    code = x.code;
  }
  const lines = (a: string[]) => a.map((l) => `${l}\n`).join("");
  return { out: lines(o), err: lines(e), code };
}

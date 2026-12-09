// Usage: ak-archive phase <phase> | epic <phase>/<epic> | change <slug> | <folder path | id> | plan [<scope>] |
//   apply <scope> | show <id> [<file>]
// Archiving: gate (a change or epic work is merged, Done or Released; ak-roadmap check, the completeness mode, of the
// folder finds nothing; an epic's changes and a phase's epics are archived; no override) -> every destination free ->
// all-or-nothing git mv into docs/archive/ (mirrors docs/phases/ and docs/changes/) -> archived: <date> in the yaml.
// Stages, never commits.
// plan reports ready and blocked items bottom-up; apply archives the ready ones. show is the one sanctioned reader of
// docs/archive/ for agents, run only when the user asks.
import * as fs from "node:fs";
import * as path from "node:path";
import { git, run, shellPwd } from "../lib.ts";
import { Exit, roadmap } from "./_roadmap.ts";

const USAGE = `Usage: ak-archive <command>

  change <slug>           docs/changes/<slug>/        -> docs/archive/changes/<slug>/
  epic <phase>/<epic>     docs/phases/<phase>/<epic>/ -> docs/archive/phases/<phase>/<epic>/
                          only after every change its requirements.md lists (changes:) is archived, and, for
                          epic work (its own .change.yaml), once merged like a change
  <folder path | id>      a docs/changes/<slug>, docs/phases/<phase> or docs/phases/<phase>/<epic> folder (relative
                          to the current directory or absolute), or an id ak-roadmap find knows (<slug>, CR-n,
                          EP-n, <phase>, <phase>/<epic>): archived as the change, epic or phase it names
  phase <phase>           what is left in docs/phases/<phase>/ (phase.md and other files) -> docs/archive/phases/<phase>/
                          only after every epic (a subfolder with requirements.md) of the phase is archived;
                          other subfolders move with it, ignored untracked files stay
                          A phase whose phase.md says source: code (phase 0) and its epics are never archived.
  plan [<scope>]          what is ready to archive and what blocks the rest, bottom-up (changes, epics, phases); no
                          scope = everything, else a folder path or id as above (a phase or epic takes its epics and
                          the changes they list). Exit 1 when anything is blocked
  apply <scope>           plan, then archive every ready item of it in that order; a blocked item and the epic and
                          phase above it stay. Exit 1 when anything is blocked
  show <id> [<file>]      print archived work: the folder's file list and main document, one <file> of it, or the
                          block that defines the id (ids as in ak-roadmap find)

Gate, all of it reported at once, no override: a change, and an epic with its own .change.yaml, is merged
(ak-roadmap status: Done or Released; a release is not required); \`ak-roadmap check\` of the folder finds nothing;
an epic's listed changes and a phase's epics are archived. Open items are finished, moved on or dropped by the user. The moves are staged, not committed.

Report (plan, and a refused archive): one header per item, then one line per finding:
  ready|blocked|skip  change|epic|phase  <name>  <folder>/
    <kind>  <id>  <path>  <message>      kind: unmerged open gap orphan unknown dup child
`;

const say = (s: string) => process.stdout.write(`${s}\n`);
function fail(m: string): never {
  process.stderr.write(`Error: ${m}\n`);
  throw new Exit(1);
}
function usage2(): never {
  process.stderr.write(USAGE);
  throw new Exit(2);
}

let DELIV = ""; // ak-roadmap status --tsv, read once before anything moves
const MOVED: string[] = []; // folders this run moved: their staged renames are not uncommitted changes of the folder above them

const stdoutOf = (...argv: string[]): string => roadmap(argv).out.replace(/\n+$/, "");
const isDir = (p: string) => stat(p)?.isDirectory() ?? false;
const isFile = (p: string) => stat(p)?.isFile() ?? false;
function stat(p: string): fs.Stats | undefined {
  try {
    return fs.statSync(p);
  } catch {
    return undefined;
  }
}
const byteCmp = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));
// subdirs(dir): the folders a <dir>/*/ glob names (no dotfolders), sorted
function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => !n.startsWith(".") && isDir(`${dir}/${n}`))
      .sort(byteCmp);
  } catch {
    return [];
  }
}
const lines = (s: string): string[] => (s === "" ? [] : s.split("\n"));

// codePhase(phase): its phase.md says source: code (phase 0, the living record of the system) in its front matter
function codePhase(phase: string): boolean {
  let s: string;
  try {
    s = fs.readFileSync(`docs/phases/${phase}/phase.md`, "utf8");
  } catch {
    return false;
  }
  const ls = s.replace(/\n$/, "").split("\n").map((l) => l.replace(/\r$/, ""));
  if (ls[0] !== "---") return false;
  for (const l of ls.slice(1)) {
    if (l === "---") break;
    if (/^source:\s*["']?code["']?\s*(#.*)?$/.test(l)) return true;
  }
  return false;
}

// epicKey(folder): the key ak-roadmap gives the epic folder docs/phases/<phase>/<epic>
function epicKey(folder: string): string {
  for (const l of lines(stdoutOf("find", folder.replace(/^docs\/phases\//, "")))) {
    const [k, loc] = l.split("\t");
    if (loc === `${folder}/`) return k;
  }
  return "";
}

// listed(<phase>/<epic>): the live changes the epic lists (changes:)
function listed(epic: string): string[] {
  const out: string[] = [];
  let down = false;
  for (const l of lines(stdoutOf("trace", epicKey(`docs/phases/${epic}`)))) {
    if (/^down:/.test(l)) {
      down = true;
      continue;
    }
    const [k, loc] = l.trim().split(/\s+/);
    if (down && /^docs\/changes\/[^/]+\/$/.test(loc ?? "") && k && fs.existsSync(`docs/changes/${k}`)) out.push(k);
  }
  return out;
}

const pad10 = (k: string) => k.padEnd(10);

// findings(kind, name): what keeps the item from archiving, one "<kind>  <id>  <path>  <message>" line each
function findings(kind: string, name: string): string[] {
  const src = kind === "change" ? `docs/changes/${name}` : `docs/phases/${name}`;
  const k = kind === "change" ? name : src;
  const own = kind === "phase" ? `${src}/` : ""; // a phase's own lines; its epics report theirs
  const out: string[] = [];
  // delivery: a change, and an epic with its own .change.yaml (epic work, ak-create-feature-branch --epic)
  if (kind === "change" || (kind === "epic" && isFile(`${src}/.change.yaml`))) {
    const row = lines(DELIV)
      .map((l) => l.split("\t"))
      .find((f) => f[0] === kind && f[1] === k);
    // the state column: the stored word of the status list, with the delivery note in parentheses when a pr: or
    // merged: line does not count
    const st = row?.[2] ?? "";
    let pr = row?.slice(3).join("\t") ?? "";
    pr = pr.startsWith("!") ? ` (MR ${pr})` : pr.startsWith("#") ? ` (PR ${pr})` : pr ? ` (PR #${pr})` : ""; // pr: !n is a GitLab MR
    const note = st.includes(" (") ? st.slice(st.indexOf(" (") + 1) : "";
    if (/^(done|released)$/.test(st)) {
      // merged is enough: release is a separate lifecycle
    } else if (note === "") out.push(`${pad10("unmerged")}${name}  ${src}/.change.yaml  not merged${pr}: no merged: <commit> or pr: <n> in .change.yaml`);
    else out.push(`${pad10("unmerged")}${name}  ${src}/.change.yaml  not merged${pr}: ${note}`);
  }
  for (const l of lines(stdoutOf("check", `${src}/`))) {
    if (/^check:/.test(l)) continue;
    const r = l.replace(/^[^ ]+ +/, "");
    const p = r.split("  ")[1] ?? "";
    if (own !== "" && p.startsWith(own) && p.slice(own.length).includes("/")) continue;
    out.push(`${pad10(l.trim().split(/\s+/)[0])}${r}`);
  }
  if (kind === "epic") for (const c of listed(name)) out.push(`${pad10("child")}${c}  docs/changes/${c}/  change not archived yet`);
  if (kind === "phase")
    for (const e of subdirs(src)) {
      // an epic is a subfolder with requirements.md; other folders move with the phase
      if (isFile(`${src}/${e}/requirements.md`)) out.push(`${pad10("child")}${name}/${e}  ${src}/${e}/  epic not archived yet`);
    }
  return out;
}

let start = "";
let root = "";

// resolve(<folder path | id>): [kind, name] for archive(); a folder path wins over an id of the same spelling
function resolve(a: string): [string, string] {
  let p = a;
  if (!path.isAbsolute(p)) p = isDir(`${start}/${p}`) ? `${start}/${p}` : `${root}/${p}`;
  let loc: string;
  if (isDir(p)) {
    loc = `${fs.realpathSync(p)}/`;
    if (!loc.startsWith(`${root}/`)) fail(`${a} is outside this checkout (${root}); run from the checkout that holds it`);
    loc = loc.slice(root.length + 1);
  } else {
    const r = roadmap(["find", a]);
    if (r.code !== 0) fail(`no ${a} under docs/ (ak-roadmap find ${a})`);
    const locs = lines(r.out.replace(/\n+$/, "")).map((l) => l.split("\t")[1] ?? "");
    if (locs.length !== 1) fail(`${a} names several items; pass the folder path: ${locs.map((l) => `${l} `).join("")}`);
    loc = locs[0];
  }
  if (loc.startsWith("docs/archive/")) fail(`already archived: ${loc}`);
  let m = /^docs\/changes\/(.+)\/$/.exec(loc);
  if (m) {
    if (!m[1].includes("/")) return ["change", m[1]];
  } else if ((m = /^docs\/phases\/(.+)\/$/.exec(loc))) {
    const parts = m[1].split("/").length;
    if (parts === 2) return ["epic", m[1]];
    if (parts === 1) return ["phase", m[1]];
  }
  fail(`${a} is not a change, epic or phase folder (docs/changes/<slug>, docs/phases/<phase>[/<epic>]) or their id`);
}

// setArchived(file, day): archived: <day> in a .yaml file, or in the front matter of a .md file
function setArchived(f: string, day: string): boolean {
  try {
    const s = fs.readFileSync(f, "utf8");
    const recs = s === "" ? [] : s.replace(/\n$/, "").split("\n");
    let out: string;
    if (f.endsWith(".yaml")) {
      out = recs
        .filter((l) => !l.startsWith("archived:"))
        .map((l) => `${l}\n`)
        .join("");
      out += `archived: ${day}\n`;
    } else if (recs.length === 0) out = `---\narchived: ${day}\n---\n`;
    else {
      const o: string[] = [];
      let fm = false;
      recs.forEach((rec, i) => {
        const l = rec.replace(/\r$/, "");
        const cr = l === rec ? "" : "\r";
        if (i === 0 && l === "---") {
          fm = true;
          o.push(rec);
          return;
        }
        if (fm && l.startsWith("archived:")) return;
        if (fm && l === "---") {
          o.push(`archived: ${day}${cr}`);
          fm = false;
        }
        if (i === 0 && !fm) o.push(`---${cr}\narchived: ${day}${cr}\n---${cr}`);
        o.push(rec);
      });
      out = o.map((l) => `${l}\n`).join("");
    }
    fs.writeFileSync(f, out);
  } catch {
    return false;
  }
  return gitShow(["add", "--", f]);
}

// gitShow(args): git with its messages passed on; true on success
function gitShow(args: string[]): boolean {
  const r = run("git", args);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  return r.status === 0;
}

// today(): `date +%F`, run as before so a test's clock (a date on PATH) still holds; a system without date gets Node's.
// shortcut: spawns date as the test seam (tests/spec-bins/_project.ts puts a fixed date first on PATH); an env
// override would save the spawn.
function today(): string {
  const r = run("date", ["+%F"]);
  const d = r.stdout.trim();
  if (r.status === 0 && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d)) return d;
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

function archive(kind: string, raw: string): void {
  const name = raw.replace(/\/$/, "");
  if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)?$/.test(name) || name.includes("..")) fail(`bad name '${name}'`);
  let src: string;
  let dated: string;
  if (kind === "change") {
    if (name.includes("/")) fail("change takes a slug, not a path");
    [src, dated] = [`docs/changes/${name}`, ".change.yaml"];
  } else if (kind === "epic") {
    if (!name.includes("/")) fail("epic takes <phase>/<epic>");
    [src, dated] = [`docs/phases/${name}`, "requirements.md"];
  } else {
    if (name.includes("/")) fail("phase takes a phase folder name");
    [src, dated] = [`docs/phases/${name}`, "phase.md"];
  }
  let link = false;
  try {
    link = fs.lstatSync(src).isSymbolicLink();
  } catch {
    // missing: isDir says so
  }
  if (!isDir(src) || link) fail(`${src} is not a folder`);
  if (!isFile(`${src}/${dated}`)) fail(`${src} has no ${dated}`);
  const dirty = lines(git(["status", "--porcelain", "--", src]).stdout.replace(/\n+$/, "")).filter((l) => !MOVED.some((m) => l.includes(`${m}/`)));
  if (dirty.length) fail(`${src} has uncommitted changes; commit them first`);
  // phase 0 (source: code) is the living record of the system: archived, it would drop behind the Read deny rule
  const phase = name.split("/")[0];
  if (kind !== "change" && codePhase(phase))
    fail(
      `not archived: docs/phases/${phase} is written from the code (source: code), the living record of the system; change requests update it in place, and a behaviour gone from the code becomes a struck HR line`,
    );

  // gate: every finding at once (delivery, open work, links, live children); no override
  const out = findings(kind, name);
  if (out.length) {
    say(`blocked  ${kind}  ${name}  ${src}/`);
    for (const l of out) say(`  ${l}`);
    fail("not archived: finish, move on or drop the items above first (no override)");
  }

  // destinations: every one free before anything moves
  const from: string[] = [];
  const to: string[] = [];
  const left: string[] = [];
  if (kind === "phase") {
    const names = fs.readdirSync(src);
    const vis = names.filter((n) => !n.startsWith(".")).sort(byteCmp);
    const dot = names.filter((n) => n.startsWith(".") && !n.startsWith("..") && n !== ".").sort(byteCmp);
    for (const n of [...vis, ...dot]) {
      const e = `${src}/${n}`;
      if (!fs.existsSync(e)) continue;
      if (git(["ls-files", "--", e]).stdout === "") {
        left.push(e); // ignored: not ours to move
        continue;
      }
      from.push(e);
      to.push(`docs/archive/${e.slice(5)}`);
    }
  } else {
    from.push(src);
    to.push(`docs/archive/${src.slice(5)}`);
  }
  for (const e of to) if (fs.existsSync(e)) fail(`not archived: ${e} already exists`);

  let done = 0;
  let ok = true;
  for (let i = 0; i < from.length; i++) {
    try {
      fs.mkdirSync(path.dirname(to[i]), { recursive: true });
    } catch {
      ok = false;
      break;
    }
    if (!gitShow(["mv", "--", from[i], to[i]])) {
      ok = false;
      break;
    }
    done = i + 1;
  }
  const day = today();
  const target = `docs/archive/${src.slice(5)}/${dated}`;
  if (ok && !setArchived(target, day)) ok = false;
  if (!ok) {
    for (let i = done - 1; i >= 0; i--) gitShow(["mv", "--", to[i], from[i]]);
    git(["checkout", "-q", "--", src]);
    fail("a move failed; everything was moved back");
  }
  if (kind === "phase") {
    try {
      fs.rmdirSync(src);
    } catch {
      // not empty (ignored files stay)
    }
  }
  MOVED.push(src);
  if (!isFile("docs/archive/.ignore")) {
    // ripgrep-based search skips the archive (the deny rule guards Read)
    fs.writeFileSync("docs/archive/.ignore", "*\n");
    gitShow(["add", "-f", "docs/archive/.ignore"]);
  }
  for (let i = 0; i < from.length; i++) say(`moved ${from[i]} -> ${to[i]}`);
  say(`archived: ${day} written to ${target}; staged, not committed`);
  if (left.length) say(`left in ${src} (ignored, not tracked): ${left.join(" ")}`);
}

// plan(kind?, name?): prints the report bottom-up and returns READY ("<kind> <name>" in archive order) and whether
// nothing is blocked
function plan(kind = "", name = ""): { ready: [string, string][]; clean: boolean } {
  const changes: string[] = [];
  const epics: string[] = [];
  const phases: string[] = [];
  const epicsOf = (p: string) => subdirs(`docs/phases/${p}`).filter((e) => isFile(`docs/phases/${p}/${e}/requirements.md`)).map((e) => `${p}/${e}`);
  if (kind === "") {
    changes.push(...subdirs("docs/changes"));
    phases.push(...subdirs("docs/phases"));
    for (const p of phases) epics.push(...epicsOf(p));
  } else if (kind === "change") changes.push(name);
  else if (kind === "epic") epics.push(name);
  else {
    phases.push(name);
    epics.push(...epicsOf(name));
  }
  if (kind !== "" && kind !== "change") for (const e of epics) changes.push(...listed(e));
  const ready: [string, string][] = [];
  const ok = new Set<string>();
  let blocked = 0;
  let skipped = 0;
  const item = (k: string, n: string, out: string[]) => {
    const where = `${k === "change" ? "docs/changes" : "docs/phases"}/${n}/`;
    if (!out.length) {
      say(`ready    ${k}  ${n}  ${where}`);
      ok.add(`${k} ${n}`);
      ready.push([k, n]);
    } else {
      say(`blocked  ${k}  ${n}  ${where}`);
      for (const l of out) say(`  ${l}`);
      blocked++;
    }
  };
  // a child archived first in this plan is no finding; one blocked above says so
  const children = (out: string[], kid: string, was: string, now: string) =>
    out.flatMap((l) => {
      const [k, id] = l.trim().split(/\s+/);
      if (k !== "child") return [l];
      return ok.has(`${kid} ${id}`) ? [] : [l.replace(was, now)];
    });
  for (const c of changes) item("change", c, findings("change", c));
  for (const e of epics) {
    if (codePhase(e.split("/")[0])) {
      skipped++;
      continue;
    }
    item("epic", e, children(findings("epic", e), "change", "change not archived yet", "change blocked (above)"));
  }
  for (const d of phases) {
    if (codePhase(d)) {
      say(`skip     phase  ${d}  docs/phases/${d}/  source: code (phase 0, the record of the system): never archived`);
      skipped++;
      continue;
    }
    item("phase", d, children(findings("phase", d), "epic", "epic not archived yet", "epic blocked (above)"));
  }
  say(`plan: ${ready.length} ready, ${blocked} blocked, ${skipped} skipped (source: code)`);
  return { ready, clean: blocked === 0 };
}

function show(id: string, file = ""): void {
  const found = lines(stdoutOf("find", id)).map((l) => l.split("\t"));
  const hits = found.filter((f) => /^docs\/archive\//.test(f[1] ?? ""));
  if (!hits.length) {
    if (found.length && found[0][1]) fail(`${id} is not archived; it lives at ${found[0][1]}`);
    fail(`no ${id} under docs/archive/`);
  }
  if (hits.length > 1) {
    process.stderr.write("several archived matches; pass a qualified id (<EP-n|slug>:<id>):\n");
    process.stderr.write(hits.map((f) => `${f.slice(0, 2).join("\t")}\n`).join(""));
    throw new Exit(1);
  }
  const loc = hits[0][1];
  if (loc.endsWith("/")) {
    const dir = loc.slice(0, -1);
    if (file) {
      if (file.includes("..") || file.startsWith("/") || !isFile(`${dir}/${file}`)) fail(`no file ${file} in ${dir}`);
      process.stdout.write(fs.readFileSync(`${dir}/${file}`));
      return;
    }
    say(`# ${dir}`);
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(`${dir}/${d}`, { withFileTypes: true })) {
        const rel = d ? `${d}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.isFile() && e.name !== ".ignore") files.push(rel);
      }
    };
    walk("");
    for (const f of files.sort((a, b) => byteCmp(`./${a}`, `./${b}`))) say(`  ${f}`);
    for (const f of ["phase.md", "requirements.md", ".change.yaml"]) {
      if (!isFile(`${dir}/${f}`)) continue;
      say(`# ${dir}/${f}`);
      process.stdout.write(fs.readFileSync(`${dir}/${f}`));
    }
    return;
  }
  const cut = loc.lastIndexOf(":");
  const n = Number(loc.slice(cut + 1));
  const recs = fs.readFileSync(loc.slice(0, cut), "utf8").replace(/\n$/, "").split("\n");
  // the defining line and its block: to the next heading of the same or a higher level, else to a blank line or item
  if (!(n >= 1 && n <= recs.length)) return;
  const h = /^#+/.exec(recs[n - 1])?.[0].length ?? 0;
  say(recs[n - 1]);
  for (const l of recs.slice(n)) {
    const lh = /^#+/.exec(l)?.[0].length ?? 0;
    if (h && lh && lh <= h) break;
    if (!h && (l === "" || l.startsWith("#") || /^\s*[-*]\s+\*\*/.test(l))) break;
    say(l);
  }
}

function main(argv: string[]): number {
  start = shellPwd();
  const top = git(["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) fail("Not in a git repository");
  root = top.stdout.replace(/\n+$/, "");
  try {
    process.chdir(root);
    root = fs.realpathSync(".");
  } catch {
    fail(`cannot enter ${root}`);
  }
  const [cmd = "", ...rest] = argv;
  switch (cmd) {
    case "change":
    case "epic":
    case "phase":
      if (!rest[0]) fail(`${cmd} needs a name`);
      DELIV = stdoutOf("status", "--tsv");
      archive(cmd, rest[0]);
      return 0;
    case "show":
      if (!rest[0]) fail("show needs an id");
      show(rest[0], rest[1]);
      return 0;
    case "plan":
    case "apply": {
      if (cmd === "apply" && !rest[0]) fail("apply needs a scope: a change, epic or phase (path or id)");
      if (rest.length > 1) usage2();
      const scope = rest[0] ? resolve(rest[0]) : undefined;
      DELIV = stdoutOf("status", "--tsv");
      const p = scope ? plan(...scope) : plan();
      const rc = p.clean ? 0 : 1;
      if (cmd === "plan") return rc;
      if (!p.ready.length) {
        say("apply: nothing ready; nothing moved");
        return 1;
      }
      for (const [k, n] of p.ready) archive(k, n);
      return rc;
    }
    case "-h":
    case "--help":
    case "help":
      process.stdout.write(USAGE);
      return 0;
    default: {
      if (cmd === "" || cmd.startsWith("-") || rest.length) usage2();
      const [k, n] = resolve(cmd);
      DELIV = stdoutOf("status", "--tsv");
      archive(k, n); // archive() checks the name
      return 0;
    }
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (x) {
  if (!(x instanceof Exit)) throw x;
  process.exitCode = x.code;
}

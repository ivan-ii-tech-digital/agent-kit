// Usage: ak-check-tasks <change dir>
// Free plan and change-folder gate (no model tokens). Reports, never fixes. Exit 0: no finding; 1: the
// findings, one per line; 2: usage error. Rules: the folder's `ak-roadmap check --cover` findings that are not open
// work (unknown and duplicate ids, orphans, an AC or EC without a test case, and, once tasks exist, an open AC or EC
// no task covers: uncovered); an empty edge-case group without `- none: <reason>`; template placeholders; and per
// task of 5-implementation/tasks.md: a protected config or branch (guardrails.protectedConfigs, git.branches.protected,
// read as ak-guard reads them), a plugin.json or marketplace.json edit, a file shared with another [P] task of its phase
// (its ## heading), no Create/Modify/Delete line (a struck task needs none), "for now"/"stub"/"TODO" outside file paths
// and `code`, and hook bypass words (HOOK_*=off, --no-verify, commit -n, core.hooksPath).
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, at, globRe, runBin } from "../lib.ts";
import { fileLine, filePath, taskLine } from "./_spec-common.ts";
import { fail, isDir, lines, out, print, real } from "./_spec-io.ts";

const args = process.argv.slice(2);
if (args.length !== 1 || !isDir(args[0])) fail("Usage: ak-check-tasks <change dir>   (docs/changes/<slug>/ or an epic folder)", 2);
const dir = real(args[0]);
const t = out(["rev-parse", "--show-toplevel"], dir);
const root = real(t.ok ? t.s : dir);
const rel = dir.startsWith(`${root}/`) ? dir.slice(root.length + 1) : ".";
process.chdir(root);

const found: string[] = [];
const row = (k: string, key: string, loc: string, msg: string) => found.push(`${k.padEnd(8)}${key}  ${loc}  ${msg}`);
// strings(keys): kit_config's '.<keys>[]? | strings' — the string entries of that config list
const strings = (...keys: string[]): string[] => {
  const v = at(akConfig(root), ...keys);
  return v && typeof v === "object" ? Object.values(v).filter((s): s is string => typeof s === "string") : [];
};

// ak-roadmap id findings for this folder; open work (unticked tasks, a story without a task) is left out
if (rel.startsWith("docs/")) {
  const r = runBin(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/ak-roadmap"), ["check", "--cover", `${rel}/`]);
  found.push(...`${r.stdout}\n${r.stderr}`.split("\n").filter((l) => /^(orphan|dup|unknown|gap|uncovered) /.test(l)));
}

// Spec files: placeholders anywhere outside code and HTML comments; an edge-case group (## heading) needs an
// `- **EC-n**` entry or `- none: <reason>`.
const listed = (d: string) => {
  try {
    return fs.readdirSync(d).filter((n) => n.endsWith(".md") && !n.startsWith(".")).map((n) => `${d}/${n}`);
  } catch {
    return [];
  }
};
const specs = [
  `${rel}/requirements.md`,
  ...listed(`${rel}/1-requirements`),
  ...listed(`${rel}/4-alignment`),
  `${rel}/5-implementation/tasks.md`,
  `${rel}/6-verification/test-cases.md`,
]
  .filter((f) => fs.existsSync(f))
  .sort();
let cmt = false;
let grp = "";
let gloc = "";
let entries = 0;
const groupEnd = () => {
  if (grp && !entries) row("empty", grp, gloc, 'edge-case group with no entry and no "- none: <reason>" line');
  grp = "";
};
for (const f of specs) {
  const ls = lines(f);
  if (ls.length === 0) continue; // awk sees no record: the previous file's state carries on
  groupEnd();
  const ec = f.endsWith("/edge-cases.md");
  let fence = false;
  cmt = false;
  ls.forEach((line, i) => {
    const out = (k: string, key: string, msg: string) => row(k, key, `${f}:${i + 1}`, msg);
    if (/^\s*```/.test(line)) {
      fence = !fence;
      return;
    }
    if (fence) return;
    if (cmt) {
      if (!line.includes("-->")) return;
      cmt = false;
      line = line.slice(line.lastIndexOf("-->") + 3);
    }
    let s = line;
    for (let a = s.indexOf("<!--"); a >= 0; a = s.indexOf("<!--")) {
      const b = s.indexOf("-->", a);
      if (b < 0) {
        cmt = true;
        s = s.slice(0, a);
        break;
      }
      s = s.slice(0, a) + s.slice(b + 3);
    }
    s = s.replace(/`[^`]*`/g, "");
    if (/(^|[^A-Za-z0-9])(TBD|NEEDS CLARIFICATION)([^A-Za-z0-9]|$)/.test(s)) out("fill", "TBD", "placeholder left");
    const id =
      /(^|[^A-Za-z0-9])T0*N+([^A-Za-z0-9]|$)/.exec(s) ?? /(^|[^A-Za-z0-9])(US|AC|EC|TC|HR|EP|CR)-[nN](\.[nx])?([^A-Za-z0-9]|$)/.exec(s);
    if (id) out("fill", id[0].replace(/^[^A-Za-z]+|[^A-Za-z0-9]+$/g, ""), "template id left");
    for (const m of s.matchAll(/\[[^\]]*\]/g)) {
      const b = m[0];
      const c = s[m.index + b.length] ?? "";
      if (c === "(" || c === "[" || /^\[([ xX]|shared)\]$/.test(b)) continue;
      if (/^\[[a-z]/.test(b) || /^\[[^\]]* [^\]]*\]$/.test(b)) {
        out("fill", b, "template placeholder left");
        break;
      }
    }
    const ph = /<[a-z][a-z0-9_-]*( [a-z0-9_-]+)+>/.exec(s);
    if (ph) out("fill", ph[0], "template placeholder left");
    if (!ec) return;
    if (line.startsWith("## ")) {
      groupEnd();
      grp = line.replace(/^##\s*/, "");
      gloc = `${f}:${i + 1}`;
      entries = 0;
    } else if (line.startsWith("# ")) groupEnd();
    else if (grp) {
      if (/^\s*[-*]\s+\*\*EC-[0-9]+\*\*/.test(line)) entries++;
      if (/^\s*[-*]\s+none:/.test(line)) {
        const r = line.replace(/^\s*[-*]\s+none:\s*/, "");
        if (r === "" || /^<[^>]*>$/.test(r)) out("empty", grp, '"- none:" without its reason');
        else entries++;
      }
    }
  });
}
groupEnd();

// tasks.md: one block per task line (its indented lines below it).
const tasks = `${rel}/5-implementation/tasks.md`;
if (fs.existsSync(tasks) && fs.statSync(tasks).isFile()) checkTasks(tasks);

function checkTasks(file: string): void {
  const branches = strings("git", "branches", "protected").join("\n").replace(/\n+$/, "").toLowerCase();
  const B = branches === "" ? [] : branches.split("\n");
  // a git.branches.protected glob as a regex over branch characters (* and ? match / too, as ak-guard reads it)
  const g2re = (g: string): string => {
    let r = "";
    for (let i = 0; i < g.length; i++) {
      const c = g[i];
      const k = c === "[" ? g.indexOf("]", i + 1) : -1;
      if (c === "*") r += "[a-z0-9_./-]*";
      else if (c === "?") r += "[a-z0-9_./-]";
      else if (k > 0) {
        r += `[${g.slice(i + 1, k).replace(/^!/, "^")}]`;
        i = k;
      } else if (".+^$(){}|\\[]".includes(c)) r += `\\${c}`;
      else r += c;
    }
    return r;
  };
  const RE = B.map((b) => (/[*?[]/.test(b) ? new RegExp(` (on|to|into|onto|origin) ${g2re(b)}([^a-z0-9_/-]|$)`) : undefined));
  const P = ["on", "to", "into", "onto", "origin"];
  const globs = strings("guardrails", "protectedConfigs");

  let id = "";
  let tl = 0;
  let desc = "";
  let par = false;
  let files = 0;
  let struck = false;
  let text = ""; // the task's line and body, for the version rule
  let manifests: [string, string][] = []; // [path, loc] of each plugin.json or marketplace.json it edits
  let sect = "";
  let n = 0;
  const owner = new Map<string, string>();
  const out = (k: string, msg: string, line = n) => row(k, id, `${file}:${line}`, msg);
  const finish = () => {
    if (!id) return;
    const d = desc.replace(/^(\s*\[[^\]]*\])*\s*/, "");
    if (!files && !struck && !/^(Verify|Run)\s/.test(d)) out("nofile", "no Create/Modify/Delete line: the task names no file", tl);
    // a manifest edit is a version change only when the task's text names a version it does not rule out
    // ("no `version` field changes" is a description-only edit)
    const said = text.toLowerCase().replace(/`/g, "").replace(/\b(no|not|never|without)\b[^.;:)]*?\bversions?\b/g, "");
    if (/\bversions?\b/.test(said)) for (const [p, loc] of manifests) row("version", id, loc, `edits ${p}: plugin versions move at release only`);
    text = "";
    manifests = [];
    id = "";
  };
  const body = (l: string, isfile: boolean) => {
    const lo = l.toLowerCase();
    const lv = lo.replace(/`[^`]*`/g, ""); // a path or command in backticks is not the task deferring its work
    if (!isfile && /for now|(^|[^a-z])stub|(^|[^a-z])todo([^a-z]|$)|fixme/.test(lv)) out("vague", '"for now", stub or TODO: the task defers its own work');
    if (
      /HOOK_[A-Z0-9_]*=\s*["']?(off|OFF)/.test(l) ||
      l.includes("--no-verify") ||
      lo.includes("core.hookspath") ||
      /commit(\s+[^|;&\s]+)*\s+-[a-z]*n(\s|$)/.test(lo)
    )
      out("bypass", "turns a hook or a git hook off");
    if (!/(^|[^a-z])(commit|push|merge)/.test(lo)) return;
    const s = lo.replace(/[`"']/g, "");
    for (const [i, b] of B.entries()) {
      const re = RE[i];
      if (re) {
        if (re.test(s)) return out("protect", `commits, pushes or merges on a protected branch (${b})`);
        continue;
      }
      for (const p of P) {
        const at = s.indexOf(` ${p} ${b}`);
        if (at >= 0 && !/[a-z0-9_/-]/.test(s.charAt(at + p.length + b.length + 2)))
          return out("protect", `commits, pushes or merges on the protected branch ${b}`);
      }
    }
  };
  for (const l of lines(file)) {
    n++;
    if (l.startsWith("#")) {
      finish();
      if (l.startsWith("## ")) sect = l;
    } else if (taskLine(l)) {
      finish();
      tl = n;
      const m = /T[0-9]+/.exec(l)!;
      id = m[0];
      desc = l.slice(m.index + id.length);
      par = /^(\s*\[[^\]]*\])*\s*\[P\]/.test(desc);
      files = 0;
      struck = l.includes("~~");
      body(l, false);
      text = l;
    } else if (id && /^\s+\S/.test(l)) {
      const isfile = fileLine(l);
      text += `\n${l}`;
      body(l, isfile);
      if (!isfile) continue;
      files++;
      const p = filePath(l);
      if (!p) continue;
      const loc = `${file}:${n}`;
      const base = p.slice(p.lastIndexOf("/") + 1);
      if (base === "plugin.json" || base === "marketplace.json") manifests.push([p, loc]);
      // Globs without a slash match the basename, with one the root-relative path (ak-guard config-protection.ts).
      for (const g of globs) if (g && globRe(g).test(g.includes("/") ? p : base)) row("protect", id, loc, `${p} is a protected config (${g})`);
      const k = `${sect}\x1c${p}`;
      const o = owner.get(k);
      if (par && o !== undefined && o !== id) out("shared", `[P] task shares ${p} with [P] task ${o}`);
      else if (par) owner.set(k, id);
    } else if (!/^\s*$/.test(l)) finish();
  }
  finish();
}

if (!found.length) {
  print(`check-tasks: no finding in ${rel}/\n`);
  process.exit(0);
}
const counts = new Map<string, number>();
for (const l of found) {
  const k = l.split(/\s+/).find((w) => w) ?? "";
  counts.set(k, (counts.get(k) ?? 0) + 1);
}
print(`${found.join("\n")}\ncheck-tasks: ${found.length} finding(s) in ${rel}/:${[...counts].map(([k, c]) => ` ${k} ${c}`).join("")}\n`);
process.exitCode = 1;

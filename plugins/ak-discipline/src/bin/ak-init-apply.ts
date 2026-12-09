// ak-init-apply: /ak-init's file steps in the project root — the .gitignore entries, the additive
// .claude/settings.json merge, the attribution block, with ak-spec the archive deny rule and docs/archive/.ignore,
// the .claude/worktrees/ ignore line, the confirmed git.branches in .agent-kit/config.json (only when it sets no development branch),
// REVIEW.md from review.pathChecklists (with --review, created once, never rewritten), and the CLAUDE.md context
// imports (product.md, stack.md, docs/constitution.md when present; the REVIEW.md pointer line when it exists).
// Usage: ak-init-apply --bundles <csv> [--branches <development>[,<production>]] [--review]
//          (csv of ak-team, ak-spec, ak-startup; empty for ak-core only)
//        ak-init-apply --print-branches   the proposal: "development <branch|->" and "production <branch|->" from
//          origin (origin/HEAD, else the remote's HEAD; production: a separate origin main or master), writes nothing
//        ak-init-apply --print-review   "review offer|exists|none|all-missing <paths…>": whether /ak-init offers
//          REVIEW.md; reads the checklists only when there is no REVIEW.md, writes nothing
//        ak-init-apply --print-audit [--branch <dev>] [--js npm|pnpm|yarn] [--ci-audit '<file>|<job>|<run line>']...
//          the dependency audit offer (_audit.ts): a dry-run block, "options" and "option" lines, report lines; writes
//          nothing. --audit <both|workflow|check|skip> (with --js and --ci-audit) beside --bundles writes it after git.branches.
// One "created|skipped|merged|stopped <what>" line per step. Exit 2 with a "stopped <file>" line when settings.json is
// not a valid JSON object (left exactly as it is; the other steps still run) or a dependency audit file could not be
// written, or on a usage error.
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, at, configDir, git, pathChecklists, pretty } from "../lib.ts";
import { err, lines, out, runT } from "./_kit-common.ts";
import { applyAudit, auditArgs, printAudit } from "./_audit.ts";

const die = (m: string): never => {
  err(`ak-init-apply: ${m}\n`);
  process.exit(2);
};
const usage = "usage: ak-init-apply --bundles <csv> [--branches <development>[,<production>]] [--review] [--audit <both|workflow|check|skip>] | --print-branches | --print-review | --print-audit";
const gout = (args: string[]): string => git(args).stdout.replace(/\n+$/, "");
const gok = (args: string[]): boolean => git(args).status === 0;
const top = git(["rev-parse", "--show-toplevel"]);
if (top.status !== 0) die("not inside a git repository");
const root = top.stdout.replace(/\n+$/, "");
try {
  process.chdir(root);
} catch {
  die(`cannot enter ${root}`);
}
const argv = process.argv.slice(2);
// --- dependency audit flags (_audit.ts): taken out before the parse below ---
const audit = auditArgs(argv);
if (audit.err) die(audit.err);
if (argv[0] === "--print-audit" && argv.length === 1 && !audit.mode) {
  printAudit(audit.js, audit.ci, audit.branch);
  process.exit(0);
}
if (audit.branch || (!audit.mode && (audit.js || audit.ci.length))) die(usage);

// --- REVIEW.md: the project's review.pathChecklists, each under its glob. A committed config or checklist someone else
// wrote becomes a file the user is told to commit, so each entry is confined before any read: a string path inside the
// repository (its real path too) that git tracks, a regular file, at most 64 KiB (256 KiB in all), no control character. ---
const CAP = 64 * 1024;
const TOTAL = 256 * 1024;
const CTRL = /[\u0000-\u001f\u007f-\u009f]/;
type Checklist = { glob: string; path: string; text: string };
function loadChecklist(glob: string, v: unknown, base: string, top: string, budget: number): { text: string } | { why: string } {
  if (typeof v !== "string" || !v) return { why: "not a path" };
  if (CTRL.test(glob) || CTRL.test(v)) return { why: "control character" };
  const n = path.normalize(v);
  if (path.isAbsolute(v) || v.startsWith("~") || n.split(/[\\/]/).includes("..")) return { why: "outside the repository" };
  let real: string;
  try {
    real = fs.realpathSync(path.join(base, n));
  } catch {
    return { why: "missing" };
  }
  if (!real.startsWith(top + path.sep)) return { why: "outside the repository" };
  let fd: number | undefined;
  try {
    if (!fs.statSync(real).isFile()) return { why: "not a file" };
    // an ignored or untracked file (.env, .git/config, config.local.json) is private even inside the checkout
    const rel = path.relative(top, real).split(path.sep).join("/");
    if (git(["--literal-pathspecs", "ls-files", "--error-unmatch", "--", rel]).status !== 0) return { why: "not tracked by git" };
    // non-blocking: a FIFO swapped in after the stat never hangs the open
    fd = fs.openSync(real, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
    if (!fs.fstatSync(fd).isFile()) return { why: "not a file" };
    const cap = Math.min(CAP, budget);
    const buf = Buffer.alloc(cap + 1);
    const got = fs.readSync(fd, buf, 0, cap + 1, 0);
    if (got > cap) return { why: "too large" };
    const text = buf.subarray(0, got).toString("utf8");
    return text.trim() ? { text } : { why: "empty" };
  } catch {
    return { why: "missing" };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
// reviewProbe(): exists (REVIEW.md is there as a file, link or folder; macOS's review.md counts), none (no checklist
// configured), all-missing (every entry left out) or offer, with the usable checklists and one line per entry left out.
// shortcut: an integer-like glob ("42") is listed first (JS key order); a real glob never is
function reviewProbe(): { kind: string; ok: Checklist[]; left: string[]; names: string[] } {
  const res = { kind: "exists", ok: [] as Checklist[], left: [] as string[], names: [] as string[] };
  if (fs.lstatSync("REVIEW.md", { throwIfNoEntry: false })) return res;
  const pairs = pathChecklists(akConfig(root));
  if (!pairs.length) return { ...res, kind: "none" };
  const base = configDir(root) ?? root;
  const top = fs.realpathSync(root);
  let used = 0;
  for (const [glob, v] of pairs) {
    const r = loadChecklist(glob, v, base, top, TOTAL - used);
    const name = JSON.stringify(v);
    if ("why" in r) {
      res.left.push(`left out ${name} (${r.why})`);
      res.names.push(name);
    } else {
      used += Buffer.byteLength(r.text);
      res.ok.push({ glob, path: v as string, text: r.text });
    }
  }
  return { ...res, kind: res.ok.length ? "offer" : "all-missing" };
}
// codeSpan(s): s in a code span whose backtick run is one longer than any run inside it
const codeSpan = (s: string): string => {
  const tick = "`".repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length)) + 1);
  const pad = s.startsWith("`") || s.endsWith("`") ? " " : "";
  return `${tick}${pad}${s}${pad}${tick}`;
};
// demote(text): ATX headings outside fenced blocks two levels down (past H6 a bold line). The fence scan is
// ak-check-citations' (backtick or tilde, closed by a run at least as long).
// shortcut: setext headings are not demoted; add it when a checklist uses one
function demote(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  const run = (s: string, c: string): number => {
    let k = 0;
    while (s[k] === c) k++;
    return k;
  };
  let fence = false;
  let fch = "";
  let flen = 0;
  return lines.map((line) => {
    if (!fence && /^\s*(```|~~~)/.test(line)) {
      const m = line.replace(/^\s*/, "");
      fch = m[0];
      flen = run(m, fch);
      fence = true;
      return line;
    }
    if (fence) {
      const m = line.trim();
      const k = run(m, fch);
      if (k >= flen && k === m.length) fence = false;
      return line;
    }
    const h = /^( {0,3})(#{1,6})([ \t].*|)$/.exec(line);
    if (!h) return line;
    const level = h[2].length + 2;
    return level <= 6 ? `${h[1]}${"#".repeat(level)}${h[3]}` : `**${h[3].replace(/[ \t]+#+[ \t]*$/, "").trim()}**`;
  });
}
// renderReview(ok): the file's bytes: one H1, the visible "written once" line, then each checklist under its glob in
// the config's order; no sort and no locale, "\n" line endings.
function renderReview(ok: Checklist[]): string {
  const paths = [...new Set(ok.map((c) => c.path))].join(", ");
  const parts = ["# Review instructions", "", `Written once by /ak-init from ${paths}. Edit this file; /ak-init never rewrites it.`];
  for (const c of ok) parts.push("", `## Changes under ${codeSpan(c.glob)}`, "", ...demote(c.text));
  return `${parts.join("\n")}\n`;
}
// writeReview(text): create-only: a temp file beside it, then a hard link to REVIEW.md, which never replaces or writes
// through an existing name; the temp file always goes.
function writeReview(text: string): string {
  const t = `.REVIEW.md.${process.pid}${Math.random().toString(36).slice(2, 8)}`;
  let made = false;
  try {
    const fd = fs.openSync(t, "wx");
    made = true;
    try {
      fs.writeFileSync(fd, text);
    } finally {
      fs.closeSync(fd);
    }
    fs.linkSync(t, "REVIEW.md");
    return "created REVIEW.md";
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? String(e);
    return made && code === "EEXIST" ? "skipped REVIEW.md (exists)" : `stopped REVIEW.md: ${code}`;
  } finally {
    if (made) fs.rmSync(t, { force: true });
  }
}

if (argv[0] === "--print-review" && argv.length === 1) {
  const r = reviewProbe();
  out(`review ${r.kind}${(r.kind === "offer" ? [...new Set(r.ok.map((c) => c.path))] : r.names).map((p) => ` ${p}`).join("")}\n`);
  process.exit(0);
}
const review = argv[0] === "--bundles" && argv[argv.length - 1] === "--review";
if (review) argv.pop();

if (argv[0] === "--print-branches" && argv.length === 1) {
  let dev = gout(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).replace(/^origin\//, "");
  if (!dev && gok(["remote", "get-url", "origin"])) { // a clone without origin/HEAD: ask the remote, 10 s
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
    const ls = runT(10, "git", ["ls-remote", "--symref", "origin", "HEAD"], { env }).stdout;
    for (const l of lines(ls)) {
      const m = /^ref: refs\/heads\/(.*?)\t*HEAD$/.exec(l);
      if (m) {
        dev = m[1].replace(/\s+$/, "");
        break;
      }
    }
  }
  let prod = "";
  if (!["", "main", "master"].includes(dev)) prod = ["main", "master"].find((b) => gok(["rev-parse", "-q", "--verify", `refs/remotes/origin/${b}`])) ?? "";
  out(`development ${dev || "-"}\nproduction ${prod || "-"}\n`);
  process.exit(0);
}
if (argv[0] !== "--bundles" || !(argv.length === 2 || (argv.length === 4 && argv[2] === "--branches"))) die(usage);
const csv = argv[1];
const branches = argv[3] ?? "";
const [devB = "", prodB = "", ...rest] = branches.split(",");
if (rest.join(",")) die(usage);
for (const b of [devB, prodB]) if (b && !gok(["check-ref-format", "--branch", b])) die(`invalid branch '${b}'`);
if (branches && !devB) die(usage);

const bundles: string[] = [];
for (const b of csv.split(",")) {
  if (["ak-team", "ak-spec", "ak-startup"].includes(b)) bundles.push(b);
  else if (b !== "") die(`unknown bundle '${b}' (ak-team, ak-spec, ak-startup)`);
}
const has = (b: string) => bundles.includes(b);
// ak-spec and ak-startup spawn teammates, so they bring ak-team.
if ((has("ak-spec") || has("ak-startup")) && !has("ak-team")) bundles.push("ak-team");
let rc = 0;

const isFile = (p: string) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
const nonEmpty = (p: string) => (fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0) > 0;
const endsOpen = (p: string) => !fs.readFileSync(p, "utf8").endsWith("\n"); // a last line without its newline
const readObj = (p: string): Record<string, unknown> | undefined => {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(p, "utf8"));
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};
// replace(p, text): rewrite p through a temp file beside it that takes p's mode, then rename over it; untouched on failure
let writeErr: string | undefined; // the failed replace's error code, for its stopped line
const replace = (p: string, text: string): boolean => {
  const t = `${p}.${process.pid}${Math.random().toString(36).slice(2, 8)}`;
  writeErr = undefined;
  try {
    fs.writeFileSync(t, text, { flag: "wx" });
    fs.chmodSync(t, fs.statSync(p).mode & 0o7777);
    fs.renameSync(t, p);
    return true;
  } catch (e) {
    writeErr = (e as NodeJS.ErrnoException).code;
    fs.rmSync(t, { force: true });
    return false;
  }
};
// the sandbox refuses writes to .claude settings files (EROFS on Linux, EPERM on macOS): say so instead of a bare failure
const sandboxed = (): string =>
  writeErr === "EROFS" || writeErr === "EPERM" ? " (the sandbox protects .claude settings files: re-run /ak-init with the sandbox off for this step)" : "";

// --- .gitignore: per-machine files are never committed; an existing file only gets lines appended ---
const ignore = (line: string, probe: string): void => {
  if (gok(["check-ignore", "-q", probe])) return out(`skipped .gitignore ${line} (already ignored)\n`);
  const verb = isFile(".gitignore") ? "merged" : "created";
  // a last line without its newline would glue onto the appended one
  const nl = nonEmpty(".gitignore") && endsOpen(".gitignore") ? "\n" : "";
  fs.appendFileSync(".gitignore", `${nl}${line}\n`);
  out(`${verb} .gitignore +${line}\n`);
};
ignore(".agent-kit/config.local.json", ".agent-kit/config.local.json");
ignore(".agent-kit/state/", ".agent-kit/state/x.md");
if (has("ak-startup")) ignore("docs/business/raw/", "docs/business/raw/x");
ignore(".claude/worktrees/", ".claude/worktrees/x"); // agent worktrees (ak-git's default worktrees.root)

// --- .agent-kit/config.json git.branches: the branches the user confirmed, merged into the git object, added only
// when neither the new name nor the old branchStrategy sets a development branch ---
if (devB) {
  const c = ".agent-kit/config.json";
  const cfg = isFile(c) ? readObj(c) : undefined;
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isFile(c)) out(`skipped ${c} git.branches (no ${c})\n`);
  else if (!cfg) {
    out(`stopped ${c} is not a valid JSON object; add git.branches by hand\n`);
    rc = 2;
  } else if ("branchStrategy" in cfg /* the old name */ || (isObj(cfg.git) && isObj(cfg.git.branches) && "development" in cfg.git.branches))
    out(`skipped ${c} git.branches (present)\n`);
  else if (cfg.git !== undefined && !isObj(cfg.git)) {
    out(`stopped ${c} git is not an object; add git.branches by hand\n`);
    rc = 2;
  } else {
    const git = (cfg.git ?? {}) as Record<string, unknown>;
    const old = isObj(git.branches) ? git.branches : {};
    const bs = { ...old, development: devB, ...(prodB ? { production: prodB } : {}) };
    try {
      fs.writeFileSync(c, pretty({ ...cfg, git: { ...git, branches: bs } })); // in place: the file keeps its mode
      out(`merged ${c} git.branches ${JSON.stringify(bs)}\n`);
    } catch {
      out(`stopped ${c} git.branches: write failed\n`);
      rc = 2;
    }
  }
}

// --- dependency audit (--audit): the ak-git template and the qualityGates.ci check, added only ---
if (audit.mode) rc = Math.max(rc, applyAudit(audit.mode, audit.js, audit.ci, devB));

// --- .claude/settings.json: the defaults merged under the existing values (the project's values win) ---
const s = ".claude/settings.json";
const defaults: Record<string, unknown> = {
  enabledPlugins: Object.fromEntries([["ak-core@agent-kit", true], ...bundles.map((b) => [`${b}@agent-kit`, true])]),
  ...(has("ak-team") ? { env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" } } : {}),
};
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
// jq's `*`: objects merge deeply, the right side wins; keys keep the left side's order, new ones follow
const merge = (a: unknown, b: unknown): unknown => {
  if (!isObj(a) || !isObj(b)) return b;
  const o: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) o[k] = k in o ? merge(o[k], v) : v;
  return o;
};
// leaves(o): jq's `paths(scalars)` of the defaults, joined with "."
const leaves = (o: Record<string, unknown>, pre: string[] = []): string[][] =>
  Object.entries(o).flatMap(([k, v]) => (isObj(v) ? leaves(v, [...pre, k]) : [[...pre, k]]));
const hasPath = (o: unknown, p: string[]): boolean => p.every((k) => isObj(o) && k in o && ((o = o[k]), true));
let sj: Record<string, unknown> | undefined;
let valid = true;
if (!fs.existsSync(s)) {
  fs.mkdirSync(".claude", { recursive: true });
  fs.writeFileSync(s, pretty(defaults));
  sj = defaults;
  out(`created ${s}\n`);
} else if (!(sj = readObj(s))) {
  valid = false;
  rc = 2;
  out(`stopped ${s} is not a valid JSON object — fix it by hand, then re-run /ak-init\n`);
} else {
  const cur = sj;
  const added = leaves(defaults).filter((p) => !hasPath(cur, p)).map((p) => p.join(".")).join(", ");
  const ep = cur.enabledPlugins;
  const off = Object.keys(defaults.enabledPlugins as object).sort().filter((k) => isObj(ep) && ep[k] === false).join(", ");
  const merged = merge(defaults, cur) as Record<string, unknown>;
  if (!replace(s, pretty(merged))) {
    valid = false;
    rc = 2;
    out(`stopped ${s} merge failed; file left as it was${sandboxed()}\n`);
  } else {
    sj = merged;
    let m = `merged ${s} (added: ${added || "nothing"})`;
    if (off) m += `; kept false, the project's value: ${off}`;
    const ekm = at(sj, "extraKnownMarketplaces", "agent-kit");
    if (ekm !== undefined && ekm !== null) m += "; delete extraKnownMarketplaces.agent-kit by hand (setup.md §5)";
    out(`${m}\n`);
  }
}

if (valid && sj) {
  // No AI attribution (always): the object form; never `false`, which Claude Code before v2.1.281 rejects.
  const a = '{"commit":"","pr":"","sessionUrl":false}';
  const old = sj.attribution === undefined || sj.attribution === null || sj.attribution === false ? "" : JSON.stringify(sj.attribution);
  const next = { ...sj, attribution: JSON.parse(a) };
  if (old === a) out(`skipped ${s} attribution (already ${a})\n`);
  else if (replace(s, pretty(next))) {
    sj = next;
    out(`merged ${s} attribution ${a}${old ? ` (was ${old})` : ""}\n`);
  } else {
    out(`stopped ${s} attribution: write failed${sandboxed()}\n`);
    rc = 2;
  }
  if (has("ak-spec")) {
    const r = "Read(/docs/archive/**)";
    const perms = sj.permissions;
    const okPerms = perms === undefined || perms === null || isObj(perms); // jq: false.deny is an error, null.deny null
    const deny = isObj(perms) ? perms.deny : undefined;
    const list = deny === undefined || deny === null || deny === false ? [] : deny;
    if (okPerms && Array.isArray(list) && list.includes(r)) out(`skipped ${s} permissions.deny ${r} (present)\n`);
    else if (okPerms && Array.isArray(list) && replace(s, pretty({ ...sj, permissions: { ...(isObj(perms) ? perms : {}), deny: [...list, r] } }))) {
      out(`merged ${s} permissions.deny +${r}\n`);
    } else {
      out(`stopped ${s} permissions.deny is not a list; add ${r} by hand${sandboxed()}\n`);
      rc = 2;
    }
  }
}

// --- docs/archive/.ignore (ak-spec): agents read archived work only through ak-archive show ---
if (has("ak-spec")) {
  if (fs.existsSync("docs/archive/.ignore")) out("skipped docs/archive/.ignore (exists)\n");
  else {
    fs.mkdirSync("docs/archive", { recursive: true });
    fs.writeFileSync("docs/archive/.ignore", "*\n");
    out("created docs/archive/.ignore\n");
  }
}

// --- REVIEW.md: created on --review when the probe offers it; otherwise one skipped line naming why ---
const rv = reviewProbe();
if (rv.kind === "offer" && review) {
  for (const l of rv.left) out(`${l}\n`);
  out(`${writeReview(renderReview(rv.ok))}\n`);
} else {
  const why: Record<string, string> = { offer: "declined", exists: "exists", none: "no review.pathChecklists", "all-missing": `no usable checklist: ${rv.names.join(", ")}` };
  out(`skipped REVIEW.md (${why[rv.kind]})\n`);
}

// --- CLAUDE.md context imports: every agent that loads CLAUDE.md (main session, subagents, workflow agents)
// gets the product, stack and constitution; a line already in CLAUDE.md or .claude/CLAUDE.md is never repeated ---
const head = "## agent-kit context imports"; // the block's marker: a visible heading, since Claude Code drops HTML comments
const fileLines = (p: string): string[] => (isFile(p) ? lines(fs.readFileSync(p, "utf8")).map((l) => l.replace(/\r$/, "")) : []);
// a CRLF CLAUDE.md (Git for Windows' core.autocrlf) gets its new lines in CRLF too
const eol = isFile("CLAUDE.md") && fs.readFileSync("CLAUDE.md", "utf8").includes("\r\n") ? "\r\n" : "\n";
const imports = ["@.agent-kit/product.md", "@.agent-kit/stack.md", ...(isFile("docs/constitution.md") ? ["@docs/constitution.md"] : [])];
const known = new Set([...fileLines("CLAUDE.md"), ...fileLines(".claude/CLAUDE.md")]);
const rule = "Memory: every memory written while working on this project goes into this project's memory folder, even from a session started elsewhere; never point autoMemoryDirectory at a folder shared by several projects.";
// the REVIEW.md pointer, only while REVIEW.md is there (a file or a link): a pointer, never an @REVIEW.md import
const pointer = "Reviews, `/code-review` included, follow `REVIEW.md` at the repository root.";
const notes: [string, string][] = [[rule, "rule"], ...(fs.lstatSync("REVIEW.md", { throwIfNoEntry: false }) ? [[pointer, "review"] as [string, string]] : [])];
const addNotes = notes.filter(([n]) => ![...known].some((l) => l.trim().replace(/^[-*+] /, "") === n)); // any bullet marker, any indent
const add = imports.filter((l) => !known.has(l));
const shown = `+${[addNotes.map(([, t]) => t).join(" +"), ...add].filter(Boolean).join(" ")}`; // "+rule +review @…"
const body = [...addNotes.flatMap(([n]) => [n, ""]), ...add]; // the notes sit between the heading and the imports
if (!body.length) out("skipped CLAUDE.md context imports (present)\n");
else if (fileLines("CLAUDE.md").includes(head)) { // the block is there: the new lines go above its first import
  let blk = false, done = false;
  const o: string[] = [];
  for (const l of fileLines("CLAUDE.md")) {
    if (l === head) blk = true;
    if (blk && l.startsWith("@") && !done) o.push(...body), (done = true);
    o.push(l);
  }
  if (!done) o.push(...body);
  try {
    fs.writeFileSync("CLAUDE.md", o.map((l) => `${l}${eol}`).join("")); // in place: the file keeps its mode
    out(`merged CLAUDE.md context imports ${shown}\n`);
  } catch {
    out("stopped CLAUDE.md context imports: write failed\n");
    rc = 2;
  }
} else {
  const verb = isFile("CLAUDE.md") ? "merged" : "created";
  const gap = nonEmpty("CLAUDE.md") ? (endsOpen("CLAUDE.md") ? eol + eol : eol) : "";
  fs.appendFileSync("CLAUDE.md", `${gap}${[head, "", ...body].map((l) => `${l}${eol}`).join("")}`);
  out(`${verb} CLAUDE.md context imports ${shown}\n`);
}
process.exitCode = rc;

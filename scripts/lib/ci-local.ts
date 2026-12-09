// The kit CI gates (spec §9.3), run locally AK_PARALLEL_JOBS at a time, printed in gate order, continuing past failures;
// only `modules` skips (no claude). Compact output (a pass is one line, a failure its last 30 lines plus the log path) when
// Claude Code runs it (CLAUDECODE=1) with stdout not a TTY; AK_CHECK_OUTPUT=compact|full forces either (the old AK_COMPACT_QUALITY_LOGS=1 and AK_VERBOSE=1 still do).
// Usage: node scripts/ci-local.ts [--root DIR] [gate ...]   (no gate = all; names listed in GATES; AK_SKIP_GATES="g ..." drops gates, named in the summary)
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readdirSync, realpathSync, statSync, writeSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { jobs, kitRoot, listFiles, pool, run, tempDir } from "./harness.ts";
import { toolsDir } from "./tools.ts";
import { which } from "./which.ts";
import { compactMode, gateAnnotations, runGate } from "../../plugins/ak-quality/src/bin/_compact.ts";

export const GATES: readonly string[] = ["syntax", "manifests", "modules", "lib-identical", "hook-headers", "ts-typecheck", "ts-unit", "skills", "hook-tests", "hook-mutate", "gate-selftests", "context-audit", "reflect", "doctor", "check-all", "spec-bins", "citations", "startup-numbers", "startup-reviews", "work-state", "pr-wait", "forge", "forge-gitlab", "resolver", "graders", "vet-static", "standalone-skills", "private-plugins",
  "doc-links", "config-keys", "secrets", "pins", "smoke-install", "constitution", "changelog-entry", "commit-attribution", "landscape", "audit", "public-export"];
// A SERIAL entry's gates share state, so they run one after another in one job.
export const SERIAL: readonly string[][] = [
  ["manifests", "modules", "smoke-install"], // the claude CLI: shared real ~/.claude state; modules may lay types/ into plugin dirs smoke-install copies
];

export type Result = { gate: string; status: "PASS" | "FAIL" | "SKIP"; secs: number };

/** The `=== summary` block: SKIP lines first, then each gate in order, then the totals. */
export function formatSummary(results: Result[], skipped: string): string {
  const line = (r: Result) => (r.status === "SKIP" ? `SKIP ${r.gate} (AK_SKIP_GATES)` : `${r.status} ${r.gate} (${r.secs} s)`);
  const ordered = [...results.filter((r) => r.status === "SKIP"), ...results.filter((r) => r.status !== "SKIP")];
  const pass = results.filter((r) => r.status === "PASS").length, fail = results.filter((r) => r.status === "FAIL").length;
  return `=== summary\n${ordered.map((r) => `${line(r)}\n`).join("")}ci-local: ${pass} passed, ${fail} failed${skipped ? `, skipped: ${skipped}` : ""}\n`;
}

/** On GitHub Actions, the error annotations naming the failed gates (ak-check-all's gateAnnotations: past 10, the 10th holds the rest). */
export const failAnnotations = (results: Result[]): string => gateAnnotations(results.filter((r) => r.status === "FAIL").map((r) => r.gate));

// ---- gate bodies (each runs in its own `ci-local.ts --gate <name>` process, output to the gate's log) ----

const out = (s: string) => writeSync(1, s);
/** Like inh, but captures stdout and stderr. */
function quiet(cmd: string, args: string[]): { code: number; text: string } {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { code: r.error ? 127 : r.status ?? 128, text: (r.stdout ?? "") + (r.stderr ?? "") };
}
/** Runs a command with this process's stdio; its exit status (127 when it cannot start). */
function inh(cmd: string, args: string[], cwd?: string): number {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.error) { out(`ci-local: cannot run ${cmd}: ${r.error.message}\n`); return 127; }
  return r.status ?? 128;
}
const isFile = (p: string) => { try { return statSync(p).isFile(); } catch { return false; } };

/** Every tracked .sh plus bash-shebang executables in plugins/*\/bin/. */
function shellFiles(root: string): string[] {
  const set = new Set(listFiles(root, /\.sh$/));
  const plugins = join(root, "plugins");
  if (existsSync(plugins)) for (const p of readdirSync(plugins)) {
    const bin = join(plugins, p, "bin");
    if (!existsSync(bin)) continue;
    for (const f of readdirSync(bin)) {
      const path = join(bin, f);
      if (isFile(path) && /^#!.*\b(ba)?sh\b/.test(readFileSync(path, "latin1").split("\n", 1)[0]!)) set.add(`plugins/${p}/bin/${f}`);
    }
  }
  return [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
const inWorkTree = (root: string) => run("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root }).code === 0;

function gateSyntax(root: string): number {
  let bad = 0;
  const files = shellFiles(root);
  for (const f of files) if (inh("bash", ["-n", join(root, f)]) !== 0) { bad++; out(`FAIL bash -n ${f}\n`); }
  out(`syntax: ${files.length - bad} ok, ${bad} failed\n`);
  // A pushed merge left markers in a CHANGELOG once (#97); no other gate reads Markdown that strictly.
  if (inWorkTree(root) && inh("git", ["-C", root, "grep", "-nE", "^(<<<<<<<|>>>>>>>)( |$)"]) === 0) { out("FAIL merge conflict markers (above)\n"); bad++; }
  return bad === 0 ? 0 : 1;
}

const NO_ATTR = '.attribution | .commit == "" and .pr == "" and .sessionUrl == false';

// Since Claude Code 2.1.336 `claude plugin validate` warns on every plugin with a bin/ folder. The kit keeps bin/ (it
// targets the Claude Code CLI, not claude.ai: constitution, Recorded decisions), so the gates run validate without
// --strict and accept exactly this warning, matched on its full text; any other warning or any error fails.
export const BIN_WARNING =
  "bin: claude.ai refuses a plugin with files in its bin/ folder, though Claude Code loads it. To publish there, move the files to another folder and run them by path.";

/** The problems in a `claude plugin validate` run: a non-zero exit, each error, each warning but BIN_WARNING. */
export function validateIssues(code: number, text: string): string[] {
  const issues: string[] = code === 0 ? [] : [`exit ${code}`];
  let kind: "warning" | "error" | undefined;
  let items = 0;
  for (const l of text.split(/\r?\n/)) {
    const head = /Found \d+ (warning|error)s?:/.exec(l);
    if (head) [kind, items] = [head[1] as "warning" | "error", 0];
    else if (kind && /^\s*❯ /.test(l)) {
      items++;
      const t = l.replace(/^\s*❯ /, "").trim();
      if (kind === "error" || t !== BIN_WARNING) issues.push(`${kind}: ${t}`);
    } else if (kind && (l.trim() !== "" || items > 0)) kind = undefined; // the block ends at the first other line
  }
  return issues;
}
/** `claude plugin validate <target>`: 0 when validateIssues finds nothing, else prints them and the output; 1. */
function validate(target: string): number {
  const r = quiet("claude", ["plugin", "validate", target]);
  const issues = validateIssues(r.code, r.text);
  if (!issues.length) return 0;
  out(`${r.text}${issues.map((i) => `validate: ${i}\n`).join("")}`);
  return 1;
}

function gateManifests(root: string): number {
  let bad = 0;
  const mp = join(root, ".claude-plugin/marketplace.json");
  if (validate(mp) !== 0) bad++;
  // validate passes even when a relative source folder is missing, so check each folder here
  const json = (p: string): any => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return {}; } };
  for (const e of (json(mp).plugins ?? []) as { name: string; source: unknown }[]) {
    if (typeof e.source !== "string") continue;
    const dir = join(root, e.source.replace(/^\.\//, ""));
    if (!existsSync(dir) || !statSync(dir).isDirectory()) { bad++; out(`FAIL ${e.name}: source folder ${e.source} does not exist\n`); continue; }
    if (validate(dir) !== 0) { bad++; out(`FAIL ${e.name}: plugin validate\n`); }
    const pj = json(join(dir, ".claude-plugin/plugin.json"));
    const got = pj.name ?? "";
    if (got !== e.name) { bad++; out(`FAIL ${e.name}: plugin.json name is '${got}'\n`); }
    if (typeof pj.version !== "string") { bad++; out(`FAIL ${e.name}: plugin.json has no version\n`); }
    // hooks register in exec form, which needs Claude Code 2.1.139+
    if (pj.engines?.["claude-code"] !== ">=2.1.139") { bad++; out(`FAIL ${e.name}: plugin.json lacks "engines": {"claude-code": ">=2.1.139"}\n`); }
  }
  // the kit's own commits and PRs carry no AI attribution; selftest-gates.ts runs this filter.
  // The public tree has no .claude/: there the commit-attribution gate alone enforces it.
  if (!existsSync(join(root, ".claude"))) out("manifests: attribution check skipped, no .claude/ in this tree\n");
  else if (run("jq", ["-e", NO_ATTR, join(root, ".claude/settings.json")]).code !== 0) {
    bad++; out('FAIL .claude/settings.json: keep "attribution": {"commit": "", "pr": "", "sessionUrl": false}\n');
  }
  out(`manifests: ${bad} failure(s)\n`);
  return bad === 0 ? 0 : 1;
}

function gateModules(root: string): number { // every plugin whose hooks.json names a hooks module: validate, then its *.test.ts(x)
  if (!which("claude")) { out("modules: SKIP, claude is not on PATH (CI installs it)\n"); return 0; }
  let bad = 0, n = 0;
  for (const p of readdirSync(join(root, "plugins")).sort()) {
    const dir = join(root, "plugins", p), hj = join(dir, "hooks/hooks.json");
    let mods: unknown;
    try { mods = JSON.parse(readFileSync(hj, "utf8")).modules ?? []; } catch { continue; }
    if (!Array.isArray(mods) || mods.length === 0) continue;
    n++;
    if (validate(dir) !== 0) { bad++; out(`FAIL plugins/${p}: plugin validate\n`); }
    if (inh("claude", ["plugin", "test", dir]) !== 0) { bad++; out(`FAIL plugins/${p}: plugin test\n`); }
  }
  out(`modules: ${n} plugin(s) with a hooks module, ${bad} failure(s)\n`);
  return bad === 0 ? 0 : 1;
}

/** Gates run as independent parts, each its own pool unit so they fill idle CPUs; the summary joins them. */
export const PARTS: Readonly<Record<string, readonly string[]>> = { "hook-tests": ["hook-tests:fixtures", "hook-tests:red-on-base", "hook-tests:self-test"] };

/** One part of hook-tests (fixtures, red-on-base, self-test), or all three in turn when part is "". */
function gateHookTests(root: string, kit: string, part = ""): number {
  if (!part) return PARTS["hook-tests"]!.map((p) => gateHookTests(root, kit, p.slice("hook-tests:".length))).some((rc) => rc !== 0) ? 1 : 0;
  const t = (...a: string[]) => (inh(process.execPath, [join(kit, "scripts/run-hook-fixtures.ts"), "--root", root, ...a]) === 0 ? 0 : 1);
  if (part === "fixtures") return t(); // AK_HOOK_SHARD=<k>/<n> passes through: share k of the fixtures
  if (!(process.env.AK_HOOK_SHARD || "1/").startsWith("1/")) { out(`hook-tests: ${part} runs in share 1 only\n`); return 0; }
  if (part === "self-test") return t("--self-test");
  let base = "origin/develop"; // a clone of the public repository has main only
  if (run("git", ["rev-parse", "-q", "--verify", `${base}^{commit}`], { cwd: root }).code !== 0) base = "origin/main";
  return t("--red-on-base", base); // neither ref in this clone: the runner prints a skip line
}

/** Results with each gate's parts joined into one: FAIL when a part failed, the longest part's seconds (they run at once). */
export function joinParts(results: Result[]): Result[] {
  const out: Result[] = [];
  for (const r of results) {
    const g = Object.keys(PARTS).find((k) => PARTS[k]!.includes(r.gate));
    const prev = g === undefined ? undefined : out.find((x) => x.gate === g);
    if (g === undefined) out.push(r);
    else if (!prev) out.push({ ...r, gate: g });
    else { if (r.status === "FAIL") prev.status = "FAIL"; prev.secs = Math.max(prev.secs, r.secs); }
  }
  return out;
}

function gateTsTypecheck(root: string, kit: string): number { // strict tsc over plugins/*/src, the skills' .mts scripts and the kit's own tooling (Node runs the .ts as is; no build)
  const tsc = join(kit, "node_modules/typescript/bin/tsc");
  if (!existsSync(join(root, "tsconfig.json"))) { out("ts-typecheck: skipped, no tsconfig.json in this tree\n"); return 0; }
  if (!existsSync(tsc)) { out(`FAIL ts-typecheck: no ${tsc} (run npm ci in the kit checkout)\n`); return 1; }
  if (inh(process.execPath, [tsc, "-p", join(root, "tsconfig.json")]) !== 0) return 1;
  out("ts-typecheck: plugins/*/src and skill scripts typecheck clean\n");
  return 0;
}

function gateConstitution(root: string, kit: string): number { // **Version** equals the newest (first) Version History entry; PR checker self-test passes
  const doc = join(root, "docs/constitution.md");
  if (inh("node", [join(kit, "scripts/check-constitution-version.ts"), "--self-test"]) !== 0) return 1;
  if (!existsSync(doc)) { out("constitution: skipped, no docs/constitution.md in this tree\n"); return 0; }
  const lines = readFileSync(doc, "utf8").split("\n");
  const ver = lines.map((l) => /^\*\*Version\*\*: *([^ |]*)/.exec(l)?.[1]).find((v) => v !== undefined) ?? "";
  const h = lines.findIndex((l) => l.startsWith("## Version History"));
  const hist = (h < 0 ? [] : lines.slice(h)).map((l) => /^- ([^ ]*) \(/.exec(l)?.[1]).find((v) => v !== undefined) ?? "";
  if (!ver || ver !== hist) { out(`FAIL constitution: Version '${ver}' != newest history entry '${hist}'\n`); return 1; }
  out(`constitution: version ${ver} matches history\n`);
  return 0;
}

// Release notes: the overview's index exists and the page holds each plugin's first Unreleased bullet (first line, tags stripped)
const WHAT_CHANGED_PY = String.raw`import re, sys
from html.parser import HTMLParser
class Text(HTMLParser):
    parts = []
    def handle_data(self, d): self.parts.append(d)
page = open(sys.argv[1], encoding="utf-8").read()
t = Text(); t.feed(page); t.close()
text = " ".join("".join(t.parts).replace("*", "").split())  # the bullet drops * too: a literal feat/* in code must match
bad = [] if 'id="changes"' in page else ["no Release notes section"]
for f in sys.argv[2:]:
    m = re.search(r"^## Unreleased\n(.*?)(?=^## |\Z)", open(f, encoding="utf-8").read(), re.S | re.M)
    first = re.search(r"^- (.*)", m.group(1), re.M) if m else None
    if first and " ".join(re.sub(r"[\x60*]", "", first.group(1)).split()) not in text:
        bad.append(f"{f}: first Unreleased bullet missing from the release notes")
print("\n".join(bad) or "landscape: the release notes list every plugin's Unreleased entries")
sys.exit(1 if bad else 0)
`;

function gateLandscape(root: string, kit: string): number { // the reference page builds: every skill, hook, bin and team has its reference row
  const gen = join(kit, "scripts", "landscape/gen.py");
  if (!existsSync(gen)) { out("landscape: skipped, no reference page generator in this tree\n"); return 0; }
  const html = join(tempDir("ak-landscape"), "landscape.html");
  if (inh("python3", ["-I", gen, root, html]) !== 0) return 1;
  // The page is public and leaves out private plugins (no line in the export allowlist), so their entries are not expected.
  const allow = join(root, "scripts", "export", "public-paths.txt");
  const pub = existsSync(allow) ? new Set(readFileSync(allow, "utf8").split("\n").map((l) => l.trim().replace(/\/$/, ""))) : null;
  const changelogs = readdirSync(join(root, "plugins")).sort().filter((p) => pub === null || pub.has(`plugins/${p}`))
    .map((p) => join(root, "plugins", p, "CHANGELOG.md")).filter(existsSync);
  return spawnSync("python3", ["-I", "-", html, ...changelogs], { input: WHAT_CHANGED_PY, stdio: ["pipe", "inherit", "inherit"] }).status === 0 ? 0 : 1;
}

function gatePublicExport(root: string, kit: string): number { // a dry-run publish of HEAD: the export holds no internal path, word or private plugin, and versions
  const x = join(kit, "scripts", "export/export-public.ts");
  if (!existsSync(x)) { out("public-export: skipped, no export tooling in this tree\n"); return 0; }
  const pub = join(kit, "scripts", "export/publish.ts");
  if (inh(process.execPath, [x, "--self-test"]) !== 0 || inh(process.execPath, [pub, "--self-test"]) !== 0) return 1;
  return inh(process.execPath, [pub, "HEAD", join(tempDir("ak-export"), "tree")], root) === 0 ? 0 : 1;
}

/** Steps (run in order, stopping at the first failure) of a gate that runs a script, else undefined. */
function scriptSteps(g: string, root: string, kit: string): [string, string[], string?][] | undefined {
  const S = join(kit, "scripts");
  // test files run at once: AK_TEST_CONCURRENCY (internal, set by the parent run, see testConcurrency), else jobs()
  const tc = /^[1-9][0-9]*$/.test(process.env.AK_TEST_CONCURRENCY ?? "") ? process.env.AK_TEST_CONCURRENCY! : String(jobs());
  // node --test on the *.test.ts files of tests/<dir> (`only`: that one file; `except`: all but that one); Node 24 runs no
  // bare directory, so they are listed here, not by a shell glob
  const nodeTest = (dir: string, o: { only?: string; except?: string } = {}): [string, string[]][] => {
    const d = join(root, "tests", dir), want = o.only ?? ".test.ts";
    const files = existsSync(d) ? readdirSync(d).filter((f) => (o.only ? f === o.only : f.endsWith(".test.ts") && f !== o.except)).sort().map((f) => join(d, f)) : [];
    return files.length ? [["node", ["--test", `--test-concurrency=${tc}`, ...files]]] : [["node", ["-e", `console.error("no ${want} file in tests/${dir}"); process.exit(1)`]]];
  };
  switch (g) {
    case "lib-identical": return [["node", [join(S, "check-lib-identical.ts"), root]]];
    case "hook-headers": return [["node", [join(S, "check-hook-headers.ts"), root]]];
    case "skills": return [["node", [join(S, "check-skills.ts"), root]]];
    case "hook-mutate": return [["node", [join(S, "run-hook-fixtures.ts"), "--root", root, "--mutate"]]];
    case "ts-unit": return [["node", ["--test", `--test-concurrency=${tc}`, `${root}/tests/ts/*.test.mjs`.replace(/\\/g, "/"), `${root}/tests/tooling/*.test.ts`.replace(/\\/g, "/")]]];
    case "gate-selftests": return [["node", [join(S, "selftest-gates.ts")]]];
    case "context-audit": return [["python3", [join(root, "tests/audit/check.py")]]];
    case "reflect": return [["python3", [join(root, "tests/reflect/check.py")]]];
    case "doctor": return nodeTest("doctor");
    case "check-all": return nodeTest("check-all");
    case "spec-bins": return nodeTest("spec-bins");
    case "citations": return nodeTest("citations");
    case "startup-numbers": return nodeTest("startup-numbers");
    case "startup-reviews": return nodeTest("startup-reviews");
    case "work-state": return nodeTest("work-state");
    case "pr-wait": return nodeTest("pr-wait");
    case "forge": return nodeTest("forge", { except: "gitlab.test.ts" });
    case "forge-gitlab": return nodeTest("forge", { only: "gitlab.test.ts" });
    case "resolver": return [["node", [join(S, "test-resolver.ts"), "--root", root]], ["node", [join(root, "tests/workflows/gather-engine.test.mjs"), root]]];
    case "graders": return [["python3", [join(root, "tests/graders/check.py")]]];
    case "vet-static": return [["node", [join(S, "vet-static.ts"), root]], ...nodeTest("vet")];
    case "standalone-skills": return [["node", [join(root, "tests/standalone/check.mjs"), root]]];
    case "private-plugins": { // node --test on tests/private/*/*.test.ts; the public tree drops tests/*/<private name>/
      const d = join(root, "tests/private");
      const files = existsSync(d) ? readdirSync(d).sort().filter((p) => statSync(join(d, p)).isDirectory()).flatMap((p) => readdirSync(join(d, p)).filter((f) => f.endsWith(".test.ts")).sort().map((f) => join(d, p, f))) : [];
      return files.length ? [["node", ["--test", `--test-concurrency=${tc}`, ...files]]] : [["node", ["-e", 'console.log("private-plugins: skipped (no private tests)")']]];
    }
    case "config-keys": return [["node", [join(S, "check-config-keys.ts"), root]]];
    case "secrets": return [["node", [join(S, "check-template-vars.ts"), root]]];
    case "pins": return [["node", [join(S, "check-sha-pins.ts"), root]]];
    case "audit": return [["npm", ["audit", "--audit-level=high"], root]]; // the network: offline it fails, as any audit check
    case "smoke-install": return [["node", [join(S, "smoke-install.ts"), root]]];
    case "changelog-entry": return [["node", [join(S, "check-changelog-entry.ts")], root]];
    case "commit-attribution": return [["node", [join(S, "check-commit-attribution.ts")], root]];
  }
  return undefined;
}

/** Runs one gate in this process; its exit status (2 for an unknown name). */
export function gateBody(g: string, root: string, kit: string): number {
  switch (g) {
    case "syntax": return gateSyntax(root);
    case "manifests": return gateManifests(root);
    case "modules": return gateModules(root);
    case "hook-tests": return gateHookTests(root, kit);
    case "hook-tests:fixtures": case "hook-tests:red-on-base": case "hook-tests:self-test": return gateHookTests(root, kit, g.slice("hook-tests:".length));
    case "ts-typecheck": return gateTsTypecheck(root, kit);
    case "constitution": return gateConstitution(root, kit);
    case "landscape": return gateLandscape(root, kit);
    case "public-export": return gatePublicExport(root, kit);
    case "doc-links": { // with the export tooling: it reads the allowlist and lays the public/ overlay at the root
      const f = join(kit, "scripts", "export/check-doc-links.ts");
      if (!existsSync(f)) { out("doc-links: skipped, no export tooling in this tree\n"); return 0; }
      return inh("node", [f, root]);
    }
  }
  const steps = scriptSteps(g, root, kit);
  if (!steps) { out(`unknown gate '${g}' (known: ${GATES.join(" ")})\n`); return 2; }
  for (const [cmd, args, cwd] of steps) { const rc = inh(cmd, args, cwd); if (rc !== 0) return rc; }
  return 0;
}

// ---- the runner ----

/** Runs each gate with runOne, SERIAL groups one after another in one job, at most n jobs at once; `emit` gets each gate's
 *  `=== name` block in gate order as soon as it and its predecessors are done. */
export async function runGates(
  gates: string[], runOne: (g: string) => Promise<{ rc: number; log: string }>, n: number, emit: (s: string) => void,
): Promise<Result[]> {
  const done: (Result & { log: string })[] = [];
  let next = 0;
  const flush = () => {
    while (next < gates.length && done[next]) { emit(`=== ${gates[next]}\n${done[next]!.log}`); next++; }
  };
  const planned = new Set<number>();
  const units: number[][] = [];
  gates.forEach((g, i) => {
    if (planned.has(i)) return;
    const u = [i];
    for (const grp of SERIAL) {
      if (!grp.includes(g)) continue;
      for (let j = i + 1; j < gates.length; j++) if (grp.includes(gates[j]!)) { u.push(j); planned.add(j); }
    }
    units.push(u);
  });
  await pool(units, n, async (u) => {
    for (const i of u) {
      const t = Date.now();
      let rc = 1, log = "";
      try { ({ rc, log } = await runOne(gates[i]!)); } catch { log = `ci-local: gate ${gates[i]} did not finish\n`; }
      const secs = Math.floor((Date.now() - t) / 1000);
      if (process.env.CI) process.stderr.write(`ci-local: ${gates[i]} ended (rc ${rc}) after ${secs} s\n`); // CI: a cancelled job's log still shows it
      done[i] = { gate: gates[i]!, status: rc === 0 ? "PASS" : "FAIL", secs, log };
      flush();
    }
    return "";
  });
  return done.map(({ gate, status, secs }) => ({ gate, status, secs }));
}

/** Test files a gate's `node --test` runs at once: jobs() when the run has one gate, else 1 (the pool already runs jobs() gates
 *  at once, so heavy processes stay near AK_PARALLEL_JOBS). */
export function testConcurrency(gateCount: number): number {
  return gateCount === 1 ? jobs() : 1;
}

/** Fetches the pinned tools (`node scripts/tools.ts`); AK_CI_LOCAL_SKIP_TOOLS=1 (internal, set by the unit tests so they never download) skips it. */
export function toolsStep(entry: string, env: NodeJS.ProcessEnv = process.env, runIt: (cmd: string, args: string[]) => number = inh): void {
  if (env.AK_CI_LOCAL_SKIP_TOOLS === "1") return;
  if (runIt(process.execPath, [entry]) !== 0) out("ci-local: scripts/tools.ts failed; gates fall back to gitleaks/rg on the PATH\n");
}

export async function main(argv: string[]): Promise<number> {
  const kit = kitRoot();
  let root = kit;
  if (argv[0] === "--root") {
    try { root = realpathSync(resolve(argv[1] ?? "")); } catch { out(`ci-local: no such dir: ${argv[1] ?? ""}\n`); return 64; }
    argv = argv.slice(2);
  }
  if (argv[0] === "--gate") return gateBody(argv[1]!, root, kit); // internal: one gate's body, in its own process

  const compact = compactMode("ci-local");
  // Where scripts/lib/tools.ts pins no binary (Linux arm64) the gates use gitleaks/rg from the PATH (docs/setup.md).
  toolsStep(join(kit, "scripts/tools.ts"));
  process.env.PATH = `${process.env.PATH}${delimiter}${toolsDir(kit)}`; // last: a PATH rg wins; the pinned one serves a runner without it (the vet test needs rg)

  const requested = argv.length ? argv : [...GATES];
  const skip = (process.env.AK_SKIP_GATES ?? "").split(/\s+/).filter(Boolean); // gates a CI job cannot run on its OS; the job names each with its reason
  const skippedResults: Result[] = [];
  let gates = requested;
  for (const g of skip) if (gates.includes(g)) { gates = gates.filter((x) => x !== g); skippedResults.push({ gate: g, status: "SKIP", secs: 0 }); }

  gates = gates.flatMap((g) => PARTS[g] ?? [g]);
  process.env.AK_TEST_CONCURRENCY = String(testConcurrency(gates.length)); // internal: each `--gate` child reads it
  const logs = tempDir("ak-ci-local");
  const self = join(kit, "scripts/ci-local.ts");
  let k = 0;
  const runOne = async (g: string) => { // each gate's output goes to its own log, printed whole
    const logPath = join(logs, `${k++}.log`);
    const fd = openSync(logPath, "w");
    let rc: number;
    try { rc = await runGate(g, compact, process.execPath, [self, "--root", root, "--gate", g], {}, fd); } finally { closeSync(fd); }
    return { rc, log: readFileSync(logPath, "utf8") };
  };
  const results = joinParts(await runGates(gates, runOne, jobs(), (s) => out(s)));
  out(formatSummary([...skippedResults, ...results], process.env.AK_SKIP_GATES ?? ""));
  if (process.env.GITHUB_ACTIONS === "true") out(failAnnotations(results));
  return results.some((r) => r.status === "FAIL") ? 1 : 0;
}

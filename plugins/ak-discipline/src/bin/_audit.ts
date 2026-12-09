// /ak-init's dependency audit, for ak-init-apply --print-audit and --audit: the lockfile-to-command table, the root
// lockfiles git tracks (names case-exact), an audit the project already runs, the dry-run block and the options that
// add something missing, and the add-only writes (the ak-git template with its FILL-IN values filled, the
// qualityGates.ci entries appended last). Templates come from ak-git, found through ak-forge on PATH.
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, at, branches, git, pretty, runBin, which } from "../lib.ts";
import { out } from "./_kit-common.ts";

export type Eco = "npm" | "pnpm" | "yarn" | "python" | "go" | "cargo";
/** The one command table: the check's run, the step name after "Audit dependencies: ", the dry run's command. */
export const COMMANDS = {
  pnpm: "pnpm audit --audit-level high",
  npm: "npm audit --audit-level=high",
  yarn: "yarn npm audit --all --recursive --severity high",
  uv: "set -o pipefail; uv export --frozen --format requirements.txt --no-emit-workspace | pip-audit --disable-pip -r /dev/stdin",
  poetry: "set -o pipefail; poetry export --format requirements.txt --all-groups | pip-audit --disable-pip -r /dev/stdin",
  requirements: "pip-audit --disable-pip --no-deps", // then -r <file> per git-tracked root requirements*.txt
  go: "go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./...",
  cargo: "cargo audit",
} as const;
const FAILS: Record<Eco, string> = {
  npm: "high or critical advisories", pnpm: "high or critical advisories", yarn: "high or critical advisories",
  python: "any known vulnerability", go: "vulnerabilities reachable from this code", cargo: "any known vulnerability",
};
const JS_PATHS = ["package.json", "**/package.json"];
const LOCKS = ["pnpm-lock.yaml", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "uv.lock", "poetry.lock", "go.sum", "Cargo.lock", "bun.lock", "bun.lockb"];
export const WORKFLOW = ".github/workflows/dependency-audit.yml";
export const GL_JOB = ".gitlab/dependency-audit.yml";
const GL_CI = ".gitlab-ci.yml";
const CFG = ".agent-kit/config.json";
const NO_LOCK = "dependency audit: no supported lockfile (pnpm, npm, yarn, uv/poetry/pip, Go, Cargo); not offered";

export interface Audit { eco: Eco; lockfile: string; command: string; paths: string[] }
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (p: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return undefined;
  }
};

/** Audit commands by ecosystem; osv-scanner, trivy and snyk audit every one. */
const AUDIT_RE: [RegExp, Eco[]][] = [
  [/(^|[^\w-])npm(@\S+)? audit\b/, ["npm"]],
  [/\bpnpm(@\S+)? audit\b/, ["pnpm"]],
  [/\byarn(@\S+)? (npm )?audit\b/, ["yarn"]],
  [/\bpip-audit\b|\bsafety\b/, ["python"]],
  [/\bgovulncheck\b/, ["go"]],
  [/\bcargo[ -]audit\b/, ["cargo"]],
  [/\bosv-scanner\b|\btrivy\b|\bsnyk test\b/, ["npm", "pnpm", "yarn", "python", "go", "cargo"]],
];
/** The ecosystems a run line audits, directly or through a package.json script it runs. */
export function audited(line: string, scripts: Obj): Eco[] {
  const ecos = new Set<Eco>();
  const scan = (s: string) => {
    for (const [re, es] of AUDIT_RE) if (re.test(s)) for (const e of es) ecos.add(e);
  };
  scan(line);
  for (const m of line.matchAll(/\b(?:npm run(?:-script)?|pnpm(?: run)?|yarn(?: run)?|bun run)\s+([\w:.-]+)/g)) {
    const body = scripts[m[1]];
    if (typeof body === "string") scan(body);
  }
  return [...ecos];
}

/** The forge the offer is for, and ak-git's plugin folder (from ak-forge's real path); undefined without ak-forge. */
export function forge(): { name: "github" | "gitlab"; plugin: string } | undefined {
  const bin = which("ak-forge");
  if (!bin) return undefined;
  const real = fs.realpathSync(bin);
  const [name = "", , p = "-"] = runBin(real, ["which", "--offline"]).stdout.trim().split(" ");
  const tracked = git(["ls-files", "--error-unmatch", "--", GL_CI]).status === 0;
  const f = name === "gitlab" || ((name === "none" || p === "-") && tracked) ? "gitlab" : "github";
  return { name: f, plugin: path.dirname(path.dirname(real)) };
}

/** The template file inside the ak-git folder; undefined when its real path leaves that folder. */
function template(plugin: string, rel: string): string | undefined {
  try {
    const t = fs.realpathSync(path.join(plugin, "templates", rel));
    return t.startsWith(fs.realpathSync(plugin) + path.sep) ? fs.readFileSync(t, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

/** The template with only its FILL-IN values filled: every line marked `# FILL-IN: <what>` gets its quoted value
 * replaced (a JSON string; in a GitHub `branches:` filter with `\` before the glob characters + ! * ? [ ]) and loses
 * the mark. */
export function fill(text: string, values: { branch: string; stage?: string }): string {
  return text.replace(/^(.*)"[^"\n]*"(.*?) # FILL-IN: (the development branch|a stage your stages: list declares)$/gm, (_l, a: string, b: string, what: string) => {
    const v = what.startsWith("a stage") ? (values.stage ?? "test") : /^\s*branches:/.test(a) ? values.branch.replace(/[+!*?[\]]/g, "\\$&") : values.branch;
    return `${a}${JSON.stringify(v)}${b}`;
  });
}

/** GitLab: the stage the project declares (`test` when stages: is absent or lists it, else its first entry). */
export function stageOf(ci: string | undefined): string {
  if (ci === undefined) return "test";
  const ls = ci.split("\n");
  const i = ls.findIndex((l) => /^stages:/.test(l));
  if (i < 0) return "test";
  const strip = (s: string) => s.replace(/#.*$/, "").trim().replace(/^["']|["']$/g, "");
  let st: string[];
  const flow = /^stages:\s*\[(.*)\]/.exec(ls[i]);
  if (flow) st = flow[1].split(",").map(strip).filter(Boolean);
  else {
    st = [];
    for (const l of ls.slice(i + 1)) {
      if (/^\s*(#.*)?$/.test(l)) continue;
      const m = /^\s*-\s*(.*)$/.exec(l);
      if (!m || !/^\s|^-/.test(l)) break;
      st.push(strip(m[1]));
    }
  }
  return st.length === 0 || st.includes("test") ? "test" : st[0];
}

/** GitLab: .gitlab-ci.yml with one `- local:` entry added to its block-list include: (or a new include: at the end);
 * undefined when include: is a single string, a map or a flow list (changing it would rewrite a line). */
export function withInclude(ci: string): string | undefined {
  const add = `- local: ${GL_JOB}`;
  const ls = ci.split("\n");
  const i = ls.findIndex((l) => /^include:/.test(l));
  if (i < 0) return `${ci}${ci === "" || ci.endsWith("\n") ? "" : "\n"}include:\n  ${add}\n`;
  if (!/^include:\s*(#.*)?$/.test(ls[i])) return undefined; // a string, flow list or flow map on the key's line
  let last = -1, ind = "";
  for (let j = i + 1; j < ls.length; j++) {
    const l = ls[j];
    if (/^\s*(#.*)?$/.test(l)) continue; // blank or comment
    if (last < 0) {
      const m = /^(\s*)- /.exec(l);
      if (!m) return undefined; // a map
      ind = m[1];
    }
    const lind = (/^\s*/.exec(l) as RegExpExecArray)[0].length;
    if (lind < ind.length || (lind === ind.length && !l.slice(lind).startsWith("- "))) break; // the next key
    last = j;
  }
  if (last < 0) return undefined;
  ls.splice(last + 1, 0, `${ind}${add}`);
  return ls.join("\n");
}

interface Found {
  root: string[]; // git-tracked root files
  audits: Audit[];
  lines: string[];
  jsChoice: string[];
}

/** Root lockfiles git tracks and the audit each gets. */
export function detect(js: string): Found {
  const files = git(["ls-files", "-z"]).stdout.split("\0").filter(Boolean);
  const root = files.filter((f) => !f.includes("/"));
  const has = (f: string) => root.includes(f);
  const lines: string[] = [];
  const sub = files.filter((f) => f.includes("/") && LOCKS.includes(f.slice(f.lastIndexOf("/") + 1)));
  const pkg = has("package.json") ? readJson("package.json") : undefined;
  const pm = at(pkg, "packageManager");
  const [pmName, pmVer = ""] = typeof pm === "string" ? pm.split("@") : [""];
  const major = Number(pmVer.split(".")[0]);
  const npmLocks = ["package-lock.json", "npm-shrinkwrap.json"].filter(has);
  let jsPresent = [...(has("pnpm-lock.yaml") ? ["pnpm"] : []), ...(npmLocks.length ? ["npm"] : []), ...(has("yarn.lock") ? ["yarn"] : [])];
  let jsChoice: string[] = [];
  if (jsPresent.length > 1) {
    if (jsPresent.includes(pmName)) jsPresent = [pmName];
    else if (jsPresent.includes(js)) jsPresent = [js];
    else [jsChoice, jsPresent] = [[...jsPresent].sort(), []];
  }
  const audits: Audit[] = [];
  for (const e of jsPresent) {
    if (e === "pnpm") audits.push({ eco: "pnpm", lockfile: "pnpm-lock.yaml", command: COMMANDS.pnpm, paths: ["pnpm-lock.yaml", ...JS_PATHS, "pnpm-workspace.yaml"] });
    if (e === "npm") audits.push({ eco: "npm", lockfile: npmLocks.join(", "), command: COMMANDS.npm, paths: [...npmLocks, ...JS_PATHS] });
    // Yarn 2+: a yarn@2+ packageManager, else a .yarnrc.yml (Yarn 1 has none)
    if (e === "yarn" && (pmName === "yarn" ? major >= 2 : has(".yarnrc.yml"))) audits.push({ eco: "yarn", lockfile: "yarn.lock", command: COMMANDS.yarn, paths: ["yarn.lock", ...JS_PATHS, ".yarnrc.yml"] });
    else if (e === "yarn") lines.push("dependency audit: yarn 1 not supported (its audit exit code ignores --level); Yarn 4 runs yarn npm audit");
  }
  // A name goes into the local check's shell command (bash -c): only plain characters, the rest is reported. The CI
  // templates glob requirements*.txt and quote each name, so they audit every one.
  const allReqs = root.filter((f) => /^requirements.*\.txt$/.test(f)).sort();
  const reqs = allReqs.filter((f) => /^[\w.-]+$/.test(f));
  const odd = allReqs.filter((f) => !reqs.includes(f));
  if (odd.length) lines.push(`dependency audit: the local check skips (name outside A-Z a-z 0-9 . _ -): ${odd.join(", ")}; the CI workflow or job audits every root requirements*.txt`);
  const py: string[] = [], pyLocks: string[] = [], pyPaths: string[] = [];
  if (has("uv.lock")) py.push(COMMANDS.uv.replace("set -o pipefail; ", "")), pyLocks.push("uv.lock"), pyPaths.push("uv.lock", "pyproject.toml");
  if (has("poetry.lock")) py.push(COMMANDS.poetry.replace("set -o pipefail; ", "")), pyLocks.push("poetry.lock"), pyPaths.push("poetry.lock", "pyproject.toml");
  if (reqs.length) py.push([COMMANDS.requirements, ...reqs.map((r) => `-r ${r}`)].join(" ")), pyLocks.push(...reqs), pyPaths.push("requirements*.txt");
  if (py.length) {
    const pipe = py.some((c) => c.includes(" | ")) ? "set -o pipefail; " : "";
    audits.push({ eco: "python", lockfile: pyLocks.join(", "), command: pipe + py.join(" && "), paths: [...new Set(pyPaths)] });
  }
  if (has("go.sum")) audits.push({ eco: "go", lockfile: "go.sum", command: COMMANDS.go, paths: ["go.mod", "go.sum", "**/*.go"] });
  if (has("Cargo.lock")) audits.push({ eco: "cargo", lockfile: "Cargo.lock", command: COMMANDS.cargo, paths: ["Cargo.toml", "Cargo.lock"] });
  const bun = ["bun.lock", "bun.lockb"].filter(has);
  if (bun.length) lines.push(`dependency audit: bun not supported (${bun.join(", ")}); not offered`);
  if (!audits.length && !jsChoice.length && !lines.length) lines.push(NO_LOCK);
  if (sub.length) lines.push(`dependency audit: not covered (not at the root): ${sub.join(", ")}`);
  return { root, audits, lines, jsChoice };
}

export interface Offer {
  found: Found;
  forge: ReturnType<typeof forge>;
  wf: boolean; // the workflow (GitHub) or job (GitLab) can be added
  checks: Audit[]; // the audits that get a check
  names: Map<Audit, string>;
  lines: string[];
  options: [string, string][];
  ciFile?: string; // GitLab: .gitlab-ci.yml text, undefined when absent
}

/** What is offered: options only for what is missing (a CI audit, the template file, a check running an audit). */
export function offer(js: string, ciAudits: string[], branch: string): Offer {
  const found = detect(js);
  const fg = forge();
  const lines: string[] = [];
  const cfg = readJson(CFG);
  const sc = at(readJson("package.json"), "scripts");
  const scripts: Obj = isObj(sc) ? sc : {};
  const ci = at(cfg, "qualityGates", "ci");
  const rows = Array.isArray(ci) ? ci : [];
  const local = new Set(rows.flatMap((r) => (typeof at(r, "run") === "string" ? audited(at(r, "run") as string, scripts) : [])));
  const inCi = new Set<Eco>();
  for (const c of ciAudits) {
    const [file = "", job = "", ...rest] = c.split("|");
    for (const e of audited(rest.join("|"), scripts)) inCi.add(e);
    lines.push(`dependency audit: found in ${file} (job ${job}); no template offered`);
  }
  const gitlab = fg?.name === "gitlab";
  const tfile = gitlab ? GL_JOB : WORKFLOW;
  const present = fs.existsSync(tfile);
  const checks = found.audits.filter((a) => !local.has(a.eco) && !inCi.has(a.eco));
  if (!found.audits.length) return { found, forge: fg, wf: false, checks: [], names: new Map(), lines, options: [] };
  if (!fg) lines.push("dependency audit: workflow not offered (ak-git not enabled)");
  else if (present && !ciAudits.length) {
    if (checks.length) lines.push(`skipped ${tfile} (exists)`);
    else {
      const job = gitlab ? (/^(dependency-audit-[\w-]+):/m.exec(fs.readFileSync(tfile, "utf8"))?.[1] ?? "dependency-audit") : "audit";
      lines.push(`dependency audit: found in ${tfile} (job ${job}); no template offered`);
    }
  }
  const wf = !!fg && !present && !ciAudits.length;
  const taken = new Set(rows.map((r) => at(r, "name")).filter((n): n is string => typeof n === "string"));
  const names = new Map<Audit, string>();
  for (const a of checks) names.set(a, found.audits.length === 1 && !taken.has("audit") ? "audit" : `audit-${a.eco}`);
  const ciFile = gitlab && fs.existsSync(GL_CI) ? fs.readFileSync(GL_CI, "utf8") : undefined;
  const dev = branch || "the development branch";
  const prs = gitlab ? "merge requests" : "PRs";
  const both = gitlab ? "Job and check (recommended)" : "Workflow and check (recommended)";
  const only = gitlab ? "Job only" : "Workflow only";
  const writes = gitlab
    ? ciFile === undefined
      ? `Creates ${GL_CI} holding only the audit jobs. This starts the project's first pipelines`
      : `Writes ${GL_JOB} and includes it from ${GL_CI}`
    : `Copies ${WORKFLOW}`;
  const options: [string, string][] = [];
  if (wf && checks.length) options.push([both, `${writes} and adds the audit check to ${CFG}. A new advisory can turn open ${prs} red until it is fixed on ${dev}.`]);
  if (wf) options.push([only, `${writes}; no local check.`]);
  if (checks.length) options.push(["Check only", `Adds the audit check to ${CFG}; /check-all runs it, CI does not.`]);
  if (options.length) options.push(["Skip", "Writes nothing; /ak-init asks again next time."]);
  return { found, forge: fg, wf, checks, names, lines, options, ciFile };
}

/** The dry-run block: per audit its lockfile, command, what fails it and its check; the workflow or job once. */
export function dryRun(o: Offer, branch: string): string[] {
  const dev = branch || "the development branch";
  const gitlab = o.forge?.name === "gitlab";
  const b = ["Dependency audit — dry run: nothing written yet"];
  const row = (k: string, v: string) => b.push(`  ${k.padEnd(9)} ${v}`);
  o.found.audits.forEach((a, i) => {
    if (!o.checks.includes(a) && !o.wf) return;
    row("lockfile", a.lockfile);
    row("command", a.command);
    row("fails on", FAILS[a.eco]);
    if (i === 0 && o.wf) {
      if (!gitlab) row("workflow", WORKFLOW), row("runs on", `pull requests, pushes to ${dev}, daily at 06:17 UTC`);
      else {
        row("job", o.ciFile === undefined ? `${GL_CI} (a new file: the project's first pipelines)` : `${GL_JOB} (included from ${GL_CI})`);
        row("runs on", `merge requests, pushes to ${dev}, a daily schedule you add`);
      }
    }
    if (o.checks.includes(a)) {
      const json = JSON.stringify(entry(a, o.names.get(a) as string), null, 2).split("\n");
      row("check", json[0]);
      for (const l of json.slice(1)) b.push(`            ${l}`);
    }
  });
  return b;
}

const entry = (a: Audit, name: string) => ({ name, run: a.command, network: true, paths: a.paths });

/** --print-audit: writes nothing. */
export function printAudit(js: string, ciAudits: string[], branch: string): void {
  const o = offer(js, ciAudits, branch);
  if (o.found.jsChoice.length) out(`js-choice ${o.found.jsChoice.join(",")}\n`);
  if (o.options.length) {
    out(`${dryRun(o, branch).join("\n")}\noptions ${o.options.map(([l]) => l).join(", ")}\n`);
    for (const [l, d] of o.options) out(`option ${l} - ${d}\n`);
  }
  for (const l of [...o.found.lines, ...o.lines]) out(`${l}\n`);
}

/** --audit <both|workflow|check|skip>: the add-only writes; returns the exit code (2 when a file could not be read). */
export function applyAudit(mode: string, js: string, ciAudits: string[], devB: string): number {
  if (mode === "skip") {
    out("skipped dependency audit (declined)\n");
    return 0;
  }
  const branch = devB || branches(akConfig(process.cwd()), process.cwd()).development;
  const o = offer(js, ciAudits, branch);
  let rc = 0;
  if (o.found.jsChoice.length) out(`dependency audit: ${o.found.jsChoice.join(" and ")} lockfiles and no packageManager; pass --js to audit one\n`);
  if (!o.found.audits.length) {
    for (const l of [...o.found.lines, ...o.lines]) out(`${l}\n`);
    return 0;
  }
  if (mode === "both" || mode === "workflow") {
    const file = o.forge?.name === "gitlab" ? GL_JOB : WORKFLOW;
    if (!o.wf) for (const l of o.lines) out(`${l}\n`);
    else if (git(["check-ref-format", "--branch", branch]).status !== 0) {
      out(`stopped ${file}: invalid development branch '${branch}'; pass --branches\n`);
      rc = 2;
    } else if (!/^[\w./+-]+$/.test(branch)) {
      // the branch lands in a YAML string, a GitLab rules: expression and a shell variable: " $ ! and the like break one
      out(`stopped ${file}: development branch '${branch}' has a character the template cannot hold (only A-Z a-z 0-9 . _ / + -); pass --branches\n`);
      rc = 2;
    }
    else if (o.forge?.name === "gitlab") rc = Math.max(rc, writeGitlab(o, branch));
    else rc = Math.max(rc, writeGithub(o, branch));
  }
  if (mode === "both" || mode === "check") rc = Math.max(rc, appendChecks(o));
  return rc;
}

const cmds = (o: Offer) => o.found.audits.map((a) => a.command).join(", ");

function create(p: string, text: string): string {
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, { flag: "wx", mode: 0o644 });
    return "";
  } catch (e) {
    return (e as NodeJS.ErrnoException).code ?? "error";
  }
}

function writeGithub(o: Offer, branch: string): number {
  const t = template(o.forge!.plugin, "workflows/dependency-audit.yml");
  if (t === undefined) return out(`stopped ${WORKFLOW}: the ak-git template was not found\n`), 2;
  const e = create(WORKFLOW, fill(t, { branch }));
  if (e) return out(`stopped ${WORKFLOW} write failed (${e})\n`), 2;
  out(`created ${WORKFLOW} (${cmds(o)})\n`);
  out(`remind ${WORKFLOW} - pushing it needs the GitHub "workflow" token scope: gh auth refresh -s workflow\n`);
  const def = git(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).stdout.trim().replace(/^origin\//, "");
  if (def && def !== branch) out(`remind the daily run starts once ${WORKFLOW} reaches ${def}, the default branch\n`);
  return 0;
}

function writeGitlab(o: Offer, branch: string): number {
  const t = template(o.forge!.plugin, "gitlab/dependency-audit.yml");
  if (t === undefined) return out(`stopped ${GL_JOB}: the ak-git template was not found\n`), 2;
  const text = fill(t, { branch, stage: stageOf(o.ciFile) });
  if (o.ciFile === undefined) {
    const e = create(GL_CI, text);
    if (e) return out(`stopped ${GL_CI} write failed (${e})\n`), 2;
    out(`created ${GL_CI} (dependency-audit jobs only; the project's first pipelines)\n`);
  } else {
    const next = withInclude(o.ciFile);
    if (next === undefined) return out(`stopped ${GL_CI}: its include: is not a block list; add "- local: ${GL_JOB}" to it by hand\n`), 2;
    const e = create(GL_JOB, text);
    if (e) return out(`stopped ${GL_JOB} write failed (${e})\n`), 2;
    out(`created ${GL_JOB} (${cmds(o)})\n`);
    try {
      fs.writeFileSync(GL_CI, next); // in place: the file keeps its mode
      out(`merged ${GL_CI} include ${GL_JOB}\n`);
    } catch {
      return out(`stopped ${GL_CI} include: write failed; add "- local: ${GL_JOB}" by hand\n`), 2;
    }
  }
  for (const l of [
    "To run the audit daily, add a pipeline schedule in GitLab",
    "(Build > Pipeline schedules > New schedule):",
    "  description    Dependency audit",
    "  interval       17 6 * * *   (06:17 every day)",
    "  time zone      UTC",
    `  target branch  ${branch}`,
    "Note: a schedule starts every job whose rules allow it, deploy jobs",
    "included. Keep them out with this rule on each such job:",
    '  - if: $CI_PIPELINE_SOURCE == "schedule"',
    "    when: never",
    "Note: the schedule runs as its owner, who must be allowed to merge",
    `into ${branch}.`,
  ]) out(`remind ${l}\n`);
  return 0;
}

/** The check entries, appended last to qualityGates.ci; every existing entry kept as it is. */
function appendChecks(o: Offer): number {
  if (!o.checks.length) return out(`skipped ${CFG} qualityGates.ci audit (a check or CI job already runs it)\n`), 0;
  if (!fs.existsSync(CFG)) return out(`skipped ${CFG} qualityGates.ci audit (no ${CFG})\n`), 0;
  const cfg = readJson(CFG);
  const qg = at(cfg, "qualityGates");
  const ci = at(qg, "ci");
  if (!isObj(cfg) || (qg !== undefined && !isObj(qg)) || (ci !== undefined && !Array.isArray(ci)))
    return out(`stopped ${CFG} is not a JSON object with a qualityGates.ci list; add the audit check by hand\n`), 2;
  const add = o.checks.map((a) => entry(a, o.names.get(a) as string));
  try {
    fs.writeFileSync(CFG, pretty({ ...cfg, qualityGates: { ...(qg as Obj | undefined), ci: [...((ci as unknown[]) ?? []), ...add] } }));
  } catch {
    return out(`stopped ${CFG} qualityGates.ci: write failed\n`), 2;
  }
  out(`merged ${CFG} qualityGates.ci ${add.map((a) => a.name).join(", ")}\n`);
  return 0;
}

/** Takes the audit flags out of argv (so the --bundles parse sees only its own); a usage error as a string. */
export function auditArgs(argv: string[]): { mode: string; js: string; ci: string[]; branch: string; err?: string } {
  const a = { mode: "", js: "", ci: [] as string[], branch: "" };
  for (let i = 0; i < argv.length; ) {
    const [k, v] = [argv[i], argv[i + 1]];
    if (!["--audit", "--js", "--ci-audit", "--branch"].includes(k)) {
      i++;
      continue;
    }
    if (v === undefined) return { ...a, err: `${k} needs a value` };
    if (k === "--audit" && !["both", "workflow", "check", "skip"].includes(v)) return { ...a, err: `--audit ${v}: both, workflow, check or skip` };
    if (k === "--js" && !["npm", "pnpm", "yarn"].includes(v)) return { ...a, err: `--js ${v}: npm, pnpm or yarn` };
    if (k === "--branch" && git(["check-ref-format", "--branch", v]).status !== 0) return { ...a, err: `invalid branch '${v}'` };
    if (k === "--audit") a.mode = v;
    else if (k === "--js") a.js = v;
    else if (k === "--branch") a.branch = v;
    else a.ci.push(v);
    argv.splice(i, 2);
  }
  return a;
}

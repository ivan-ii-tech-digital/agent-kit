// ak-init-apply's dependency audit: --print-audit (the root lockfiles git tracks and their commands, an audit the
// project already runs, the dry-run block, the options that add something missing, the report lines) and --audit (the
// ak-git template copied with only its FILL-IN values filled, the check appended last, the GitLab job and include).
// Each case is a fresh git repository; ak-forge comes from the kit's ak-git bin folder on PATH, as in a real session.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { git, gitEnv, gitPath, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";
import { pathWithout } from "../../scripts/lib/fakes.ts";

const KIT = kitRoot();
const IA = join(KIT, "plugins", "ak-discipline", "bin", "ak-init-apply");
const AKG = join(KIT, "plugins", "ak-git", "bin");
const tmp = tempDir("ak-init-audit");
let n = 0;

/** A git repository holding files (tracked unless listed in untracked), origin HEAD develop when asked. */
function repo(files: Record<string, string>, o: { untracked?: string[]; origin?: string } = {}): string {
  const d = join(tmp, `r${n++}`);
  mkdirSync(d, { recursive: true });
  git(d, "init", "-q", "-b", "develop");
  for (const [f, s] of Object.entries(files)) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), s);
  }
  const add = Object.keys(files).filter((f) => !o.untracked?.includes(f));
  if (add.length) git(d, "add", "--", ...add);
  git(d, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
  if (o.origin) {
    git(d, "remote", "add", "origin", o.origin);
    for (const b of ["main", "develop"]) git(d, "update-ref", `refs/remotes/origin/${b}`, "HEAD");
    git(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  }
  return d;
}
const NOFORGE = pathWithout(["ak-forge"], join(tmp, "noforge")); // the machine's PATH may hold a kit checkout's ak-git
const env = (forge = true) => ({ ...gitEnv(), PATH: forge ? [AKG, gitPath()].join(delimiter) : NOFORGE, CLAUDE_PLUGIN_ROOT: undefined });
const ia = (d: string, args: string[], forge = true) => run(IA, args, { cwd: d, env: env(forge) });
const print = (d: string, ...args: string[]) => ia(d, ["--print-audit", "--branch", "develop", ...args]).out;
const lines = (s: string) => s.split("\n");
const has = (s: string, l: string) => lines(s).includes(l);
const cmdOf = (s: string) => lines(s).find((l) => l.startsWith("  command   "))?.slice(12);
const options = (s: string) => lines(s).find((l) => l.startsWith("options "))?.slice(8);
const PNPM = { "package.json": '{"packageManager": "pnpm@9.12.0"}\n', "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" };
const NO_LOCK = "dependency audit: no supported lockfile (pnpm, npm, yarn, uv/poetry/pip, Go, Cargo); not offered";
const ALL4 = "Workflow and check (recommended), Workflow only, Check only, Skip";

// --- the lockfile table: root files git tracks, names case-exact ---
const rows: [string, Record<string, string>, string | undefined, string[]][] = [
  ["pnpm-lock.yaml", PNPM, "pnpm audit --audit-level high", []],
  ["package-lock.json", { "package-lock.json": "{}\n" }, "npm audit --audit-level=high", []],
  ["npm-shrinkwrap.json counts as npm", { "npm-shrinkwrap.json": "{}\n" }, "npm audit --audit-level=high", []],
  ["yarn.lock with .yarnrc.yml (yarnPath)", { "yarn.lock": "", ".yarnrc.yml": "yarnPath: .yarn/releases/yarn-4.5.0.cjs\n" },
    "yarn npm audit --all --recursive --severity high", []],
  ["yarn.lock with packageManager yarn@4 and no .yarnrc.yml", { "yarn.lock": "", "package.json": '{"packageManager": "yarn@4.5.0"}\n' },
    "yarn npm audit --all --recursive --severity high", []],
  ["yarn.lock alone is Yarn 1: not offered", { "yarn.lock": "" }, undefined,
    ["dependency audit: yarn 1 not supported (its audit exit code ignores --level); Yarn 4 runs yarn npm audit"]],
  ["yarn.lock with .yarnrc.yml, no packageManager or yarnPath: Yarn 2+", { "yarn.lock": "", ".yarnrc.yml": "nodeLinker: node-modules\n" },
    "yarn npm audit --all --recursive --severity high", []],
  ["yarn.lock with .yarnrc.yml but packageManager yarn@1: Yarn 1", { "yarn.lock": "", ".yarnrc.yml": "", "package.json": '{"packageManager": "yarn@1.22.22"}\n' },
    undefined, ["dependency audit: yarn 1 not supported (its audit exit code ignores --level); Yarn 4 runs yarn npm audit"]],
  ["packageManager picks one of two JS lockfiles", { ...PNPM, "package-lock.json": "{}\n" }, "pnpm audit --audit-level high", []],
  ["bun is named unsupported", { "bun.lock": "" }, undefined, ["dependency audit: bun not supported (bun.lock); not offered"]],
  ["every Python input in one command", { "uv.lock": "", "poetry.lock": "", "requirements.txt": "", "requirements-dev.txt": "" },
    "set -o pipefail; uv export --frozen --format requirements.txt --no-emit-workspace | pip-audit --disable-pip -r /dev/stdin && " +
    "poetry export --format requirements.txt --all-groups | pip-audit --disable-pip -r /dev/stdin && " +
    "pip-audit --disable-pip --no-deps -r requirements-dev.txt -r requirements.txt", []],
  ["requirements*.txt alone", { "requirements.txt": "" }, "pip-audit --disable-pip --no-deps -r requirements.txt", []],
  ["go.sum", { "go.sum": "", "go.mod": "module x\n" }, "go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./...", []],
  ["Cargo.lock", { "Cargo.lock": "" }, "cargo audit", []],
  ["cargo.lock in lower case is no lockfile", { "cargo.lock": "" }, undefined, [NO_LOCK]],
];
for (const [label, files, cmd, want] of rows) {
  test(`lockfile table: ${label}`, () => {
    const o = print(repo(files));
    assert.equal(cmdOf(o), cmd, o);
    for (const l of want) assert.ok(has(o, l), `no ${l} in:\n${o}`);
    if (!cmd) assert.equal(options(o), undefined, o);
  });
}
test("lockfile table: a requirements file name outside [A-Za-z0-9._-] is left out of the local check and never reaches its command", () => {
  const d = repo({ "requirements.txt": "", "requirements$(touch pwned).txt": "", "requirements;touch pwned2;.txt": "" });
  const o = print(d);
  const cmd = cmdOf(o) ?? "";
  assert.equal(cmd, "pip-audit --disable-pip --no-deps -r requirements.txt", o);
  assert.ok(has(o, "dependency audit: the local check skips (name outside A-Z a-z 0-9 . _ -): requirements$(touch pwned).txt, requirements;touch pwned2;.txt; the CI workflow or job audits every root requirements*.txt"), o);
  const r = run("bash", ["-c", cmd.replace(/^pip-audit/, "echo")], { cwd: d, env: env() }); // the check as ak-check-all runs it
  assert.ok(r.code === 0 && !existsSync(join(d, "pwned")) && !existsSync(join(d, "pwned2")), r.out + r.err);
});
test("lockfile table: only unsafe requirements names: no Python check, the line says CI still audits them", () => {
  const o = print(repo({ "requirements dev.txt": "" }));
  assert.ok(cmdOf(o) === undefined && has(o, "dependency audit: the local check skips (name outside A-Z a-z 0-9 . _ -): requirements dev.txt; the CI workflow or job audits every root requirements*.txt"), o);
});
test("lockfile table: an untracked, ignored lockfile does not count", () => {
  const o = print(repo({ ".gitignore": "package-lock.json\n", "package-lock.json": "{}\n" }, { untracked: ["package-lock.json"] }));
  assert.ok(has(o, NO_LOCK) && options(o) === undefined, o);
});
test("lockfile table: two JS lockfiles without packageManager ask which one, then --js picks it", () => {
  const d = repo({ "package-lock.json": "{}\n", "pnpm-lock.yaml": "" });
  const o = print(d);
  assert.ok(has(o, "js-choice npm,pnpm") && cmdOf(o) === undefined, o);
  assert.equal(cmdOf(print(d, "--js", "npm")), "npm audit --audit-level=high");
});
test("lockfile table: the check paths of the table, Go with **/*.go", () => {
  const o = print(repo({ "go.sum": "", "go.mod": "" }));
  assert.ok(o.includes('"go.mod",\n') && o.includes('"go.sum",\n') && o.includes('"**/*.go"\n'), o);
  const p = print(repo(PNPM));
  for (const x of ["pnpm-lock.yaml", "package.json", "**/package.json", "pnpm-workspace.yaml"]) assert.ok(p.includes(`"${x}"`), p);
});

// --- options: only what adds something missing ---
test("options: nothing present offers all four, the recommended one first, each with what it writes", () => {
  const o = print(repo(PNPM));
  assert.equal(options(o), ALL4, o);
  assert.ok(has(o, "option Workflow and check (recommended) - Copies .github/workflows/dependency-audit.yml and adds the audit check to .agent-kit/config.json. A new advisory can turn open PRs red until it is fixed on develop."), o);
  assert.ok(has(o, "option Skip - Writes nothing; /ak-init asks again next time."), o);
});
test("options: the workflow file present (any content) offers Check only and Skip", () => {
  const o = print(repo({ ...PNPM, ".github/workflows/dependency-audit.yml": "name: licenses\n" }));
  assert.ok(options(o) === "Check only, Skip" && has(o, "skipped .github/workflows/dependency-audit.yml (exists)"), o);
});
for (const [label, run, scripts] of [
  ["directly", "pnpm audit --audit-level high", {}],
  ["joined with &&", "pnpm lint && pnpm audit --audit-level high", {}],
  ["through a package.json script", "pnpm run audit:deps", { "audit:deps": "pnpm audit --audit-level high" }],
] as [string, string, Record<string, string>][]) {
  test(`options: a check already running the audit ${label} offers Workflow only and Skip`, () => {
    const o = print(repo({ "package.json": JSON.stringify({ packageManager: "pnpm@9.12.0", scripts }), "pnpm-lock.yaml": "",
      ".agent-kit/config.json": JSON.stringify({ qualityGates: { ci: [{ name: "lint", run }] } }) }));
    assert.equal(options(o), "Workflow only, Skip", o);
  });
}
test("options: workflow and check both present ask nothing and name the workflow", () => {
  const o = print(repo({ ...PNPM, ".github/workflows/dependency-audit.yml": "x\n",
    ".agent-kit/config.json": JSON.stringify({ qualityGates: { ci: [{ name: "audit", run: "pnpm audit --audit-level high" }] } }) }));
  assert.ok(options(o) === undefined && has(o, "dependency audit: found in .github/workflows/dependency-audit.yml (job audit); no template offered"), o);
});
test("options: a CI job auditing npm offers no workflow and a check for Go only", () => {
  const o = print(repo({ "package-lock.json": "{}\n", "go.sum": "", "go.mod": "" }),
    "--ci-audit", ".github/workflows/security.yaml|npm-audit|npm audit --audit-level=high");
  assert.ok(has(o, "dependency audit: found in .github/workflows/security.yaml (job npm-audit); no template offered"), o);
  assert.equal(options(o), "Check only, Skip", o);
  assert.ok(o.includes('"name": "audit-go"') && !o.includes('"name": "audit-npm"') && !o.includes("  workflow  "), o);
});
test("options: dependency-review-action in CI offers no workflow, the check still", () => {
  const o = print(repo(PNPM), "--ci-audit", ".github/workflows/deps.yml|review|uses: actions/dependency-review-action");
  assert.equal(options(o), "Check only, Skip", o);
});
test("options: without ak-forge on PATH the workflow is not offered", () => {
  const o = ia(repo(PNPM), ["--print-audit", "--branch", "develop"], false).out;
  assert.ok(options(o) === "Check only, Skip" && has(o, "dependency audit: workflow not offered (ak-git not enabled)"), o);
});
test("options: a re-run after Skip offers the same (nothing records a no)", () => {
  const d = repo(PNPM);
  assert.equal(ia(d, ["--bundles", "", "--audit", "skip"]).out.includes("skipped dependency audit (declined)"), true);
  assert.equal(options(print(d)), ALL4);
});

// --- the dry-run block ---
test("dry run: within 80 columns with the longest JS command and a long branch; times in UTC", () => {
  const o = ia(repo({ "yarn.lock": "", "package.json": '{"packageManager": "yarn@4.5.0"}\n' }), ["--print-audit", "--branch", "release/next-major"]).out;
  const block = lines(o).slice(0, lines(o).findIndex((l) => l.startsWith("options ")));
  assert.ok(block[0] === "Dependency audit — dry run: nothing written yet", o);
  for (const l of block) assert.ok([...l].length <= 80, `over 80: ${l}`);
  assert.ok(has(o, "  runs on   pull requests, pushes to release/next-major, daily at 06:17 UTC"), o);
});
test("dry run: the check is indented JSON, one key per line", () => {
  const o = print(repo(PNPM));
  const ls = lines(o);
  const i = ls.findIndex((l) => l.startsWith("  check     {"));
  const j = ls.findIndex((l, k) => k > i && l === "            }");
  const json = ["{", ...ls.slice(i + 1, j + 1).map((l) => l.slice(12))].join("\n");
  assert.deepEqual(JSON.parse(json), { name: "audit", run: "pnpm audit --audit-level high", network: true,
    paths: ["pnpm-lock.yaml", "package.json", "**/package.json", "pnpm-workspace.yaml"] });
  assert.ok(has(o, '              "network": true,'), o);
});
test("dry run: subfolder lockfiles are named as not covered in one line", () => {
  const o = print(repo({ ...PNPM, "tools/package-lock.json": "{}\n", "packages/web/pnpm-lock.yaml": "" }));
  assert.ok(has(o, "dependency audit: not covered (not at the root): packages/web/pnpm-lock.yaml, tools/package-lock.json"), o);
  assert.equal(cmdOf(o), "pnpm audit --audit-level high");
});
test("dry run: only a subfolder lockfile offers nothing", () => {
  const o = print(repo({ "coreApi/yarn.lock": "" }));
  assert.ok(options(o) === undefined && has(o, "dependency audit: not covered (not at the root): coreApi/yarn.lock"), o);
});
test("dry run: no lockfile offers nothing", () => {
  const o = print(repo({ "README.md": "x\n" }));
  assert.ok(options(o) === undefined && has(o, NO_LOCK), o);
});
test("--print-audit writes nothing", () => {
  const d = repo(PNPM);
  print(d);
  assert.equal(git(d, "status", "--porcelain", "--untracked-files=all"), "");
});
test("--branch is checked as a branch name", () => {
  const r = ia(repo(PNPM), ["--print-audit", "--branch", "bad..name"]);
  assert.ok(r.code === 2 && r.err.includes("invalid branch 'bad..name'"), r.err);
});

// --- --audit on GitHub: the template copied with only its FILL-IN values filled, the check appended last ---
const WF = ".github/workflows/dependency-audit.yml";
const TEMPLATE = readFileSync(join(KIT, "plugins/ak-git/templates/workflows", "dependency-audit.yml"), "utf8");
const rd = (d: string, f: string) => readFileSync(join(d, f), "utf8");
/** The template with the development branch filled by hand: the two marked lines, their marks dropped. */
const filled = (filter: string, env: string) => TEMPLATE
  .replace('branches: ["develop"] # FILL-IN: the development branch', `branches: [${filter}]`)
  .replace('AUDIT_BRANCH: "develop" # FILL-IN: the development branch', `AUDIT_BRANCH: ${env}`);
const GATES = [{ name: "lint", run: "pnpm lint", parallel: true }, { name: "test", run: "pnpm test", paths: ["src/**"] }];
const configured = (extra: Record<string, string> = {}, ci: unknown[] = GATES) =>
  repo({ ...PNPM, ".agent-kit/config.json": JSON.stringify({ git: { branches: { protected: ["main", "develop"] } }, qualityGates: { ci } }, null, 2) + "\n", ...extra },
    { origin: "git@github.com:acme/widget.git" });
const apply = (d: string, ...args: string[]) => ia(d, ["--bundles", "", "--branches", "develop", ...args]);
const PNPM_ENTRY = { name: "audit", run: "pnpm audit --audit-level high", network: true, paths: ["pnpm-lock.yaml", "package.json", "**/package.json", "pnpm-workspace.yaml"] };

test("--audit both: the workflow is the template with only the branch filled, mode 0644, nothing left to fill", () => {
  const d = configured();
  const r = apply(d, "--audit", "both");
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(has(r.out, `created ${WF} (pnpm audit --audit-level high)`), r.out);
  assert.equal(rd(d, WF), filled('"develop"', '"develop"'));
  assert.ok(!rd(d, WF).includes("FILL-IN") && (statSync(join(d, WF)).mode & 0o777) === 0o644);
});
test("--audit both: the check is appended last with the network mark, earlier entries unchanged", () => {
  const d = configured();
  const r = apply(d, "--audit", "both");
  const ci = JSON.parse(rd(d, ".agent-kit/config.json")).qualityGates.ci;
  assert.deepEqual(ci, [...GATES, PNPM_ENTRY]);
  assert.ok(has(r.out, "merged .agent-kit/config.json qualityGates.ci audit"), r.out);
});
test("--audit both: the reminders name the workflow scope and, with another default branch, when the daily run starts", () => {
  const r = apply(configured(), "--audit", "both");
  assert.ok(has(r.out, `remind ${WF} - pushing it needs the GitHub "workflow" token scope: gh auth refresh -s workflow`), r.out);
  assert.ok(has(r.out, `remind the daily run starts once ${WF} reaches main, the default branch`), r.out);
});
test("--audit check: the check only, no workflow", () => {
  const d = configured();
  const r = apply(d, "--audit", "check");
  assert.ok(!existsSync(join(d, WF)) && !r.out.includes("remind"), r.out);
  assert.deepEqual(JSON.parse(rd(d, ".agent-kit/config.json")).qualityGates.ci.at(-1), PNPM_ENTRY);
});
test("--audit skip: nothing written", () => {
  const d = configured();
  const before = rd(d, ".agent-kit/config.json");
  const r = ia(d, ["--bundles", "", "--audit", "skip"]);
  assert.ok(has(r.out, "skipped dependency audit (declined)") && !existsSync(join(d, WF)) && rd(d, ".agent-kit/config.json") === before, r.out);
});
test("--audit: a check already named audit keeps its name; the new one is audit-pnpm", () => {
  const lic = { name: "audit", run: "npx license-checker@25.0.1 --onlyAllow MIT" };
  const d = configured({}, [lic]);
  const r = apply(d, "--audit", "check");
  assert.deepEqual(JSON.parse(rd(d, ".agent-kit/config.json")).qualityGates.ci, [lic, { ...PNPM_ENTRY, name: "audit-pnpm" }]);
  assert.ok(has(r.out, "merged .agent-kit/config.json qualityGates.ci audit-pnpm"), r.out);
});
test("--audit: npm and Go get audit-npm and audit-go, no plain audit", () => {
  const d = repo({ "package-lock.json": "{}\n", "go.sum": "", "go.mod": "", ".agent-kit/config.json": '{"qualityGates": {"ci": []}}\n' });
  ia(d, ["--bundles", "", "--audit", "check"]);
  assert.deepEqual(JSON.parse(rd(d, ".agent-kit/config.json")).qualityGates.ci.map((e: { name: string }) => e.name), ["audit-npm", "audit-go"]);
});
test("--audit: an existing workflow file is never touched; the check is still added", () => {
  const d = configured({ [WF]: "name: licenses\n" });
  const r = apply(d, "--audit", "both");
  assert.ok(rd(d, WF) === "name: licenses\n" && has(r.out, `skipped ${WF} (exists)`), r.out);
  assert.ok(has(r.out, "merged .agent-kit/config.json qualityGates.ci audit"), r.out);
});
test("--audit: a read-only workflows folder stops the copy with the reason; the check is still added", { skip: process.getuid?.() === 0 }, () => {
  const d = configured();
  mkdirSync(join(d, ".github/workflows"), { recursive: true });
  chmodSync(join(d, ".github/workflows"), 0o555);
  const r = apply(d, "--audit", "both");
  chmodSync(join(d, ".github/workflows"), 0o755);
  assert.ok(r.code === 2 && has(r.out, `stopped ${WF} write failed (EACCES)`) && !existsSync(join(d, WF)), r.out);
  assert.ok(has(r.out, "merged .agent-kit/config.json qualityGates.ci audit"), r.out);
});
test("--audit: an invalid config.json stops with exit 2 and stays as it is", () => {
  const d = configured({ ".agent-kit/config.json": '{"qualityGates": ' });
  const r = ia(d, ["--bundles", "", "--audit", "check"]);
  assert.ok(r.code === 2 && rd(d, ".agent-kit/config.json") === '{"qualityGates": ' && lines(r.out).some((l) => l.startsWith("stopped .agent-kit/config.json")), r.out);
});
test("--audit: qualityGates.ci that is no list stops with exit 2 and stays as it is", () => {
  const d = configured({ ".agent-kit/config.json": '{"qualityGates": {"ci": {"lint": "x"}}}\n' });
  const r = ia(d, ["--bundles", "", "--audit", "check"]);
  assert.ok(r.code === 2 && rd(d, ".agent-kit/config.json") === '{"qualityGates": {"ci": {"lint": "x"}}}\n', r.out);
});
for (const [b, filter] of [["main", '"main"'], ["release/next", '"release/next"'], ["release/next+1", '"release/next\\\\+1"']]) {
  test(`--audit: the development branch ${b} fills the push filter (glob characters escaped) and the env value`, () => {
    const d = configured();
    const r = ia(d, ["--bundles", "", "--branches", b, "--audit", "workflow"]);
    assert.equal(rd(d, WF), filled(filter, JSON.stringify(b)), r.out);
    if (b === "main") assert.ok(!r.out.includes("remind the daily run"), r.out);
  });
}
for (const b of ['rel"1', "rel$x", "rel!1"]) {
  test(`--audit: a development branch with ${b.slice(3, 4)} (valid in git, not in a template string) stops before any write`, () => {
    const d = repo({ ...PNPM, ".agent-kit/config.json": JSON.stringify({ git: { branches: { development: b } }, qualityGates: { ci: [] } }) + "\n" });
    const r = ia(d, ["--bundles", "", "--audit", "workflow"]);
    assert.ok(r.code === 2 && has(r.out, `stopped ${WF}: development branch '${b}' has a character the template cannot hold (only A-Z a-z 0-9 . _ / + -); pass --branches`) &&
      !existsSync(join(d, WF)), r.out);
  });
}
test("--audit: a development branch read from the config is checked as a branch name before it reaches YAML", () => {
  const d = repo({ ...PNPM, ".agent-kit/config.json": '{"git": {"branches": {"development": "bad..name"}}, "qualityGates": {"ci": []}}\n' });
  const r = ia(d, ["--bundles", "", "--audit", "both"]);
  assert.ok(r.code === 2 && has(r.out, `stopped ${WF}: invalid development branch 'bad..name'; pass --branches`) && !existsSync(join(d, WF)), r.out);
});

// --- GitLab: the job file, the add-only include:, the stage the project declares, the schedule steps ---
const GLJ = ".gitlab/dependency-audit.yml";
const GL_TEMPLATE = readFileSync(join(KIT, "plugins/ak-git/templates/gitlab", "dependency-audit.yml"), "utf8");
const glFilled = (stage: string, branch = "develop") => GL_TEMPLATE
  .replaceAll('"develop" # FILL-IN: the development branch', JSON.stringify(branch))
  .replace('stage: "test" # FILL-IN: a stage your stages: list declares', `stage: ${JSON.stringify(stage)}`);
const gitlab = (ci: string | undefined, extra: Record<string, string> = {}) =>
  repo({ ...PNPM, ".agent-kit/config.json": '{"qualityGates": {"ci": []}}\n', ...(ci === undefined ? {} : { ".gitlab-ci.yml": ci }), ...extra },
    { origin: "git@gitlab.com:acme/widget.git" });
const glApply = (d: string, mode = "both") => apply(d, "--audit", mode);
const CI = "stages: [lint, test, deploy]\nworkflow:\n  rules:\n    - if: $CI_PIPELINE_SOURCE == \"merge_request_event\"\nlint:\n  stage: lint\n  script: pnpm lint\n";

test("gitlab: the options name the job, recommended first", () => {
  const o = print(gitlab(CI));
  assert.equal(options(o), "Job and check (recommended), Job only, Check only, Skip", o);
  assert.ok(has(o, "  job       .gitlab/dependency-audit.yml (included from .gitlab-ci.yml)") &&
    has(o, "  runs on   merge requests, pushes to develop, a daily schedule you add"), o);
  assert.ok(lines(o).some((l) => l.startsWith("option Job and check (recommended) - Writes .gitlab/dependency-audit.yml and includes it from .gitlab-ci.yml and adds the audit check")), o);
});
test("gitlab: the job file is the template with the branch and stage filled; include: gains one line, no line changed", () => {
  const d = gitlab(CI);
  const r = glApply(d);
  assert.equal(r.code, 0, r.out);
  assert.equal(rd(d, GLJ), glFilled("test"));
  assert.ok(has(r.out, `created ${GLJ} (pnpm audit --audit-level high)`) && has(r.out, `merged .gitlab-ci.yml include ${GLJ}`), r.out);
  assert.equal(git(d, "diff", "--numstat", "--", ".gitlab-ci.yml"), "2\t0\t.gitlab-ci.yml");
  assert.equal(rd(d, ".gitlab-ci.yml"), `${CI}include:\n  - local: ${GLJ}\n`);
  assert.deepEqual(JSON.parse(rd(d, ".agent-kit/config.json")).qualityGates.ci, [PNPM_ENTRY]);
});
test("gitlab: an include: list gains one entry inside it, every other line kept", () => {
  const ci = "include:\n  - local: ci/base.yml\n  - template: Jobs/SAST.gitlab-ci.yml\n\nstages:\n  - build\n  - deploy\n";
  const d = gitlab(ci);
  glApply(d);
  assert.equal(rd(d, ".gitlab-ci.yml"), "include:\n  - local: ci/base.yml\n  - template: Jobs/SAST.gitlab-ci.yml\n  - local: .gitlab/dependency-audit.yml\n\nstages:\n  - build\n  - deploy\n");
  assert.equal(git(d, "diff", "--numstat", "--", ".gitlab-ci.yml"), "1\t0\t.gitlab-ci.yml");
  assert.equal(rd(d, GLJ), glFilled("build"));
});
for (const [label, ci, stage] of [["no stages: key", "lint:\n  script: x\n", "test"], ["stages listing test", "stages: [lint, test]\n", "test"],
  ["stages without test", "stages: [lint, deploy]\n", "lint"]]) {
  test(`gitlab: the stage: ${label} -> ${stage}`, () => {
    const d = gitlab(ci);
    glApply(d, "workflow");
    assert.equal(rd(d, GLJ), glFilled(stage));
  });
}
for (const [label, ci] of [["a single string", "include: 'ci/base.yml'\n"], ["a single map", "include:\n  local: ci/base.yml\n"], ["a flow list", "include: [ci/a.yml]\n"]]) {
  test(`gitlab: include: as ${label} stops with a line and writes no job`, () => {
    const d = gitlab(ci);
    const r = glApply(d, "workflow");
    assert.ok(r.code === 2 && lines(r.out).some((l) => l.startsWith(".gitlab-ci.yml") || l.startsWith("stopped .gitlab-ci.yml: its include: is not a block list")), r.out);
    assert.ok(!existsSync(join(d, GLJ)) && rd(d, ".gitlab-ci.yml") === ci, r.out);
  });
}
test("gitlab: no .gitlab-ci.yml: it is created as the filled template, stage test, and the line says it starts pipelines", () => {
  const d = gitlab(undefined);
  const o = print(d);
  assert.ok(has(o, "  job       .gitlab-ci.yml (a new file: the project's first pipelines)") &&
    lines(o).some((l) => l.includes("Creates .gitlab-ci.yml holding only the audit jobs. This starts the project's first pipelines")), o);
  const r = glApply(d);
  assert.ok(has(r.out, "created .gitlab-ci.yml (dependency-audit jobs only; the project's first pipelines)") && !existsSync(join(d, GLJ)), r.out);
  assert.equal(rd(d, ".gitlab-ci.yml"), glFilled("test"));
});
test("gitlab: the schedule steps: 17 6 * * *, UTC, the branch, the deploy-jobs rule and the owner, within 80 columns", () => {
  const r = glApply(gitlab(CI));
  const s = lines(r.out).filter((l) => l.startsWith("remind ")).map((l) => l.slice(7));
  for (const l of s) assert.ok(l.length <= 80, l);
  const t = s.join("\n");
  for (const x of ["  interval       17 6 * * *   (06:17 every day)", "  time zone      UTC", "  target branch  develop", '  - if: $CI_PIPELINE_SOURCE == "schedule"',
    "    when: never", "Note: the schedule runs as its owner, who must be allowed to merge", "into develop."]) assert.ok(s.includes(x), `${x}\n${t}`);
});
test("gitlab: an existing job file is never overwritten", () => {
  const d = gitlab(CI, { [GLJ]: "x: 1\n" });
  const o = print(d);
  assert.ok(options(o) === "Check only, Skip" && has(o, `skipped ${GLJ} (exists)`), o);
  assert.ok(rd(d, GLJ) === "x: 1\n");
});

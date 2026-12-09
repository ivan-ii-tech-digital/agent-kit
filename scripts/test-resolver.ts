// Runs ak-resolve-team against every tests/resolver/<case>/ fixture (spec §5.6); format in tests/resolver/README.md.
// Usage: test-resolver.ts [--root DIR] [case ...]   (cases run AK_PARALLEL_JOBS at a time)
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { jobs, kitRoot, pool, run, tempDir } from "./lib/harness.ts";

let argv = process.argv.slice(2);
let ROOT = kitRoot();
if (argv[0] === "--root") { ROOT = resolve(argv[1] ?? ""); argv = argv.slice(2); }
const T = join(ROOT, "tests", "resolver");
const RESOLVER = join(ROOT, "plugins", "ak-team", "bin", "ak-resolve-team");
const ORCA = join(T, "_bin", "fake-orca.ts");
const AKTEAM = realpathSync(join(ROOT, "plugins", "ak-team"));
const REALROOT = realpathSync(ROOT);
let pass = 0;
let failed = 0;

const has = (p: string) => existsSync(p);
const read = (p: string) => readFileSync(p, "utf8");
// lines as `mapfile -t` reads them
const lines = (s: string) => { const l = s.split("\n"); if (l.at(-1) === "") l.pop(); return l; };
const jqS = (input: string) => { const r = run("jq", ["-S", "."], { input }); return r.out; };
const diff = (a: string, b: string, tmp: string): string => {
  writeFileSync(join(tmp, "a"), a);
  writeFileSync(join(tmp, "b"), b);
  return run("diff", [join(tmp, "a"), join(tmp, "b")]).out.replace(/\n+$/, "");
};
const resolver = (args: string[], env: NodeJS.ProcessEnv) => new Promise<{ code: number; out: string; err: string }>((done) => {
  const c = spawn(process.execPath, [RESOLVER, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; });
  c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => done({ code: code ?? 1, out, err }));
});

async function runCase(name: string): Promise<string> {
  const dir = join(T, name);
  const tmp = tempDir("ak-resolver");
  const KIT = join(tmp, "kit"), PROJECT = join(tmp, "project"), HOMEDIR = join(tmp, "home");
  const subst = (p: string) => read(p).replaceAll("{{KIT}}", KIT).replaceAll("{{PROJECT}}", PROJECT).replaceAll("{{HOME}}", HOMEDIR)
    .replaceAll("{{ORCA}}", ORCA).replaceAll("{{AKTEAM}}", AKTEAM).replaceAll("{{ROOT}}", REALROOT);
  cpSync(join(T, "_kit"), KIT, { recursive: true });
  mkdirSync(join(PROJECT, ".agent-kit"), { recursive: true });
  mkdirSync(HOMEDIR, { recursive: true });
  const cp = (from: string, to: string) => { if (has(from)) cpSync(from, to, { recursive: true }); };
  cp(join(dir, "kit"), KIT);
  cp(join(dir, "team.json"), join(KIT, "teams/spec-specify/team.json"));
  cp(join(dir, "config.json"), join(PROJECT, ".agent-kit/config.json"));
  cp(join(dir, "config.local.json"), join(PROJECT, ".agent-kit/config.local.json"));
  cp(join(dir, "mcp.json"), join(PROJECT, ".mcp.json"));
  cp(join(dir, "project"), PROJECT);
  cp(join(dir, "home"), HOMEDIR);
  const args = has(join(dir, "args")) ? lines(subst(join(dir, "args"))) : [];
  const envs = has(join(dir, "env")) ? lines(subst(join(dir, "env"))) : [];
  let team = join(KIT, "teams/spec-specify/team.json"), wf = "spec-specify";
  if (has(join(dir, "kit-team"))) {
    team = join(REALROOT, read(join(dir, "kit-team")).split("\n")[0]!);
    wf = JSON.parse(read(team)).workflow;
  }
  let mode = "down", repos = "";
  if (has(join(dir, "orca"))) {
    mode = read(join(dir, "orca")).split("\n")[0]!;
    repos = subst(join(dir, "orca")).split("\n").slice(1).join("\n").replace(/\n+$/, "");
  }
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: HOMEDIR, ORCA_CLI_COMMAND: ORCA, FAKE_ORCA_MODE: mode, FAKE_ORCA_REPOS: repos };
  for (const e of envs) { const i = e.indexOf("="); env[e.slice(0, i)] = e.slice(i + 1); }
  const r = await resolver([wf, "--project", PROJECT, "--team", team, ...args], env);
  const problems: string[] = [];
  const want = has(join(dir, "errors.txt")) ? 1 : 0;
  if (r.code !== want) problems.push(`exit ${r.code}, expected ${want}`);
  if (has(join(dir, "expected.json"))) {
    const outFile = join(tmp, "stdout");
    writeFileSync(outFile, r.out);
    const j = run("jq", ["-S", ".", outFile]);
    const d = diff(jqS(subst(join(dir, "expected.json"))), j.out + j.err, tmp);
    if (d) problems.push(`stdout JSON differs:\n${d}`);
  }
  if (has(join(dir, "errors.txt"))) {
    const got = r.err.split("\n").filter((l) => l.startsWith("error: ")).map((l) => `${l.slice(7)}\n`).join("");
    const d = diff(subst(join(dir, "errors.txt")), got, tmp);
    if (d) problems.push(`error list differs:\n${d}`);
    if (r.out.length > 0) problems.push("stdout must be empty on failure");
  }
  if (has(join(dir, "stderr.txt"))) {
    for (const line of subst(join(dir, "stderr.txt")).split("\n")) { // each line an exact substring, as grep -F, whitespace kept
      if (line !== "" && !r.err.includes(line)) problems.push(`stderr lacks: ${line}`);
    }
  }
  if (problems.length === 0) { pass++; return ""; }
  failed++;
  return [`FAIL ${name}`, ...problems.map((p) => `  ${p}`), ...lines(r.err).map((l) => `  stderr| ${l}`)].join("\n") + "\n";
}

let cases = argv;
if (cases.length === 0) {
  cases = readdirSync(T, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("_")).map((e) => e.name).sort();
}
const runnable = cases.filter((c) => ["expected.json", "errors.txt", "stderr.txt"].some((f) => has(join(T, c, f))));
const res = await pool(runnable, jobs(), runCase);
let k = 0;
for (const c of cases) {
  if (runnable.includes(c)) process.stdout.write(res[k++]!);
  else { failed++; console.log(`FAIL ${c}: needs expected.json, errors.txt or stderr.txt`); }
}

// Every kit team file's workflow is in the resolver's WORKFLOWS list, so its teams.<workflow> key never warns.
{
  const tmp = tempDir("ak-resolver");
  const teams: Record<string, object> = {};
  for (const p of readdirSync(join(ROOT, "plugins"))) {
    const td = join(ROOT, "plugins", p, "teams");
    if (!has(td)) continue;
    for (const t of readdirSync(td)) {
      const f = join(td, t, "team.json");
      if (has(f)) teams[JSON.parse(read(f)).workflow] = {};
    }
  }
  mkdirSync(join(tmp, ".agent-kit"));
  writeFileSync(join(tmp, ".agent-kit/config.json"), JSON.stringify({ teams }));
  const r = run(process.execPath, [RESOLVER, "spec-specify", "--project", tmp, "--team", join(T, "_kit/teams/spec-specify/team.json")]);
  const hits = r.err.split("\n").filter((l) => l.includes("names no kit workflow"));
  if (hits.length) {
    for (const h of hits) console.log(h);
    failed++;
    console.log("FAIL kit workflows: add the workflow above to WORKFLOWS in plugins/ak-team/bin/ak-resolve-team");
  } else pass++;
}
// Every top-level key in SPEC §4.1 is a key the resolver accepts, and the other way round (ak-doctor reads the same list).
{
  const specFile = join(ROOT, "docs/SPEC.md");
  const uniq = (l: string[]) => [...new Set(l)].sort();
  const have = uniq(run(process.execPath, [RESOLVER, "--print-config-keys"]).out.split("\n").filter(Boolean));
  if (!has(specFile)) console.log("config keys: skipped, no docs/SPEC.md in this tree");
  else {
    const sec: string[] = [];
    let on = false;
    for (const l of read(specFile).split("\n")) {
      if (/^### 4\.1 /.test(l)) on = true;
      if (on && /^\| Old\b/.test(l)) break; // the old-names table: read with a warning, not the resolver's list
      if (on) sec.push(l);
      if (/^### 4\.2 /.test(l)) break;
    }
    const spec = uniq(sec.map((l) => /^\| `([A-Za-z]*)/.exec(l)?.[1]).filter((x): x is string => x !== undefined));
    if (spec.length && spec.join("\n") === have.join("\n")) pass++;
    else {
      failed++;
      console.log("FAIL config keys: SPEC §4.1 and ak-resolve-team --print-config-keys differ:");
      const tmp = tempDir("ak-resolver");
      console.log(diff(spec.map((x) => `${x}\n`).join(""), have.map((x) => `${x}\n`).join(""), tmp));
    }
  }
}
console.log(`resolver: ${pass} passed, ${failed} failed`);
process.exit(failed === 0 && pass > 0 ? 0 : 1);

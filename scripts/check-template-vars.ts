// Gate: no secret literals — JSON env values and secret-named keys under templates/ and plugins/ are
// ${VAR} references, token-shaped strings are rejected, then gitleaks. Usage: check-template-vars.ts [ROOT]
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { kitRoot, listFiles, run } from "./lib/harness.ts";
import { toolsDir } from "./lib/tools.ts";
import { isExecutable, which } from "./lib/which.ts";

const say = (s: string) => writeSync(1, `${s}\n`);
const kit = kitRoot();
const ROOT = realpathSync(resolve(process.argv[2] ?? kit));
let gitleaks = process.env.GITLEAKS || join(toolsDir(kit), "gitleaks"); // one .tools/ for every worktree
if (!isExecutable(gitleaks)) gitleaks = which("gitleaks") ?? gitleaks;
process.chdir(ROOT);
let bad = 0;
const fail = (m: string) => { bad++; say(`FAIL ${m}`); };
const isFile = (f: string) => { try { return statSync(f).isFile(); } catch { return false; } };

const files = listFiles(ROOT, /^(templates|plugins)\//);

// 1. JSON: env values strictly ${VAR}; secret-named keys ${VAR}, optionally after an auth scheme word
const JQ = String.raw`
    def var: test("^\\$\\{[A-Z0-9_]+\\}$");
    def schemed: test("^((Bearer|Basic|Token|token) )?\\$\\{[A-Z0-9_]+\\}$");
    def secretkey: test("(?i)(secret|token|password|passwd|api[-_]?key|apikey|credential|private[-_]?key|authorization)");
    paths(type == "string") as $p
    | getpath($p) as $v
    | ($p | map(tostring)) as $s
    | if ($s | length) >= 2 and $s[-2] == "env" and ($v | var | not) then
        "\($s | join(".")) = \($v | .[0:40]) — env values must match ^$@{[A-Z0-9_]+}$"
      elif ($s[-1] | secretkey) and ($v | schemed | not) and ($v != "") then
        "\($s | join(".")) = \($v | .[0:40]) — secret-named key must be a $@{VAR} reference"
      else empty end`.replaceAll("$@{", "${");
for (const f of files) {
  if (!isFile(f) || !f.endsWith(".json")) continue;
  if (run("jq", ["empty", f]).code !== 0) { fail(`${f}: invalid JSON`); continue; }
  const hits = run("jq", ["-r", JQ, f]).out.split("\n");
  if (hits.at(-1) === "") hits.pop();
  for (const h of hits) fail(`${f}: ${h}`);
}

// 2. Token-shaped literals anywhere under templates/ and plugins/
const tokenRe = /sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sbp_[a-f0-9]{40}|re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const existing = files.filter(isFile);
for (const f of existing) {
  let buf: Buffer;
  try { buf = readFileSync(f); } catch { continue; }
  if (buf.includes(0)) continue; // grep -I: a binary file is skipped
  buf.toString("utf8").split("\n").forEach((line, i) => {
    if (tokenRe.test(line)) fail(`token-shaped literal: ${`${f}:${i + 1}:${line}`.slice(0, 160)}`);
  });
}
say(`check-template-vars: ${bad} finding(s) in ${existing.length} files under templates/ and plugins/`);

// 3. gitleaks over the working tree and, inside a git repo, the history of the commits being checked: <base>..HEAD
// (the PR's base, else origin/develop; HEAD's whole history when that ref is missing). gitleaks git reads every ref by
// default, and CI fetches every branch, so another agent's branch would fail this one.
if (!isExecutable(gitleaks)) {
  say(`FAIL gitleaks not found at ${gitleaks} or on the PATH (run node scripts/tools.ts)`);
  process.exit(1);
}
const cfg = isFile(join(ROOT, ".gitleaks.toml")) ? ["--config", join(ROOT, ".gitleaks.toml")] : [];
const gl = (sub: string, ...opts: string[]) =>
  spawnSync(gitleaks, [sub, ...cfg, ...opts, "--no-banner", "--redact", "--log-level", "warn", ROOT], { stdio: "inherit" }).status === 0;
if (!gl("dir")) fail("gitleaks dir: leaks found");
if (run("git", ["rev-parse", "--is-inside-work-tree"]).code === 0) {
  const base = `origin/${process.env.GITHUB_BASE_REF || "develop"}`;
  const range = run("git", ["rev-parse", "--verify", "-q", `${base}^{commit}`]).code === 0 ? `${base}..HEAD` : "HEAD";
  if (!gl("git", "--log-opts", range)) fail(`gitleaks git (${range}): leaks found`);
}
say(`check-template-vars: ${bad} failure(s) total`);
process.exit(bad === 0 ? 0 : 1);

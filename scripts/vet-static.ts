// Gate: the mechanical scans of the vet-external-agent-content skill run on the kit itself — hidden unicode
// and personal paths repo-wide; injection/exfil/settings/MCP/Node patterns in plugins/ and templates/.
// Usage: vet-static.ts [ROOT]   (needs rg: docs/setup.md section 1)
import { readFileSync, realpathSync, statSync, writeSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { kitRoot, listFiles, run } from "./lib/harness.ts";

const say = (s: string) => writeSync(1, `${s}\n`);
const kit = kitRoot();
const ROOT = realpathSync(resolve(process.argv[2] ?? kit));
const ALLOW = join(ROOT, "scripts", "vet-allowlist.txt");
// the vet skill's patterns, one copy (read from this kit, not ROOT: selftests pass a temp ROOT)
const p = run(process.execPath, [join(kit, "plugins/ak-discipline/skills/vet-external-agent-content/scripts/vet-scan.mts"), "--patterns"]);
if (p.code !== 0) process.exit(1);
const V: Record<string, string> = {};
for (const line of p.out.split("\n")) {
  const i = line.indexOf("\t");
  if (i > 0) V[line.slice(0, i)] = line.slice(i + 1);
}

let findings = 0;
let allowed = 0;
const allowHit = new Set<string>();
// The private allowlist (never exported: the public allowlist of paths does not list it) holds the
// entries for private plugins, which no exported file may name; it is absent in the public tree.
const readAllow = (f: string): string | null => { try { return readFileSync(f, "utf8"); } catch { return null; } };
const allowText = [ALLOW, join(ROOT, "scripts", "vet-allowlist.private.txt")].map(readAllow).filter((t) => t !== null).join("\n") || null;
const allowPairs = new Set<string>();
for (const l of (allowText ?? "").split("\n")) {
  const [s, q] = l.split(/\s+/).filter(Boolean);
  if (s !== undefined && q !== undefined) allowPairs.add(`${s} ${q}`);
}

// emit <scan-id> <lines "path:line:text">
function emit(scan: string, lines: string[]): void {
  for (const line of lines) {
    const path = line.split(":")[0]!;
    if (allowPairs.has(`${scan} ${path}`)) { allowed++; allowHit.add(`${scan} ${path}`); }
    else { findings++; say(`FINDING [${scan}] ${line.slice(0, 240)}`); }
  }
}

process.chdir(ROOT);
const isFile = (f: string) => { try { return statSync(f).isFile(); } catch { return false; } };
const existing = listFiles(ROOT, /./).filter(isFile);
const shipped = existing.filter((f) => /^(plugins|templates)\//.test(f));
const md = shipped.filter((f) => f.endsWith(".md"));
const code = shipped.filter((f) => /\.(js|mjs|cjs|ts|mts)$/.test(f));
const json = shipped.filter((f) => f.endsWith(".json"));
const pkg = shipped.filter((f) => basename(f) === "package.json");

// rg, as the vet skill's vet-scan.mts: BSD grep (macOS) has no -P. A binary file is skipped (grep -I did that).
function scan(id: string, flags: "-P" | "-iP" | "-E", pat: string, files: string[]): void {
  if (files.length === 0) return;
  const r = run("rg", ["--no-config", "-Hn", ...(flags === "-E" ? [] : [flags]), "-e", pat, "--", ...files], { env: { ...process.env, LC_ALL: "C.UTF-8" } });
  if (r.err) writeSync(2, r.err);
  if (r.code > 1) { findings++; say(`FAIL [${id}] rg exited ${r.code}: the scan did not run`); }
  emit(id, r.out.split("\n").filter((l) => l !== "" && !/^[^:]*: binary file matches \(found /.test(l)));
}
const jqLines = (args: string[]): string[] => run("jq", args).out.split("\n").filter((l) => l !== "");

// 1. Hidden unicode (pattern in vet-scan.mts)
scan("hidden-unicode", "-P", V.VET_UNICODE!, existing);
// 2. Hidden blocks and encoded payloads in prompt files
scan("hidden-block", "-E", V.VET_HIDDEN_BLOCK!, md);
// 3. Config-surface attacks
scan("config-surface", "-P", V.VET_CONFIG_SURFACE!, shipped);
// 3b. JSON spread over lines: mutable MCP refs and a bare "Bash" allow rule
for (const f of json) emit("config-surface", jqLines(["-r", "--arg", "f", f, `${V.VET_MCP_JQ!} | "\\($f):1:\\(.)"`, f]));
// 4. Injection phrasing in prompt files
scan("injection", "-iP", V.VET_INJECTION!, md);
// Scans 5 (persistence) and 6 (scripts) are for external repos (vet-scan.mts runs them); the kit legitimately does both, so the gate numbers its own from 7.
// 7. Node: child processes, network modules, dynamic code
scan("node", "-P", String.raw`child_process|require\(\s*["'](node:)?(https?|net)["']\)|from\s+["'](node:)?(https?|net)["']|\bfetch\s*\(|undici|\beval\s*\(|new\s+Function\b`, code);
// 8. Personal paths: a real home directory leaks a username (placeholders like user, dev, <name> and the eval
// sandbox's cwd pass): followed by
// a path, or bare as a whole token ("HOME": "/Users/<name>", cd /home/<name>)
const ph = String.raw`(?:user|me|dev|runner|you|name|example|Public|cwd)(?![A-Za-z0-9._-])`;
const home = (pre: string, name: string, sep: string) =>
  String.raw`${pre}(?!${ph})${name}${sep}|(?<![^\s"'=\x60])${pre}(?!${ph})${name}(?=["'\s\x60]|$)`;
scan("personal-path", "-P", [home("/home/", "[a-z_][a-z0-9._-]*", "/"), home("/Users/", String.raw`[A-Za-z][^/\s]*`, "/"),
  home(String.raw`[A-Za-z]:\\{1,2}Users\\{1,2}`, String.raw`[A-Za-z][^\\\s"]*`, String.raw`\\`)].join("|"), existing);
// 9. npm lifecycle scripts
for (const f of pkg) {
  emit("npm-lifecycle", jqLines(["-r", "--arg", "f", f, `(.scripts // {}) | to_entries[]
    | select(.key | IN("preinstall", "install", "postinstall"))
    | "\\($f):1:scripts.\\(.key) = \\(.value)"`, f]));
}

if (allowText !== null) {
  for (const l of allowText.split("\n")) {
    const [s, q] = l.trim().split(/\s+/);
    if (!s || s.startsWith("#")) continue;
    if (!allowHit.has(`${s} ${q ?? ""}`)) say(`note: allowlist entry matched nothing: ${s} ${q ?? ""}`);
  }
}

say(`vet-static: ${findings} finding(s), ${allowed} allowlisted (${existing.length} files, ${shipped.length} shipped)`);
process.exit(findings === 0 ? 0 : 1);

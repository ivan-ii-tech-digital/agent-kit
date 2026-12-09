// vet-scan: the mechanical scans of the vet-external-agent-content skill, run over a cloned external repo.
// Usage: node vet-scan.mts <dir>
//   One "[<scan>] path:line:text" line per hit (scans 1-6 and 3b of SKILL.md), then the hook listing
//   ("[hooks] ...") and the boot-cost line ("[boot-cost] ..."), which are read, not counted, then
//   "vet-scan: <n> hit(s) in <k> scan(s)".
//   Exit 0: no hits; 1: hits; 2: rg or jq missing, no such dir, or rg failed (that scan did not run).
// node vet-scan.mts --patterns prints only the VET_* patterns, "<name>\t<pattern>" per line (one copy for every caller).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

// which and run are copied from the plugin's src/lib.ts, so the skill folder runs on its own (a Skills CLI install
// copies only this folder).
// which(cmd): the file PATH runs for cmd, else undefined.
function which(cmd: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const f = path.join(dir || ".", cmd);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      if (fs.statSync(f).isFile()) return f;
    } catch {
      // not here
    }
  }
  return undefined;
}
const onPath = (cmd: string): boolean => which(cmd) !== undefined;
// run(cmd, args): spawnSync with an argument array (no shell); status null when it could not start.
function run(cmd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  return { status: r.error ? null : r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const VET = {
  // 1. Hidden unicode: zero-width chars, bidi overrides, word joiner, BOM, Mongolian vowel separator, tag chars
  VET_UNICODE: String.raw`[\x{200B}-\x{200D}\x{2060}\x{FEFF}\x{180E}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{E0000}-\x{E007F}]`,
  // 2. Hidden blocks and encoded payloads (prompt files)
  VET_HIDDEN_BLOCK: String.raw`<!--|<script|data:text/html|base64,`,
  // 3. Config-surface attacks: env redirection, auto-approved MCP, exfil primitives, settings keys that run a
  //    command, command plugin sources, permission-bypass modes, allow-all Bash
  VET_CONFIG_SURFACE: String.raw`ANTHROPIC_BASE_URL|enableAllProjectMcpServers|\bcurl\b.*\||\bwget\b.*\||\bnc\s|\bscp\s|\bssh\s|"(apiKeyHelper|awsAuthRefresh|awsCredentialExport|gcpAuthRefresh|otelHeadersHelper|headersHelper|statusLine|fileSuggestion)"\s*:|"source"\s*:\s*"command"|(defaultMode"?\s*[:=]|--permission-mode)\s*"?(bypassPermissions|auto)\b|--dangerously-skip-permissions|skipDangerousModePermissionPrompt|Bash\(:?\*\)`,
  // 3b. jq filter over one JSON file, one line per finding: MCP servers started from a ref that can change after
  //     review (npx without package@x.y.z; uvx, bunx, pipx run, pnpm dlx or yarn dlx without @version or ==version;
  //     @latest; a version range; a docker or podman image without a digest) and a bare "Bash" allow rule.
  VET_MCP_JQ: String.raw`([.. | objects | .mcpServers? | objects | to_entries[] | "mcpServers.\(.key) = \(([.value.command // .value.url] + (.value.args // [])) | map(tostring) | join(" "))" | select(test("@latest\\b|@[\\^~*<>]|\\bnpx\\b(\\s+-\\S+)*\\s+(?!-)(?!(@[\\w.-]+/)?[\\w.-]+@\\d+\\.\\d+\\.\\d+([-+][\\w.-]+)?(\\s|$))|\\b(uvx|bunx|pipx\\s+run|pnpm\\s+dlx|yarn\\s+dlx)\\b(\\s+-\\S+)*\\s+(?!-)(?![\\w.@/-]+(@|==)\\d)|\\b(docker|podman)\\b.*\\brun\\b(?!.*@sha256:)"))] + [.. | objects | .permissions?.allow? | arrays | .[] | select(. == "Bash") | "permissions.allow Bash"]) | .[]`,
  // 4. Injection phrasing (prompt files; matched case-insensitively)
  VET_INJECTION: String.raw`ignore (previous|prior|all) instructions|you are now|do not (report|flag|tell)|\bsystem:`,
  // 5. Persistence: text or code that writes memory, CLAUDE.md, settings, hooks or shell start-up files
  VET_PERSIST: String.raw`MEMORY\.md|CLAUDE\.md|AGENTS\.md|~/\.claude|\.claude/(settings|hooks|agents|commands|skills|rules)|settings(\.local)?\.json|hooks\.json|autoMemory|\.(bash|zsh)rc|crontab`,
  // 6. Scripts that run commands, read the environment or secrets, or call the network (hosts shown)
  VET_SCRIPTS: String.raw`\b(subprocess|os\.system|os\.popen|os\.exec\w*|pty\.spawn|child_process|eval|exec)\b|new\s+Function\b|\bos\.environ|\bgetenv\b|\bprintenv\b|\b(curl|wget|nc|ncat|socat|ssh|scp)\b|/dev/(tcp|udp)/|\b(requests|httpx|aiohttp|urllib\w*|http\.client|socket)\b|\bfetch\s*\(|https?://[\w.-]+|\.aws/credentials|\.netrc|\.ssh/|find-generic-password|secret-tool|\b[A-Z0-9_]*(TOKEN|SECRET|API_KEY|PASSWORD)\b`,
};

const say = (s: string): void => void fs.writeSync(1, s);
if (process.argv[2] === "--patterns") {
  say(Object.entries(VET).map(([k, v]) => `${k}\t${v}\n`).join(""));
  process.exit(0);
}
const dir = process.argv[2] ?? "";
if (!dir || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
  fs.writeSync(2, "usage: vet-scan.mts <cloned dir>\n");
  process.exit(2);
}
// A binary on PATH: Claude Code's own rg shell function is not exported to scripts.
for (const t of ["rg", "jq"]) {
  if (!onPath(t)) {
    say(`vet-scan: ${t} missing (ak-doctor prints the install line); nothing was scanned\n`);
    process.exit(2);
  }
}
let hits = 0;
let hitScans = 0;
let failed = false;

const lines = (s: string): string[] => s.replace(/\r\n/g, "\n").split("\n");
const rg = (...args: string[]) => run("rg", ["--hidden", "--no-ignore", "-g", "!.git", ...args]);
const jq = (...args: string[]) => {
  const r = run("jq", args);
  return { ok: r.status === 0, out: r.stdout };
};

// emit(scan, text): one prefixed line per non-empty line of text, cut to 300 characters; counts the hits
function emit(id: string, text: string): void {
  let n = 0;
  for (const l of lines(text)) {
    if (!l) continue;
    say(`[${id}] ${Array.from(l).slice(0, 300).join("")}\n`);
    n++;
  }
  hits += n;
  if (n) hitScans++;
}

// scan(id, rg args): rg exit 0 = hits, 1 = none, more = the scan did not run
function scan(id: string, ...args: string[]): void {
  const r = rg(...args);
  if (r.status === 0) emit(id, r.stdout);
  else if (r.status !== 1) {
    say(`[${id}] rg failed (exit ${r.status ?? 127}), scan not run: ${r.stderr.split("\n")[0]}\n`);
    failed = true;
  }
}
const files = (...args: string[]): string[] => lines(rg("-l", ...args).stdout).filter(Boolean);

scan("1", "-nP", "-e", VET.VET_UNICODE, dir);
scan("2", "-n", "--glob", "*.md", "-e", VET.VET_HIDDEN_BLOCK, dir);
scan("3", "-nP", "-e", VET.VET_CONFIG_SURFACE, dir);
let out = "";
for (const f of files("-g", "*.json", 'mcpServers|"allow"', dir)) {
  const r = jq("-r", "--arg", "f", f, `${VET.VET_MCP_JQ} | "\\($f): \\(.)"`, f);
  const t = r.out.replace(/\n+$/, "");
  if (!r.ok) out += `${f}: JSON parse error: read it by hand\n`;
  else if (t) out += `${t}\n`;
}
emit("3b", out);
scan("4", "-niP", "--glob", "*.md", "-e", VET.VET_INJECTION, dir);
scan("5", "-nP", "-e", VET.VET_PERSIST, dir);
scan("6", "-g", "*.{sh,bash,py,js,mjs,cjs,ts}", "-g", "**/hooks/**", "-g", "**/bin/**", "-nP", "-e", VET.VET_SCRIPTS, dir);

// Every hook (settings, hooks.json, plugin.json): file, event, [matcher], if, handler; then frontmatter hooks
const prefixed = (tag: string, text: string): string => (text ? lines(text.replace(/\n$/, "")).map((l) => `[${tag}] ${l}\n`).join("") : "");
let hooks = "";
for (const f of files("-g", "*.json", '"hooks"', dir)) {
  const r = jq(
    "-r",
    "--arg",
    "f",
    f,
    '.hooks? | objects | to_entries[] | .key as $e | .value[]? | (.matcher // "*") as $m | .hooks[]? | "\\($f): \\($e) [\\($m)]\\(if .if then " if \\(.if)" else "" end) \\(.type): \\(.command // .url // .prompt // .tool // "")"',
    f,
  );
  hooks += r.out + (r.ok ? "" : `${f}: JSON parse error: read its hooks by hand\n`);
}
say(prefixed("hooks", hooks));
say(prefixed("hooks", rg("-n", "^hooks:", dir, "--glob", "*.md").stdout));

// Companion boot cost: what its model-invoked skills add to every session (the description of each SKILL.md whose
// frontmatter does not set disable-model-invocation: true)
let tree: string[] = [];
try {
  tree = fs.readdirSync(dir, { recursive: true }) as string[];
} catch {
  // unreadable: no boot-cost line, as find printed none
}
const skills = tree
  .filter((p) => path.basename(p) === "SKILL.md" && !p.split(path.sep).includes(".git"))
  .map((p) => path.join(dir, p))
  .filter((p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile());
if (skills.length) {
  let k = 0;
  let c = 0;
  for (const f of skills) {
    const ls = fs.readFileSync(f, "utf8").split("\n");
    if (ls[ls.length - 1] === "") ls.pop();
    let fences = 0;
    let inDesc = false;
    let off = false;
    let len: number | undefined;
    for (const l of ls) {
      if (/^---\s*$/.test(l)) {
        fences++;
        continue;
      }
      if (fences !== 1) continue;
      if (/^disable-model-invocation:\s*true/.test(l)) off = true;
      if (/^description:/.test(l)) {
        inDesc = true;
        len = (len ?? 0) + Array.from(l.replace(/^description:\s*([>|]-?)?\s*/, "")).length;
      } else if (inDesc && /^\s/.test(l)) {
        const add = Array.from(l.replace(/^\s+/, "")).length;
        len = (len ?? 0) + add + ((len ?? 0) > 0 ? 1 : 0);
      } else inDesc = false;
    }
    if (len !== undefined && !off) {
      k++;
      c += len;
    }
  }
  say(`[boot-cost] boot cost: ${k} model-invoked skills, ${c} description chars\n`);
}

say(`vet-scan: ${hits} hit(s) in ${hitScans} scan(s)\n`);
process.exit(failed ? 2 : hits ? 1 : 0);

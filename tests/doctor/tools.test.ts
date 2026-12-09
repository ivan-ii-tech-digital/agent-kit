// ak-doctor's tool lines through faked uname, jq, bash, python3 and node: the supported-OS warn on Windows (line 1 in
// every mode, Linux hints after it), no Windows text and no new line on Linux or macOS, jq without -b, the bash on PATH
// (old, CLAUDE_CODE_GIT_BASH_PATH never read), --tools in text and --json, a python3 stub,
// Node.js >= 24 (absent, too old, ok); and the vet note on a companion update.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fakeBin, pathWithout } from "../../scripts/lib/fakes.ts";
import { run } from "../../scripts/lib/harness.ts";
import { BASH, check, Doc, DOCTOR, json, KIT, md, parse, PATH0, pre, shBin, which } from "./_doctor.ts";

const d = new Doc();
const { cfg, proj, tmp } = d;
const toolNames = (o: string): string => o.split("\n").map((l) => l.replace(/^[a-z]+  (.*) — .*/, "$1")).join("|");
const lines = (o: string): string[] => o.split("\n");
const count = (o: string, s: string): number => lines(o).filter((l) => l.includes(s)).length;
// the temp dir and the kit checkout out of the output: their names are random or a branch's, any word may be in them
const norm = (o: string): string => o.replaceAll(tmp, "<tmp>").replaceAll(KIT, "<kit>");

// Windows (uname MINGW, MSYS or CYGWIN) is not supported: the doctor opens with this warn, the exit code left alone.
const DETAIL = "Windows is not supported; agent-kit supports Linux and macOS. Run Claude Code inside WSL 2, where the kit runs as on Linux";
const WARN = `warn  supported OS — ${DETAIL}`;
const unameOf = (name: string, sys: string): string => { const dir = d.at(`uname-${name}`); shBin(dir, "uname", `echo ${sys}\n`); return dir; };
const mingw = unameOf("mingw", "MINGW64_NT-10.0-19045"), msys = unameOf("msys", "MSYS_NT-10.0-19045"), cygwin = unameOf("cygwin", "CYGWIN_NT-10.0-19045");
const darwin = unameOf("darwin", "Darwin"), freebsd = unameOf("freebsd", "FreeBSD"), linux = d.at("linux");
const wsl2 = d.at("uname-wsl2");
shBin(wsl2, "uname", '[ "$1" = -s ] && echo Linux || echo 5.15.167.4-microsoft-standard-WSL2\n');
const newbash = d.at("newbash");
fakeBin(newbash, "bash", 'console.log("5 2 5.2.37(1)-release");');
const okPath = (u: string): string => pre(u, newbash, PATH0); // every required tool ok

for (const [name, u] of [["MINGW", mingw], ["MSYS", msys], ["CYGWIN", cygwin]] as const) {
  const o = d.run(["--tools"], { PATH: okPath(u) });
  check(`windows ${name}: the supported-OS warn is line 1, once, the exit code unchanged`, lines(o)[0] === WARN && count(o, "supported OS") === 1 && d.rc === 0, `rc ${d.rc}:\n${o}`);
}
{
  const [fact, act] = DETAIL.split(". ");
  check("the warn states the fact, then an action", fact === "Windows is not supported; agent-kit supports Linux and macOS" && /^Run /.test(act ?? ""));
}
d.out = d.run([], { PATH: okPath(mingw), FORCE_COLOR: "1" });
check("windows: a full run opens with the warn", lines(d.out)[0] === WARN && count(d.out, "supported OS") === 1, d.out);
check("windows: no colour escape, every line starts ok, warn or missing", !d.out.includes("\x1b[") && lines(d.out).every((l) => /^(ok|warn|missing) {2}/.test(l)), d.out);
for (const args of [["--json"], ["--tools", "--json"]]) {
  const o = d.run(args, { PATH: okPath(mingw) });
  const a = parse(o);
  check(`windows ${args.join(" ")}: element 0 is the warn, no other supported OS element`,
    Array.isArray(a) && JSON.stringify(a[0]) === JSON.stringify({ status: "warn", check: "supported OS", detail: DETAIL }) && a.filter((x) => x.check === "supported OS").length === 1, o);
  check(`windows ${args.join(" ")}: the warn detail is printable ASCII`, Array.isArray(a) && /^[\x20-\x7e]*$/.test(a[0]?.detail ?? "\x00"), o);
}

// Native Windows with no uname: Node's platform answers (a preload makes it win32; only line 1 and the count asserted).
const preload = d.at("win32.mjs");
writeFileSync(preload, 'Object.defineProperty(process, "platform", { value: "win32" });\n');
d.out = d.run(["--tools"], { PATH: pre(newbash, pathWithout(["uname"], d.at("nouname"))), NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
check("windows with no uname: the warn from Node's platform", lines(d.out)[0] === WARN && count(d.out, "supported OS") === 1, d.out);

// Windows with no jq: the warn, then the jq line and the other checks left out; exit 1 as before.
const nojq = pathWithout(["jq"], d.at("nojq"));
d.out = d.run([], { PATH: pre(msys, newbash, nojq) });
check("windows, no jq: the warn first, then jq missing with the Linux hint and the other checks left out, exit 1",
  lines(d.out)[0] === WARN && d.out.includes("missing  jq >= 1.6 — install jq (sudo apt install jq") && d.out.includes("warn  other checks — not checked: they need jq") && count(d.out, "supported OS") === 1 && d.rc === 1, `rc ${d.rc}:\n${d.out}`);
{
  const o = d.run(["--json"], { PATH: pre(msys, newbash, nojq) });
  const a = parse(o);
  check("windows, no jq, --json: the warn element first, jq missing, exit 1",
    Array.isArray(a) && a[0]?.check === "supported OS" && a.some((x) => x.check === "jq >= 1.6" && x.status === "missing") && a.at(-1)?.check === "other checks" && d.rc === 1, `rc ${d.rc}:\n${o}`);
}

// Windows with tools missing: every hint is the Linux one, after the warn (tmux asked for: ak-team with a teammate seat).
const oldbash = d.at("oldbash");
fakeBin(oldbash, "bash", 'console.log("3 2 3.2.57(1)-release");');
const pystub = d.at("pystub");
fakeBin(pystub, "python3", 'console.log("Python was not found; run without arguments to install from the Microsoft Store"); process.exitCode = 9;');
const teamBin = join(KIT, "plugins", "ak-team", "bin");
const bare = pathWithout(["git", "gh", "glab", "rg", "python3", "tmux"], d.at("bare")).split(":").filter((p) => !p.includes("/plugins/")).join(":");
json(join(cfg, "settings.json"), { enabledPlugins: { "ak-team@agent-kit": true } });
const winBad = /winget|git for windows|gitforwindows|microsoft store|git bash|use wsl/i;
for (const args of [[], ["--tools"], ["--json"]]) {
  const o = d.run(args, { PATH: pre(cygwin, oldbash, pystub, teamBin, bare), CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: undefined });
  const ls = args.includes("--json") ? (parse(o) ?? []).map((x: { status: string; check: string; detail: string }) => `${x.status}  ${x.check} — ${x.detail}`) : lines(o);
  const hint = ls.findIndex((l: string) => l.includes("sudo apt"));
  const mode = args.join(" ") || "plain";
  check(`windows, tools missing, ${mode}: the warn first, before every Linux hint`, ls[0] === WARN && hint > 0, o);
  check(`windows, tools missing, ${mode}: no Windows hint`, !winBad.test(norm(o)), o);
  if (args.length === 0) {
    check("windows, tools missing: git gets the Linux hint", o.includes("missing  git present — install git: sudo apt install git"), o);
    check("windows, tools missing: tmux gets the Linux hint", o.includes("install tmux: sudo apt install tmux"), o);
  }
}
json(join(cfg, "settings.json"), {});

// Linux and macOS: no Windows text and no supported-OS line in any mode, all tools ok or jq 1.5 and no gh.
const jq15 = d.at("jq15");
shBin(jq15, "jq", "echo jq-1.5\n");
const nogh = pathWithout(["gh"], d.at("nogh"));
const sweepBad = /windows|git bash|wsl|winget|microsoft store|CLAUDE_CODE_GIT_BASH_PATH/i;
for (const [os, u] of [["Linux", linux], ["Darwin", darwin]] as const) {
  for (const [sc, p] of [["every tool ok", okPath(u)], ["jq 1.5 and no gh", pre(u, newbash, jq15, nogh)]] as const) {
    for (const args of [[], ["--json"], ["--tools"], ["--tools", "--json"]]) {
      const color = args.length === 0 && sc === "every tool ok";
      const o = norm(d.run(args, { PATH: p, ...(color ? { FORCE_COLOR: "1" } : {}) }));
      check(`${os}, ${sc}, ${args.join(" ") || "plain"}: no Windows text and no supported-OS line`, !sweepBad.test(o) && !o.includes("supported OS"), o);
      if (color) check(`${os}: no colour escape, every line starts ok, warn or missing`, !o.includes("\x1b[") && lines(o).every((l) => /^(ok|warn|missing) {2}/.test(l)), o);
    }
  }
}

// FreeBSD and WSL 2 read as Linux; the locale never changes the OS read (no localized command).
{
  const tl = (u: string, extra: Record<string, string> = {}): string => d.run(["--tools"], { PATH: okPath(u), ...extra });
  const ol = tl(linux);
  check("FreeBSD and WSL 2 print what Linux prints", ol === tl(freebsd) && ol === tl(wsl2) && !ol.includes("supported OS"), ol);
  for (const [name, u] of [["MINGW", mingw], ["MSYS", msys], ["CYGWIN", cygwin], ["Linux", linux]] as const) {
    // a machine without a locale makes bash itself warn on stderr; that line is not the doctor's
    const outs = ["tr_TR.UTF-8", "de_DE.UTF-8", "C"].map((l) => lines(tl(u, { LC_ALL: l })).filter((x) => !x.includes("setlocale")).join("\n"));
    check(`${name}: the same output in every locale`, outs.every((o) => o === outs[0]), outs.join("\n----\n"));
  }
  const src = readFileSync(join(KIT, "plugins/ak-discipline/src/bin/ak-doctor.ts"), "utf8") + readFileSync(DOCTOR, "utf8");
  check("the OS is read with no localized command", !/systeminfo|\bver\b/.test(src));
}

// jq: the doctor never calls jq -b; jq 1.6 is ok on every OS, Windows included (all tools ok there: exit 0).
const jqlog = d.at("jq.log");
const jq16 = d.at("jq16");
fakeBin(jq16, "jq", `const a = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(jqlog)}, a.join(" ") + "\\n");
if (a.includes("-b")) { console.error("jq: Unknown option -b"); process.exitCode = 2; }
else if (a[0] === "--version") console.log("jq-1.6");
else process.exitCode = require("child_process").spawnSync(${JSON.stringify(which("jq"))}, a, { stdio: "inherit" }).status ?? 1;`);
for (const [os, u] of [["Linux", linux], ["Darwin", darwin], ["MINGW", mingw]] as const) {
  d.out = d.run(["--tools"], { PATH: pre(u, newbash, jq16, PATH0) });
  check(`${os}: a jq 1.6 that rejects -b is ok`, d.out.includes("ok  jq >= 1.6 — jq-1.6") && (os !== "MINGW" || (lines(d.out)[0] === WARN && d.rc === 0)), `rc ${d.rc}:\n${d.out}`);
}
check("the doctor never calls jq -b", existsSync(jqlog) && !readFileSync(jqlog, "utf8").split("\n").some((l) => l.split(" ").includes("-b")), existsSync(jqlog) ? readFileSync(jqlog, "utf8") : "no jq call logged");

// bash: the bash on PATH is what #!/usr/bin/env bash runs, so the doctor checks it, not the bash running it (the
// doctor runs under the test's own bash, as $BASH did).
d.out = d.run(["--tools"], { PATH: pre(oldbash, PATH0) });
d.has("bash: an old bash first on PATH is missing", `missing  bash >= 4.4 — ${oldbash}/bash is bash 3.2.57(1)-release, too old`);
d.out = d.run(["--tools"], { PATH: pre(mingw, oldbash, PATH0) });
d.has("bash: on Windows an old bash gets the Linux fix", "install bash 5 from your package manager");
d.out = d.run(["--tools"], { PATH: pre(darwin, oldbash, PATH0) });
d.has("bash: the Homebrew fix on macOS", "brew install bash, then put Homebrew first on PATH");
// CLAUDE_CODE_GIT_BASH_PATH is Claude Code's Windows setting: the doctor never reads it, on any OS.
for (const [os, u] of [["Linux", linux], ["MINGW", mingw]] as const) {
  for (const [what, v] of [["no file", d.at("nope", "bash.exe")], ["a bash", join(newbash, "bash")]] as const) {
    d.out = d.run(["--tools"], { CLAUDE_CODE_GIT_BASH_PATH: v, PATH: okPath(u) });
    check(`bash: ${os}, CLAUDE_CODE_GIT_BASH_PATH at ${what} is never named; the bash line reads the PATH bash`,
      !d.out.includes("CLAUDE_CODE_GIT_BASH_PATH") && d.out.includes(`ok  bash >= 4.4 — bash 5.2.37(1)-release (${newbash}/bash)`), d.out);
  }
}
d.out = d.run(["--tools"], { PATH: pre(newbash, PATH0) });
d.has("bash: a current bash on PATH is ok with its path", `ok  bash >= 4.4 — bash 5.2.37(1)-release (${newbash}/bash)`);
// the machine's own bash, probed for real: a macOS runner's PATH may hold only Apple's bash 3.2
d.out = d.run(["--tools"]);
const [bashVersion, major, minor] = run("bash", ["-c", 'echo "$BASH_VERSION ${BASH_VERSINFO[0]} ${BASH_VERSINFO[1]}"']).out.trim().split(" ");
const current = Number(major) > 4 || (Number(major) === 4 && Number(minor) >= 4);
d.has("bash: the real bash on PATH is judged by its version", current ? `ok  bash >= 4.4 — bash ${bashVersion} (${which("bash")})` : `missing  bash >= 4.4 — ${which("bash")} is bash ${bashVersion}, too old`);

// --tools: only the required-tool lines, in text and --json.
const tools = "bash >= 4.4|git present|perl present|readlink -f works|gh present|ripgrep present|python3 present|Node.js >= 24|jq >= 1.6";
d.out = d.run(["--tools"]);
check("--tools prints the 9 tool lines only", toolNames(d.out) === tools, `--tools:\n${d.out}`);
const js = d.run(["--tools", "--json"]);
const arr = parse(js);
check("--tools --json is the same 9 checks", Array.isArray(arr) && arr.map((o) => o.check).join("|") === tools, `--tools --json:\n${js}`);

// python3: a stub that prints a hint and exits non-zero is not Python 3.
d.out = d.exec(proj, BASH, [DOCTOR, "--tools"], d.env({ PATH: pre(d.at("linux"), pystub, PATH0) }));
d.has("python3: a stub that runs nothing warns with the install line", "warn  python3 present — /reflect and /context-audit run Python 3 scripts: sudo apt install python3");

// A kit companion with an update available still says to vet: the doctor cannot map a version to the vetted ref.
json(join(cfg, "plugins", "installed_plugins.json"), { plugins: { "ponytail@ponytail": [{ scope: "user", version: "1.0.0", installPath: "/nonexistent" }] } });
md(cfg, "plugins", "marketplaces", "ponytail", ".claude-plugin");
json(join(cfg, "plugins", "marketplaces", "ponytail", ".claude-plugin", "marketplace.json"), { plugins: [{ name: "ponytail", version: "1.1.0" }] });
json(join(cfg, "settings.json"), { enabledPlugins: { "ponytail@ponytail": true } });
d.out = d.run();
d.has("companion update says to vet", "warn  companion:ponytail — update available (1.0.0 -> 1.1.0): claude plugin marketplace update ponytail; claude plugin update ponytail@ponytail (vet before installing: the new version may be past the vetted ref)");

// Node.js >= 24: the hooks run on it; missing or older is a missing line with the OS install hint. Both fakes here
// are sh files: with no node on PATH a node fake cannot start, and a `#!/usr/bin/env node` fake named node would
// run itself.
const nonode = pathWithout(["node"], d.at("nonode"));
d.out = d.run(["--tools"], { PATH: pre(d.at("linux"), nonode) });
d.has("node absent: missing with the install hint", "missing  Node.js >= 24 — install Node.js 24 or later (install Node.js 24 from your distro or NodeSource, or nodejs.org / nvm (nvm install 24)); the agent-kit hooks run on it");
const oldnode = d.at("oldnode");
shBin(oldnode, "node", "echo v22.11.0\n");
d.out = d.run(["--tools"], { PATH: pre(oldnode, nonode) });
d.has("node 22: missing, too old", "missing  Node.js >= 24 — v22.11.0 is too old");
d.out = d.run(["--tools"]);
d.has("node 24+: ok", "ok  Node.js >= 24 — v");

// The sh preflight on Windows without Node 24: the same warn first, then the Node line with the Linux fix (sh fakes:
// with no node on PATH a node fake cannot start).
for (const [what, p] of [["no node", pre(mingw, nonode)], ["node 22", pre(mingw, oldnode, nonode)]] as const) {
  const o = d.run([], { PATH: p });
  const ls = lines(o);
  check(`preflight, windows, ${what}: the warn, the Node line with the Linux fix, the other checks left out, exit 1`,
    ls.length === 3 && ls[0] === WARN && ls[1]!.startsWith("missing  Node.js >= 24 — ") && ls[1]!.includes("install Node.js 24 from your distro or NodeSource, or nodejs.org / nvm (nvm install 24)")
      && !o.includes("winget") && ls[2]!.startsWith("warn  other checks — ") && d.rc === 1, `rc ${d.rc}:\n${o}`);
  const j = d.run(["--json"], { PATH: p });
  const a = parse(j);
  check(`preflight, windows, ${what}, --json: three elements, the warn first, exit 1`,
    Array.isArray(a) && a.length === 3 && JSON.stringify(a[0]) === JSON.stringify({ status: "warn", check: "supported OS", detail: DETAIL }) && a[1].check === "Node.js >= 24" && d.rc === 1, `rc ${d.rc}:\n${j}`);
}
{
  const sh = lines(d.run([], { PATH: pre(mingw, nonode) }))[0];
  const ts = lines(d.run(["--tools"], { PATH: okPath(mingw) }))[0];
  check("the preflight's warn line is the TypeScript doctor's", sh !== undefined && sh === ts, `${sh}\n${ts}`);
}
d.out = d.run(["--tools"], { PATH: pre(msys, PATH0) });
check("preflight with Node 24 on Windows: the warn once (the TypeScript doctor's)", count(d.out, "supported OS") === 1, d.out);

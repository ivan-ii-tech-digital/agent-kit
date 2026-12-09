// ak-kit-update against a stub claude: check reports and installs nothing; update runs plugin update at user scope,
// prints the CHANGELOG sections above the installed version, then the doctor; facts (/kit-issue) masks home, the
// GitHub slug and a self-hosted GitLab; without jq it fails.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fakeBin, pathWithout } from "../../scripts/lib/fakes.ts";
import { git } from "../../scripts/lib/harness.ts";
import { AKG, check, directory, Doc, ghStub, glabStub, installed, json, KIT, marketplace, md, PATH0, pre, shBin, w, type Env } from "./_doctor.ts";

const d = new Doc();
const { cfg, proj, tmp } = d;
const config = d.p(".agent-kit/config.json");
// the state the old script had reached here
json(join(cfg, "settings.json"), { autoCompactEnabled: false });
w(d.p(".gitignore"), ".agent-kit/config.local.json\n");
marketplace(d);
installed(d, "0.9.0", d.kitp);
const ghbin = ghStub(d.at("ghbin"));
const glabbin = glabStub(d.at("glabbin"));

const stub = d.at("stub");
const newcore = md(tmp, "newcore");
const claudeLog = d.at("claude.log");
w(join(newcore, "CHANGELOG.md"), "# Changelog\n\n## 0.10.0\n\n- new in ten\n\n## 0.9.1\n\n- fixed in nine-one\n\n## 0.9.0\n\n- already installed\n");
fakeBin(stub, "claude", `const fs = require("fs"), a = process.argv.slice(2).join(" ");
fs.appendFileSync(${JSON.stringify(claudeLog)}, a + "\\n");
if (a === "plugin marketplace update agent-kit") {}
else if (a === "plugin update ak-core@agent-kit --scope user")
  fs.writeFileSync(${JSON.stringify(join(cfg, "plugins", "installed_plugins.json"))}, JSON.stringify({ plugins: { "ak-core@agent-kit": [{ scope: "user", version: "0.10.0", installPath: ${JSON.stringify(newcore)} }] } }) + "\\n");
else process.exitCode = 1;`);
const KU = join(KIT, "plugins", "ak-discipline", "bin", "ak-kit-update");
const upd = (args: string[], extra: Env = {}): string => d.exec(proj, KU, args, d.env({ PATH: pre(stub, PATH0), ...extra }));

d.out = upd(["check"]);
d.has("check names the plugin behind", "behind  ak-core@agent-kit 0.9.0 -> 0.10.0");
const clog = (): string => (existsSync(claudeLog) ? readFileSync(claudeLog, "utf8") : "");
check("check installs nothing", !/^plugin update/m.test(clog()), "check ran plugin update");
d.out = upd([]);
d.has("update runs at user scope", "updated  ak-core@agent-kit 0.9.0 -> 0.10.0");
d.has("CHANGELOG range: the new version", "- new in ten");
d.has("CHANGELOG range: the version between", "- fixed in nine-one");
check("CHANGELOG range stops at the installed version", !d.out.includes("already installed"), "CHANGELOG range includes the installed version");
d.has("doctor runs after the update", "ok  kit plugins current — 1 enabled");
check("plugin update called at user scope", clog().split("\n").includes("plugin update ak-core@agent-kit --scope user"), `claude log: ${clog()}`);
d.out = upd([]);
d.has("nothing behind: says current", "kit-update: every enabled agent-kit plugin is current");
// A directory marketplace: its plugins load in place, so nothing is behind and no cache copy is updated; it says so.
directory(d);
installed(d, "0.0.1", d.kitp);
const updates = (): number => clog().split("\n").filter((l) => l.startsWith("plugin update")).length;
const before = updates();
d.out = upd([]);
d.has("directory marketplace: says plugins load in place", `kit-update: the agent-kit marketplace is the directory ${KIT}: its plugins load in place, as current as that checkout`);
check("directory marketplace: updates no cache copy", updates() === before, `claude log: ${clog()}`);
marketplace(d);
installed(d, "0.10.0", newcore);
// facts (/kit-issue): one doctor run, the plugin list without installPath, non-ok lines, the ok count; home as ~.
const saved = readFileSync(config, "utf8");
json(config, { context: { warnTokens: 600000 } });
d.out = upd(["facts"], { HOME: tmp });
w(config, saved);
d.has("facts: current line", "kit-update: every enabled agent-kit plugin is current");
d.has("facts: non-ok doctor lines, home as ~", 'would summarise first: add "idleCompaction": false to ~/profile-work/settings.json');
check("facts: ok count, no home path", /^[0-9]+ ok lines$/m.test(d.out) && !d.out.includes(tmp), `facts:\n${d.out}`);
// facts on Windows: the not-ok lines carry the supported-OS warn; home still masked, the ok count still last.
const mingw = d.at("mingw");
shBin(mingw, "uname", "echo MINGW64_NT-10.0-19045\n");
d.out = upd(["facts"], { HOME: tmp, PATH: pre(stub, mingw, PATH0) });
check("facts on Windows: the supported-OS warn, no home path, the ok count last",
  d.out.includes("warn  supported OS — Windows is not supported; agent-kit supports Linux and macOS. Run Claude Code inside WSL 2, where the kit runs as on Linux")
    && !d.out.includes(tmp) && /^[0-9]+ ok lines$/.test(d.out.split("\n").at(-1) ?? ""), `facts on Windows:\n${d.out}`);
// No HOME: the OS home dir is masked too. A preload makes os.homedir() the temp dir, so the
// real profile is never read.
const preload = d.at("homedir.mjs");
w(preload, `import { createRequire, syncBuiltinESMExports } from "node:module";
createRequire(import.meta.url)("node:os").homedir = () => ${JSON.stringify(tmp)};
syncBuiltinESMExports();\n`);
json(config, { context: { warnTokens: 600000 } });
d.out = upd(["facts"], { HOME: undefined, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
w(config, saved);
check("facts without HOME: the OS home dir is masked", d.out.includes("~/profile-work/settings.json") && !d.out.includes(tmp), `facts no HOME:\n${d.out}`);
// facts never names the project's GitHub repository (a public issue): the squash line's slug is masked.
git(proj, "remote", "add", "origin", "git@github.com:acme/widget.git");
d.out = upd(["facts"], { AK_SQ: "COMMIT_MESSAGES", PATH: pre(stub, ghbin, PATH0), HOME: tmp });
check("facts: origin repository shown as <owner>/<repo>",
  d.out.includes("squash merge message — <owner>/<repo> squash-merges") && !d.out.includes("acme/widget"), `facts slug:\n${d.out}`);
git(proj, "remote", "remove", "origin");
// facts on a self-hosted GitLab: neither the project path nor the host reaches the issue.
git(proj, "remote", "add", "origin", "git@gitlab.example.com:grp/proj.git");
const keep = readFileSync(config, "utf8");
json(config, { git: { forge: "gitlab" } });
d.out = upd(["facts"], { AK_GLAB_AUTH: "1", PATH: pre(stub, AKG, glabbin, PATH0), HOME: tmp });
check("facts: a self-hosted GitLab project and host are masked",
  d.out.includes("glab auth") && !d.out.includes("grp/proj") && !d.out.includes("gitlab.example.com"), `facts gitlab mask:\n${d.out}`);
w(config, keep);
git(proj, "remote", "remove", "origin");
const nojq = pathWithout(["jq"], d.at("nojq"));
d.out = upd(["check"], { PATH: pre(stub, stub, nojq) });
check("kit-update without jq: exit 1, never 'current'", d.rc === 1 && d.out.includes("jq is missing"), `kit-update without jq (${d.rc}):\n${d.out}`);
// all: refreshes every marketplace, updates each user-scope plugin once (never a project row or a built-in), says which moved,
// prints a kit plugin's CHANGELOG range, names a failure and exits 1, then runs the doctor.
const stub3 = d.at("stub3");
const list3 = d.at("list3.json");
const log3 = d.at("claude3.log");
const row = (id: string, version: string, scope: string) => ({ id, version, scope });
// reset3(): the plugin list before any update (each `all` run moves foo and ak-core).
const reset3 = (): void => json(list3, [row("ak-core@agent-kit", "0.9.0", "user"), row("foo@bar", "1.0.0", "user"),
  row("baz@qux", "2.0.0", "user"), row("zed@z", "3.0.0", "user"), row("proj@x", "1.0.0", "project"),
  row("foo@bar", "1.0.0", "project"), row("cc-plugin-verbs@builtin", "unknown", "user")]);
reset3();
fakeBin(stub3, "claude", `const fs = require("fs"), a = process.argv.slice(2).join(" "), L = ${JSON.stringify(list3)};
fs.appendFileSync(${JSON.stringify(log3)}, a + "\\n");
const bump = (id, v) => { const l = JSON.parse(fs.readFileSync(L, "utf8")); for (const p of l) if (p.id === id && p.scope === "user") p.version = v; fs.writeFileSync(L, JSON.stringify(l)); };
if (a === "plugin marketplace update" || a === "plugin update zed@z --scope user") {}
else if (a === "plugin list --json") process.stdout.write(fs.readFileSync(L, "utf8"));
else if (a === "plugin update ak-core@agent-kit --scope user") bump("ak-core@agent-kit", "0.10.0");
else if (a === "plugin update foo@bar --scope user") bump("foo@bar", "1.1.0");
else if (a === "plugin update baz@qux --scope user") { process.stderr.write("baz: network down\\n"); process.exitCode = 1; }
else process.exitCode = 1;`);
// A terminal run: CLAUDECODE unset (this suite itself may run inside Claude Code), no colour switch.
const NOCOLOR = { NO_COLOR: undefined, FORCE_COLOR: undefined, CLAUDECODE: undefined };
d.out = upd(["all"], { PATH: pre(stub3, PATH0), ...NOCOLOR });
// One aligned row per plugin: marker, status, id, version (old → new); updated first, then failed, then current.
const rowRe = (re: RegExp): boolean => d.out.split("\n").some((l) => re.test(l));
check("all: a moved plugin, old → new", rowRe(/^ {2}✓ updated +foo@bar +1\.0\.0 +→ +1\.1\.0$/), `all:\n${d.out}`);
check("all: a kit plugin", rowRe(/^ {2}✓ updated +ak-core@agent-kit +0\.9\.0 +→ +0\.10\.0$/), `all:\n${d.out}`);
d.has("all: the kit plugin's CHANGELOG range", "- fixed in nine-one");
check("all: an unchanged plugin", rowRe(/^ {2}· current +zed@z +3\.0\.0$/), `all:\n${d.out}`);
check("all: a failure names its reason", rowRe(/^ {2}✗ failed +baz@qux +2\.0\.0 +baz: network down$/), `all:\n${d.out}`);
check("all: updated, then failed, then current",
  d.out.indexOf("✓ updated") < d.out.indexOf("✗ failed") && d.out.indexOf("✗ failed") < d.out.indexOf("· current"), `all:\n${d.out}`);
d.has("all: a summary line", "2 updated · 1 failed · 1 current");
check("all: no colour when stdout is not a terminal", !d.out.includes("\x1b["), `all:\n${JSON.stringify(d.out)}`);
d.has("all: the doctor runs after", "kit plugins current");
check("all: a failure exits 1", d.rc === 1, `all exit ${d.rc}`);
const calls = readFileSync(log3, "utf8").split("\n");
check("all: every marketplace, each user plugin once, no project row",
  calls.includes("plugin marketplace update") && calls.filter((c) => c === "plugin update foo@bar --scope user").length === 1
    && !calls.some((c) => c.includes("proj@x")), `all calls:\n${calls.join("\n")}`);
// Claude Code's own plugins (@builtin) update with Claude Code: no update call, no line.
check("all: a built-in plugin is skipped", !calls.some((c) => c.includes("@builtin")) && !d.out.includes("@builtin"),
  `all with a built-in:\n${d.out}`);
// FORCE_COLOR colours a piped run: green updated, red failed; NO_COLOR wins over it.
reset3();
d.out = upd(["all"], { PATH: pre(stub3, PATH0), NO_COLOR: undefined, FORCE_COLOR: "1", CLAUDECODE: undefined });
check("all: FORCE_COLOR paints updated green and failed red",
  d.out.includes("\x1b[32m✓ updated") && d.out.includes("\x1b[31m✗ failed"), `all coloured:\n${JSON.stringify(d.out)}`);
reset3();
d.out = upd(["all"], { PATH: pre(stub3, PATH0), NO_COLOR: "1", FORCE_COLOR: "1", CLAUDECODE: undefined });
check("all: NO_COLOR wins over FORCE_COLOR", !d.out.includes("\x1b["), `all NO_COLOR:\n${JSON.stringify(d.out)}`);
// Run by Claude Code (CLAUDECODE=1, piped): a Markdown table with emoji, the rest in one code fence, no escape codes.
reset3();
d.out = upd(["all"], { PATH: pre(stub3, PATH0), NO_COLOR: undefined, FORCE_COLOR: undefined, CLAUDECODE: "1" });
check("all in Claude Code: a Markdown table header", d.out.includes("| | Plugin | Marketplace | Was | Now | Note |"), `all md:\n${d.out}`);
check("all in Claude Code: an updated row", d.out.includes("| ✅ | foo | bar | 1.0.0 | **1.1.0** | updated |"), `all md:\n${d.out}`);
check("all in Claude Code: a failed row", d.out.includes("| ❌ | baz | qux | 2.0.0 | — | baz: network down |"), `all md:\n${d.out}`);
check("all in Claude Code: a current row", d.out.includes("| ⚪ | zed | z | 3.0.0 | 3.0.0 | current |"), `all md:\n${d.out}`);
d.has("all in Claude Code: a bold summary", "**2 updated · 1 failed · 1 current**");
check("all in Claude Code: the doctor in a code fence, no escape codes",
  /```\n[\s\S]*kit plugins current[\s\S]*\n```/.test(d.out) && !d.out.includes("\x1b["), `all md:\n${d.out}`);

// ak-doctor in a project that looks like the kit checkout (the gate-tool lines), the ak-team teammate-seat lines,
// invalid and empty config files, config keys (with and without ak-team), protectedBranches, no line for the retired
// .claude/teams/ and docs/audit/ moves, and the Orca line.
import { cpSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fakeBin, pathWithout } from "../../scripts/lib/fakes.ts";
import { run } from "../../scripts/lib/harness.ts";
import { check, Doc, json, KIT, md, PATH0, pre, rm, w, which, type Env } from "./_doctor.ts";
import { git } from "../../scripts/lib/harness.ts";
import { KEYS } from "../../scripts/lib.canonical.ts";

const d = new Doc();
const { cfg, proj, tmp } = d;
const config = d.p(".agent-kit/config.json");
// the state the old script had reached here
json(join(cfg, "settings.json"), { autoCompactEnabled: false, idleCompaction: false });
w(d.p(".gitignore"), ".agent-kit/config.local.json\n");

// The gate-tool lines are contributor-only warnings, ok or warn inside a kit checkout; ripgrep (the vet skill's
// scans) and python3 (/reflect, /context-audit) are warnings everywhere. nosc is PATH without those binaries.
md(proj, "scripts");
const nosc = pathWithout(["rg", "python3", "gitleaks"], d.at("nosc"));
w(d.p("scripts/ci-local.sh"), ""); w(d.p("scripts/tools.sh"), ""); // the retired sh launchers no longer mark a kit checkout
d.out = d.run([], { PATH: pre(d.at("linux"), nosc) });
check("a checkout with only the old sh launchers is not the kit", !d.out.includes("gitleaks present"), d.out);
rm(d.p("scripts/ci-local.sh")); rm(d.p("scripts/tools.sh"));
w(d.p("scripts/ci-local.ts"), ""); w(d.p("scripts/tools.ts"), "");
d.out = d.run([], { PATH: pre(d.at("linux"), nosc) });
d.has("missing ripgrep warns with the install line", "warn  ripgrep present — the vet-external-agent-content scans need the rg binary: sudo apt install ripgrep");
d.has("missing python3 warns with the install line", "warn  python3 present — /reflect and /context-audit run Python 3 scripts: sudo apt install python3");
d.has("missing gitleaks warns with the install line", "warn  gitleaks present — kit contributors need it for the secrets gate of node scripts/ci-local.ts: node scripts/tools.ts");
fakeBin(d.at("macos"), "uname", `const a = process.argv.slice(2);
if (a[0] === "-s") console.log("Darwin");
else process.exitCode = require("child_process").spawnSync(${JSON.stringify(which("uname"))}, a, { stdio: "inherit" }).status ?? 1;`);
d.out = d.run([], { PATH: pre(d.at("macos"), nosc) });
d.has("macOS: missing gitleaks names node scripts/tools.ts", "warn  gitleaks present — kit contributors need it for the secrets gate of node scripts/ci-local.ts: node scripts/tools.ts");
const withsc = d.at("withsc");
for (const n of ["rg", "gitleaks"]) fakeBin(withsc, n, "");
fakeBin(withsc, "python3", 'console.log("3.12.1");');
d.out = d.run([], { PATH: pre(withsc, nosc) });
d.has("rg on PATH is ok", `ok  ripgrep present — ${withsc}/rg`);
d.has("gitleaks on PATH is ok", `ok  gitleaks present — ${withsc}/gitleaks`);
d.has("python3 that runs is ok with its version", "ok  python3 present — Python 3.12.1");

// ak-team: tmux and the agent-teams flag are asked for only when a team has a teammate seat; a file left in the
// retired .claude/teams/ gets no doctor line.
const teamBin = join(KIT, "plugins", "ak-team", "bin");
const teamRun = (bin: string, extra: Env = {}): string =>
  d.run([], { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: undefined, PATH: pre(bin, PATH0), ...extra });
json(join(cfg, "settings.json"), { autoCompactEnabled: false, enabledPlugins: { "ak-team@agent-kit": true } });
md(proj, ".claude", "teams", "roles");
w(d.p(".claude/teams/roles/architect.md"), "# project architect\n");
d.out = teamRun(teamBin);
d.has("agent-teams flag asked for, naming the teammate teams", `missing  agent teams feature — add "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" to the project's .claude/settings.json env (teammate seats in: tech-audit)`);
check("no team overrides line", !d.out.includes("team overrides"), d.out);
md(tmp, "subkit", "bin"); md(tmp, "subkit", "teams");
cpSync(join(teamBin, "ak-resolve-team"), d.at("subkit", "bin", "ak-resolve-team"));
md(tmp, "subkit", "src");
cpSync(join(KIT, "plugins", "ak-team", "src", "lib.ts"), d.at("subkit", "src", "lib.ts")); // the resolver requires the kit lib
for (const t of ["spec-tech", "roles", "architect-team"]) cpSync(join(KIT, "plugins", "ak-team", "teams", t), d.at("subkit", "teams", t), { recursive: true });
rm(d.p(".claude/teams"));
d.out = teamRun(d.at("subkit", "bin"));
d.has("no teammate seat: flag not asked for", "ok  agent teams feature — skipped: no team has a teammate seat");
// Invalid config.json is missing even without the resolver (every hook would read no config); an empty
// config.local.json merges as {} and is fine.
w(config, '{"protectedBranches": ["main"],}\n');
d.out = d.run();
d.has("invalid config.json is missing, named under config files", "missing  config files — .agent-kit/config.json is not valid JSON (line 1, column 32): until it is fixed the kit ignores this file");
w(config, "{}\n");
w(d.p(".agent-kit/config.local.json"), "");
d.out = teamRun(teamBin);
if (/missing {2}config keys/.test(d.out)) check("empty config.local.json is valid", false, `empty config.local.json is not missing:\n${d.out}`);
else d.has("empty config.local.json is valid", "ok  config keys — .agent-kit/config.local.json valid");
rm(d.p(".agent-kit/config.local.json"));
// Every documented config key is known: contextBudgets (/context-audit) does not warn.
json(config, { contextBudgets: { memoryTokens: 2000 } });
d.out = teamRun(teamBin);
d.has("contextBudgets is a known config key", "ok  config keys — .agent-kit/config.json valid");
// qualityGates.skippedFiles is accepted quietly.
json(config, { qualityGates: { skippedFiles: ["*.md"] } });
d.out = teamRun(teamBin);
d.has("skippedFiles is accepted", "ok  config keys — .agent-kit/config.json valid");
// Config keys: lib's KEYS, old names and dropped keys, checked with or without ak-team; an unknown key, top-level or
// nested, names the closest known key; the open maps (teams, review.pathChecklists, ...) take any key below them.
w(config, `{"protectedBranch": ["main"], "qualitygates": {"ci": []}, "git": {"forge": "gitlab", "forgeHost": "gl.example.com", "forgeHots": "x"},
  "guardrails": {"devServers": {"ports": [3000]}}, "teams": {"spec-tech": {"x": 1}}, "review": {"pathChecklists": {"src/**": "a.md"}},
  "zzzzzzzzzz": 1}
`);
for (const mode of ["without", "with"]) {
  d.out = mode === "without" ? d.run() : teamRun(teamBin);
  d.has(`config keys ${mode} ak-team: protectedBranch`, "warn  config keys — .agent-kit/config.json: unknown key protectedBranch (did you mean protectedBranches?); hooks ignore it");
  d.has(`config keys ${mode} ak-team: qualitygates`, "warn  config keys — .agent-kit/config.json: unknown key qualitygates (did you mean qualityGates?)");
  d.has(`config keys ${mode} ak-team: a nested typo`, "warn  config keys — .agent-kit/config.json: unknown key git.forgeHots (did you mean git.forgeHost?)");
  d.has(`config keys ${mode} ak-team: no close key, no guess`, "warn  config keys — .agent-kit/config.json: unknown key zzzzzzzzzz; hooks ignore it");
  const lines = d.out.split("\n");
  check(`config keys ${mode} ak-team: valid nested keys pass`,
    !lines.some((l) => /unknown key (git\.forge |git\.forgeHost |guardrails|teams|review)/.test(l)) && lines.filter((l) => l.includes("unknown key")).length === 4,
    `a known key warned:\n${lines.filter((l) => l.includes("config keys")).join("\n")}`);
}
// A key with a control character prints escaped (decision 43): an escape sequence never reaches the terminal.
w(config, '{"zz\\u001b[1A": 1}\n');
d.out = d.run();
check("config keys: a key with a control character prints escaped", !d.out.includes("\x1b") && d.out.includes('unknown key "zz\\u001b[1A"'), d.out);
w(config, `{"branchStrategy": {"development": "develop"}, "git": {"forge": "gitlab", "forgeHost": "h", "codeHealthWorkflow": "w"}, "release": {"requireCleanCI": false},
  "worktrees": {"root": "wt"}, "reflect": {"extraSessionPaths": []}, "context": {"warnTokens": 1}}
`);
d.out = d.run();
d.has("config keys: valid nested keys without ak-team", "ok  config keys — .agent-kit/config.json valid");
// lib's key list and the team resolver know the same top-level keys.
const top = (ks: string[]): string => [...new Set(ks.filter(Boolean))].sort().join("\n");
const libKeys = KEYS.map((k) => k.split(".")[0]!);
const resolverKeys = run(process.execPath, [join(teamBin, "ak-resolve-team"), "--print-config-keys"]).out.split("\n");
check("lib KEYS top level equals the resolver's", top(libKeys) === top(resolverKeys), "lib KEYS top-level keys differ from ak-resolve-team --print-config-keys");
w(config, "{}\n");
// protectedBranches: a glob entry is quiet, an entry of only * warns (it protects every branch).
json(config, { protectedBranches: ["main", "release/*"] });
d.out = d.run();
check("a protectedBranches glob is quiet", !d.out.includes("protected branches"));
json(config, { protectedBranches: ["main", "*"] });
d.out = d.run();
d.has("a protectedBranches entry of only * warns", "warn  protected branches — .agent-kit/config.json: a protectedBranches entry is only *");
w(config, "{}\n");
// tech-audit folder: the docs/audit/ rename warning had its release; an old run gets no line.
md(proj, "docs", "audit", "01_01_2026-general-audit");
w(d.p("docs/audit/01_01_2026-general-audit/fix-queue.md"), "");
d.out = d.run();
check("an old docs/audit run gets no tech-audit folder line", !d.out.includes("tech-audit folder"), d.out);
rm(d.p("docs/audit"));

// Orca: a team-level iUseOrca true turns the check on and runs orca-ide (never bare orca, the screen reader);
// a local top-level false vetoes it, as in ak-resolve-team.
const orcabin = d.at("orcabin");
fakeBin(orcabin, "orca-ide", 'console.log("orca-ide 9.9");');
d.has("Orca skipped without useOrca", "ok  Orca reachable — skipped: teams.useOrca is not true");
json(config, { iUseOrca: false, teams: { "tech-audit": { iUseOrca: true } } });
d.out = d.run([], { ORCA_CLI_COMMAND: "", PATH: pre(orcabin, PATH0) });
d.has("team-level iUseOrca true runs orca-ide", "ok  Orca reachable — orca-ide 9.9");
json(d.p(".agent-kit/config.local.json"), { iUseOrca: false });
d.out = d.run([], { ORCA_CLI_COMMAND: "", PATH: pre(orcabin, PATH0) });
d.has("local top-level false vetoes a team-level true", "ok  Orca reachable — skipped: teams.useOrca is not true");

// ak-config --explain: every key, its value and its source; needs no jq. Each case runs in its own repository with a
// scratch user settings dir and no kit HOOK_* or option value from the shell running the tests.
const AKC = join(KIT, "plugins", "ak-quality", "src", "bin", "ak-config.ts");
const clearEnv = Object.fromEntries(Object.keys(process.env).filter((k) => /^(HOOK_|CLAUDE_PLUGIN_OPTION_|AK_)/.test(k)).map((k) => [k, undefined]));
const explain = (dir: string, args: string[] = [], extra: Env = {}) => {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: join(dir, "user"), PWD: dir };
  for (const [k, v] of Object.entries({ ...clearEnv, ...extra })) if (v === undefined) delete env[k];
  else env[k] = v;
  return run(process.execPath, [AKC, "--explain", ...args], { cwd: dir, env });
};
const repo = (name: string, files: Record<string, string> = {}): string => {
  const r = md(tmp, "explain", name);
  git(r, "init", "-q");
  for (const [f, s] of Object.entries(files)) {
    md(join(r, f, ".."));
    w(join(r, f), s);
  }
  return r;
};
const row = (out: string, key: string): string => out.split("\n").find((l) => l.startsWith(`${key} `)) ?? "";
const four = repo("four", {
  ".agent-kit/config.json": '{"hooks": {"destructiveCommands": "strict", "endOfTurnChecks": "on"}, "protectedBranches": ["main"]}',
  ".agent-kit/config.local.json": '{"hooks": {"attribution": "on", "endOfTurnChecks": false}, "guardrails": {"devServers": {"ports": [3001]}}}',
  ".claude/settings.local.json": '{"env": {"GITHUB_TOKEN": "ghp_x", "HOOK_POST_EDIT_CHECKS": "off", "MY_SECRET": "s3cr3t"}}',
});
let ex = explain(four, [], { HOOK_SECRET_NOTICE: "off" });
check("--explain exits 0", ex.code === 0, ex.err);
check("--explain: a config.json value", /^hooks\.destructiveCommands +"strict" +config\.json$/m.test(ex.out), ex.out);
check("--explain: a config.local.json value", /^hooks\.attribution +"on" +config\.local\.json$/m.test(ex.out), ex.out);
check("--explain: an env value from the shell", /^hooks\.secretNotice +"off" +env HOOK_SECRET_NOTICE \(shell\)$/m.test(ex.out), ex.out);
check("--explain: a settings env value names its file", row(ex.out, "hooks.postEditChecks").endsWith("env HOOK_POST_EDIT_CHECKS (.claude/settings.local.json)"), ex.out);
check("--explain: the over note", ex.out.includes('hooks.postEditChecks') && ex.out.includes('    - over: "on", kit default'), ex.out);
check("--explain: a kit default", /^hooks\.devServers +"on" +kit default$/m.test(ex.out), ex.out);
check("--explain: an invalid value falls to the lower layer, named with the accepted values",
  row(ex.out, "hooks.endOfTurnChecks").includes('"on"') && row(ex.out, "hooks.endOfTurnChecks").includes('config.json (invalid false in .agent-kit/config.local.json ignored; use "off" or "on")'), ex.out);
check("--explain: an old name is the source", row(ex.out, "git.branches.protected").includes("config.json (old name protectedBranches)"), ex.out);
check("--explain: a local value over config.json", ex.out.includes("    - over: [3000]") === false && row(ex.out, "guardrails.devServers.ports").includes("config.local.json"), ex.out);
check("--explain: a cut value ends with ASCII ...", row(ex.out, "qualityGates.skipChecksWhenOnly").includes('["*.md","*.txt","*....'), ex.out);
check("--explain: values are quoted JSON, unset is bare", /^release\.requirePassingChecks +true +kit default$/m.test(ex.out) && /^git\.forgeHost +not set$/m.test(ex.out), ex.out);
check("--explain: no secret from a settings env block", !/GITHUB_TOKEN|ghp_x|MY_SECRET|s3cr3t/.test(ex.out), ex.out);
check("--explain: the footer is last and counts old names", ex.out.trimEnd().split("\n").pop()!.startsWith("Old names in use: 1 "), ex.out);
check("--explain: rows within 80 columns where the source is short", ex.out.split("\n").filter((l) => /kit default$|^ {4}- /.test(l)).every((l) => l.length <= 80), ex.out);
check("--explain: ASCII only", !/[^\x00-\x7f—]/.test(ex.out), ex.out);
const rows = (o: string) => o.split("\n").filter((l) => l.startsWith("hooks."));
const hk = [explain(four, ["hooks"]).out, explain(four, ["hooks."]).out, explain(four, [".hooks"]).out];
check("--explain hooks, hooks. and .hooks give the same rows", rows(hk[0]!).length === 11 && hk.every((o) => rows(o).join() === rows(hk[0]!).join()), hk[0]);
ex = explain(four, ["nope"]);
check("--explain: a prefix that matches no key exits 2", ex.code === 2 && ex.err.includes('ak-config: no config key starts with "nope". Keys: ak-config --explain'), ex.err);
const c = explain(four, [], { LC_ALL: "C", LANG: "C" }).out;
check("--explain: the same bytes under LC_ALL=C and de_DE.UTF-8", c === explain(four, [], { LC_ALL: "de_DE.UTF-8", LANG: "de_DE.UTF-8" }).out && c === explain(four, [], { LC_ALL: "tr_TR.UTF-8" }).out);
ex = explain(repo("esc", { ".agent-kit/config.json": '{"teams": {"x\\u001b[2Ky": {}}}' }));
check("--explain: a key with a control character prints escaped", !ex.out.includes("\x1b") && ex.out.includes('"teams.x\\u001b[2Ky"'), ex.out);
ex = explain(repo("none"));
check("--explain: no project file header", ex.out.includes("No .agent-kit/config.json or config.local.json: kit defaults only."), ex.out);
ex = explain(repo("broken", { ".agent-kit/config.json": '{"t": sk-secretvalue}', ".agent-kit/config.local.json": '{"a": 1,' }));
check("--explain: a broken file is named without its text", ex.out.includes(".agent-kit/config.json is not valid JSON: ignored until fixed.") && !ex.out.includes("sk-secretvalue"), ex.out);
check("--explain: line and column when the parser gives them", ex.out.includes(".agent-kit/config.local.json is not valid JSON (line 1, column 9): ignored until fixed."), ex.out);
const god = repo("god", { ".agent-kit/config.json": '{"hooks": {"destructiveCommands": "strict"}}', "elsewhere/real.json": '{"godMode": true}' });
symlinkSync(join(god, "elsewhere/real.json"), join(god, ".agent-kit/config.local.json"));
ex = explain(god);
check("--explain: the godMode banner comes first and names a linked file", ex.out.includes('WARNING: godMode is on: "godMode": true in .agent-kit/config.local.json (linked into every worktree of this checkout).') && ex.out.indexOf("WARNING") < ex.out.indexOf("KEY "), ex.out);
check("--explain: the banner never names the link target", !ex.out.includes("elsewhere/real.json"), ex.out);
check("--explain: gate rows read off under godMode", row(ex.out, "hooks.destructiveCommands").includes('"off"') && row(ex.out, "hooks.destructiveCommands").includes('godMode (configured: "strict", config.json)'), ex.out);
check("--explain: notices keep running under godMode", ex.out.includes("    - godMode leaves notices running"), ex.out);
const godStrict = repo("god-strict", { ".agent-kit/config.json": '{"godMode": true, "hooks": {"weakenedTests": "strict"}}' });
ex = explain(godStrict);
check("--explain: under godMode a strict weakened-tests check reads as report only", row(ex.out, "hooks.weakenedTests").includes('"strict"') && ex.out.includes('    - godMode: "strict" acts as "on" (report only)'), ex.out);
// a linked worktree with no config.local.json reads the primary checkout's
const prim = repo("prim", { ".agent-kit/config.local.json": '{"hooks": {"destructiveCommands": "off"}}' });
git(prim, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "x");
git(prim, "worktree", "add", "-q", "-b", "w", join(prim, "wt"));
ex = explain(join(prim, "wt"), ["hooks.destructiveCommands"]);
check("--explain: the primary checkout's local file is labelled", row(ex.out, "hooks.destructiveCommands").includes(`config.local.json (primary checkout ${realpathSync(prim)})`), ex.out);
// ak-config '<filter>': runs over the effective config, kit defaults included
const flt = run(process.execPath, [AKC, ".release.requirePassingChecks"], { cwd: repo("filter"), env: { ...process.env, PWD: join(tmp, "explain", "filter") } });
check("ak-config '<filter>' prints the kit default", flt.out === "true\n", JSON.stringify(flt));

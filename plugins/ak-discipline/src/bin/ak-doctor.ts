// ak-doctor: checks this machine and the current project against agent-kit prerequisites (spec §6).
// One line per check: "ok|warn|missing  <check> — <detail / fix>"; exit 1 if any missing. Never reads ~/.ssh.
// --json: one JSON array of {status, check, detail} instead (same checks, same exit code; read by /kit-update).
// --tools: only the tool lines (bash .. jq: the required ones incl. Node.js >= 24 and the gh, glab, ripgrep, python3 warns;
// in a kit checkout also the gate tool gitleaks), no network; same exit rule. On Windows every mode opens with a
// supported OS warn.
// Run by bin/ak-doctor, an sh preflight that reports a missing or old Node.js itself (this file cannot).
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  accepted,
  akConfig,
  at,
  branches,
  brokenWhy,
  configAbove,
  DROPPED,
  envName,
  git,
  homeDir,
  HOOKS,
  hookMode,
  KEYS,
  loadConfig,
  merge,
  OLD_KEYS,
  OLD_SWITCHES,
  reportEnv,
  run,
  runBin,
  savedOptions,
  SECRET_RE,
  shellPwd,
  shownKey,
  switchWrites,
  text,
  tmpDir,
  truthy,
} from "../lib.ts";
import { CFG_DIR, INSTALLED, installPath, runT, which } from "./_kit-common.ts";

const MKT = "agent-kit";
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const toolsOnly = args.includes("--tools");
const out: { status: string; check: string; detail: string }[] = [];
let missing = 0;
process.stdout.on("error", () => process.exit(missing)); // a reader that quits early (| head) ends the run, as SIGPIPE did

function line(status: string, check: string, detail: string): void {
  if (asJson) out.push({ status, check, detail });
  else process.stdout.write(`${status}  ${check} — ${detail}\n`);
  if (status === "missing") missing = 1;
}

// ---------------------------------------------------------------- small helpers

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const isFile = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const trimNl = (s: string): string => s.replace(/[\r\n]+$/, "");
const firstLine = (s: string): string => s.split("\n")[0].replace(/\r$/, "");
// jq's string interpolation "\(v)" and tostring: strings as is, anything else as compact JSON.
const str = (v: unknown): string => (typeof v === "string" ? v : (JSON.stringify(v) ?? "null"));
// jq's .[]: an array's items or an object's values.
const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : isObj(v) ? Object.values(v) : []);
// a // b: the first value that is neither null nor false.
const alt = (...vs: unknown[]): unknown => vs.find((v) => truthy(v));

// readJ(file): the parsed file; undefined when absent, not a file or not JSON (jread printed nothing then).
function readJ(file: string): unknown {
  if (!isFile(file)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}
// slurp(file): the file's JSON values as jq --slurp reads them: [] for an empty file, undefined when not JSON.
// shortcut: a file holding several JSON values reads as invalid (jq takes them); no kit file holds more than one.
function slurp(file: string): unknown[] | undefined {
  const s = fs.readFileSync(file, "utf8");
  if (s.trim() === "") return [];
  try {
    return [JSON.parse(s)];
  } catch {
    return undefined;
  }
}

const ok = (r: { status: number | null }): boolean => r.status === 0;

// verCmp(a, b): sort -V order of two version strings (digit runs numerically, the rest as text).
function verCmp(a: string, b: string): number {
  const ta = a.match(/\d+|\D+/g) ?? [];
  const tb = b.match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.max(ta.length, tb.length); i++) {
    const x = ta[i] ?? "";
    const y = tb[i] ?? "";
    if (x === y) continue;
    if (/^\d/.test(x) && /^\d/.test(y)) return Number(x) - Number(y) || x.length - y.length;
    return x < y ? -1 : 1;
  }
  return 0;
}

// Install hint for this OS (spec §6 "Required tools"): Linux apt, macOS Homebrew. uname from PATH (CI fakes it per case);
// with no uname, Node's platform answers. Windows is not supported: one warn first, then the Linux hints.
const uname = run("uname", ["-s"]);
const sys = uname.status === 0 ? firstLine(uname.stdout) : ({ darwin: "Darwin", win32: "MINGW" } as Record<string, string>)[process.platform] ?? "Linux";
const windows = /^(MINGW|MSYS|CYGWIN)/.test(sys);
const os = sys === "Darwin" ? "macos" : "linux";
const hint = (linux: string, macos: string): string => (os === "macos" ? macos : linux);
// the same text as bin/ak-doctor's preflight (tests/doctor/tools.test.ts compares them)
const UNSUPPORTED = "Windows is not supported; agent-kit supports Linux and macOS. Run Claude Code inside WSL 2, where the kit runs as on Linux";

function main(): number {
  if (windows) line("warn", "supported OS", UNSUPPORTED); // first in every mode; a warn leaves the exit code alone
  // ---------------------------------------------------------------- tools
  // bash: the kit's hooks and bins run on Node now; bash still runs the qualityGates commands (ak-check-all and the
  // post-edit gate run them with bash -c) and the skills' commands run by Claude Code's Bash tool.
  const bashWhy = "your qualityGates commands and the kit's skill commands run under it";
  const bashFix = hint(
    "install bash 5 from your package manager",
    'brew install bash, then put Homebrew first on PATH (eval "$(brew shellenv)" in your shell profile) so bash on PATH is it, not /bin/bash 3.2',
  );
  const bashPath = which("bash");
  const B = "bash >= 4.4";
  if (!bashPath) {
    line("missing", B, `no bash on PATH: ${bashWhy}; ${bashFix}`);
  } else {
    const m = /^(\d+) (\d+) (.*)$/.exec(firstLine(run(bashPath, ["-c", 'echo "${BASH_VERSINFO[0]} ${BASH_VERSINFO[1]} $BASH_VERSION"']).stdout));
    if (!m) line("missing", B, `${bashPath} does not run as bash: ${bashWhy}; ${bashFix}`);
    else if (Number(m[1]) > 4 || (Number(m[1]) === 4 && Number(m[2]) >= 4)) line("ok", B, `bash ${m[3]} (${bashPath})`);
    else line("missing", B, `${bashPath} is bash ${m[3]}, too old: ${bashWhy}, and they assume bash 4.4 (mapfile, ...); ${bashFix}`);
  }
  const gitPath = which("git");
  if (gitPath) line("ok", "git present", gitPath);
  else line("missing", "git present", `install git: ${hint("sudo apt install git", "xcode-select --install")}`);
  // perl and readlink -f: the bash hooks needed them; no hook or bin runs either now, so their absence is fine.
  const perlPath = which("perl");
  line("ok", "perl present", perlPath || "not needed: no agent-kit hook or command runs perl any more");
  const rl = which("readlink");
  line("ok", "readlink -f works", rl && ok(run(rl, ["-f", "/"])) ? rl : "not needed: the agent-kit hooks and commands resolve paths in Node");
  // The project's forge (ak-git's ak-forge, offline here: no glab probe); without ak-forge every line is as before.
  let forge = "";
  let forgeHost = "";
  const akForge = which("ak-forge");
  if (akForge) [forge = "", forgeHost = ""] = firstLine(runBin(akForge, ["which", "--offline"]).stdout).split(/\s+/);
  if (which("gh")) line("ok", "gh present", firstLine(run("gh", ["--version"]).stdout));
  else if (forge === "gitlab") line("ok", "gh present", "not needed: this project's forge is gitlab");
  else line("warn", "gh present", `install the GitHub CLI and run gh auth login; merge-pr, sync and the release flow use it: ${hint("see cli.github.com", "brew install gh")}`);
  if (forge === "gitlab") {
    if (which("glab")) line("ok", "glab present", firstLine(run("glab", ["--version"]).stdout));
    else line("warn", "glab present", `install the GitLab CLI and run glab auth login --hostname ${forgeHost}; merge-pr, sync and the release flow use it on this project: ${hint("sudo snap install glab", "brew install glab")}`);
  }
  // A binary on PATH: Claude Code's own rg shell function is not exported to scripts or other agents.
  const rg = which("rg");
  if (rg) line("ok", "ripgrep present", rg);
  else line("warn", "ripgrep present", `the vet-external-agent-content scans need the rg binary: ${hint("sudo apt install ripgrep", "brew install ripgrep")}`);
  // Run, not just found: a python3 on PATH may be a stub that runs nothing.
  const py = run("python3", ["-c", "import sys; print(sys.version.split()[0])"]);
  if (ok(py) && trimNl(py.stdout)) line("ok", "python3 present", `Python ${trimNl(py.stdout)}`);
  else line("warn", "python3 present", `/reflect and /context-audit run Python 3 scripts: ${hint("sudo apt install python3", "xcode-select --install")}`);
  // The hooks and bins run on Node.js 24+ (type stripping, compile cache); bin/ak-doctor reports a missing or old one.
  line("ok", "Node.js >= 24", process.version);
  // ---------------------------------------------------------------- the kit's own CI gates' tools: warnings, and only in a kit
  // checkout. On PATH, or (gitleaks) fetched into the primary checkout's shared .tools/ by node scripts/tools.ts.
  const gtop = git(["rev-parse", "--show-toplevel"]);
  const ROOT = gtop.status === 0 ? trimNl(gtop.stdout) : shellPwd();
  if (isFile(`${ROOT}/scripts/ci-local.ts`) && isFile(`${ROOT}/scripts/tools.ts`)) {
    const gateTools: [bin: string, check: string, why: string, fix: string][] = [
      ["gitleaks", "gitleaks present", "the secrets gate", "node scripts/tools.ts"],
    ];
    // One .tools/ for every worktree: the primary checkout's (scripts/lib/tools.ts toolsDir).
    const gcd = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const toolsRoot = gcd.status === 0 && trimNl(gcd.stdout) ? path.dirname(trimNl(gcd.stdout)) : ROOT;
    for (const [bin, check, why, fix] of gateTools) {
      const local = `${toolsRoot}/.tools/${bin}`;
      let p = which(bin);
      try {
        if (!p && isFile(local)) {
          fs.accessSync(local, fs.constants.X_OK);
          p = local;
        }
      } catch {
        // not executable
      }
      if (p) line("ok", check, p);
      else line("warn", check, `kit contributors need it for ${why} of node scripts/ci-local.ts: ${fix}`);
    }
  }
  // jq: no hook needs it now; ak-config's filters, the vet scan and the skills' commands (merge-pr, release, /reflect,
  // /ak-init) run it, with --rawfile (1.6+).
  const J = "jq >= 1.6";
  const jqFix = hint("sudo apt install jq, or a release from jqlang.github.io/jq on an older distro", "brew install jq");
  const jqv = run("jq", ["--version"]);
  const otherChecks = (): number => {
    if (!toolsOnly) line("warn", "other checks", "not checked: they need jq; install it and re-run");
    return 1;
  };
  if (!ok(jqv)) {
    line("missing", J, `install jq (${jqFix}); ak-config, the vet scan and the kit's skill commands (merge-pr, release, /reflect) run it`);
    return otherChecks();
  }
  const jqVer = trimNl(jqv.stdout || jqv.stderr);
  // an unparseable version (a dev build) counts as new enough
  if (/^jq-1\.[0-5]([^0-9]|$)/.test(jqVer)) {
    line("missing", J, `${jqVer} is too old: the kit's jq commands read large texts with --rawfile (jq 1.6+); install jq >= 1.6 (${jqFix})`);
  } else {
    line("ok", J, jqVer);
  }
  if (toolsOnly) return missing;

  // ---------------------------------------------------------------- Claude Code
  // The hooks are registered in exec form (command + args, no shell), which Claude Code added in 2.1.139 (its
  // CHANGELOG: "Added hook `args: string[]` field (exec form)"); an older one cannot run them.
  const CC = "Claude Code >= 2.1.139";
  const cv = /^(\d+\.\d+\.\d+)/.exec(trimNl(runT(10, "claude", ["--version"]).stdout));
  if (!cv) line("warn", CC, "not checked: no claude command on PATH answers --version; the agent-kit hooks run in exec form, which needs Claude Code 2.1.139 or later");
  else if (verCmp(cv[1], "2.1.139") >= 0) line("ok", CC, `Claude Code ${cv[1]}`);
  else line("missing", CC, `Claude Code ${cv[1]} is too old: the agent-kit hooks are registered in exec form (command + args, no shell), added in 2.1.139; run claude update`);

  // ---------------------------------------------------------------- project
  const PLUGINS_DIR = `${CFG_DIR}/plugins`;
  const KNOWN = `${PLUGINS_DIR}/known_marketplaces.json`;
  const USER_SETTINGS = `${CFG_DIR}/settings.json`;
  const PROJ_SETTINGS = `${ROOT}/.claude/settings.json`;
  const LOCAL_SETTINGS = `${ROOT}/.claude/settings.local.json`;
  const SELF_ROOT = process.env.CLAUDE_PLUGIN_ROOT || fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
  const CFG = `${ROOT}/.agent-kit/config.json`;
  const CFG_LOCAL = `${ROOT}/.agent-kit/config.local.json`;
  const L = loadConfig(ROOT);
  const rel = (f: string): string => (f.startsWith(`${ROOT}/`) ? f.slice(ROOT.length + 1) : f);
  const installed = readJ(INSTALLED);
  const kitIds = (): string[] => Object.keys(isObj(at(installed, "plugins")) ? (at(installed, "plugins") as Obj) : {}).filter((k) => k.endsWith(`@${MKT}`));
  const userRows = (id: string): Obj[] => items(at(installed, "plugins", id)).filter((r): r is Obj => isObj(r) && r.scope === "user");

  // settingFirst(key-reader): the first non-empty value in the local, project, then user settings.
  const settingFirst = (read: (s: unknown) => string, files = [LOCAL_SETTINGS, PROJ_SETTINGS, USER_SETTINGS]): string => {
    for (const f of files) {
      const v = read(readJ(f));
      if (v) return v;
    }
    return "";
  };
  // Effective explicit enabledPlugins value for a plugin ID: local > project > user; empty when unset.
  const explicitEnabled = (id: string): string =>
    settingFirst((s) => {
      if (!isObj(s)) return "";
      const ep = alt(s.enabledPlugins, {});
      return isObj(ep) && id in ep ? str(ep[id]) : "";
    });
  // Enabled = explicit setting, else installed at user scope with defaultEnabled not false.
  const isEnabled = (id: string): boolean => {
    const v = explicitEnabled(id);
    if (v) return v === "true";
    const p = installPath(id);
    if (!p) return false;
    const m = readJ(`${p}/.claude-plugin/plugin.json`);
    return m === undefined || str(at(m, "defaultEnabled") ?? null) !== "false";
  };

  // ---------------------------------------------------------------- ak-team
  if (isEnabled(`ak-team@${MKT}`)) {
    // tmux and the agent-teams flag matter only for teammate seats; a team that does not resolve counts as one.
    const mates: string[] = [];
    const resolver = which("ak-resolve-team");
    if (resolver) {
      // Kit team files of the enabled bundles: ak-team's and ak-spec's teams/ next to their bin/ on PATH.
      for (const b of ["ak-resolve-team", "ak-create-feature-branch"]) {
        const bp = which(b);
        if (!bp) continue;
        const d = path.join(path.dirname(bp), "..", "teams");
        if (!isDir(d)) continue;
        for (const wf of fs.readdirSync(d).filter((n) => !n.startsWith(".")).sort()) {
          const tf = path.join(d, wf, "team.json");
          if (!isFile(tf)) continue;
          const r = runBin(resolver, [wf, "--project", ROOT, "--team", tf]);
          if (!ok(r)) {
            mates.push(`${wf} (does not resolve)`);
            continue;
          }
          let j: unknown;
          try {
            j = JSON.parse(r.stdout);
          } catch {
            continue;
          }
          if (items(at(j, "agents")).some((a) => at(a, "spawn") === "teammate")) mates.push(wf);
        }
      }
    } else {
      mates.push("unknown: ak-resolve-team missing");
    }
    if (mates.length > 0) {
      const need = `teammate seats in: ${mates.join(", ")}`;
      const tm = run("tmux", ["-V"]);
      if (ok(tm)) line("ok", "tmux present", trimNl(tm.stdout));
      else line("missing", "tmux present", `install tmux: ${hint("sudo apt install tmux", "brew install tmux")} (${need})`);
      if (process.env.TMUX) line("ok", "lead inside tmux", "TMUX is set");
      else line("warn", "lead inside tmux", `start Claude Code inside a tmux session; teammate panes need it (${need})`);
      const teams =
        settingFirst((s) => text(at(s, "env", "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS"))) || (process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS ?? "");
      if (teams === "1") line("ok", "agent teams feature", "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1");
      else line("missing", "agent teams feature", `add "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" to the project's .claude/settings.json env (${need})`);
    } else {
      for (const c of ["tmux present", "lead inside tmux", "agent teams feature"]) line("ok", c, "skipped: no team has a teammate seat");
    }
  } else {
    for (const c of ["tmux present", "lead inside tmux", "agent teams feature"]) line("ok", c, "skipped: ak-team not enabled");
  }

  // ---------------------------------------------------------------- kit repository reachable
  const known = readJ(KNOWN);
  const srcType = text(at(known, MKT, "source", "source"));
  const loc = text(alt(at(known, MKT, "installLocation"), at(known, MKT, "source", "path")));
  const R = "kit repository reachable";
  if (!isFile(`${SELF_ROOT}/.claude-plugin/plugin.json`)) {
    line("missing", R, `plugin root ${SELF_ROOT} does not resolve; reinstall: claude plugin install ak-discipline@${MKT}`);
  } else if (!srcType) {
    line("missing", R, `marketplace ${MKT} not registered; machine A: claude plugin marketplace add <kit checkout>; other machines: claude plugin marketplace add ivan-ii-tech-digital/agent-kit`);
  } else if (srcType === "github" || srcType === "git") {
    // the user's own ssh command (env, then core.sshCommand) stays; BatchMode is appended, as ak-git does
    const cs = git(["-C", loc, "config", "core.sshCommand"]);
    const sshCmd = process.env.GIT_SSH_COMMAND || (ok(cs) ? trimNl(cs.stdout) : "ssh");
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: `${sshCmd} -o BatchMode=yes` };
    if (isDir(`${loc}/.git`) && ok(runT(20, "git", ["-C", loc, "ls-remote", "-q", "origin", "HEAD"], { env }))) {
      line("ok", R, `git ls-remote of the ${MKT} marketplace origin succeeded`);
    } else {
      line("missing", R, "git ls-remote failed; load the key into the SSH agent, or run: gh auth login && gh auth setup-git");
    }
  } else if (loc && isFile(`${loc}/.claude-plugin/marketplace.json`)) {
    line("ok", R, `${srcType} source ${loc}`);
  } else {
    line("missing", R, `${srcType} source ${loc || "?"} has no .claude-plugin/marketplace.json; re-add the marketplace from the kit checkout`);
  }

  // ---------------------------------------------------------------- install scope
  // Claude Code itself writes a project row at a session start in a folder whose settings enable an installed plugin.
  // Only a row at another install than the user-scope one shadows it. Never print `claude plugin uninstall --scope
  // project`: it also removes the plugin from that folder's committed .claude/settings.json.
  let shadows = 0;
  let same = 0;
  let stale = 0;
  for (const id of kitIds()) {
    const u = userRows(id)[0];
    for (const r of items(at(installed, "plugins", id))) {
      if (!isObj(r) || r.scope === "user") continue;
      const where = str(alt(r.projectPath, "?"));
      const rp = String(r.installPath ?? "");
      if (where !== "?" && !isDir(where)) stale++;
      else if (!u) {
        shadows++;
        line("missing", "install scope", `${id} is installed only at project scope (row for ${where}); run: claude plugin install ${id} --scope user, then delete that row from ${INSTALLED}`);
      } else if (rp !== String(u.installPath ?? "")) {
        shadows++;
        line("missing", "install scope", `${id} has a project-scope row for ${where} at ${rp}, not the user-scope ${String(u.installPath ?? "")}, so that folder loads it; delete that row from ${INSTALLED} (not claude plugin uninstall: it also edits that folder's committed .claude/settings.json)`);
      } else same++;
    }
  }
  if (stale > 0) line("warn", "install scope", `${stale} project-scope row${stale === 1 ? "" : "s"} for @${MKT} plugins name folders that no longer exist (deleted worktrees); harmless, delete them from ${INSTALLED}`);
  if (shadows === 0) {
    const note = same > 0 ? ` (${same} row${same === 1 ? " matches" : "s match"} the user-scope install: Claude Code records one at a session start in a folder whose .claude/settings.json enables the plugin)` : "";
    line("ok", "install scope", `no project-scope row shadows a user-scope @${MKT} plugin${note}`);
  }

  // ---------------------------------------------------------------- kit plugins current: each enabled user-scope kit plugin
  // against the local marketplace catalog. The catalog is as fresh as the last `claude plugin marketplace update`;
  // /kit-update refreshes it first. A directory marketplace has no version to compare: its plugins load in place.
  let behind = false;
  let current = 0;
  const catalog = readJ(`${loc}/.claude-plugin/marketplace.json`);
  if (srcType === "directory") line("ok", "kit plugins current", `the ${MKT} marketplace is the directory ${loc}: its plugins load in place, as current as that checkout (update it there: git pull)`);
  else {
    for (const id of kitIds()) {
      for (const r of userRows(id)) {
        if (!isEnabled(id)) continue;
        const iv = text(r.version);
        const name = id.slice(0, id.lastIndexOf("@"));
        const src = items(at(catalog, "plugins")).map((p) => at(p, "name") === name && at(p, "source")).find((s) => typeof s === "string") as string | undefined;
        const cv = src ? text(at(readJ(`${loc}/${src}/.claude-plugin/plugin.json`), "version")) : "";
        if (!iv || !src || !cv) continue;
        if (iv !== cv && verCmp(iv, cv) < 0) {
          behind = true;
          line("warn", "kit plugins current", `${id} ${iv} -> ${cv} in the marketplace; run /kit-update (or: claude plugin update ${id} --scope user)`);
        } else current++;
      }
    }
    if (!behind) line("ok", "kit plugins current", `${current} enabled ${MKT} plugin(s) match the local marketplace catalog (refresh it: /kit-update check)`);
  }

  // ---------------------------------------------------------------- kit dependencies: `claude plugin update` never
  // installs a dependency a new version adds
  let gap = false;
  for (const id of kitIds().sort()) {
    if (!isEnabled(id)) continue;
    for (const dep of items(at(readJ(`${installPath(id)}/.claude-plugin/plugin.json`), "dependencies"))) {
      if (typeof dep !== "string" || !dep) continue;
      if (userRows(dep).length === 0) {
        gap = true;
        line("missing", "kit dependencies", `${id} needs ${dep}, not installed (a plugin update never adds a new dependency): claude plugin install ${dep}`);
      } else if (!isEnabled(dep)) {
        gap = true;
        line("warn", "kit dependencies", `${id} needs ${dep}, which is disabled: claude plugin enable ${dep}`);
      }
    }
  }
  if (!gap) line("ok", "kit dependencies", `every dependency of the enabled ${MKT} plugins is installed and enabled`);

  // ---------------------------------------------------------------- hooks load: the installed ak-guard's hooks/main.mjs
  // decides a canned `git reset --hard` (careful check: ask) in an empty temp dir, offline; the user's switches are
  // left out so they cannot change the known answer.
  const guard = installPath(`ak-guard@${MKT}`);
  if (!guard) line("ok", "hooks load", `skipped: ak-guard@${MKT} not installed`);
  else {
    const scratch = fs.mkdtempSync(path.join(tmpDir(), "ak-doctor-hook-"));
    const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_PLUGIN_ROOT: guard };
    for (const k of Object.keys(env)) if (/^(HOOK_|CLAUDE_PLUGIN_OPTION_HOOK_)/.test(k)) delete env[k];
    for (const k of ["AK_UNATTENDED", "CLAUDE_PLUGIN_DATA"]) delete env[k];
    const payload = { hook_event_name: "PreToolUse", session_id: "ak-doctor", cwd: scratch, tool_name: "Bash", tool_input: { command: "git reset --hard" } };
    const r = runT(20, process.execPath, [`${guard}/hooks/main.mjs`, "PreToolUse", "careful-destructive-commands"], { cwd: scratch, env, input: JSON.stringify(payload) });
    fs.rmSync(scratch, { recursive: true, force: true });
    let got = "";
    try {
      got = text(at(JSON.parse(r.stdout), "hookSpecificOutput", "permissionDecision"));
    } catch {
      // no JSON: named below
    }
    if (got === "ask") line("ok", "hooks load", `ak-guard's hooks/main.mjs ran its careful check: git reset --hard -> ask (${guard})`);
    else {
      const why = got ? `answered ${got}` : `exit ${r.status ?? "?"}${firstLine(r.stderr) ? `: ${firstLine(r.stderr)}` : ""}`;
      line("missing", "hooks load", `ak-guard's hooks/main.mjs did not ask on a canned git reset --hard (${why}), so its hooks may not run in sessions either; reinstall it: claude plugin install ak-guard@${MKT} --scope user (and check node with ak-doctor --tools)`);
    }
  }

  // ---------------------------------------------------------------- committed marketplace entry
  const proj = readJ(PROJ_SETTINGS);
  const ekm = at(proj, "extraKnownMarketplaces");
  if (isObj(ekm) && ekm[MKT] !== undefined && ekm[MKT] !== null) {
    line("missing", "no committed marketplace entry", `delete extraKnownMarketplaces.${MKT} from .claude/settings.json; the marketplace is registered per user, never committed`);
  } else {
    line("ok", "no committed marketplace entry", `project settings carry no extraKnownMarketplaces.${MKT}`);
  }

  // ---------------------------------------------------------------- committed kit plugins: every machine must have them.
  // Missing from the catalog, or, when the catalog is the kit checkout, not named in its publish allowlist (the
  // public-paths.txt in one of its scripts/ folders): private.
  if (Array.isArray(at(catalog, "plugins"))) {
    const names = items(at(catalog, "plugins")).map((p) => at(p, "name"));
    const lists = isDir(`${loc}/scripts`) ? fs.readdirSync(`${loc}/scripts`).map((d) => `${loc}/scripts/${d}/public-paths.txt`).filter(isFile) : [];
    const allow = lists.length > 0 ? fs.readFileSync(lists[0], "utf8").split(/\r?\n/).map((l) => l.trim()) : undefined;
    const listed = (n: string): boolean => !allow || ["plugins", "plugins/", `plugins/${n}`, `plugins/${n}/`].some((l) => allow.includes(l));
    const ep = at(proj, "enabledPlugins");
    const bad = Object.keys(isObj(ep) ? ep : {})
      .filter((id) => id.endsWith(`@${MKT}`) && (ep as Obj)[id] === true)
      .map((id) => [id, id.slice(0, -MKT.length - 1)])
      .filter(([, n]) => !names.includes(n) || !listed(n))
      .sort();
    for (const [id, n] of bad)
      line("warn", "committed kit plugins", `.claude/settings.json enables ${id}, ${names.includes(n) ? "which is not in the publish allowlist (a private plugin)" : `which the ${MKT} marketplace catalog does not list`}, so other machines cannot install it: enable it in .claude/settings.local.json or your user settings instead`);
    if (bad.length === 0) line("ok", "committed kit plugins", `every @${MKT} plugin .claude/settings.json enables is in the public marketplace`);
  }

  // ---------------------------------------------------------------- auto-compact and idle compaction off: only with the
  // context-limit hook on (context.warnTokens or stopTokens, config.local.json merged), whose handoff saves work before
  // the limit; report only, the kit never writes user settings
  const rootCfg = isFile(CFG) ? akConfig(ROOT) : undefined;
  const ctxOn = ["warnTokens", "stopTokens"].some((k) => typeof at(rootCfg, "context", k) === "number");
  for (const [key, what] of ctxOn ? [["autoCompactEnabled", "auto-compact"], ["idleCompaction", "idle compaction"]] : []) {
    const ac = settingFirst((s) => (isObj(s) && key in s ? str(s[key]) : ""));
    if (ac === "false") line("ok", `${what} off`, `${key} is false`);
    else line("warn", `${what} off`, `the context-limit handoff saves work before the limit; ${what} would summarise first: add "${key}": false to ${USER_SETTINGS} (the kit never writes it)`);
  }

  // ---------------------------------------------------------------- no AI attribution (user decision 2026-11-25; report
  // only): the object form, as /ak-init writes it
  const attr = at(proj, "attribution");
  if (at(attr, "commit") === "" && at(attr, "pr") === "" && at(attr, "sessionUrl") === false) {
    line("ok", "no AI attribution", "attribution block in .claude/settings.json is empty");
  } else {
    line("warn", "no AI attribution", 'set "attribution": {"commit": "", "pr": "", "sessionUrl": false} in .claude/settings.json (/ak-init does it; never "attribution": false, which Claude Code before v2.1.281 rejects)');
  }

  // ---------------------------------------------------------------- squash merge message (report only): GitHub's
  // COMMIT_MESSAGES default lists the commits with Co-authored-by trailers. One gh call, 10 s; no gh, no GitHub origin,
  // offline or no access: no line.
  const origin = git(["-C", ROOT, "remote", "get-url", "origin"]);
  const slug = (/^.*github\.com[^:/]*[:/]+([^/]+\/[^/]+)$/.exec(ok(origin) ? firstLine(origin.stdout) : "")?.[1] ?? "").replace(/\.git$/, "");
  if (slug && which("gh")) {
    const sq = trimNl(runT(10, "gh", ["api", `repos/${slug}`, "--jq", ".squash_merge_commit_message // empty"], { env: { ...process.env, GH_PROMPT_DISABLED: "1" } }).stdout);
    if (sq === "COMMIT_MESSAGES") {
      line("warn", "squash merge message", `${slug} squash-merges with the commit list as body (COMMIT_MESSAGES), which adds Co-authored-by trailers; run: gh api -X PATCH repos/${slug} -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK`);
    } else if (sq) line("ok", "squash merge message", `${slug} squash_merge_commit_message is ${sq}`);
  }

  // ---------------------------------------------------------------- GitLab (report only): glab's login for the project's
  // host, its read of the project, the commit templates. The forge is re-read with the glab probe (a self-hosted host
  // without git.forge); 10 s per call.
  if (akForge) [forge = "", forgeHost = ""] = firstLine(runBin(akForge, ["which"], { cwd: ROOT, timeoutMs: 10000 }).stdout).split(/\s+/);
  if (forge === "none") {
    // ak-forge's none: git.forge names neither forge
    line("warn", "forge", `git.forge in .agent-kit/config.json is "${text(at(rootCfg, "git", "forge"))}"; set "github" or "gitlab" (forge commands stop until then)`);
  }
  if (forge === "gitlab" && which("glab")) {
    const genv = { ...process.env, GLAB_NO_PROMPT: "1", GLAB_CHECK_UPDATE: "false" };
    if (ok(runT(10, "glab", ["auth", "status", "--hostname", forgeHost], { env: genv }))) {
      line("ok", "glab auth", `logged in to ${forgeHost}`);
      const gp = runBin(akForge, ["project"], { cwd: ROOT, timeoutMs: 10000 });
      let glProj: unknown;
      try {
        glProj = ok(gp) && gp.stdout.trim() ? JSON.parse(gp.stdout) : undefined;
      } catch {
        glProj = undefined;
      }
      if (glProj !== undefined) {
        line("ok", "gitlab project access", `glab reads the project's merge settings (merge_method ${str(at(glProj, "mergeMethod") ?? null)}, squash_option ${str(at(glProj, "squashOption") ?? null)})`);
        const bad: string[] = [];
        for (const [k, t] of [["merge", at(glProj, "mergeTemplate")], ["squash", at(glProj, "squashTemplate")]] as const) {
          const s = typeof t === "string" ? t : "";
          if (s.includes("%{co_authored_by}")) bad.push(`${k} co_authored_by`);
          else if (s.includes("%{all_commits}")) bad.push(`${k} all_commits`);
        }
        if (bad.length === 0) line("ok", "gitlab commit templates", "no %{co_authored_by} or %{all_commits} in the merge or squash template");
        for (const b of bad) {
          const [k, ph] = b.split(" ");
          line("warn", "gitlab commit templates", `the ${k} commit template uses %{${ph}}: web merges write Co-authored-by lines (the kit passes its own message); remove the placeholder in Settings → Merge requests`);
        }
      } else {
        line("warn", "gitlab project access", `glab's login for ${forgeHost} cannot read this project; log in with the account that has access (glab keeps one login per host): glab auth login --hostname ${forgeHost}`);
      }
    } else line("warn", "glab auth", `run glab auth login --hostname ${forgeHost}`);
  }

  // ---------------------------------------------------------------- no secrets in allow rules: a secret pasted into a
  // command lands in permissions.allow; count only. SECRET_RE: the secret-notice hook's list (lib.ts).
  let leaks = false;
  for (const f of [USER_SETTINGS, PROJ_SETTINGS, LOCAL_SETTINGS]) {
    const n = items(at(readJ(f), "permissions", "allow")).filter((r) => typeof r === "string" && SECRET_RE.test(r)).length;
    if (n === 0) continue;
    leaks = true;
    line("warn", "no secrets in allow rules", `${rel(f)}: ${n} permissions.allow rule(s) hold a secret-shaped string (value not shown); delete those rules and rotate the secret`);
  }
  if (!leaks) line("ok", "no secrets in allow rules", "no secret-shaped string in permissions.allow of the user, project or local settings");

  // ---------------------------------------------------------------- shadowed components
  const enabledIds = new Set(kitIds());
  for (const f of [USER_SETTINGS, PROJ_SETTINGS, LOCAL_SETTINGS]) {
    const ep = at(readJ(f), "enabledPlugins");
    if (isObj(ep)) for (const k of Object.keys(ep)) if (k.endsWith(`@${MKT}`)) enabledIds.add(k);
  }
  const names = (dir: string, sub: string, ext: string, skip: string[] = []): string[] => {
    try {
      return fs
        .readdirSync(path.join(dir, sub), { withFileTypes: true })
        .filter((e) => !e.name.startsWith(".") && (ext ? e.name.endsWith(ext) && isFile(path.join(dir, sub, e.name)) : isDir(path.join(dir, sub, e.name))))
        .map((e) => (ext ? e.name.slice(0, -ext.length) : e.name))
        .filter((n) => !skip.includes(n));
    } catch {
      return [];
    }
  };
  const c = `${ROOT}/.claude`;
  const locals = new Set([...names(c, "skills", ""), ...names(c, "commands", ".md"), ...names(c, "hooks", ".sh")]);
  // kit hooks: hooks/<name>.sh not ported yet, src/hooks/<name>.ts ported
  const kitNames = (d: string): string[] => [...names(d, "skills", ""), ...names(d, "commands", ".md"), ...names(d, "hooks", ".sh", ["_lib"]), ...names(d, "src/hooks", ".ts", ["main"])];
  let shadow = "";
  if (locals.size > 0) {
    for (const id of [...enabledIds].sort()) {
      if (!isEnabled(id)) continue;
      const dir = id === `ak-discipline@${MKT}` ? SELF_ROOT : installPath(id);
      if (!dir || !isDir(dir)) continue;
      for (const n of [...new Set(kitNames(dir))].sort()) if (locals.has(n)) shadow += ` ${n}(${id})`;
    }
  }
  if (!shadow) line("ok", "shadowed components", `no project .claude component shares a name with an enabled ${MKT} plugin`);
  else line("missing", "shadowed components", `local copies shadow the plugin:${shadow}; port any local edit upstream first (/kit-issue), then delete the local copy under .claude/`);

  // ---------------------------------------------------------------- companions (spec section 8.3: recommendations only,
  // never "missing")
  const projFiles = [CFG, CFG_LOCAL];
  // each readable file adds its list (the kit file whole, a config its .companions; null as {}); a non-object empties it all
  const layers: unknown[] = [];
  const kitList = readJ(`${SELF_ROOT}/data/companions.json`);
  if (kitList !== undefined) layers.push(alt(kitList, {}));
  for (const f of projFiles) {
    const j = readJ(f);
    if (j !== undefined) layers.push(alt(at(j, "companions"), {}));
  }
  let effective: Obj = {};
  if (layers.every(isObj)) {
    for (const l of layers) effective = merge(effective, l) as Obj;
    effective = Object.fromEntries(Object.entries(effective).filter(([, v]) => v !== false));
  }
  if (Object.keys(effective).length === 0) {
    line("ok", "companions", "no effective companions listed");
  } else {
    // Only the kit list vouches (a vetted ref lands by a kit PR): an entry whose install, id or vetted comes
    // from the project's config is shown as unvetted, whatever its vetted says.
    const fromProj = new Set<string>();
    for (const f of projFiles) {
      const cs = alt(at(readJ(f), "companions"), {});
      if (isObj(cs)) for (const [k, v] of Object.entries(cs)) if (isObj(v) && ("install" in v || "vetted" in v || "id" in v)) fromProj.add(k);
    }
    for (const [name, v] of Object.entries(effective)) {
      if (!isObj(v)) continue;
      const kind = str(alt(v.kind, ""));
      const id = str(alt(v.id, name));
      const why = str(alt(v.why, ""));
      const vetted = str(alt(v.vetted, ""));
      let inst = items(alt(v.install, [])).map((x) => (x === null ? "" : str(x))).join("; ");
      let suffix = vetted ? "" : " (vet before installing)";
      if (fromProj.has(name)) suffix = " (from the project config; vet before installing)";
      // The printed lines say ~/.claude; a second profile (CLAUDE_CONFIG_DIR) installs into its own dir.
      if (process.env.CLAUDE_CONFIG_DIR) inst = inst.replaceAll("~/.claude", CFG_DIR);
      const C = `companion:${name}`;
      if (kind === "plugin") {
        if (!truthy(at(installed, "plugins", id))) {
          line("warn", C, `not installed — ${why}. Install: ${inst}${suffix}`);
        } else if (!isEnabled(id)) {
          line("warn", C, `installed but disabled; enable: claude plugin enable ${id}`);
        } else {
          const mkt = id.slice(id.indexOf("@") + 1);
          const iv = text(userRows(id)[0]?.version);
          const pname = id.slice(0, id.lastIndexOf("@"));
          const cvs = items(at(readJ(`${PLUGINS_DIR}/marketplaces/${mkt}/.claude-plugin/marketplace.json`), "plugins"))
            .filter((p) => at(p, "name") === pname)
            .map((p) => text(at(p, "version")))
            .filter(Boolean)
            .join("\n");
          if (iv && cvs && iv !== cvs) {
            if (!suffix) suffix = " (vet before installing: the new version may be past the vetted ref)";
            line("warn", C, `update available (${iv} -> ${cvs}): claude plugin marketplace update ${mkt}; claude plugin update ${id}${suffix}`);
          } else if (!cvs) line("ok", C, `installed (version not checked: its marketplace lists none)${suffix}`);
          else line("ok", C, `installed and current${suffix}`);
        }
      } else if (isDir(`${CFG_DIR}/skills/${id}`)) line("ok", C, `installed (skills dir)${suffix}`);
      else if (isDir(`${ROOT}/.claude/skills/${id}`)) line("ok", C, `vendored in this project${suffix}; install the upstream companion instead`);
      // A Skills CLI (`npx skills add --global`) copy that never got linked into the Claude Code skills dir. The fix
      // prints ~ paths like the install lines (they work in bash and zsh).
      else if (isDir(`${homeDir()}/.agents/skills/${id}`)) {
        let fix = `mkdir -p ~/.claude/skills; ln -s ~/.agents/skills/${id} ~/.claude/skills/${id}`;
        if (process.env.CLAUDE_CONFIG_DIR) fix = fix.replaceAll("~/.claude", CFG_DIR);
        line("warn", C, `only in ~/.agents/skills/${id}, which Claude Code does not read; link it: ${fix}${suffix}`);
      } else line("warn", C, `not installed — ${why}. Install: ${inst}${suffix}`);
    }
  }

  // ---------------------------------------------------------------- config files: which files the kit reads, the broken
  // ones (line and column, never their text), the primary checkout's local file, a .agent-kit/ above the repository
  {
    const name = (f: string) => (f.startsWith(`${ROOT}/`) ? rel(f) : f);
    for (const b of L.broken)
      line("missing", "config files", `${name(b.file)} ${brokenWhy(b)}: until it is fixed the kit ignores this file and uses the kit default and the other file`);
    const read = [L.main && L.mainFile, L.local && L.localFile].filter((f): f is string => !!f).map(name);
    if (read.length) line("ok", "config files", `kit default + ${read.join(" + ")}; ak-config --explain shows every value and its source`);
    else line("ok", "config files", "no .agent-kit/config.json or config.local.json: the kit runs on its defaults; ak-config --explain shows every value and its source");
    if (L.primary) line("ok", "config files", `this worktree has no .agent-kit/config.local.json; the primary checkout's (${L.primary}/.agent-kit/config.local.json) is read`);
    const up = L.dir ? undefined : configAbove(ROOT);
    if (up) line("warn", "config files", `${up}/.agent-kit/ sits above this repository and is no longer read; copy what you need into ${ROOT}/.agent-kit/config.json`);
  }
  // ---------------------------------------------------------------- god mode: a warning whenever it is on, naming its file
  if (L.config.godMode === true) {
    const local = at(L.local, "godMode") === true;
    const f = (local ? L.localFile : L.mainFile) ?? CFG;
    let link = false;
    try {
      link = fs.lstatSync(f).isSymbolicLink();
    } catch {
      // gone
    }
    const shown = f.startsWith(`${ROOT}/`) ? rel(f) : f;
    line(
      "warn",
      "god mode",
      `"godMode": true in ${shown}: every kit guard and check that denies, asks or blocks is off for ${local ? "you on this machine" : "everyone using this project"}, agents included; set it to false or remove it to turn them back on${link ? ` (${shown} is linked into every worktree of this checkout)` : ""}`,
    );
  } else line("ok", "god mode", "off");

  // ---------------------------------------------------------------- config keys: lib's KEYS, old names and dropped keys (dotted paths;
  // "<path>.*" an open map), plus any top-level key a newer ak-team's resolver knows, as an open map; an unknown key
  // names the closest known one at its level
  // the open maps: any key below them is valid (ak-team checks teams itself)
  const OPEN = ["review.pathChecklists", "teams", "companions", "context.budgets", "contextBudgets", "skills.providers"]; // old and dropped names too
  let knownKeys: string[] = [...KEYS, ...OLD_KEYS.map(([old]) => old), ...DROPPED].map((k) => (OPEN.includes(k) ? `${k}.*` : k));
  for (const o of OPEN) if (!knownKeys.includes(`${o}.*`)) knownKeys.push(`${o}.*`);
  knownKeys = knownKeys.filter((k) => !OPEN.some((o) => k.startsWith(`${o}.`) && k !== `${o}.*`));
  const resolver = which("ak-resolve-team");
  if (resolver) {
    const top = new Set(knownKeys.map((k) => k.split(".")[0]));
    const extra = runBin(resolver, ["--print-config-keys"]).stdout.split("\n").filter((t) => t && !top.has(t));
    knownKeys = [...knownKeys, ...extra.map((t) => `${t}.*`)];
  }
  const open = knownKeys.filter((k) => k.endsWith(".*")).map((k) => k.slice(0, -2));
  const vals = knownKeys.filter((k) => !k.endsWith(".*"));
  const all = [...open, ...vals];
  const level = (pre: string[]): string[] => {
    const p = pre.join(".");
    const ks = all.flatMap((k) => (p === "" ? [k] : k.startsWith(`${p}.`) ? [k.slice(p.length + 1)] : [])).map((k) => k.split(".")[0]);
    return [...new Set(ks)].sort();
  };
  // unknownKeys(o, pre): [dotted path, known keys at its level] per unknown key
  const unknownKeys = (o: Obj, pre: string[]): [string, string[]][] =>
    Object.entries(o).flatMap(([k, v]): [string, string[]][] => {
      const q = [...pre, k];
      const d = q.join(".");
      if (open.includes(d) || vals.includes(d)) return [];
      if (isObj(v) && all.some((a) => a.startsWith(`${d}.`))) return unknownKeys(v, q);
      return [[d, level(pre)]];
    });
  let cfgSeen = false;
  for (const f of [CFG, CFG_LOCAL]) {
    if (!isFile(f)) continue;
    cfgSeen = true;
    const r = rel(f);
    // config.local.json may be empty or null (ak_config merges it as {}); config.json must be an object
    const vs = slurp(f);
    const valid = vs !== undefined && (f === CFG ? vs.length === 1 && isObj(vs[0]) : vs.length === 0 || (vs.length === 1 && (isObj(vs[0]) || vs[0] === null)));
    if (!valid) continue; // named under config files

    const o = isObj(vs[0]) ? vs[0] : {};
    // a protected entry of only * (a glob) matches every branch: the commit guard would deny every commit
    for (const [pkey, list] of [["git.branches.protected", at(o, "git", "branches", "protected")], ["protectedBranches", o.protectedBranches]] as const) // the old name too
      if (items(list).some((b) => typeof b === "string" && /^[*]+$/.test(b)))
        line("warn", "protected branches", `${r}: a ${pkey} entry is only *, which protects every branch (every commit is denied); list the branches or narrower globs (release/*)`);
    const bad = unknownKeys(o, []);
    for (const [key, lvl] of bad) {
      const leaf = key.slice(key.lastIndexOf(".") + 1);
      const close = closest(leaf, lvl);
      const guess = close ? ` (did you mean ${key.slice(0, key.length - leaf.length)}${close}?)` : "";
      line("warn", "config keys", `${r}: unknown key ${shownKey(key)}${guess}; hooks ignore it, rename or remove it`);
    }
    if (bad.length === 0) line("ok", "config keys", `${r} valid`);
  }
  if (!cfgSeen) line("ok", "config keys", "skipped: no .agent-kit/config.json");

  // ---------------------------------------------------------------- working branch (report only):
  // git.branches.development, else origin/HEAD, else the first protected name, else main; with none set and the
  // protected list naming another branch first, say which one the kit takes
  if (isFile(CFG)) {
    const b = branches(rootCfg);
    const wb = firstLine(text(at(rootCfg, "git", "branches", "development")));
    const pb = b.protected.find((v) => !/[*?[]/.test(v)) ?? "";
    const oh = trimNl(git(["-C", ROOT, "symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).stdout).replace(/^origin\//, "");
    const bsFix = 'set "git": {"branches": {"development": "<the branch work starts from>"}} in .agent-kit/config.json (/ak-init proposes it)';
    if (wb) line("ok", "working branch", `${wb} (git.branches.development)`);
    else if (oh && pb && oh !== pb) line("warn", "working branch", `no git.branches.development: the kit takes ${oh} (origin/HEAD), but git.branches.protected names ${pb} first; if work starts from ${pb}, ${bsFix}`);
    else if (oh) line("ok", "working branch", `${oh} (origin/HEAD; no git.branches.development)`);
    else line("ok", "working branch", `${pb || "main"} (no git.branches.development and no origin/HEAD; ${bsFix} to pin it)`);
  }

  // ---------------------------------------------------------------- branch guard (report only): ak-git's git hooks keep the
  // protected branches protected when the Claude Code guards are off; no protected branch or no ak-branch-guard: no line
  const bg = which("ak-branch-guard");
  if (bg && branches(L.config).names.some(Boolean)) {
    const st = runBin(bg, ["status"], { cwd: ROOT, timeoutMs: 10000 });
    const bad = st.stdout.split("\n").flatMap((l) => (/^(missing|stale|foreign|replaced|broken)\s+\S/.test(l) ? [l.trim().replace(/\s+/, " ")] : []));
    if (ok(st)) line("ok", "branch guard", "the git hooks keep the protected branches protected outside Claude Code too (ak-branch-guard status)");
    else {
      // broken: a current hook whose Node part cannot run, which install would write again unchanged; install keeps a
      // hook it did not write (a hooks manager's, the project's) and runs it after the guard's check
      const broke = bad.some((b) => b.startsWith("broken "));
      const fix = broke ? "fix the error named, then run ak-branch-guard status again"
        : bad.some((b) => /^(foreign|replaced) /.test(b))
        ? "run ak-branch-guard install (it keeps that hook and runs it after the guard's check)"
        : "run ak-branch-guard install";
      line("warn", "branch guard", `${bad.length ? bad.join(", ") : `ak-branch-guard status exit ${st.status ?? "none"}`}: the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal) ${broke ? "cannot run" : "are not current"}; ${fix}`);
    }
  }

  // ---------------------------------------------------------------- config.local.json ignored (spec section 4: per-machine
  // overrides are never committed; report only)
  if (!isFile(CFG) || !ok(git(["-C", ROOT, "rev-parse", "--git-dir"]))) {
    line("ok", "config.local.json ignored", "skipped: no .agent-kit/config.json in a git repository");
  } else if (ok(git(["-C", ROOT, "check-ignore", "-q", ".agent-kit/config.local.json"]))) {
    line("ok", "config.local.json ignored", ".agent-kit/config.local.json is gitignored");
  } else {
    line("warn", "config.local.json ignored", "add the line .agent-kit/config.local.json to .gitignore (if git already tracks it: git rm --cached .agent-kit/config.local.json)");
  }

  // ---------------------------------------------------------------- stack.md paths (report only): a backticked path or
  // glob in .agent-kit/stack.md that matches nothing
  // shortcut: a path is a backticked token with a / or * and no space; @packages, URLs and <placeholders> are skipped.
  const stack = `${ROOT}/.agent-kit/stack.md`;
  if (!isFile(stack)) {
    line("ok", "stack.md paths", "skipped: no .agent-kit/stack.md");
  } else {
    const toks = fs
      .readFileSync(stack, "utf8")
      .split("\n")
      .flatMap((l) => l.match(/`[^`]*`/g) ?? [])
      .map((t) => t.slice(1, -1))
      .filter((t) => /[/*]/.test(t));
    const cands = [...new Set(toks)].sort().filter((p) => !/ /.test(p) && !/^[@/~-]/.test(p) && !p.includes("://") && !/[<>{}$]/.test(p));
    // shortcut: Node's glob leaves dot files out of * (bash ran it with dotglob); name a dot folder explicitly to match it.
    const dead = cands.filter((p) => !(/[*?[]/.test(p) ? fs.globSync(p, { cwd: ROOT }).length > 0 : fs.existsSync(path.join(ROOT, p))));
    if (dead.length === 0) line("ok", "stack.md paths", `all ${cands.length} path(s) or glob(s) in .agent-kit/stack.md match files`);
    else line("warn", "stack.md paths", `.agent-kit/stack.md names ${dead.length} path(s) or glob(s) that match nothing: ${dead.join(", ")}; fix or delete them`);
  }

  // ---------------------------------------------------------------- postEdit entries (report only): they run after every
  // edit, inside a hook, so each checks only the edited file
  // shortcut: the sign is a run that never names AK_FILE (a build, a whole type check or test run); a slow per-file command passes.
  if (!isFile(CFG)) {
    line("ok", "postEdit entries", "skipped: no .agent-kit/config.json");
  } else {
    const slow: string[] = [];
    for (const e of items(at(rootCfg, "qualityGates", "postEdit"))) {
      const r = at(e, "run");
      if (truthy(r) && !(typeof r === "string" && /AK_(EDITED_)?FILE/.test(r))) slow.push(str(alt(at(e, "name"), "gate")));
    }
    if (slow.length === 0) line("ok", "postEdit entries", "none checks more than the edited file");
    else line("warn", "postEdit entries", `qualityGates.postEdit run(s) that never name $AK_EDITED_FILE check more than the edited file after every edit: ${slow.join(", ")}; make them per-file or move them to qualityGates.endOfTurn (ak-check-all --stop runs those in the background)`);
  }

  // ---------------------------------------------------------------- context imports (report only): CLAUDE.md imports the
  // project context, so every agent that loads CLAUDE.md sees it
  if (!isFile(CFG)) {
    line("ok", "context imports", "skipped: no .agent-kit/config.json");
  } else {
    const imp = ["@.agent-kit/product.md", "@.agent-kit/stack.md"];
    if (isFile(`${ROOT}/docs/constitution.md`)) imp.push("@docs/constitution.md");
    const mdLines = [`${ROOT}/CLAUDE.md`, `${ROOT}/.claude/CLAUDE.md`].flatMap((f) => (isFile(f) ? fs.readFileSync(f, "utf8").split(/\r?\n/) : []));
    const absent: string[] = [];
    for (const l of imp) if (!mdLines.includes(l)) absent.push(l);
    if (absent.length === 0) line("ok", "context imports", `CLAUDE.md imports ${imp.join(" ")}`);
    else line("warn", "context imports", `add these lines to CLAUDE.md, each on its own line, so every agent loads the project context (/ak-init does it): ${absent.join(" ")}`);
  }

  // ---------------------------------------------------------------- archive guard (ak-spec; report only): agents read
  // docs/archive/ only through ak-archive show
  if (isEnabled(`ak-spec@${MKT}`)) {
    const rule = "Read(/docs/archive/**)";
    const deny = alt(at(proj, "permissions", "deny"), []);
    if (Array.isArray(deny) && deny.includes(rule)) line("ok", "archive deny rule", `${rule} is denied in .claude/settings.json`);
    else line("warn", "archive deny rule", `add "${rule}" to permissions.deny in .claude/settings.json (/ak-init does it)`);
    if (isFile(`${ROOT}/docs/archive/.ignore`)) line("ok", "archive .ignore", "docs/archive/.ignore present");
    else line("warn", "archive .ignore", "create docs/archive/.ignore with the single line * (/ak-init does it)");
  } else {
    for (const ch of ["archive deny rule", "archive .ignore"]) line("ok", ch, "skipped: ak-spec not enabled");
  }

  // ---------------------------------------------------------------- hook switches (report only): invalid values, old
  // HOOK_* env entries, committed new ones and saved /config options; the fix for each is one complete fragment
  {
    const { env, where } = reportEnv(ROOT);
    const fileName = (layer: "local" | "main") => (layer === "local" ? (L.primary ? `${L.primary}/.agent-kit/config.local.json` : ".agent-kit/config.local.json") : ".agent-kit/config.json");
    const frag = (pairs: [string, string][]) => `"hooks": { ${pairs.map(([k, v]) => `"${k}": "${v}"`).join(", ")} }`;
    const sw: string[] = [];
    for (const g of L.invalid.filter((x) => x.key === "hooks"))
      sw.push(`hooks is ${JSON.stringify(g.value)} in ${rel(g.file).startsWith(".agent-kit/") ? rel(g.file) : g.file}: write it as an object, "hooks": { "<name>": "off" | "on" | "strict" }; until then the lower layer's switches apply`);
    for (const h of HOOKS) {
      const m = hookMode(h.key, L, env);
      for (const i of m.invalid) {
        const fix = h.key === "sensitiveFiles" ? 'use "on" or "strict"; to let agents read and edit secret files set "guardrails": { "allowSensitiveFiles": true }' : `use ${accepted(h.key)}`;
        if (i.layer === "env") sw.push(`${envName(h.key)}=${String(i.value)} in ${where[envName(h.key)] ?? "shell"} env is not ${accepted(h.key)}; it is ignored`);
        else sw.push(`hooks.${h.key} is ${JSON.stringify(i.value)} in ${fileName(i.layer)}: ${fix}; until then "${m.mode}" from ${m.source.layer === "main" ? ".agent-kit/config.json" : m.source.layer === "env" ? "env" : "the kit default"} applies`);
      }
      const e = envName(h.key);
      if (where[e] === ".claude/settings.json")
        sw.push(`${e}=${env[e]} in .claude/settings.json env sets this for everyone and is easy to miss: move it to "hooks": { "${h.key}": "${env[e]}" } in .agent-kit/config.json`);
    }
    // old env names: what to write, and which keys already have a new name set
    const isSet = (k: string) => ["env", "local", "main"].includes(hookMode(k, L, env).source.layer);
    const olds = [...new Set(OLD_SWITCHES.map((o) => o.old))].filter((o) => !HOOKS.some((h) => envName(h.key) === o) && env[o]);
    for (const o of olds) {
      const v = env[o] as string;
      const w = switchWrites(o.toLowerCase(), v);
      // a value equal to the kit default changes nothing: left out of the advice
      const pairs: [string, string][] = ("writes" in w ? w.writes : []).filter(([k, x]) => HOOKS.find((h) => h.key === k)?.def !== x || isSet(k));
      const left = pairs.filter(([k]) => !isSet(k));
      const ignored = pairs.filter(([k]) => isSet(k)).map(([k]) => `hooks.${k}`);
      if (!left.length && ignored.length) sw.push(`${o} in ${where[o] ?? "shell"} env is ignored because ${ignored.join(" and ")} ${ignored.length > 1 ? "are" : "is"} also set; remove ${o}`);
      else
        sw.push(
          `${o}=${v} in ${where[o] ?? "shell"} env is an old name${ignored.length ? ` (ignored for ${ignored.join(", ")}, which ${ignored.length > 1 ? "are" : "is"} also set)` : ""}: write ${frag(left.length ? left : pairs)} in .agent-kit/config.json (team) or config.local.json (you), and remove the env line; it works until the next release`,
        );
    }
    for (const s of savedOptions()) {
      const w = switchWrites(s.id, String(s.value));
      for (const [k, v] of "writes" in w ? w.writes : [])
        sw.push(`the /config option ${s.id}=${s.value} (${s.plugin}) is still read until the next release: run ak-switch ${k} ${v} to keep it for this project, or put ${envName(k)}=${v} in ~/.claude/settings.json env for every project`);
    }
    for (const l of sw) line("warn", "hook switches", l);
    if (!sw.length) line("ok", "hook switches", "every hook switch is set in .agent-kit/ or by the kit default");

    // old config names, per file; a group of the wrong type; AK_FILE in a postEdit run; dropped keys
    const on: string[] = [];
    for (const o of L.old)
      on.push(o.ignored ? `${rel(o.file)}: ${o.old} is ignored because ${o.now} is also set; remove ${o.old}` : `${rel(o.file)}: ${o.old} is now ${o.now}; the old name works until the next release`);
    for (const g of L.invalid.filter((x) => x.key !== "hooks"))
      on.push(`${rel(g.file)}: ${g.key} is ${JSON.stringify(g.value)}, not an object; it is ignored and the lower layer's ${g.key} applies`);
    for (const e of items(at(L.config, "qualityGates", "postEdit"))) {
      const r = at(e, "run");
      if (typeof r === "string" && /\$(AK_FILE|\{AK_FILE\})(?![A-Za-z0-9_])/.test(r))
        on.push(`qualityGates.postEdit "${str(alt(at(e, "name"), "gate"))}" reads AK_FILE: use AK_EDITED_FILE; AK_FILE is set until the next release`);
    }
    for (const [v, f] of [[L.main, L.mainFile], [L.local, L.localFile]] as const)
      for (const d of DROPPED) if (f && at(v, ...d.split(".")) !== undefined) on.push(`${rel(f)}: ${d} is no longer read (it never had an effect); remove it`);
    for (const l of on) line("warn", "old config names", l);
    if (!on.length) line("ok", "old config names", "none");
  }

  // ---------------------------------------------------------------- Orca: on when some team resolves useOrca true, in
  // ak-resolve-team's order (team level local, then project, over top level local, then project; each useOrca, then
  // the old iUseOrca); teams.useOrca false in the local file vetoes every team
  const pc = (L.main ?? {}) as Obj;
  const lc = (L.local ?? {}) as Obj;
  const pick = (a: unknown, b: unknown): unknown => (a === null || a === undefined ? b : a);
  const teamsOf = (cfg: unknown): Obj => Object.fromEntries(Object.entries(isObj(at(cfg, "teams")) ? (at(cfg, "teams") as Obj) : {}).filter(([k]) => k !== "useOrca"));
  // each new name, then its old one (read until the next release)
  const torca = (cfg: unknown, w: string): unknown => (isObj(teamsOf(cfg)[w]) ? pick((teamsOf(cfg)[w] as Obj).useOrca, (teamsOf(cfg)[w] as Obj).iUseOrca) : null); // then the old name
  const topOrca = (cfg: unknown): unknown => pick(at(cfg, "teams", "useOrca"), at(cfg, "iUseOrca")); // then the old name
  let orcaOn = false;
  if (topOrca(lc) !== false) {
    const top = pick(topOrca(lc), topOrca(pc));
    orcaOn = top === true || Object.keys({ ...teamsOf(lc), ...teamsOf(pc) }).some((w) => pick(torca(lc, w), pick(torca(pc, w), top)) === true);
  }
  if (orcaOn) {
    // Never bare `orca`: on Linux that name is the GNOME screen reader (SPEC 5.5).
    const orca = process.env.ORCA_CLI_COMMAND || "orca-ide";
    const v = runT(15, orca, ["--version"]);
    if (ok(v)) line("ok", "Orca reachable", trimNl(v.stdout));
    else line("missing", "Orca reachable", "start Orca, or set ORCA_CLI_COMMAND (default orca-ide)");
  } else {
    line("ok", "Orca reachable", "skipped: teams.useOrca is not true");
  }
  return missing;
}

// closest(word, list): the known key within edit distance 3 (and under half the word's length), else "".
function closest(word: string, list: string[]): string {
  const lev = (a: string, b: string): number => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  let best = 99;
  let hit = "";
  for (const k of list) {
    const x = lev(word.toLowerCase(), k.toLowerCase());
    if (x < best) [best, hit] = [x, k];
  }
  return best <= 3 && best * 2 < word.length ? hit : "";
}

process.exitCode = main();
if (asJson) process.stdout.write(`${JSON.stringify(out)}\n`);

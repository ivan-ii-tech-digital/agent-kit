// Shared setup for the ak-doctor suites: a throwaway profile (CLAUDE_CONFIG_DIR, not ~/.claude) and project, the
// doctor run by bash with stdout and stderr merged (as `2>&1`), and the stub CLIs more than one suite uses. A suite
// runs its steps top to bottom as the old bash script did; each assertion captures what it checks at that point and
// reports it as its own test().
import { spawnSync } from "node:child_process";
import { accessSync, closeSync, constants, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { delimiter, join } from "node:path";
import { fakeBin } from "../../scripts/lib/fakes.ts";
import { git, gitEnv, gitPath, kitRoot, tempDir } from "../../scripts/lib/harness.ts";

export const KIT = kitRoot();
export const DOCTOR = join(KIT, "plugins", "ak-discipline", "bin", "ak-doctor");
/** The PATH (on macOS with git ahead of the xcrun shim) without the plugin bin folders the host has installed: a
 * host ak-branch-guard or other kit bin would add doctor lines CI never sees. A suite adds the bins it means to test. */
export const PATH0 = gitPath().split(delimiter).filter((p) => !p.includes("/plugins/")).join(delimiter);
export const AKG = join(KIT, "plugins", "ak-git", "bin");

/** The first executable `name` on the PATH (`type -P`). */
export function which(name: string, path = PATH0): string | undefined {
  for (const d of path.split(delimiter).filter(Boolean)) {
    const p = join(d, name);
    try {
      if (statSync(p).isFile()) { accessSync(p, constants.X_OK); return p; }
    } catch { /* not here */ }
  }
  return undefined;
}
export const BASH = which("bash") ?? "bash";

export const rd = (p: string): string => readFileSync(p, "utf8");
export const w = (p: string, s: string): void => writeFileSync(p, s);
export const json = (p: string, v: unknown): void => writeFileSync(p, JSON.stringify(v) + "\n");
export const md = (...p: string[]): string => { const d = join(...p); mkdirSync(d, { recursive: true }); return d; };
export const rm = (...ps: string[]): void => { for (const p of ps) rmSync(p, { recursive: true, force: true }); };
/** JSON.parse that answers undefined on invalid text (jq -e failing). */
export const parse = (s: string): any => { try { return JSON.parse(s); } catch { return undefined; } };
/** A PATH with these folders first. */
export const pre = (...dirs: string[]): string => dirs.join(delimiter);
/** A `#!/bin/sh` file: only for fakes that run where node is not on PATH. */
export function shBin(dir: string, name: string, body: string): string {
  md(dir);
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${body}`, { mode: 0o755 });
  return p;
}

export type Env = Record<string, string | undefined>;

export class Doc {
  readonly tmp = tempDir("ak-doctor");
  readonly cfg = join(this.tmp, "profile-work");
  readonly proj = join(this.tmp, "proj");
  readonly kitp = join(this.tmp, "kitplugin");
  readonly home = join(this.tmp, "home");
  out = "";
  rc = 0;

  constructor() {
    md(this.home, ".claude"); md(this.cfg, "plugins"); md(this.cfg, "skills", "archify");
    md(this.proj, ".agent-kit"); md(this.proj, ".claude", "skills", "foo"); md(this.kitp, "skills", "foo");
    git(this.tmp, "init", "-q", this.proj);
    w(this.p(".agent-kit/config.json"), "{}\n");
    json(join(this.cfg, "plugins", "installed_plugins.json"), { plugins: {
      "ak-core@agent-kit": [{ scope: "user", installPath: this.kitp }],
      "ak-git@agent-kit": [{ scope: "project", projectPath: this.proj, installPath: this.kitp }] } });
    w(join(this.cfg, "settings.json"), "{}\n");
    // The install-line cases expect the Linux wording on every OS: linux/uname says Linux. A sh file: one case runs
    // the doctor with no node on PATH.
    shBin(this.at("linux"), "uname", `[ "$1" = -s ] && { echo Linux; exit 0; }\nexec '${which("uname") ?? "/usr/bin/uname"}' "$@"\n`);
  }

  /** A path under the temp dir. */
  at(...p: string[]): string { return join(this.tmp, ...p); }
  /** A path in the project. */
  p(rel: string): string { return join(this.proj, rel); }

  /** cmd args in cwd: stdout and stderr on one descriptor, trailing newlines dropped (as `$(… 2>&1)`); sets rc. */
  exec(cwd: string, cmd: string, args: string[], env: Env): string {
    const file = this.at("run.out");
    const fd = openSync(file, "w");
    let r;
    try { r = spawnSync(cmd, args, { cwd, env, stdio: ["ignore", fd, fd] }); } finally { closeSync(fd); }
    this.rc = r.error ? 127 : r.status ?? 128;
    return rd(file).replace(/\n+$/, "");
  }

  /** The env of the old suite's `env -u CLAUDE_PLUGIN_ROOT HOME=… CLAUDE_CONFIG_DIR=…` on PATH0, plus extra (undefined unsets). */
  env(extra: Env = {}): Env {
    return { ...gitEnv(), PATH: PATH0, CLAUDE_PLUGIN_ROOT: undefined, HOME: this.home, CLAUDE_CONFIG_DIR: this.cfg, ...extra };
  }

  /** `bash ak-doctor args` in the project (or cwd). */
  run(args: string[] = [], extra: Env = {}, cwd = this.proj): string {
    return this.exec(cwd, BASH, [DOCTOR, ...args], this.env(extra));
  }

  /** has <label> <fixed-string>: the current output holds the string. */
  has(label: string, s: string): void {
    const o = this.out;
    test(label, () => assert.ok(o.includes(s), `no ${s} in:\n${o}`));
  }
}

/** An inline check: the condition as it stood when the step ran. */
export function check(label: string, cond: boolean, detail = ""): void {
  test(label, () => assert.ok(cond, detail || label));
}

/** gh stub: `gh api repos/acme/widget …` prints $AK_SQ; exit 0 only when AK_SQ is set (else a failing gh). */
export function ghStub(dir: string): string {
  fakeBin(dir, "gh", `const a = process.argv.slice(2), sq = process.env.AK_SQ || "";
if (a[1] === "repos/acme/widget" && sq) console.log(sq);
process.exitCode = sq ? 0 : 1;`);
  return dir;
}

/** glab stub: AK_GLAB_AUTH is `auth`'s exit code, AK_GLAB_PROJECT the project JSON of `api` (empty: the read fails). */
export function glabStub(dir: string): string {
  fakeBin(dir, "glab", `const a = process.argv.slice(2), e = process.env;
if (a[0] === "--version") console.log("glab 1.133.0 (stub)");
else if (a[0] === "auth") process.exitCode = Number(e.AK_GLAB_AUTH || 0);
else if (a[0] === "api") {
  if (e.AK_GLAB_PROJECT) console.log(e.AK_GLAB_PROJECT);
  else { console.error("404 Not Found"); process.exitCode = 1; }
} else process.exitCode = 1;`);
  return dir;
}

/** A GitHub marketplace `agent-kit` cloned at a folder with no .git (offline) with ak-core 0.10.0; returns its folder.
 * Not a directory marketplace: its plugins load in place, so no installed version is ever behind (directory()). */
export function marketplace(d: Doc): string {
  const mk = d.at("mkt-dir");
  md(mk, ".claude-plugin"); md(mk, "plugins", "ak-core", ".claude-plugin");
  json(join(mk, ".claude-plugin", "marketplace.json"), { plugins: [{ name: "ak-core", source: "./plugins/ak-core" }] });
  json(join(mk, "plugins", "ak-core", ".claude-plugin", "plugin.json"), { name: "ak-core", version: "0.10.0" });
  json(join(d.cfg, "plugins", "known_marketplaces.json"), { "agent-kit": { source: { source: "github", repo: "x/agent-kit" }, installLocation: mk } });
  return mk;
}

/** The kit checkout itself as a directory marketplace `agent-kit` (machine A). */
export function directory(d: Doc): void {
  json(join(d.cfg, "plugins", "known_marketplaces.json"), { "agent-kit": { source: { source: "directory", path: KIT }, installLocation: KIT } });
}

/** One user-scope ak-core row. */
export function installed(d: Doc, version: string, installPath: string): void {
  json(join(d.cfg, "plugins", "installed_plugins.json"), { plugins: { "ak-core@agent-kit": [{ scope: "user", version, installPath }] } });
}

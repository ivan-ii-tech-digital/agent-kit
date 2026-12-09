// ak-guard hook check config-protection (hooks/main.mjs PreToolUse config-protection)
// event: PreToolUse matcher: Edit|Write|NotebookEdit|Bash decisions: ask|pass fails: open
// writes: none network: none switch: hooks.protectedConfigs
// Always (only godMode skips it): asks when an edit of the kit config turns godMode or allowSensitiveFiles on, lowers a hooks.* switch, hides the project's config or nests too deep, when a shell command writes, removes, renames or restores the kit config or runs ak-switch to lower a switch, when a settings edit lowers a kit HOOK_* entry, and when a shell command writes a settings file naming its env block or a kit switch, or holding a kit HOOK_*; hooks.protectedConfigs: asks before editing a protectedConfigs file; strict: any letter case, dangling symlinks, Bash writes, guard config and HOOK_*, hook/plugin-off loosens.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  abspath,
  ask,
  at,
  effective,
  git,
  globRe,
  homeDir,
  HOOKS,
  hookMode,
  isObj,
  KIT_ENV,
  loadConfig,
  type Loaded,
  normpath,
  OLD_KEYS,
  rank,
  shellPwd,
  switchWrites,
  text,
  truthy,
  type Payload,
  type Result,
} from "../lib.ts";
import { cmdName, gitArgs, isDir, isGit, paths, read, realpath, type Run, scratch, TMP } from "../shell.ts";

const WHY = "Only the user turns agent-kit guards off or loosens them; confirm this change is theirs.";
// KIT: the asks hooks.protectedConfigs does not turn off (main.ts gives them their own suffix).
export const KIT = "[kit-config]";
const KIT_FILE = /(^|\/)\.agent-kit\/config(\.local)?\.json$/;
// The raw-text prefilter of the always-on Bash part: never narrower than what the parsed command can name.
const PREFILTER = /\.agent-kit|config(\.local)?\.json|settings(\.local)?\.json|godMode|allowSensitiveFiles|ak-switch/;

// `$(cat f)`: the file's text with trailing newlines cut; "" when it is no regular file.
function cat(f: string): string {
  try {
    return fs.statSync(f).isFile() ? fs.readFileSync(f, "utf8").replace(/\n+$/, "") : "";
  } catch {
    return "";
  }
}

// The file as it will be after this Edit or Write (jq's split/join over the current text); "" where jq errored.
function afterEdit(p: Payload, cur: string): string {
  const ti = p.tool_input;
  if (p.tool_name === "Write") return text(truthy(at(ti, "content")) ? at(ti, "content") : "");
  const o = truthy(at(ti, "old_string")) ? at(ti, "old_string") : "";
  const n = truthy(at(ti, "new_string")) ? at(ti, "new_string") : "";
  if (o === "") return cur;
  if (typeof o !== "string" || typeof n !== "string") return "";
  const parts = cur.split(o);
  if (parts.length < 2) return cur;
  return truthy(at(ti, "replace_all")) ? parts.join(n) : parts[0] + n + parts.slice(1).join(o);
}

// Any HOOK_* entry, "disableAllHooks": true or an agent-kit plugin set false (regex, so JSONC still works).
function switches(s: string): string {
  const re = /"(HOOK_[A-Z0-9_]+)"\s*:\s*"([^"]*)"|"(disableAllHooks)"\s*:\s*(true)|"([^"]+@agent-kit)"\s*:\s*(false)/g;
  const all = [...s.matchAll(re)].map((m) => m.slice(1).filter((g) => g !== undefined).join("="));
  return JSON.stringify([...new Set(all)].sort());
}

// raw(f): a file's text, undefined when it is no readable regular file.
function raw(f: string | undefined): string | undefined {
  if (!f) return undefined;
  try {
    return fs.statSync(f).isFile() ? fs.readFileSync(f, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

// lowered(before, after): the hooks.* switches whose mode drops (the file chain only: no env, no godMode).
const lowered = (before: Loaded, after: Loaded): string[] =>
  HOOKS.filter((h) => rank(hookMode(h.key, after, {}).mode) < rank(hookMode(h.key, before, {}).mode)).map((h) => `hooks.${h.key}`);

// kitEdit(p, f): the before and after effective config of an edit of the kit config file f, as the loader reads it from
// f's folder (the worktree fallback included); shadow: f is not read today and would hide a project file that is.
function kitEdit(p: Payload, file: string): { before: Loaded; after: Loaded; shadow: boolean; deep: boolean } {
  // one form for both sides: the loader's paths are resolved, the tool's as given (a .. segment)
  const f = normpath(path.resolve(file));
  const same = (g: string | undefined): boolean => g !== undefined && normpath(g) === f;
  const x = f.slice(0, f.lastIndexOf("/.agent-kit/"));
  const isMain = f.endsWith("/config.json");
  const L0 = loadConfig(x);
  const mt = raw(L0.mainFile);
  const lt = raw(L0.localFile);
  const localPath = L0.localFile ?? (L0.dir ? path.join(L0.dir, ".agent-kit", "config.local.json") : undefined);
  const afterText = afterEdit(p, raw(f) ?? "");
  const before = effective(mt, lt, L0.dir);
  let after: Loaded;
  let shadow = false;
  if (same(L0.mainFile)) after = effective(afterText, lt, L0.dir);
  else if (same(localPath)) after = effective(mt, afterText, L0.dir);
  else {
    after = isMain ? effective(afterText, raw(`${x}/.agent-kit/config.local.json`), x) : effective(raw(`${x}/.agent-kit/config.json`), afterText, x);
    shadow = mt !== undefined || lt !== undefined;
  }
  const deep = effective(afterText, undefined, x).broken.some((b) => b.reason === "deep");
  return { before, after, shadow, deep };
}

// guardLeaves(cfg): the guard values a strict edit must not lose, as [path with array indexes as "*", scalar] keys:
// git.branches, guardrails and qualityGates of the effective config, old names left out (they are read under the new
// ones), the loosening lists (judged by what they gain) and allowSensitiveFiles (always asked) left out.
function guardLeaves(cfg: Record<string, unknown>): Set<string> {
  const c = structuredClone(cfg);
  for (const [old] of OLD_KEYS) {
    const ks = old.split(".");
    const parent = at(c, ...ks.slice(0, -1));
    if (isObj(parent)) delete parent[ks[ks.length - 1]];
  }
  const skip = new Set(["qualityGates.skipChecksWhenOnly", "guardrails.devServers.ignoredListeners", "guardrails.allowSensitiveFiles"]);
  const out = new Set<string>();
  const walk = (v: unknown, path: string[]) => {
    if (skip.has(path.filter((k) => k !== "*").join("."))) return;
    if (v === null || v === undefined) return;
    if (typeof v !== "object") out.add(JSON.stringify([path, v]));
    else if (Array.isArray(v)) v.forEach((x) => walk(x, [...path, "*"]));
    else for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
  };
  for (const k of ["git", "guardrails", "qualityGates"]) walk(c[k], [k]);
  return out;
}

// loosened(before, after): what a strict edit of the kit config loosens; "" when nothing.
function loosened(before: Loaded, after: Loaded): string {
  const was = guardLeaves(before.config);
  const now = guardLeaves(after.config);
  if ([...was].some((x) => !now.has(x))) return "removes or changes guard config (git.branches, guardrails, qualityGates)";
  for (const k of ["qualityGates.skipChecksWhenOnly", "guardrails.devServers.ignoredListeners"]) {
    const list = (l: Loaded) => (Array.isArray(at(l.config, ...k.split("."))) ? (at(l.config, ...k.split(".")) as unknown[]).map((v) => JSON.stringify(v)) : []);
    const w = new Set(list(before));
    if (list(after).some((v) => !w.has(v))) return `adds to ${k}`;
  }
  if (at(before.config, "release", "requirePassingChecks") !== false && at(after.config, "release", "requirePassingChecks") === false)
    return "turns release.requirePassingChecks off";
  return "";
}

// envSwitches(text): the kit HOOK_* entries a settings file's text sets (regex, so JSONC still works).
function envSwitches(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/"(HOOK_[A-Z0-9_]+)"\s*:\s*"([^"]*)"/g)) if (KIT_ENV.includes(m[1])) out[m[1]] = m[2];
  return out;
}

// belowRoot(f, root): normpath file f relative to the project root, else f unchanged.
export function belowRoot(f: string, root: string): string {
  const r = normpath(root);
  return f.startsWith(`${r}/`) ? f.slice(r.length + 1) : f;
}

// alwaysOn(p, tool, start, cfgN, L): the asks that run at every hooks.protectedConfigs value (L: start's config).
function alwaysOn(p: Payload, tool: string, start: string, cfgN: string, L0: Loaded): Result | undefined {
  const GOD = (f: string) => `${KIT} This turns on godMode in \`${f}\`: every agent-kit guard and gate stops checking. ${WHY}`;
  if (tool === "Bash") {
    const command = text(at(p.tool_input, "command"));
    if (!PREFILTER.test(command)) return;
    const runs = read(command, start).runs;
    // ak-switch lowering a switch (worked out here: the bin is never run)
    for (const r of runs) {
      const k = r.w.findIndex((y) => /^ak-switch(\.ts)?$/.test(y.v.slice(y.v.lastIndexOf("/") + 1)));
      if (k < 0) continue;
      const [name, value] = r.w.slice(k + 1).filter((y) => !y.v.startsWith("-")).map((y) => y.v);
      if (!name || !value) continue;
      const w = switchWrites(name, value);
      if (!("writes" in w)) continue;
      // a folder the reader cannot resolve (cd "$X", cd -, pushd): its config is unknown, so only a key's highest value
      // (which lowers nothing) passes
      if (r.dir === undefined) {
        const low = w.writes.find(([key, v]) => rank(v) < Math.max(...(HOOKS.find((h) => h.key === key)?.values ?? []).map(rank)));
        if (low) return ask(`${KIT} \`ak-switch ${name} ${value}\` runs in a folder this check cannot resolve, so it may lower hooks.${low[0]} there. ${WHY}`);
        continue;
      }
      // judged like an Edit of the file it writes: the chain of the folder it runs in, without env (decision 41)
      const L = r.dir === start ? L0 : loadConfig(r.dir);
      for (const [key, v] of w.writes) {
        const now = hookMode(key, L, {}).mode;
        if (rank(v) < rank(now)) return ask(`${KIT} \`ak-switch ${name} ${value}\` lowers hooks.${key} from "${now}" to "${v}". ${WHY}`);
      }
    }
    // A write into a temp dir (an agent's throwaway test project) passes, unless the command makes a symlink; git
    // runs only for a command that writes the kit config.
    let own: string | undefined;
    const throwaway = (f: string): boolean => {
      if (runs.some((r) => cmdName(r) === "ln")) return false;
      if (own === undefined) {
        const top = git(["-C", start, "rev-parse", "--show-toplevel"]);
        own = top.status === 0 ? top.stdout.replace(/\n+$/, "") : start;
      }
      return scratch(f, own);
    };
    const kitWord = (v: string) => KIT_FILE.test(v) || /(^|\/)\.agent-kit\/?$/.test(v) || /(^|\/)\.agent-kit\/[^/]*[*?[]/.test(v);
    for (const [k, f] of paths(runs, isDir)) {
      if (k === "w" && KIT_FILE.test(f) && !throwaway(f)) return ask(/godMode/.test(command) ? GOD(f) : `${KIT} A shell command writes \`${f}\`, the agent-kit config. ${WHY}`);
    }
    // A settings file: what a shell write leaves cannot be judged, so it asks when the command names the env block or a
    // kit switch, or the file holds a kit HOOK_* entry the write could lower (decision 37, as the Edit below).
    const names = /\benv\b/.test(command) || KIT_ENV.some((n) => command.includes(n));
    for (const [k, f] of paths(runs, isDir)) {
      if (k !== "w") continue;
      const a = normpath(abspath(f, start));
      if (!/\/\.claude\/settings(\.local)?\.json$/.test(a) && a !== `${cfgN}/settings.json` && a !== `${cfgN}/settings.local.json`) continue;
      if (throwaway(f) || !(names || Object.keys(envSwitches(raw(a) ?? "")).length)) continue;
      return ask(`${KIT} A shell command writes \`${f}\`, whose env block can set kit switches; the write can lower one. ${WHY}`);
    }
    for (const r of runs) {
      const name = cmdName(r);
      const words = r.w.map((y) => y.v);
      if (/^(rm|unlink|mv|cp|ln|truncate|shred)$/.test(name) && words.some(kitWord))
        return ask(`${KIT} A shell command removes, renames or replaces the agent-kit config (\`${words.find(kitWord)}\`). ${WHY}`);
      const gi = r.w.findIndex((y) => isGit(y.v));
      if (gi < 0) continue;
      const g = gitArgs(r.w, gi, r.dir ?? start, (x, from) => abspath(x, from));
      if (/^(checkout|restore|rm|mv|reset|stash|apply|clean)$/.test(g.sub) && words.slice(g.i + 1).some(kitWord))
        return ask(`${KIT} \`git ${g.sub}\` names the agent-kit config (\`${words.slice(g.i + 1).find(kitWord)}\`): it can rewrite it. ${WHY}`);
    }
    return;
  }
  const fp = at(p.tool_input, "file_path");
  const f = normpath(text(truthy(fp) ? fp : at(p.tool_input, "notebook_path")));
  if (!f) return;
  if (KIT_FILE.test(f) && f.includes("/")) {
    const { before, after, shadow, deep } = kitEdit(p, f);
    if (at(before.config, "godMode") !== true && at(after.config, "godMode") === true) return ask(GOD(f));
    if (at(before.config, "guardrails", "allowSensitiveFiles") !== true && at(after.config, "guardrails", "allowSensitiveFiles") === true)
      return ask(`${KIT} This sets guardrails.allowSensitiveFiles in \`${f}\`: agents may then read and edit secret files (.env*). ${WHY}`);
    const low = lowered(before, after);
    if (low.length) return ask(`${KIT} This edit of \`${f}\` lowers ${low.join(", ")}. ${WHY}`);
    if (shadow) return ask(`${KIT} \`${f}\` would become the kit config here and hide the one read now. ${WHY}`);
    if (deep) return ask(`${KIT} \`${f}\` would nest deeper than the kit reads (64 levels): the file would be ignored. ${WHY}`);
    return;
  }
  // settings files: a kit HOOK_* entry added, removed or changed so a switch drops
  if (/\/\.claude\/settings(\.local)?\.json$/.test(f) || f === `${cfgN}/settings.json` || f === `${cfgN}/settings.local.json`) {
    const before = raw(f) ?? "";
    const after = afterEdit(p, before);
    // judged on the config of the project that owns the file (the user settings: the session's): an env value ranks
    // above it, an old HOOK_* name below it
    const owner = f.startsWith(`${cfgN}/`) ? undefined : f.slice(0, f.lastIndexOf("/.claude/"));
    const kit = owner === undefined || owner === normpath(start) ? L0 : loadConfig(owner);
    const eb = envSwitches(before);
    const ea = envSwitches(after);
    const low = HOOKS.filter((h) => rank(hookMode(h.key, kit, ea).mode) < rank(hookMode(h.key, kit, eb).mode)).map((h) => `hooks.${h.key}`);
    if (low.length) return ask(`${KIT} This edit changes kit switches (hook switches in the env block of \`${f}\`) and lowers ${low.join(", ")}. ${WHY}`);
  }
}

export default function configProtection(p: Payload): Result | undefined {
  const tool = text(p.tool_name);
  const cwd = text(p.cwd);
  const start = cwd || shellPwd();
  const cfgN = normpath(process.env.CLAUDE_CONFIG_DIR || `${homeDir()}/.claude`).replace(/\/$/, "");
  // one read of the config where the call runs, for every check below
  const L = loadConfig(start);
  const always = alwaysOn(p, tool, start, cfgN, L);
  if (always) return always;
  const mode = hookMode("protectedConfigs", L).mode;
  if (mode === "off") return;
  const strict = mode === "strict";
  if (tool === "Bash" && !strict) return;

  // Files that hold the kit's own off switches and guard config; the agent must not change them unseen.
  const guardFile = (f: string): boolean =>
    /\/\.claude\/settings(\.local)?\.json$|\/\.agent-kit\/config(\.local)?\.json$/.test(f) ||
    f === `${cfgN}/settings.json` ||
    f === `${cfgN}/settings.local.json`;

  const pc = at(L.config, "guardrails", "protectedConfigs");
  const globs = (Array.isArray(pc) ? pc : isObj(pc) ? Object.values(pc) : [])
    .filter(truthy)
    .flatMap((g) => text(g).split("\n"))
    .filter((g) => g !== "");
  const root = L.dir ?? "";

  // protectedConfig(f): ask when an existing file matches a protectedConfigs glob. Globs without a
  // slash match the basename; globs with one match the path below the project root. Strict also asks
  // for a dangling symlink (a write creates its target) and ignores letter case (macOS
  // file systems do: `.ESLINTRC.json` is `.eslintrc.json` there).
  const protectedConfig = (f: string): Result | undefined => {
    if (!globs.length) return;
    let exists = fs.existsSync(f);
    if (!exists && strict) {
      try {
        exists = fs.lstatSync(f).isSymbolicLink();
      } catch {
        // missing
      }
    }
    if (!exists) return;
    const base = f.slice(f.lastIndexOf("/") + 1);
    const rel = belowRoot(f, root);
    for (const glob of globs) {
      if (globRe(glob, strict).test(glob.includes("/") ? rel : base)) {
        return ask(
          `[config-protection] Editing quality-gate config \`${base}\` (protected by \`${glob}\`). If a check is failing, fix the source code — do not loosen the gate. Confirm this config change is genuinely intended.`,
        );
      }
    }
  };

  if (tool === "Bash") {
    const runs: Run[] = read(text(at(p.tool_input, "command")), start).runs;
    const links = runs.filter((r) => cmdName(r) === "ln");
    // /dev/null takes output and keeps nothing: no write.
    const written = paths(runs, isDir).filter(([k, f]) => k === "w" && f !== "/dev/null");
    if (!written.length) return;
    // A write into a temp dir (an agent's throwaway test project) passes, unless the command makes a
    // symlink, which can lead from there anywhere. git runs only for a command that writes.
    const top = git(["-C", start, "rev-parse", "--show-toplevel"]);
    const own = top.status === 0 ? top.stdout.replace(/\n+$/, "") : start;
    // A command that links into the project and writes anywhere may write a guard file through the link.
    const o = realpath(own) ?? "";
    for (const r of links) {
      for (const y of r.w.slice(r.w.findIndex((x) => /(^|\/)ln$/.test(x.v)) + 1)) {
        if (y.v.startsWith("-") || y.v.startsWith(TMP)) continue;
        // an operand it cannot resolve asks as "an unresolved path" (not as the project root it would read as)
        const f = y.x ? "" : (realpath(abspath(y.v.startsWith("/") || r.dir === undefined ? y.v : `${r.dir}/${y.v}`, start)) ?? "");
        if (f && f !== o && !f.startsWith(`${o}/`)) continue;
        return ask(
          `[config-protection] A shell command makes a link to \`${f || "an unresolved path"}\` in this project and writes a file; through the link the write can reach agent-kit hook switches or guard config. ${WHY}`,
        );
      }
    }
    for (let [, path] of written) {
      if (!links.length && scratch(path, own)) continue;
      path = abspath(path, start);
      if (guardFile(path)) return ask(`[config-protection] A shell command writes \`${path}\`, which holds agent-kit hook switches or guard config. ${WHY}`);
      const r = protectedConfig(path);
      if (r) return r;
    }
    return;
  }

  const fp = at(p.tool_input, "file_path");
  let filePath = text(truthy(fp) ? fp : at(p.tool_input, "notebook_path"));
  if (!filePath) return;
  filePath = normpath(filePath);

  if (strict && guardFile(filePath)) {
    if (filePath.includes("/.claude/") || filePath.startsWith(`${cfgN}/`)) {
      const before = cat(filePath);
      const after = afterEdit(p, before).replace(/\n+$/, "");
      if (switches(before) !== switches(after)) {
        return ask(
          `[config-protection] This edit changes agent-kit hook switches (a kit switch in the env block, disableAllHooks or an agent-kit plugin in enabledPlugins) in \`${filePath}\`. ${WHY}`,
        );
      }
    } else if (filePath.includes("/")) {
      const { before, after } = kitEdit(p, filePath);
      const what = loosened(before, after);
      if (what) return ask(`[config-protection] This edit ${what} in \`${filePath}\`. ${WHY}`);
    }
  }

  return protectedConfig(filePath);
}

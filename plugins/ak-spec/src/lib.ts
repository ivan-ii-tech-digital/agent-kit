// Shared by every agent-kit hook bundle (identical copy per plugin, CI-checked against scripts/lib.canonical.ts):
// the hooks' and bins' shared library (it replaced the bash hooks/_lib.sh; the ak_* names below are that file's, at
// commit 9ca89c7). Node standard library only. A check reads the parsed stdin payload and
// returns its result (stdout text, exit code, stderr) or undefined for a silent pass; runHooks() routes, runs and
// combines them. Values read "as jq -r into $(...)" go through text(): null/false are empty, trailing newlines cut.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export type Payload = Record<string, unknown>;
export interface Result {
  out?: string; // stdout, written as is
  code?: number; // exit code (0 when absent; 2 blocks with err as the reason)
  err?: string; // stderr
}
export type Check = (payload: Payload) => Result | undefined;
export interface CheckEntry {
  events: string[]; // the events hooks.json registers it for, in hooks.json order
  run: Check;
  closed?: boolean; // fails closed: a throw denies the call instead of passing it (ak-guard's two fail-closed hooks)
  gate?: boolean; // denies, asks or blocks: skipped while the kit config sets "godMode": true
}

// ---------------------------------------------------------------- JSON values, as jq reads them

// at(v, ...keys): the value at a path; undefined where jq gives null or errors (a key of a non-object).
// shortcut: jq's error vs null distinction is folded into undefined; check types where a hook's outcome differs.
export function at(v: unknown, ...keys: (string | number)[]): unknown {
  for (const k of keys) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<string | number, unknown>)[k];
  }
  return v;
}

// text(v): `$(jq -r '(.x) // empty')` — null, false and absent are empty; other non-strings print as compact
// JSON; trailing newlines are cut as command substitution cuts them.
export function text(v: unknown): string {
  if (v === undefined || v === null || v === false) return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.replace(/\n+$/, "");
}

// items(v): jq's `.[]?` — an array's items or an object's values; nothing for anything else.
export const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : v !== null && typeof v === "object" ? Object.values(v) : []);

// truthy(v): jq truthiness (only null and false are false).
export function truthy(v: unknown): boolean {
  return v !== undefined && v !== null && v !== false;
}

// jq writes DEL as \u007f; JSON.stringify leaves it raw.
const jqEscape = (s: string): string => s.replace(/\x7f/g, "\\u007f");
// pretty(o): `jq` output (2-space indent, trailing newline); compact(o): `jq -c` output.
export const pretty = (o: unknown): string => jqEscape(JSON.stringify(o, null, 2)) + "\n";
export const compact = (o: unknown): string => jqEscape(JSON.stringify(o)) + "\n";

// ---------------------------------------------------------------- decisions

const decision = (d: "ask" | "deny", reason: string): Result => ({
  out: pretty({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: d, permissionDecisionReason: reason } }),
});
// ask/deny(reason): the PreToolUse decision, as the bash ask()/deny() printed it. AK_UNATTENDED=on (a run nobody
// watches, where a question stalls it): an ask denies, with the same reason and what to do instead.
export const ask = (reason: string): Result =>
  process.env.AK_UNATTENDED === "on"
    ? decision("deny", `${reason}\nUnattended run (AK_UNATTENDED=on): nobody can answer this. Use the safer form this names, or stop and report.`)
    : decision("ask", reason);
export const deny = (reason: string): Result => decision("deny", reason);
// context(event, text): additionalContext for the model.
export const context = (event: string, ctx: string): Result => ({
  out: pretty({ hookSpecificOutput: { hookEventName: event, additionalContext: ctx } }),
});

// ---------------------------------------------------------------- environment

// tmpDir(): ${TMPDIR:-/tmp}.
export const tmpDir = (): string => process.env.TMPDIR || os.tmpdir();

// homeDir(): $HOME, else the OS home dir.
export const homeDir = (): string => process.env.HOME || os.homedir();

// normpath(p): ak_normpath — backslashes to slashes, a drive letter to Git Bash form (C:\x -> /c/x).
export function normpath(p: string): string {
  p = p.replaceAll("\\", "/");
  if (/^[A-Za-z]:\//.test(p)) p = `/${p[0].toLowerCase()}${p.slice(2)}`;
  return p;
}

// ---------------------------------------------------------------- the kit config: tables
// One place declares every hook switch, the kit default, the key list and the old names (listed in CONFIGURATION.md).

export type Mode = "off" | "on" | "strict";
export interface HookRow {
  key: string; // hooks.<key>; its env override is envName(key)
  def: Mode; // the kit default
  values: readonly Mode[]; // the accepted values
  gate: boolean; // a check that denies, asks or blocks reads it: godMode turns it off
  plugin: string; // the plugin whose checks read it
  text: string; // what it does, one line (ak-switch, CONFIGURATION.md §3)
}
type Obj = Record<string, unknown>;

const freeze = <T>(o: T): T => {
  if (o !== null && typeof o === "object" && !Object.isFrozen(o)) {
    for (const v of Object.values(o)) freeze(v);
    Object.freeze(o);
  }
  return o;
};

export const HOOKS: readonly HookRow[] = freeze([
  { key: "destructiveCommands", def: "on", values: ["off", "on", "strict"], gate: true, plugin: "ak-guard", text: "Asks before commands that delete work or data" },
  { key: "attribution", def: "off", values: ["off", "on"], gate: true, plugin: "ak-guard", text: "Denies AI attribution lines and merges without a message" },
  { key: "devServers", def: "on", values: ["off", "on"], gate: true, plugin: "ak-guard", text: "Denies starting the dev servers in guardrails.devServers.commands" },
  { key: "unattendedMerge", def: "off", values: ["off", "on"], gate: true, plugin: "ak-guard", text: "Denies merging a PR or MR in an unattended run (AK_UNATTENDED=on)" },
  { key: "protectedConfigs", def: "on", values: ["off", "on", "strict"], gate: true, plugin: "ak-guard", text: "Asks before edits to guardrails.protectedConfigs files" },
  { key: "sensitiveFiles", def: "on", values: ["on", "strict"], gate: true, plugin: "ak-guard", text: "Denies writing secret files; strict also denies reading them" },
  { key: "secretNotice", def: "on", values: ["off", "on"], gate: false, plugin: "ak-guard", text: "Tells the agent not to repeat a secret a command printed" },
  { key: "postEditChecks", def: "on", values: ["off", "on"], gate: true, plugin: "ak-quality", text: "Runs qualityGates.postEdit after each edit" },
  { key: "endOfTurnChecks", def: "on", values: ["off", "on"], gate: true, plugin: "ak-quality", text: "Blocks the turn's end until qualityGates.endOfTurn passes" },
  { key: "defectExcuses", def: "off", values: ["off", "on"], gate: true, plugin: "ak-quality", text: "Blocks once when a found defect is set aside without a fix" },
  // gate: false: godMode keeps its report; the check itself turns "strict" into "on" under godMode
  { key: "weakenedTests", def: "on", values: ["off", "on", "strict"], gate: false, plugin: "ak-quality", text: "Reports deleted tests and added skip or only markers; strict blocks" },
] as HookRow[]);

// envName(key): HOOK_<UPPER_SNAKE of the key> — the env value that overrides hooks.<key>.
export const envName = (key: string): string => `HOOK_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;

// KIT_DEFAULT: what applies when no project file sets a key. Holds no group a reader tests for presence.
export const KIT_DEFAULT: Readonly<Obj> = freeze({
  godMode: false,
  hooks: Object.fromEntries(HOOKS.map((h) => [h.key, h.def])),
  git: { ciWorkflow: "ci.yml" },
  release: { requirePassingChecks: true },
  guardrails: { allowSensitiveFiles: false },
  qualityGates: {
    skipChecksWhenOnly: ["*.md", "*.txt", "*.rst", "*.adoc", "*.csv", "*.tsv", "*.xlsx", "*.xls", "*.ods", "*.pdf", "*.docx", "*.pptx",
      "*.png", "*.jpg", "*.jpeg", "*.gif", "*.webp", "*.avif", "*.svg", "*.ico"],
  },
  worktrees: { root: ".claude/worktrees" },
  teams: { useOrca: false },
});

// KEYS: every key the kit reads, in the order CONFIGURATION.md and `ak-config --explain` list them.
export const KEYS: readonly string[] = freeze([
  "godMode",
  ...HOOKS.map((h) => `hooks.${h.key}`),
  "git.branches.development", "git.branches.production", "git.branches.protected", "git.forge", "git.forgeHost", "git.codeHealthWorkflow", "git.ciWorkflow", "git.ciHostedOverflow", "git.ciApp",
  "release.requirePassingChecks",
  "guardrails.allowSensitiveFiles", "guardrails.destructiveCommands", "guardrails.devServers.commands", "guardrails.devServers.ports",
  "guardrails.devServers.ignoredListeners", "guardrails.productionDatabases", "guardrails.protectedConfigs",
  "qualityGates.ci", "qualityGates.skipChecksWhenOnly", "qualityGates.testFiles", "qualityGates.endOfTurn", "qualityGates.formatCheck", "qualityGates.postEdit",
  "worktrees.root", "worktrees.killOnCleanup",
  "review.pathChecklists",
  "teams.useOrca",
  "companions",
  "context.warnTokens", "context.stopTokens", "context.budgets",
  "spec.fromCodeReminder",
  "reflect.extraSessionPaths",
]);

// OLD_KEYS: [old, new] dotted paths, read under the old name until the next release.
export const OLD_KEYS: readonly (readonly [string, string])[] = freeze([
  ["protectedBranches", "git.branches.protected"],
  ["branchStrategy.development", "git.branches.development"],
  ["branchStrategy.production", "git.branches.production"],
  ["release.requireCleanCI", "release.requirePassingChecks"],
  ["guardrails.devServers.allowedProcessPatterns", "guardrails.devServers.ignoredListeners"],
  ["qualityGates.skippedFiles", "qualityGates.skipChecksWhenOnly"],
  ["qualityGates.stop", "qualityGates.endOfTurn"],
  ["worktrees.leftoverProcessPatterns", "worktrees.killOnCleanup"],
  ["iUseOrca", "teams.useOrca"],
  ["contextBudgets", "context.budgets"],
] as [string, string][]);

// DROPPED: keys no longer read (the doctor says to remove them).
export const DROPPED: readonly string[] = freeze(["skills.providers"]);

// OLD_SWITCHES: the old HOOK_* env names and their /config plugin options (id: the name in lower case; saved as true by
// default, false for a *_STRICT id). Per key the first row whose old value matches ("off", "on", or "set": any value)
// gives the mode. An old name below every new name, above the kit default.
export interface OldSwitch {
  key: string;
  old: string;
  when: "off" | "on" | "set";
  value: Mode;
  plugin: string;
}
export const OLD_SWITCHES: readonly OldSwitch[] = freeze(
  (
    [
      ["destructiveCommands", "HOOK_CAREFUL", "off", "off"],
      ["destructiveCommands", "HOOK_CAREFUL_STRICT", "on", "strict"],
      ["destructiveCommands", "HOOK_CAREFUL", "set", "on"],
      ["attribution", "HOOK_CAREFUL", "off", "off"],
      ["attribution", "HOOK_CAREFUL_STRICT", "on", "on"],
      ["devServers", "HOOK_DEV_SERVERS", "off", "off"],
      ["protectedConfigs", "HOOK_CONFIG_PROTECTION", "off", "off"],
      ["protectedConfigs", "HOOK_CONFIG_PROTECTION_STRICT", "on", "strict"],
      ["protectedConfigs", "HOOK_CONFIG_PROTECTION", "set", "on"],
      ["sensitiveFiles", "HOOK_SENSITIVE_FILES_STRICT", "on", "strict"],
      ["secretNotice", "HOOK_SECRET_NOTICE", "off", "off"],
      ["postEditChecks", "HOOK_POST_EDIT_GATE", "off", "off"],
      ["postEditChecks", "HOOK_POST_EDIT_GATE", "set", "on"],
      ["endOfTurnChecks", "HOOK_STOP_QUALITY_GATE", "off", "off"],
      ["endOfTurnChecks", "HOOK_STOP_QUALITY_GATE", "set", "on"],
      ["defectExcuses", "HOOK_STOP_QUALITY_GATE", "off", "off"],
      ["defectExcuses", "HOOK_STOP_QUALITY_GATE_STRICT", "on", "on"],
    ] as [string, string, OldSwitch["when"], Mode][]
  ).map(([key, old, when, value]) => ({ key, old, when, value, plugin: HOOKS.find((h) => h.key === key)?.plugin ?? "" })),
);

// oldSwitch(name, env): an old switch's value and where it came from: its env value, else its saved plugin option
// (true|false → on|off; a value equal to the manifest default counts as unset). An old name that is also a key's new
// env name (HOOK_DEV_SERVERS, HOOK_SECRET_NOTICE) is read here as an option only.
export function oldSwitch(name: string, env: NodeJS.ProcessEnv = process.env): { value: string; option: boolean } | undefined {
  if (!HOOKS.some((h) => envName(h.key) === name) && env[name]) return { value: env[name] as string, option: false };
  const o = env[`CLAUDE_PLUGIN_OPTION_${name}`];
  const def = /_STRICT$/.test(name) ? "false" : "true";
  return (o === "true" || o === "false") && o !== def ? { value: o === "true" ? "on" : "off", option: true } : undefined;
}

// oldNamesInUse(L, env, saved): the old names a project uses, in key order: config keys set in a file (both
// branchStrategy keys named once), old HOOK_* env values, saved /config options (env: process.env; saved: the store).
export function oldNamesInUse(L: Loaded, env: NodeJS.ProcessEnv = process.env, saved = savedOptions()): string[] {
  const order = (key: string): number => {
    const i = KEYS.findIndex((k) => k === key || key.startsWith(`${k}.`));
    return i < 0 ? KEYS.length : i;
  };
  const old = new Map<string, number>();
  for (const o of L.old) old.set(o.old.startsWith("branchStrategy.") ? "branchStrategy" : o.old, order(o.now));
  for (const o of OLD_SWITCHES) if (!HOOKS.some((h) => envName(h.key) === o.old) && env[o.old] && !old.has(o.old)) old.set(o.old, order(`hooks.${o.key}`));
  for (const s of saved) {
    const o = OLD_SWITCHES.find((x) => x.old.toLowerCase() === s.id);
    if (o && !old.has(s.id)) old.set(s.id, order(`hooks.${o.key}`));
  }
  return [...old].sort((a, b) => a[1] - b[1]).map(([n]) => n);
}

// ---------------------------------------------------------------- the kit config: loader
// Layers, later wins: KIT_DEFAULT, .agent-kit/config.json, .agent-kit/config.local.json (objects merge key by key,
// arrays and scalars replace), old names normalized on the two project files before the kit default. The walk takes the
// first folder holding either file, never above the git top level (a .git git reads as a repository, found by stat: repoAt); outside a repository
// only the start folder's own .agent-kit/. A linked worktree with no config.local.json reads the primary checkout's.
// Never throws; a file that cannot be read, parsed, is not an object or is nested deeper than 64 levels is skipped and
// recorded by path (line, column or position only, never its text).

export interface Broken {
  file: string;
  reason: "read" | "json" | "type" | "deep";
  line?: number;
  column?: number;
  position?: number;
}
export interface Loaded {
  dir?: string; // the folder whose .agent-kit/ is read
  top?: string; // the git top level the walk stopped at (undefined: outside any repository)
  main?: Obj; // config.json, when valid
  mainFile?: string;
  local?: Obj; // config.local.json, when valid
  localFile?: string;
  primary?: string; // set when localFile is the primary checkout's (this linked worktree has none)
  broken: Broken[];
  invalid: { file: string; key: string; value: unknown }[]; // known groups that are null or not an object: dropped
  old: { file: string; old: string; now: string; ignored: boolean }[]; // old names set in a file
  config: Obj; // the effective config
}

export const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);
const DEPTH = 64;

// merge(a, b): jq's `*` — objects merge key by key at any depth, anything else on the right replaces. Keys that would
// reach an object's prototype are skipped.
export function merge(a: unknown, b: unknown): unknown {
  if (!isObj(a) || !isObj(b)) return b;
  const o: Obj = { ...a };
  for (const [k, v] of Object.entries(b)) if (!UNSAFE.has(k)) o[k] = Object.hasOwn(o, k) ? merge(o[k], v) : v;
  return o;
}

// parseErrorAt(e): where JSON.parse failed — line and column, else the position, else nothing; never the text.
export function parseErrorAt(e: unknown): { line?: number; column?: number; position?: number } {
  const m = e instanceof Error ? e.message : "";
  const p = /at position (\d+)/.exec(m);
  const lc = /\(line (\d+) column (\d+)\)/.exec(m);
  return { ...(p ? { position: Number(p[1]) } : {}), ...(lc ? { line: Number(lc[1]), column: Number(lc[2]) } : {}) };
}

// escapeControls(s): s with each control character but the newline (C0, DEL, C1: what a terminal acts on) as \uXXXX,
// so a printed report never carries an escape sequence from a config file.
export const escapeControls = (s: string): string =>
  s.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// shownKey(k): a config key as the reports print it: itself, else quoted with its control characters escaped (as JSON).
export const shownKey = (k: string): string => (escapeControls(k) === k ? k : `"${escapeControls(k.replace(/["\\]/g, "\\$&"))}"`);

// brokenAt(b): "line L, column C", else "at position N", else "" — for the reports.
export const brokenAt = (b: Partial<Broken>): string =>
  b.line !== undefined && b.column !== undefined ? `line ${b.line}, column ${b.column}` : b.position !== undefined ? `at position ${b.position}` : "";

// brokenWhy(b): why a file is skipped, for a sentence that starts with its name: "is not valid JSON (line 3, column 5)".
export function brokenWhy(b: Broken): string {
  const w = brokenAt(b);
  if (b.reason === "json") return `is not valid JSON${w ? ` (${w})` : ""}`;
  if (b.reason === "type") return "is not valid JSON (not an object)";
  if (b.reason === "deep") return `is not valid JSON (nested deeper than ${DEPTH} levels)`;
  return "cannot be read";
}

// tooDeep(s): JSON text nested deeper than DEPTH, counted without recursion (a parse or merge of it could overflow).
function tooDeep(s: string): boolean {
  let d = 0;
  let str = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (str) {
      if (c === 92) i++;
      else if (c === 34) str = false;
    } else if (c === 34) str = true;
    else if (c === 123 || c === 91) {
      if (++d > DEPTH) return true;
    } else if (c === 125 || c === 93) d--;
  }
  return false;
}

// parseLayer(text, file, blankOk): one config file's object, or why it is skipped. A blank config.local.json is {}.
function parseLayer(s: string, file: string, blankOk: boolean): { v?: Obj; broken?: Broken } {
  if (blankOk && s.trim() === "") return { v: {} };
  if (tooDeep(s)) return { broken: { file, reason: "deep" } };
  let v: unknown;
  try {
    v = JSON.parse(s, (k, x) => (UNSAFE.has(k) ? undefined : x));
  } catch (e) {
    return { broken: { file, reason: "json", ...parseErrorAt(e) } };
  }
  return isObj(v) ? { v } : { broken: { file, reason: "type" } };
}

// state(p): "none" (absent, or a dangling link), "file", or "bad" (a folder, a link loop, unreadable).
function state(p: string): "none" | "file" | "bad" {
  try {
    fs.lstatSync(p);
  } catch {
    return "none";
  }
  try {
    return fs.statSync(p).isFile() ? "file" : "bad";
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? "none" : "bad";
  }
}

function readLayer(file: string | undefined, blankOk: boolean): { v?: Obj; broken?: Broken } | undefined {
  if (!file) return undefined;
  const st = state(file);
  if (st === "none") return undefined;
  if (st === "bad") return { broken: { file, reason: "read" } };
  try {
    return parseLayer(fs.readFileSync(file, "utf8"), file, blankOk);
  } catch {
    return { broken: { file, reason: "read" } };
  }
}

const cfgFile = (dir: string, local: boolean): string => path.join(dir, ".agent-kit", local ? "config.local.json" : "config.json");
const hasCfg = (d: string): boolean => state(cfgFile(d, false)) !== "none" || state(cfgFile(d, true)) !== "none";
// repoAt(d): d/.git belongs to a repository, as git reads one: a folder holding HEAD, or a regular file whose gitdir:
// line names such a folder. On POSIX a .git of another user in a folder anyone may write (a /tmp planted by another
// account) does not count: no walk opens above a non-git folder through it (decision 36).
function repoAt(d: string): boolean {
  const g = path.join(d, ".git");
  try {
    const st = fs.lstatSync(g);
    const uid = process.getuid?.();
    if (uid !== undefined && st.uid !== uid && (fs.statSync(d).mode & 0o002) !== 0) return false;
    let dir = g;
    if (st.isFile()) {
      const m = /^gitdir:[ \t]*(.+?)[ \t\r]*$/m.exec(fs.readFileSync(g, "utf8"));
      if (!m) return false;
      dir = path.resolve(d, m[1]);
    } else if (!st.isDirectory()) return false;
    return fs.statSync(path.join(dir, "HEAD")).isFile();
  } catch {
    return false;
  }
}

// walk(start): the config folder and the git top level.
function walk(start: string): { dir?: string; top?: string } {
  let d: string;
  try {
    d = path.resolve(start || shellPwd());
    if (!fs.statSync(d).isDirectory()) return {};
  } catch {
    return {};
  }
  const first = d;
  let found: string | undefined;
  for (;;) {
    if (!found && hasCfg(d)) found = d;
    if (repoAt(d)) return { dir: found, top: d };
    const up = path.dirname(d);
    if (up === d) return { dir: found === first ? first : undefined };
    d = up;
  }
}

// configDir(start): the folder whose .agent-kit/ holds config.json or config.local.json (the walk above); undefined if
// none — "the project has its own config".
export const configDir = (start: string = shellPwd()): string | undefined => walk(start).dir;

// configAbove(start): the first folder above the git top level holding a kit config file — no longer read.
export function configAbove(start: string = shellPwd()): string | undefined {
  const top = walk(start).top;
  if (!top) return undefined;
  for (let d = path.dirname(top); ; d = path.dirname(d)) {
    if (hasCfg(d)) return d;
    if (path.dirname(d) === d) return undefined;
  }
}

// primaryOf(top): the primary checkout of the linked worktree at top — its .git file names a gitdir whose commondir is
// <primary>/.git, accepted only when that gitdir's own gitdir file points back at this .git file (git's back-link).
function primaryOf(top: string): string | undefined {
  try {
    const dotgit = path.join(top, ".git");
    if (!fs.lstatSync(dotgit).isFile()) return undefined;
    const m = /^gitdir:[ \t]*(.+?)[ \t\r]*$/m.exec(fs.readFileSync(dotgit, "utf8"));
    if (!m) return undefined;
    const g = path.resolve(top, m[1]);
    const back = path.resolve(g, fs.readFileSync(path.join(g, "gitdir"), "utf8").trim());
    if (fs.realpathSync(back) !== fs.realpathSync(dotgit)) return undefined;
    const common = path.resolve(g, fs.readFileSync(path.join(g, "commondir"), "utf8").trim());
    return path.basename(common) === ".git" ? path.dirname(common) : undefined;
  } catch {
    return undefined;
  }
}

const GROUPS = ["hooks", "git", "git.branches", "release", "guardrails", "guardrails.devServers", "qualityGates", "worktrees", "review", "teams", "companions", "context", "spec", "reflect"];
const getPath = (o: unknown, p: string): unknown => at(o, ...p.split("."));
function setPath(o: Obj, p: string, v: unknown): void {
  const ks = p.split(".");
  let c: Obj = o;
  for (const k of ks.slice(0, -1)) {
    if (c[k] === undefined) c[k] = {};
    if (!isObj(c[k])) return;
    c = c[k] as Obj;
  }
  c[ks[ks.length - 1]] = v;
}

// build(layers): the effective config from the two parsed files (each already a valid object or absent).
function build(L: Omit<Loaded, "config"> & { config?: Obj }): Loaded {
  const files: [Obj | undefined, string][] = [
    [L.main, L.mainFile ?? "config.json"],
    [L.local, L.localFile ?? "config.local.json"],
  ];
  for (const [v, file] of files) {
    if (!v) continue;
    for (const g of GROUPS) {
      const x = getPath(v, g);
      if (x !== undefined && !isObj(x)) {
        L.invalid.push({ file, key: g, value: x });
        const parent = g.includes(".") ? getPath(v, g.slice(0, g.lastIndexOf("."))) : v;
        if (isObj(parent)) delete parent[g.slice(g.lastIndexOf(".") + 1)];
      }
    }
  }
  // copies: merge shares a group only one file sets, and the old-name step below writes into it
  const project = merge(structuredClone(L.main ?? {}), structuredClone(L.local ?? {})) as Obj;
  for (const [old, now] of OLD_KEYS) {
    const isNew = getPath(project, now) !== undefined;
    for (const [v, file] of files) if (v && getPath(v, old) !== undefined) L.old.push({ file, old, now, ignored: isNew });
    const ov = getPath(project, old);
    if (ov !== undefined && !isNew) setPath(project, now, ov);
  }
  return { ...L, config: merge(structuredClone(KIT_DEFAULT), project) as Obj };
}

// loadConfig(start): every layer, what was skipped and the effective config. Never throws.
export function loadConfig(start: string = shellPwd()): Loaded {
  const L: Omit<Loaded, "config"> = { broken: [], invalid: [], old: [] };
  try {
    const w = walk(start);
    Object.assign(L, w);
    let localFile = w.dir ? cfgFile(w.dir, true) : undefined;
    if (w.top && (w.dir === undefined || w.dir === w.top) && state(cfgFile(w.top, true)) === "none") {
      const p = primaryOf(w.top);
      if (p && state(cfgFile(p, true)) !== "none") {
        localFile = cfgFile(p, true);
        L.primary = p;
        L.dir ??= w.top;
      }
    }
    if (L.dir) L.mainFile = cfgFile(L.dir, false);
    for (const [k, file, blankOk] of [["main", L.mainFile, false], ["local", localFile, true]] as const) {
      const r = readLayer(file, blankOk);
      if (!r) continue;
      if (k === "local") L.localFile = file;
      if (r.broken) L.broken.push(r.broken);
      else L[k] = r.v;
    }
    if (!L.localFile) delete L.primary;
    return build(L);
  } catch {
    return { ...L, config: structuredClone(KIT_DEFAULT) as Obj };
  }
}

// akConfig(start): the effective kit config (never undefined); read values with at().
export const akConfig = (start: string = shellPwd()): Obj => loadConfig(start).config;

// pathChecklists(cfg): review.pathChecklists as [glob, checklist] pairs in the config's order, empty globs left out; the
// one reader of ak-check-all --checklists and /ak-init's REVIEW.md, so both name the same checklists.
export const pathChecklists = (cfg: Obj): [string, unknown][] => {
  const v = at(cfg, "review", "pathChecklists");
  return isObj(v) ? Object.entries(v).filter(([g]) => g) : [];
};

// effective(mainText, localText, dir): the effective config of two file texts (undefined: no such file), as the loader
// would read them in dir — config-protection compares it before and after an edit. No env, no godMode applied.
export function effective(mainText: string | undefined, localText: string | undefined, dir = ""): Loaded {
  const L: Omit<Loaded, "config"> = { broken: [], invalid: [], old: [] };
  try {
    for (const [k, s, blankOk] of [["main", mainText, false], ["local", localText, true]] as const) {
      if (s === undefined) continue;
      const file = cfgFile(dir, k === "local");
      if (k === "main") L.mainFile = file;
      else L.localFile = file;
      const r = parseLayer(s, file, blankOk);
      if (r.broken) L.broken.push(r.broken);
      else L[k] = r.v;
    }
    return build(L);
  } catch {
    return { ...L, config: structuredClone(KIT_DEFAULT) as Obj };
  }
}

// hookMode(key, from, env): the mode of hooks.<key> and where it comes from. Layers, first valid value wins: env
// HOOK_<NAME>, config.local.json, config.json, the old env names and saved options (OLD_SWITCHES), the kit default. An
// invalid value (not one of the key's values, exact match) is skipped and listed. Hooks read env from process.env only.
export interface HookMode {
  mode: Mode;
  source: { layer: "env" | "local" | "main" | "old" | "default"; name?: string; option?: boolean };
  invalid: { layer: "env" | "local" | "main"; value: unknown }[];
}
export function hookMode(key: string, from: string | Loaded = shellPwd(), env: NodeJS.ProcessEnv = process.env): HookMode {
  const row = HOOKS.find((h) => h.key === key);
  if (!row) return { mode: "off", source: { layer: "default" }, invalid: [] };
  const invalid: HookMode["invalid"] = [];
  const ok = (v: unknown): v is Mode => typeof v === "string" && row.values.includes(v as Mode);
  const e = env[envName(key)];
  if (e) {
    if (ok(e)) return { mode: e, source: { layer: "env" }, invalid };
    invalid.push({ layer: "env", value: e });
  }
  const L = typeof from === "string" ? loadConfig(from) : from;
  for (const layer of ["local", "main"] as const) {
    const h = at(L[layer], "hooks");
    if (!isObj(h) || !Object.hasOwn(h, key)) continue;
    if (ok(h[key])) return { mode: h[key], source: { layer }, invalid };
    invalid.push({ layer, value: h[key] });
  }
  for (const o of OLD_SWITCHES) {
    if (o.key !== key) continue;
    const v = oldSwitch(o.old, env);
    if (v && (o.when === "set" || v.value === o.when))
      return { mode: o.value, source: { layer: "old", name: o.old, ...(v.option ? { option: true } : {}) }, invalid };
  }
  return { mode: row.def, source: { layer: "default" }, invalid };
}

// rank(mode): strict 2 > on 1 > off 0 — a switch value going down loosens a guard.
export const rank = (m: string): number => (m === "strict" ? 2 : m === "on" ? 1 : 0);

// switchWrites(name, value): what `ak-switch <name> <value>` saves — [hooks key, value] pairs — or why it refuses. name
// is a hooks key (bare or "hooks."-prefixed) or an old option id (hook_careful, …; on|off|true|false), which maps through
// OLD_SWITCHES: off gives each row's "off" value (a *_strict id: "on" for a key that has strict, else "off"), on the
// row's "on" (else "set") value.
export function switchWrites(name: string, value: string): { writes: [string, Mode][]; old?: string } | { error: "name" | "value" } {
  const key = name.replace(/^hooks\./, "");
  const row = HOOKS.find((h) => h.key === key);
  if (row) return row.values.includes(value as Mode) ? { writes: [[key, value as Mode]] } : { error: "value" };
  const old = OLD_SWITCHES.filter((o) => o.old.toLowerCase() === name);
  if (!old.length) return { error: "name" };
  const on = value === "on" || value === "true";
  if (!on && value !== "off" && value !== "false") return { error: "value" };
  const strictId = /_strict$/.test(name);
  const writes = new Map<string, Mode>();
  for (const o of old) {
    if (writes.has(o.key)) continue;
    if (!on) {
      if (o.when === "off" || strictId) writes.set(o.key, strictId ? (o.value === "strict" ? "on" : "off") : o.value);
    } else if (o.when === "on" || o.when === "set") writes.set(o.key, o.value);
  }
  return { writes: [...writes], old: name };
}

// sourceLabel(key, source, L, where): where a hooks.<key> value comes from, as ak-config --explain and ak-switch print
// it (where: reportEnv's labels).
export function sourceLabel(key: string, s: HookMode["source"], L: Loaded, where: Record<string, string>): string {
  if (s.layer === "env") return `env ${envName(key)} (${where[envName(key)] ?? "shell"})`;
  if (s.layer === "local") return L.primary ? `config.local.json (primary checkout ${L.primary})` : "config.local.json";
  if (s.layer === "main") return "config.json";
  if (s.layer === "old")
    return s.option ? `/config option ${s.name!.toLowerCase()} (${HOOKS.find((h) => h.key === key)?.plugin}, old)` : `env ${s.name} (${where[s.name!] ?? "shell"}, old)`;
  return "kit default";
}

// accepted(key): a switch's values as the reports name them: "off", "on" or "strict".
export const accepted = (key: string): string => {
  const v = (HOOKS.find((h) => h.key === key)?.values ?? []).map((x) => `"${x}"`);
  return v.length > 1 ? `${v.slice(0, -1).join(", ")} or ${v[v.length - 1]}` : v.join("");
};

// branches(cfg, dir): the development branch (git.branches.development, else origin/HEAD in dir, else the first
// protected name that is no glob, else main), production (else main), the protected list, and names: the protected
// entries plus the configured development and production branches.
export function branches(cfg: unknown, dir?: string): { development: string; production: string; protected: string[]; names: string[] } {
  const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
  const dev = str(at(cfg, "git", "branches", "development"));
  const prod = str(at(cfg, "git", "branches", "production"));
  const prot = items(at(cfg, "git", "branches", "protected")).filter((v): v is string => typeof v === "string");
  let d = dev || "";
  if (!d && dir) d = git(["-C", dir, "symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).stdout.trim();
  d ||= prot.find((v) => !/[*?[]/.test(v)) ?? "";
  return {
    development: d.replace(/^origin\//, "") || "main",
    production: prod || "main",
    protected: prot,
    names: [...prot, ...[dev, prod].filter((v): v is string => v !== undefined)],
  };
}

// KIT_ENV: the env names the kit reads — the hook switches, their old names and the check-output names.
export const KIT_ENV: readonly string[] = freeze([
  ...new Set([...HOOKS.map((h) => envName(h.key)), ...OLD_SWITCHES.map((o) => o.old), "AK_CHECK_OUTPUT", "AK_VERBOSE", "AK_COMPACT_QUALITY_LOGS"]),
]);

// userSettings(): Claude Code's user settings file and how the reports name it.
export const userSettings = (): { file: string; label: string } =>
  process.env.CLAUDE_CONFIG_DIR
    ? { file: path.join(process.env.CLAUDE_CONFIG_DIR, "settings.json"), label: path.join(process.env.CLAUDE_CONFIG_DIR, "settings.json") }
    : { file: path.join(homeDir(), ".claude", "settings.json"), label: "~/.claude/settings.json" };

const readObj = (file: string): Obj | undefined => {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return isObj(v) ? v : undefined;
  } catch {
    return undefined;
  }
};

// settingsEnv(root): the KIT_ENV entries of the settings files' env blocks, highest precedence first
// (.claude/settings.local.json, .claude/settings.json, the user settings). Each name is looked up by key; no other entry
// of an env block is ever read.
export function settingsEnv(root: string): { name: string; value: string; where: string }[] {
  const out: { name: string; value: string; where: string }[] = [];
  const u = userSettings();
  for (const [file, where] of [
    [path.join(root, ".claude", "settings.local.json"), ".claude/settings.local.json"],
    [path.join(root, ".claude", "settings.json"), ".claude/settings.json"],
    [u.file, u.label],
  ]) {
    const env = at(readObj(file), "env");
    if (!isObj(env)) continue;
    for (const name of KIT_ENV) {
      const v = Object.hasOwn(env, name) ? env[name] : undefined;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out.push({ name, value: String(v), where });
    }
  }
  return out;
}

// reportEnv(root): the env the report tools judge by (a plain terminal sees no session env): each KIT_ENV name from
// process.env, else from the settings files, and the saved /config options as CLAUDE_PLUGIN_OPTION_* values; where
// names each value's file ("shell" for a process value no settings file holds, "/config" for a saved option).
export function reportEnv(root: string): { env: NodeJS.ProcessEnv; where: Record<string, string> } {
  const env: NodeJS.ProcessEnv = {};
  const where: Record<string, string> = {};
  const set = settingsEnv(root);
  for (const name of KIT_ENV) {
    const v = process.env[name];
    const from = set.find((e) => e.name === name && (v === undefined || e.value === v));
    if (v !== undefined && v !== "") [env[name], where[name]] = [v, from?.where ?? "shell"];
    else if (from) [env[name], where[name]] = [from.value, from.where];
  }
  for (const o of OLD_SWITCHES) {
    const k = `CLAUDE_PLUGIN_OPTION_${o.old}`;
    if (process.env[k]) [env[k], where[k]] = [process.env[k], "/config"];
  }
  for (const s of savedOptions()) {
    const k = `CLAUDE_PLUGIN_OPTION_${s.id.toUpperCase()}`;
    if (env[k] === undefined) [env[k], where[k]] = [String(s.value), "/config"];
  }
  return { env, where };
}

// savedOptions(): the /config option values saved for the old hook_* ids (user settings pluginConfigs, read by key);
// only values that differ from the manifest default (false for a *_strict id, else true).
export function savedOptions(): { id: string; plugin: string; value: boolean }[] {
  const pc = at(readObj(userSettings().file), "pluginConfigs");
  const out: { id: string; plugin: string; value: boolean }[] = [];
  const seen = new Set<string>();
  for (const o of OLD_SWITCHES) {
    const id = o.old.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const opts = isObj(pc) && Object.hasOwn(pc, `${o.plugin}@agent-kit`) ? at(pc[`${o.plugin}@agent-kit`], "options") : undefined;
    const v = isObj(opts) && Object.hasOwn(opts, id) ? opts[id] : undefined;
    const b = v === true || v === "true" ? true : v === false || v === "false" ? false : undefined;
    if (b !== undefined && b !== !/_strict$/.test(id)) out.push({ id, plugin: o.plugin, value: b });
  }
  return out;
}

// branchMatch(branch, patterns): ak_branch_match — an entry holding * ? or [ is a glob whose * and ? match /
// too; any other entry is an exact name. Empty never matches.
export function branchMatch(branch: string, patterns: string[]): boolean {
  if (!branch) return false;
  return patterns.some((p) => p !== "" && (/[*?[]/.test(p) ? globRe(p).test(branch) : p === branch));
}

// globRe(glob, nocase): a bash [[ == ]] pattern as a RegExp (*, ?, [...] with ! or ^ negation; \x is a literal x);
// nocase: shopt -s nocasematch (the guards fold a file name's case: on macOS .ENV is the .env file).
export function globRe(glob: string, nocase = false): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") re += "[\\s\\S]*";
    else if (c === "?") re += "[\\s\\S]";
    else if (c === "\\" && i + 1 < glob.length) re += escapeRe(glob[++i]);
    else if (c === "[") {
      const end = glob.indexOf("]", i + (glob[i + 1] === "]" || /[!^]/.test(glob[i + 1] ?? "") ? 2 : 1));
      if (end < 0) {
        re += "\\[";
        continue;
      }
      let body = glob.slice(i + 1, end);
      const neg = /^[!^]/.test(body);
      if (neg) body = body.slice(1);
      re += `[${neg ? "^" : ""}${body.replace(/[\\\]]/g, "\\$&")}]`;
      i = end;
    } else re += escapeRe(c);
  }
  return new RegExp(`^${re}$`, nocase ? "i" : "");
}
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// secretFile(p): ak_secret_file — the path marks a secret (.env.example and *.pub do not).
export function secretFile(p: string): boolean {
  if (/\/\.aws\/credentials$|\/\.kube\/config$|\/\.docker\/config\.json$/.test(p)) return true;
  const b = p.slice(p.lastIndexOf("/") + 1);
  if (b === ".env.example" || b.endsWith(".pub")) return false;
  return /^(\.env|\.env\..*|.*\.pem|.*\.key|\.netrc|\.pgpass|credentials\.json|client_secret.*\.json|\.npmrc|\.pypirc|\.git-credentials|id_rsa.*|id_dsa.*|id_ecdsa.*|id_ed25519.*)$/s.test(b);
}

// SECRET_RE: the secret shapes (the bash AK_SECRET_RE) for the secret-notice hook and ak-doctor's allow-rule check;
// reflect's extract-session.py keeps a copy in step.
export const SECRET_RE =
  /sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sbp_[a-f0-9]{40}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|[Bb]earer [A-Za-z0-9._~+/-]{20,}|(?i:api[_-]?key|token|secret|passw(or)?d)[A-Za-z0-9_]*=(?!(?i:on|off|true|false)\b)[^\][\s$"'`*()/.<{][^\][\s"'`*()<>]{7,}/;

// abspath(p, cwd): ak_abspath — a shell path as an absolute, normalised path (~ and $HOME expanded).
export function abspath(p: string, cwd: string): string {
  if (/^(~|\$HOME|\$\{HOME\})\//.test(p)) p = `${homeDir()}/${p.slice(p.indexOf("/") + 1)}`;
  p = normpath(p);
  return p.startsWith("/") ? p : `${cwd.replace(/\/$/, "")}/${p}`;
}

// shellPwd(): the shell's $PWD (the logical path, symlinks kept) when it still names the process's cwd, else the cwd.
export function shellPwd(): string {
  const pwd = process.env.PWD;
  try {
    if (pwd && path.isAbsolute(pwd) && fs.realpathSync(pwd) === fs.realpathSync(process.cwd())) return pwd;
  } catch {
    // a stale $PWD
  }
  return process.cwd();
}

// onPath(cmd): `command -v cmd` for a program — an executable file of that name on PATH.
export const onPath = (cmd: string): boolean => which(cmd) !== undefined;

// which(cmd): the file PATH runs for cmd, else undefined.
export function which(cmd: string): string | undefined {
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

// git(args, cwd): git with an argument array (no shell); status and stdout (stderr dropped).
export function git(args: string[], cwd?: string): { status: number | null; stdout: string } {
  const r = run("git", args, { cwd });
  return { status: r.status, stdout: r.stdout };
}

// run(cmd, args, opts): spawnSync with an argument array (no shell); status null when it could not start.
export function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {},
): { status: number | null; stdout: string; stderr: string; timedOut: boolean } {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env,
    input: opts.input,
    timeout: opts.timeoutMs,
    encoding: "utf8",
    stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  return { status: r.error ? null : r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", timedOut };
}

// bashBin(): the bash that runs a shell command string (a qualityGates command, a bin that is not a node launcher):
// AK_BASH, else "bash" from PATH.
export const bashBin = (): string => process.env.AK_BASH || "bash";

// runBin(file, args, opts): a kit bin by path — through node when it is a TypeScript launcher (#!/usr/bin/env node),
// else through bashBin().
export function runBin(file: string, args: string[], opts: Parameters<typeof run>[2] = {}): ReturnType<typeof run> {
  let first = "";
  try {
    first = fs.readFileSync(file, "utf8").slice(0, 200).split("\n")[0];
  } catch {
    // missing: the spawn below reports it
  }
  return /^#!.*\bnode\b/.test(first) ? run(process.execPath, [file, ...args], opts) : run(bashBin(), [file, ...args], opts);
}

// unattendedGit(): git and gh run unattended (hooks, skills): fail instead of waiting on a credential prompt. BatchMode
// is appended to the user's own SSH command (GIT_SSH_COMMAND or core.sshCommand), not over it; a GIT_SSH program alone
// is left as is (setting GIT_SSH_COMMAND would override it).
export function unattendedGit(): void {
  Object.assign(process.env, { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GH_PROMPT_DISABLED: "1" });
  if (process.env.GIT_SSH && !process.env.GIT_SSH_COMMAND) return;
  const own = process.env.GIT_SSH_COMMAND || run("git", ["config", "core.sshCommand"]).stdout.replace(/\n+$/, "") || "ssh";
  process.env.GIT_SSH_COMMAND = `${own} -o BatchMode=yes`;
}

// alive(pid): `ps -p <pid>` — the process exists (also one of another user).
export function alive(pid: string | number): boolean {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

// startTime(pid): `ps -o lstart= -p <pid>` with spaces squeezed, so a lock "<pid> <start time>" tells a reused pid; ""
// when the process is gone.
export function startTime(pid: string | number): string {
  if (!/^[0-9]+$/.test(String(pid))) return "";
  return run("ps", ["-o", "lstart=", "-p", String(pid)]).stdout.trim().split(/\s+/).join(" ");
}

// grepE(text, re): `grep -E`'s yes/no: some line of text matches (grep never matches across a newline).
export const grepE = (s: string, re: RegExp): boolean => s.split("\n").some((l) => re.test(l));

// ---------------------------------------------------------------- more JSON output

// block(reason): a Stop / PostToolUse `{"decision": "block", "reason": …}`; shown(text): a systemMessage for the user.
export const block = (reason: string): Result => ({ out: pretty({ decision: "block", reason }) });
export const shown = (msg: string): Result => ({ out: pretty({ systemMessage: msg }) });

// ---------------------------------------------------------------- config helpers


// ---------------------------------------------------------------- processes
// Linux reads /proc and ss; macOS has no /proc, so lsof and ps.
// AK_PROC_SOURCE=proc|lsof|none forces a path, so Linux fixtures cover the macOS code.

export function procSource(): "proc" | "lsof" | "none" {
  const f = process.env.AK_PROC_SOURCE;
  if (f === "proc" || f === "lsof" || f === "none") return f;
  if (fs.existsSync("/proc/self")) return "proc";
  return onPath("lsof") ? "lsof" : "none";
}

// cwds(pid?): [pid, cwd] per visible process (or just that pid); undefined when the OS can't tell.
export function cwds(pid?: string): [string, string][] | undefined {
  const src = procSource();
  if (src === "proc") {
    let pids: string[];
    try {
      pids = pid ? [pid] : fs.readdirSync("/proc").filter((p) => /^[0-9]+$/.test(p)).sort(); // ls order
    } catch {
      return [];
    }
    const out: [string, string][] = [];
    for (const p of pids) {
      try {
        out.push([p, fs.readlinkSync(`/proc/${p}/cwd`)]);
      } catch {
        // gone or not ours to read
      }
    }
    return out;
  }
  if (src === "lsof") {
    const r = run("lsof", ["-w", ...(pid ? ["-a", "-p", pid] : []), "-d", "cwd", "-Fpn"]);
    const out: [string, string][] = [];
    let p = "";
    for (const l of r.stdout.split("\n")) {
      if (l.startsWith("p")) p = l.slice(1);
      else if (l.startsWith("n")) out.push([p, l.slice(1)]);
    }
    return out;
  }
  return undefined;
}

// ownPid(pid, session): the process carries CLAUDE_CODE_SESSION_ID=<session> in its environment (Claude Code sets it for
// every command a session runs). false where the OS can't tell (no /proc or lsof) or the process is gone. macOS hides the
// environment of some processes (`ps -E` prints the bare command: /bin/sleep and other platform binaries); such a
// process is judged by its nearest parent whose environment shows. An orphan (parent 1) has none: false.
export function ownPid(pid: string, session: string): boolean {
  const s = session.replace(/[^A-Za-z0-9_-]/g, "");
  if (!s || !pid) return false;
  const src = procSource();
  if (src === "proc") {
    try {
      return fs.readFileSync(`/proc/${pid}/environ`, "latin1").split("\0").includes(`CLAUDE_CODE_SESSION_ID=${s}`);
    } catch {
      return false;
    }
  }
  if (src === "lsof") {
    const re = new RegExp(`(^|\\s)CLAUDE_CODE_SESSION_ID=${s}(\\s|$)`, "m");
    for (let p = pid, depth = 0; depth < 64 && /^[0-9]+$/.test(p) && Number(p) > 1; depth++) {
      let bare = "-ww";
      let r = run("ps", ["-E", "-ww", "-o", "command=", "-p", p]);
      if (r.status !== 0) {
        bare = "ww";
        r = run("ps", ["eww", "-o", "command=", "-p", p]);
      }
      if (r.status !== 0) return false;
      const b = run("ps", [bare, "-o", "command=", "-p", p]);
      if (b.status !== 0 || b.stdout !== r.stdout) return re.test(r.stdout);
      p = run("ps", ["-o", "ppid=", "-p", p]).stdout.trim();
    }
    return false;
  }
  return false;
}

// procArgs(pid): `ps -ww -p <pid> -o args=` — the process's command line; "" when it is gone.
export function procArgs(pid: string): string {
  if (!/^[0-9]+$/.test(pid)) return "";
  const r = run("ps", ["-ww", "-p", pid, "-o", "args="]);
  return r.stdout.replace(/\r?\n+$/, "").replace(/\r$/, "");
}

// listeners(): [port, pid] per listening TCP socket; undefined when the OS can't tell (no /proc+ss or lsof).
export function listeners(): [string, string][] | undefined {
  const src = procSource();
  const out: [string, string][] = [];
  if (src === "proc") {
    if (!onPath("ss")) return undefined;
    for (const l of run("ss", ["-ltnpH"]).stdout.split("\n")) {
      const m = /^.*:([0-9]+) .*pid=([0-9]+).*$/.exec(l);
      if (m) out.push([m[1], m[2]]);
    }
    return out;
  }
  if (src === "lsof") {
    let p = "";
    for (const l of run("lsof", ["-w", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]).stdout.split("\n")) {
      if (l.startsWith("p")) p = l.slice(1);
      else if (l.startsWith("n")) out.push([l.replace(/^[\s\S]*:/, ""), p]);
    }
    return out;
  }
  return undefined;
}

// ---------------------------------------------------------------- dispatcher

const RANK: Record<string, number> = { allow: 1, ask: 2, deny: 3 };

// combine(results): several checks' results as Claude Code reads separate hooks: an exit 2 blocks (stderr
// joined); else permissionDecision deny > ask > allow (the winning reasons joined), decision "block" wins,
// additionalContext and systemMessage are joined; plain text (SessionStart context) is kept. One result is
// returned untouched, so a single check prints byte-identical output.
export function combine(results: (Result | undefined)[]): Result | undefined {
  const rs = results.filter((r): r is Result => r !== undefined && (!!r.out || !!r.err || !!r.code));
  if (rs.length <= 1) return rs[0];
  const err = rs.map((r) => r.err ?? "").join("");
  const blocked = rs.filter((r) => r.code === 2);
  if (blocked.length) return { code: 2, err: blocked.map((r) => r.err ?? "").join("") };
  const objs: Record<string, unknown>[] = [];
  let plain = "";
  for (const r of rs) {
    const s = (r.out ?? "").trim();
    if (!s) continue;
    try {
      const o: unknown = JSON.parse(s);
      if (o && typeof o === "object" && !Array.isArray(o)) {
        objs.push(o as Record<string, unknown>);
        continue;
      }
    } catch {
      // plain text: SessionStart / UserPromptSubmit context
    }
    plain += r.out;
  }
  if (!objs.length) return { out: plain, err };
  const join = (vals: unknown[]) => vals.filter((v): v is string => typeof v === "string" && v !== "").join("\n");
  const hso = objs.map((o) => (at(o, "hookSpecificOutput") ?? {}) as Record<string, unknown>);
  const out: Record<string, unknown> = {};
  const top = Math.max(0, ...hso.map((h) => RANK[String(h.permissionDecision)] ?? 0));
  const spec: Record<string, unknown> = {};
  const event = hso.map((h) => h.hookEventName).find((e) => typeof e === "string");
  if (event) spec.hookEventName = event;
  if (top) {
    const win = hso.filter((h) => RANK[String(h.permissionDecision)] === top);
    spec.permissionDecision = win[0].permissionDecision;
    spec.permissionDecisionReason = join(win.map((h) => h.permissionDecisionReason));
  }
  const ctx = join([...hso.map((h) => h.additionalContext), plain.replace(/\n+$/, "")]);
  if (ctx) spec.additionalContext = ctx;
  if (Object.keys(spec).length > (event ? 1 : 0)) out.hookSpecificOutput = spec;
  const blocks = objs.filter((o) => o.decision === "block");
  if (blocks.length) Object.assign(out, { decision: "block", reason: join(blocks.map((o) => o.reason)) });
  const shown = join(objs.map((o) => o.systemMessage));
  if (shown) out.systemMessage = shown;
  return { out: pretty(out), err };
}

// runCheck(name, c, payload): the check's result. A throw fails open (a one-line note on stderr), or denies for a check
// marked closed.
export function runCheck(n: string, c: CheckEntry, payload: Payload): Result | undefined {
  try {
    return c.run(payload);
  } catch (e) {
    const err = `[agent-kit hook] ${n}: ${e instanceof Error ? e.message : String(e)}\n`;
    return c.closed ? { ...deny(`${n} could not read this call and fails closed: split the command into simpler ones.`), err } : { err };
  }
}

function readStdin(): string {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return ""; // no stdin (closed, a TTY on some systems): an empty payload
  }
}

// runHooks(checks): `main.js <event> [<check> ...]` — reads stdin once, runs the named checks (none named:
// every check registered for the event, in hooks.json order) in-process and prints their combined result
// (runCheck: a check that throws fails open, or denies when marked closed).
export function runHooks(checks: Record<string, CheckEntry>): void {
  const [event = "", ...named] = process.argv.slice(2);
  const names = named.length ? named : Object.keys(checks).filter((n) => checks[n].events.includes(event));
  const raw = readStdin();
  let payload: Payload = {};
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) payload = v as Payload;
  } catch {
    // not JSON: every field reads empty, as jq's failed reads did
  }
  // godMode: the user's one switch that turns every gate off; read only when a gate is named (a throw reads as off).
  let god = false;
  try {
    god = names.some((n) => checks[n]?.gate) && at(akConfig(text(payload.cwd) || shellPwd()), "godMode") === true;
  } catch {
    // off
  }
  const results = names.map((n): Result | undefined => {
    const c = checks[n];
    if (c?.gate && god) return undefined;
    return c ? runCheck(n, c, payload) : { err: `[agent-kit hook] unknown check: ${n}\n` };
  });
  const r = combine(results);
  if (r?.out) process.stdout.write(r.out);
  if (r?.err) process.stderr.write(r.err);
  process.exitCode = r?.code ?? 0;
}

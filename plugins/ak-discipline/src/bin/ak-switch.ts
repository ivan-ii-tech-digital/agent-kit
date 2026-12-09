// ak-switch: lists the hook switches (hooks.* of the kit config) or sets one in .agent-kit/config.local.json (you, this
// project); a team setting is a hand edit of .agent-kit/config.json. Needs no claude CLI.
// Usage: ak-switch                    list: NAME, VALUE, SOURCE, VALUES, then what it does
//        ak-switch <name> <value>     save hooks.<name> (a bare or hooks.-prefixed name; an old option id maps to it)
import * as fs from "node:fs";
import * as path from "node:path";
import {
  brokenAt,
  brokenWhy,
  envName,
  git,
  HOOKS,
  hookMode,
  isObj,
  loadConfig,
  OLD_SWITCHES,
  parseErrorAt,
  reportEnv,
  shellPwd,
  sourceLabel,
  switchWrites,
} from "../lib.ts";
import { out } from "./_kit-common.ts";

const stop = (m: string, code: number): never => {
  out(`${m}\n`);
  process.exit(code);
};
const args = process.argv.slice(2);
const cwd = shellPwd();
const L = loadConfig(cwd);
const top = git(["-C", cwd, "rev-parse", "--show-toplevel"]);
const root = L.dir ?? (top.status === 0 ? top.stdout.replace(/\n+$/, "") : "");
const { env, where } = reportEnv(root || cwd);
const values = (key: string) => (HOOKS.find((h) => h.key === key)?.values ?? []).join(", ");

if (args.length === 0) {
  const rows: string[][] = [["NAME", "VALUE", "SOURCE", "VALUES"]];
  const text: string[] = [""];
  for (const h of HOOKS) {
    const m = hookMode(h.key, L, env);
    rows.push([h.key, `"${m.mode}"`, sourceLabel(h.key, m.source, L, where), values(h.key)]);
    text.push(h.text);
  }
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
  out(`Hook switches (hooks.*) for ${root || cwd}\n\n`);
  rows.forEach((r, i) => {
    out(`${r.map((c, j) => (j < 3 ? c.padEnd(w[j]) : c)).join("  ")}\n`);
    if (text[i]) out(`    ${text[i]}\n`);
  });
  out("\nSet one: ak-switch <name> <value> saves it to\n.agent-kit/config.local.json (you, this project).\n");
  process.exit(0);
}

if (args.length !== 2) stop("usage: ak-switch [<name> <value>]", 2);
const [name, value] = args;
if (name === "godMode" || name === "allowSensitiveFiles" || name === "guardrails.allowSensitiveFiles")
  stop(`ak-switch: ${name} is not a hook switch; only you set it, by hand, in .agent-kit/config.local.json.`, 2);
const w = switchWrites(name, value);
if ("error" in w) {
  const key = name.replace(/^hooks\./, "");
  if (w.error === "value") {
    if (key === "sensitiveFiles" && value === "off")
      stop('ak-switch: sensitiveFiles takes on or strict, not "off". To let agents read and edit secret files, set "guardrails": { "allowSensitiveFiles": true } in .agent-kit/config.local.json.', 2);
    stop(`ak-switch: ${HOOKS.some((h) => h.key === key) ? `${key} takes ${values(key)}` : `${name} takes on or off`}, not "${value}".`, 2);
  }
  // a bare old name (careful): the key it became
  const old = OLD_SWITCHES.find((o) => o.old.slice(5).toLowerCase() === name.toLowerCase());
  if (old) stop(`ak-switch: "${name}" is now ${old.key}: ak-switch ${old.key} ${value}`, 2);
  stop(`ak-switch: no hook switch named "${name}". Names: ${HOOKS.map((h) => h.key).join(", ")}.`, 2);
}
const ok = w as Exclude<typeof w, { error: unknown }>;
if (!root) stop("ak-switch: no project here (no git repository); run it inside the project.", 1);

// The file to write: the local file the kit reads (the primary checkout's when this linked worktree has none). A link
// is followed only to a config.local.json in a .agent-kit folder, and the link stays a link.
const own = path.join(root, ".agent-kit", "config.local.json");
try {
  if (fs.lstatSync(own).isSymbolicLink() && !fs.existsSync(own))
    stop(".agent-kit/config.local.json is a link to a file that does not exist; fix or remove the link. Nothing was saved.", 1);
} catch {
  // no link
}
const file = L.localFile ?? own;
const shown = L.primary ? file : ".agent-kit/config.local.json";
let target = file;
let linked = false;
try {
  if (fs.lstatSync(file).isSymbolicLink()) {
    linked = true;
    try {
      target = fs.realpathSync(file);
    } catch {
      stop(`ak-switch: ${shown} is a link to a file that does not exist; fix or remove the link. Nothing was saved.`, 1);
    }
    if (path.basename(target) !== "config.local.json" || path.basename(path.dirname(target)) !== ".agent-kit")
      stop(`ak-switch: ${shown} is a link to a file that is no .agent-kit/config.local.json; nothing was saved.`, 1);
  }
} catch {
  // no file yet
}
let cfg: Record<string, unknown> = {};
let mode: number | undefined;
if (fs.existsSync(target)) {
  const s = fs.readFileSync(target, "utf8");
  mode = fs.statSync(target).mode & 0o777;
  if (s.trim() !== "") {
    let v: unknown;
    try {
      v = JSON.parse(s);
    } catch (e) {
      const at = brokenAt(parseErrorAt(e));
      stop(`ak-switch: ${shown} is not valid JSON${at ? ` (${at})` : ""}; fix it first. Nothing was saved.`, 1);
    }
    if (!isObj(v)) stop(`ak-switch: ${shown} ${brokenWhy({ file: target, reason: "type" })}; fix it first. Nothing was saved.`, 1);
    cfg = v as Record<string, unknown>;
  }
}
if (cfg.hooks !== undefined && !isObj(cfg.hooks)) stop(`ak-switch: "hooks" in ${shown} is not an object; fix it first. Nothing was saved.`, 1);
const hooks = (cfg.hooks ?? {}) as Record<string, unknown>;
for (const [k, v] of ok.writes) hooks[k] = v;
cfg.hooks = hooks;
fs.mkdirSync(path.dirname(target), { recursive: true });
const tmp = `${target}.tmp-${process.pid}`;
fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, mode === undefined ? {} : { mode });
fs.renameSync(tmp, target);

for (const [k, v] of ok.writes) out(`hooks.${k} = "${v}" saved in ${shown} (you, this project). It applies from the next tool call.\n`);
if (ok.old) out(`ak-switch: ${ok.old} is an old option name; saved as ${ok.writes.map(([k]) => `hooks.${k}`).join(" and ")}. Use the new name from the next release.\n`);
if (linked || L.primary) out(`${shown} is shared: the value applies to every worktree of this checkout.\n`);
for (const [k] of ok.writes) {
  const e = envName(k);
  if (env[e] && hookMode(k, L, env).source.layer === "env") out(`${e}=${env[e]} in ${where[e] ?? "shell"} still wins over this; remove it there.\n`);
}
const after = loadConfig(cwd);
if (after.config.godMode === true) out(`godMode is on in .agent-kit/${after.local?.godMode === true ? "config.local.json" : "config.json"}: this switch has no effect until it is off.\n`);
if (!L.primary && git(["-C", root, "check-ignore", "-q", ".agent-kit/config.local.json"]).status !== 0)
  out(".agent-kit/config.local.json is not in .gitignore: add it, or it will be committed.\n");

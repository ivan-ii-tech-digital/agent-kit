// ak-config <jq-filter>: the filter over the effective kit config (kit default, .agent-kit/config.json,
// config.local.json, old names read under the new ones), found walking up from $PWD; nothing for a null result.
// ak-config --explain [<key prefix>]: every key, its value and where it comes from (needs no jq).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import {
  accepted,
  at,
  brokenWhy,
  envName,
  HOOKS,
  hookMode,
  isObj,
  KEYS,
  KIT_DEFAULT,
  loadConfig,
  type Loaded,
  normpath,
  oldNamesInUse,
  OLD_KEYS,
  onPath,
  reportEnv,
  shellPwd,
  shownKey,
  sourceLabel,
} from "../lib.ts";

const args = process.argv.slice(2);
const usage = (): never => {
  process.stderr.write("usage: ak-config <jq-filter> | ak-config --explain [<key prefix>]\n");
  process.exit(2);
};

// cell(v): a value as the VALUE column shows it — compact JSON (text quoted), "<n> entries" for a map or a list of
// objects, cut at 22 characters with ASCII "...".
function cell(v: unknown): string {
  if (v === undefined) return "not set";
  const n = isObj(v) ? Object.keys(v).length : Array.isArray(v) && v.some((x) => x !== null && typeof x === "object") ? v.length : -1;
  const s = n >= 0 ? `${n} ${n === 1 ? "entry" : "entries"}` : JSON.stringify(v);
  return s.length > 22 ? `${s.slice(0, 19)}...` : s;
}

function explain(prefix: string | undefined): number {
  const cwd = shellPwd();
  const L = loadConfig(cwd);
  const root = L.dir ?? L.top ?? cwd;
  const { env, where } = reportEnv(root);
  const kitDir = L.dir ? `${normpath(L.dir)}/.agent-kit/` : undefined;
  const rel = (f: string | undefined): string => (f && kitDir && normpath(f).startsWith(kitDir) ? normpath(f).slice(kitDir.length) : (f ?? ""));
  const localLabel = L.primary ? `config.local.json (primary checkout ${L.primary})` : "config.local.json";
  const label = (layer: "local" | "main"): string => (layer === "local" ? localLabel : "config.json");
  const envLabel = (name: string): string => `env ${name} (${where[name] ?? "shell"})`;

  // rows: [key, value, source, notes]
  const rows: [string, string, string, string[]][] = [];
  const god = L.config.godMode === true;
  for (const h of HOOKS) {
    const m = hookMode(h.key, L, env);
    const src = (x: typeof m.source): string => sourceLabel(h.key, x, L, where);
    let source = src(m.source);
    for (const i of m.invalid) {
      const at = i.layer === "env" ? envLabel(envName(h.key)) : `.agent-kit/${label(i.layer)}`;
      source += ` (invalid ${JSON.stringify(i.value)} in ${at} ignored; use ${accepted(h.key)})`;
    }
    const notes: string[] = [];
    // the next layer below the winner, when one is set there too
    if (m.source.layer === "env") {
      const below = hookMode(h.key, L, Object.fromEntries(Object.entries(env).filter(([k]) => k !== envName(h.key))));
      notes.push(`- over: "${below.mode}", ${src(below.source)}`);
    } else if (m.source.layer === "local" && isObj(at(L.main, "hooks")) && (at(L.main, "hooks") as Record<string, unknown>)[h.key] !== undefined)
      notes.push(`- over: ${JSON.stringify(at(L.main, "hooks", h.key))}, config.json`);
    let value = `"${m.mode}"`;
    if (god && h.gate) {
      source = `godMode (configured: "${m.mode}", ${source})`;
      value = '"off"';
    } else if (god && h.key === "weakenedTests" && m.mode === "strict") notes.push('- godMode: "strict" acts as "on" (report only)');
    else if (god) notes.push("- godMode leaves notices running");
    const idle: Record<string, boolean> = {
      devServers: at(L.config, "guardrails", "devServers", "commands") === undefined,
      postEditChecks: at(L.config, "qualityGates", "postEdit") === undefined,
      endOfTurnChecks:
        at(L.config, "qualityGates", "endOfTurn") === undefined &&
        at(L.config, "qualityGates", "formatCheck") === undefined &&
        at(L.config, "guardrails", "devServers", "ports") === undefined,
      protectedConfigs: at(L.config, "guardrails", "protectedConfigs") === undefined,
    };
    const data: Record<string, string> = {
      devServers: "guardrails.devServers.commands",
      postEditChecks: "qualityGates.postEdit",
      endOfTurnChecks: "qualityGates.endOfTurn",
      protectedConfigs: "guardrails.protectedConfigs",
    };
    if (!god && m.mode === "on" && idle[h.key]) notes.push(`- idle: ${data[h.key]} not set`);
    rows.push([`hooks.${h.key}`, value, source, notes]);
  }
  const detected: Record<string, string> = {
    "git.branches.development": "detected at run time: ak-git-sync --print-config",
    "git.branches.production": '"main" where needed',
    "git.forge": "detected from origin",
  };
  const has = (o: unknown, k: string): boolean => at(o, ...k.split(".")) !== undefined;
  const leafRow = (key: string): [string, string, string, string[]] => {
    const ks = key.split(".");
    const v = at(L.config, ...ks);
    const old = OLD_KEYS.find(([, now]) => now === key)?.[0];
    const oldIn = (o: unknown) => !!old && has(o, old) && !has(L.local, key) && !has(L.main, key);
    let source = "";
    const notes: string[] = [];
    if (has(L.local, key)) {
      source = localLabel;
      if (has(L.main, key)) notes.push(`- over: ${cell(at(L.main, ...ks))}, config.json`);
    } else if (has(L.main, key)) source = "config.json";
    else if (oldIn(L.local)) source = `${localLabel} (old name ${old})`;
    else if (oldIn(L.main)) source = `config.json (old name ${old})`;
    else if (has(KIT_DEFAULT, key)) source = "kit default";
    else if (v === undefined) source = detected[key] ?? "";
    return [key, cell(v), source, notes];
  };
  rows.unshift(leafRow("godMode"));
  for (const key of KEYS) {
    if (key === "godMode" || key.startsWith("hooks.")) continue;
    rows.push(leafRow(key));
    if (key === "teams.useOrca")
      for (const wf of Object.keys(isObj(L.config.teams) ? L.config.teams : {}).filter((k) => k !== "useOrca").sort()) rows.push(leafRow(`teams.${wf}`));
  }
  // KEYS order: godMode, hooks.*, the rest
  const order = (k: string) => (k === "godMode" ? 0 : k.startsWith("hooks.") ? 1 : 2);
  rows.sort((a, b) => order(a[0]) - order(b[0]));

  let shown = rows;
  if (prefix !== undefined) {
    const p = prefix.replace(/^\.+|\.+$/g, "");
    shown = rows.filter(([k]) => k === p || k.startsWith(`${p}.`));
    if (!shown.length) {
      process.stderr.write(`ak-config: no config key starts with "${prefix}". Keys: ak-config --explain\n`);
      return 2;
    }
  }

  const out: string[] = [`Effective agent-kit config for ${root}`, "Order, later wins: kit default, .agent-kit/config.json,"];
  out.push(`  ${L.primary ? `${L.primary}/.agent-kit/config.local.json` : ".agent-kit/config.local.json"}, HOOK_* env, godMode`, "");
  if (god) {
    const from = at(L.local, "godMode") === true ? L.localFile : L.mainFile;
    let link = false;
    try {
      link = !!from && fs.lstatSync(from).isSymbolicLink();
    } catch {
      // gone
    }
    out.push(`WARNING: godMode is on: "godMode": true in ${from && L.primary && from === L.localFile ? from : `.agent-kit/${rel(from)}`}${link ? " (linked into every worktree of this checkout)" : ""}.`);
    out.push("Every guard and check that denies, asks or blocks is off. Agents run without them.", "");
  }
  for (const b of L.broken) out.push(`${kitDir && normpath(b.file).startsWith(kitDir) ? `.agent-kit/${rel(b.file)}` : b.file} ${brokenWhy(b)}: ignored until fixed.`);
  if (!L.main && !L.local && !L.broken.length) out.push("No .agent-kit/config.json or config.local.json: kit defaults only.");
  if (L.broken.length || (!L.main && !L.local)) out.push("");
  const table: [string, string, string][] = [["KEY", "VALUE", "SOURCE"], ...shown.map(([k, v, s]) => [shownKey(k), v, s] as [string, string, string])];
  const w0 = Math.max(...table.map((r) => r[0].length));
  const w1 = Math.max(...table.map((r) => r[1].length));
  const line = (r: [string, string, string]) => `${r[0].padEnd(w0)}  ${r[1].padEnd(w1)}  ${r[2]}`.replace(/ +$/, "");
  out.push(line(table[0]));
  for (const [k, v, s, notes] of shown) {
    out.push(line([shownKey(k), v, s]));
    for (const n of notes) out.push(`    ${n}`);
  }
  const old = oldNamesInUse(L, env);
  out.push("", `${old.length ? `Old names in use: ${old.length} (/kit-doctor names the new ones). ` : ""}Cut values (...): ak-config '.<key>' prints one whole.`);
  process.stdout.write(`${out.join("\n")}\n`);
  return 0;
}

if (args[0] === "--explain") {
  if (args.length > 2) usage();
  process.exit(explain(args[1]));
}
if (args.length !== 1) usage();
if (!onPath("jq")) {
  process.stderr.write("ak-config: jq required\n");
  process.exit(1);
}
const L: Loaded = loadConfig(shellPwd());
spawnSync("jq", ["-r", `(${args[0]}) // empty`], { input: JSON.stringify(L.config), stdio: ["pipe", "inherit", "ignore"] }); // a failing filter prints nothing, exit 0

// Hook decision-table runner (scripts/run-hook-fixtures.ts): pipes each tests/hooks/<plugin>/<hook>/[<group>/]<case>.json
// payload to its hook, ported check or bin and compares the decision with .expect; fixture format in tests/README.md.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { cp, rm } from "node:fs/promises";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { envName, bashBin, HOOKS } from "../../plugins/ak-guard/src/lib.ts";
import { fakeBin } from "./fakes.ts";
import { gitEnv, gitPath, jobs, pool, tempDir } from "./harness.ts";

export type CaseOpts = { root: string };
export type Decision = "deny" | "ask" | "block" | "pass";
export type CaseResult = { label: string; status: "PASS" | "FAIL" | "SKIP"; detail: string; decision?: Decision };
type Fixture = Record<string, any>;

const KEYS = ["hook", "setup", "config", "localConfig", "env", "payload", "expect", "reasonContains", "noContext", "shown", "shownLacks", "description", "sweep", "os", "writes"];
const DECISIONS = ["deny", "ask", "block", "pass"];
const OS = process.platform === "darwin" ? "darwin" : "linux";
/** AK_HOOK_TIMEOUT in seconds; anything but a positive number means 60; at most 2147483 (the longest Node timer). */
export const hookTimeout = (v: string | undefined) => (Number(v) > 0 ? Math.min(Number(v), 2147483) : 60);
const TIMEOUT_S = hookTimeout(process.env.AK_HOOK_TIMEOUT);
const USAGE = "usage: run-hook-fixtures.ts [--root DIR] [--self-test | --mutate | --red-on-base REF] [case.json | dir ...]";

const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** jq's `a // b`: null and false fall through. */
const alt = (v: unknown, d: unknown): any => (v === undefined || v === null || v === false ? d : v);
const isObj = (v: unknown): v is Fixture => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrs = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
const chomp = (s: string) => s.replace(/\n+$/, "");
const str = (v: unknown) => chomp(typeof v === "string" ? v : JSON.stringify(v));
const tail3 = (s: string) => s.split(/(?<=\n)/).slice(-3).join("").replaceAll("\n", " "); // tail -n 3 | tr '\n' ' '
const short = (s: string) => `${s}\n`.slice(0, 300).replaceAll("\n", " "); // head -c 300 <<<"$s" | tr '\n' ' '

let GEN = "";
/**
 * Runner-made files, once per process: node stubs first on every case's PATH — a gh
 * that fails unless the case's AK_TEST_GH names a canned sh script, and the timeout and setsid shims, so no case needs
 * coreutils or util-linux.
 */
function gen(): string {
  if (GEN) return GEN;
  // before tempDir's handlers, which exit: an interrupt stops the setups and hooks still running (they are detached)
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => stopGroups([...live]));
  GEN = tempDir("ak-hookgen");
  const stubs = join(GEN, "stub-bin");
  const shim = (n: string) => `import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "shims", `${n}.ts`)).href)});`;
  const gh = `const g = process.env.AK_TEST_GH;
if (g) process.exit(require("child_process").spawnSync("sh", [g, ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1);
process.stderr.write("gh: not available in hook tests\\n");
process.exit(1);`;
  for (const [n, js] of [["gh", gh], ["timeout", shim("timeout")], ["setsid", shim("setsid")]] as const) fakeBin(stubs, n, js);
  return GEN;
}

function walk(d: string): string[] {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".json") && e.isFile() ? [join(d, e.name)] : []));
}

/** The fixture files to run: every *.json under each target folder (sorted bytewise per folder), each target file; missing targets drop out. */
export function loadCases(root: string, targets: string[]): string[] {
  if (!targets.length) return existsSync(join(root, "tests/hooks")) ? walk(join(root, "tests/hooks")).sort(bytewise) : [];
  return targets.map((t) => resolve(t)).flatMap((t) => (!existsSync(t) ? [] : statSync(t).isDirectory() ? walk(t).sort(bytewise) : [t]));
}

function invalid(fx: unknown): boolean {
  if (!isObj(fx)) return true;
  const os = alt(fx.os, ["linux"]);
  return !(
    typeof fx.hook === "string" && isObj(fx.payload) && DECISIONS.includes(fx.expect) &&
    isStrs(alt(fx.setup, [])) && isObj(alt(fx.env, {})) && Object.values(alt(fx.env, {})).every((v) => typeof v === "string") &&
    isObj(alt(fx.config, {})) && isObj(alt(fx.localConfig, {})) && typeof alt(fx.reasonContains, "") === "string" &&
    typeof alt(fx.sweep, false) === "boolean" && typeof alt(fx.noContext, false) === "boolean" &&
    (!("shown" in fx) || typeof fx.shown === "string" || fx.shown === false) && isStrs(alt(fx.shownLacks, [])) && isStrs(alt(fx.writes, [])) &&
    Array.isArray(os) && os.length > 0 && os.every((o: unknown) => ["linux", "darwin"].includes(o as string)) &&
    Object.keys(fx).every((k) => KEYS.includes(k))
  );
}

// {{UID}}: the runner's user id (a user that always owns processes this session did not start)
const UID = String(process.getuid!());
const subst = (v: unknown, proj: string): any =>
  typeof v === "string" ? v.split("{{PROJ}}").join(proj).split("{{UID}}").join(UID) : Array.isArray(v) ? v.map((x) => subst(x, proj)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, subst(x, proj)])) : v;

/** The hook entries of a plugin's hooks/hooks.json, in file order; none when it is missing or unreadable. */
function hookEntries(pluginRoot: string): { command?: unknown; args?: unknown }[] {
  let hooks: Record<string, any>;
  try {
    hooks = JSON.parse(readFileSync(join(pluginRoot, "hooks/hooks.json"), "utf8")).hooks ?? {};
  } catch {
    return [];
  }
  return Object.values(hooks).flatMap((groups) => (Array.isArray(groups) ? groups : []).flatMap((g: any) => g?.hooks ?? []));
}

/** A hook entry's `node ".../hooks/main.mjs" <event> <check>...` words; [] for any other command. */
function mainWords(h: { command?: unknown; args?: unknown }): string[] {
  const w: string[] = Array.isArray(h?.args) ? [String(h.command), ...h.args.map(String)] : String(h?.command ?? "").split(" ");
  return w.length > 3 && w[0] === "node" && /\/hooks\/main\.mjs"?$/.test(w[1]!) ? w : [];
}

/** Events whose hooks.json command is `node ".../hooks/main.mjs" <event> ... <check>`, first registration first (bash ts_events). */
function tsEvents(pluginRoot: string, check: string): string[] {
  const out: string[] = [];
  for (const w of hookEntries(pluginRoot).map(mainWords)) if (w.slice(3).includes(check) && !out.includes(w[2]!)) out.push(w[2]!);
  return out;
}

/** A bin's TypeScript source: plugins/<p>/bin/<n> -> plugins/<p>/src/bin/<n>.ts. */
function tsSrc(bin: string): string {
  return `${dirname(dirname(bin))}/src/bin/${basename(bin)}.ts`;
}

/** A fixture's hook id: a check's source (plugins/<p>/src/hooks/<c>.ts) or a bin (plugins/<p>/bin/<n>). */
const HOOK_ID = /^plugins\/[^/]+\/src\/hooks\/[^/]+\.ts$/;

/**
 * cmd with stdin from a file (or none) and stdout+stderr to files, as bash redirects: a detached child holding them never
 * stalls the run. cmd leads its own process group (POSIX), whose id goes to `groups`: the case kills it at the end.
 * After timeoutS the group is killed and the code is 124.
 */
function exec(cmd: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; stdin?: string; out: string; err: string; groups: number[]; timeoutS?: number }): Promise<number> {
  const outFd = openSync(o.out, "w");
  const errFd = o.err === o.out ? outFd : openSync(o.err, "w");
  const fds = [o.stdin ? openSync(o.stdin, "r") : "ignore", outFd, errFd] as const;
  return new Promise((done) => {
    let timedOut = false;
    let ended = false;
    const c = spawn(cmd, args, { cwd: o.cwd, env: o.env, stdio: [...fds], detached: true });
    if (c.pid) o.groups.push(c.pid), live.add(c.pid);
    const timer = o.timeoutS ? setTimeout(() => { timedOut = true; stopGroups([c.pid!]); }, o.timeoutS * 1000) : undefined;
    const finish = (code: number) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      for (const fd of new Set(fds)) if (typeof fd === "number") closeSync(fd);
      done(timedOut ? 124 : code);
    };
    c.on("error", () => finish(127));
    c.on("exit", (code) => finish(code ?? 128));
  });
}

/** One fixture file: validation, folder check, setup, the hook, the decision (bash run_case). */
export async function runCase(file: string, opts: CaseOpts): Promise<CaseResult> {
  let fx: unknown;
  try {
    fx = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    fx = undefined;
  }
  return runFixture(fx, file, label(file, opts.root), opts, true);
}

const label = (f: string, root: string) => (f.startsWith(root + "/") ? f.slice(root.length + 1) : f);

/** io: the generated entry cases' stdin file (instead of the payload) and the hook's PATH. */
async function runFixture(fx: unknown, file: string, rel: string, { root }: CaseOpts, folderCheck: boolean, io: { stdin?: string; path?: string } = {}): Promise<CaseResult> {
  const fail = (detail: string, decision?: Decision): CaseResult => ({ label: rel, status: "FAIL", detail, decision });
  if (invalid(fx)) return fail(`invalid fixture: needs hook, payload, expect (deny|ask|block|pass); allowed keys ${JSON.stringify(KEYS)}`);
  const f = fx as Fixture;
  const hook: string = f.hook;
  const event = typeof f.payload.hook_event_name === "string" ? f.payload.hook_event_name : "";
  if (Array.isArray(f.os) && !f.os.includes(OS)) return { label: rel, status: "SKIP", detail: `runs on ${f.os.join(" ")} only` };

  const hooksDir = join(root, "tests/hooks") + "/";
  if (folderCheck && file.startsWith(hooksDir)) {
    const sub = file.slice(hooksDir.length);
    const plugin = sub.split("/")[0]!;
    const folder = (sub.includes("/") ? sub.slice(sub.indexOf("/") + 1) : sub).split("/")[0]!;
    const base = hook.split("/").pop()!.replace(/\.ts$/, "").replace(/^ak-/, "");
    if (!hook.startsWith(`plugins/${plugin}/src/hooks/`) && !hook.startsWith(`plugins/${plugin}/bin/`))
      return fail(`fixture folder expects a hook under plugins/${plugin}/{src/hooks,bin}/, case names ${hook}`);
    if (base !== folder) return fail(`fixture folder ${folder} expects a hook named ${folder}, case names ${hook}`);
  }

  // entry: a TypeScript check through hooks/main.mjs (for the payload's event when registered for it), a node bin, else bash <hook>
  const hookAbs = join(root, hook);
  const pluginRoot = join(root, hook.split("/").slice(0, 2).join("/"));
  if (!existsSync(pluginRoot) || !statSync(pluginRoot).isDirectory()) return fail(`hook not found: ${hook}`);
  const check = basename(hook, ".ts");
  const isFile = existsSync(hookAbs) && statSync(hookAbs).isFile();
  let entry: string[];
  let src = hookAbs;
  if (HOOK_ID.test(hook)) {
    const events = tsEvents(pluginRoot, check);
    const main = join(pluginRoot, "hooks/main.mjs");
    if (!isFile || !existsSync(main) || !events.length) return fail(`hook not found: ${hook}, its hooks/main.mjs and a hooks.json entry that runs ${check}`);
    entry = [process.execPath, main, events.includes(event) ? event : events[0]!, check];
  } else if (/^plugins\/.*\/bin\//.test(hook) && isFile && /^#!.*node/.test(readFileSync(hookAbs, "utf8").split("\n", 1)[0]!)) {
    entry = [process.execPath, hookAbs];
    src = join(root, tsSrc(hook));
  } else {
    if (!isFile) return fail(`hook not found: ${hook}`);
    entry = [bashBin(), hookAbs];
  }

  const work = mkdtempSync(join(gen(), "case."));
  const groups: number[] = [];
  try {
    const proj = join(work, "proj");
    const tmp = join(work, "tmp");
    const home = join(work, "home");
    for (const d of [proj, tmp, home]) mkdirSync(d, { recursive: true });
    writeFileSync(join(work, "gitconfig"), "");
    // Sealed: only these variables, a fresh HOME per case (bash:355-361)
    const base: NodeJS.ProcessEnv = {
      PATH: `${join(gen(), "stub-bin")}${delimiter}${gitPath()}`, HOME: home, LANG: "C.UTF-8", TMPDIR: tmp, SHELL: "/bin/bash",
      CLAUDE_CODE_TMPDIR: join(work, "claude-tmp"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(work, "gitconfig"),
      GIT_AUTHOR_NAME: "agent-kit-test", GIT_AUTHOR_EMAIL: "agent-kit-test@example.invalid",
      GIT_COMMITTER_NAME: "agent-kit-test", GIT_COMMITTER_EMAIL: "agent-kit-test@example.invalid",
      CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PLUGIN_DATA: join(work, "plugin-data"),
    };
    const caseEnv: Record<string, string> = subst(alt(f.env, {}), proj);
    for (const k of Object.keys(caseEnv)) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) return fail(`bad env name: ${k}`);

    const log = join(work, "setup.log");
    for (const cmd of subst(alt(f.setup, []), proj) as string[]) {
      // the baseline PATH even when env sets one, so setup can build the PATH a case names
      const rc = await exec(bashBin(), ["-c", cmd], { cwd: proj, env: { ...base, ...caseEnv, PATH: base.PATH }, out: log, err: log, groups });
      if (rc !== 0) return fail(`setup failed: ${cmd} :: ${tail3(readFileSync(log, "utf8"))}`);
    }
    if ("config" in f || "localConfig" in f) mkdirSync(join(proj, ".agent-kit"), { recursive: true });
    if ("config" in f) writeFileSync(join(proj, ".agent-kit/config.json"), JSON.stringify(f.config, null, 2) + "\n");
    if ("localConfig" in f) writeFileSync(join(proj, ".agent-kit/config.local.json"), JSON.stringify(f.localConfig, null, 2) + "\n");
    writeFileSync(join(work, "payload.json"), JSON.stringify(subst(f.payload, proj)) + "\n");

    const homeBefore = snap(home);
    const tmpBefore = new Set(snap(tmp));
    const [so, se] = [join(work, "stdout"), join(work, "stderr")];
    const rc = await exec(entry[0]!, entry.slice(1), { cwd: proj, env: { ...base, ...caseEnv, ...(io.path ? { PATH: io.path } : {}) }, stdin: io.stdin ?? join(work, "payload.json"), out: so, err: se, groups, timeoutS: TIMEOUT_S });
    const homeAfter = snap(home);
    const changed = [...homeAfter.filter((l) => !homeBefore.includes(l)), ...homeBefore.filter((l) => !homeAfter.includes(l))][0];
    if (changed !== undefined) return fail(`hook changed $HOME: ${changed.split("\t")[0]}`);
    // A hook writes only under ${TMPDIR}, and there only what its header's writes: names (or below it)
    const res = writesRes(src);
    const wrote = snap(tmp).filter((l) => !tmpBefore.has(l)).sort(bytewise).map((l) => l.split("\t")[0]!);
    for (const p of wrote) {
      let q = p;
      while (!res.some((r) => r.test(q)) && q.includes("/")) q = q.slice(0, q.lastIndexOf("/"));
      if (!res.some((r) => r.test(q))) return fail(`hook left \${TMPDIR}/${p}, which its header's writes: does not name`);
    }
    // "writes": what a recording hook (decision always pass) must leave, so a fix to it can have a red fixture
    const unwritten = (alt(f.writes, []) as string[]).find((w) => !wrote.some((p) => writesRe(w).test(p)));
    if (unwritten !== undefined) return fail(`hook did not write \${TMPDIR}/${unwritten}`);

    const out = readFileSync(so, "utf8");
    const err = readFileSync(se, "utf8");
    let got: Decision;
    let reason = "";
    let shown = "";
    if (rc === 2) got = "block";
    else if (rc !== 0) return fail(`hook exited ${rc} (only 0 and 2 are decisions) :: ${tail3(err)}`);
    else if (/^(SessionStart|UserPromptSubmit)$/.test(event) && !out.replace(/[ \t\r\n]/g, "").startsWith("{")) {
      // only these events take plain-text stdout (it becomes context); anything else must be one JSON object
      got = "pass";
      reason = chomp(out);
    } else {
      let o: unknown = {};
      if (out.trim()) {
        try {
          o = JSON.parse(out);
        } catch {
          o = undefined;
        }
      }
      if (!isObj(o)) return fail(`stdout must be empty or one JSON object, got: ${out.slice(0, 120).replaceAll("\n", " ")}`);
      const h = o.hookSpecificOutput;
      got = ["deny", "ask"].includes(h?.permissionDecision) ? h.permissionDecision : o.decision === "block" ? "block" : "pass";
      reason = str(alt(h?.permissionDecisionReason, alt(h?.additionalContext, alt(o.reason, alt(o.systemMessage, "")))));
      shown = str(alt(o.systemMessage, ""));
    }
    const ctx = reason;
    reason = `${reason}\n${chomp(err)}`;
    const want = chomp(alt(f.reasonContains, ""));
    const lacks = (alt(f.shownLacks, []) as string[]).find((t) => t && shown.includes(t));
    if (got !== f.expect) return fail(`expected ${f.expect}, got ${got} :: ${short(reason)}`, got);
    if (f.noContext === true && ctx) return fail(`decision ${got}, but noContext and the hook added: ${short(ctx)}`, got);
    if (want && !reason.includes(want)) return fail(`decision ${got}, but reason lacks '${want}' :: ${short(reason)}`, got);
    if (f.shown === false && shown) return fail(`decision ${got}, but shown is false and the hook showed: ${short(shown)}`, got);
    if (typeof f.shown === "string" && f.shown && !shown.includes(chomp(f.shown))) return fail(`decision ${got}, but the systemMessage lacks '${f.shown}' :: ${short(shown)}`, got);
    if (lacks) return fail(`decision ${got}, but the systemMessage shows '${lacks}' :: ${short(shown)}`, got);
    return { label: rel, status: "PASS", detail: got, decision: got };
  } finally {
    stopGroups(groups);
    // async: a sync delete stalls the other cases' processes
    await rm(work, { recursive: true, force: true }).catch(() => (ownerWritable(work), rm(work, { recursive: true, force: true })));
  }
}

/** A case may leave a read-only folder (chmod a-w): give the owner its bits back so the case tree can be deleted. */
function ownerWritable(d: string): void {
  try {
    const st = lstatSync(d);
    if (!st.isDirectory()) return;
    chmodSync(d, st.mode | 0o700);
    for (const n of readdirSync(d)) ownerWritable(join(d, n));
  } catch {
    // gone or not ours: the delete reports what is left
  }
}

/** Process groups of setups and hooks not yet stopped, for an interrupt. */
const live = new Set<number>();
const alive = (g: number) => { try { process.kill(-g, 0); return true; } catch { return false; } };

/**
 * Stops the case's process groups: SIGTERM (the timeout and setsid shims pass it on to their command's group), up to
 * 500 ms for them to go, then SIGKILL.
 * ponytail: on POSIX a group id freed during the case could be reused by then too; pids wrap far slower than a case runs.
 */
export function stopGroups(groups: number[]): void {
  for (const g of groups) live.delete(g);
  for (const g of groups) try { process.kill(-g, "SIGTERM"); } catch { /* gone */ }
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 20 && groups.some(alive); i++) Atomics.wait(nap, 0, 0, 25);
  for (const g of groups) if (alive(g)) try { process.kill(-g, "SIGKILL"); } catch { /* gone */ }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The `writes: ${TMPDIR}/…` entries on lines 2-4 of a hook's source, as patterns for paths relative to $TMPDIR:
 * <name> and [optional] parts match anything, {a,b} either word (bash writes_globs). None: the hook may write nothing there.
 */
function writesRes(src: string): RegExp[] {
  let head: string[];
  try {
    head = readFileSync(src, "utf8").split("\n").slice(1, 4);
  } catch {
    return [];
  }
  const l = head.find((x) => x.includes("writes:"));
  if (l === undefined) return [];
  return l.replace(/.*writes: */, "").replace(/ [a-z]*:.*/, "").split(", ").filter((e) => e.startsWith("${TMPDIR}/")).map((e) =>
    writesRe(e.slice("${TMPDIR}/".length)));
}

/** One writes: entry relative to $TMPDIR as a pattern: <name> and [optional] parts match anything, {a,b} either word. */
function writesRe(e: string): RegExp {
  return new RegExp(`^${e.replace(/(<[^>]*>|\[[^\]]*\])|\{([^}]*)\}|([^])/g, (_, any, alts, ch) =>
    any ? ".*" : alts !== undefined ? `(?:${alts.split(",").map(esc).join("|")})` : esc(ch))}$`, "s");
}

/** One line per entry below d: type, size and mtime, so a rewrite shows. */
function snap(d: string, pre = ""): string[] {
  return readdirSync(join(d, pre), { withFileTypes: true }).flatMap((e) => {
    const p = pre ? `${pre}/${e.name}` : e.name;
    if (e.isDirectory()) return [`${p}\td`, ...snap(d, p)];
    const s = statSync(join(d, p), { throwIfNoEntry: false });
    return [`${p}\t${e.isSymbolicLink() ? "l" : "f"}\t${s?.size}\t${s?.mtimeMs}`];
  });
}

/** Sweeps ("sweep": true): the harmless rewrites of the Bash command (bash jq_sweep); one equal to the command is skipped. */
function sweeps(fx: Fixture): [string, string][] {
  const c: string = fx.payload.tool_input.command;
  const d = alt(fx.payload.cwd, "{{PROJ}}");
  const val = /(?<f>(^|\s)-[A-Za-z-]+\s+)(?<v>[A-Za-z0-9_./:=@+][A-Za-z0-9_./:=@+-]*)(?=\s|$)/g;
  const q = (s: string) => (...m: any[]) => `${m.at(-1).f}${s}${m.at(-1).v}${s}`;
  const out: [string, string][] = [["name-prefix", `AK_SWEEP=1 ${c}`], ["spaces", `  ${c.replaceAll(" ", "   ")}  `], ["tabs", c.replaceAll(" ", "\t")], ["cd-same-dir", `cd ${d} && ${c}`]];
  if (!/["']/.test(c)) out.push(["double-quotes", c.replace(val, q('"'))], ["single-quotes", c.replace(val, q("'"))]);
  else if (!c.includes("'")) out.push(["swap-quotes", c.replaceAll('"', "'")]);
  else if (!c.includes('"')) out.push(["swap-quotes", c.replaceAll("'", '"')]);
  return out.filter(([, v]) => v !== c);
}

/** A fixture file's results: the case, then each sweep rewrite as its own case. */
async function fixture(file: string, opts: CaseOpts): Promise<CaseResult[]> {
  const res = [await runCase(file, opts)];
  let fx: any;
  try {
    fx = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return res;
  }
  if (fx?.sweep !== true) return res;
  const rel = label(file, opts.root);
  if (typeof fx.payload?.tool_input?.command !== "string")
    return [...res, { label: rel, status: "FAIL", detail: '"sweep": true needs a Bash payload (.payload.tool_input.command)' }];
  const { sweep: _, ...rest } = fx;
  for (const [name, cmd] of sweeps(fx))
    res.push(await runFixture({ ...rest, payload: { ...rest.payload, tool_input: { ...rest.payload.tool_input, command: cmd } } }, file, `${rel} [sweep ${name}]`, opts, false));
  return res;
}

/** HOOK_* switch names in a file, _STRICT ones left out, sorted (bash: grep -oE '\bHOOK_[A-Z0-9_]+' | grep -v _STRICT | sort -u). */
const switches = (text: string) => [...new Set(text.match(/\bHOOK_[A-Z0-9_]+/g) ?? [])].filter((s) => !s.endsWith("_STRICT")).sort(bytewise);
/**
 * The hooks.<key> switches a file reads (`hookMode("<key>"` calls), sorted; a key whose accepted values (the lib's
 * HOOKS row) hold no "off" needs no off case.
 */
const hookKeys = (text: string) =>
  [...new Set([...text.matchAll(/\bhookMode\(\s*"([A-Za-z0-9]+)"/g)].map((m) => m[1]!))]
    .filter((k) => HOOKS.find((h) => h.key === k)?.values.includes("off") ?? true)
    .sort(bytewise);
/** A pass case that turns hooks.<key> off: in config, localConfig or its HOOK_<NAME> env. */
const offCase = (c: Fixture, k: string) =>
  [c.config, c.localConfig].some((f) => isObj(f) && isObj(f.hooks) && f.hooks[k] === "off") || (isObj(c.env) && c.env[envName(k)] === "off");
const read = (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };

/**
 * Every hook coverage looks at, as bash check_coverage: each TypeScript check hooks/main.mjs runs, then each hooks.json
 * command under bin/ (ak-git's SessionStart upkeep).
 */
function coverageHooks(root: string): string[] {
  const dirs = (d: string) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(bytewise) : []);
  const plugins = dirs(join(root, "plugins")).map((p) => join(root, "plugins", p));
  const checks = plugins.flatMap((p) => hookEntries(p).map(mainWords).flatMap((w) => w.slice(3).map((c) => `plugins/${basename(p)}/src/hooks/${c}.ts`)));
  const out = [...new Set(checks)].sort(bytewise).map((h) => join(root, h));
  for (const p of plugins) {
    const bins = hookEntries(p).map((h) => String(Array.isArray(h?.args) ? (h.args[0] ?? "") : (h?.command ?? "")))
      .map((c) => /^"?\$\{CLAUDE_PLUGIN_ROOT\}\/(bin\/[^" ]*)/.exec(c)?.[1]).filter((b): b is string => !!b);
    for (const b of [...new Set(bins)].sort(bytewise)) if (existsSync(join(p, b)) && statSync(join(p, b)).isFile()) out.push(join(p, b));
  }
  return out;
}

/**
 * One hook's entry checks (it fails open on empty stdin and on a > 64 KB payload with every switch
 * off), then its fixture coverage (bash cover_hook).
 */
async function coverHook(hook: string, opts: CaseOpts): Promise<CaseResult[]> {
  const { root } = opts;
  const rel = label(hook, root);
  const base = basename(hook, ".ts").replace(/^ak-/, "");
  const plugin = rel.split("/")[1]!;
  const src = /\/bin\//.test(rel) && /^#!.*node/.test(read(hook).split("\n", 1)[0]!) ? join(root, tsSrc(rel)) : hook;

  const small = { hook: rel, expect: "pass", payload: { hook_event_name: "PreToolUse", session_id: "entry", tool_name: "Write", tool_input: { file_path: "{{PROJ}}/x.txt", content: "x" }, cwd: "{{PROJ}}" } };
  const offs = [...switches(read(src)), ...hookKeys(read(src)).map(envName)];
  const big = { ...small, env: Object.fromEntries(offs.map((s) => [s, "off"])), payload: { ...small.payload, tool_input: { ...small.payload.tool_input, content: "a".repeat(200000) } } };
  const empty = join(gen(), "empty");
  writeFileSync(empty, "");
  const res = [
    await runFixture(small, "", `entry ${rel}: empty stdin`, opts, false, { stdin: empty }),
    await runFixture(big, "", `entry ${rel}: > 64 KB payload, switches off`, opts, false),
  ];

  const cov = (detail: string) => res.push({ label: `coverage ${plugin}/${base}`, status: "FAIL", detail });
  const dir = join(root, "tests/hooks", plugin, base);
  const files = existsSync(dir) && statSync(dir).isDirectory() ? walk(dir) : [];
  if (!files.length) return cov(`no fixtures under tests/hooks/${plugin}/${base}/`), res;
  let cases: Fixture[];
  try {
    cases = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  } catch {
    return cov("unreadable fixture JSON"), res;
  }
  const pass = cases.filter((c) => isObj(c) && c.expect === "pass");
  if (!pass.length) cov("no plain pass case");
  const text = read(src);
  // every way a hook reads the kit config: the loader, the effective config, a hook switch
  if (/ak_config|akConfig|loadConfig|hookMode/.test(text) && !pass.some((c) => !("config" in c) && !("localConfig" in c))) cov("config-driven hook has no absent-config pass case");
  for (const sw of switches(text)) if (!pass.some((c) => isObj(c.env) && c.env[sw] === "off")) cov(`no pass case with ${sw}=off`);
  for (const k of hookKeys(text)) if (!pass.some((c) => offCase(c, k))) cov(`no pass case with hooks.${k}: "off"`);
  return res;
}

/** The coverage and entry lines of a full run (share 1), hooks AK_PARALLEL_JOBS at a time, in hook order. */
async function coverage(opts: CaseOpts): Promise<string[]> {
  return (await pool(coverageHooks(opts.root), jobs(), async (h) => (await coverHook(h, opts)).map(show).join("\n"))).join("\n").split("\n").filter(Boolean);
}

type Mutant = { hook: string; ln: number; call: string };
const CALL = /(^|[^A-Za-z0-9_.])(ask|deny|block)\(/;

/** Each ask(/deny(/block( call line of a ported check (plugins/<p>/src/hooks/*.ts but main.ts), comments and imports left out. */
function mutants(root: string): Mutant[] {
  const out: Mutant[] = [];
  const pd = join(root, "plugins");
  for (const p of existsSync(pd) ? readdirSync(pd).sort(bytewise) : []) {
    const hd = join(pd, p, "src/hooks");
    for (const f of existsSync(hd) ? readdirSync(hd).filter((f) => f.endsWith(".ts") && f !== "main.ts").sort(bytewise) : [])
      read(join(hd, f)).split("\n").forEach((l, i) => {
        const m = /^\s*(\/\/|\*|import )/.test(l) ? null : CALL.exec(l);
        if (m) out.push({ hook: join(hd, f), ln: i + 1, call: m[2]! });
      });
  }
  return out;
}

/**
 * One mutant (bash mutant): in a copy of plugins/ and of the hook's tests/hooks folder the call becomes a no-op (the check
 * returns nothing, a pass); the hook's fixtures run, those expecting that decision first, then other non-pass, then pass;
 * the first red one kills it. Copies and the delete are async: a sync one stalls the other mutants' processes.
 */
async function mutant(root: string, mu: Mutant): Promise<CaseResult> {
  const rel = label(mu.hook, root);
  const name = `mutate ${rel}:${mu.ln} ${mu.call}`;
  const m = mkdtempSync(join(gen(), "mut."));
  try {
    const fixtures = join("tests/hooks", rel.split("/")[1]!, basename(mu.hook, ".ts"));
    await cp(join(root, "plugins"), join(m, "plugins"), { recursive: true, verbatimSymlinks: true });
    // only this hook's folder runs; the folder check needs nothing else of tests/hooks
    if (existsSync(join(root, fixtures))) await cp(join(root, fixtures), join(m, fixtures), { recursive: true, verbatimSymlinks: true });
    const lines = readFileSync(mu.hook, "utf8").split("\n");
    lines[mu.ln - 1] = lines[mu.ln - 1]!.replace(CALL, "$1(() => undefined)(");
    writeFileSync(join(m, rel), lines.join("\n"));
    const dir = join(m, fixtures);
    const rows = (existsSync(dir) ? walk(dir) : []).flatMap((f) => {
      let e: unknown;
      try {
        e = JSON.parse(readFileSync(f, "utf8")).expect;
      } catch {
        return []; // bash: jq prints no row for it
      }
      return [`${e === mu.call ? 0 : e === "pass" ? 2 : 1}\t${f}`];
    });
    let skipped = 0;
    for (const f of rows.sort(bytewise).map((r) => r.slice(2))) {
      const r = await runCase(f, { root: m });
      if (r.status === "SKIP") skipped++;
      if (r.status === "FAIL") return { label: name, status: "PASS", detail: `killed by ${label(f, m)}` };
    }
    if (skipped) return { label: name, status: "SKIP", detail: `not killed here, and ${skipped} of its fixture(s) run on another OS only` };
    return { label: name, status: "FAIL", detail: `survives: no fixture turns red when this ${mu.call} becomes exit 0` };
  } finally {
    await rm(m, { recursive: true, force: true });
  }
}

const show = (r: CaseResult) => `${r.status} ${r.label}${r.detail ? ` — ${r.detail}` : ""}`;

/**
 * Red on base (SPEC 9.1: a fix brings its repro; bash red_on_base): for each hook a `fix:` commit since the merge-base with
 * ref changed (src/hooks/<x>.ts or src/bin/<x>.ts), at least one fixture added since then must fail against the merge-base
 * plugins. A ref this clone lacks skips, exit 0.
 */
async function redOnBase(root: string, ref: string): Promise<number> {
  let passed = 0, failed = 0;
  const report = (status: "PASS" | "FAIL", name: string, detail: string) => {
    status === "PASS" ? passed++ : failed++;
    console.log(show({ label: name ? `red-on-base ${name}` : "red-on-base", status, detail }));
  };
  const git = (...a: string[]) => spawnSync("git", ["-C", root, ...a], { env: gitEnv(), encoding: "utf8", maxBuffer: 1 << 28 });
  const lines = (s: string) => s.split("\n").filter(Boolean);
  const finish = () => {
    console.log(`run-hook-fixtures red-on-base: ${passed} passed, ${failed} failed`);
    return failed ? 1 : 0;
  };
  if (git("rev-parse", "-q", "--verify", `${ref}^{commit}`).status !== 0) {
    console.log(`red-on-base: skipped, no ${ref} in this clone`);
    return finish();
  }
  const mbr = git("merge-base", ref, "HEAD");
  if (mbr.status !== 0) return report("FAIL", "", `no merge-base between ${ref} and HEAD`), finish();
  const mb = mbr.stdout.trim();

  const changed = new Set<string>();
  for (const l of lines(git("log", "--no-merges", "--format=%H %s", `${mb}..HEAD`).stdout)) {
    const [sha, word] = l.split(" ", 2) as [string, string];
    if (!/^fix(\(.*\))?!?:$/.test(word ?? "")) continue;
    for (const f of lines(git("diff-tree", "--no-commit-id", "--name-only", "-r", sha).stdout))
      changed.add(f.replace(/^(plugins\/[^/]+)\/src\/bin\/([^/]+)\.ts$/, "$1/bin/$2"));
  }
  const added = git("diff", "-z", "--diff-filter=A", "--name-only", mb, "HEAD", "--", "tests/hooks").stdout.split("\0").filter((f) => f.endsWith(".json"));
  const hookOf = (f: string): string | undefined => {
    try {
      const h = JSON.parse(readFileSync(f, "utf8"))?.hook;
      return typeof h === "string" ? h : undefined;
    } catch {
      return undefined;
    }
  };
  // only files some fixture runs count as hooks
  const run = new Set(loadCases(root, []).map(hookOf));
  const fixed = [...changed].filter((h) => run.has(h)).sort(bytewise);
  if (!fixed.length) {
    console.log(`red-on-base: no fix commit since ${git("rev-parse", "--short", mb).stdout.trim()} changes a hook`);
    return finish();
  }

  const base = tempDir("ak-redbase");
  const ar = spawnSync("git", ["-C", root, "archive", "--format=tar", mb, "plugins"], { env: gitEnv(), maxBuffer: 1 << 30 });
  // an unpacked-nothing base would pass every hook as "new since the base": fail instead
  const tr = ar.status === 0 ? spawnSync("tar", ["-x", "-C", base], { input: ar.stdout, maxBuffer: 1 << 28 }) : undefined;
  const why = ar.status !== 0 ? `git archive ${ar.error ? `failed: ${ar.error.message}` : `exited ${ar.status}`}`
    : tr!.status !== 0 ? `tar ${tr!.error ? `failed: ${tr!.error.message}` : `exited ${tr!.status}`}` : "";
  if (why) return report("FAIL", "", `cannot unpack the base plugins of ${git("rev-parse", "--short", mb).stdout.trim()}: ${why}`), finish();
  const baseOpts = { root: base };
  for (const hook of fixed) {
    const src = HOOK_ID.test(hook) ? hook : tsSrc(hook);
    if (!existsSync(join(base, hook)) && !existsSync(join(base, src))) {
      report("PASS", hook, "new since the base");
      continue;
    }
    // The fix reached the base by another commit (a split-out PR merged back): nothing left to reproduce.
    if (git("diff", "--quiet", mb, "HEAD", "--", hook, src).status === 0) {
      report("PASS", hook, "same as the base, the fix is already there");
      continue;
    }
    let n = 0, red = 0, skipped = 0;
    for (const f of added) {
      if (hookOf(join(root, f)) !== hook) continue;
      n++;
      mkdirSync(dirname(join(base, f)), { recursive: true });
      copyFileSync(join(root, f), join(base, f));
      const r = await runCase(join(base, f), baseOpts);
      if (r.status === "FAIL") red++;
      if (r.status === "SKIP") n--, skipped++;
    }
    if (n === 0 && skipped > 0) console.log(`SKIP red-on-base ${hook} — its new fixture(s) run on another OS only`);
    else if (n === 0) report("FAIL", hook, "a fix commit changes it but adds no fixture that reproduces the bug");
    else if (red === 0) report("FAIL", hook, `none of its ${n} new fixture(s) fails on the base hook, so none reproduces the bug`);
    else report("PASS", hook, `${red} of ${n} new fixture(s) fail on the base hook`);
  }
  return finish();
}

/** The CLI: prints one line per case and a summary; returns the exit code (64 on a usage error). */
export async function main(argv: string[]): Promise<number> {
  let root = resolve(import.meta.dirname, "../..");
  const targets: string[] = [];
  let mutate = false, selfTest = false, redBase = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--mutate") mutate = true;
    else if (a === "--self-test") selfTest = true;
    else if (a === "--root") {
      if (i + 1 >= argv.length) return usage();
      root = resolve(argv[++i]!);
      if (!existsSync(root) || !statSync(root).isDirectory()) {
        console.error(`run-hook-fixtures: no such root: ${argv[i]}`);
        return 64;
      }
    } else if (a === "--red-on-base") {
      if (i + 1 >= argv.length) return usage();
      redBase = argv[++i]!;
    } else if (a.startsWith("-")) return usage();
    else targets.push(a);
  }
  if (selfTest) return (await import("./hook-selftest.ts")).selfTest(); // the kit's own tests/selftest/, whatever --root says
  if (mutate) { // bash --mutate: targets play no part
    const res = (await pool(mutants(root), jobs(), async (mu) => show(await mutant(root, mu)))).filter(Boolean);
    for (const l of res) console.log(l);
    const n = (s: string) => res.filter((l) => l.startsWith(`${s} `)).length;
    console.log(`run-hook-fixtures mutate: ${n("PASS")} killed, ${n("FAIL")} survived`);
    return n("FAIL") ? 1 : 0;
  }
  if (redBase) return redOnBase(root, redBase);
  const lines: string[] = [];
  for (const t of targets) if (!existsSync(t)) lines.push(show({ label: t, status: "FAIL", detail: "no such file or directory" }));
  let files = loadCases(root, targets);
  // AK_HOOK_SHARD=<k>/<n> (a CI job per share): every n-th case from the k-th of a full run; share 1 also runs coverage.
  // Malformed, or a run with targets: no shards (bash:747-751).
  const shard = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(process.env.AK_HOOK_SHARD ?? "");
  const k = shard && !targets.length ? Number(shard[1]) : 1;
  if (shard && !targets.length) files = files.filter((_, i) => i % Number(shard[2]) === k - 1);
  if (!files.length) lines.push(show({ label: targets.join(" ") || "tests/hooks", status: "FAIL", detail: "no cases found" }));
  for (const l of lines) console.log(l);
  const opts = { root };
  const one = async (f: string) => {
    try {
      return (await fixture(f, opts)).map(show).join("\n");
    } catch (e) {
      return show({ label: label(f, root), status: "FAIL", detail: `runner error: ${(e as Error)?.message ?? e}`.replaceAll("\n", " ") });
    }
  };
  const results = (await pool(files, jobs(), one)).join("\n").split("\n").filter(Boolean);
  for (const l of results) console.log(l);
  const cov = !targets.length && k === 1 ? await coverage(opts) : [];
  for (const l of cov) console.log(l);
  const all = [...lines, ...results, ...cov];
  const n = (s: string) => all.filter((l) => l.startsWith(`${s} `)).length;
  console.log(`run-hook-fixtures: ${n("PASS")} passed, ${n("FAIL")} failed, ${n("SKIP")} skipped (${files.length} cases, ${OS})`);
  return n("FAIL") ? 1 : 0;
}

function usage(): number {
  console.error(USAGE);
  return 64;
}

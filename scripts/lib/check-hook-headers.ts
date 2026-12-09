// Gate: every hook script starts with a shebang (or // for TypeScript) and a 2-3 line header; each plugin's
// hooks.json and its hooks/*.sh and src/hooks/*.ts match both ways, header event/matcher = registration, every
// HOOK_* a hook reads and every hooks.<key> it reads through hookMode (a HOOKS row of its lib) is on its header switch:
// line and in the README.
import { basename, join, resolve } from "node:path";
import { byteCmp, glob, isDir, isFile, lines, readText } from "./gate-fs.ts";

/** Leaf paths (scalars, empty arrays/objects) as written in a JSON text, duplicate keys included; null if invalid. */
export function writtenLeaves(text: string): string[] | null {
  let i = 0;
  const out: string[] = [];
  const ws = () => { while (i < text.length && " \t\n\r".includes(text[i]!)) i++; };
  const str = (): string => {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (i >= text.length) throw new Error("unterminated string");
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const val = (path: (string | number)[]): void => {
    ws();
    const c = text[i];
    if (c === "{" || c === "[") {
      const close = c === "{" ? "}" : "]";
      i++;
      ws();
      if (text[i] === close) { i++; out.push(JSON.stringify(path)); return; }
      for (let n = 0; ; n++) {
        ws();
        let k: string | number = n;
        if (c === "{") {
          if (text[i] !== '"') throw new Error("key expected");
          k = str();
          ws();
          if (text[i++] !== ":") throw new Error(": expected");
        }
        val([...path, k]);
        ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i++] !== close) throw new Error("bad container");
        return;
      }
    }
    if (c === '"') str();
    else {
      const m = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)/.exec(text.slice(i));
      if (!m) throw new Error("bad value");
      i += m[0].length;
    }
    out.push(JSON.stringify(path));
  };
  try {
    val([]);
    ws();
    if (i < text.length) return null;
  } catch { return null; }
  return out;
}

function parsedLeaves(v: unknown, path: (string | number)[], out: string[]): void {
  if (Array.isArray(v) && v.length) v.forEach((x, n) => parsedLeaves(x, [...path, n], out));
  else if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length) {
    for (const [k, x] of Object.entries(v)) parsedLeaves(x, [...path, k], out);
  } else out.push(JSON.stringify(path));
}

/** The first written leaf path (bytewise order) the parsed object dropped, or undefined. */
export function firstDuplicate(text: string): string | undefined {
  const written = writtenLeaves(text);
  if (!written) return undefined;
  const parsed: string[] = [];
  parsedLeaves(JSON.parse(text), [], parsed);
  const left = new Map<string, number>();
  for (const p of parsed) left.set(p, (left.get(p) ?? 0) + 1);
  const dups: string[] = [];
  for (const w of written) {
    const n = left.get(w) ?? 0;
    if (n > 0) left.set(w, n - 1); else dups.push(w);
  }
  return dups.sort(byteCmp)[0];
}

type Reg = { event: string; matcher: string; file: string };

const str = (v: unknown): string => {
  if (typeof v !== "string") throw new Error("not a string");
  return v;
};

/** One row per registration (the jq program of the bash gate); throws when hooks.json is not the expected shape. */
function registrations(json: any): Reg[] {
  const regs: Reg[] = [];
  const hooks = json.hooks ?? {};
  if (typeof hooks !== "object" || Array.isArray(hooks)) throw new Error("hooks");
  for (const [event, groups] of Object.entries<any>(hooks)) {
    for (const g of Object.values<any>(groups)) {
      const matcher = g.matcher ? str(g.matcher) : "none";
      for (const h of Object.values<any>(g.hooks)) {
        const w: string[] = h.args
          ? [str(h.command), ...h.args.map(str)]
          : str(h.command).replaceAll('"', "").split(" ").filter((x, n, a) => !(a.length === 1 && x === "" && n === 0));
        if (w[0] === "node" && str(w[1]).endsWith("/hooks/main.mjs")) {
          for (const c of w.slice(3)) {
            regs.push({ event, matcher, file: w[2] === event ? `src/hooks/${c}.ts` : `event-mismatch:${w[2]}` });
          }
        } else {
          regs.push({ event, matcher, file: str(w[0] === "node" ? w[1] : w[0]).replace(/^\$\{CLAUDE_PLUGIN_ROOT\}\//, "") });
        }
      }
    }
  }
  return regs;
}

const words = (s: string): string =>
  [...new Set(s.split("|"))].sort(byteCmp).join("\n").replace(/\n+$/, "");

const skipName = (n: string) => n === "_lib.sh" || n === "main.ts";

export function checkHookHeaders(root: string): { out: string[]; bad: number } {
  const out: string[] = [];
  let n = 0, bad = 0;
  const fail = (m: string) => { bad++; out.push(`FAIL ${m}`); };
  const rootOf = (p: string) => p.slice(root.length + 1);

  const scripts: string[] = [];
  for (const p of glob(join(root, "plugins"))) for (const f of glob(join(root, "plugins", p, "hooks"), ".sh")) scripts.push(join(root, "plugins", p, "hooks", f));
  for (const p of glob(join(root, "tests/selftest/plugins"))) for (const f of glob(join(root, "tests/selftest/plugins", p, "src/hooks"), ".ts")) scripts.push(join(root, "tests/selftest/plugins", p, "src/hooks", f));
  for (const p of glob(join(root, "plugins"))) for (const f of glob(join(root, "plugins", p, "src/hooks"), ".ts")) scripts.push(join(root, "plugins", p, "src/hooks", f));
  for (const f of scripts) {
    if (!isFile(f) || skipName(basename(f))) continue;
    n++;
    const rel = rootOf(f);
    const ts = f.endsWith(".ts");
    const c = ts ? "//" : "#";
    const all = lines(readText(f));
    if (!(ts ? /^\/\// : /^#!/).test(all[0] ?? "")) {
      fail(`${rel}: first line is not ${ts ? "a // comment" : "a shebang"}`);
      continue;
    }
    let count = 0;
    while (1 + count < all.length && all[1 + count]!.startsWith(c)) count++;
    const empty = all.slice(1, 1 + count).filter((l) => new RegExp(`^${c}\\s*$`).test(l)).length;
    if (count < 2 || count > 3 || empty > 0) fail(`${rel}: header comment block has ${count} line(s) (${empty} empty); need 2–3 non-empty`);
    else out.push(`PASS ${rel}`);
  }

  for (const p of glob(join(root, "plugins"))) {
    const pdir = join(root, "plugins", p);
    if (!isDir(join(pdir, "hooks"))) continue;
    const hj = join(pdir, "hooks/hooks.json");
    const rel = rootOf(hj);
    let regs: Reg[] = [];
    if (isFile(hj)) {
      const text = readText(hj);
      const dup = firstDuplicate(text);
      if (dup !== undefined) fail(`${rel}: duplicate key, JSON keeps only the last one: ${dup}`);
      try {
        regs = registrations(JSON.parse(text));
      } catch {
        fail(`${rel}: not valid hooks JSON`);
        continue;
      }
      for (const r of regs.filter((r) => r.file.startsWith("event-mismatch:"))) {
        fail(`${rel}: a node command names event ${r.file.slice("event-mismatch:".length)} under another event key`);
      }
      regs = regs.filter((r) => !r.file.startsWith("event-mismatch:"));
    }
    const registered = new Set(regs.map((r) => r.file));
    const own = [
      ...glob(join(pdir, "hooks"), ".sh").map((f) => `hooks/${f}`),
      ...glob(join(pdir, "src/hooks"), ".ts").map((f) => `src/hooks/${f}`),
    ];
    for (const f of own) {
      if (!isFile(join(pdir, f)) || skipName(basename(f))) continue;
      if (!registered.has(f)) fail(`${rootOf(join(pdir, f))}: not registered in ${rel}`);
    }
    for (const file of [...registered].filter(Boolean).sort(byteCmp)) {
      let script = join(pdir, file);
      let srel = rootOf(script);
      if (!isFile(script)) { fail(`${rel}: registered ${file} does not exist`); continue; }
      const ownSrc = join(pdir, "src", `${file}.ts`);
      if (file.startsWith("bin/") && /^#!.*node/.test(readText(script).split("\n")[0]!) && isFile(ownSrc)) { script = ownSrc; srel = rootOf(script); }
      const body = readText(script);
      const header = lines(body).slice(1, 4);
      const first = (re: RegExp) => { for (const l of header) { const m = re.exec(l); if (m) return m[1]!; } return ""; };
      const hevent = first(/^.*event: *([^ ]*).*$/);
      const hmatch = first(/^.* matcher: *([^ ]*).*$/);
      const revent = regs.filter((r) => r.file === file).map((r) => r.event).join("|");
      const rmatch = regs.filter((r) => r.file === file).map((r) => r.matcher).join("|");
      if (words(hevent) !== words(revent)) fail(`${srel}: header event '${hevent}', registered as '${words(revent).split("\n").join("|")}'`);
      if (words(hmatch) !== words(rmatch)) fail(`${srel}: header matcher '${hmatch}', registered as '${words(rmatch).split("\n").join("|")}'`);
      const switches = header.flatMap((l) => { const m = /^.*switch: *(.*)$/.exec(l); return m ? [m[1]!] : []; }).join("\n");
      const vars = new Set<string>();
      for (const l of lines(body)) for (const m of l.matchAll(/(^|[^A-Za-z0-9_])(HOOK_[A-Z0-9_]+)/g)) vars.add(m[2]!);
      const readme = isFile(join(pdir, "README.md")) ? readText(join(pdir, "README.md")) : "";
      for (const v of [...vars].sort(byteCmp)) {
        if (!new RegExp(`(^|[^A-Z0-9_])${v}($|[^A-Z0-9_])`, "m").test(switches)) fail(`${srel}: reads ${v} but its header switch: line does not name it`);
        if (!new RegExp(`(^|[^A-Za-z0-9_])${v}($|[^A-Za-z0-9_])`, "m").test(readme)) fail(`${srel}: reads ${v} but plugins/${p}/README.md does not name it`);
      }
      // hooks.<key> switches: each hookMode("<key>") names a HOOKS row of the plugin's lib, on the header and in the README
      const rows = new Set([...(isFile(join(pdir, "src/lib.ts")) ? readText(join(pdir, "src/lib.ts")) : "").matchAll(/\{ key: "([A-Za-z0-9]+)", def: /g)].map((m) => m[1]!));
      const keys = new Set([...body.matchAll(/\bhookMode\(\s*"([A-Za-z0-9]+)"/g)].map((m) => m[1]!));
      for (const k of [...keys].sort(byteCmp)) {
        const re = new RegExp(`(^|[^A-Za-z0-9_.])hooks\\.${k}($|[^A-Za-z0-9_])`, "m");
        if (!rows.has(k)) fail(`${srel}: reads hooks.${k} but it is no HOOKS row in plugins/${p}/src/lib.ts`);
        if (!re.test(switches)) fail(`${srel}: reads hooks.${k} but its header switch: line does not name it`);
        if (!re.test(readme)) fail(`${srel}: reads hooks.${k} but plugins/${p}/README.md does not name it`);
      }
    }
  }
  out.push(`check-hook-headers: ${n} hook header(s), ${bad} failure(s)`);
  return { out, bad };
}

export function main(argv: string[], defaultRoot: string): number {
  const root = resolve(argv[0] ?? defaultRoot);
  if (!isDir(root)) { console.error(`check-hook-headers: ${root}: not a directory`); return 1; }
  const { out, bad } = checkHookHeaders(root);
  console.log(out.join("\n"));
  return bad === 0 ? 0 : 1;
}

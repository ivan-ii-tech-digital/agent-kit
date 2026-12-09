// Fake executables for tests: a PATH built from links, a file-driven gh/glab, a fixed-format date.
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

// The host's installed kit plugin bins (`.../plugins/<name>/bin`) stay off every test PATH: CI never has them.
const pathDirs = (): string[] => (process.env.PATH ?? "").split(delimiter).filter((p) => p && !p.includes("/plugins/"));

function find(name: string): string | undefined {
  for (const d of pathDirs()) for (const n of [name, `${name}.exe`]) if (existsSync(join(d, n))) return join(d, n);
  return undefined;
}

function linkAll(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) {
    try { symlinkSync(join(from, f), join(to, f)); } catch { /* a dangling or duplicate entry is not worth a failure */ }
  }
}

/** Writes an executable `#!/usr/bin/env node` script `dir/name`; returns its path. */
export function fakeBin(dir: string, name: string, js: string): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  writeFileSync(p, `#!/usr/bin/env node\n${js}\n`);
  chmodSync(p, 0o755);
  return p;
}

/**
 * A PATH minus the named tools: a PATH folder holding one becomes `into/<i>`, which links that folder's other
 * files (only those folders: linking every folder is slow).
 */
export function pathWithout(names: string[], into: string): string {
  const out: string[] = [];
  let i = 0;
  for (const d of pathDirs()) {
    if (!existsSync(d)) continue;
    if (names.some((n) => existsSync(join(d, n)) || existsSync(join(d, `${n}.exe`)))) {
      const t = join(into, String(++i));
      linkAll(d, t);
      for (const n of names) for (const f of [n, `${n}.exe`]) rmSync(join(t, f), { force: true });
      out.push(t);
    } else out.push(d);
  }
  return out.join(delimiter);
}

/** A PATH holding just links to the named tools (found on the current PATH). */
export function pathOnly(names: string[], into: string): string {
  mkdirSync(into, { recursive: true });
  for (const n of names) {
    const src = find(n);
    if (src) symlinkSync(src, join(into, src.endsWith(".exe") ? `${n}.exe` : n));
  }
  return into;
}

const COMMON = (kind: string) => `
const fs = require("fs"), cp = require("child_process");
const F = process.env.FAKE || __DIR__;
const a = process.argv.slice(2);
const q = (s) => /^[A-Za-z0-9_\\/.:=@%+,-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\\\''") + "'";
fs.appendFileSync(F + "/${kind}.log", a.map(q).join(" ") + "\\n");
// Synchronous write: process.exit() would truncate a piped async write over 64 KB. EAGAIN (full non-blocking pipe) retries.
const wr = (fd, s) => { const b = Buffer.from(s); for (let o = 0; o < b.length;) { try { o += fs.writeSync(fd, b, o); } catch (e) { if (e.code !== "EAGAIN") throw e; } } };
const rd = (n) => { try { return fs.readFileSync(F + "/" + n, "utf8"); } catch { return null; } };
`;

const GH = `
fs.writeFileSync(F + "/prompt", (process.env.GH_PROMPT_DISABLED || "unset") + "\\n");
fs.writeFileSync(F + "/token", (process.env.GH_TOKEN || "unset") + "\\n");
const wt = rd("wt");
if (a.includes("--delete-branch") && wt !== null) cp.spawnSync("git", ["worktree", "remove", "--force", wt.trim()]);
const k = ((a[0] || "") + "_" + (a[1] || "")).replace(/\\//g, "_");
let f = ""; for (let i = 0; i < a.length; i++) if (a[i] === "--jq") f = a[i + 1];
const e = rd("err." + k); if (e !== null) wr(2, e);
const o = (rd("out." + k) ?? "{}").replace(/\\n$/, "");
if (f) { const r = cp.spawnSync(JQ, ["-r", f], { input: o, encoding: "utf8" }); wr(1, r.stdout); wr(2, r.stderr); }
else wr(1, o + "\\n");
process.exit(Number((rd("rc." + k) ?? "0").trim()));
`;

const GLAB = (apiKey: boolean, prefix: string) => `
const P = ${JSON.stringify(prefix)};
if (!P) fs.writeFileSync(F + "/prompt", (process.env.GLAB_NO_PROMPT || "unset") + "\\n");
let k = ${apiKey ? `a[0] === "api" ? "api_" + a[a.length - 1] : (a[0] || "") + "_" + (a[1] || "")` : `(a[0] || "") + "_" + (a[1] || "")`};
k = k.replace(/[^A-Za-z0-9._-]/g, "_");
if (!P && a.includes("-")) fs.writeFileSync(F + "/stdin." + k, fs.readFileSync(0));
const e = rd(P + "err." + k); if (e !== null) wr(2, e);
const o = rd(P + "out." + k);
wr(1, o !== null ? o : P ? "" : k.includes("per_page") ? "[]\\n" : "{}\\n");
process.exit(Number((rd(P + "rc." + k) ?? "0").trim()));
`;

/**
 * A file-driven gh or glab in `dir`: logs argv to `<dir>/<kind>.log` (or $FAKE/<kind>.log), replies from
 * out.<k> / err.<k> / rc.<k> where k is `<arg1>_<arg2>` (slashes to `_`); gh applies --jq with the real jq.
 * glab only: apiKey keys `glab api …` on the last argument and `prefix` ("g" for the forge suites) prefixes the
 * out/err/rc file names; with a prefix the fake does what that stub does (no prompt file, stdin capture or default reply).
 */
export function fakeForge(dir: string, kind: "gh" | "glab", opts: { apiKey?: boolean; prefix?: string } = {}): string {
  const jq = find("jq");
  const head = `const __DIR__ = ${JSON.stringify(dir)};${kind === "gh" ? `const JQ = ${JSON.stringify(jq ?? "jq")};` : ""}`;
  return fakeBin(dir, kind, head + COMMON(kind) + (kind === "gh" ? GH : GLAB(opts.apiKey ?? false, opts.prefix ?? "")));
}

/** A `date` that answers the one format with `value` and runs the real date otherwise. */
export function fixedDate(dir: string, format: string, value: string): string {
  const real = find("date") ?? "date";
  return fakeBin(dir, "date", `
const a = process.argv.slice(2);
if (a.length === 1 && a[0] === ${JSON.stringify(format)}) { console.log(${JSON.stringify(value)}); process.exit(0); }
const r = require("child_process").spawnSync(${JSON.stringify(real)}, a, { stdio: "inherit" });
process.exit(r.status ?? 1);`);
}

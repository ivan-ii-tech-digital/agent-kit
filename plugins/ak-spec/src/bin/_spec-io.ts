// Imported by the ak-spec bins beside _spec-common.ts: the shell idioms they shared inline (`cd x && pwd -P`, `$(git ...)`,
// the primary checkout, a file read as awk reads it).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { git, shellPwd } from "../lib.ts";

// real(p): `cd p && pwd -P`; abs(p): `cd p && pwd` (the logical path).
export const real = (p: string): string => fs.realpathSync(path.resolve(shellPwd(), p));
export const abs = (p: string): string => path.resolve(shellPwd(), p);

// out(args, cwd): `$(git ...)` — stdout with its trailing newlines cut; ok: the exit status was 0.
export function out(args: string[], cwd?: string): { ok: boolean; s: string } {
  const r = git(args, cwd);
  return { ok: r.status === 0, s: r.stdout.replace(/\n+$/, "") };
}

// loud(args, stdout): git with its stderr shown and its stdout on fd 1, fd 2 or into a file; true on exit 0.
export function loud(args: string[], stdout: 1 | 2 | string = 1): boolean {
  const fd = typeof stdout === "string" ? fs.openSync(stdout, "w") : stdout;
  try {
    return spawnSync("git", args, { stdio: ["ignore", fd, 2] }).status === 0;
  } finally {
    if (typeof stdout === "string") fs.closeSync(fd);
  }
}

// catBatch(specs): `git cat-file --batch` of <commit>:<path> lines in one call; undefined for a missing one
export function catBatch(specs: string[]): (string | undefined)[] {
  const res: (string | undefined)[] = specs.map(() => undefined);
  if (!specs.length) return res;
  const r = spawnSync("git", ["cat-file", "--batch"], { input: `${specs.join("\n")}\n`, maxBuffer: 1 << 30 });
  const b = r.stdout instanceof Buffer ? r.stdout : Buffer.alloc(0);
  let p = 0;
  for (let i = 0; i < specs.length; i++) {
    const nl = b.indexOf(10, p);
    if (nl < 0) break;
    const m = / blob ([0-9]+)$/.exec(b.subarray(p, nl).toString());
    p = nl + 1;
    if (!m) continue; // "<spec> missing"
    const n = Number(m[1]);
    res[i] = b.subarray(p, p + n).toString("utf8");
    p += n + 1;
  }
  return res;
}

// primaryRoot(cwd): the first worktree of `git worktree list --porcelain`.
export const primaryRoot = (cwd?: string): string =>
  (git(["worktree", "list", "--porcelain"], cwd).stdout.split("\n").find((l) => l.startsWith("worktree ")) ?? "").slice(9);

// lines(file): its records as awk reads them, a trailing CR cut; [] when it cannot be read.
export function lines(file: string): string[] {
  let t: string;
  try {
    t = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return t === "" ? [] : t.replace(/\n$/, "").split("\n").map((l) => l.replace(/\r$/, ""));
}

export const isFile = (p: string): boolean => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
export const isDir = (p: string): boolean => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
// subdirs(dir): the glob `dir/*/` — its non-hidden folders (links to one too), sorted.
export function subdirs(dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => !n.startsWith(".") && isDir(`${dir}/${n}`)).sort().map((n) => `${dir}/${n}`);
}

// print(s) / warn(s): straight to fd 1 / fd 2, so a process.exit() after them loses nothing (pipes are async on macOS).
export const print = (s: string): void => void fs.writeSync(1, s);
export const warn = (s: string): void => void fs.writeSync(2, s);
export function fail(msg: string, code = 1): never {
  warn(`${msg}\n`);
  process.exit(code);
}

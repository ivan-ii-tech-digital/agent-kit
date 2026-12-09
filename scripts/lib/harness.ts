// Shared helpers for the repo's own Node test and CI tooling (never shipped in a plugin).
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { cpus, devNull, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/** The repo root: two folders above scripts/lib. */
export function kitRoot(): string {
  return realpathSync(join(import.meta.dirname, "..", ".."));
}

/** AK_PARALLEL_JOBS when a positive integer; else 1 if set; unset: half the CPUs, at least 1. */
export function jobs(): number {
  const v = process.env.AK_PARALLEL_JOBS;
  if (!v) return Math.floor(cpus().length / 2) || 1; // unset or empty: half the CPUs
  return /^[1-9][0-9]*$/.test(v) ? Number(v) : 1;
}

const temps = new Set<string>();
const cleanup = () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); };

/** A fresh realpath'ed temp folder, removed when the process exits or is interrupted. */
export function tempDir(prefix: string): string {
  const d = realpathSync(mkdtempSync(join(process.env.TMPDIR || tmpdir(), `${prefix}.`)));
  if (!temps.size) {
    process.on("exit", cleanup);
    for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { cleanup(); process.exit(128 + (s === "SIGINT" ? 2 : 15)); });
  }
  temps.add(d);
  return d;
}

const xcrunGit = () => {
  const r = spawnSync("xcrun", ["--find", "git"], { encoding: "utf8", timeout: 30_000 });
  return r.status === 0 ? r.stdout.trim() : "";
};

/**
 * macOS: the git first on PATH is often /usr/bin/git, an xcrun shim whose tool lookup is cached per $HOME in one shared
 * xcrun_db, so a test's fresh HOME made its git calls miss (100 ms and more, growing with that file) and every call
 * read it. A `git` in dir that execs the git xcrun names runs the same binary without the shim, as Linux runs git.
 * Returns its path; "" on another OS, when PATH's first git is not the shim, or when xcrun names none.
 */
export function gitStub(dir: string, o: { platform?: string; path?: string; shim?: string; find?: () => string } = {}): string {
  const shim = o.shim ?? "/usr/bin/git";
  if ((o.platform ?? process.platform) !== "darwin") return "";
  const first = (o.path ?? process.env.PATH ?? "").split(delimiter).filter(Boolean).map((d) => join(d, "git")).find((f) => existsSync(f));
  if (first !== shim) return "";
  const real = (o.find ?? xcrunGit)();
  if (!real || real === shim || !existsSync(real)) return "";
  mkdirSync(dir, { recursive: true });
  const f = join(dir, "git");
  writeFileSync(f, `#!/bin/sh\nexec '${real.replaceAll("'", "'\\''")}' "$@"\n`);
  chmodSync(f, 0o755);
  return f;
}

let GITDIR: string | undefined;
/** A folder holding only gitStub's `git`, made once per process; "" where there is none to make (see gitStub). */
export function realGitDir(): string {
  if (GITDIR !== undefined) return GITDIR;
  if (process.platform !== "darwin") return (GITDIR = "");
  const d = tempDir("ak-git");
  return (GITDIR = gitStub(d) ? d : "");
}

/** path with realGitDir() first (unchanged where it is ""): what a test runs git through. */
export const gitPath = (path: string = process.env.PATH ?? ""): string => [realGitDir(), path].filter(Boolean).join(delimiter);


/** Hermetic git: no system or global config, a fixed identity; on macOS git without the xcrun shim (gitPath). */
export function gitEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...base,
    ...(base.PATH !== undefined && realGitDir() ? { PATH: gitPath(base.PATH) } : {}), // other OSes: env untouched
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: devNull,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
}

export type RunOpts = { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number };

/** spawnSync with an argument array; code 124 on timeout, 127 when the command cannot start. */
export function run(cmd: string, args: string[], opts: RunOpts = {}): { code: number; out: string; err: string } {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd, env: opts.env, input: opts.input, timeout: opts.timeoutMs, encoding: "utf8", killSignal: "SIGKILL", maxBuffer: 256 * 1024 * 1024,
  });
  const out = r.stdout ?? "", err = r.stderr ?? "";
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") return { code: 124, out, err };
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return { code: 127, out, err: err || r.error!.message };
  if (r.error) return { code: 1, out, err: err || r.error.message };
  return { code: r.status ?? 128, out, err };
}

/** Trimmed stdout of `git -C cwd …`; throws with stderr on a non-zero exit. */
export function git(cwd: string, ...args: string[]): string {
  const r = run("git", args, { cwd, env: gitEnv() });
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed (${r.code}): ${r.err.trim()}`);
  return r.out.trim();
}

function walk(root: string, dir: string, acc: string[]): void {
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (e.name === ".git" || e.name === ".tools") continue;
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, rel, acc);
    else acc.push(rel);
  }
}

/** Files under root matching pattern, sorted bytewise: tracked and untracked-unignored in a work tree, else a walk. */
export function listFiles(root: string, pattern: RegExp): string[] {
  const r = run("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root });
  let files: string[];
  if (r.code === 0 && run("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root }).out.trim() === "true") {
    files = r.out.split("\n").filter(Boolean);
  } else {
    files = [];
    walk(root, "", files);
  }
  return files.filter((f) => pattern.test(f)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Runs fn over items, at most n at once; results in input order. */
export async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<string>): Promise<string[]> {
  const res: string[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      res[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
  return res;
}

/** Counts lines that start with `PASS ` and `FAIL `. */
export function tally(lines: string[]): { pass: number; fail: number } {
  return {
    pass: lines.filter((l) => l.startsWith("PASS ")).length,
    fail: lines.filter((l) => l.startsWith("FAIL ")).length,
  };
}


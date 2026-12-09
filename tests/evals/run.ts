// Runs `claude plugin eval <args>` from the folder that holds plugins/ (the eval target `.`) with the PATH the agent
// needs. The eval session (Claude Code 2.1.334) puts no plugin bin/ on its Bash PATH, so the agent finds only what it
// inherits: started from a session that enables the kit, those are the installed copies, whose src/ the eval sandbox
// cannot read (ERR_MODULE_NOT_FOUND). So every plugin bin folder leaves PATH and ./plugins/*/bin goes first. The eval
// sandbox lets the agent read a PATH folder, but a plugin's src/ only when the case loads that plugin, so only the
// loaded plugins' bins run (the no-plugin arm gets ERR_MODULE_NOT_FOUND, as before).
// The eval leaves `claude-eval-*` folders in its temp dir, each with a write-only `sealed` dir. The wrapper starts it
// with TMPDIR set to a private folder it made (`ak-eval-*`), so the folders are its own and another run's never mix in;
// after the child ends (pass, fail, SIGINT/SIGTERM/SIGHUP) it makes everything writable and removes that folder. `--keep-temp`
// keeps it and prints its path, and goes on to `claude plugin eval` too (it keeps the scaffold dirs and the traces).
import { spawn } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { jobs } from "../../scripts/lib/harness.ts";

/** The eval arguments; without -j/--concurrency, runs go AK_PARALLEL_JOBS at a time (claude plugin eval takes 1-8). */
export function evalArgs(args: string[]): string[] {
  const given = args.some((a) => /^(-j\d*|--concurrency(=.*)?)$/.test(a));
  return given ? args : [...args, "--concurrency", String(Math.min(jobs(), 8))];
}

/** Removes `dir` with everything in it, the write-only dirs (the eval's `sealed`) made writable first. Symlinks are
 * never followed or chmod-ed. An error on one entry does not stop the rest: what could not be removed is reported. */
export function removeTree(dir: string): void {
  const fail = (what: string, e: unknown) => console.error(`eval temp not removed: ${what}: ${(e as Error).message}`);
  const open = (d: string) => {
    try {
      if (!lstatSync(d).isDirectory()) return;
      chmodSync(d, 0o700);
      for (const n of readdirSync(d)) open(path.join(d, n));
    } catch (e) { fail(d, e); }
  };
  open(dir);
  try { rmSync(dir, { recursive: true, force: true }); } catch (e) { fail(dir, e); }
}

if (import.meta.main) {
  const isPluginBin = (d: string) => existsSync(path.join(d, "..", ".claude-plugin", "plugin.json"));
  const own = readdirSync("plugins").map((p) => path.resolve("plugins", p, "bin")).filter(existsSync);
  const rest = (process.env.PATH ?? "").split(path.delimiter).filter((d) => d && !isPluginBin(d));
  const mine = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "ak-eval-"));
  const argv = process.argv.slice(2);
  const keep = argv.includes("--keep-temp");
  const child = spawn("claude", ["plugin", "eval", ...evalArgs(argv)], {
    stdio: "inherit",
    env: { ...process.env, TMPDIR: mine, PATH: [...own, ...rest].join(path.delimiter) },
  });
  // SIGINT, SIGTERM and SIGHUP are forwarded to the child (a terminal's Ctrl-C reaches it too: the second SIGINT only
  // stops it sooner). The wrapper lives on and the cleanup runs once the child has ended.
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => child.kill(sig));
  const finish = (code: number) => {
    if (keep) console.error(`kept: ${mine}`);
    else removeTree(mine);
    process.exit(code);
  };
  child.on("error", (e) => { console.error(e.message); finish(1); });
  child.on("close", (code, sig) => finish(code ?? (sig ? 128 + (sig === "SIGINT" ? 2 : sig === "SIGHUP" ? 1 : 15) : 1)));
}

// Shared by the timeout and setsid shims (the fixture runner puts them on PATH, so no case needs coreutils or util-linux).
import { spawn, type ChildProcess } from "node:child_process";
import { constants } from "node:os";

/**
 * cmd in a new session and process group, stdio inherited; exits 127 when it cannot start, as the real tools.
 * SIGTERM, SIGINT and SIGHUP to the shim go on to cmd's group, and the shim then exits with cmd's status: cmd sits
 * outside its caller's group, so it would otherwise outlive a caller stopped by its group.
 */
export function start(cmd: string, args: string[]): ChildProcess {
  const c = spawn(cmd, args, { stdio: "inherit", detached: true });
  c.on("error", (e: NodeJS.ErrnoException) => {
    process.stderr.write(`${cmd}: ${e.message}\n`);
    process.exit(e.code === "ENOENT" ? 127 : 126);
  });
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(s, () => killGroup(c.pid, s));
  return c;
}

/** The exit status of a child as a shell reports it: its code, or 128 + the signal number. */
export const status = (code: number | null, sig: NodeJS.Signals | null) => code ?? 128 + (sig ? constants.signals[sig] : 0);

/** sig (default SIGKILL) to a live child's whole process group. */
export function killGroup(pid: number | undefined, sig: NodeJS.Signals = "SIGKILL"): void {
  if (!pid) return;
  try { process.kill(-pid, sig); } catch { /* already gone */ }
}

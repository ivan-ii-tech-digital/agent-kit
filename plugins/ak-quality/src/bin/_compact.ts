// Imported by ak-check-all (the twin of the kit's scripts/ci-local.ts): compact gate
// output for agents.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as tty from "node:tty";
import { spawn } from "node:child_process";
import { tmpDir } from "../lib.ts";

// compactMode(prog): AK_CHECK_OUTPUT=full|compact decides; the old AK_VERBOSE=1 (full) and AK_COMPACT_QUALITY_LOGS=1
// (compact) still do, with a warning; else compact when Claude Code runs the caller (CLAUDECODE=1) with stdout not a TTY.
// Compact says so on stderr. An unknown AK_CHECK_OUTPUT value keeps the automatic rule and names the accepted ones.
export function compactMode(prog: string): boolean {
  const v = process.env.AK_CHECK_OUTPUT;
  let forced: boolean | undefined;
  if (v === "full" || v === "compact") forced = v === "compact";
  else {
    if (v) fs.writeSync(2, `${prog}: AK_CHECK_OUTPUT=${v} is not "full" or "compact"; it is ignored\n`);
    if (process.env.AK_VERBOSE === "1") {
      fs.writeSync(2, `${prog}: AK_VERBOSE is an old name: use AK_CHECK_OUTPUT=full; it works until the next release\n`);
      forced = false;
    } else if (process.env.AK_COMPACT_QUALITY_LOGS === "1") {
      fs.writeSync(2, `${prog}: AK_COMPACT_QUALITY_LOGS is an old name: use AK_CHECK_OUTPUT=compact; it works until the next release\n`);
      forced = true;
    }
  }
  const compact = forced ?? (process.env.CLAUDECODE === "1" && !tty.isatty(1));
  if (compact) fs.writeSync(2, `${prog}: compact output (agent run, stdout not a TTY); AK_CHECK_OUTPUT=full shows every line\n`);
  return compact;
}

// spawnStatus(cmd, args, cwd, out, err): runs the command with stdin /dev/null; resolves to its exit status (128 + n for
// signal n, 127 when it cannot start, as a shell reports them).
function spawnStatus(cmd: string, args: string[], cwd: string | undefined, out: number | "inherit", err: number | "inherit"): Promise<number> {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { cwd, stdio: ["ignore", out, err] });
    c.on("error", () => resolve(127));
    c.on("exit", (code, sig) => resolve(code ?? 128 + (sig ? (os.constants.signals[sig] ?? 0) : 0)));
  });
}

// gateAnnotations(failed): GitHub Actions error annotations naming the failed gates, one `::error title=<gate>::FAIL <gate>`
// each (ak-pr-wait and ak-branch-ci read them). GitHub keeps 10 error annotations per step, so past 10 failures the 10th
// carries the rest: `FAIL <g10>, <g11>, …`. Also ci-local's. Workflow-command escapes keep a gate name from ending the line.
export function gateAnnotations(failed: string[]): string {
  const esc = (s: string, re: RegExp) => s.replace(re, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
  const packs = failed.length > 10 ? [...failed.slice(0, 9).map((g) => [g]), failed.slice(9)] : failed.map((g) => [g]);
  return packs.map((p) => `::error title=${esc(p.length > 1 ? `${p.length} gates` : p[0], /[%\r\n:,]/g)}::FAIL ${esc(p.join(", "), /[%\r\n]/g)}\n`).join("");
}

// runGate(name, compact, cmd, args, opts, out): runs the command and resolves to its status. Its output goes to fd `out`
// (1: stdout and stderr as they are). Compact: output goes to a temp log; a pass writes one line to `out`, a failure the
// log path and the log's last 30 lines.
export async function runGate(name: string, compact: boolean, cmd: string, args: string[], opts: { cwd?: string } = {}, out = 1): Promise<number> {
  if (!compact) return spawnStatus(cmd, args, opts.cwd, out === 1 ? "inherit" : out, out === 1 ? "inherit" : out);
  const log = path.join(tmpDir(), `ak-gate-${name.replace(/[^A-Za-z0-9._-]/g, "_")}.${Math.random().toString(36).slice(2, 8)}`);
  let fd: number;
  try {
    fd = fs.openSync(log, "wx");
  } catch {
    return 1;
  }
  const rc = await spawnStatus(cmd, args, opts.cwd, fd, fd);
  fs.closeSync(fd);
  if (rc === 0) {
    fs.writeSync(out, `ok: ${name}\n`);
    fs.rmSync(log, { force: true });
    return 0;
  }
  const text = fs.readFileSync(log, "utf8");
  const n = (text.match(/\n/g) ?? []).length;
  fs.writeSync(out, n > 30 ? `[... ${n - 30} earlier lines omitted; full log: ${log}]\n` : `[full log: ${log}]\n`);
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  fs.writeSync(out, lines.slice(-30).map((l) => `${l}\n`).join(""));
  return rc;
}

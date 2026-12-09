// ak-kit-update: brings the enabled agent-kit plugins up to the marketplace (/kit-update). Fixed lines only:
//   behind|updated|failed  <id> <installed> -> <new>, each update's CHANGELOG range, then ak-doctor.
// Usage: ak-kit-update [check|facts|all]   check: refresh the marketplace catalog and report; installs nothing.
//   all: refresh every marketplace, then update every user-scope plugin (any marketplace): one aligned row per plugin
//   (✓ updated old → new, ✗ failed and why, · current), a summary; coloured on a terminal or FORCE_COLOR, never NO_COLOR.
//   facts: check's lines, then the kit plugin list, claude and OS versions and every ak-doctor line that is
//   not ok, plus "<n> ok lines", with the home folder as ~, the origin repository as <owner>/<repo> (GitLab:
//   <group>/<project>, a self-hosted host as <forge-host>) (/kit-issue's facts: a public issue); installs nothing.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as tty from "node:tty";
import { fileURLToPath } from "node:url";
import { git, homeDir, normpath, onPath, run, runBin } from "../lib.ts";
import { directoryMarketplace, err, installPath, lines, out, runBinT, which } from "./_kit-common.ts";

const MKT = "agent-kit";
const mode = process.argv[2] || "update";
if (!["update", "check", "facts", "all"].includes(mode)) {
  out("usage: ak-kit-update [check|facts|all]\n");
  process.exit(2);
}
const DOCTOR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/ak-doctor");
const stop = (m: string): never => {
  out(`${m}\n`);
  process.exit(1);
};
if (!onPath("claude")) stop("kit-update: claude CLI not on PATH");
// ak-doctor reads the plugin versions with jq: without it an empty read would look like "current".
if (!onPath("jq")) stop("kit-update: jq is missing (ak-doctor prints the install line)");
// last(r): the last line of a command's output, as `tail -n1 <<<"$(cmd 2>&1)"`.
// shortcut: stdout then stderr, not interleaved; the failing claude call's last line is its stderr message.
const last = (r: { stdout: string; stderr: string }): string => (r.stdout + r.stderr).replace(/\n+$/, "").split("\n").pop() ?? "";

const word = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v ?? null)); // jq "\(v)"
// changelog(id, from, to): the sections of the new install's CHANGELOG above the installed version's heading.
function changelog(id: string, from: string, to: string): void {
  const cl = `${installPath(id)}/CHANGELOG.md`;
  out(`--- ${id} CHANGELOG ${from} -> ${to}\n`);
  if (fs.statSync(cl, { throwIfNoEntry: false })?.isFile()) { // newest first
    let on = false;
    for (const l of lines(fs.readFileSync(cl, "utf8"))) {
      if (l.startsWith("## ") && l.trim().split(/[ \t]+/)[1] === from) break;
      if (/^## [0-9]/.test(l)) on = true;
      if (on) out(`${l}\n`);
    }
  } else out("(no CHANGELOG.md in the new install)\n");
  out(`--- end ${id}\n`);
}
// doctorAndRestart(rc): the doctor's lines, the restart line, then exit rc.
function doctorAndRestart(rc: number): void {
  const d = runBin(DOCTOR, []);
  out(d.stdout);
  err(d.stderr);
  out("kit-update: restart Claude Code (or /reload-plugins) to load the new versions\n");
  process.exitCode = rc;
}

if (mode === "all") {
  // versions(): id -> version of each user-scope install (`claude plugin list --json` also lists project rows), never a
  // Claude Code built-in (`@builtin`): those ship inside Claude Code and update with it (`claude update`).
  const versions = (): Map<string, string> => {
    const r = run("claude", ["plugin", "list", "--json"]);
    let a: unknown;
    try {
      a = JSON.parse(r.stdout);
    } catch {
      // below
    }
    if (r.status !== 0 || !Array.isArray(a)) stop(`kit-update: claude plugin list --json failed: ${last(r)}`);
    const v = new Map<string, string>();
    for (const p of a as Record<string, unknown>[]) if (p?.scope === "user" && typeof p.id === "string" && !p.id.endsWith("@builtin")) v.set(p.id, word(p.version));
    return v;
  };
  // paint(code, s): s in an ANSI colour when stdout is a terminal or FORCE_COLOR is set; NO_COLOR always wins.
  const fc = process.env.FORCE_COLOR ?? "";
  const colour = !process.env.NO_COLOR && ((fc !== "" && fc !== "0") || tty.isatty(1));
  const paint = (code: number, t: string): string => (colour ? `\x1b[${code}m${t}\x1b[0m` : t);
  const [GREEN, YELLOW, RED, DIM] = [32, 33, 31, 2];

  // Run by Claude Code (stdout piped, as ak-check-all's compact mode tells it): a Markdown table the chat renders, the
  // rest in one code fence. A terminal: the aligned, coloured rows.
  const md = process.env.CLAUDECODE === "1" && !tty.isatty(1);
  const mk = run("claude", ["plugin", "marketplace", "update"]);
  const mkWarn = `marketplace refresh failed, updating from the cached catalogs: ${last(mk)}`;
  if (mk.status !== 0) out(md ? `⚠️ ${mkWarn}\n\n` : `${paint(YELLOW, `! ${mkWarn}`)}\n`);
  const before = versions();
  const failed = new Map<string, string>();
  for (const id of [...before.keys()].sort()) {
    // No -y: a plugin whose marketplace declares an install command refuses here and names it for a person to run.
    const r = run("claude", ["plugin", "update", id, "--scope", "user"]);
    // The reason without claude's own "✘ Failed to update plugin "<id>": " lead-in.
    if (r.status !== 0) failed.set(id, last(r).replace(/^✘\s*/, "").replace(/^Failed to update plugin "[^"]*":\s*/, ""));
  }
  const after = versions();
  const ids = [...before.keys()].sort();
  const moved = ids.filter((id) => !failed.has(id) && (after.get(id) ?? before.get(id)) !== before.get(id));
  const same = ids.filter((id) => !failed.has(id) && !moved.includes(id));
  const idW = Math.max(0, ...ids.map((id) => id.length));
  const vW = Math.max(0, ...ids.map((id) => (before.get(id) ?? "").length));
  // Pad before painting: escape codes would throw the columns off.
  const rowOut = (code: number, mark: string, status: string, id: string, rest: string): void =>
    out(`  ${paint(code, `${mark} ${status.padEnd(7)}`)}  ${id.padEnd(idW)}  ${rest}`.trimEnd() + "\n");
  if (md) {
    const cell = (t: string): string => t.replaceAll("|", "\\|");
    const split = (id: string): [string, string] => [id.slice(0, id.lastIndexOf("@")), id.slice(id.lastIndexOf("@") + 1)];
    const mdRow = (mark: string, id: string, was: string, now: string, note: string): void =>
      out(`| ${mark} | ${split(id).map(cell).join(" | ")} | ${cell(was)} | ${now} | ${cell(note)} |\n`);
    out(`### 🔄 Plugin update: ${ids.length} plugin(s)\n\n| | Plugin | Marketplace | Was | Now | Note |\n|---|---|---|---|---|---|\n`);
    for (const id of moved) mdRow("✅", id, before.get(id) ?? "", `**${cell(after.get(id) ?? "")}**`, "updated");
    for (const id of ids.filter((i) => failed.has(i))) mdRow("❌", id, before.get(id) ?? "", "—", failed.get(id) ?? "");
    for (const id of same) mdRow("⚪", id, before.get(id) ?? "", cell(before.get(id) ?? ""), "current");
    out(`\n**${moved.length} updated · ${failed.size} failed · ${same.length} current**\n\n\`\`\`\n`);
  } else {
    out(`kit-update all: ${ids.length} plugin(s)\n\n`);
    for (const id of moved) rowOut(GREEN, "✓", "updated", id, `${(before.get(id) ?? "").padEnd(vW)}  →  ${paint(GREEN, after.get(id) ?? "")}`);
    for (const id of ids.filter((i) => failed.has(i))) rowOut(RED, "✗", "failed", id, `${(before.get(id) ?? "").padEnd(vW)}     ${paint(RED, failed.get(id) ?? "")}`);
    for (const id of same) rowOut(DIM, "·", "current", id, paint(DIM, before.get(id) ?? ""));
    const sum = [paint(GREEN, `${moved.length} updated`), paint(failed.size ? RED : DIM, `${failed.size} failed`), paint(DIM, `${same.length} current`)];
    out(`\n  ${sum.join(" · ")}\n\n`);
  }
  for (const id of moved.filter((i) => i.endsWith(`@${MKT}`))) {
    changelog(id, before.get(id) ?? "", after.get(id) ?? "");
    out("\n");
  }
  doctorAndRestart(failed.size ? 1 : 0);
  if (md) out("```\n");
  process.exit();
}

let mktFail = "";
const m = run("claude", ["plugin", "marketplace", "update", MKT]);
if (m.status !== 0) {
  mktFail = `kit-update: claude plugin marketplace update ${MKT} failed: ${last(m)}`;
  if (mode !== "facts") stop(mktFail); // facts goes on: its lines then compare against the old catalog
}
let doc: unknown;
try {
  doc = JSON.parse(runBin(DOCTOR, ["--json"]).stdout);
} catch {
  // not JSON: below
}
if (!Array.isArray(doc)) stop("kit-update: ak-doctor --json printed no JSON array");
const rows = doc as Record<string, unknown>[];
// The doctor's "kit plugins current" warn detail starts "<id> <installed> -> <new>".
const behind = rows
  .filter((r) => r?.check === "kit plugins current" && r?.status === "warn" && typeof r?.detail === "string")
  .map((r) => {
    const w = (r.detail as string).split(" ");
    return [word(w[0]), word(w[1]), word(w[3])];
  });
const behindLines = behind.map(([id, from, to]) => `behind  ${id} ${from} -> ${to}`);
// A directory marketplace has nothing to update: its plugins load in place from the checkout.
const dir = directoryMarketplace(MKT);
const current = dir
  ? `kit-update: the ${MKT} marketplace is the directory ${dir}: its plugins load in place, as current as that checkout (update it there: git pull)`
  : `kit-update: every enabled ${MKT} plugin is current`;

if (mode === "facts") {
  const o: string[] = [];
  if (mktFail) o.push(mktFail);
  o.push(...behindLines);
  if (!behind.length) o.push(current);
  const pl = run("claude", ["plugin", "list", "--json"]);
  let plugins: string[] | undefined;
  try {
    const a: unknown = JSON.parse(pl.stdout);
    if (pl.status === 0 && a !== null && typeof a === "object") {
      plugins = Object.values(a)
        .filter((p) => {
          if (typeof p?.id !== "string") throw new Error(); // jq: endswith on a non-string fails
          return p.id.endsWith(`@${MKT}`);
        })
        .map((p) => `${p.id} ${word(p.version)} ${word(p.scope)} enabled=${word(p.enabled)}`);
    }
  } catch {
    plugins = undefined;
  }
  o.push(...(plugins ?? ["claude plugin list --json: failed (plugin versions unknown)"]));
  const v = run("claude", ["--version"]);
  o.push(v.status === 0 && v.stdout.replace(/\n+$/, "") ? v.stdout.split("\n")[0] : "claude --version: failed (unknown)");
  o.push(`${os.type()} ${os.release()}`);
  for (const r of rows) if (r?.status !== "ok") o.push(`${word(r?.status)}  ${word(r?.check)} — ${word(r?.detail)}`);
  o.push(`${rows.filter((r) => r?.status === "ok").length} ok lines`);
  let text = o.join("\n").replace(/\n+$/, "");
  // The doctor's squash-merge line names the GitHub origin, the same way the doctor reads it.
  const url = git(["remote", "get-url", "origin"]).stdout.replace(/\n+$/, "");
  const slug = (/^.*github\.com[^:/]*[:/]+([^/]+\/[^/]+)$/.exec(url)?.[1] ?? "").replace(/\.git$/, "");
  if (slug) text = text.replaceAll(slug, "<owner>/<repo>");
  // ...and the forge's project path and a self-hosted host (ak-git's ak-forge, when on PATH).
  const forge = which("ak-forge");
  const [, fhost = "", ...fp] = forge ? runBinT(20, forge, ["which", "--offline"]).stdout.split("\n")[0].trim().split(/[ \t]+/) : [];
  const fpath = fp.join(" ");
  if (fpath && fpath !== "-") text = text.replaceAll(fpath, "<group>/<project>");
  if (!["", "github.com", "gitlab.com"].includes(fhost)) text = text.replaceAll(fhost, "<forge-host>");
  const home = homeDir();
  if (home && home !== "/") for (const h of new Set([home, normpath(home), home.replaceAll("\\", "/")])) text = text.replaceAll(h, "~");
  out(`${text}\n`);
  process.exit(0);
}
if (!behind.length) {
  out(`${current}\n`);
  process.exit(0);
}
if (mode === "check") {
  out(behindLines.map((l) => `${l}\n`).join("") + `kit-update: ${behind.length} plugin(s) behind; /kit-update updates them\n`);
  process.exit(0);
}

let rc = 0;
for (const [id, from, to] of behind) {
  const r = run("claude", ["plugin", "update", id, "--scope", "user"]);
  if (r.status !== 0) {
    out(`failed  ${id} ${from} -> ${to}: ${last(r)}\n`);
    rc = 1;
    continue;
  }
  out(`updated  ${id} ${from} -> ${to}\n`);
  changelog(id, from, to);
}
doctorAndRestart(rc);

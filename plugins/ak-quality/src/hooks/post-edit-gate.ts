// ak-quality hook check post-edit-gate (hooks/main.mjs PostToolUse post-edit-gate)
// event: PostToolUse matcher: Edit|Write decisions: block|pass fails: open
// writes: none network: none switch: hooks.postEditChecks
// Runs each qualityGates.postEdit entry whose filePattern matches the edited file (AK_EDITED_FILE, also AK_FILE); mode block|advise|fix|note.

import * as path from "node:path";
import { akConfig, at, configDir, git, bashBin, globRe, hookMode, normpath, pretty, run, shellPwd, text, truthy, type Payload, type Result } from "../lib.ts";

// or(a, b): jq's `a // b` (b when a is null, false or absent).
const or = (a: unknown, b: unknown): unknown => (truthy(a) ? a : b);


// entries(v): jq's `.[]?` — an array's items or an object's values.
export const entries = (v: unknown): unknown[] =>
  Array.isArray(v) ? v : v !== null && typeof v === "object" ? Object.values(v) : [];

// commonDir(dir): `git -C dir rev-parse --path-format=absolute --git-common-dir`, "" when it fails.
export function commonDir(dir: string): string {
  const r = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], dir);
  return r.status === 0 ? r.stdout.replace(/\n+$/, "") : "";
}

// section(title, out): the title plus the output cut to 20 lines, as the bash hook's section().
function section(title: string, out: string): string {
  let s = title;
  const lines = out.split("\n");
  if (out) s += `\n${lines.slice(0, 20).join("\n").replace(/\n+$/, "")}`;
  if (lines.length > 20) s += "\n… (truncated)";
  return s;
}

export default function postEditGate(p: Payload): Result | undefined {
  const cwd = text(p.cwd) || shellPwd();
  if (hookMode("postEditChecks", cwd).mode === "off") return;
  let file = text(or(at(p, "tool_response", "filePath"), at(p, "tool_input", "file_path")));
  if (!file) return;
  file = normpath(file);
  if (!file.startsWith("/")) file = `${cwd}/${file}`;
  // The edited file's own project decides (it may sit in another worktree than the session), but only
  // within the session's repository family: a cloned or foreign checkout's config is never executed.
  const own = configDir(cwd) ?? "";
  const cfgDir = configDir(path.posix.dirname(file)) ?? own;
  if (!cfgDir) return;
  if (cfgDir !== own) {
    const common = commonDir(cfgDir);
    if (!common || common !== commonDir(cwd)) return;
  }

  let reason = "";
  let ctx = "";
  let err = "";
  const add = (acc: string, title: string, out: string): string => {
    const s = section(title, out);
    err += `${s}\n`; // mirrored to stderr for fixtures
    return acc ? `${acc}\n\n${s}` : s;
  };
  for (const entry of entries(at(akConfig(cfgDir), "qualityGates", "postEdit"))) {
    const pat = text(at(entry, "filePattern"));
    if (!pat) continue;
    // filePattern is |-separated globs; empty segments never match.
    if (!pat.split("|").some((seg) => seg !== "" && globRe(seg).test(file))) continue;
    const cmd = text(at(entry, "run"));
    if (!cmd) continue;
    const name = text(or(at(entry, "name"), "gate"));
    const mode = text(or(at(entry, "mode"), "advise"));
    // Entries are quick per-file checks (slow ones belong in qualityGates.endOfTurn or .ci; ak-doctor warns).
    // `exec 2>&1` first: stdout and stderr interleaved in one stream, as `$(bash -c "$run" 2>&1)`.
    const r = run(bashBin(), ["-c", `exec 2>&1\n${cmd}`], { cwd: cfgDir, env: { ...process.env, AK_EDITED_FILE: file, AK_FILE: file, PWD: cfgDir } });
    const out = r.stdout.replace(/\n+$/, "");
    if (mode === "fix") continue;
    if (mode === "note") {
      if (out) ctx = add(ctx, `Post-edit note '${name}':`, out);
    } else if (mode === "block") {
      if (r.status !== 0) reason = add(reason, `Post-edit gate '${name}' failed on ${file}:`, out);
    } else if (r.status !== 0) ctx = add(ctx, `Post-edit check '${name}' failed on ${file} (advisory):`, out);
  }

  if (!reason && !ctx) return;
  if (reason) reason += '\n\nFix the file (ak-quality: post-edit checks; hooks.postEditChecks: "off" to disable).';
  const o: Record<string, unknown> = reason ? { decision: "block", reason } : {};
  if (ctx) o.hookSpecificOutput = { hookEventName: "PostToolUse", additionalContext: ctx };
  return { out: pretty(o), err };
}

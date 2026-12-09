// ak-discipline hook check context-limit (hooks/main.mjs <event> context-limit)
// event: PreToolUse|PostToolUse matcher: * decisions: deny|pass fails: open
// writes: ${TMPDIR}/agent-kit-context-warned-<session>[-<agent>] network: none switch: none
// Config context.warnTokens, context.stopTokens: past warn, context proposes the save, then /reflect (AK_UNATTENDED=on: save, push, report); past stop, only saving runs.

import * as fs from "node:fs";
import { shellPwd, akConfig, at, context, deny, normpath, text, tmpDir, type Payload, type Result } from "../lib.ts";

const tokens = (v: unknown): string => (typeof v === "number" ? String(Math.floor(v)) : "");
const safe = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, "");

// The file's last n lines, read from its end in chunks that double until they hold n + 1 line starts, so the cost
// never depends on the transcript's size.
function tail(file: string, n: number): string[] {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    for (let len = Math.min(size, 65536); ; len = Math.min(size, len * 2)) {
      const buf = Buffer.alloc(len);
      const lines = buf.subarray(0, fs.readSync(fd, buf, 0, len, size - len)).toString("utf8").split("\n");
      if (lines[lines.length - 1] === "") lines.pop();
      // Below the whole file the first line may be cut: it counts only past n.
      if (len === size || lines.length > n) return lines.slice(-n);
    }
  } finally {
    fs.closeSync(fd);
  }
}

// The last API call's input size from the transcript's last 100 lines; undefined when none can be read.
function lastSize(file: string): number | undefined {
  let lines: string[];
  try {
    lines = tail(file, 100);
  } catch {
    return undefined;
  }
  let usage: unknown;
  for (const l of lines) {
    try {
      const o: unknown = JSON.parse(l);
      const u = at(o, "message", "usage");
      if (at(o, "type") === "assistant" && u !== null && typeof u === "object" && !Array.isArray(u)) usage = u;
    } catch {
      // not a JSON line
    }
  }
  if (usage === undefined) return undefined;
  const n = (k: string) => at(usage, k) ?? 0;
  const parts = [n("input_tokens"), n("cache_creation_input_tokens"), n("cache_read_input_tokens")];
  if (!parts.every((p) => typeof p === "number")) return undefined;
  const size = (parts as number[]).reduce((a, b) => a + b, 0);
  return /^[0-9]+$/.test(String(size)) ? size : undefined;
}

export default function contextLimit(p: Payload): Result | undefined {
  const cwd = text(p.cwd);
  const cfg = akConfig(cwd || shellPwd());
  if (cfg === undefined) return;
  const warn = tokens(at(cfg, "context", "warnTokens"));
  const stop = tokens(at(cfg, "context", "stopTokens"));
  if (!warn && !stop) return;

  const event = text(p.hook_event_name);
  // Nothing this event can say: skip the transcript read (it runs on every tool call, twice).
  if (!((event === "PreToolUse" && stop) || (event === "PostToolUse" && warn))) return;
  const agent = safe(text(p.agent_id));
  const marker = `${tmpDir()}/agent-kit-context-warned-${safe(text(p.session_id))}${agent ? `-${agent}` : ""}`;
  if (event === "PostToolUse" && fs.existsSync(marker)) return;
  let transcript = text(p.transcript_path);
  // Inside a subagent transcript_path is the lead's; the subagent's own file sits beside it (trial A9).
  if (agent) transcript = `${transcript.replace(/\.jsonl$/, "")}/subagents/agent-${agent}.jsonl`;
  if (!transcript) return;
  // The last API call's input size; the call that ran this tool is not written yet, so it is one call behind.
  const size = lastSize(transcript);
  if (size === undefined) return;

  const save =
    "run `ak-state save` from the work's worktree (`cd <worktree> && ak-state save`), then fill every section of the file it prints under .agent-kit/state/ (where it stopped, next step, done with evidence, tried and did not work (and why), open questions, files touched, last failing gate); this is what /ak-save does";
  const fresh =
    "then tell the user they may continue in a fresh session (/clear or a new claude) with /ak-resume <the file name without .md>. A teammate: SendMessage your lead the state file name instead; a subagent: name it in your final reply";

  if (event === "PreToolUse" && stop && size >= Number(stop)) {
    const tool = text(p.tool_name);
    if (["Read", "Write", "Edit", "MultiEdit"].includes(tool)) {
      const fp = normpath(text(at(p, "tool_input", "file_path")));
      if (/\/\.agent-kit\/state\/.*\.md$/s.test(fp) && !fp.includes("..")) return;
    } else if (tool === "Bash") {
      // One optional `cd <path> &&` first (bare, or quoted with no $, backtick or backslash inside):
      // ak-state reads the branch and worktree from its cwd. No other shell metacharacters.
      const re = /^(cd +([A-Za-z0-9_./~-]+|"[^"$`\\]+"|'[^']+') *&& *)?([A-Za-z0-9_./~-]*\/)?ak-state( +[A-Za-z0-9_./@:-]+)* *$/;
      if (re.test(text(at(p, "tool_input", "command")))) return;
    } else if (tool === "AskUserQuestion" || tool === "SendMessage") return;
    return deny(
      `agent-kit context limit: this context is about ${size} tokens, at or over context.stopTokens (${stop}), so only saving runs until a new session (Read/Write/Edit of .agent-kit/state/*.md, \`ak-state\` optionally after \`cd <path> &&\`, AskUserQuestion and SendMessage pass; /reflect needs more, so it no longer runs here). Save now: ${save}; ${fresh}.`,
    );
  }

  if (event === "PostToolUse" && warn && size >= Number(warn) && (!stop || size < Number(stop))) {
    try {
      fs.closeSync(fs.openSync(marker, "a"));
    } catch {
      // touch failed: warn again next time
    }
    const atStop = stop ? `; at ${stop} only saving will run` : "";
    const head = `agent-kit context limit: this context is about ${size} tokens, past context.warnTokens (${warn})${atStop}.`;
    if (process.env.AK_UNATTENDED === "on")
      return context(
        "PostToolUse",
        `${head} Unattended run (AK_UNATTENDED=on): nobody can answer, so save now without asking: ${save}. Then commit and push the work on its branch and report the state file name to whoever started this run: a teammate, or a session another session started, sends it with SendMessage; a subagent names it in its final reply.`,
      );
    const below = stop ? `; it runs only below ${stop}` : "";
    return context(
      "PostToolUse",
      `${head} Propose to the user now to save the work for a fresh session (/ak-save), and save only on their yes (a teammate or subagent has no user to ask: it saves at once and skips /reflect): ${save}. Once saved and before the session closes, offer the user /reflect for the close-out (they type it; it never runs unprompted${below}); ${fresh}.`,
    );
  }
}

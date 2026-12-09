// ak-quality hook check record-edits (hooks/main.mjs PostToolUse record-edits)
// event: PostToolUse matcher: Edit|Write decisions: pass fails: open
// writes: ${TMPDIR}/agent-kit-edited-<session>[-agent-<agent>], ${TMPDIR}/agent-kit-stop-<session>.stamp network: none switch: hooks.endOfTurnChecks
// Appends the edited path for stop-quality-gate.ts (a subagent's to its own list), only when qualityGates.endOfTurn or .formatCheck is set; while hooks.endOfTurnChecks is "off" it moves the Stop gate's reference time instead.

import * as fs from "node:fs";
import { shellPwd, at, hookMode, loadConfig, normpath, text, tmpDir, truthy, type Payload, type Result } from "../lib.ts";

// agentList(tmp, session, agent): a running subagent's edit list ("" agent: the session's own).
export const agentList = (tmp: string, session: string, agent: string): string =>
  `${tmp}/agent-kit-edited-${session}${agent ? `-agent-${agent.replace(/[^A-Za-z0-9_-]/g, "")}` : ""}.txt`;

export default function recordEdits(p: Payload): Result | undefined {
  const session = p.session_id === undefined || p.session_id === null || p.session_id === false ? "nosession" : text(p.session_id);
  const L = loadConfig(text(p.cwd) || shellPwd());
  if (hookMode("endOfTurnChecks", L).mode === "off") {
    // A file edited while the checks are off is never gated once they are back on: the Stop gate's reference time
    // (stop-quality-gate's stamp) moves past it.
    try {
      const f = `${tmpDir()}/agent-kit-stop-${session}.stamp`;
      fs.closeSync(fs.openSync(f, "a"));
      fs.utimesSync(f, new Date(), new Date());
    } catch {
      // unwritable temp dir
    }
    return;
  }
  let input = text(at(p, "tool_input", "file_path"));
  if (!input) return;
  input = normpath(input);
  const qg = at(L.config, "qualityGates");
  if (!(truthy(at(qg, "endOfTurn")) || truthy(at(qg, "formatCheck")))) return;
  // Append-only (O_APPEND-atomic under concurrent hooks); the Stop hook dedups at read time.
  try {
    fs.appendFileSync(agentList(tmpDir(), session, text(p.agent_id)), `${input}\n`);
  } catch {
    // unwritable temp dir: the stop gate sees no edits
  }
}

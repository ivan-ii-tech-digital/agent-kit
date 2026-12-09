// ak-quality hook check stop-quality-gate (hooks/main.mjs Stop|SessionStart|SubagentStop stop-quality-gate)
// event: Stop|SubagentStop|SessionStart matcher: none|startup|clear|resume decisions: block|pass fails: open
// writes: ${TMPDIR}/agent-kit-{edited,stop}-<session>[-agent-<agent>] network: none switch: hooks.endOfTurnChecks hooks.defectExcuses
// Edited roots need a passing ak-check-all --stop stamp for their current files (qualityGates.endOfTurn + formatCheck); devServers.ports enables the stray-listener check (only listeners this session started block), ignoredListeners exempts matching commands; hooks.defectExcuses blocks once on a found defect set aside; another worktree locked by its agent waits until that agent finished.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  akConfig,
  alive,
  at,
  cwds,
  git,
  homeDir,
  hookMode,
  listeners,
  loadConfig,
  normpath,
  ownPid,
  pretty,
  procArgs,
  runBin,
  shellPwd,
  startTime,
  text,
  tmpDir,
  truthy,
  type Payload,
  type Result,
} from "../lib.ts";
import { commonDir, entries } from "./post-edit-gate.ts";
import { agentList } from "./record-edits.ts";

const AKC = path.join(import.meta.dirname, "../../bin/ak-check-all");

// ---------------------------------------------------------------- small helpers

// or(a, b): jq's `a // b`.
const or = (a: unknown, b: unknown): unknown => (truthy(a) ? a : b);

const read = (f: string): string | undefined => {
  try {
    return fs.readFileSync(f, "utf8");
  } catch {
    return undefined;
  }
};
const append = (f: string, s: string): void => {
  try {
    if (s) fs.appendFileSync(f, s);
  } catch {
    // unwritable temp dir: nothing kept
  }
};
const isFile = (f: string): boolean => {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false;
  }
};
// mtimeNs(f): the modification time in ns (bash -nt compares at that precision); undefined when missing.
const mtimeNs = (f: string): bigint | undefined => {
  try {
    return fs.statSync(f, { bigint: true }).mtimeNs;
  } catch {
    return undefined;
  }
};
// secs(f): `date -r f +%s`.
const secs = (f: string): number | undefined => {
  const ns = mtimeNs(f);
  return ns === undefined ? undefined : Number(ns / 1_000_000_000n);
};
const touch = (f: string): void => {
  try {
    fs.closeSync(fs.openSync(f, "a"));
    const now = new Date();
    fs.utimesSync(f, now, now);
  } catch {
    // unwritable temp dir
  }
};
// out(r): command output as `$(...)` keeps it (trailing newlines cut).
const out = (s: string): string => s.replace(/\n+$/, "");
const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");
// gitTop(dir): `git -C dir rev-parse --show-toplevel` in normpath form, undefined when not a checkout.
export function gitTop(dir: string): string | undefined {
  const r = git(["rev-parse", "--show-toplevel"], dir);
  return r.status === 0 ? normpath(out(r.stdout)) : undefined;
}
// changed(root): `git diff --name-only HEAD` then `git ls-files -o --exclude-standard`, unquoted names.
const changed = (root: string): string[] => [
  ...lines(git(["-c", "core.quotePath=false", "diff", "--name-only", "HEAD"], root).stdout),
  ...lines(git(["-c", "core.quotePath=false", "ls-files", "-o", "--exclude-standard"], root).stdout),
];
// lockedRoots(dir, transcript): the worktrees of dir's repository that `git worktree list` marks locked, left out: a
// lock whose "(pid N" is gone, and an agent's lock ("claude agent agent-<id>", held by the lead's process) whose agent
// finished: "finished": true in <transcript without .jsonl>/subagents/agent-<id>.meta.json (Claude Code's own record).
export function lockedRoots(dir: string, transcript: string): string[] {
  const finished = (id: string): boolean => {
    try {
      return JSON.parse(read(`${transcript.replace(/\.jsonl$/, "")}/subagents/agent-${id}.meta.json`) ?? "").finished === true;
    } catch {
      return false;
    }
  };
  const roots: string[] = [];
  let wt = "";
  for (const l of lines(git(["worktree", "list", "--porcelain"], dir).stdout)) {
    if (l.startsWith("worktree ")) wt = normpath(l.slice(9));
    else if (l === "locked" || l.startsWith("locked ")) {
      const pid = /\(pid (\d+)/.exec(l)?.[1];
      const id = /^locked claude agent agent-([A-Za-z0-9]+)/.exec(l)?.[1];
      if (wt && (!pid || alive(pid)) && !(id && transcript && finished(id))) roots.push(wt);
    }
  }
  return roots;
}
// jqStr(v): a value as `jq -r` prints it (strings raw, the rest compact JSON).
const jqStr = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

// shq(s): bash's `printf %q`. shortcut: a name with control characters gets $'...' with \t \n \r only escaped
// (bash also octal-escapes the rest); upgrade if such paths ever show up.
export function shq(s: string): string {
  if (s === "") return "''";
  if (/[\x00-\x1f\x7f]/.test(s))
    return `$'${s.replace(/[\\']/g, "\\$&").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r")}'`;
  return s.replace(/[ '"\\|&;()<>!{}*[\]?^$`,]|^[~#]/g, "\\$&");
}

// ---------------------------------------------------------------- excuse backstop

const SP = "[ \\t\\n\\v\\f\\r]"; // awk/grep [[:space:]] (ASCII)
const FENCE = new RegExp(`^${SP}*(\`\`\`|~~~)`);
const NUMBERED = new RegExp(`^${SP}*(\\*\\*)?q?[0-9]+[.):]`);
const LABEL = new RegExp(`^${SP}*([-*+]${SP}+)?\\*\\*(what|how)[^A-Za-z0-9]`, "i");
const TP =
  "can'?not|can't|won't|unable|not ours|not (our|my) (bug|code|issue)|out of (our )?(reach|control|hands)|upstream|vendor'?s|left (it )?(alone|as is)|ignor|nothing (we|i) can|their (bug|issue|problem)";
const EXCUSE = new RegExp(
  `pre-?existing|out of (slice )?scope|not in (this |the )?(slice |pr )?scope|product decision|third[- ]party.*(${TP})|(${TP}).*third[- ]party|noted,? but|known issues?|not from this (pr|change|branch)|only a devtools hint`,
  "i",
);
const REPORT_SHAPE = /found, (needs your call|out of reach)/i;
// Negated or descriptive uses set nothing aside: "no known issues", "nothing here is out of scope", "the
// pre-existing test still passes", "kept the pre-existing behaviour"; not "no known issues besides …", "kept the
// pre-existing bug", "the pre-existing tests still fail".
const DESCRIBED =
  /\bno (other |new |remaining )?known issues?\b(?!,? (besides|except|but|other than)\b)|\bnothing( \w+){0,3} out of (slice )?scope|\b(kept|keeps?|keeping|preserv\w*) (the |its |their )?pre-?existing\b(?!( \w+)? (bug|fail|error|issue|warning|flak)\w*)|\bpre-?existing (tests?|behaviou?r|code) (\w+ )?still (pass|work|hold)\w*/gi;

// afterQuestion(msg): the lines outside code after the last numbered question whose item names a recommended option.
function afterQuestion(msg: string): string[] {
  const l: string[] = [];
  let code = false;
  let q = 0;
  let last = 0;
  for (const line of msg.split("\n")) {
    if (FENCE.test(line)) {
      code = !code;
      continue;
    }
    if (code) continue;
    l.push(line);
    const n = l.length;
    const low = line.toLowerCase();
    if (NUMBERED.test(low)) q = low.includes("?") ? n : 0;
    if (q && n - q <= 5 && low.includes("recommend")) last = q;
  }
  return l.slice(last);
}

// hasSha(line): a maximal hex run of 7-40 chars with a letter a-f (a CI run id or issue number is digits only),
// not touching a letter or digit.
function hasSha(line: string): boolean {
  for (const m of line.matchAll(/[0-9A-Fa-f]+/g)) {
    const t = m[0];
    const b = line[m.index - 1] ?? "";
    const a = line[m.index + t.length] ?? "";
    if (t.length >= 7 && t.length <= 40 && /[A-Fa-f]/.test(t) && !/[A-Za-z0-9]/.test(b) && !/[A-Za-z0-9]/.test(a)) return true;
  }
  return false;
}

// excuses(msg): up to 5 lines of the final message that set a found defect aside without a fix (fixing-found-bugs).
// A phrase in backticks or double quotes, or a negated or descriptive use (DESCRIBED), is not a set-aside; bold
// What/How bullets explain a component.
export function excuses(msg: string): string {
  if (!msg) return "";
  return afterQuestion(msg)
    .map((l) => l.replace(/`[^`]*`/g, "").replace(/"[^"]*"/g, "").replace(/“[^”]*”/g, "").replace(DESCRIBED, ""))
    .filter((l) => !LABEL.test(l) && EXCUSE.test(l) && !REPORT_SHAPE.test(l) && !hasSha(l))
    .slice(0, 5)
    .join("\n")
    .replace(/\n+$/, "");
}

// ---------------------------------------------------------------- transcript: who changed what

// isoSecs(v): jq's `strings | sub("\\.[0-9]+"; "") | fromdateiso8601`, undefined where jq gives empty.
function isoSecs(v: unknown): number | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\.[0-9]+/, "");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(s)) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t / 1000;
}

interface Own {
  edits: Set<string>; // file paths of the session's Edit/Write/NotebookEdit calls
  windows: [number, number][]; // [start, end] seconds of its Bash calls
}

// ownWork(transcript, since): what the session did itself, from the last 2000 transcript lines; undefined
// ("unknown") when the tail does not reach back to since or cannot be read.
function ownWork(transcript: string, since: number): Own | undefined {
  const raw = read(transcript);
  if (raw === undefined) return undefined;
  const all = raw.split("\n");
  if (all.at(-1) === "") all.pop();
  const objs: Record<string, unknown>[] = [];
  for (const line of all.slice(-2000)) {
    try {
      const o: unknown = JSON.parse(line);
      if (o !== null && typeof o === "object" && !Array.isArray(o)) objs.push(o as Record<string, unknown>);
    } catch {
      // not JSON: skipped, as fromjson?
    }
  }
  const ts = objs.map((o) => isoSecs(o.timestamp)).filter((t): t is number => t !== undefined);
  if (!ts.length || Math.min(...ts) > since) return undefined;
  const items = (o: Record<string, unknown>, type: string) =>
    entries(at(o, "message", "content")).filter(
      (c): c is Record<string, unknown> => c !== null && typeof c === "object" && !Array.isArray(c) && (c as Record<string, unknown>).type === type,
    );
  const ends = new Map<string, number>();
  for (const o of objs) {
    const t = isoSecs(o.timestamp);
    if (o.type !== "user" || t === undefined) continue;
    for (const c of items(o, "tool_result")) ends.set(truthy(c.tool_use_id) ? jqStr(c.tool_use_id) : "", t);
  }
  const own: Own = { edits: new Set(), windows: [] };
  const now = Math.floor(Date.now() / 1000);
  for (const o of objs) {
    const t = isoSecs(o.timestamp);
    if (o.type !== "assistant" || t === undefined) continue;
    for (const c of items(o, "tool_use")) {
      if (c.name === "Bash") {
        if (typeof c.id !== "string") return undefined; // jq: indexing an object with a non-string fails the whole read
        own.windows.push([t, Math.floor(ends.get(c.id) ?? now)]);
      }
      const p = or(at(c, "input", "file_path"), at(c, "input", "notebook_path"));
      if (typeof p === "string") own.edits.add(p);
    }
  }
  return own;
}

// ---------------------------------------------------------------- the check

export default function stopQualityGate(p: Payload): Result | undefined {
  const cwd = text(p.cwd) || shellPwd();
  const L = loadConfig(cwd);
  const endOfTurn = hookMode("endOfTurnChecks", L).mode === "on";
  // the excuse check is its own switch: it runs with the end-of-turn checks off
  const defectExcuses = hookMode("defectExcuses", L).mode === "on";
  if (!endOfTurn && !defectExcuses) return;
  const session = truthy(p.session_id) ? text(p.session_id) : "nosession";
  const stopHookActive = text(or(p.stop_hook_active, false)) === "true";
  const event = text(or(p.hook_event_name, "Stop"));
  const transcript = text(p.transcript_path);
  const tmp = tmpDir();
  const stamp = `${tmp}/agent-kit-stop-${session}.stamp`;
  const acc = `${tmp}/agent-kit-edited-${session}.txt`;
  const blocks = `${tmp}/agent-kit-stop-${session}.blocks`;
  const seen = `${tmp}/agent-kit-stop-${session}.listeners`;
  const edited = new Map<string, string[]>(); // checkout root -> paths relative to it
  const add = (root: string, rel: string) => edited.set(root, [...(edited.get(root) ?? []), rel]);
  // Session start sets the reference time, so the first Stop gates only files touched in this session.
  if (event === "SessionStart") {
    if (mtimeNs(stamp) === undefined) touch(stamp);
    return;
  }

  let failures = "";
  let gateFailures = ""; // stop-gate findings: block up to twice per file state and result kind (key), others once per turn
  let notes = "";
  let key = "";
  const kinds = new Map<string, "none" | "running" | "fail">(); // checkout root -> its stop-gate result kind
  const join = (a: string, b: string, sep = "\n\n") => (a ? `${a}${sep}${b}` : b);
  const keep = (root: string) => append(acc, (edited.get(root) ?? []).filter((r) => r).map((r) => `${root}/${r}\n`).join(""));

  // Opt-in excuse backstop for the fixing-found-bugs skill (phrases from its Rationalizations table): a phrase
  // in the final message, outside code and with no commit sha or the skill's report shape on its line.
  const excuseBackstop = () => {
    if (!defectExcuses) return;
    const found = excuses(text(p.last_assistant_message));
    if (found)
      failures = join(
        failures,
        `Excuse backstop (fixing-found-bugs skill): the final message sets a found defect aside without a fix:
${found}
A found bug is in your scope: fix it (own commit, sha on that line), make it a clarify-first question with your recommended fix, or say what was tried and where the boundary is ("Found, out of reach: …"). (ak-quality: defect excuses; hooks.defectExcuses: "off" to disable)`,
      );
  };

  // finish: block with every failure. Stop-gate findings block at most twice per file state and result kind, then
  // the turn ends with them shown (paths kept while no result or a run: a later failing result still blocks);
  // other failures block once (a stop already blocked only reports them).
  const finish = (): Result | undefined => {
    if (!failures && !gateFailures) return notes ? { out: pretty({ systemMessage: notes }) } : undefined;
    let n = 0;
    const all = gateFailures && failures ? `${gateFailures}\n\n${failures}` : gateFailures + failures;
    if (gateFailures) {
      const [k, c] = (read(blocks) ?? "").replace(/\n$/, "").split("\t");
      if (k === key) n = Number(c) || 0;
    }
    if (gateFailures && n >= 2) {
      const ks = [...kinds.values()];
      for (const [root, k] of kinds) if (k !== "fail") keep(root);
      const what = ks.includes("fail")
        ? "gates still failing after 2 blocks for these files (the fixing-found-bugs rule applies: fix them or report them as found)"
        : `${ks.includes("running") ? "gates still running" : "no stop-gate result"} after 2 blocks for these files (checked again at the next stop)`;
      return { out: pretty({ systemMessage: `Stop quality gate: ${what}:\n\n${all}` }) };
    }
    if (!gateFailures && stopHookActive) return { err: `Stop quality gate still failing (not blocking again):\n${failures}\n` };
    if (gateFailures) {
      try {
        fs.writeFileSync(blocks, `${key}\t${n + 1}\n`);
      } catch {
        // unwritable temp dir: the cap counts from 0 again
      }
    }
    // Keep this stop's paths for the retry Stop, so a file still failing is re-checked and reported.
    for (const root of edited.keys()) keep(root);
    return {
      out: pretty({
        decision: "block",
        reason: `${endOfTurn ? 'End-of-turn checks failed — fix before finishing (ak-quality: hooks.endOfTurnChecks: "off" to disable):\n\n' : ""}${all}${notes ? `\n\n${notes}` : ""}`,
      }),
    };
  };

  // End-of-turn checks off: the excuse check alone (blocks once, never while stop_hook_active).
  if (!endOfTurn) {
    excuseBackstop();
    return finish();
  }

  // handOver(list): a subagent's edits join the session's, so this or the next Stop gates them.
  const handOver = (list: string) => {
    // The list goes only after its paths are appended: a failed read or append keeps it for the next Stop.
    try {
      const text = fs.readFileSync(list, "utf8");
      if (text) fs.appendFileSync(acc, text);
      fs.rmSync(list, { force: true });
    } catch {
      // unreadable or unwritable temp dir: its paths are read again at the next hand-over (the gate dedups)
    }
  };
  // A finished subagent hands its edits over; so does a lead that carries an agent_id itself (`--agent`).
  if (truthy(p.agent_id)) handOver(agentList(tmp, session, text(p.agent_id)));

  // A subagent's stop runs the excuse backstop alone: the gates, format check and listener check run
  // at the session's Stop, and the edit record they read belongs to the whole session.
  const sessionRoot = event === "SubagentStop" ? undefined : gitTop(cwd);
  if (sessionRoot === undefined) {
    excuseBackstop();
    return finish();
  }
  const sessionCommon = commonDir(cwd);
  const mainRoot = path.posix.dirname(normpath(sessionCommon));

  // A running subagent's list (written to in the last hour) names checkouts that wait for it: its edits would change
  // their files before every stop. An older list lost its SubagentStop (killed, or the session ended): it is handed
  // over now, so its edits are gated.
  const agentRoots = new Set<string>();
  const prefix = `agent-kit-edited-${session}-agent-`; // agentList(tmp, session, <agent>)
  let names: string[] = [];
  try {
    names = fs.readdirSync(tmp).filter((n) => n.startsWith(prefix));
  } catch {
    // no temp dir: no subagent lists
  }
  for (const n of names) {
    const ns = mtimeNs(`${tmp}/${n}`);
    if (ns === undefined) continue;
    if (Date.now() - Number(ns / 1_000_000n) > 3_600_000) {
      handOver(`${tmp}/${n}`);
      continue;
    }
    for (const dir of new Set(lines(read(`${tmp}/${n}`) ?? "").map((f) => path.posix.dirname(f)))) {
      const root = gitTop(dir);
      if (root !== undefined) agentRoots.add(root);
    }
  }

  const recorded = [...new Set(lines(read(acc) ?? ""))].sort();
  for (let f of recorded) {
    if (!f.startsWith("/")) f = `${cwd}/${f}`;
    if (!isFile(f)) continue;
    const root = gitTop(path.posix.dirname(f));
    // Only the session's repository family (its worktrees): a cloned or foreign checkout's gates never run.
    if (root === undefined || commonDir(root) !== sessionCommon) continue;
    add(root, f.startsWith(`${root}/`) ? f.slice(root.length + 1) : f);
  }
  try {
    fs.rmSync(acc, { force: true });
  } catch {
    // unwritable temp dir
  }

  // Bash-made edits (sed/cp/scripts): changed or untracked files touched since the previous stop, in
  // the session's own checkout only: the primary checkout's dirty files may be another session's work.
  const stampNs = mtimeNs(stamp);
  for (const rel of changed(sessionRoot)) {
    const f = `${sessionRoot}/${rel}`;
    if (!isFile(f)) continue;
    if (stampNs !== undefined && !((mtimeNs(f) ?? 0n) > stampNs)) continue;
    add(sessionRoot, rel);
  }

  // Checkouts a running subagent of this session edits wait for it (below). Their paths are kept; its SubagentStop
  // hands over its own.
  for (const root of [...edited.keys()]) {
    if (!agentRoots.has(root)) continue;
    if (!stopHookActive) notes = join(notes, `Stop gates for ${root}: a subagent of this session still edits it; checked at the first stop after it finishes.`, "\n");
    keep(root);
    edited.delete(root);
  }
  // Another worktree that is locked (Claude Code locks an isolated agent's worktree while the agent lives) is its
  // agent's to gate: a subagent that ends a turn or edits only through Bash hands its paths over mid-work. They are
  // kept and gated at the first stop after the lock goes or its agent finished. A lock naming a "(pid N" that is gone
  // is stale.
  for (const root of lockedRoots(sessionRoot, transcript)) {
    if (root === sessionRoot || !edited.has(root)) continue;
    if (!stopHookActive) notes = join(notes, `Stop gates for ${root}: its agent holds the worktree (locked) and runs its own gates; checked at the first stop after the lock is released.`, "\n");
    keep(root);
    edited.delete(root);
  }

  // Outside changes: session-checkout files changed since the previous stop that this session neither edited
  // (Edit/Write/NotebookEdit in its transcript) nor wrote during one of its Bash calls (mtime inside the call,
  // from the transcript's timestamps). Another agent or an editor works here; its changes would invalidate the
  // stamp before every stop, so the checkout's gates wait and its paths are kept (agents use their own worktree).
  // No transcript, or a tail that does not reach back to the previous stop: every change is the session's own.
  // shortcut: a background Bash job of the session that writes after its call returned counts as outside.
  const outside: string[] = [];
  const since = secs(stamp);
  if (edited.get(sessionRoot)?.length && since !== undefined && transcript) {
    const own = ownWork(transcript, since);
    if (own) {
      for (const rel of edited.get(sessionRoot) ?? []) {
        const f = `${sessionRoot}/${rel || "/"}`;
        if (!isFile(f) || own.edits.has(`${sessionRoot}/${rel}`)) continue;
        const m = secs(f);
        if (m === undefined || !(m > since)) continue;
        if (own.windows.some(([s, e]) => m >= s - 1 && m <= e + 2)) continue;
        if (!outside.includes(rel)) outside.push(rel);
      }
    }
  }
  if (outside.length) {
    if (!stopHookActive)
      notes = join(
        notes,
        `Files in this checkout are changing outside this session (${outside.slice(0, 5).join(",").replaceAll(",", ", ")}): another agent or an editor works here; agents must use their own worktree (rule). Its stop gates wait until the changes stop.`,
        "\n",
      );
    keep(sessionRoot);
    edited.delete(sessionRoot);
  }
  touch(stamp);

  // Gates never run here: a hook timeout would cut off a long suite. The agent runs `ak-check-all --stop` in
  // the background, which keeps a stamp per file state; this hook only reads the stamp of the current files.
  // busy(root): a recorded or git-changed file of that checkout changed in the last 2 minutes.
  const busy = (root: string): boolean =>
    [...(edited.get(root) ?? []), ...changed(root)].some((rel) => {
      try {
        return Date.now() - fs.lstatSync(`${root}/${rel}`).mtimeMs < 120_000;
      } catch {
        return false;
      }
    });
  const result = (res: string): string => {
    try {
      return text(at(JSON.parse(read(res) ?? ""), "result"));
    } catch {
      return "";
    }
  };
  for (const [root, rels] of [...edited]) {
    if (!rels.length) continue;
    const qg = at(akConfig(root), "qualityGates");
    if (!truthy(at(qg, "endOfTurn")) && !truthy(at(qg, "formatCheck"))) continue;
    const r = runBin(AKC, ["--stamp"], { cwd: root, env: { ...process.env, PWD: root } });
    if (r.status !== 0) continue;
    const res = out(r.stdout);
    // Another checkout still changing (a background agent works there): its stamp would go stale before the
    // next stop and this session cannot settle it, so it waits; its paths are kept for a later stop.
    if (root !== sessionRoot && result(res) !== "pass" && busy(root)) {
      notes = join(notes, `Stop gates for ${root}: busy, checked when its work settles (files changed in the last 2 minutes).`, "\n");
      keep(root);
      edited.delete(root);
      continue;
    }
    const tag = root === sessionRoot ? "" : ` [${root}]`;
    const cmd = `cd ${shq(root)} && ${shq(AKC)} --stop`;
    const base = res.replace(/\.json$/, "");
    // the lock is "<pid> <start time>" (ak-check-all): a live pid started at another time was reused, so no run goes
    const lock = (read(`${base}.lock`) ?? "").split("\n")[0].trim();
    let pid = lock.split(/\s+/)[0];
    const pst = lock.slice(pid.length).trim();
    if (pst && startTime(pid) !== pst) pid = "";
    const kind = isFile(res) ? (result(res) === "pass" ? "pass" : "fail") : /^[0-9]+$/.test(pid) && Number(pid) > 0 && alive(pid) ? "running" : "none";
    key += `${res}:${kind} `;
    if (kind === "pass") continue;
    kinds.set(root, kind);
    if (kind === "fail") {
      let failed = "";
      try {
        const v = at(JSON.parse(read(res) ?? ""), "failed");
        if (Array.isArray(v)) failed = v.map((x) => (x === null ? "" : jqStr(x))).join(", ");
      } catch {
        // unreadable stamp: no names
      }
      gateFailures = join(
        gateFailures,
        `Stop gates failed for the current files${tag}: ${failed}. Output: ${base}.log
Fix the cause, then run them again in the background (Bash tool, run_in_background: true): ${cmd}`,
      );
    } else if (kind === "running") {
      gateFailures = join(
        gateFailures,
        `Stop gates running for the current files${tag} (pid ${pid}): wait for ak-check-all to finish (its background task reports when it is done; \`${cmd}\` in the foreground waits for it and prints the result), then finish.`,
      );
    } else {
      gateFailures = join(
        gateFailures,
        `No stop-gate result for the current files${tag}. Start the gates in the background (Bash tool, run_in_background: true): ${cmd}
Wait for it to finish, fix what fails, then finish.`,
      );
    }
  }

  const cwdCfg = akConfig(cwd);
  const portsCfg = at(cwdCfg, "guardrails", "devServers", "ports");
  if (Array.isArray(portsCfg)) {
    const ports = ` ${portsCfg.map(jqStr).join(" ")} `;
    const allow = entries(at(cwdCfg, "guardrails", "devServers", "ignoredListeners"))
      .filter(truthy)
      .flatMap((v) => jqStr(v).split("\n"))
      .filter((s) => s);
    let wtRoot = text(at(cwdCfg, "worktrees", "root")) || ".claude/worktrees";
    if (!wtRoot.startsWith("/")) wtRoot = `${mainRoot}/${wtRoot}`;
    // listeners() is undefined where the OS can't tell: the check is then off.
    const seenLines = lines(read(seen) ?? "");
    const rows = [...new Set((listeners() ?? []).map(([port, pid]) => `${port}\t${pid}`))].sort();
    for (const row of rows) {
      const [port, pid] = row.split("\t");
      if (!pid || ports.includes(` ${port} `)) continue;
      const lcwd = (cwds(pid) ?? []).map(([, d]) => d).join("\n");
      const cmd = procArgs(pid);
      // The claude CLI binary is agent infrastructure like codex, never a QA server:
      // the interactive session itself always holds an internal listener port.
      if (cmd.startsWith("codex ") || cmd.includes("/codex ") || cmd.includes("/claude/versions/")) continue;
      if (allow.some((pat) => cmd.includes(pat))) continue;
      if (lcwd.startsWith(`${homeDir()}/actions-runner/`)) continue;
      const lc = `${lcwd}/`;
      if (lc.startsWith(`${sessionRoot}/`)) {
        if (sessionRoot === mainRoot && lc.startsWith(`${wtRoot}/`)) continue;
      } else if (lc.startsWith(`${wtRoot}/`) || !lc.startsWith(`${mainRoot}/`)) continue;
      const shownCmd = cmd.replace(/ $/, "");
      // Only a listener this session started (its CLAUDE_CODE_SESSION_ID) blocks; anyone else's is the user's
      // to stop: mentioned once per session, never with a kill.
      if (ownPid(pid, session)) {
        failures = join(failures, `Stray listener: PID ${pid} on :${port} (${shownCmd}, cwd ${lcwd}), started by this session. Stop it (kill ${pid}) before finishing.`);
      } else if (!seenLines.includes(`${pid}:${port}`)) {
        seenLines.push(`${pid}:${port}`);
        append(seen, `${pid}:${port}\n`);
        notes = join(notes, `Listener PID ${pid} on :${port} (${shownCmd}, cwd ${lcwd}) was not started by this session: left running (only the user stops it).`, "\n");
      }
    }
  }

  excuseBackstop();
  return finish();
}

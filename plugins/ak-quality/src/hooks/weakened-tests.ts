// ak-quality hook check weakened-tests (hooks/main.mjs Stop|PostToolUse weakened-tests)
// event: Stop|PostToolUse matcher: none|Edit|Write decisions: block|pass fails: open
// writes: ${TMPDIR}/agent-kit-weakened-<session>.json, ${TMPDIR}/agent-kit-weakened-roots-<session>.txt network: none switch: hooks.weakenedTests
// At the lead's Stop reports deleted tests and added skip/only markers in each checkout of the session's repository family since its development branch's merge-base (a new or changed set once); "strict" blocks at most twice per set, then shows the cap notice; godMode keeps the report. PostToolUse records the edited file's checkout root.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, at, block, branches, combine, hookMode, loadConfig, normpath, shellPwd, shown, text, tmpDir, truthy, type Payload, type Result } from "../lib.ts";
import { BUDGET, changes, findings, globNotice, mergeBase, NOTE, render, testFile, testGlobs, ZERO, type Block, type Change, type Found } from "../weakened-tests.ts";
import { commonDir } from "./post-edit-gate.ts";
import { gitTop, lockedRoots } from "./stop-quality-gate.ts";

const sha1 = (s: string): string => createHash("sha1").update(s).digest("hex");

// The session state: digests and counts only (no path, title or snippet).
interface State {
  roots: Record<string, { key: string; set: string; shown: string; hard?: boolean }>; // per checkout (sha1 of its root): cache key, set, set shown last, set holds more than replaced-test notes
  counts: Record<string, number>; // strict: blocks per distinct set of the stop
  capped: string[]; // strict: sets that reached the cap (silent for the rest of the session)
  globNotice: string[]; // qualityGates.testFiles values (sha1 of their JSON) whose ignored entries were named
}
// readState(f): the state; undefined when the file exists but cannot be read as one (the block count is then unknown).
const readState = (f: string): State | undefined => {
  let raw: string;
  try {
    raw = fs.readFileSync(f, "utf8");
  } catch {
    return { roots: {}, counts: {}, capped: [], globNotice: [] };
  }
  try {
    const v = JSON.parse(raw);
    const obj = (x: unknown) => x !== null && typeof x === "object" && !Array.isArray(x);
    return obj(v) && obj(v.roots) && obj(v.counts) && Array.isArray(v.capped) && Array.isArray(v.globNotice) ? (v as State) : undefined;
  } catch {
    return undefined;
  }
};
// writeState: a temp file renamed into place, mode 0600; false when the temp dir is not writable.
function writeState(f: string, s: State): boolean {
  const t = `${f}.${process.pid}`;
  try {
    fs.writeFileSync(t, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(t, f);
    return true;
  } catch {
    try {
      fs.rmSync(t, { force: true });
    } catch {
      // no temp dir at all
    }
    return false;
  }
}
const lines = (f: string): string[] => {
  try {
    return fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

// setLines(root, found): the finding set as sorted lines, no line numbers (a marker by its snippet).
const setLines = (root: string, f: Found): string[] =>
  [
    ...f.findings.map((x) => `${root}\t${x.kind}\t${x.path}\t${x.name ?? x.snippet ?? ""}\t${x.now ?? ""}`),
    ...f.over.map((p) => `${root}\tover\t${p}`),
    ...f.unreadable.map((p) => `${root}\tunreadable\t${p}`),
    ...f.broke.map((p) => `${root}\tbroke\t${p}`),
  ].sort();

export default function weakenedTests(p: Payload): Result | undefined {
  const event = text(p.hook_event_name) || "Stop";
  if (event !== "Stop" && event !== "PostToolUse") return; // SubagentStop: the lead's Stop reports
  const cwd = text(p.cwd) || shellPwd();
  const L = loadConfig(cwd);
  const mode = hookMode("weakenedTests", L).mode;
  if (mode === "off") return;
  const session = (truthy(p.session_id) ? text(p.session_id) : "nosession").replace(/[^A-Za-z0-9_-]/g, "");
  const tmp = tmpDir();
  const rootsFile = `${tmp}/agent-kit-weakened-roots-${session}.txt`;

  if (event === "PostToolUse") {
    // the edited file's checkout root (not its path), so the lead's Stop also checks a subagent's worktree
    const file = text(p.tool_input && (p.tool_input as Payload).file_path);
    const root = file ? gitTop(path.posix.dirname(normpath(file))) : undefined;
    if (root && !lines(rootsFile).includes(root))
      try {
        fs.appendFileSync(rootsFile, `${root}\n`, { mode: 0o600 });
      } catch {
        // unwritable temp dir: only the session's checkout is checked
      }
    return;
  }

  const deadline = Date.now() + BUDGET;
  const sessionRoot = gitTop(cwd);
  if (sessionRoot === undefined) return;
  const common = commonDir(cwd);
  const transcript = text(p.transcript_path);
  // checkouts a subagent of this session still works in wait (checked at the first stop after it finished)
  const busy = new Set(lockedRoots(sessionRoot, transcript).filter((r) => r !== sessionRoot));
  const prefix = `agent-kit-edited-${session}-agent-`; // a running subagent's edit list (record-edits)
  let names: string[] = [];
  try {
    names = fs.readdirSync(tmp).filter((n) => n.startsWith(prefix));
  } catch {
    // no temp dir
  }
  for (const n of names) {
    try {
      if (Date.now() - fs.statSync(`${tmp}/${n}`).mtimeMs > 3_600_000) continue;
    } catch {
      continue;
    }
    for (const dir of new Set(lines(`${tmp}/${n}`).map((f) => path.posix.dirname(f)))) {
      if (Date.now() > deadline) return;
      const r = gitTop(dir);
      if (r !== undefined) busy.add(r);
    }
  }
  const roots = [...new Set([sessionRoot, ...lines(rootsFile)])].filter(
    (r) => (r === sessionRoot || (fs.existsSync(r) && commonDir(r) === common)) && !busy.has(r),
  );

  const stateFile = `${tmp}/agent-kit-weakened-${session}.json`;
  const read = readState(stateFile);
  const state: State = read ?? { roots: {}, counts: {}, capped: [], globNotice: [] };
  const notes: string[] = []; // ignored qualityGates.testFiles entries, once per config value; beside any outcome, never a block
  const strict = mode === "strict" && L.config.godMode !== true; // godMode keeps the report only
  type Got = { root: string; id: string; base: string; sha: string; globs: RegExp[]; cs: Change[]; key: string; set: string; hard: boolean; found?: Found };
  const got: Got[] = [];
  for (const root of roots) {
    const id = sha1(root);
    const was = state.roots[id] ?? { key: "", set: "", shown: "" };
    const cfg = akConfig(root);
    const mb = mergeBase(root, branches(cfg, root).development, deadline);
    const tf = at(cfg, "qualityGates", "testFiles");
    const { res: globs, bad } = testGlobs(tf);
    const digest = bad.length ? sha1(JSON.stringify(tf)) : "";
    if (digest && !state.globNotice.includes(digest)) {
      state.globNotice.push(digest);
      notes.push(...bad.map(([g, why]) => globNotice(g, why)));
    }
    const cs = mb && changes(root, mb.sha, deadline);
    if (!mb || !cs) {
      if (Date.now() > deadline) return;
      continue; // no base, or git failed: nothing to compare with
    }
    // cache key: the base, the test files' diff lines and the stats of their working-tree files
    const key = sha1(
      [
        mb.sha,
        ...cs
          .filter((c) => testFile(c.path, globs))
          .map((c) => {
            let st = "";
            if (c.status !== "D" && ZERO.test(c.newBlob))
              try {
                const s = fs.statSync(path.join(root, c.path), { bigint: true });
                st = `${s.size}:${s.mtimeNs}:${s.ino}`;
              } catch {
                st = "gone";
              }
            return `${c.status}\t${c.oldBlob}\t${c.newBlob}\t${st}\t${c.path}`;
          }),
      ].join("\n"),
    );
    const g: Got = { root, id, base: mb.label, sha: mb.sha, globs, cs, key, set: was.set, hard: was.hard ?? true };
    // a cached file state needs no content read until its set is printed
    if (key !== was.key || !was.key) {
      g.found = findings(root, mb.sha, globs, deadline, undefined, cs);
      if (!g.found) {
        if (Date.now() > deadline) return;
        continue;
      }
      const set = setLines(root, g.found);
      g.set = set.length ? sha1(set.join("\n")) : "";
      // a replaced test and a file not checked are notes (decisions 48, 56): only the rest blocks
      g.hard = g.found.findings.some((f) => f.kind !== NOTE) || g.found.broke.length > 0; // a file this change broke blocks (decision 58)
    }
    state.roots[id] = { key, set: g.set, shown: g.set ? was.shown : "", hard: g.hard };
    got.push(g);
  }
  const scan = (g: Got): Block | undefined => {
    g.found ??= findings(g.root, g.sha, g.globs, deadline, undefined, g.cs);
    return g.found && { root: g.root, base: g.base, findings: g.found.findings, over: g.found.over, unreadable: g.found.unreadable, broke: g.found.broke };
  };
  const head = roots.length > 1 || roots.some((r) => r !== sessionRoot);
  const headed = (bs: Block[]): Block[] => bs.map((b) => ({ ...b, root: head ? b.root : undefined }));

  // replaced-test notes alone never block (decision 48): strict then reports them as "on" does
  if (!strict || !got.some((g) => g.set && g.hard)) {
    const show: Block[] = [];
    for (const g of got) {
      if (!g.set || g.set === state.roots[g.id].shown) continue;
      const b = scan(g);
      if (!b) return; // past the deadline: nothing
      show.push(b);
      state.roots[g.id].shown = g.set;
    }
    if (Date.now() > deadline) return;
    writeState(stateFile, state);
    const msg = [...notes, ...(show.length ? [render("report", headed(show))] : [])];
    return msg.length ? shown(msg.join("\n")) : undefined;
  }
  const noted = (r?: Result): Result | undefined => (notes.length ? combine([shown(notes.join("\n")), r]) : r);

  // strict: at most two blocks per distinct set of this stop (an unchanged file state blocks again), then the cap notice
  const now = got.filter((g) => g.set && g.hard);
  const all = sha1(now.map((g) => `${g.id}:${g.set}`).sort().join("\n"));
  if (state.capped.includes(all)) {
    writeState(stateFile, state);
    return noted();
  }
  const blocks: Block[] = [];
  for (const g of now) {
    const b = scan(g);
    if (!b || Date.now() > deadline) return;
    blocks.push(b);
    state.roots[g.id].shown = g.set;
  }
  // checkouts with notes only, beside those that block
  const soft: Block[] = [];
  for (const g of got.filter((x) => x.set && !x.hard && x.set !== state.roots[x.id].shown)) {
    const b = scan(g);
    if (!b) return;
    soft.push(b);
    state.roots[g.id].shown = g.set;
  }
  const byRoot = (x: Block, y: Block): number => (x.root! < y.root! ? -1 : 1);
  // the block and the cap leave the notes out (replaced tests, files not checked); they show beside
  const notesOf = blocks
    .map((b) => ({ ...b, findings: b.findings.filter((f) => f.kind === NOTE) }))
    .map((b) => ({ ...b, over: b.over.filter((p) => !b.broke?.includes(p)), unreadable: b.unreadable?.filter((p) => !b.broke?.includes(p)), broke: [] }))
    .filter((b) => b.findings.length + b.over.length + (b.unreadable?.length ?? 0) > 0);
  const besides = [...notesOf, ...soft].sort(byRoot);
  const beside = (r: Result | undefined): Result | undefined => (besides.length ? combine([r, shown(render("report", headed(besides)))]) : r);
  const reportAll = (): Result | undefined => noted(shown(render("report", headed([...blocks, ...soft].sort(byRoot)))));
  const n = read ? (state.counts[all] ?? 0) : undefined; // an unreadable record: the count is unknown, never a block
  if (n === undefined) {
    writeState(stateFile, state);
    return reportAll();
  }
  if (n >= 2) {
    state.capped.push(all);
    writeState(stateFile, state);
    return noted(beside(shown(render("cap", headed(blocks)))));
  }
  state.counts[all] = n + 1;
  if (!writeState(stateFile, state)) return reportAll(); // a block not counted would never cap
  return noted(beside(block(render("block", headed(blocks)))));
}

// ak-cleanup-worktrees [--offline]: ak-git's SessionStart upkeep of agent worktrees (hooks.json runs it through bin/).
// event: SessionStart matcher: startup|clear decisions: none fails: open
// writes: git worktrees and branches under worktrees.root, links in a linked worktree to the primary's gitignored local config network: none with --offline switch: none
// Links missing local config, stops worktrees.killOnCleanup processes in worktrees it would remove, drops landed worktrees, reports kept ones.
// Never touches the default, the production, a git.branches.protected or a release/* branch's worktree.
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, alive, at, compact, cwds, pretty, procArgs, run, text } from "../lib.ts";
import { type Ctx, gitDefaults, halfRemoved, isProtected, removeBlocked, startBranch, wtHolders, wtVerdict } from "./_git-common.ts";

const out = (args: string[]) => run("git", args).stdout.replace(/\n+$/, "");
const strings = (v: unknown) => (Array.isArray(v) ? v.map(text) : []);
const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
const exists = (p: string) => {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

const offline = process.argv[2] === "--offline";
const self = out(["rev-parse", "--show-toplevel"]);
const primary = /^worktree (.*)$/m.exec(out(["worktree", "list", "--porcelain"]))?.[1] ?? "";
if (!primary) process.exit(0);
// A linked worktree lacks the primary's gitignored local config: link each missing one, never overwrite.
if (self && self !== primary) {
  for (const p of [".claude/settings.local.json", ".agent-kit/config.local.json"]) {
    if (!isFile(`${primary}/${p}`) || exists(`${self}/${p}`) || run("git", ["-C", self, "check-ignore", "-q", p]).status !== 0) continue;
    try {
      fs.mkdirSync(path.dirname(`${self}/${p}`), { recursive: true });
      fs.symlinkSync(`${primary}/${p}`, `${self}/${p}`);
    } catch {
      // no link (the file system refused it): the worktree runs without that local config, as before
    }
  }
}
const cfg = akConfig(primary);
const patterns = strings(at(cfg, "worktrees", "killOnCleanup"));
const c: Ctx = { primary, protected: strings(at(cfg, "git", "branches", "protected")), ...gitDefaults(primary, primary), offline };
try {
  if (!fs.statSync(c.wtRoot).isDirectory()) process.exit(0);
  process.chdir(primary);
} catch {
  process.exit(0);
}

if (!offline) run("git", ["fetch", "origin", "--prune", "--quiet"], { timeoutMs: 20000 });
if (run("git", ["rev-parse", "-q", "--verify", c.up]).status !== 0) process.exit(0);
run("git", ["worktree", "prune"]);

// A pattern matches a run of argv words: each word equals the pattern word or ends in "/<word>".
function matches(args: string, pat: string): boolean {
  const a = args.split(/\s+/).filter(Boolean);
  const p = pat.split(/\s+/).filter(Boolean);
  for (let i = 0; i + p.length <= a.length; i++) {
    if (p.every((w, j) => a[i + j] === w || a[i + j].endsWith(`/${w}`))) return true;
  }
  return false;
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// [pid, cwd] of every process; unknown when the process list can't be read, so nothing is removed.
c.cwds = cwds();
c.unknown = c.cwds === undefined;

// One record per worktree: what the user is shown (names, never paths).
const rec: { kind: string; name: string; branch: string; detail: string }[] = [];
const note = (kind: string, name: string, branch: string, detail: string) => rec.push({ kind, name, branch, detail });

const stopped: string[] = [];
// stopLeftovers(w, n, pids): stops each pid matching a worktrees.killOnCleanup entry (wtVerdict then sees only the pids
// still running).
function stopLeftovers(w: string, n: string, pids: string[]): void {
  for (const pid of pids) {
    const args = procArgs(pid);
    // Match the program, not a shell or agent whose command text merely mentions it.
    const prog = args.split(" ")[0];
    if (prog === "claude" || prog.endsWith("/claude") || prog.endsWith("sh")) continue;
    if (pid === String(process.pid)) continue;
    for (const pat of patterns) {
      if (!matches(args, pat)) continue;
      try {
        process.kill(Number(pid));
      } catch {
        break;
      }
      for (let i = 0; i < 6 && alive(pid); i++) sleep(500);
      if (alive(pid)) break;
      stopped.push(`PID ${pid} (${args}) was anchored in ${w}`);
      note("stopped", n, "", `PID ${pid}`);
      break;
    }
  }
}

function holderDesc(pids: string[]): string {
  for (const pid of pids) {
    const args = procArgs(pid);
    if (args.includes("claude")) {
      const m = /--session-id ([0-9a-f-]+)/.exec(args);
      return m ? `Claude session ${m[1]} (PID ${pid})` : `Claude (PID ${pid})`;
    }
  }
  return `PID ${pids[0]} (${procArgs(pids[0]).slice(0, 80)})`;
}

const removed: string[] = [];
const decide: string[] = [];
const kept: string[] = [];
const waiting: string[] = [];
const unchecked: string[] = [];
for (const w of out(["worktree", "list", "--porcelain"]).split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9))) {
  // never the session's own worktree: where process cwds are unknown nothing shows it in use
  if (w === primary || w === self || !w.startsWith(`${c.wtRoot}/`)) continue;
  const br = out(["-C", w, "branch", "--show-current"]);
  const n = w.slice(c.wtRoot.length + 1);
  if (br && isProtected(br, c)) continue;
  const dirty = run("git", ["-C", w, "status", "--short"]).stdout.split("\n").filter(Boolean).slice(0, 5).map((l) => `${l} `).join("");
  // Leftover processes are stopped only where the worktree would go, apart from those processes: wtVerdict says
  // remove once its process list is ignored.
  if (patterns.length) {
    const holders = wtHolders(w, c);
    if (holders.length && wtVerdict(w, br, { ...c, cwds: [] }) === "remove") stopLeftovers(w, n, holders);
  }
  const v = wtVerdict(w, br, c);
  const why = v.slice(v.indexOf("\t") + 1);
  const what = br ? `${w} and branch ${br} (landed in ${c.def})` : `${w} (detached, landed)`;
  const unc = dirty ? `; uncommitted changes: ${dirty}` : "";
  switch (v.split("\t")[0]) {
    case "locked":
      kept.push(`${w} (${br || "detached"}): locked (a running agent or git worktree lock holds it)${unc}`);
      note("kept", n, br, "locked");
      break;
    case "held":
      kept.push(`${w} (${br || "detached"}): in use by ${holderDesc(why.split(" "))}${unc}`);
      note("kept", n, br, "in use");
      break;
    case "dirty":
      decide.push(`${w} (${br || "detached"}): uncommitted changes: ${dirty}`);
      note("decide", n, br, `uncommitted changes: ${why}`);
      break;
    case "detached":
      decide.push(`${w}: detached HEAD with commits not in ${c.def}`);
      note("decide", n, "", `detached HEAD with commits not in ${c.def}`);
      break;
    case "unlanded":
      decide.push(`${w} (${br}): ${why}`);
      note("decide", n, br, why);
      break;
    case "recent":
      waiting.push(what);
      note("waiting", n, br, "");
      break;
    case "fresh":
      decide.push(`${w} (${br}): fresh, no commits yet`);
      note("decide", n, br, "fresh, no commits yet");
      break;
    case "ignored":
      decide.push(`${what}: holds ignored files that removing it would delete: ${why}`);
      note("decide", n, br, `holds ignored files that removing it would delete: ${why}`);
      break;
    case "unchecked":
      unchecked.push(what);
      note("unchecked", n, br, "");
      break;
    case "remove": {
      const blocked = removeBlocked(w);
      if (!blocked && run("git", ["worktree", "remove", w]).status === 0) {
        if (br) run("git", ["branch", "-D", br]);
        // the unused start branch a session left when it switched to br goes too when landed (a kept one: the sync names why)
        const sb = startBranch(w, br, c);
        removed.push(sb && !sb.keep && run("git", ["branch", "-D", sb.name]).status === 0 ? `${what}, start branch ${sb.name}` : what);
        note("removed", n, br, "");
        break;
      }
      const half = blocked ? undefined : halfRemoved(w);
      if (half) {
        decide.push(half);
        note("decide", n, br, "half removed (git entry gone); delete the folder by hand");
      } else {
        decide.push(`${w} (${br || "detached"}): landed, but ${blocked ?? "git refused to remove it"}`);
        note("decide", n, br, `landed, but ${blocked ?? "git refused to remove it"}`);
      }
      break;
    }
  }
}

const section = (list: string[], head: string) => (list.length ? [head, ...list.map((l) => `  ${l}`)] : []);
// An unattended run (AK_UNATTENDED=on) has nobody to ask: the lists are facts, and the session leaves those worktrees be.
const unattended = process.env.AK_UNATTENDED === "on";
const msg = [
  ...section(stopped, "Stopped leftover processes anchored in worktrees (restart from the primary checkout if needed):"),
  ...section(removed, `Removed stale worktrees (work already in ${c.def}):`),
  ...section(waiting, "Landed worktrees left for now (a file changed in the last 30 minutes; a later cleanup removes them):"),
  ...section(decide, unattended
    ? "Leftover worktrees that hold work, kept:"
    : "ACTION NEEDED: leftover worktrees hold work. Relay this list to the user and ask what to do with each (keep, merge, or delete):"),
  ...section(unchecked, unattended
    ? "Worktrees not cleaned up: this OS cannot show whether a session works in them:"
    : "Worktrees NOT cleaned up: this OS cannot show whether a session works in them. Tell the user; each can go with git worktree remove <path> once no session uses it:"),
  ...section(kept, unattended
    ? "Worktrees kept: a live process works in them, or they are locked:"
    : "KEPT worktrees (a live process works in them, or they are locked). Tell the user in your FIRST message and ask whether to stop that process (or unlock) and remove the worktree:"),
  ...(unattended && decide.length + unchecked.length + kept.length
    ? ["Unattended run (AK_UNATTENDED=on): the lists above are for the record. Do not act on these worktrees and do not ask anybody about them."]
    : []),
].join("\n");
if (!msg) process.exit(0);
if (process.env.AK_GIT_NOTICES === "module") {
  // Set by the ak-git hooks module, which draws the tagged list and strips it before the model reads the context.
  const tagged = `${msg}\n<ak-git-notices>${compact(rec).replace(/\n$/, "")}</ak-git-notices>`;
  process.stdout.write(pretty({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: tagged } }));
  process.exit(0);
}
// The model gets the full instructions; the user a short list of names as the systemMessage.
const tag = (r: (typeof rec)[number]) => {
  const x = [r.branch, r.detail].filter((s) => s !== "");
  return r.name + (x.length ? ` (${x.join(": ")})` : "");
};
const line = (k: string, t: string) => {
  const x = rec.filter((r) => r.kind === k).map((r) => (k === "decide" ? r : { ...r, detail: "" }));
  return x.length ? [`  ${t}: ${x.map(tag).join(", ")}`] : [];
};
const shown = [
  "agent-kit worktrees",
  ...line("removed", "✓ Removed (work already landed)"),
  ...line("waiting", "◷ Landed, left for now (changed in the last 30 min)"),
  ...line("stopped", "■ Stopped a leftover process in"),
  ...line("decide", unattended ? "◆ Not landed, kept" : "◆ Not landed, Claude will ask what to do"),
  ...line("kept", "● In use or locked, kept"),
  ...line("unchecked", "⚠ Not cleaned (this OS cannot tell if a session uses it)"),
].join("\n");
process.stdout.write(pretty({ systemMessage: shown, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: msg } }));

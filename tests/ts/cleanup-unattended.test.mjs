// ak-cleanup-worktrees (ak-git) session-start text (gate ts-unit): with AK_UNATTENDED=on the kept and leftover lists
// are facts the session neither acts on nor asks anybody about; without it the session relays them and asks the user.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitEnv, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const BIN = join(kitRoot(), "plugins/ak-git/bin/ak-cleanup-worktrees");
const env = gitEnv();
const ok = (cwd, ...a) => {
  const r = run("git", a, { cwd, env });
  assert.equal(r.code, 0, `git ${a.join(" ")}: ${r.err}`);
};

// a primary checkout with two worktrees: one holding unlanded work (leftover), one locked by a live pid (kept)
const d = join(tempDir("ak-cleanup-text"), "proj");
ok(join(d, ".."), "init", "-q", "--bare", "-b", "main", `${d}.git`);
ok(join(d, ".."), "init", "-q", "-b", "main", d);
ok(d, "commit", "-q", "--allow-empty", "-m", "init");
ok(d, "remote", "add", "origin", `${d}.git`);
ok(d, "push", "-q", "origin", "main");
ok(d, "fetch", "-q", "origin");
for (const n of ["left", "busy"]) ok(d, "worktree", "add", "-q", "-b", `feat/${n}`, join(d, ".claude/worktrees", n), "main");
mkdirSync(join(d, ".claude/worktrees/left/src"));
writeFileSync(join(d, ".claude/worktrees/left/src/a.txt"), "a\n");
ok(join(d, ".claude/worktrees/left"), "add", ".");
ok(join(d, ".claude/worktrees/left"), "commit", "-q", "-m", "work");
ok(d, "worktree", "lock", "--reason", "claude agent busy (pid 1 start 1)", join(d, ".claude/worktrees/busy"));

const context = (extra) => {
  const r = run("node", [BIN, "--offline"], { cwd: d, env: { ...env, ...extra } });
  assert.equal(r.code, 0, r.err);
  return JSON.parse(r.out);
};
const ASK = ["Relay this list to the user and ask", "Tell the user in your FIRST message and ask"];

test("attended: the session relays the lists and asks the user", () => {
  const o = context({ AK_UNATTENDED: "" });
  const c = o.hookSpecificOutput.additionalContext;
  for (const s of ASK) assert.ok(c.includes(s), s);
  assert.match(c, /feat\/left/);
  assert.match(c, /busy/);
  assert.match(o.systemMessage, /Claude will ask/);
});

test("unattended: the same lists as facts, not to act on and not to ask about", () => {
  const o = context({ AK_UNATTENDED: "on" });
  const c = o.hookSpecificOutput.additionalContext;
  for (const s of ASK) assert.ok(!c.includes(s), s);
  assert.doesNotMatch(c, /ask (the user|what to do)|Tell the user/);
  assert.match(c, /feat\/left/);
  assert.match(c, /busy/);
  assert.match(c, /Do not act on these worktrees and do not ask anybody about them/);
  assert.doesNotMatch(o.systemMessage, /will ask/);
});

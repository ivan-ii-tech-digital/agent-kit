import { describe, test } from "node:test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { git, kitRoot, listFiles, run, tempDir } from "../../scripts/lib/harness.ts";
import { hookTimeout, loadCases, stopGroups } from "../../scripts/lib/hook-runner.ts";
import { selfChecks, selfTest } from "../../scripts/lib/hook-selftest.ts";
import { fakeBin, pathWithout } from "../../scripts/lib/fakes.ts";

const ROOT = kitRoot();
const RUNNER = join(ROOT, "scripts/run-hook-fixtures.ts");
const runner = (...args: string[]) => run(process.execPath, [RUNNER, ...args]);

const put = (root: string, rel: string, body: unknown) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), typeof body === "string" ? body : JSON.stringify(body));
};

// A toy plugin: one TypeScript-style bin (node shebang) that denies every call.
function toyRoot(): string {
  const r = tempDir("ak-hr");
  put(r, "plugins/toy/bin/ak-toy", `#!/usr/bin/env node
process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "toy says no" } }));`);
  chmodSync(join(r, "plugins/toy/bin/ak-toy"), 0o755);
  return r;
}
const payload = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" }, cwd: "{{PROJ}}" };
const fx = (extra: object = {}) => ({ hook: "plugins/toy/bin/ak-toy", payload, expect: "deny", ...extra });
const line = (out: string, rel: string) => out.split("\n").find((l) => l.split(" ")[1] === rel) ?? `(no line for ${rel}) ${out}`;

test("the case list for the real tests/hooks holds every fixture, bins included", () => {
  const cases = loadCases(ROOT, []);
  const all = listFiles(ROOT, /^tests\/hooks\/.*\.json$/).map((f) => join(ROOT, f));
  assert.deepEqual(cases, all);
  assert.ok(cases.some((f) => f.includes("/tests/hooks/ak-git/git-sync/")));
  assert.ok(cases.some((f) => f.includes("/tests/hooks/ak-git/cleanup-worktrees/")));
});

test("a bin with a node shebang runs as node <bin>", () => {
  const r = toyRoot();
  put(r, "tests/hooks/toy/toy/deny.json", fx());
  const o = runner("--root", r);
  assert.equal(o.code, 0, o.out + o.err);
  assert.match(line(o.out, "tests/hooks/toy/toy/deny.json"), /^PASS \S+ — deny$/);
  assert.match(o.out, /1 passed, 0 failed, 0 skipped \(1 cases/);
});

test("a fixture naming a missing hook fails", () => {
  const r = toyRoot();
  put(r, "tests/hooks/toy/nope/a.json", fx({ hook: "plugins/toy/bin/ak-nope" }));
  const o = runner("--root", r);
  assert.equal(o.code, 1);
  assert.match(line(o.out, "tests/hooks/toy/nope/a.json"), /^FAIL .* hook not found: plugins\/toy\/bin\/ak-nope$/);
});

test("a fixture folder that is not the hook's base name fails", () => {
  const r = toyRoot();
  put(r, "tests/hooks/toy/other/a.json", fx());
  put(r, "tests/hooks/toy/toy/b.json", fx({ hook: "plugins/elsewhere/bin/ak-toy" }));
  const o = runner("--root", r);
  assert.equal(o.code, 1);
  assert.match(line(o.out, "tests/hooks/toy/other/a.json"), /^FAIL .*fixture folder other expects a hook named other, case names plugins\/toy\/bin\/ak-toy$/);
  assert.match(line(o.out, "tests/hooks/toy/toy/b.json"), /^FAIL .*expects a hook under plugins\/toy\/\{src\/hooks,bin\}\/, case names/);
});

test("fixture type checks fail as invalid fixture", () => {
  const r = toyRoot();
  const bad: Record<string, object | string> = {
    "setup-string": fx({ setup: "git init" }),
    "setup-number": fx({ setup: [1] }),
    "config-array": fx({ config: [] }),
    "nocontext-string": fx({ noContext: "yes" }),
    "shown-null": fx({ shown: null }),
    "shown-true": fx({ shown: true }),
    "shownlacks-string": fx({ shownLacks: "x" }),
    "sweep-string": fx({ sweep: "yes" }),
    "payload-array": fx({ payload: [] }),
    "env-number": fx({ env: { A: 1 } }),
    "unknown-key": fx({ extra: 1 }),
    "os-empty": fx({ os: [] }),
    "not-json": "{",
  };
  for (const [n, b] of Object.entries(bad)) put(r, `tests/hooks/toy/toy/${n}.json`, b);
  const o = runner("--root", r);
  assert.equal(o.code, 1);
  for (const n of Object.keys(bad)) assert.match(line(o.out, `tests/hooks/toy/toy/${n}.json`), /^FAIL \S+ — invalid fixture: /, n);
});

test("an os the runner is not on skips", () => {
  const r = toyRoot();
  const other = process.platform === "linux" ? "darwin" : "linux";
  put(r, "tests/hooks/toy/toy/elsewhere.json", fx({ os: [other] }));
  const o = runner("--root", r);
  assert.equal(line(o.out, "tests/hooks/toy/toy/elsewhere.json"), `SKIP tests/hooks/toy/toy/elsewhere.json — runs on ${other} only`);
});

test("a missing target fails", () => {
  const r = toyRoot();
  const o = runner("--root", r, join(r, "no-such.json"));
  assert.equal(o.code, 1);
  assert.match(o.out, /^FAIL \S*no-such\.json — no such file or directory$/m);
});

test("an empty run fails", () => {
  const o = runner("--root", tempDir("ak-hr-empty"));
  assert.equal(o.code, 1);
  assert.match(o.out, /^FAIL tests\/hooks — no cases found$/m);
});

test("usage errors exit 64", () => {
  for (const a of [["-h"], ["--help"], ["--bogus"], ["--root"]]) {
    const o = runner(...a);
    assert.equal(o.code, 64, a.join(" "));
    assert.match(o.err, /^usage: run-hook-fixtures/, a.join(" "));
  }
  const o = runner("--root", join(tempDir("ak-hr-root"), "missing"));
  assert.equal(o.code, 64);
  assert.match(o.err, /no such root/);
});

// ---- Task 5: sealed env and process shims

const SHIMS = join(ROOT, "scripts/lib/shims");
/** True once pid is gone (polls: a killed process is reaped a moment later). */
async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    try { process.kill(pid, 0); } catch { return true; }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}
const bin = (r: string, name: string, js: string, header = "") => {
  put(r, `plugins/toy/bin/${name}`, `#!/usr/bin/env node\n${js}`);
  chmodSync(join(r, `plugins/toy/bin/${name}`), 0o755);
  if (header) put(r, `plugins/toy/src/bin/${name}.ts`, header);
};
const DENY = `process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "no" } }));`;

const node = (js: string) => [process.execPath, "-e", js];
const shim = (name: string, ...args: string[]) => run(process.execPath, [join(SHIMS, `${name}.ts`), ...args]);

test("timeout shim passes the exit code, and after SECS exits 124 and kills the command's process group", async () => {
  const d = tempDir("ak-hr-to");
  assert.equal(shim("timeout", "5", ...node("process.exit(3)")).code, 3);
  const t = Date.now();
  const kid = `const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
require("fs").writeFileSync(${JSON.stringify(join(d, "pid"))}, String(c.pid)); setTimeout(() => {}, 30000);`;
  const o = shim("timeout", "1", ...node(kid));
  assert.equal(o.code, 124, o.err);
  assert.ok(Date.now() - t < 10000);
  assert.ok(await gone(Number(readFileSync(join(d, "pid"), "utf8"))), "the command's child still runs");
  assert.equal(shim("timeout", "x", "true").code, 125);
  assert.equal(shim("timeout", "5", "ak-no-such-command").code, 127);
});

test("setsid shim passes the exit code", () => {
  assert.equal(shim("setsid", ...node("process.exit(4)")).code, 4);
  assert.equal(shim("setsid", "ak-no-such-command").code, 127);
});

test("setsid shim runs the command as a new process group leader", () => {
  const o = shim("setsid", "sh", "-c", 'echo "$$ $(ps -o pgid= -p $$)"');
  const [pid, pgid] = o.out.trim().split(/\s+/);
  assert.equal(pid, pgid, o.out + o.err);
});

test("an unparsable AK_HOOK_TIMEOUT means 60 seconds", () => {
  assert.equal(hookTimeout("abc"), 60);
  assert.equal(hookTimeout(""), 60);
  assert.equal(hookTimeout(undefined), 60);
  assert.equal(hookTimeout("0"), 60);
  assert.equal(hookTimeout("5"), 5);
  assert.equal(hookTimeout("99999999999"), 2147483); // Node timers overflow past 2^31-1 ms and fire at once
});

test("setup and hook PATH start with node gh, timeout and setsid stubs; the env is sealed as in bash", () => {
  const r = toyRoot();
  const checks = [
    'for t in gh timeout setsid; do head -n1 "$(command -v $t)" | grep -q node || { echo "$t is not the node stub"; exit 1; }; done',
    'gh pr view 2>err; [ $? = 1 ] && grep -qx "gh: not available in hook tests" err',
    'printf "echo canned \\$1\\n" > ../gh.sh && [ "$(AK_TEST_GH=$PWD/../gh.sh gh pr)" = "canned pr" ]',
    '[ "$LANG" = C.UTF-8 ] && [ "$SHELL" = /bin/bash ] && [ -n "$CLAUDE_CODE_TMPDIR" ] && [ -n "$CLAUDE_PLUGIN_DATA" ] && [ -z "${AK_OUTER_LEAK:-}" ]',
    '[ "$GIT_CONFIG_NOSYSTEM" = 1 ] && [ -z "$(git config --global --list 2>/dev/null)" ] && [ "$(git var GIT_AUTHOR_IDENT | cut -d" " -f1)" = agent-kit-test ]',
    "setsid timeout 5 sh -c 'exit 0'",
  ];
  put(r, "tests/hooks/toy/toy/sealed.json", fx({ setup: checks }));
  const o = run(process.execPath, [RUNNER, "--root", r], { env: { ...process.env, AK_OUTER_LEAK: "1" } });
  assert.equal(o.code, 0, o.out + o.err);
});

test("macOS and Linux need no coreutils timeout or setsid on PATH", () => {
  const r = toyRoot();
  put(r, "tests/hooks/toy/toy/shims.json", fx({ setup: ["setsid timeout 5 sh -c 'exit 0'"] }));
  const PATH = pathWithout(["timeout", "gtimeout", "setsid"], tempDir("ak-hr-path"));
  const o = run(process.execPath, [RUNNER, "--root", r], { env: { ...process.env, PATH } });
  assert.equal(o.code, 0, o.out + o.err);
});

test("a hook writing under $HOME fails", () => {
  const r = toyRoot();
  bin(r, "ak-home", `require("fs").writeFileSync(process.env.HOME + "/x", "");${DENY}`);
  put(r, "tests/hooks/toy/home/a.json", fx({ hook: "plugins/toy/bin/ak-home" }));
  assert.match(line(runner("--root", r).out, "tests/hooks/toy/home/a.json"), /^FAIL \S+ — hook changed \$HOME: x$/);
});

test("a hook may leave in $TMPDIR only what its header's writes: names", () => {
  const r = toyRoot();
  const w = (f: string) => `require("fs").mkdirSync(process.env.TMPDIR + "/${f}".replace(/\\/[^/]*$/, ""), { recursive: true }); require("fs").writeFileSync(process.env.TMPDIR + "/${f}", "");${DENY}`;
  const header = "// ak-note: a toy\n// writes: ${TMPDIR}/note-<session>[-<agent>], ${TMPDIR}/agent-kit-{edited,stop}-<s> network: none switch: none\n";
  bin(r, "ak-litter", w("y"), header);
  bin(r, "ak-note", w("note-abc-def"), header);
  bin(r, "ak-pick", w("agent-kit-stop-1"), header);
  bin(r, "ak-deep", w("note-x/inner"), header);
  bin(r, "ak-other", w("agent-kit-other-1"), header);
  for (const n of ["litter", "note", "pick", "deep", "other"]) put(r, `tests/hooks/toy/${n}/a.json`, fx({ hook: `plugins/toy/bin/ak-${n}` }));
  const o = runner("--root", r);
  assert.match(line(o.out, "tests/hooks/toy/litter/a.json"), /^FAIL \S+ — hook left \$\{TMPDIR\}\/y, which its header's writes: does not name$/);
  assert.match(line(o.out, "tests/hooks/toy/note/a.json"), /^PASS /);
  assert.match(line(o.out, "tests/hooks/toy/pick/a.json"), /^PASS /);
  assert.match(line(o.out, "tests/hooks/toy/deep/a.json"), /^PASS /);
  assert.match(line(o.out, "tests/hooks/toy/other/a.json"), /^FAIL \S+ — hook left \$\{TMPDIR\}\/agent-kit-other-1, /);
});

test("a hook that outlives AK_HOOK_TIMEOUT reports exit 124, and its children die", async () => {
  const r = toyRoot();
  const d = tempDir("ak-hr-slow");
  bin(r, "ak-slow", `const c = require("child_process").spawn("sleep", ["30"], { stdio: "ignore" }); require("fs").writeFileSync(${JSON.stringify(d)} + "/pid", String(c.pid)); setTimeout(() => {}, 30000);`);
  put(r, "tests/hooks/toy/slow/a.json", fx({ hook: "plugins/toy/bin/ak-slow" }));
  const t = Date.now();
  const o = run(process.execPath, [RUNNER, "--root", r], { env: { ...process.env, AK_HOOK_TIMEOUT: "1" } });
  assert.ok(Date.now() - t < 15000);
  assert.match(line(o.out, "tests/hooks/toy/slow/a.json"), /^FAIL \S+ — hook exited 124 /);
  assert.ok(await gone(Number(readFileSync(join(d, "pid"), "utf8"))), "the hook's child still runs");
});

test("a background process a setup line starts is dead after the case", async () => {
  const r = toyRoot();
  const d = tempDir("ak-hr-bg");
  put(r, "tests/hooks/toy/toy/bg.json", fx({ setup: [`sleep 30 & echo $! > ${d}/pid`] }));
  const o = runner("--root", r);
  assert.equal(o.code, 0, o.out + o.err);
  assert.ok(await gone(Number(readFileSync(join(d, "pid"), "utf8"))), "the setup's sleep still runs");
});

test("each case gets its own project, HOME and TMPDIR: what one case's setup writes never shows in another", () => {
  const r = toyRoot();
  // denies when a marker from any case is in its project, HOME or TMPDIR; passes otherwise
  bin(r, "ak-seen", `const fs = require("fs");
if (["marker", process.env.HOME + "/marker", process.env.TMPDIR + "/marker"].some((f) => fs.existsSync(f))) {${DENY}}`);
  const write = fx({ hook: "plugins/toy/bin/ak-seen", setup: ["echo x > marker", 'echo x > "$HOME/marker"', 'echo x > "$TMPDIR/marker"'], expect: "deny" });
  const clean = fx({ hook: "plugins/toy/bin/ak-seen", expect: "pass" });
  for (const i of [1, 2, 3]) put(r, `tests/hooks/toy/seen/${i}-write.json`, write), put(r, `tests/hooks/toy/seen/${i}-clean.json`, clean);
  for (const j of ["1", "4"]) {
    const o = run(process.execPath, [RUNNER, "--root", r], { env: { ...process.env, AK_PARALLEL_JOBS: j } });
    assert.equal(o.code, 0, `jobs ${j}: ${o.out}${o.err}`);
    assert.match(o.out, /6 passed, 0 failed, 0 skipped \(6 cases/);
  }
});

const XCRUN_GIT = process.platform === "darwin" && run("xcrun", ["--find", "git"]).code === 0;
test("macOS: cases run git from the stub, not the /usr/bin/git shim", { skip: !XCRUN_GIT && "no xcrun git" }, () => {
  const r = toyRoot();
  put(r, "tests/hooks/toy/toy/git.json", fx({ setup: ['[ "$(command -v git)" != /usr/bin/git ] && git init -q -b main . && [ "$(git rev-parse --show-toplevel)" = "$(pwd -P)" ]'] }));
  const o = run(process.execPath, [RUNNER, "--root", r], { env: { ...process.env, PATH: `/usr/bin${delimiter}${process.env.PATH}` } });
  assert.equal(o.code, 0, o.out + o.err);
});

test("a hook path that is a folder under bin/ fails as not found", () => {
  const r = toyRoot();
  mkdirSync(join(r, "plugins/toy/bin/ak-dir"), { recursive: true });
  put(r, "tests/hooks/toy/dir/a.json", fx({ hook: "plugins/toy/bin/ak-dir" }));
  const o = runner("--root", r);
  assert.equal(o.code, 1);
  assert.match(line(o.out, "tests/hooks/toy/dir/a.json"), /^FAIL \S+ — hook not found: plugins\/toy\/bin\/ak-dir$/);
});

// ---- Task 5 fix round 1

/** Polls until file exists (≤ 5 s). */
async function appears(f: string): Promise<void> {
  for (let i = 0; i < 100 && !existsSync(f); i++) await new Promise((r) => setTimeout(r, 50));
}
const sleeper = (pidFile: string) => `const c = require("child_process").spawn("sleep", ["30"], { stdio: "ignore" });
require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setTimeout(() => {}, 30000);`;

test("SIGTERM to the group holding a timeout shim reaches its command: no sleep survives", async () => {
  const d = tempDir("ak-hr-term");
  const pidf = join(d, "pid");
  const sh = spawn("bash", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(join(SHIMS, "timeout.ts"))} 20 ${JSON.stringify(process.execPath)} -e '${sleeper(pidf).replaceAll("'", "'\\''")}' & wait`], { detached: true, stdio: "ignore" });
  await appears(pidf);
  process.kill(-sh.pid!, "SIGTERM");
  assert.ok(await gone(Number(readFileSync(pidf, "utf8"))), "the shim's command outlived SIGTERM to its caller's group");
});

test("a timeout shim with an overflowing SECS still runs the command to its end", () => {
  assert.equal(shim("timeout", "9999999999", ...node("setTimeout(() => process.exit(5), 200)")).code, 5);
});

test("case-end group kill stops the group", async () => {
  const p = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
  stopGroups([p.pid!]);
  assert.ok(await gone(p.pid!));
});

test("an interrupted run stops the hooks and setups still running", async () => {
  const r = toyRoot();
  const d = tempDir("ak-hr-int");
  const pidf = join(d, "pid");
  bin(r, "ak-slow", sleeper(pidf));
  put(r, "tests/hooks/toy/slow/a.json", fx({ hook: "plugins/toy/bin/ak-slow" }));
  const c = spawn(process.execPath, [RUNNER, "--root", r], { stdio: "ignore" });
  await appears(pidf);
  c.kill("SIGINT");
  await new Promise((res) => c.on("exit", res));
  assert.ok(await gone(Number(readFileSync(pidf, "utf8"))), "the hook's child outlived the interrupted run");
});

// ---- Task 6: shards, coverage and entry checks

/**
 * A plugin tree for coverage: `toy` has the ported hook toy-x (hooks.json runs hooks/main.mjs; src/hooks/toy-x.ts
 * is its source) and the bin hook ak-up (hooks.json runs it by args[0]). main.mjs exits 3 on empty stdin, 5 on a
 * > 64 KB payload with HOOK_TOY_X=off, else passes.
 */
function coverRoot(src = "// toy-x\n// reads HOOK_TOY_X HOOK_TOY_X_STRICT\n"): string {
  const r = tempDir("ak-hr-cov");
  put(r, "plugins/toy/hooks/hooks.json", {
    hooks: {
      PreToolUse: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/hooks/main.mjs", "PreToolUse", "toy-x"] }] }],
      SessionStart: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/bin/ak-up", "--offline"] }] }],
    },
  });
  put(r, "plugins/toy/hooks/main.mjs", `import { readFileSync } from "node:fs";
const s = readFileSync(0, "utf8");
if (!s) process.exit(3);
if (s.length > 65536 && process.env.HOOK_TOY_X === "off") process.exit(5);
`);
  put(r, "plugins/toy/src/hooks/toy-x.ts", src);
  put(r, "plugins/toy/bin/ak-up", "#!/usr/bin/env node\n");
  put(r, "plugins/toy/src/bin/ak-up.ts", "// ak-up\n");
  const pass = { hook: "plugins/toy/src/hooks/toy-x.ts", payload, expect: "pass" };
  put(r, "tests/hooks/toy/toy-x/pass.json", pass);
  put(r, "tests/hooks/toy/toy-x/off.json", { ...pass, env: { HOOK_TOY_X: "off" } });
  put(r, "tests/hooks/toy/up/pass.json", { ...pass, hook: "plugins/toy/bin/ak-up" });
  return r;
}
const lines = (out: string, re: RegExp) => out.split("\n").filter((l) => re.test(l));

test("entry checks: empty stdin, > 64 KB payload with switches off, ported and bin hooks", () => {
  const o = runner("--root", coverRoot());
  assert.equal(o.code, 1, o.out);
  assert.deepEqual(lines(o.out, /^(PASS|FAIL) entry /), [
    "FAIL entry plugins/toy/src/hooks/toy-x.ts: empty stdin — hook exited 3 (only 0 and 2 are decisions) :: ",
    "FAIL entry plugins/toy/src/hooks/toy-x.ts: > 64 KB payload, switches off — hook exited 5 (only 0 and 2 are decisions) :: ",
    "PASS entry plugins/toy/bin/ak-up: empty stdin — pass",
    "PASS entry plugins/toy/bin/ak-up: > 64 KB payload, switches off — pass",
  ]);
  assert.deepEqual(lines(o.out, /^FAIL coverage /), []);
  const all = o.out.trim().split("\n");
  assert.match(all.at(-1)!, /^run-hook-fixtures: 5 passed, 2 failed, 0 skipped \(3 cases/);
  assert.ok(all.findIndex((l) => l.startsWith("PASS tests/")) < all.findIndex((l) => l.includes(" entry ")), "entry lines follow the cases");
});

test("coverage: no fixtures under", () => {
  const r = coverRoot();
  rmSync(join(r, "tests/hooks/toy/toy-x"), { recursive: true });
  assert.deepEqual(lines(runner("--root", r).out, /^FAIL coverage /), ["FAIL coverage toy/toy-x — no fixtures under tests/hooks/toy/toy-x/"]);
});

test("coverage: no plain pass case", () => {
  const r = coverRoot();
  rmSync(join(r, "tests/hooks/toy/up/pass.json"));
  put(r, "tests/hooks/toy/up/deny.json", { hook: "plugins/toy/bin/ak-up", payload, expect: "deny" });
  assert.deepEqual(lines(runner("--root", r).out, /^FAIL coverage /), ["FAIL coverage toy/up — no plain pass case"]);
});

test("coverage: config-driven hook has no absent-config pass case", () => {
  const r = coverRoot("// toy-x\nconst c = akConfig(); // HOOK_TOY_X\n");
  for (const f of ["pass", "off"]) {
    const p = join(r, `tests/hooks/toy/toy-x/${f}.json`);
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), config: {} }));
  }
  assert.deepEqual(lines(runner("--root", r).out, /^FAIL coverage /), ["FAIL coverage toy/toy-x — config-driven hook has no absent-config pass case"]);
});

test("coverage: a hook that reads config only through loadConfig or hookMode is config-driven too", () => {
  for (const read of ["const L = loadConfig(dir);", 'const m = hookMode("toy", dir);']) {
    const r = coverRoot(`// toy-x\n${read} // HOOK_TOY_X\n`);
    for (const f of ["pass", "off"]) {
      const p = join(r, `tests/hooks/toy/toy-x/${f}.json`);
      writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), config: {} }));
    }
    assert.ok(lines(runner("--root", r).out, /^FAIL coverage /).includes("FAIL coverage toy/toy-x — config-driven hook has no absent-config pass case"), read);
  }
});

test("coverage: no pass case with HOOK_X=off (_STRICT switches need none)", () => {
  const r = coverRoot();
  rmSync(join(r, "tests/hooks/toy/toy-x/off.json"));
  assert.deepEqual(lines(runner("--root", r).out, /^FAIL coverage /), ["FAIL coverage toy/toy-x — no pass case with HOOK_TOY_X=off"]);
});

test("AK_HOOK_SHARD=k/n runs every n-th case from the k-th; coverage on share 1 only; malformed or with targets: ignored", () => {
  const r = coverRoot();
  const sh = (v: string, ...t: string[]) => run(process.execPath, [RUNNER, "--root", r, ...t], { env: { ...process.env, AK_HOOK_SHARD: v } }).out;
  const cases = (out: string) => lines(out, /^(PASS|FAIL|SKIP) tests\//).map((l) => l.split(" ")[1]);
  const all = cases(runner("--root", r).out);
  assert.equal(all.length, 3);
  const parts = ["1/3", "2/3", "3/3"].map((v) => sh(v));
  assert.deepEqual(parts.map(cases), [[all[0]], [all[1]], [all[2]]]);
  assert.deepEqual(parts.map((o) => lines(o, / entry /).length), [4, 0, 0]);
  assert.match(sh("4/3"), /^FAIL tests\/hooks — no cases found$/m);
  for (const bad of ["0/3", "1/0", "2", "a/b", "1/3/"]) {
    const o = sh(bad);
    assert.equal(cases(o).length, 3, bad);
    assert.equal(lines(o, / entry /).length, 4, bad);
  }
  const t = sh("2/3", join(r, "tests/hooks/toy"));
  assert.equal(cases(t).length, 3);
  assert.equal(lines(t, / entry /).length, 0, "a run with targets has no coverage");
});

// ---- Task 7: --mutate

/** Ported toy checks: toy-x denies rm (a fixture kills it) and dd (none); toy-y asks on mv (its one fixture runs on another OS only). */
function mutRoot(): string {
  const r = tempDir("ak-hr-mut");
  put(r, "plugins/toy/hooks/hooks.json", { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/hooks/main.mjs", "PreToolUse", "toy-x", "toy-y"] }] }] } });
  put(r, "plugins/toy/hooks/main.mjs", `import { readFileSync } from "node:fs";
const m = await import("../src/hooks/" + process.argv[3] + ".ts");
m.default(JSON.parse(readFileSync(0, "utf8")));
`);
  put(r, "plugins/toy/src/hooks/toy-x.ts", `// toy-x: a mutation toy
const out = (d: string, r: string) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: d, permissionDecisionReason: r } }));
const deny = (r: string) => out("deny", r);
const ask = (r: string) => out("ask", r);
export default function (p: { tool_input: { command: string } }): void {
  const c = p.tool_input.command;
  // deny( in a comment is no call
  if (c === "rm") deny("no rm");
  if (c === "dd") deny("no dd");
}
`);
  put(r, "plugins/toy/src/hooks/toy-y.ts", `const ask = (r: string) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: "ask", permissionDecisionReason: r } }));
export default function (p: { tool_input: { command: string } }): void {
  if (p.tool_input.command === "mv") ask("mv?");
}
`);
  const fx = (command: string, expect: string, extra = {}) => ({ hook: "plugins/toy/src/hooks/toy-x.ts", payload: { ...payload, tool_input: { command } }, expect, ...extra });
  put(r, "tests/hooks/toy/toy-x/deny-rm.json", fx("rm", "deny"));
  put(r, "tests/hooks/toy/toy-x/pass-ls.json", fx("ls", "pass"));
  put(r, "tests/hooks/toy/toy-y/ask-mv.json", { ...fx("mv", "ask", { os: [process.platform === "linux" ? "darwin" : "linux"] }), hook: "plugins/toy/src/hooks/toy-y.ts" });
  return r;
}

test("--mutate: a killed deny passes, an unguarded deny survives, an other-OS-only one skips; the tree is untouched", () => {
  const r = mutRoot();
  const before = readFileSync(join(r, "plugins/toy/src/hooks/toy-x.ts"), "utf8");
  const o = runner("--root", r, "--mutate");
  assert.equal(o.code, 1, o.out + o.err);
  assert.deepEqual(o.out.trim().split("\n"), [
    "PASS mutate plugins/toy/src/hooks/toy-x.ts:8 deny — killed by tests/hooks/toy/toy-x/deny-rm.json",
    "FAIL mutate plugins/toy/src/hooks/toy-x.ts:9 deny — survives: no fixture turns red when this deny becomes exit 0",
    "SKIP mutate plugins/toy/src/hooks/toy-y.ts:3 ask — not killed here, and 1 of its fixture(s) run on another OS only",
    "run-hook-fixtures mutate: 1 killed, 1 survived",
  ]);
  assert.equal(readFileSync(join(r, "plugins/toy/src/hooks/toy-x.ts"), "utf8"), before);
});

// --red-on-base: a toy repo whose bin launcher runs src/bin/ak-toy.ts; the base version passes everything.
const SRC_BASE = "process.stdin.resume();\n";
const SRC_FIX = `process.stdin.resume();
let b = ""; process.stdin.on("data", (d) => (b += d)).on("end", () => {
  if (b.includes("shred")) process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "no shred" } }));
});
`;
const shred = (extra: object = {}) => ({ hook: "plugins/toy/bin/ak-toy", payload: { ...payload, tool_input: { command: "shred x" } }, expect: "deny", ...extra });
function robRepo(): string {
  const r = tempDir("ak-rob");
  put(r, "plugins/toy/bin/ak-toy", `#!/usr/bin/env node
const p = require("path"); const { spawnSync } = require("child_process");
process.exit(spawnSync(process.execPath, [p.join(__dirname, "../src/bin/ak-toy.ts")], { stdio: "inherit" }).status ?? 1);`);
  chmodSync(join(r, "plugins/toy/bin/ak-toy"), 0o755);
  put(r, "plugins/toy/src/bin/ak-toy.ts", SRC_BASE);
  put(r, "tests/hooks/toy/toy/plain.json", fx({ expect: "pass" }));
  git(r, "init", "-q", "-b", "main");
  git(r, "add", "-A");
  git(r, "commit", "-q", "-m", "init");
  return r;
}
const commit = (r: string, msg: string) => { git(r, "add", "-A"); git(r, "commit", "-q", "-m", msg); };
const rob = (r: string, ref: string) => runner("--root", r, "--red-on-base", ref);

test("red-on-base: a fix: commit changing a bin with no new fixture fails", () => {
  const r = robRepo();
  git(r, "checkout", "-q", "-b", "nofix");
  put(r, "plugins/toy/src/bin/ak-toy.ts", SRC_FIX);
  commit(r, "fix(toy): deny shred");
  const o = rob(r, "main");
  assert.equal(o.code, 1, o.out + o.err);
  assert.match(o.out, /^FAIL red-on-base plugins\/toy\/bin\/ak-toy — a fix commit changes it but adds no fixture that reproduces the bug$/m);
  assert.match(o.out, /^run-hook-fixtures red-on-base: 0 passed, 1 failed$/m);
});

test("red-on-base: a new fixture that fails on the base passes; one that passes there fails", () => {
  const r = robRepo();
  git(r, "checkout", "-q", "-b", "good");
  put(r, "plugins/toy/src/bin/ak-toy.ts", SRC_FIX);
  put(r, "tests/hooks/toy/toy/deny-shred.json", shred());
  commit(r, "fix(toy): deny shred");
  const o = rob(r, "main");
  assert.equal(o.code, 0, o.out + o.err);
  assert.match(o.out, /^PASS red-on-base plugins\/toy\/bin\/ak-toy — 1 of 1 new fixture\(s\) fail on the base hook$/m);
  assert.match(o.out, /^run-hook-fixtures red-on-base: 1 passed, 0 failed$/m);
  git(r, "checkout", "-q", "-b", "bad", "main");
  put(r, "plugins/toy/src/bin/ak-toy.ts", `${SRC_BASE}// reworded\n`);
  put(r, "tests/hooks/toy/toy/plain-2.json", fx({ expect: "pass" }));
  commit(r, "fix(toy): reword");
  const o2 = rob(r, "main");
  assert.equal(o2.code, 1, o2.out + o2.err);
  assert.match(o2.out, /^FAIL red-on-base plugins\/toy\/bin\/ak-toy — none of its 1 new fixture\(s\) fails on the base hook, so none reproduces the bug$/m);
});

test("red-on-base: a fix that reached the base by another commit passes; no fix commit reports so", () => {
  const r = robRepo();
  git(r, "checkout", "-q", "-b", "good");
  put(r, "plugins/toy/src/bin/ak-toy.ts", SRC_FIX);
  put(r, "tests/hooks/toy/toy/deny-shred.json", shred());
  commit(r, "fix(toy): deny shred");
  git(r, "checkout", "-q", "-b", "split", "main");
  git(r, "checkout", "good", "--", "plugins", "tests");
  commit(r, "fix(toy): deny shred (split out)");
  git(r, "checkout", "-q", "good");
  git(r, "merge", "-q", "--no-edit", "split");
  const o = rob(r, "split");
  assert.equal(o.code, 0, o.out + o.err);
  assert.match(o.out, /^PASS red-on-base plugins\/toy\/bin\/ak-toy — same as the base, the fix is already there$/m);
  git(r, "checkout", "-q", "-b", "chore", "main");
  put(r, "README.md", "x");
  commit(r, "chore: readme");
  assert.match(rob(r, "main").out, /^red-on-base: no fix commit since [0-9a-f]+ changes a hook$/m);
});

test("red-on-base: a clone without the ref skips with exit 0", () => {
  const r = robRepo();
  const o = rob(r, "origin/develop");
  assert.equal(o.code, 0, o.out + o.err);
  assert.equal(o.out.trim(), "red-on-base: skipped, no origin/develop in this clone\nrun-hook-fixtures red-on-base: 0 passed, 0 failed");
});

test("red-on-base: a base that cannot be unpacked fails the run instead of passing every hook as new", () => {
  const r = robRepo();
  git(r, "checkout", "-q", "-b", "good");
  put(r, "plugins/toy/src/bin/ak-toy.ts", SRC_FIX);
  put(r, "tests/hooks/toy/toy/deny-shred.json", shred());
  commit(r, "fix(toy): deny shred");
  const bin = tempDir("ak-rob-tar");
  fakeBin(bin, "tar", "process.exit(2);");
  const o = run(process.execPath, [RUNNER, "--root", r, "--red-on-base", "main"], { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
  assert.equal(o.code, 1, o.out + o.err);
  assert.match(o.out, /^FAIL red-on-base — cannot unpack the base plugins of [0-9a-f]+: tar exited 2$/m);
  assert.doesNotMatch(o.out, /new since the base/);
});

// --self-test: the runner on the toy trees of tests/selftest/ (each check also a test here, by its name)
describe("self-test on tests/selftest", { concurrency: true }, () => {
  for (const c of selfChecks(ROOT)) test(c.name, async () => {
    const r = await c.run();
    assert.ok(r.ok, r.out);
  });
});

// The checks run once above and once in the hook-tests gate; here only the report, on two fake checks.
test("--self-test reports each check in order and a summary, and fails on a failed check", async () => {
  const logged: string[] = [];
  const log = console.log;
  console.log = (s: string) => { logged.push(s); };
  let rc: number;
  try {
    rc = await selfTest([
      { name: "good", run: async () => ({ ok: true, out: "" }) },
      { name: "bad", run: async () => ({ ok: false, out: "why\n" }) },
      { name: "throws", run: async () => { throw new Error("boom"); } },
    ]);
  } finally {
    console.log = log;
  }
  assert.equal(rc, 1);
  assert.equal(logged[0], "PASS self-test good");
  assert.equal(logged[1], "  | why\nFAIL self-test bad");
  assert.match(logged[2], /^ {2}\| Error: boom\n[\s\S]*\nFAIL self-test throws$/);
  assert.equal(logged[3], "run-hook-fixtures self-test: 1 passed, 2 failed");
});

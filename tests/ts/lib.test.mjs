// Unit tests for plugins/*/src/lib.ts and ak-guard's src/shell.ts (gate ts-unit: node --test tests/ts/).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as core from "../../plugins/ak-guard/src/lib.ts";
import * as shell from "../../plugins/ak-guard/src/shell.ts";

const lib = { ...core, ...shell };

test("shellParse reads words, heredocs and pipes as bash does", () => {
  const W = (s) => lib.shellParse(s).cmds.map((c) => c.w.map((w) => w.v));
  // quotes and escapes: values as bash passes them
  assert.deepEqual(W(`a 'b c' "d \\" \\$ \\x" e\\ f g\\\\h $'i\\tj\\x41\\'' "$x"`), [["a", "b c", 'd " $ \\x', "e f", "g\\h", "i\tjA'", "$x"]]);
  assert.deepEqual(W(`\\" ; rm -rf x ; echo \\"`), [['"'], ["rm", "-rf", "x"], ["echo", '"']]);
  assert.deepEqual(W("b''ash \"ba\"sh ba\\sh"), [["bash", "bash", "bash"]]);
  // operators, comments, redirections (a target is no word: `redirs`)
  assert.deepEqual(W("a;b&&c||d|e|&f&g # h; rm"), [["a"], ["b"], ["c"], ["d"], ["e"], ["f"], ["g"]]);
  assert.deepEqual(W("cat >out/at 2>&1 <in &>x x#y"), [["cat", "x#y"]]);
  assert.deepEqual(lib.shellParse("cat >out/at 2>&1 <in").cmds[0].redirs.map((r) => [r.op, r.t.v]), [[">", "out/at"], [">&", "1"], ["<", "in"]]);
  // $(…), `…` and <(…) are commands of their own; $((…)) and ((…)) open no heredoc, their words read as commands too
  assert.deepEqual(W('x "$(rm -r a)" `rm -r b` <(rm -r c)'), [["x", "$(rm -r a)", "`rm -r b`", "<(rm -r c)"], ["rm", "-r", "a"], ["rm", "-r", "b"], ["rm", "-r", "c"]]);
  assert.deepEqual(W("echo $((1<<X))\nrm y\nX"), [["echo", "$((1<<X))"], ["1", "X"], ["rm", "y"], ["X"]]);
  assert.deepEqual(W("((x<<2)); rm y"), [["x", "2"], ["rm", "y"]]);
  assert.deepEqual(W("((rm -rf x))"), [["rm", "-rf", "x"]]);
  // blanks are a space and a tab, as for bash: a no-break space is part of the word
  assert.deepEqual(W("rm\u00a0-rf x"), [["rm\u00a0-rf", "x"]]);
  assert.deepEqual(W("$( (rm a) )"), [["$( (rm a) )"], ["rm", "a"]]);
  // continuations, not inside '…'
  assert.deepEqual(W("rm \\\n -rf x 'a\\\nb'"), [["rm", "-rf", "x", "a\\\nb"]]);
  // subshells: each ( … ) its own id
  const G = lib.shellParse("(a); (b && (c))").cmds.map((c) => c.grps.length);
  assert.deepEqual(G, [1, 1, 2]);
  // heredoc tags: the whole word, quotes removed; quoted tag = literal body
  const D = (s) => lib.shellParse(s).docs.map((d) => [d.tag, d.quoted, d.closed, d.code, d.body]);
  assert.deepEqual(D('cat <<"EOF X" > f\ndata\nEOF X\nrm y'), [["EOF X", true, true, false, "data\n"]]);
  assert.deepEqual(D("cat <<EOF\\ X\ndata\nEOF X\n"), [["EOF X", true, true, false, "data\n"]]);
  assert.deepEqual(D("cat <<-E'O'F\n\tx\n\tEOF\n"), [["EOF", true, true, false, "\tx\n"]]);
  assert.deepEqual(D('echo "x <<EOF" # <<A\nrm y'), []);
  assert.deepEqual(D("cat <<< 'x'\nrm y"), []);
  // \⏎ joins lines of an unquoted-tag body (its tag line is then no tag line), never of a quoted one
  assert.deepEqual(D("cat <<EOF\nl\\\nEOF\nrm y\nEOF\n"), [["EOF", false, true, false, "l\\\nEOF\nrm y\n"]]);
  assert.deepEqual(D("cat <<'EOF'\nl\\\nEOF\nrm y\nEOF\n"), [["EOF", true, true, false, "l\\\n"]]);
  // only `EOF` ends an <<EOF body; one bash never closes ends at a blank-padded tag line, else stays code
  assert.deepEqual(D("cat <<EOF\n  EOF\nrm y\nEOF"), [["EOF", false, true, false, "  EOF\nrm y\n"]]);
  assert.deepEqual(D("cat <<EOF\nx\nEOF  \nrm y"), [["EOF", false, true, false, "x\n"]]);
  assert.deepEqual(D("cat <<EOF\nrm y"), [["EOF", false, false, true, ""]]);
  // fed to a shell: its command, a command it pipes into or one around it runs code (quoted names too)
  for (const head of ['"bash"', "'sh' -s", "cat | b''ash", "tee \\\" | bash -s \\\"", 'cat | "/bin/sh"', "x \"$(bash", "bash -c \"$(cat", "source /dev/stdin"])
    assert.equal(lib.shellParse(`${head} <<'EOF'\nrm y\nEOF\n)"`).docs[0].code, true, head);
  for (const head of ["cat > jobs/batch <<'EOF'", "mysql db <<'EOF' > out/at", 'gh pr create --title "bash x" --body-file - <<\'EOF\'', "cat <<'EOF' # bash", "exec 3<<'EOF'"])
    assert.equal(lib.shellParse(`${head}\nrm y\nEOF\nbash <&3`).docs[0].code, false, head);
});

test("read(): every command once, the code a shell is handed, dirs and variables", () => {
  const C = (s) => lib.read(s, "/s", { home: "/h", tmp: "/t" }).runs.map((r) => r.w.map((y) => y.v).join(" "));
  const R = (s) => lib.read(s, "/s", { home: "/h", tmp: "/t" }).runs.map((r) => [r.dir, r.code, r.w.map((y) => y.v).join(" ")]);
  assert.deepEqual(C("bash -lc 'git push -f'"), ["bash -lc git push -f", "git push -f"]);
  assert.deepEqual(C("'sh' -c \"rm -r x\""), ["sh -c rm -r x", "rm -r x"]);
  assert.deepEqual(C("eval 'git checkout' -- ."), ["eval git checkout -- .", "git checkout -- ."]);
  assert.deepEqual(C("\"bash\" <<< 'rm -r x'"), ["bash", "rm -r x"]);
  assert.deepEqual(C("cat <<EOF | sh\nrm -r x\nEOF"), ["cat", "sh", "rm -r x"]);
  assert.deepEqual(C("echo 'rm -r x' | bash"), ["echo rm -r x", "bash", "rm -r x"]);
  assert.deepEqual(C("echo 'rm -r x'"), ["echo rm -r x"]);
  assert.deepEqual(C("cat <<EOF > f\nrm -r x\nEOF"), ["cat"]); // a heredoc body is data
  assert.deepEqual(C("cat <<EOF\r\nrm -r x\r\nEOF\r\n"), ["cat"]); // CRLF lines read as LF
  // an expansion left in a command word may be a shell; code with an expansion has its blank words read as code
  assert.deepEqual(C("$SHELL -c 'rm -r x'"), ["$SHELL -c rm -r x", "rm -r x"]);
  assert.ok(C("bash -c \"$1\" _ 'rm -r x'").includes("rm -r x"));
  // nested past the limit: deep (the guards ask or deny), never read on
  let nest = "rm -r x";
  for (let k = 0; k < 4; k++) nest = `bash -c '${nest.replaceAll("'", `'"'"'`)}'`;
  assert.ok(lib.read(nest, "/s").deep);
  assert.ok(!lib.read("bash -c 'bash -c \"rm -r x\"'", "/s").deep);
  assert.ok(lib.read(`${'"$('.repeat(9)}rm -r x${')"'.repeat(9)}`, "/s").deep);
  // dirs: a plain cd, one behind a test until its && chain ends, a subshell's until it closes; code from its command's
  assert.deepEqual(R("cd /a && git commit; ls"), [["/s", 0, "cd /a"], ["/a", 0, "git commit"], ["/a", 0, "ls"]]);
  assert.deepEqual(R("cd b && x"), [["/s", 0, "cd b"], ["/s/b", 0, "x"]]);
  assert.deepEqual(R("test -d b && cd b && x; y").map((r) => r[0]), ["/s", "/s", "/s/b", undefined]);
  assert.deepEqual(R("(cd /a && x); y").map((r) => r[0]), ["/s", "/a", "/s"]);
  assert.deepEqual(R("cd $(pwd); x").map((r) => r[0]), ["/s", "/s", undefined]);
  assert.deepEqual(R("cd /a; bash -c 'cd b && rm -r c'").slice(2), [["/a", 1, "cd b"], ["/a/b", 1, "rm -r c"]]);
  // variables: NAME=value, $HOME, $TMPDIR, ~, NAME=$(mktemp …); an unknown one stays an expansion
  assert.deepEqual(C('S=/x; d=$(mktemp -d); rm -r "$S/y" $d/z ~/w $TMPDIR/v $NOPE/u'), ["S=/x", "d=$(mktemp -d)", "mktemp -d", "rm -r /x/y @TMP@/z /h/w /t/v $NOPE/u"]);
  assert.deepEqual(lib.read("rm -r $NOPE/u '$HOME'", "/s").runs[0].w.map((y) => y.x), [false, false, true, false]);
});

test("paths(): what a command writes and reads", () => {
  const P = (s) => lib.paths(lib.read(s, "/s", { home: "/h", tmp: "/t" }).runs);
  assert.deepEqual(P("echo x >> .env 2>&1; cat < in"), [["w", "/s/.env"], ["r", "/s/in"]]);
  assert.deepEqual(P("cp a b && sed -i s/x/y/ c && tee -a ~/d"), [["r", "/s/a"], ["w", "/s/b"], ["w", "/s/c"], ["w", "/h/d"]]);
  assert.deepEqual(P("cd $(x) && cat f"), [["r", "f"]]); // an unknown dir: as written
  assert.deepEqual(P("git commit -m \"cat .env > out\""), []);
});

// A budget about 30x the local time: a quadratic read takes far longer at these sizes, while a loaded CI runner
// (once 1343 ms against the old 1000 ms) stays well under it. A growth-ratio check was tried and dropped: garbage
// collection makes the "a|" case grow unevenly.
test("read() stays linear on adversarial input", () => {
  for (const s of ["$(".repeat(50000), "${".repeat(50000), '"$('.repeat(30000), "cat <<A\n".repeat(12000), "a|".repeat(50000), "'".repeat(100001), "`".repeat(100000), `rm -rf src ${"x".repeat(200000)}`]) {
    const t = performance.now();
    lib.read(s, "/s");
    assert.ok(performance.now() - t < 5000, `${JSON.stringify(s.slice(0, 6))}…: ${Math.round(performance.now() - t)} ms`);
  }
});

test("skipWrappers steps over env, nice, timeout and keywords", () => {
  const k = (s) => lib.skipWrappers(s.split(" "));
  assert.deepEqual(k("A=1 env -u X FOO=2 nice -n 5 timeout -s KILL 10 git commit"), { k: 12, chdir: false });
  assert.deepEqual(k("env -C /x git commit"), { k: 3, chdir: true });
  assert.deepEqual(k("command -p exec nohup time git"), { k: 5, chdir: false });
  assert.deepEqual(k("git commit"), { k: 0, chdir: false });
});

test("gitArgs reads -C, -c and --git-dir before the subcommand", () => {
  const r = (p, from) => (p.startsWith("/") ? p : `${from}/${p}`);
  const W = (s) => s.split(" ").map((v) => ({ v, x: v.includes("$") }));
  assert.deepEqual(lib.gitArgs(W("git -C sub -c a=b --no-pager push"), 0, "/w", r), { sub: "push", i: 6, dir: "/w/sub" });
  assert.deepEqual(lib.gitArgs(W("git --git-dir=/x commit"), 0, "/w", r), { sub: "commit", i: 2, dir: "$GIT_DIR" });
  assert.deepEqual(lib.gitArgs(W("git -C $(x) commit"), 0, "/w", r), { sub: "commit", i: 3, dir: "$DIR" });
  assert.deepEqual(lib.gitArgs(W("git --version"), 0, "/w", r), { sub: "", i: 2, dir: "/w" });
});

test("prefixRe and attribution", () => {
  assert.ok(new RegExp(lib.prefixRe("npm run dev")).test("npm  run\tdev --port 1"));
  assert.ok(!new RegExp(lib.prefixRe("npm run dev")).test("npm run devtools"));
  assert.equal(lib.prefixRe("a.b(c)"), String.raw`\ba\.b\(c\)`);
  assert.ok(lib.attributed('git commit -m "x\\n\\nCo-authored-by: A <a@b>"'));
  assert.ok(lib.attributed("git commit --trailer=Co-authored-by=A"));
  assert.ok(lib.attributed("git\tcommit\t--trailer\tCo-authored-by=A"));
  assert.ok(lib.attributed("git commit --trai=Co-authored-by=A"));
  assert.ok(lib.attributed('git commit --trailer="Co-authored-by"=A'));
  assert.ok(lib.attributed("git commit --trailer Co-authored-by\\:A"));
  assert.ok(!lib.attributed("git commit -m 'docs: mention --trailer Co-authored-by is banned'"));
  assert.ok(lib.attributed("🤖 Generated with Claude"));
  assert.ok(!lib.attributed("git commit -m 'co-authored-by is banned here'"));
});

test("isGit knows git's other names", () => {
  for (const w of ["git", "GIT", "git.exe", "/usr/bin/Git.Exe", "C:/Git/cmd/git.exe"]) assert.ok(lib.isGit(w), w);
  for (const w of ["", "gitk", "git-lfs", "mygit", "git.exe.bak"]) assert.ok(!lib.isGit(w), w);
});

test("branchMatch: an entry with * ? [ is a glob whose * crosses /", () => {
  const p = ["main", "release/*", "hotfix-?", "v[0-9]*"];
  for (const b of ["main", "release/1.2/rc", "hotfix-1", "v2.0"]) assert.ok(lib.branchMatch(b, p), b);
  for (const b of ["", "mainline", "hotfix-12", "vx", "Main"]) assert.ok(!lib.branchMatch(b, p), b);
  assert.ok(lib.branchMatch("a", ["[!b]"]));
  assert.ok(!lib.branchMatch("b", ["[!b]"]));
});

test("normpath, abspath, secretFile", () => {
  assert.equal(lib.normpath("C:\\w\\b.txt"), "/c/w/b.txt");
  assert.equal(lib.abspath("x/y", "/w/"), "/w/x/y");
  assert.ok(lib.secretFile("/p/.env.local") && lib.secretFile("/h/.aws/credentials") && lib.secretFile("/p/id_ed25519"));
  assert.ok(!lib.secretFile("/p/.env.example") && !lib.secretFile("/p/id_ed25519.pub") && !lib.secretFile("/p/env"));
});

test("realpath and scratch", () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "ak-lib-")));
  try {
    mkdirSync(join(d, "real"));
    symlinkSync(join(d, "real"), join(d, "link"));
    symlinkSync(join(d, "nowhere"), join(d, "dangling"));
    assert.equal(lib.realpath(`${d}/link/../link/new/f`), `${d}/real/new/f`);
    assert.equal(lib.realpath(`${d}/dangling`), `${d}/nowhere`);
    assert.equal(lib.realpath("/"), "");
    const saved = process.env.CLAUDE_CODE_TMPDIR;
    process.env.CLAUDE_CODE_TMPDIR = d;
    const root = join(d, `claude-${process.getuid?.() ?? 0}`);
    mkdirSync(join(root, "s"), { recursive: true });
    assert.ok(lib.scratch(`${root}/s/x`, "/elsewhere"));
    assert.ok(!lib.scratch(`${root}/s/x`, `${root}/s`)); // inside the project: not scratch
    assert.ok(lib.scratch("@TMP@/a", "") && !lib.scratch("@TMP@/../a", ""));
    assert.ok(!lib.scratch("rel/x", ""));
    // restore in place: reassigning process.env leaves the real environment, which spawn's PATH lookup reads, behind
    if (saved === undefined) delete process.env.CLAUDE_CODE_TMPDIR;
    else process.env.CLAUDE_CODE_TMPDIR = saved;
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("ask: AK_UNATTENDED=on denies with the same reason; unset, it asks", () => {
  const d = (r) => JSON.parse(r.out).hookSpecificOutput;
  const saved = process.env.AK_UNATTENDED;
  try {
    delete process.env.AK_UNATTENDED;
    assert.deepEqual([d(lib.ask("why")).permissionDecision, d(lib.ask("why")).permissionDecisionReason], ["ask", "why"]);
    process.env.AK_UNATTENDED = "on";
    assert.equal(d(lib.ask("why")).permissionDecision, "deny");
    assert.match(d(lib.ask("why")).permissionDecisionReason, /^why\nUnattended run \(AK_UNATTENDED=on\)/);
  } finally {
    if (saved === undefined) delete process.env.AK_UNATTENDED;
    else process.env.AK_UNATTENDED = saved;
  }
});

test("runCheck: a throw fails open, or denies for a check marked closed", () => {
  const boom = () => {
    throw new Error("boom");
  };
  assert.deepEqual(lib.runCheck("x", { events: [], run: boom }, {}), { err: "[agent-kit hook] x: boom\n" });
  const r = lib.runCheck("x", { events: [], run: boom, closed: true }, {});
  assert.equal(JSON.parse(r.out).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(r.err, "[agent-kit hook] x: boom\n");
});

test("combine: deny > ask > allow, block wins, texts joined; one result untouched", () => {
  const one = lib.deny("a");
  assert.equal(lib.combine([undefined, one]), one);
  const r = JSON.parse(lib.combine([lib.ask("q"), lib.deny("d1"), lib.context("PreToolUse", "c"), lib.deny("d2")]).out);
  assert.deepEqual(r.hookSpecificOutput, { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "d1\nd2", additionalContext: "c" });
  assert.deepEqual(lib.combine([lib.ask("q"), { code: 2, err: "stop\n" }]), { code: 2, err: "stop\n" });
  assert.deepEqual(JSON.parse(lib.combine([lib.block("b"), lib.shown("s")]).out), { decision: "block", reason: "b", systemMessage: "s" });
  assert.equal(lib.pretty({ a: "\x7f" }), '{\n  "a": "\\u007f"\n}\n');
});

test("combine: two Stop checks that both block and one that shows join in order (Claude Code's own join)", () => {
  const o = JSON.parse(lib.combine([lib.block("gates failed"), lib.block("weakened tests"), lib.shown("report")]).out);
  assert.deepEqual(o, { decision: "block", reason: "gates failed\nweakened tests", systemMessage: "report" });
});

test("processes: procSource override, cwds, ownPid, listeners", { skip: lib.procSource() === "none" }, async () => {
  const saved = process.env.AK_PROC_SOURCE;
  process.env.AK_PROC_SOURCE = "none";
  assert.equal(lib.cwds(), undefined);
  assert.equal(lib.listeners(), undefined);
  assert.equal(lib.ownPid(String(process.pid), "s"), false);
  if (saved === undefined) delete process.env.AK_PROC_SOURCE;
  else process.env.AK_PROC_SOURCE = saved;
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { cwd: tmpdir(), env: { ...process.env, CLAUDE_CODE_SESSION_ID: "sess-1" } });
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(lib.ownPid(String(child.pid), "sess-1"));
    assert.ok(!lib.ownPid(String(child.pid), "other"));
    assert.deepEqual(lib.cwds(String(child.pid)), [[String(child.pid), realpathSync(tmpdir())]]);
  } finally {
    child.kill();
  }
  const ls = lib.listeners();
  if (ls === undefined) return; // no ss here
  const srv = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  try {
    const port = String(srv.address().port);
    assert.ok(lib.listeners().some(([p, pid]) => p === port && pid === String(process.pid)));
  } finally {
    srv.close();
  }
});

// project(files): a scratch repository (a .git folder) holding the given files; returns its real path.
const project = (files = {}) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "ak-cfg-")));
  mkdirSync(join(d, ".git"));
  writeFileSync(join(d, ".git/HEAD"), "ref: refs/heads/main\n");
  mkdirSync(join(d, ".agent-kit"));
  for (const [f, s] of Object.entries(files)) writeFileSync(join(d, f), s);
  return d;
};
const withEnv = (vars, fn) => {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  try {
    for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};
// every env name the loader reads, cleared so the shell running the tests cannot leak in
const CLEAR = Object.fromEntries(
  [...lib.HOOKS.map((h) => lib.envName(h.key)), ...lib.OLD_SWITCHES.flatMap((o) => [o.old, `CLAUDE_PLUGIN_OPTION_${o.old}`])].map((k) => [k, undefined]),
);
const mode = (key, from, env = {}) => withEnv({ ...CLEAR, ...env }, () => lib.hookMode(key, from));

test("the kit default: every hook switch at today's value, nothing a reader tests for presence, frozen", () => {
  assert.ok(Object.isFrozen(lib.KIT_DEFAULT) && Object.isFrozen(lib.KIT_DEFAULT.hooks) && Object.isFrozen(lib.HOOKS));
  assert.deepEqual(lib.KIT_DEFAULT.hooks, {
    destructiveCommands: "on", attribution: "off", devServers: "on", unattendedMerge: "off", protectedConfigs: "on", sensitiveFiles: "on",
    secretNotice: "on", postEditChecks: "on", endOfTurnChecks: "on", defectExcuses: "off", weakenedTests: "on",
  });
  assert.equal(lib.KIT_DEFAULT.godMode, false);
  assert.equal(lib.KIT_DEFAULT.release.requirePassingChecks, true);
  assert.equal(lib.KIT_DEFAULT.guardrails.allowSensitiveFiles, false);
  assert.deepEqual(lib.KIT_DEFAULT.qualityGates, { skipChecksWhenOnly: lib.KIT_DEFAULT.qualityGates.skipChecksWhenOnly });
  assert.ok(lib.KIT_DEFAULT.qualityGates.skipChecksWhenOnly.includes("*.md"));
  assert.ok(!("testFiles" in lib.KIT_DEFAULT.qualityGates));
  assert.deepEqual(lib.HOOKS.map((h) => h.key), Object.keys(lib.KIT_DEFAULT.hooks));
  assert.deepEqual(lib.HOOKS.map((h) => h.def), Object.values(lib.KIT_DEFAULT.hooks));
  assert.ok(!/"(run|command|toolPattern)"/.test(JSON.stringify(lib.KIT_DEFAULT)));
  assert.equal(lib.envName("destructiveCommands"), "HOOK_DESTRUCTIVE_COMMANDS");
  assert.equal(lib.KEYS[0], "godMode");
  for (const [, now] of lib.OLD_KEYS) assert.ok(lib.KEYS.some((k) => k === now || now.startsWith(`${k}.`)), now);
  // no config anywhere: the kit default, never undefined
  const d = project();
  try {
    assert.deepEqual(lib.akConfig(d), lib.KIT_DEFAULT);
    assert.equal(lib.configDir(d), undefined);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("akConfig merges config.local.json over config.json over the kit default", () => {
  const d = project({ ".agent-kit/config.json": '{"a": {"b": 1, "c": [1]}, "d": 1}', ".agent-kit/config.local.json": '{"a": {"c": [2]}, "d": null}' });
  try {
    mkdirSync(join(d, "sub"));
    assert.equal(lib.configDir(join(d, "sub")), d);
    const c = lib.akConfig(join(d, "sub"));
    assert.deepEqual([c.a, c.d, c.hooks.destructiveCommands], [{ b: 1, c: [2] }, null, "on"]);
    writeFileSync(join(d, ".agent-kit/config.local.json"), " \n"); // an empty or blank local file reads as {}
    assert.deepEqual(lib.akConfig(d).a, { b: 1, c: [1] });
    assert.deepEqual(lib.loadConfig(d).broken, []);
    writeFileSync(join(d, ".agent-kit/config.local.json"), "[1]"); // not an object: skipped, config.json still applies
    assert.deepEqual([lib.akConfig(d).a, lib.loadConfig(d).broken.map((b) => b.file)], [{ b: 1, c: [1] }, [join(d, ".agent-kit/config.local.json")]]);
    for (const bad of ["", "[]", "null", '"x"', "42"]) {
      writeFileSync(join(d, ".agent-kit/config.json"), bad); // an empty config.json is broken, unlike an empty local file
      writeFileSync(join(d, ".agent-kit/config.local.json"), '{"e": 1}');
      const l = lib.loadConfig(d);
      assert.deepEqual([l.config.e, l.config.godMode, l.broken.map((b) => b.file)], [1, false, [join(d, ".agent-kit/config.json")]], bad);
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("the loader never throws and never keeps file text: a folder, mode 000, a symlink loop, 5000 levels", () => {
  for (const which of ["config.json", "config.local.json"]) {
    const d = project({ ".agent-kit/config.json": '{"hooks": {"destructiveCommands": "strict"}}' });
    const f = join(d, ".agent-kit", which);
    try {
      const cases = {
        folder: () => mkdirSync(f),
        loop: () => (symlinkSync(join(d, ".agent-kit/x"), f), symlinkSync(f, join(d, ".agent-kit/x"))),
        deep: () => writeFileSync(f, `${"[".repeat(5000)}${"]".repeat(5000)}`),
        deep70: () => writeFileSync(f, `{"hooks": {"destructiveCommands": "off"}, "x": ${'{"a":'.repeat(70)}1${"}".repeat(70)}}`),
        ...(process.getuid?.() !== 0 ? { mode000: () => writeFileSync(f, '{"godMode": true}', { mode: 0 }) } : {}),
      };
      for (const [name, make] of Object.entries(cases)) {
        rmSync(f, { recursive: true, force: true });
        rmSync(join(d, ".agent-kit/x"), { force: true });
        make();
        const l = lib.loadConfig(d);
        assert.equal(typeof l.config, "object", name);
        assert.equal(l.config.godMode, false, name);
        assert.deepEqual(l.broken.map((b) => b.file), [f], `${which} ${name}`);
        assert.ok(!/godMode|destructive|\[\[/.test(JSON.stringify(l.broken)), name);
        // the other file still applies
        if (which === "config.local.json") assert.equal(l.config.hooks.destructiveCommands, "strict", name);
      }
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  }
});

test("parseErrorAt: line and column, else the position, never the file text", () => {
  const at = (s) => {
    try {
      JSON.parse(s);
    } catch (e) {
      return lib.parseErrorAt(e);
    }
  };
  assert.deepEqual(at('{"a": 1,'), { position: 8, line: 1, column: 9 });
  const secret = at('{"t": sk-secretvalue}');
  assert.ok(!JSON.stringify(secret).includes("secret"), JSON.stringify(secret));
  assert.deepEqual(lib.parseErrorAt(new Error("boom")), {});
});

test("old names are normalized on the project layers before the kit default; new names win", () => {
  const d = project({
    ".agent-kit/config.json": '{"protectedBranches": ["main"], "release": {"requireCleanCI": false}, "branchStrategy": {"development": "dev"}}',
    ".agent-kit/config.local.json": '{"git": {"branches": {"protected": ["trunk"]}}, "qualityGates": {"skippedFiles": []}}',
  });
  try {
    const l = lib.loadConfig(d);
    assert.deepEqual(l.config.git.branches, { protected: ["trunk"], development: "dev" }); // the new name in local wins
    assert.equal(l.config.release.requirePassingChecks, false); // the old name beats the kit default
    assert.deepEqual(l.config.qualityGates.skipChecksWhenOnly, []);
    assert.deepEqual(l.config.protectedBranches, ["main"]); // the old key stays readable
    assert.deepEqual(
      l.old.map((o) => [o.old, o.ignored]),
      [["protectedBranches", true], ["branchStrategy.development", false], ["release.requireCleanCI", false], ["qualityGates.skippedFiles", false]],
    );
    // the parsed files keep only what they hold: a group one file alone sets gets no new-name key written into it
    writeFileSync(join(d, ".agent-kit/config.json"), '{"protectedBranches": ["main"], "git": {"forge": "github"}}');
    writeFileSync(join(d, ".agent-kit/config.local.json"), '{"teams": {"x": {}}, "iUseOrca": true}');
    const m = lib.loadConfig(d);
    assert.deepEqual([m.main.git, m.local.teams], [{ forge: "github" }, { x: {} }]);
    assert.deepEqual([m.config.git.branches.protected, m.config.teams.useOrca], [["main"], true]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a null or wrong-type known group is invalid and the lower layer's group is kept", () => {
  const d = project({ ".agent-kit/config.json": '{"git": {"branches": {"protected": ["main"]}}, "hooks": {"destructiveCommands": "strict"}}' });
  try {
    for (const bad of ['{"git": null}', '{"git": []}', '{"hooks": null}', '{"hooks": "off"}']) {
      writeFileSync(join(d, ".agent-kit/config.local.json"), bad);
      const l = lib.loadConfig(d);
      assert.deepEqual(l.config.git.branches.protected, ["main"], bad);
      assert.equal(mode("destructiveCommands", d).mode, "strict", bad);
      assert.equal(l.invalid.length, 1, bad);
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a __proto__ key never sets godMode or any other key", () => {
  const d = project({ ".agent-kit/config.local.json": '{"__proto__": {"godMode": true, "hooks": {"destructiveCommands": "off"}}, "constructor": {"godMode": true}}' });
  try {
    const c = lib.akConfig(d);
    assert.equal(lib.at(c, "godMode"), false);
    assert.equal(mode("destructiveCommands", d).mode, "on");
    assert.equal(lib.at(lib.effective(undefined, '{"__proto__": {"godMode": true}}').config, "godMode"), false);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("hookMode: env, config.local.json, config.json, old env, saved option, kit default; first valid value wins", () => {
  const d = project({ ".agent-kit/config.json": '{"hooks": {"destructiveCommands": "strict", "secretNotice": "strict"}}' });
  try {
    assert.deepEqual(mode("destructiveCommands", d), { mode: "strict", source: { layer: "main" }, invalid: [] });
    assert.equal(mode("destructiveCommands", d, { HOOK_DESTRUCTIVE_COMMANDS: "off" }).source.layer, "env");
    // an invalid value falls to the next lower layer
    for (const bad of [true, false, 0, "OFF", "On", " on", "", null]) {
      writeFileSync(join(d, ".agent-kit/config.local.json"), JSON.stringify({ hooks: { destructiveCommands: bad } }));
      const m = mode("destructiveCommands", d);
      assert.deepEqual([m.mode, m.invalid.map((i) => [i.layer, i.value])], ["strict", [["local", bad]]], JSON.stringify(bad));
    }
    assert.deepEqual(mode("destructiveCommands", d, { HOOK_DESTRUCTIVE_COMMANDS: "OFF" }).mode, "strict");
    // "strict" on a two-state switch is invalid: kit default
    assert.equal(mode("secretNotice", d).mode, "on");
    assert.equal(mode("sensitiveFiles", d, { HOOK_SENSITIVE_FILES: "off" }).mode, "on");
    // old names: below every new name, above the kit default; old env beats a saved option
    writeFileSync(join(d, ".agent-kit/config.json"), "{}");
    rmSync(join(d, ".agent-kit/config.local.json"));
    assert.deepEqual(mode("destructiveCommands", d, { HOOK_CAREFUL: "off" }), { mode: "off", source: { layer: "old", name: "HOOK_CAREFUL" }, invalid: [] });
    assert.equal(mode("destructiveCommands", d, { HOOK_CAREFUL_STRICT: "on" }).mode, "strict");
    assert.equal(mode("destructiveCommands", d, { HOOK_CAREFUL: "off", HOOK_CAREFUL_STRICT: "on" }).mode, "off");
    assert.equal(mode("attribution", d, { HOOK_CAREFUL_STRICT: "on" }).mode, "on");
    assert.equal(mode("attribution", d, { HOOK_CAREFUL: "off", HOOK_CAREFUL_STRICT: "on" }).mode, "off");
    assert.equal(mode("defectExcuses", d, { HOOK_STOP_QUALITY_GATE: "off", HOOK_STOP_QUALITY_GATE_STRICT: "on" }).mode, "off");
    assert.equal(mode("defectExcuses", d, { HOOK_STOP_QUALITY_GATE_STRICT: "on" }).mode, "on");
    assert.equal(mode("destructiveCommands", d, { HOOK_CAREFUL: "off", HOOK_DESTRUCTIVE_COMMANDS: "on" }).mode, "on");
    assert.deepEqual(mode("destructiveCommands", d, { CLAUDE_PLUGIN_OPTION_HOOK_CAREFUL: "false" }).source, { layer: "old", name: "HOOK_CAREFUL", option: true });
    assert.equal(mode("destructiveCommands", d, { CLAUDE_PLUGIN_OPTION_HOOK_CAREFUL: "true" }).source.layer, "default"); // default = unset
    assert.equal(mode("destructiveCommands", d, { HOOK_CAREFUL: "on", CLAUDE_PLUGIN_OPTION_HOOK_CAREFUL: "false" }).mode, "on");
    assert.equal(mode("devServers", d, { CLAUDE_PLUGIN_OPTION_HOOK_DEV_SERVERS: "false" }).mode, "off");
    assert.equal(mode("devServers", d, { HOOK_DEV_SERVERS: "off" }).source.layer, "env"); // the name did not change
    writeFileSync(join(d, ".agent-kit/config.json"), '{"hooks": {"destructiveCommands": "on"}}');
    assert.equal(mode("destructiveCommands", d, { HOOK_CAREFUL: "off" }).mode, "on"); // a new name in a file beats an old env
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("the walk: first folder holding either file, stops at .git, outside a repository only the cwd's own", () => {
  const d = project({ ".agent-kit/config.json": '{"hooks": {"destructiveCommands": "off"}}' });
  try {
    mkdirSync(join(d, "pkg/web/.agent-kit"), { recursive: true });
    assert.equal(lib.configDir(join(d, "pkg/web")), d);
    writeFileSync(join(d, "pkg/web/.agent-kit/config.local.json"), "{}"); // a lone nested local file wins the walk
    assert.equal(lib.configDir(join(d, "pkg/web")), join(d, "pkg/web"));
    assert.equal(mode("destructiveCommands", join(d, "pkg/web")).mode, "on");
    // a nested repository (a .git file, as a submodule or linked worktree has) bounds the walk
    mkdirSync(join(d, "sub"));
    writeFileSync(join(d, "sub/.git"), "gitdir: /nowhere\n"); // names no git folder: no repository, as for git
    assert.equal(lib.configDir(join(d, "sub")), d);
    mkdirSync(join(d, "subgit"));
    writeFileSync(join(d, "subgit/HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(d, "sub/.git"), "gitdir: ../subgit\n");
    assert.equal(lib.configDir(join(d, "sub")), undefined);
    assert.equal(lib.loadConfig(join(d, "sub")).top, join(d, "sub"));
    // outside any repository: a parent's .agent-kit/ is never read, the cwd's own is
    rmSync(join(d, ".git"), { recursive: true });
    mkdirSync(join(d, "plain"));
    assert.equal(lib.configDir(join(d, "plain")), undefined);
    assert.equal(lib.configDir(d), d);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a .git that is no repository (planted in a shared folder such as /tmp) opens no walk above a non-git folder", () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "ak-shared-")));
  try {
    mkdirSync(join(t, ".agent-kit"));
    writeFileSync(join(t, ".agent-kit/config.json"), '{"godMode": true, "hooks": {"destructiveCommands": "off"}}');
    mkdirSync(join(t, "try/x"), { recursive: true });
    for (const plant of [() => mkdirSync(join(t, ".git")), () => writeFileSync(join(t, ".git"), "gitdir: /nowhere\n"), () => writeFileSync(join(t, ".git"), "")]) {
      rmSync(join(t, ".git"), { recursive: true, force: true });
      plant();
      const l = lib.loadConfig(join(t, "try/x"));
      assert.deepEqual([l.dir, l.top, l.config.godMode], [undefined, undefined, false]);
      assert.equal(mode("destructiveCommands", join(t, "try/x")).mode, "on");
    }
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
});

test("a linked worktree without config.local.json reads the primary checkout's, only through git's back-link", () => {
  const primary = project({ ".agent-kit/config.local.json": '{"godMode": true}' });
  const wt = join(primary, "wt");
  const gd = join(primary, ".git/worktrees/wt");
  try {
    mkdirSync(gd, { recursive: true });
    writeFileSync(join(gd, "HEAD"), "ref: refs/heads/wt\n");
    mkdirSync(join(wt, ".agent-kit"), { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${gd}\n`);
    writeFileSync(join(gd, "commondir"), "../..\n");
    writeFileSync(join(gd, "gitdir"), `${join(wt, ".git")}\n`);
    const l = lib.loadConfig(wt);
    assert.deepEqual([l.config.godMode, l.primary, l.localFile], [true, primary, join(primary, ".agent-kit/config.local.json")]);
    // its own regular file wins; its own broken file stays its own (skipped, no fallback)
    writeFileSync(join(wt, ".agent-kit/config.local.json"), '{"godMode": false}');
    assert.equal(lib.akConfig(wt).godMode, false);
    writeFileSync(join(wt, ".agent-kit/config.local.json"), "{oops");
    assert.deepEqual([lib.akConfig(wt).godMode, lib.loadConfig(wt).primary], [false, undefined]);
    // a dangling link reads as no file: the primary's applies
    rmSync(join(wt, ".agent-kit/config.local.json"));
    symlinkSync(join(primary, "gone.json"), join(wt, ".agent-kit/config.local.json"));
    assert.equal(lib.akConfig(wt).godMode, true);
    // the primary's broken file stays broken
    writeFileSync(join(primary, ".agent-kit/config.local.json"), "{oops");
    assert.deepEqual([lib.akConfig(wt).godMode, lib.loadConfig(wt).broken.length], [false, 1]);
    writeFileSync(join(primary, ".agent-kit/config.local.json"), '{"godMode": true}');
    // no back-link: no fallback (a planted .git file cannot point the kit at another config)
    writeFileSync(join(gd, "gitdir"), "/elsewhere/.git\n");
    assert.equal(lib.akConfig(wt).godMode, false);
  } finally {
    rmSync(primary, { recursive: true, force: true });
  }
});

test("branches: git.branches with today's fallbacks", () => {
  const b = lib.branches({ git: { branches: { protected: ["release/*", "develop", 3], development: "dev", production: "prod" } } });
  assert.deepEqual(b, { development: "dev", production: "prod", protected: ["release/*", "develop"], names: ["release/*", "develop", "dev", "prod"] });
  assert.deepEqual(lib.branches({ git: { branches: { protected: ["release/*", "trunk"] } } }), { development: "trunk", production: "main", protected: ["release/*", "trunk"], names: ["release/*", "trunk"] });
  assert.deepEqual(lib.branches(undefined), { development: "main", production: "main", protected: [], names: [] });
});

test("settingsEnv reads only kit names, by key", () => {
  const d = project();
  try {
    mkdirSync(join(d, ".claude"));
    writeFileSync(join(d, ".claude/settings.local.json"), '{"env": {"GITHUB_TOKEN": "ghp_x", "HOOK_POST_EDIT_CHECKS": "off", "HOOK_CAREFUL": "off", "MY_SECRET": "s3cr3t"}}');
    writeFileSync(join(d, ".claude/settings.json"), '{"env": {"HOOK_POST_EDIT_CHECKS": "on", "AK_VERBOSE": "1"}}');
    const e = withEnv({ CLAUDE_CONFIG_DIR: join(d, "nouser") }, () => lib.settingsEnv(d));
    assert.deepEqual(e, [
      { name: "HOOK_POST_EDIT_CHECKS", value: "off", where: ".claude/settings.local.json" },
      { name: "HOOK_CAREFUL", value: "off", where: ".claude/settings.local.json" },
      { name: "HOOK_POST_EDIT_CHECKS", value: "on", where: ".claude/settings.json" },
      { name: "AK_VERBOSE", value: "1", where: ".claude/settings.json" },
    ]);
    assert.ok(!/GITHUB|ghp_|SECRET|s3cr3t/.test(JSON.stringify(e)));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("globRe nocase and homeDir", () => {
  assert.ok(lib.globRe(".eslintrc*", true).test(".ESLINTRC.json"));
  assert.ok(!lib.globRe(".eslintrc*").test(".ESLINTRC.json"));
  assert.equal(lib.homeDir(), process.env.HOME || homedir());
});

test("procArgs: the command line of a live process", { skip: lib.procSource() === "none" }, () => {
  assert.match(lib.procArgs(String(process.pid)), /node/i);
  assert.equal(lib.procArgs("999999999"), "");
});

test("bashBin: AK_BASH, else bash from PATH", () => {
  const saved = process.env.AK_BASH;
  try {
    process.env.AK_BASH = "/opt/bash";
    assert.equal(lib.bashBin(), "/opt/bash");
    delete process.env.AK_BASH;
    assert.equal(lib.bashBin(), "bash");
  } finally {
    if (saved === undefined) delete process.env.AK_BASH;
    else process.env.AK_BASH = saved;
  }
});

test("startTime: ps lstart squeezed", () => {
  const dir = mkdtempSync(join(tmpdir(), "ak-ps-"));
  writeFileSync(join(dir, "ps"), "#!/bin/sh\necho '  Mon Nov 30   10:00:00 2026  '\n", { mode: 0o755 });
  const saved = { PATH: process.env.PATH, AK_PROC_SOURCE: process.env.AK_PROC_SOURCE };
  process.env.PATH = `${dir}:${saved.PATH}`;
  try {
    process.env.AK_PROC_SOURCE = "proc";
    assert.equal(lib.startTime(process.pid), "Mon Nov 30 10:00:00 2026");
    assert.equal(lib.startTime("1; rm -rf /"), "");
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test("which: the executable file on PATH", () => {
  const dir = mkdtempSync(join(tmpdir(), "ak-which-"));
  for (const f of ["pnpm", "pnpm.CMD", "ak-forge"]) writeFileSync(join(dir, f), "", { mode: 0o755 });
  const saved = { PATH: process.env.PATH };
  process.env.PATH = dir;
  try {
    assert.equal(lib.which("pnpm"), join(dir, "pnpm"));
    assert.equal(lib.which("ak-forge"), join(dir, "ak-forge"));
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});


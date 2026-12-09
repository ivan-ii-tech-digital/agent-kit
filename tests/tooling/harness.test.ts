import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { cpus, devNull } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { gitEnv, git, gitPath, gitStub, jobs, kitRoot, listFiles, pool, realGitDir, run, tally, tempDir } from "../../scripts/lib/harness.ts";
import { fakeForge, fixedDate, pathOnly, pathWithout } from "../../scripts/lib/fakes.ts";

const H = join(import.meta.dirname, "../../scripts/lib/harness.ts");

test("jobs follows AK_PARALLEL_JOBS", () => {
  const old = process.env.AK_PARALLEL_JOBS;
  try {
    delete process.env.AK_PARALLEL_JOBS;
    assert.equal(jobs(), Math.floor(cpus().length / 2) || 1);
    process.env.AK_PARALLEL_JOBS = ""; // empty means unset, as bash's ${AK_PARALLEL_JOBS:-…} did
    assert.equal(jobs(), Math.floor(cpus().length / 2) || 1, "empty");
    for (const [v, n] of [["3", 3], ["0", 1], ["x", 1], ["-2", 1]] as const) {
      process.env.AK_PARALLEL_JOBS = v;
      assert.equal(jobs(), n, v);
    }
  } finally {
    if (old === undefined) delete process.env.AK_PARALLEL_JOBS;
    else process.env.AK_PARALLEL_JOBS = old;
  }
});

test("kitRoot finds this repo", () => {
  assert.ok(existsSync(join(kitRoot(), "scripts/lib/harness.ts")));
});

test("tempDir is a realpath and is removed when the process is interrupted", () => {
  const d = tempDir("ak-t");
  assert.equal(d, realpathSync(d));
  const code = `import { tempDir } from ${JSON.stringify(H)};
console.log(tempDir("ak-c")); setInterval(() => {}, 1000);`;
  const r = run("node", ["--input-type=module", "-e", `${code}\nprocess.kill(process.pid, "SIGINT");`]);
  const p = r.out.trim();
  assert.ok(p.length > 0, r.err);
  assert.equal(existsSync(p), false);
});

test("run reports timeout and missing command", () => {
  assert.equal(run("node", ["-e", "setTimeout(()=>{},5000)"], { timeoutMs: 200 }).code, 124);
  assert.equal(run("no-such-cmd-xyz", []).code, 127);
  const r = run("node", ["-e", "process.stdout.write(require('fs').readFileSync(0,'utf8'))"], { input: "hi" });
  assert.deepEqual([r.code, r.out], [0, "hi"]);
});

test("pool caps concurrency and keeps input order", async () => {
  let live = 0, peak = 0;
  const out = await pool([3, 1, 2, 4], 3, async (n) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, (5 - n) * 20));
    live--;
    return String(n);
  });
  assert.deepEqual(out, ["3", "1", "2", "4"]);
  assert.ok(peak <= 3);
});

test("tally counts PASS and FAIL lines", () => {
  assert.deepEqual(tally(["PASS a", "FAIL b", "note", "PASS c", " PASS d"]), { pass: 2, fail: 1 });
});

test("git and listFiles", () => {
  const d = tempDir("ak-git");
  const env = gitEnv();
  assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(env.GIT_AUTHOR_EMAIL, "t@example.invalid");
  assert.equal(env.GIT_CONFIG_GLOBAL, devNull);
  process.env.GIT_CONFIG_GLOBAL = env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  git(d, "init", "-q");
  mkdirSync(join(d, "b")); mkdirSync(join(d, ".tools"));
  writeFileSync(join(d, "b/y.sh"), ""); writeFileSync(join(d, "a.sh"), ""); writeFileSync(join(d, "c.txt"), "");
  assert.deepEqual(listFiles(d, /\.sh$/), ["a.sh", "b/y.sh"]);
  assert.throws(() => git(d, "no-such-subcommand"), /no-such-subcommand/);
  const plain = tempDir("ak-plain");
  mkdirSync(join(plain, ".git")); mkdirSync(join(plain, ".tools"));
  writeFileSync(join(plain, ".git/x.sh"), ""); writeFileSync(join(plain, ".tools/z.sh"), ""); writeFileSync(join(plain, "q.sh"), "");
  assert.deepEqual(listFiles(plain, /\.sh$/), ["q.sh"]);
});

test("pathWithout hides a tool but keeps the rest", () => {
  assert.ok(run("jq", ["--version"]).code === 0, "jq must be installed for this test");
  const d = tempDir("ak-pw");
  const env = { ...process.env, PATH: pathWithout(["jq"], d) };
  assert.equal(run("jq", ["--version"], { env }).code, 127);
  assert.equal(run("git", ["--version"], { env }).code, 0);
});

test("pathWithout and pathOnly drop the host's plugin bin folders", () => {
  const host = join(tempDir("ak-pl"), "plugins", "ak-git", "bin");
  mkdirSync(host, { recursive: true });
  writeFileSync(join(host, "ak-hostonly"), "");
  const saved = process.env.PATH;
  process.env.PATH = `${host}${delimiter}${saved}`;
  try {
    assert.ok(!pathWithout(["jq"], tempDir("ak-pw2")).split(delimiter).some((p) => p.includes("/plugins/")));
    assert.ok(!existsSync(join(pathOnly(["ak-hostonly"], tempDir("ak-po2")), "ak-hostonly")));
  } finally { process.env.PATH = saved; }
});

test("pathOnly exposes just the named tools", () => {
  const d = tempDir("ak-po");
  const env = { ...process.env, PATH: pathOnly(["node"], d) };
  assert.equal(run("node", ["--version"], { env }).code, 0);
  assert.equal(run("git", ["--version"], { env }).code, 127);
});

test("fakeForge replies from files and logs argv", () => {
  const d = tempDir("ak-ff");
  const bin = fakeForge(d, "gh");
  writeFileSync(join(d, "out.pr_view"), '{"n":1}');
  const r = run(bin, ["pr", "view", "--jq", ".n"], { env: process.env });
  assert.deepEqual([r.code, r.out.trim()], [0, "1"]);
  assert.match(readFileSync(join(d, "gh.log"), "utf8"), /pr view --jq \.n/);
  writeFileSync(join(d, "rc.pr_view"), "3"); writeFileSync(join(d, "err.pr_view"), "boom");
  const r2 = run(bin, ["pr", "view"], { env: process.env });
  assert.deepEqual([r2.code, r2.err], [3, "boom"]);
});

test("fixedDate answers one format and defers otherwise", () => {
  const d = tempDir("ak-fd");
  const bin = fixedDate(d, "+%Y", "1999");
  assert.equal(run(bin, ["+%Y"]).out.trim(), "1999");
  assert.match(run(bin, ["+%s"]).out.trim(), /^\d+$/);
});

test("run keeps large output whole", () => {
  const r = run("node", ["-e", "process.stdout.write('x'.repeat(3 * 1024 * 1024))"]);
  assert.deepEqual([r.code, r.out.length], [0, 3 * 1024 * 1024]);
});

test("tempDir registers its process handlers once", () => {
  const code = `import { tempDir } from ${JSON.stringify(H)}; for (let i = 0; i < 20; i++) tempDir("ak-m");`;
  const r = run("node", ["--input-type=module", "-e", code]);
  assert.equal(r.code, 0, r.err);
  assert.ok(!r.err.includes("MaxListenersExceededWarning"), r.err);
});

test("fakeForge glab, default and apiKey modes", () => {
  const d = tempDir("ak-gl");
  const bin = fakeForge(d, "glab", { apiKey: true });
  writeFileSync(join(d, "out.api_projects_1_x"), "A");
  assert.equal(run(bin, ["api", "projects/1/x"]).out, "A");
  assert.equal(run(bin, ["api", "foo?per_page=1"]).out.trim(), "[]");
  assert.equal(run(bin, ["mr", "list"]).out.trim(), "{}");
  assert.equal(readFileSync(join(d, "prompt"), "utf8").trim(), "unset");
  assert.equal(run(bin, ["mr", "note", "-"], { input: "body" }).code, 0);
  assert.equal(readFileSync(join(d, "stdin.mr_note"), "utf8"), "body");
  assert.match(readFileSync(join(d, "glab.log"), "utf8"), /mr list/);
});

test("fakeForge glab with a file prefix", () => {
  const d = tempDir("ak-glp");
  const bin = fakeForge(d, "glab", { prefix: "g" });
  writeFileSync(join(d, "gout.auth_status"), "ok\n"); writeFileSync(join(d, "gerr.auth_status"), "e");
  writeFileSync(join(d, "grc.auth_status"), "4");
  const r = run(bin, ["auth", "status"]);
  assert.deepEqual([r.code, r.out, r.err], [4, "ok\n", "e"]);
  assert.deepEqual(run(bin, ["mr", "list"]), { code: 0, out: "", err: "" });
  assert.equal(existsSync(join(d, "prompt")), false);
});

test("a fake forge reply of 300 KB comes back whole through a pipe", () => {
  const big = "x".repeat(300 * 1024);
  const d = tempDir("ak-ff-big");
  writeFileSync(join(d, "out.pr_view"), big);
  const r = run(fakeForge(d, "gh"), ["pr", "view"], { env: process.env });
  assert.equal(r.out.length, big.length + 1);
  const g = tempDir("ak-ff-big-glab");
  writeFileSync(join(g, "out.mr_view"), big);
  const r2 = run(fakeForge(g, "glab"), ["mr", "view"], { env: process.env });
  assert.equal(r2.out.length, big.length);
});

const put = (root: string, rel: string, body: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), body);
};

test("macOS: a git stub runs the git xcrun names, skipping the /usr/bin/git shim; nothing elsewhere", () => {
  const d = tempDir("ak-hr-git");
  const shimDir = join(d, "usr-bin");
  put(d, "usr-bin/git", "#!/bin/sh\nexit 99\n");
  put(d, "xcode/git", '#!/bin/sh\necho "real $*"\nexit 3\n');
  chmodSync(join(d, "xcode/git"), 0o755);
  const shim = join(shimDir, "git");
  const real = join(d, "xcode/git");
  const o = { platform: "darwin", path: shimDir, shim, find: () => real };
  const f = gitStub(join(d, "stub"), o);
  assert.equal(f, join(d, "stub/git"));
  const g = run(f, ["status", "a b"]);
  assert.equal(g.code, 3);
  assert.equal(g.out, "real status a b\n");
  assert.equal(gitStub(join(d, "s1"), { ...o, platform: "linux" }), "", "only macOS has the shim");
  assert.equal(gitStub(join(d, "s2"), { ...o, path: [join(d, "xcode"), shimDir].join(delimiter) }), "", "another git first on PATH");
  assert.equal(gitStub(join(d, "s3"), { ...o, find: () => "" }), "", "xcrun names no git");
  assert.equal(gitStub(join(d, "s4"), { ...o, find: () => join(d, "missing") }), "", "xcrun names a missing git");
  assert.equal(gitStub(join(d, "s5"), { ...o, find: () => shim }), "", "xcrun names the shim itself");
  for (const s of ["s1", "s2", "s3", "s4", "s5"]) assert.ok(!existsSync(join(d, s, "git")));
});

test("gitPath and gitEnv put realGitDir first only where it holds a git; elsewhere PATH is left as it is", () => {
  const dir = realGitDir();
  const env = gitEnv({ PATH: "/x" });
  if (!dir) {
    assert.equal(gitPath("/x"), "/x");
    assert.equal(env.PATH, "/x");
  } else {
    assert.equal(process.platform, "darwin");
    assert.deepEqual(readdirSync(dir), ["git"], "nothing but git is put ahead of PATH");
    assert.equal(gitPath("/x"), `${dir}${delimiter}/x`);
    assert.equal(env.PATH, `${dir}${delimiter}/x`);
    assert.equal(run(join(dir, "git"), ["--version"]).code, 0);
  }
  assert.equal(realGitDir(), dir, "made once per process");
  assert.ok(!("PATH" in gitEnv({ A: "1" })), "an env without PATH gets none");
});

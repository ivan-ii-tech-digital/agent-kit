// Proves ak-check-all's weakened-tests step (hooks.weakenedTests): the summary line per mode, the findings block
// after the count line, the exit code (only "strict" with a finding changes it), the early exits that still run the step,
// --stop and --files that never run it, and a shallow clone that shows SKIP. Its own temp dir: check-all.test.ts is untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, gitPath, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const BIN = join(kitRoot(), "plugins/ak-quality/bin/ak-check-all");
const tmp = tempDir("ak-check-all-wt");
mkdirSync(join(tmp, "tmp"), { recursive: true });
const HOME = join(tmp, "home");
mkdirSync(HOME, { recursive: true });

type R = { code: number; out: string; err: string };
const runs: R[] = [];
const bin = (cwd: string, args: string[] = [], extra: Record<string, string> = {}): R => {
  const r = run(BIN, args, { cwd, env: { PATH: gitPath(), HOME, TMPDIR: join(tmp, "tmp"), ...extra } });
  runs.push(r);
  return r;
};
const put = (dir: string, files: Record<string, string | null>) => {
  for (const [f, body] of Object.entries(files)) {
    if (body === null) rmSync(join(dir, f), { force: true });
    else {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), body);
    }
  }
};
const R_FILES = {
  ".gitignore": ".agent-kit/\n",
  "tests/test_legacy.py": "def test_total():\n    assert 1\n\n\ndef test_tax():\n    assert 1\n",
  "tests/test_cart.py": "def test_add():\n    assert 1\n",
  "src/cart.ts": "export {};\n",
};
let n = 0;
// repo(config): a Repo-R-like checkout on feat, with a local bare origin whose HEAD names develop (as a clone has it).
function repo(config?: unknown): string {
  const d = join(tmp, `r${n++}`);
  mkdirSync(d, { recursive: true });
  git(d, "init", "-q", "-b", "develop");
  put(d, R_FILES);
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "base");
  git(join(tmp), "init", "-q", "--bare", "-b", "develop", `${d}.origin`);
  git(d, "remote", "add", "origin", `${d}.origin`);
  git(d, "push", "-q", "origin", "develop");
  git(d, "fetch", "-q", "origin");
  git(d, "remote", "set-head", "origin", "develop");
  git(d, "switch", "-q", "-c", "feat");
  if (config !== undefined) put(d, { ".agent-kit/config.json": JSON.stringify(config) });
  return d;
}
const gates = (fail = false) => ({ qualityGates: { ci: [{ name: "toy-pass", run: "echo ok" }, ...(fail ? [{ name: "toy-fail", run: "exit 3" }] : [])] } });
const FOOT_R = '(ak-quality: weakened-tests; hooks.weakenedTests: "strict" to block, "off" to disable)';
const FOOT_S = '(ak-quality: weakened-tests; hooks.weakenedTests: "on" to report only, "off" to disable)';
const C1 = [
  "Weakened tests (ak-quality) since origin/develop — report only:",
  "- deleted test file: tests/test_legacy.py",
  "These tests no longer run. Restore them, or have the agent say why each one goes (a moved test names its new path).",
  "Loosened assertions are not checked here; the semantic review covers them.",
  FOOT_R,
].join("\n");
const lines = (s: string) => s.split("\n");
// minus(a, b): a's lines with b's removed once each
const minus = (a: string, b: string) => {
  const left = lines(b);
  return lines(a).filter((l) => {
    const i = left.indexOf(l);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
};

test("check-all: no findings leaves output, exit and stamp as before", () => {
  const d = repo({ ...gates(true), qualityGates: { ...gates(true).qualityGates, endOfTurn: [{ name: "t", run: "true" }] } });
  put(d, { "src/cart.ts": "export const x = 1;\n" });
  for (const mode of ["on", "strict"]) {
    for (const args of [[], ["--changed"]]) {
      const before = bin(d, args, { HOOK_WEAKENED_TESTS: "off" });
      const now = bin(d, args, { HOOK_WEAKENED_TESTS: mode });
      assert.equal(now.code, before.code);
      assert.deepEqual(minus(now.out, before.out), ["PASS weakened-tests"], `${mode} ${args}`);
      assert.ok(now.out.indexOf("PASS weakened-tests") < now.out.indexOf("check-all: "), "a summary line, before the count line");
    }
    const stop = bin(d, ["--stop"], { HOOK_WEAKENED_TESTS: mode });
    assert.ok(!stop.out.includes("weakened"), stop.out);
    const stamp = bin(d, ["--stamp"]).out.trim();
    assert.ok(!readFileSync(stamp, "utf8").includes("weakened"));
  }
});

test("check-all: report mode prints findings, exit unchanged", () => {
  const d = repo(gates());
  put(d, { "tests/test_legacy.py": null });
  const [a, b] = [bin(d), bin(d)];
  for (const r of [a, b]) {
    assert.equal(r.code, 0);
    assert.ok(lines(r.out).includes("PASS weakened-tests (1 findings, report only)") && !r.out.includes("FAIL weakened-tests"));
    assert.ok(r.out.endsWith(`check-all: 1 passed, 0 failed, 0 skipped\n${C1}\n`), r.out);
  }
  assert.equal(a.out, b.out);
  put(d, { ".agent-kit/config.json": JSON.stringify(gates(true)) });
  const f = bin(d);
  assert.equal(f.code, 1, "the failing gate's exit, unchanged by the finding");
  assert.ok(f.out.endsWith(`${C1}\n`));
});

test("check-all: strict fails on findings", () => {
  for (const cfg of [{ ...gates(), hooks: { weakenedTests: "strict" } }, { ...gates(), godMode: true, hooks: { weakenedTests: "strict" } }]) {
    const d = repo(cfg);
    put(d, { "tests/test_legacy.py": null });
    const r = bin(d);
    assert.equal(r.code, 1);
    assert.ok(lines(r.out).includes("FAIL weakened-tests"));
    assert.ok(r.out.includes("Weakened tests (ak-quality) since origin/develop:\n- deleted test file: tests/test_legacy.py\n"), r.out);
    assert.ok(r.out.endsWith(`${FOOT_S}\n`));
  }
});

test("check-all: the off switch keeps the output as before", () => {
  const d = repo({ ...gates(), hooks: { weakenedTests: "off" } });
  put(d, { "tests/test_legacy.py": null });
  const r = bin(d);
  assert.equal(r.code, 0);
  assert.ok(!r.out.includes("eakened"));
  const e = repo(gates());
  put(e, { "tests/test_legacy.py": null });
  const env = bin(e, [], { HOOK_WEAKENED_TESTS: "off" });
  assert.equal(env.code, 0);
  assert.ok(!env.out.includes("eakened"));
});

test("check-all: the strict switch from the committed config or the env, outside Claude Code", () => {
  const strict = repo({ ...gates(), hooks: { weakenedTests: "strict" } });
  put(strict, { "tests/test_legacy.py": null });
  assert.ok(lines(bin(strict).out).includes("FAIL weakened-tests"));
  const on = bin(strict, [], { HOOK_WEAKENED_TESTS: "on" });
  assert.equal(on.code, 0);
  assert.ok(lines(on.out).includes("PASS weakened-tests (1 findings, report only)"));
  const plain = repo(gates());
  put(plain, { "tests/test_legacy.py": null });
  const r = bin(plain, [], { HOOK_WEAKENED_TESTS: "strict" });
  assert.equal(r.code, 1);
  assert.ok(lines(r.out).includes("FAIL weakened-tests"));
});

test("check-all: a shallow clone shows SKIP, never a silent green", () => {
  const d = repo({ ...gates(), git: { branches: { development: "develop" } } });
  git(d, "add", "-f", ".agent-kit/config.json");
  git(d, "rm", "-q", "tests/test_legacy.py");
  git(d, "commit", "-q", "-m", "drop");
  git(d, "push", "-q", "origin", "feat");
  const c = join(tmp, "shallow");
  git(tmp, "clone", "-q", "--depth", "1", "--branch", "feat", `file://${d}.origin`, c);
  const r = bin(c);
  assert.equal(r.code, 0);
  assert.ok(lines(r.out).includes("SKIP weakened-tests (no merge-base with develop)"), r.out);
  assert.ok(!r.out.includes("deleted test"));
});

test("check-all: no config or no CI gates still runs the step before the early exit; --stop never; --changed with unmatched paths does", () => {
  const a = repo();
  put(a, { "tests/test_legacy.py": null });
  const ra = bin(a);
  assert.equal(ra.code, 0);
  assert.equal(ra.out, `${C1}\nagent-kit: no quality gates configured\n`);
  const b = repo({ qualityGates: { endOfTurn: [{ name: "t", run: "true" }] } });
  put(b, { "tests/test_legacy.py": null });
  const rb = bin(b);
  assert.equal(rb.code, 0);
  assert.equal(rb.out, `${C1}\nagent-kit: no quality gates configured\n`);
  const bs = repo({ hooks: { weakenedTests: "strict" } });
  put(bs, { "tests/test_legacy.py": null });
  assert.equal(bin(bs).code, 1, "strict findings at an early exit exit 1");
  put(b, { "src/cart.ts": "export const y = 1;\n" });
  const rc = bin(b, ["--stop"]);
  assert.ok(!rc.out.includes("eakened"), rc.out);
  assert.ok(!readFileSync(bin(b, ["--stamp"]).out.trim(), "utf8").includes("eakened"));
  const d = repo({ qualityGates: { ci: [{ name: "docs", run: "true", paths: ["docs/**"] }] } });
  put(d, { "tests/test_legacy.py": null });
  const rd = bin(d, ["--changed"]);
  assert.ok(lines(rd.out).includes("SKIP docs (no changed file matches its paths)") && rd.out.endsWith(`${C1}\n`), rd.out);
  const files = join(tmp, "files.txt");
  writeFileSync(files, "tests/test_legacy.py\n");
  assert.ok(!bin(d, ["--changed", "--files", files]).out.includes("eakened"), "--files runs no step");
});

test("check-all: project test-file globs add to the built-ins; an ignored one is named before the summary", () => {
  const d = repo({ ...gates(), qualityGates: { ...gates().qualityGates, testFiles: ["e2e/**/*.ts", "e2e/["] } });
  put(d, { "e2e/login.ts": 'test("logs in", f);\ntest("logs out", f);\n' });
  git(d, "add", "e2e/login.ts");
  git(d, "commit", "-q", "-m", "e2e");
  git(d, "push", "-q", "origin", "feat:develop");
  git(d, "fetch", "-q", "origin");
  put(d, { "e2e/login.ts": 'test("logs in", f);\n' });
  const r = bin(d);
  const notice = 'Weakened tests: ignored test-file glob "e2e/[" (cannot compile); built-in conventions still checked. (ak-quality: weakened-tests; hooks.weakenedTests: "off" to disable)';
  assert.ok(r.out.includes(`${notice}\n=== summary\n`), r.out);
  assert.ok(r.out.includes('- deleted test: e2e/login.ts  "logs out"'), r.out);
});

test("check-all: a config in a package folder below the git top level checks the whole checkout", () => {
  const d = repo();
  put(d, { "pkg/.agent-kit/config.json": JSON.stringify(gates()), "tests/test_legacy.py": "def test_total():\n    assert 1\n" });
  const r = bin(join(d, "pkg"));
  assert.equal(r.code, 0);
  assert.ok(lines(r.out).includes("PASS weakened-tests (1 findings, report only)"), r.out);
  assert.ok(r.out.includes('- deleted test: tests/test_legacy.py  "test_tax"'), r.out);
});

test("check-all: a test file that cannot be read is named, never a bare PASS", () => {
  const d = repo(gates());
  writeFileSync(join(d, "tests/test_cart.py"), Buffer.from([0x64, 0xe9, 0x0a]));
  const r = bin(d);
  assert.equal(r.code, 0);
  assert.ok(lines(r.out).includes("PASS weakened-tests (1 not checked)") && !lines(r.out).includes("PASS weakened-tests"), r.out);
  assert.ok(r.out.includes("- not checked: tests/test_cart.py (cannot be read)\n"), r.out);
});

test("check-all: a replaced test is a note: strict passes, the line names it", () => {
  const d = repo({ ...gates(), hooks: { weakenedTests: "strict" } });
  put(d, { "tests/test_cart.py": "def test_add_one_item():\n    assert 2\n" });
  const r = bin(d);
  assert.equal(r.code, 0, r.out);
  assert.ok(lines(r.out).includes("PASS weakened-tests (1 replaced)"), r.out);
  assert.ok(r.out.includes('- replaced test: tests/test_cart.py  "test_add" (now "test_add_one_item")'), r.out);
  put(d, { "tests/test_legacy.py": null });
  const s = bin(d);
  assert.equal(s.code, 1);
  assert.ok(lines(s.out).includes("FAIL weakened-tests"), s.out);
});

test("check-all: strict fails on a test deleted from a .test.tsx with JSX closing tags", () => {
  const d = repo({ ...gates(), hooks: { weakenedTests: "strict" } });
  const tsx = (more: boolean) => `it("shows", () => {\n  render(<p>Hello</p>);\n});\n${more ? 'it("hides", () => {\n  render(<div><span>x</span></div>);\n});\n' : ""}`;
  put(d, { "src/view.test.tsx": tsx(true) });
  git(d, "add", "src/view.test.tsx");
  git(d, "commit", "-q", "-m", "tsx");
  git(d, "push", "-q", "origin", "feat:develop");
  git(d, "fetch", "-q", "origin");
  put(d, { "src/view.test.tsx": tsx(false) });
  const r = bin(d);
  assert.equal(r.code, 1, r.out);
  assert.ok(lines(r.out).includes("FAIL weakened-tests") && r.out.includes('- deleted test: src/view.test.tsx  "hides"'), r.out);
});

test("check-all: strict fails on a test file this change made unreadable; one unreadable on the base too passes (decision 58)", () => {
  const d = repo({ ...gates(), hooks: { weakenedTests: "strict" } });
  writeFileSync(join(d, "tests/test_cart.py"), "def test_add():\n    assert 1  # \0\n");
  const r = bin(d);
  assert.equal(r.code, 1, r.out);
  assert.ok(lines(r.out).includes("FAIL weakened-tests") && r.out.includes("- not checked: tests/test_cart.py (cannot be read; it could be on the base)"), r.out);
});

test("check-all: no output names the home folder or a URL", () => {
  for (const r of runs) assert.ok(!r.out.includes(HOME) && !r.out.includes(tmp + "/home") && !r.out.includes("://"), r.out);
});

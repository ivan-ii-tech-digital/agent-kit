import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evalArgs, removeTree } from "../evals/run.ts";

const base = [".", "--runs", "3"];
const withJobs = (v: string, f: () => void) => {
  const old = process.env.AK_PARALLEL_JOBS;
  process.env.AK_PARALLEL_JOBS = v;
  try { f(); } finally { old === undefined ? delete process.env.AK_PARALLEL_JOBS : (process.env.AK_PARALLEL_JOBS = old); }
};

test("no concurrency flag: --concurrency AK_PARALLEL_JOBS added", () => {
  withJobs("3", () => assert.deepEqual(evalArgs(base), [...base, "--concurrency", "3"]));
});
test("--keep-temp is left in the arguments for claude plugin eval", () => {
  withJobs("2", () => assert.ok(evalArgs([...base, "--keep-temp"]).includes("--keep-temp")));
});
test("AK_PARALLEL_JOBS=1 gives 1, 20 is capped at 8", () => {
  withJobs("1", () => assert.deepEqual(evalArgs(base).slice(-2), ["--concurrency", "1"]));
  withJobs("20", () => assert.deepEqual(evalArgs(base).slice(-2), ["--concurrency", "8"]));
});
test("a user-given -j / --concurrency form is left untouched", () => {
  withJobs("6", () => {
    for (const f of [["-j", "4"], ["-j4"], ["--concurrency", "4"], ["--concurrency=4"]]) {
      assert.deepEqual(evalArgs([...base, ...f]), [...base, ...f], f.join(" "));
    }
  });
});

const sealedDir = (tmp: string, name: string) => {
  const d = join(tmp, name);
  mkdirSync(join(d, "sealed"), { recursive: true });
  writeFileSync(join(d, "sealed", "f"), "x");
  chmodSync(join(d, "sealed"), 0o200); // write-only, like the eval's
  return d;
};

test("removeTree removes the folder, the write-only sealed dir included, and leaves its neighbours", () => {
  const tmp = mkdtempSync(join(tmpdir(), "eval-run-test."));
  try {
    const mine = sealedDir(tmp, "ak-eval-mine");
    const other = sealedDir(tmp, "claude-eval-other");
    removeTree(mine);
    assert.ok(!existsSync(mine));
    assert.ok(existsSync(other));
  } finally {
    try { chmodSync(join(tmp, "claude-eval-other", "sealed"), 0o700); } catch {}
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("removeTree never follows a symlink inside the tree: the target outside is untouched, the rest is removed", () => {
  const tmp = mkdtempSync(join(tmpdir(), "eval-run-test."));
  try {
    const outside = join(tmp, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "keep.txt"), "x");
    chmodSync(outside, 0o500);
    const mine = sealedDir(tmp, "ak-eval-mine");
    symlinkSync(outside, join(mine, "link"));
    removeTree(mine);
    assert.ok(!existsSync(mine));
    assert.ok(existsSync(join(outside, "keep.txt")));
    assert.equal(statSync(outside).mode & 0o777, 0o500);
  } finally {
    try { chmodSync(join(tmp, "outside"), 0o700); } catch {}
    rmSync(tmp, { recursive: true, force: true });
  }
});

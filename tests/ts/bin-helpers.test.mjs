// Unit tests for the ported bin helpers (gate ts-unit): ak-git's _git-common.ts and ak-spec's _spec-common.ts, each
// held to what its removed bash twin (bin/_git-common.sh, bin/_spec-common.sh) does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as gc from "../../plugins/ak-git/src/bin/_git-common.ts";
import * as sc from "../../plugins/ak-spec/src/bin/_spec-common.ts";

const tmp = (p) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const git = (cwd, ...a) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "init.defaultBranch=main", ...a], { cwd, env, encoding: "utf8" });

test("pathGlobRe: ** spans folders, * and ? do not, regex characters are literal", () => {
  const m = (g, p) => new RegExp(sc.pathGlobRe(g)).test(p);
  assert.equal(sc.pathGlobRe("src/**/*.ts"), String.raw`^src/(.*/)?[^/]*\.ts$`);
  assert.ok(m("src/**/*.ts", "src/a.ts") && m("src/**/*.ts", "src/a/b/c.ts") && !m("src/*.ts", "src/a/b.ts"));
  assert.ok(m("docs/**", "docs/a/b") && m("a?.md", "ab.md") && !m("a?.md", "a/.md"));
  assert.ok(m("f(1)+[x].md", "f(1)+[x].md") && !m("f(1)+[x].md", "f1x.md"));
});

test("changeKey reads a top-level .change.yaml value as the sed pipeline does", () => {
  const d = tmp("ak-chg-");
  try {
    writeFileSync(join(d, ".change.yaml"), "slug: \"my-change\"  # the slug\r\nbranch:feat/x \n  nested: no\nbranch: second\n");
    assert.equal(sc.changeKey(d, "slug"), "my-change");
    assert.equal(sc.changeKey(d, "branch"), "feat/x");
    assert.equal(sc.changeKey(d, "nested"), "");
    assert.equal(sc.changeKey(join(d, "none"), "slug"), "");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("tasks.md readers", () => {
  assert.ok(sc.taskLine("- [ ] T001 do it") && sc.taskLine("  * [x] ~~T12~~ dropped") && !sc.taskLine("- [ ] T1a"));
  assert.ok(sc.fileLine("- Create: `a/b.ts`") && sc.fileLine("* Modify x") && !sc.fileLine("- Created x"));
  assert.equal(sc.filePath("- Modify `./src/a.ts` (the reader)"), "src/a.ts");
  assert.equal(sc.filePath("- Delete: old/file.md, then"), "old/file.md");
  assert.ok(sc.closed("- [ ] ~~T003 x~~ moved to T009") && !sc.closed("- [ ] ~~T003 x~~") && !sc.closed("- [ ] T3 dropped"));
});

test("kitString, devBranch, worktreesRoot and gitDefaults read the effective config", () => {
  const d = tmp("ak-binh-");
  try {
    git(d, "init", "-q");
    mkdirSync(join(d, ".agent-kit"));
    writeFileSync(join(d, ".agent-kit/config.json"), '{"protectedBranches": ["release/*", "develop"], "worktrees": {"root": "wt"}}');
    assert.equal(sc.devBranch(d), "develop"); // no branchStrategy, no origin/HEAD: the first protected name
    assert.equal(sc.worktreesRoot(d), `${d}/wt`);
    writeFileSync(join(d, ".agent-kit/config.local.json"), '{"branchStrategy": {"development": "origin/dev", "production": "prod"}}');
    assert.equal(sc.devBranch(d), "dev");
    assert.equal(sc.kitString(d, "branchStrategy", "production"), "prod");
    assert.deepEqual(gc.gitDefaults(d, d), { def: "dev", up: "origin/dev", prod: "prod", wtRoot: `${d}/wt` });
    writeFileSync(join(d, ".agent-kit/config.local.json"), "[]");
    assert.equal(sc.devBranch(d), "develop"); // a local file that is no object is skipped; config.json still applies
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("isProtected, wtVerdict's first rules and deleteRemoteHead's refusals", () => {
  const d = tmp("ak-wt-");
  try {
    git(d, "init", "-q");
    git(d, "commit", "-q", "--allow-empty", "-m", "init");
    const c = { primary: d, def: "develop", up: "origin/develop", prod: "main", wtRoot: `${d}/wt`, protected: ["hotfix-*"] };
    for (const b of ["develop", "main", "release/1/rc", "hotfix-x"]) assert.ok(gc.isProtected(b, c), b);
    assert.ok(!gc.isProtected("feat/x", c));
    assert.equal(gc.wtVerdict(d, "main", c), "protected\tmain");
    writeFileSync(join(d, "dirty.txt"), "x");
    assert.equal(gc.wtVerdict(d, "feat/x", c), "dirty\t?? dirty.txt");
    assert.deepEqual(gc.wtHolders(d, { ...c, cwds: [[String(process.pid), `${d}/sub`], ["999999999", d], ["1", "/elsewhere"]] }), [String(process.pid)]);
    assert.equal(gc.deleteRemoteHead("a;b", "x", false), "kept remote branch a;b: the name holds shell characters");
    assert.equal(gc.deleteRemoteHead("feat/x", "x", true), "kept remote branch feat/x: the PR comes from a fork");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

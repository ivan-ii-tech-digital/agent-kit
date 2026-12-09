import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GATES, PARTS, SERIAL, failAnnotations, formatSummary, joinParts, runGates, testConcurrency, toolsStep } from "../../scripts/lib/ci-local.ts";
import { kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const CI = join(kitRoot(), "scripts/ci-local.ts");
// NODE_TEST_CONTEXT unset: a suite gate's own `node --test` must not run as a child of this one
const env = (extra: NodeJS.ProcessEnv = {}) => ({ ...process.env, NODE_TEST_CONTEXT: undefined, AK_CI_LOCAL_SKIP_TOOLS: "1", CLAUDECODE: "", AK_CHECK_OUTPUT: "", AK_COMPACT_QUALITY_LOGS: "", AK_VERBOSE: "", CI: "", AK_SKIP_GATES: "", ...extra });
const ci = (args: string[], extra: NodeJS.ProcessEnv = {}) => run("node", [CI, ...args], { env: env(extra), timeoutMs: 300_000 });

test("the gate list and serial group are today's", () => {
  assert.equal(GATES.length, 39); // hook-fixtures-node merged into hook-tests; shellcheck retired; doc-links and config-keys added; audit (the kit audits its own lockfile); private-plugins (the private plugins' suites)
  assert.equal(GATES[0], "syntax");
  assert.equal(GATES.at(-1), "public-export");
  assert.equal(new Set(GATES).size, GATES.length);
  assert.deepEqual(SERIAL, [["manifests", "modules", "smoke-install"]]);
});

// captured from the former bash runner's lib-identical constitution run, and the same with AK_SKIP_GATES=constitution
test("hook-tests runs as three pool units (fixtures, red-on-base, self-test), joined into one summary line", () => {
  assert.deepEqual(PARTS["hook-tests"], ["hook-tests:fixtures", "hook-tests:red-on-base", "hook-tests:self-test"]);
  const r = (gate: string, status: "PASS" | "FAIL", secs: number) => ({ gate, status, secs });
  assert.deepEqual(joinParts([r("skills", "PASS", 1), r("hook-tests:fixtures", "PASS", 9), r("hook-tests:red-on-base", "FAIL", 2), r("hook-tests:self-test", "PASS", 5), r("pins", "FAIL", 0)]),
    [r("skills", "PASS", 1), r("hook-tests", "FAIL", 9), r("pins", "FAIL", 0)]);
  assert.deepEqual(joinParts([r("hook-tests:fixtures", "PASS", 3), r("hook-tests:red-on-base", "PASS", 4), r("hook-tests:self-test", "PASS", 1)]), [r("hook-tests", "PASS", 4)]);
});

test("failAnnotations: one GitHub error annotation per failed gate, none for a pass or a skip", () => {
  assert.equal(
    failAnnotations([{ gate: "a", status: "FAIL", secs: 3 }, { gate: "b", status: "SKIP", secs: 0 }, { gate: "c", status: "PASS", secs: 2 }, { gate: "d", status: "FAIL", secs: 1 }]),
    "::error title=a::FAIL a\n::error title=d::FAIL d\n",
  );
});

test("failAnnotations: GitHub keeps 10 per step, so exactly 10 stay single and past 10 the 10th holds the rest", () => {
  const fails = (n: number) => Array.from({ length: n }, (_, i) => ({ gate: `g${i + 1}`, status: "FAIL" as const, secs: 1 }));
  const single = (n: number) => Array.from({ length: n }, (_, i) => `::error title=g${i + 1}::FAIL g${i + 1}\n`).join("");
  assert.equal(failAnnotations(fails(10)), single(10));
  assert.equal(failAnnotations(fails(12)), `${single(9)}::error title=3 gates::FAIL g10, g11, g12\n`);
  // a name (ak-check-all's come from the user's config) cannot end the workflow command or start another
  assert.equal(failAnnotations([{ gate: "a:b,c%\n::x", status: "FAIL", secs: 1 }]), "::error title=a%3Ab%2Cc%25%0A%3A%3Ax::FAIL a:b,c%25%0A::x\n");
});

test("formatSummary equals the bash summary byte for byte", () => {
  const r = [{ gate: "lib-identical", status: "PASS" as const, secs: 1 }, { gate: "constitution", status: "PASS" as const, secs: 1 }];
  assert.equal(formatSummary(r, ""), "=== summary\nPASS lib-identical (1 s)\nPASS constitution (1 s)\nci-local: 2 passed, 0 failed\n");
  assert.equal(
    formatSummary([{ gate: "lib-identical", status: "PASS", secs: 0 }, { gate: "constitution", status: "SKIP", secs: 0 }], "constitution"),
    "=== summary\nSKIP constitution (AK_SKIP_GATES)\nPASS lib-identical (0 s)\nci-local: 1 passed, 0 failed, skipped: constitution\n",
  );
  assert.equal(
    formatSummary([{ gate: "a", status: "FAIL", secs: 3 }, { gate: "b", status: "SKIP", secs: 0 }, { gate: "c", status: "PASS", secs: 2 }], "b"),
    "=== summary\nSKIP b (AK_SKIP_GATES)\nFAIL a (3 s)\nPASS c (2 s)\nci-local: 1 passed, 1 failed, skipped: b\n",
  );
});

test("an unknown gate fails the run and names the known ones", () => {
  const r = ci(["nope"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /^=== nope\nunknown gate 'nope' \(known: syntax /m);
  assert.match(r.out, /^FAIL nope \(\d+ s\)$/m);
});

test("a gate that never finishes gets a log line and FAIL", async () => {
  const lines: string[] = [];
  const res = await runGates(["a", "b"], async (g) => { if (g === "b") throw new Error("gone"); return { rc: 0, log: "ok\n" }; }, 2, (s) => lines.push(s));
  assert.deepEqual(lines, ["=== a\nok\n", "=== b\nci-local: gate b did not finish\n"]);
  assert.deepEqual(res.map((x) => x.status), ["PASS", "FAIL"]);
});

test("gates print in gate order and SERIAL gates never overlap", async () => {
  const lines: string[] = [];
  let live = 0, overlap = false;
  const names = ["manifests", "x", "modules", "y"];
  await runGates(names, async (g) => {
    const serial = SERIAL[0]!.includes(g);
    if (serial) { if (live++) overlap = true; }
    await new Promise((r) => setTimeout(r, g === "x" ? 40 : g === "manifests" ? 20 : 1));
    if (serial) live--;
    return { rc: 0, log: `${g}\n` };
  }, 4, (s) => lines.push(s));
  assert.equal(overlap, false);
  assert.deepEqual(lines.map((l) => l.split("\n")[0]), names.map((n) => `=== ${n}`));
});

test("CI=1 reports each gate end on stderr; the serial run prints what the parallel run prints", () => {
  const a = ci(["lib-identical", "constitution"], { CI: "1", AK_PARALLEL_JOBS: "1" });
  assert.equal(a.code, 0);
  assert.match(a.err, /^ci-local: lib-identical ended \(rc 0\) after \d+ s$/m);
  assert.match(a.err, /^ci-local: constitution ended \(rc 0\) after \d+ s$/m);
  const strip = (s: string) => s.replace(/\(\d+ s\)/g, "(N s)");
  const b = ci(["lib-identical", "constitution"], { AK_PARALLEL_JOBS: "4" });
  assert.equal(strip(a.out), strip(b.out));
  assert.match(a.out, /=== summary\nPASS lib-identical \(\d+ s\)\nPASS constitution \(\d+ s\)\nci-local: 2 passed, 0 failed\n$/);
});

test("AK_SKIP_GATES drops a gate and names it", () => {
  const r = ci(["lib-identical", "constitution"], { AK_SKIP_GATES: "constitution" });
  assert.match(r.out, /=== summary\nSKIP constitution \(AK_SKIP_GATES\)\nPASS lib-identical \(\d+ s\)\nci-local: 1 passed, 0 failed, skipped: constitution\n$/);
  assert.doesNotMatch(r.out, /=== constitution/);
});

test("constitution in a tree without docs/constitution.md prints its skip line and passes", () => {
  const root = tempDir("ak-ci-local-test");
  mkdirSync(join(root, "docs"));
  const r = ci(["--root", root, "constitution"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^constitution: skipped, no docs\/constitution.md in this tree$/m);
  assert.match(r.out, /^PASS constitution /m);
});

test("constitution fails on a Version that differs from the newest history entry", () => {
  const root = tempDir("ak-ci-local-test");
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/constitution.md"), "**Version**: 2.0.0 | x\n\n## Version History\n\n- 1.9.0 (2026) — x\n");
  const r = ci(["--root", root, "constitution"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL constitution: Version '2.0.0' != newest history entry '1.9.0'/);
});

test("a --root that does not exist exits 64 with one line", () => {
  const r = ci(["--root", "/nonexistent/ak-x", "constitution"]);
  assert.equal(r.code, 64);
  assert.equal(r.out, "ci-local: no such dir: /nonexistent/ak-x\n");
});

test("AK_CI_LOCAL_SKIP_TOOLS=1 skips the tools download; without it node runs scripts/tools.ts", () => {
  const calls: string[][] = [];
  const fake = (cmd: string, args: string[]) => { calls.push([cmd, ...args]); return 0; };
  toolsStep("/k/scripts/tools.ts", { AK_CI_LOCAL_SKIP_TOOLS: "1" }, fake);
  assert.deepEqual(calls, []);
  toolsStep("/k/scripts/tools.ts", {}, fake);
  assert.deepEqual(calls, [[process.execPath, "/k/scripts/tools.ts"]]);
});

test("the entry files refuse a Node older than 24 before they load anything", () => {
  for (const f of ["scripts/ci-local.ts", "scripts/tools.ts", "scripts/run-hook-fixtures.ts"]) {
    const src = readFileSync(join(kitRoot(), f), "utf8");
    assert.doesNotMatch(src, /^import /m, `${f}: a static import loads before the version check`);
    const check = src.indexOf("if (major < 24)");
    assert.ok(check > 0 && check < src.indexOf("await import("), `${f}: the check comes before the first import`);
    assert.match(src, /agent-kit needs Node\.js >= 24 \(found v\$\{process\.versions\.node\}\)/);
  }
});

test("a suite gate whose tests/<area> holds no .test.ts file fails and says so", () => {
  const root = tempDir("ak-ci-local-test");
  mkdirSync(join(root, "tests/doctor"), { recursive: true });
  writeFileSync(join(root, "tests/doctor/_doctor.ts"), "export const x = 1;\n");
  const r = ci(["--root", root, "doctor"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /no \.test\.ts file in tests\/doctor/);
  assert.match(r.out, /^FAIL doctor /m);
});

// A probe test file: marks its start, waits until every .test.ts file of its dir has started or waitMs has passed,
// then logs `<name> <start ms> <end ms>`. No wall-clock race: when the files run at once, each one ends only after
// the others started, however slow a loaded machine starts them; run one at a time, each ends before the next starts.
const probe = (dir: string, name: string, waitMs: number) => writeFileSync(join(dir, name), `import { test } from "node:test";
import { appendFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
test("probe", async () => {
  const t0 = Date.now(), dir = import.meta.dirname, count = (ext) => readdirSync(dir).filter((f) => f.endsWith(ext)).length;
  writeFileSync(join(dir, "${name}.started"), "");
  while (count(".started") < count(".test.ts") && Date.now() - t0 < ${waitMs}) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 20)); // a sibling's start ms is never this file's end ms
  appendFileSync(join(dir, "probe.log"), "${name} " + t0 + " " + Date.now() + "\\n");
});
`);
/** waitMs: how long a probe waits for its siblings; long where they must overlap (only a broken run pays it). */
const probeRoot = (areas: Record<string, string[]>, waitMs = 1000) => {
  const root = tempDir("ak-ci-local-test");
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  for (const [a, files] of Object.entries(areas)) { mkdirSync(join(root, "tests", a), { recursive: true }); for (const f of files) probe(join(root, "tests", a), f, waitMs); }
  return root;
};
/** The probe files that ran in tests/<area>, sorted, and whether any two of them ran at the same time. */
const probeLog = (root: string, area: string) => {
  const f = join(root, "tests", area, "probe.log");
  const rows = existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => l.split(" ")) : [];
  const iv = rows.map(([, s, e]) => [Number(s), Number(e)] as const).sort((x, y) => x[0] - y[0]);
  return { files: rows.map(([n]) => n!).sort(), overlap: iv.some((x, i) => i > 0 && x[0] < iv[i - 1]![1]) };
};

test("testConcurrency: one gate runs jobs() test files at once, more gates run one each", () => {
  const was = process.env.AK_PARALLEL_JOBS;
  try {
    process.env.AK_PARALLEL_JOBS = "3";
    assert.equal(testConcurrency(1), 3);
    assert.equal(testConcurrency(2), 1);
    assert.equal(testConcurrency(36), 1);
  } finally { if (was === undefined) delete process.env.AK_PARALLEL_JOBS; else process.env.AK_PARALLEL_JOBS = was; }
});

test("a suite gate runs its files AK_PARALLEL_JOBS at a time alone, one at a time beside another gate", () => {
  const one = probeRoot({ doctor: ["a.test.ts", "b.test.ts"] }, 60_000);
  let r = ci(["--root", one, "doctor"], { AK_PARALLEL_JOBS: "2" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(probeLog(one, "doctor"), { files: ["a.test.ts", "b.test.ts"], overlap: true });

  const serial = probeRoot({ doctor: ["a.test.ts", "b.test.ts"] });
  r = ci(["--root", serial, "doctor"], { AK_PARALLEL_JOBS: "1" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(probeLog(serial, "doctor"), { files: ["a.test.ts", "b.test.ts"], overlap: false });

  const two = probeRoot({ doctor: ["a.test.ts", "b.test.ts"], "check-all": ["a.test.ts", "b.test.ts"] });
  r = ci(["--root", two, "doctor", "check-all"], { AK_PARALLEL_JOBS: "2" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(probeLog(two, "doctor"), { files: ["a.test.ts", "b.test.ts"], overlap: false });
  assert.deepEqual(probeLog(two, "check-all"), { files: ["a.test.ts", "b.test.ts"], overlap: false });
});

test("every tests/forge test file runs in exactly one of forge and forge-gitlab", () => {
  const root = probeRoot({ forge: ["forge.test.ts", "gitlab.test.ts", "extra.test.ts"] });
  let r = ci(["--root", root, "forge"], { AK_PARALLEL_JOBS: "1" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(probeLog(root, "forge").files, ["extra.test.ts", "forge.test.ts"]);
  r = ci(["--root", root, "forge-gitlab"], { AK_PARALLEL_JOBS: "1" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(probeLog(root, "forge").files, ["extra.test.ts", "forge.test.ts", "gitlab.test.ts"]);
});

// the public tree has no .agent-kit/
test("each gate's paths in the kit config cover the files that gate reads (ak-check-all --changed runs it)", { skip: !existsSync(join(kitRoot(), ".agent-kit/config.json")) }, () => {
  const ci: { name: string }[] = JSON.parse(readFileSync(join(kitRoot(), ".agent-kit/config.json"), "utf8")).qualityGates.ci;
  const cases: [string, string][] = [
    ["plugins/ak-x/src/bin/ak-new.ts", "lib-identical"], // every src/bin/<name>.ts needs its bin/<name> launcher
    ["INSTALL.md", "standalone-skills"], // its standalone table
    ["plugins/ak-x/references/r.md", "standalone-skills"], // a skill's copy stays identical to it
    ["plugins/ak-x/bin/ak-new", "standalone-skills"], // a kit bin a standalone skill names must be guarded
    ["tests/x/x.test.ts", "skills"], // every executable has a test naming it
    ["scripts/lib/changelog.ts", "constitution"], // the version checker's self-test runs on it
    ["package-lock.json", "audit"], // a dependency change is audited
  ];
  for (const [i, [file, gate]] of cases.entries()) {
    const row = ci.find((g) => g.name === gate);
    assert.ok(row, gate);
    const dir = join(tempDir("ak-gate-paths"), String(i));
    mkdirSync(join(dir, ".agent-kit"), { recursive: true });
    writeFileSync(join(dir, ".agent-kit/config.json"), JSON.stringify({ qualityGates: { ci: [{ ...row, run: "true" }] } }));
    writeFileSync(join(dir, "files"), `${file}\n`);
    const r = run(process.execPath, [join(kitRoot(), "plugins/ak-quality/bin/ak-check-all"), "--changed", "--files", join(dir, "files")], { cwd: dir, env: { ...process.env, CLAUDECODE: "" } });
    assert.doesNotMatch(r.out + r.err, /SKIP /, `${file} must run ${gate}:\n${r.out}${r.err}`);
  }
});

// Proves ak-check-citations (ak-team) on a toy repository: a findings file whose citations hold passes; each planted
// problem (missing path, line past the end, snippet not in the file, no path:line, no Evidence) is one FAIL line and
// exit 1; findings outside `## Findings`, `## ` lines inside a code fence (nested fences too) and a file without
// findings are not checked; an unclosed fence and `### Finding` without `## Findings` fail; paths with [ ] ( ) count and
// a link, parenthesis or bold around a cite is dropped; double-backtick Evidence is read whole; `--list` prints one row
// per finding with its anchor; `--dups` pairs containing snippets on one path; `--relocate` re-points moved and renamed
// citations, names gone and ambiguous ones and the cited paths changed since `Investigated at`. Also /tech.audit's follow-through bins:
// ak-evidence-status (present across lines and files / gone with the removing commit) and ak-audit-dir (folder,
// previous fix queue, a non-Latin topic's own slug).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fixedDate } from "../../scripts/lib/fakes.ts";
import { git, gitEnv, kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";

const KIT = kitRoot();
const BIN = join(KIT, "plugins/ak-team/bin/ak-check-citations");
const EVS = join(KIT, "plugins/ak-team/bin/ak-evidence-status");
const AD = join(KIT, "plugins/ak-team/bin/ak-audit-dir");
const tmp = tempDir("ak-citations");
const repo = join(tmp, "repo");
const w = (p: string, body: string): void => { mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, body); };

// the last run: stdout and stderr together, as bash's 2>&1
let out = "", rc = 0;
function cc(...args: string[]): void {
  const r = run(BIN, ["--root", repo, ...args]);
  out = r.out + r.err;
  rc = r.code;
}
const has = (s: string): void => assert.ok(out.includes(s), `missing ${JSON.stringify(s)} in:\n${out}`);
const lineOf = (s: string): void => assert.ok(out.split("\n").includes(s), `no line ${JSON.stringify(s)} in:\n${out}`);
const rows = (s: string): string[] => s.replace(/\n+$/, "").split("\n");

w(join(repo, "src/cart.js"), "export function total(items) {\n  return items.reduce((s, i) =>   s + i.price, 0);\n}\n");
w(join(repo, "Makefile"), "a\nb\n");

const good = join(tmp, "good.md");
w(good, `# Quality Findings

## Findings

### Finding 1: Total ignores quantity {#finding-architect-quality-1}

- **Location**: \`src/cart.js:2\`
- **Current State**: the reducer adds one price per line
- **Evidence**: \`return items.reduce((s, i) => s + i.price, 0);\`
- **Severity**: high

### Finding 2: Two places

- **Location**: \`src/cart.js:1-3\`, \`Makefile:2\`
- **Evidence**: \`b\`

## Needs Validation

### Finding 9: not a finding
- **Location**: nowhere

## Summary

2 findings.
`);
test("citations that hold pass (exit 0)", () => { cc(good); assert.equal(rc, 0, out); });
test("summary counts the two findings", () => has("2 finding(s), 0 broken"));

const bad = join(tmp, "bad.md");
w(bad, `## Findings

### Finding 1: Missing file
- **Location**: \`src/gone.js:4\`
- **Evidence**: \`x\`

### Finding 2: Past the end
- **Location**: \`src/cart.js:2-9\`
- **Evidence**: \`export function total\`

### Finding 3: Invented snippet
- **Location**: \`src/cart.js:2\`
- **Evidence**: \`return items.map(i => i.price)\`

### Finding 4: No line
- **Location**: src/cart.js, the reducer

### Finding 5: No evidence
- **Location**: \`src/cart.js:1\`

### Finding 6: Outside the repo
- **Location**: \`../etc/passwd:1\`
- **Evidence**: \`root\`

## Summary
`);
test("planted problems exit 1", () => { cc(bad); assert.equal(rc, 1, out); });
test("missing path", () => has("Finding 1: Missing file: src/gone.js does not exist"));
test("line past the end", () => has("src/cart.js:2-9 is outside the file (3 lines)"));
test("snippet not found", () => has("Finding 3: Invented snippet: Evidence snippet not found"));
test("no path:line", () => has("Finding 4: No line: no path:line in Location"));
test("no evidence", () => has("Finding 5: No evidence: no Evidence snippet"));
test("path outside the repository", () => has("is not a path inside the repository"));
test("six broken, each with its file:line", () => has("6 finding(s), 6 broken"));
test("FAIL lines name the findings file line", () => has(`FAIL ${bad}:3 Finding 1`));

w(join(repo, "pages/jobs/[id].vue"), "const id = useRoute().params.id\n");
w(join(repo, "app/(g)/p.ts"), "export default function P() {}\n");
const routes = join(tmp, "routes.md");
w(routes, `## Findings

### Finding 1: Dynamic route
- **Location**: \`pages/jobs/[id].vue:1\`
- **Evidence**: \`const id = useRoute().params.id\`

### Finding 2: Route group
- **Location**: \`app/(g)/p.ts:1\`
- **Evidence**: \`export default function P() {}\`
`);
test("paths with [ ] ( ) pass (exit 0)", () => { cc(routes); assert.equal(rc, 0, out); });
test("both route findings counted", () => has("2 finding(s), 0 broken"));

const fence = join(tmp, "fence.md");
w(fence, `## Findings

### Finding 1: Setup block
- **Location**: \`Makefile:1\`
- **Current State**:

\`\`\`
## setup
a
\`\`\`

- **Evidence**: \`a\`

### Finding 2: Cites a missing file
- **Location**: \`nope.sh:9\`
- **Evidence**: \`x\`
`);
test("a ## line inside a fence is not a heading (exit 1)", () => { cc(fence); assert.equal(rc, 1, out); });
test("only Finding 2 fails", () => assert.equal(out.split("\n").filter((l) => l.startsWith("FAIL")).length, 1, out));
test("the FAIL names Finding 2", () => has("Finding 2: Cites a missing file: nope.sh does not exist"));
test("both fenced findings counted", () => has("2 finding(s), 1 broken"));

const nested = join(tmp, "nested.md");
w(nested, `## Findings

### Finding 1: Nested fence
- **Location**: \`Makefile:1\`
- **Current State**:

\`\`\`\`markdown
\`\`\`
## not a heading
\`\`\`
\`\`\`\`

- **Evidence**: \`a\`

### Finding 2: After the nested fence
- **Location**: \`src/nope.js:9\`
- **Evidence**: \`x\`
- **Severity**: critical
`);
test("a 3-backtick line does not close a 4-backtick fence: the FAIL names Finding 2", () => {
  cc(nested);
  has("Finding 2: After the nested fence: src/nope.js does not exist");
});
test("--list keeps the finding after a nested fence", () => {
  cc("--list", nested);
  assert.equal(out.split("\n").filter((l) => l.startsWith(nested)).length, 2, out);
});

const unclosed = join(tmp, "unclosed.md");
w(unclosed, "## Findings\n\n### Finding 1: Open\n- **Location**: `Makefile:1`\n- **Evidence**: `a`\n\n```\nstray\n");
test("an unclosed fence fails (exit 1)", () => { cc(unclosed); assert.equal(rc, 1, out); });
test("the FAIL names the fence line", () => has(`FAIL ${unclosed}:7: unclosed code fence`));
test("--list exits 1 on an unclosed fence", () => { cc("--list", unclosed); assert.equal(rc, 1, out); });

const nosec = join(tmp, "nosec.md");
w(nosec, "## Key Findings\n\n### Finding 1: Lost\n- **Location**: `src/nope.js:9`\n- **Evidence**: `x`\n");
test("### Finding without a ## Findings section fails (exit 1)", () => { cc(nosec); assert.equal(rc, 1, out); });
test("the FAIL says the section is missing", () => has("no ## Findings section"));

const wrapped = join(tmp, "wrapped.md");
w(wrapped, `## Findings

### Finding 1: Link
- **Location**: [src/cart.js:2](../src/cart.js#L2)
- **Evidence**: \`return items.reduce\`

### Finding 2: Parenthesis
- **Location**: the handler (src/cart.js:2)
- **Evidence**: \`return items.reduce\`

### Finding 3: Bold
- **Location**: **src/cart.js:2**
- **Evidence**: \`return items.reduce\`
`);
test("cites in a link, parentheses or bold pass", () => { cc(wrapped); has("3 finding(s), 0 broken"); });

w(join(repo, "src/url.js"), "const url = `/api/${id}`;\n");
const ticks = join(tmp, "ticks.md");
w(ticks, "## Findings\n\n### Finding 1: Url\n- **Location**: `src/url.js:1`\n- **Evidence**: ``const url = `/api/${id}`;``\n");
test("double-backtick Evidence passes", () => { cc(ticks); has("1 finding(s), 0 broken"); });
test("double-backtick Evidence is the whole line", () => { cc("--list", ticks); has("\tconst url = `/api/${id}`;\t"); });

const dupa = join(tmp, "dupa.md"), dupb = join(tmp, "dupb.md");
w(dupa, "## Findings\n\n### Finding 1: A\n- **Location**: `src/cart.js:2`\n- **Evidence**: `S + i.price`\n");
w(dupb, "## Findings\n\n### Finding 4: B\n- **Location**: `src/cart.js:1-3`, `Makefile:2`\n- **Evidence**: `return items.reduce((s, i) => s + i.price, 0);`\n\n### Finding 5: C\n- **Location**: `Makefile:2`\n- **Evidence**: `b`\n");
test("--dups pairs containing snippets on one path", () => {
  cc("--dups", dupa, dupb);
  assert.equal(out.replace(/\n+$/, ""), `${dupa}\t3\t${dupb}\t3`);
});

test("--list exits 0", () => { cc("--list", good); assert.equal(rc, 0, out); });
test("--list prints one row per finding", () => { cc("--list", good); assert.equal(rows(out).length, 2, out); });
test("--list row has file, line, title, Location, Severity, Evidence, anchor", () => {
  cc("--list", good);
  lineOf(`${good}\t5\tFinding 1: Total ignores quantity\t\`src/cart.js:2\`\thigh\treturn items.reduce((s, i) => s + i.price, 0);\tfinding-architect-quality-1`);
});
test("--list row without an anchor ends with an empty column", () => {
  cc("--list", good);
  lineOf(`${good}\t12\tFinding 2: Two places\t\`src/cart.js:1-3\`, \`Makefile:2\`\t\tb\t`);
});
test("--list leaves out Needs Validation", () => { cc("--list", good); assert.ok(!out.includes("Finding 9"), out); });

const research = join(tmp, "research.md");
w(research, "# Research\n\n## Summary\n\nnothing cited\n");
test("a file without findings passes", () => { cc(research); assert.equal(rc, 0, out); });

test("no file is a usage error (exit 2)", () => { cc(); assert.equal(rc, 2, out); });

// --relocate on a git repository: findings written at commit 1, the code changed at commit 2 (lines shifted, a file
// renamed, a line removed, a cited file deleted whose snippet now lives in two files, a cited file edited elsewhere).
const rl = join(tmp, "reloc");
mkdirSync(rl, { recursive: true });
git(rl, "init", "-q");
w(join(rl, "src/a.js"), "const shifted = 1;\nconst removed = 2;\n");
w(join(rl, "src/old.js"), "export const renamed = true;\n");
w(join(rl, "src/gone.js"), "return null;\n");
w(join(rl, "src/b.js"), "const stays = 3;\nlet x;\n");
git(rl, "add", "-A");
git(rl, "commit", "-qm", "one");
const at = git(rl, "rev-parse", "HEAD");
w(join(rl, "src/a.js"), "// header\n// more\nconst shifted = 1;\n");
git(rl, "mv", "src/old.js", "src/new.js");
git(rl, "rm", "-q", "src/gone.js");
w(join(rl, "src/c.js"), "return null;\n");
w(join(rl, "src/d.js"), "return null;\n");
w(join(rl, "src/b.js"), "const stays = 3;\nlet y;\n");
w(join(rl, "docs/earlier.md"), "## Findings\n\n### Finding 1: Quoted\n- **Evidence**: `export const renamed = true;`\n"); // not a place
git(rl, "add", "-A");
git(rl, "commit", "-qm", "two");
const tech = join(tmp, "tech");
const ov = join(tech, "00-overview.md"), area = join(tech, "area.md");
w(ov, `# Technical Investigation: x\n\n> **Date**: 1\n> **Investigated at**: ${at}\n\n## Findings Summary\n\n| # | Finding |\n`);
const areaText = `## Findings

### Finding 1: Shifted
- **Location**: \`src/a.js:1\`
- **Evidence**: \`const shifted = 1;\`

### Finding 2: Renamed
- **Location**: \`src/old.js:1\`, \`src/b.js:2\`
- **Evidence**: \`export const renamed = true;\`

### Finding 3: Removed
- **Location**: \`src/a.js:2\`
- **Evidence**: \`const removed = 2;\`

### Finding 4: Two places now
- **Location**: \`src/gone.js:1\`
- **Evidence**: \`return null;\`

### Finding 5: Holds
- **Location**: \`src/b.js:1\`
- **Evidence**: \`const stays = 3;\`
`;
w(area, areaText);
const rel = (): void => { const r = run(BIN, ["--root", rl, "--relocate", ov, area], { env: gitEnv() }); out = r.out + r.err; rc = r.code; };
test("--relocate exits 1 when a finding is gone or ambiguous", () => { rel(); assert.equal(rc, 1, out); });
test("--relocate: shifted lines move", () => lineOf(`moved ${area}:3 Finding 1: Shifted: src/a.js:1 -> src/a.js:3`));
test("--relocate: a renamed file moves", () => lineOf(`moved ${area}:7 Finding 2: Renamed: src/old.js:1 src/b.js:2 -> src/new.js:1`));
test("--relocate: a removed snippet is gone", () => has(`gone ${area}:11 Finding 3: Removed`));
test("--relocate: a snippet at two places is ambiguous", () => has(`ambiguous ${area}:15 Finding 4: Two places now: 2 places`));
test("--relocate: a holding citation is not reported", () => assert.ok(!out.includes("Finding 5"), out));
test("--relocate: a cited path changed since the stamp is named", () => {
  lineOf(`changed since ${at}: src/b.js`);
  lineOf(`changed since ${at}: src/a.js`);
});
test("--relocate rewrites only the moved Locations, keeping a cite that still checks", () => {
  const want = areaText.replace("`src/a.js:1`", "`src/a.js:3`").replace("`src/old.js:1`", "`src/new.js:1`");
  assert.equal(readFileSync(area, "utf8"), want);
});
test("--relocate again moves nothing", () => { rel(); assert.ok(!out.includes("moved "), out); });
test("--relocate with only moved findings exits 0", () => {
  const one = join(tech, "one.md");
  w(one, "## Findings\n\n### Finding 1: S\n- **Location**: `src/a.js:1`\n- **Evidence**: `const shifted = 1;`\n");
  const r = run(BIN, ["--root", rl, "--relocate", one], { env: gitEnv() });
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(readFileSync(one, "utf8").includes("`src/a.js:3`"));
});
test("--relocate outside a git repository exits 2", () => { cc("--relocate", good); assert.equal(rc, 2, out); });

// ak-evidence-status: a committed line with a quote and extra spaces is present, then gone with the removing commit.
const g = join(tmp, "git");
mkdirSync(g, { recursive: true });
git(g, "init", "-q");
w(join(g, "a.js"), "keep\nif (x ===   'a') run();\n");
git(g, "add", "a.js");
git(g, "commit", "-qm", "add a");
w(join(tmp, "rows.tsv"), "a.js\tif (x === 'a') run();\nmissing.js\tnothing\n");
const evs = (tsv: string) => { const r = run(EVS, ["--root", g, tsv], { env: gitEnv() }); out = r.out + r.err; rc = r.code; return r; };
test("evidence-status exits 0", () => { evs(join(tmp, "rows.tsv")); assert.equal(rc, 0, out); });
test("spacing-normalized evidence with a quote is present", () => lineOf("a.js\tpresent"));
test("a missing file is gone", () => lineOf("missing.js\tgone\tcommit not found"));
test("removed evidence is gone with the removing commit", () => {
  w(join(g, "a.js"), "keep\n");
  git(g, "commit", "-qam", "drop the quoted line");
  const sha = git(g, "log", "-n1", "--format=%h");
  evs(join(tmp, "rows.tsv"));
  lineOf(`a.js\tgone\t${sha} "drop the quoted line"`);
});
test("evidence joining a 3-line block is present", () => {
  w(join(g, "f.js"), "if (a[0].b) {\n  return x;\n}\n");
  w(join(g, "b.js"), "only in b\n");
  git(g, "add", "f.js", "b.js");
  git(g, "commit", "-qm", "add f");
  w(join(tmp, "multi.tsv"), "f.js\tif (a[0].b) { return x; }\na.js,b.js\tonly in b\n");
  evs(join(tmp, "multi.tsv"));
  lineOf("f.js\tpresent");
});
test("evidence in the second of several files is present", () => lineOf("a.js,b.js\tpresent"));
test("an empty evidence is a usage error (exit 2)", () => {
  w(join(tmp, "empty.tsv"), "a.js\t \n");
  evs(join(tmp, "empty.tsv"));
  assert.equal(rc, 2, out);
});

// ak-audit-dir: today's folder (with a -N on collision) and the newest earlier fix queue of the same slug (fixture
// dates lie before today: 01_12_2025 is newer than 30_11_2025 although it sorts first as text).
const r = join(tmp, "audit");
const today = "15_06_2030"; // a fixed clock for ak-audit-dir's `date +%d_%m_%Y` (a run across midnight read two days)
const clock = join(tmp, "clock");
fixedDate(clock, "+%d_%m_%Y", today);
const adEnv = { ...process.env, PATH: `${clock}${delimiter}${process.env.PATH ?? ""}` };
const ad = (args: string[]): string => run(AD, args, { env: adEnv }).out;
const queue = (root: string, d: string, sub = "tech-audit"): void => w(join(root, "docs", sub, d, "fix-queue.md"), "");
for (const d of ["30_11_2025-auth-handling", "01_12_2025-auth-handling", "01_12_2025-auth-handling-2", "02_01_2026-other"]) queue(r, d);
queue(r, "15_06_2026-auth-handling", "audit"); // newer, but under the old docs/audit/, which is not read
const o1 = JSON.parse(ad(["--root", r, "Auth & Handling"]));
test("audit-dir creates today's folder", () => assert.ok(statSync(join(r, `docs/tech-audit/${today}-auth-handling`)).isDirectory()));
test("audit-dir dir is absolute", () => assert.equal(o1.dir, `${r}/docs/tech-audit/${today}-auth-handling`));
test("prev: newest by date in the name, then the -N suffix", () => assert.equal(o1.prev, `${r}/docs/tech-audit/01_12_2025-auth-handling-2/fix-queue.md`));
w(join(r, `docs/tech-audit/${today}-auth-handling/fix-queue.md`), "");
const o2 = JSON.parse(ad(["--root", r, "auth", "handling"]));
test("a second run today gets -2", () => assert.equal(o2.dir, `${r}/docs/tech-audit/${today}-auth-handling-2`));
test("a second run today follows the first", () => assert.equal(o2.prev, `${r}/docs/tech-audit/${today}-auth-handling/fix-queue.md`));
const r2 = join(tmp, "old-audit");
queue(r2, "15_06_2026-general-audit", "audit");
const o3 = JSON.parse(ad(["--root", r2]));
test("empty topic is general-audit", () => assert.equal(o3.dir, `${r2}/docs/tech-audit/${today}-general-audit`));
test("a queue under the old docs/audit is not read", () => assert.equal(o3.prev, null));
w(join(r2, `docs/tech-audit/${today}-general-audit/fix-queue.md`), "");
const o4 = JSON.parse(ad(["--root", r2, "аутентификация"]));
test("a topic with no a-z0-9 gets its own topic-<cksum> slug", () => {
  assert.ok(o4.dir.startsWith(`${r2}/docs/tech-audit/${today}-topic-`), o4.dir);
  assert.match(o4.dir.slice(`${r2}/docs/tech-audit/${today}-topic-`.length), /^[0-9]+$/);
});
test("a topic with no a-z0-9 does not follow general-audit", () => assert.equal(o4.prev, null));
test("audit-dir without a root folder exits 2", () => assert.equal(run(AD, ["--root", join(tmp, "none-such")], { env: adEnv }).code, 2));
test("no earlier queue: prev is null", () => assert.equal(JSON.parse(ad(["--root", r, "topic-with-no-history"])).prev, null));
test("runs started at once each get a folder of their own", async () => {
  const r3 = join(tmp, "race");
  mkdirSync(r3, { recursive: true });
  const outs = await Promise.all(Array.from({ length: 8 }, () => new Promise<string>((res) => {
    const p = spawn(AD, ["--root", r3, "race"], { env: adEnv, stdio: ["ignore", "pipe", "ignore"] });
    let s = "";
    p.stdout.on("data", (d) => { s += d; });
    p.on("close", () => res(s));
  })));
  assert.equal(new Set(outs.map((s) => JSON.parse(s).dir)).size, 8);
});

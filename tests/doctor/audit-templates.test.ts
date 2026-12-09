// The ak-git dependency-audit templates as text: triggers, names, pins and installs, step conditions and time limits,
// nothing that loosens the check, the text rules, and each tool's classifier line run by bash over the tool output
// recorded in audit-fixtures/ (advisories fail, below-threshold and clean pass, anything else "did not complete").
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kitRoot, run, tempDir } from "../../scripts/lib/harness.ts";
import { COMMANDS } from "../../plugins/ak-discipline/src/bin/_audit.ts";

const KIT = kitRoot();
const GH = join(KIT, "plugins/ak-git/templates/workflows/dependency-audit.yml");
const FX = join(KIT, "tests/doctor/audit-fixtures");
const URL = "https://github.com/ivan-ii-tech-digital/agent-kit/blob/main/plugins/ak-git/README.md#dependency-audit";
const tmp = tempDir("ak-audit-templates");
const gh = existsSync(GH) ? readFileSync(GH, "utf8") : "";
const ls = gh.split("\n");

/** Steps of the audit job: name and the text up to the next step. */
const steps = gh.split(/\n(?=      - name: )/).slice(1).map((s) => ({ name: /- name: "?(.*?)"?$/m.exec(s)![1], text: s }));
const audits = steps.filter((s) => s.name.startsWith("Audit dependencies: "));
/** The helper every audit step sources (the heredoc of the "Choose the audits" step), unindented. */
const helper = (() => {
  const m = /<<'SH'\n([\s\S]*?)\n\s*SH\n/.exec(gh);
  return m ? m[1].split("\n").map((l) => l.slice(10)).join("\n") + "\n" : "";
})();

test("github: read-only contents, no pull_request_target, no secret, checkout without credentials", () => {
  assert.ok(/^permissions:\n  contents: read\n/m.test(gh), "permissions");
  assert.ok(!/^\s+[\w-]+: write\b/m.test(gh), "a write permission");
  assert.ok(!gh.includes("pull_request_target") && !gh.includes("secrets."), "pull_request_target or a secret");
  assert.ok(/actions\/checkout@[0-9a-f]{40} # v\S+\n(\s+#.*\n)?\s+with:\n(\s+.*\n)*?\s+persist-credentials: false/.test(gh), "persist-credentials");
});
test("github: GitHub-owned actions only, each pinned by sha", () => {
  const uses = ls.filter((l) => /^\s*(- )?uses:/.test(l));
  assert.ok(uses.length >= 4);
  for (const l of uses) assert.match(l, /uses: actions\/[a-z-]+@[0-9a-f]{40} # v\d/);
});

/** Every install line that does not pin an exact version, or a hash where the tool has one. */
export function unpinned(text: string): string[] {
  const bad: string[] = [];
  const t = text.split("\n");
  t.forEach((l, i) => {
    if (/pip install/.test(l) && !/--require-hashes/.test(l)) bad.push(l);
    if (/\b(pipx|go install|cargo install|npm (i|install) -g)\b/.test(l)) bad.push(l);
    if (/\bgo run /.test(l) && !/@v\d+\.\d+\.\d+ /.test(l)) bad.push(l);
    if (/\bnpx\b/.test(l) && !/npx --yes [a-z@/.-]+@\d+\.\d+\.\d+\)?/.test(l)) bad.push(l);
    // a release by version: a /v1.2.3/ folder, or an npm registry tarball named <name>-1.2.3.tgz; its sha256 checked next
    if (/\bcurl -/.test(l) && !(/\/(v|jq-)\d+\.\d+\.\d+\/|\/-\/[a-z0-9.-]+-\d+\.\d+\.\d+\.tgz$/.test(l) && /sha256sum -c/.test(t.slice(i, i + 3).join("\n")))) bad.push(l);
    if (/^\s+[A-Za-z0-9_.-]+==\S+ \\$/.test(l) && !/--hash=sha256:[0-9a-f]{64}/.test(t[i + 1] ?? "")) bad.push(l);
    if (/^\s+[A-Za-z0-9_.-]+(>=|~=|<)\S*/.test(l) && /<<'EOF'/.test(t.slice(Math.max(0, i - 120), i).join("\n"))) bad.push(l);
  });
  return bad;
}
test("github: every tool install pins an exact version (pip-audit, uv, poetry hash-locked; govulncheck; cargo-audit by sha256)", () => {
  assert.deepEqual(unpinned(gh), []);
  assert.match(gh, /pip-audit==2\.10\.1 \\\n\s+--hash=sha256:[0-9a-f]{64}/);
  assert.match(gh, /echo "[0-9a-f]{64}  cargo-audit\.tgz" \| sha256sum -c -/);
});
test("github: a mutated install line fails the sweep", () => {
  assert.notDeepEqual(unpinned(gh.replace("govulncheck@v1.10.0 -format", "govulncheck@latest -format")), []);
  assert.notDeepEqual(unpinned(gh.replace(/echo "[0-9a-f]{64}  pnpm\.tgz" \| sha256sum -c -\n/, "")), []);
  assert.notDeepEqual(unpinned(gh.replace("exe.linux-x64-12.26.0.tgz", "exe.linux-x64-latest.tgz")), []);
  assert.notDeepEqual(unpinned(gh.replace("--require-hashes", "")), []);
});
test("github: pnpm and Yarn come as registry tarballs checked by sha256, never npx", () => {
  assert.ok(!/\bnpx\b/.test(gh), "npx");
  assert.match(gh, /curl -sSfL -o pnpm\.tgz https:\/\/registry\.npmjs\.org\/@pnpm\/exe\.linux-x64\/-\/exe\.linux-x64-12\.26\.0\.tgz\n\s+echo "[0-9a-f]{64}  pnpm\.tgz" \| sha256sum -c -/);
  assert.match(gh, /curl -sSfL -o yarn\.tgz https:\/\/registry\.npmjs\.org\/@yarnpkg\/cli-dist\/-\/cli-dist-4\.19\.0\.tgz\n\s+echo "[0-9a-f]{64}  yarn\.tgz" \| sha256sum -c -/);
});
test("github: the audit runs no project code: pnpm without its pnpmfile, Poetry without the project's plugins", () => {
  const pnpm = audits.find((s) => s.name === `Audit dependencies: ${COMMANDS.pnpm}`)!.text;
  assert.match(pnpm, /\n\s+npm_config_ignore_pnpmfile: "true"\n\s+pnpm_config_ignore_pnpmfile: "true"\n/);
  // pnpm 10 lets a committed pnpm-workspace.yaml (ignorePnpmfile: false) beat both variables; the command line wins
  assert.match(pnpm, /\n\s+timeout 4m "\$\{pnpm\[@\]\}" audit --config\.ignore-pnpmfile=true --audit-level high --json /);
  const poetry = audits.find((s) => s.name === `Audit dependencies: ${COMMANDS.poetry}`)!.text;
  assert.ok(poetry.indexOf("rm -rf .poetry/plugins") > 0 && poetry.indexOf("rm -rf .poetry/plugins") < poetry.indexOf("timeout 4m poetry export"), poetry);
});
test("github: no step hands Yarn a YARN_ variable (Yarn reads each as a setting and stops: 'Unrecognized or legacy configuration settings found')", () => {
  for (const s of steps) assert.ok(!/\bYARN_[A-Z_]+/.test(s.text), s.name);
});
test("github: Yarn with .yarnrc.yml and neither packageManager nor yarnPath runs the pinned Yarn 4", () => {
  const choose = steps.find((s) => s.name === "Choose the audits")!.text;
  assert.match(choose, /elif grep -q '\^yarnPath:' \.yarnrc\.yml; then yarn=yarnpath\n\s+else yarn=pinned\n/);
  assert.match(steps.find((s) => s.name === "Install Yarn 4.19.0")!.text, /steps\.eco\.outputs\.yarn == 'pinned'/);
  assert.match(audits.find((s) => s.name === `Audit dependencies: ${COMMANDS.yarn}`)!.text, /\[ "\$AUDIT_YARN" = pinned \] && yarn=\(node "\$RUNNER_TEMP\/yarn\.js"\)/);
});
test("github: every tool runs between audit_hold and audit_show, so its stderr cannot issue workflow commands", () => {
  for (const s of audits) assert.match(s.text, /\n(\s+)audit_hold\n\1timeout 4m [^\n]*\n\1audit_show "\$out"\n/, s.name);
  const r = run("bash", ["-c", `. "${helperFile}"; audit_hold; printf 'no newline'; echo '::error::from stderr' >&2; printf '{}' > "$F"; audit_show "$F"`],
    { env: { PATH: process.env.PATH, F: join(tmp, "hold.json") } });
  const tok = /^::stop-commands::([0-9a-f]{16})$/m.exec(r.out)?.[1];
  assert.ok(tok && r.out.endsWith(`{}\n::${tok}::\n`), r.out);
});
test("github: triggers are every pull request, the development branch, daily at 06:17 UTC", () => {
  assert.match(gh, /^on:\n  pull_request:\n  push:\n    branches: \["develop"\] # FILL-IN: the development branch\n  schedule:\n    - cron: '17 6 \* \* \*' # daily at 06:17 UTC/m);
});
test("github: names: workflow Dependency Audit, job audit, one step per table command", () => {
  assert.match(gh, /^name: Dependency Audit$/m);
  assert.match(gh, /^jobs:\n  audit:\n    name: audit\n/m);
  const names = audits.map((s) => s.name.slice("Audit dependencies: ".length));
  for (const c of [COMMANDS.npm, COMMANDS.pnpm, COMMANDS.yarn, COMMANDS.uv, COMMANDS.poetry, COMMANDS.go, COMMANDS.cargo]) assert.ok(names.includes(c), c);
  assert.ok(names.includes(`${COMMANDS.requirements} -r requirements*.txt`));
});
test("github: every audit and setup step runs after an earlier failure, guarded by its lockfile", () => {
  const later = steps.slice(steps.findIndex((s) => s.name === "Choose the audits") + 1).filter((s) => s.name !== "Report a setup failure");
  assert.ok(later.length >= 13);
  for (const s of later) assert.match(s.text, /if: \$\{\{ !cancelled\(\) && hashFiles\('/, s.name);
});
test("github: every tool runs under timeout 4m inside the job's 10 minutes", () => {
  assert.match(gh, /^    timeout-minutes: 10 /m);
  for (const s of audits) assert.match(s.text, /\n\s+timeout 4m /, s.name);
  for (const s of audits) for (const l of s.text.split("\n").filter((x) => / (npm|pnpm|yarn|pip-audit|go|cargo-audit"?) .*--json|-format json|-f json/.test(x))) assert.match(l, /timeout 4m/, l);
});
test("github: the scheduled run checks out the development branch", () => {
  assert.match(gh, /ref: \$\{\{ github\.event_name == 'schedule' && env\.AUDIT_BRANCH \|\| '' \}\}/);
  assert.match(gh, /^  AUDIT_BRANCH: "develop" # FILL-IN: the development branch$/m);
});
test("github: nothing loosens the check or prints the environment; bash with pipefail", () => {
  for (const re of [/\|\| true/, /\|\| exit 0/, /continue-on-error/, /allow_failure/, /--ignore/, /audit-level[= ](low|moderate|critical)/, /--severity (low|moderate|critical)/,
    /set -x/, /\bprintenv\b/, /(^|[;&|(]\s*)env(\s*$|\s+[|>])/m]) assert.ok(!re.test(gh), String(re));
  assert.match(gh, /^defaults:\n  run:\n    shell: bash /m);
});
test("github: the summary and the annotation never read the tool's output", () => {
  const fn = /audit_result\(\) \{[\s\S]*?\n\}\n/.exec(helper)?.[0] ?? "";
  assert.ok(fn && !fn.includes("$out") && !/\bcat\b/.test(fn), fn);
  for (const l of gh.split("\n").filter((x) => /GITHUB_STEP_SUMMARY|::error/.test(x))) assert.ok(!/\$out|\bcat\b/.test(l), l);
});
test("github: text: ASCII but the header's dash, no counted advisories, check not gate, one Go phrase", () => {
  ls.forEach((l, i) => { if (i > 0) assert.ok(/^[\x09\x20-\x7e]*$/.test(l), `non-ASCII line ${i + 1}: ${l}`); });
  assert.ok(!/\d+ advisor/.test(gh) && !/\bgate\b/i.test(gh));
  assert.ok(gh.includes(`AUDIT_GUIDE: ${URL}\n`));
  assert.ok(!/reachable from (your|the) code(?! )|reachable code/.test(gh.replace(/reachable from this code/g, "")));
});

// --- the classifier lines over the recorded tool output, through the helper the steps run ---
const classify = (text: string, eco: string): string => {
  const l = text.split("\n").filter((x) => x.includes(`# classify: ${eco}`));
  assert.ok(l.length >= 1, `no classify line for ${eco}`);
  return l[0].trim();
};
const helperFile = join(tmp, "audit.sh");
writeFileSync(helperFile, helper);
/** One audit step's end: the classifier on <fixture> with exit code rc, then audit_result. */
function verdictOf(eco: string, fixture: string, rc: number, extra: Record<string, string> = {}) {
  const rt = join(tmp, `rt-${eco}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(rt);
  const summary = join(rt, "summary");
  writeFileSync(summary, "");
  const script = `. "${helperFile}"\nout="$FIXTURE"\n${classify(gh, eco)}\naudit_result ${eco} "the command" "$RC" "$verdict"\n`;
  const r = run("bash", ["-eo", "pipefail", "-c", script], { env: { PATH: process.env.PATH, RUNNER_TEMP: rt, GITHUB_STEP_SUMMARY: summary,
    GITHUB_EVENT_NAME: "pull_request", AUDIT_BRANCH: "develop", AUDIT_GUIDE: URL, FIXTURE: fixture, RC: String(rc), ...extra } });
  const kind = r.code === 0 ? "pass" : r.out.includes("Dependency audit failed: ") ? "failed" : r.out.includes("Dependency audit did not complete: ") ? "dnc" : `?${r.code} ${r.err}`;
  return { kind, out: r.out, summary: readFileSync(summary, "utf8") };
}
const fx = (tool: string, c: string) => join(FX, tool, `${c}.json`);
const rcOf = (tool: string, c: string) => Number(readFileSync(join(FX, tool, `${c}.exit`), "utf8").trim());
const empty = join(tmp, "empty.json");
writeFileSync(empty, "");
const cases: [string, string, string, string][] = [
  ["npm", "npm", "advisories", "failed"], ["npm", "npm", "moderate-only", "pass"], ["npm", "npm", "clean", "pass"], ["npm", "npm", "error", "dnc"],
  ["pnpm", "pnpm", "advisories", "failed"], ["pnpm", "pnpm", "moderate-only", "pass"], ["pnpm", "pnpm", "clean", "pass"], ["pnpm", "pnpm", "error", "dnc"],
  ["yarn", "yarn", "advisories", "failed"], ["yarn", "yarn", "moderate-only", "pass"], ["yarn", "yarn", "clean", "pass"], ["yarn", "yarn", "error", "dnc"],
  ["yarn", "yarn", "yarn3-advisories", "failed"],
  ["python", "python", "uv-advisories", "failed"], ["python", "python", "uv-clean", "pass"], ["python", "python", "poetry-advisories", "failed"],
  ["python", "python", "requirements-advisories", "failed"], ["python", "python", "requirements-not-pinned", "dnc"],
  ["python", "python", "requirements-private-name", "pass"], ["python", "python", "unreachable", "dnc"], ["python", "python", "uv-export-failed", "dnc"],
  ["go", "go", "reachable", "failed"], ["go", "go", "not-called", "pass"], ["go", "go", "error", "dnc"],
  ["cargo", "cargo", "advisories", "failed"], ["cargo", "cargo", "clean", "pass"], ["cargo", "cargo", "error", "dnc"],
];
for (const [eco, tool, c, want] of cases) {
  test(`classify ${eco}: ${c} -> ${want}`, () => {
    const v = verdictOf(eco, fx(tool, c), rcOf(tool, c));
    assert.equal(v.kind, want, v.out);
  });
}
for (const eco of ["npm", "pnpm", "yarn", "python", "go", "cargo"]) {
  test(`classify ${eco}: empty output and the 4-minute limit do not complete`, () => {
    assert.equal(verdictOf(eco, empty, 1).kind, "dnc");
    const adv = eco === "go" ? fx("go", "reachable") : eco === "python" ? fx("python", "uv-advisories") : fx(eco, "advisories");
    assert.equal(verdictOf(eco, adv, 124).kind, "dnc");
  });
}

// --- the fix text the helper prints: log, summary, annotation ---
const phrase: Record<string, string> = { npm: "at high severity or above", yarn: "at high severity or above", python: "(any known vulnerability)", go: "reachable from this code", cargo: "(any known vulnerability)" };
for (const [eco, file] of [["npm", fx("npm", "advisories")], ["yarn", fx("yarn", "advisories")], ["python", fx("python", "uv-advisories")], ["go", fx("go", "reachable")], ["cargo", fx("cargo", "advisories")]]) {
  test(`fix text ${eco}: log within 80 columns, the threshold phrase, Guide last; summary and annotation end with the guide`, () => {
    const v = verdictOf(eco, file, 1);
    const log = v.out.replace(/\n$/, "").split("\n");
    assert.equal(log.at(-1), `Guide: ${URL}`);
    assert.ok(v.out.replace(/\n/g, " ").includes(`the command found one or more advisories ${phrase[eco]}.`), v.out);
    for (const l of log) if (!l.startsWith("Guide: ") && !l.startsWith("::")) assert.ok(l.length <= 80, `over 80: ${l}`);
    const ann = log.find((l) => l.startsWith("::error "))!;
    assert.ok(ann.startsWith("::error title=Dependency audit failed::the command found one or more advisories") && ann.endsWith(`Guide: ${URL}`), ann);
    assert.ok(v.summary.startsWith("## Dependency audit failed\n") && v.summary.trimEnd().endsWith(`[Dependency audit guide (ak-git README)](${URL})`), v.summary);
    assert.match(v.summary, /\n1\. .*\n2\. /);
    assert.ok(!/\d+ advisor/.test(v.out + v.summary) && /^[\x0a\x20-\x7e]*$/.test(v.out + v.summary));
  });
}
test("fix text: several ecosystems head each summary block with its ecosystem; JS rules for npm, the Go row for Go", () => {
  const a = verdictOf("npm", fx("npm", "advisories"), 1, { AUDIT_MANY: "true" });
  const b = verdictOf("go", fx("go", "reachable"), 1, { AUDIT_MANY: "true" });
  assert.ok(a.summary.startsWith("## Dependency audit failed: npm\n") && a.summary.includes('"tar@<8.0.2": "8.0.2"'), a.summary);
  assert.ok(b.summary.startsWith("## Dependency audit failed: go\n") && b.summary.includes("go get golang.org/x/text@v0.3.8, then go mod tidy"), b.summary);
});
test("fix text: did not complete never claims advisories; the annotation says it is not an advisory", () => {
  const v = verdictOf("npm", fx("npm", "error"), 1);
  assert.ok(!v.out.includes("found one or more") && !v.summary.includes("found one or more"), v.out);
  assert.ok(v.out.includes("::error title=Dependency audit did not complete::the command stopped without a result. This is not an advisory. Guide: "), v.out);
  assert.ok(v.summary.startsWith("## Dependency audit did not complete\n"));
});
test("fix text: a branch with % is escaped in the annotation only", () => {
  const v = verdictOf("npm", fx("npm", "advisories"), 1, { AUDIT_BRANCH: "feat/a%b" });
  assert.ok(v.out.includes("fix once on feat/a%25b.") && v.summary.includes("fix it once on feat/a%b"), v.out);
});
test("fix text: a scheduled run names the branch it audited", () => {
  const v = verdictOf("npm", fx("npm", "advisories"), 1, { GITHUB_EVENT_NAME: "schedule" });
  assert.ok(v.summary.includes("This run audited develop: fix it once there, in its own pull request."), v.summary);
});
test("github: a setup failure with no audit run writes only the did-not-run summary, guide last", () => {
  const s = steps.find((x) => x.name === "Report a setup failure")!;
  assert.match(s.text, /if: \$\{\{ failure\(\) \}\}/);
  assert.ok(s.text.includes("## Dependency audit did not run\\n\\nA setup step failed, so no advisories were checked. This is not an advisory: fix the setup step.\\n\\n[Dependency audit guide (ak-git README)](%s)"));
});

// --- the fix guide: the "Dependency audit" section of the ak-git README ---
const readme = readFileSync(join(KIT, "plugins/ak-git/README.md"), "utf8");
const section = (() => {
  const i = readme.indexOf("\n## Dependency audit\n");
  if (i < 0) return "";
  const j = readme.indexOf("\n## ", i + 5);
  return readme.slice(i, j < 0 ? undefined : j);
})();
/** The table rows (cells, `\|` kept as one cell) under a heading of the section. */
const table = (head: string): string[][] => {
  const i = section.indexOf(`\n${head}\n`);
  if (i < 0) return [];
  const rows: string[][] = [];
  for (const l of section.slice(i + head.length + 2).split("\n")) {
    if (!l.startsWith("|")) { if (rows.length) break; continue; }
    rows.push(l.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim()));
  }
  return rows;
};
const spans = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/\\\|/g, "|"));
test("guide: one Dependency audit heading, the anchor every template links", () => {
  assert.equal(readme.split("\n").filter((l) => l === "## Dependency audit").length, 1);
  assert.ok(gh.includes(URL));
});
test("guide: the lockfile table's commands are the command table's", () => {
  const cmds = table("## Dependency audit").slice(2).map((r) => spans(r[1])[0]);
  for (const c of [COMMANDS.pnpm, COMMANDS.npm, COMMANDS.yarn, COMMANDS.uv, COMMANDS.poetry, COMMANDS.go, COMMANDS.cargo]) assert.ok(cmds.includes(c), c);
  assert.ok(cmds.some((c) => c.startsWith(`${COMMANDS.requirements} -r `)), cmds.join("\n"));
});
test("guide: every table row has the header's cell count, every | in a cell escaped", () => {
  for (const h of ["## Dependency audit", "### Per package manager"]) {
    const rows = table(h);
    assert.ok(rows.length > 3, h);
    for (const r of rows) assert.equal(r.length, rows[0].length, `${h}: ${r.join(" | ")}`);
  }
});
test("guide: every per-package-manager example parses as its file's format, with no ellipsis", () => {
  const rows = table("### Per package manager").slice(2);
  let n = 0;
  for (const r of rows) for (const cell of r.slice(1, 4)) for (const s of spans(cell)) {
    assert.ok(!s.includes("…") && !s.includes("..."), s);
    if (s.startsWith("{")) { JSON.parse(s); n++; }
    else if (/^[A-Za-z][\w-]*: /.test(s)) { JSON.parse(s.slice(s.indexOf(": ") + 2)); n++; } // YAML written as a JSON flow value
    else if (/^[a-z][\w-]*(\[\])?=\S+$/.test(s)) n++; // .npmrc ini
  }
  assert.ok(n >= 8, `only ${n} examples`);
  for (const [pm, want] of [["npm", '"tar@<8.0.2": "8.0.2"'], ["pnpm", '"tar@<8.0.2": "8.0.2"'], ["Yarn", '"tar@npm:^7.4.3": "8.0.2"']])
    assert.ok(rows.find((r) => r[0] === pm)?.[1].includes(want), pm);
  assert.ok(rows.find((r) => r[0] === "pnpm")?.[3].includes('minimumReleaseAgeExclude: ["tar@8.0.2"]'));
});
test("guide: each release-age row names its setting, its unit and an example with the unit spelled out", () => {
  const rows = table("### Per package manager").slice(2).filter((r) => r[2] !== "—");
  assert.ok(rows.length >= 3);
  for (const r of rows) assert.match(r[2], /`[^`]*(Age|age)[^`]*`.*\((minutes|days|a duration)[^)]*\b(one|two|three|seven) (day|days|week)\b/, r[2]);
});
test("guide: the three rules, the Do not list, dates as YYYY-MM-DD, no colour words", () => {
  assert.match(section, /\n### When it fails\n[\s\S]*\n1\. Add a version-keyed override[\s\S]*\n2\. If the patched release[\s\S]*\n3\. If the fix crosses a major version/);
  const dont = section.slice(section.indexOf("\n### Do not\n"));
  for (const x of ["threshold", "`|| true`", "`continue-on-error`", "advisory id", "a reason", "(`YYYY-MM-DD`)"]) assert.ok(dont.includes(x), x);
  for (const d of section.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g) ?? []) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!/\b(red|green) (check|X)\b|\bgate\b/i.test(section.replace(/qualityGates|npmMinimalAgeGate|age gate/g, "")), "colour or gate word");
  assert.ok(section.includes("pip-audit") && /no severity filter/.test(section) && section.includes("reachable from this code"));
});

// --- the GitLab template: one job per ecosystem in a stage the project declares, the same classifier lines ---
const GL = join(KIT, "plugins/ak-git/templates/gitlab/dependency-audit.yml");
const gl = existsSync(GL) ? readFileSync(GL, "utf8") : "";
const glJobs = ["npm", "pnpm", "yarn", "python", "go", "cargo"];
test("gitlab: a hidden base with the stage to fill, needs: [], the 10-minute backstop; no after_script or allow_failure", () => {
  assert.match(gl, /^\.dependency-audit:\n  stage: "test" # FILL-IN: a stage your stages: list declares\n  needs: \[\]\n  timeout: 10 minutes /m);
  assert.match(gl, /^    AUDIT_BRANCH: "develop" # FILL-IN: the development branch$/m);
  assert.ok(!gl.includes("after_script") && !gl.includes("allow_failure") && !gl.includes(".post"));
});
test("gitlab: one dependency-audit-<ecosystem> job each, extending the base, run by merge requests, schedules and the development branch when its lockfile exists", () => {
  for (const e of glJobs) {
    const m = new RegExp(`^dependency-audit-${e}:\\n  extends: \\.dependency-audit\\n  image: \\S+@sha256:[0-9a-f]{64} # \\S+\\n[\\s\\S]*?  rules:\\n    - if: \\$CI_PIPELINE_SOURCE == "merge_request_event" \\|\\| \\$CI_PIPELINE_SOURCE == "schedule" \\|\\| \\$CI_COMMIT_BRANCH == "develop" # FILL-IN: the development branch\\n      exists: \\[`, "m").exec(gl);
    assert.ok(m, e);
  }
});
test("gitlab: every tool under timeout 4m, every install pinned, nothing loosens the check or prints the environment", () => {
  for (const l of gl.split("\n").filter((x) => /--json|-format json|-f json/.test(x) && !/jq /.test(x))) assert.match(l, /timeout 4m/, l);
  assert.deepEqual(unpinned(gl), []);
  assert.match(gl, /echo "[0-9a-f]{64}  \/tmp\/audit-bin\/jq" \| sha256sum -c -/);
  assert.ok(!/\bnpx\b/.test(gl) && /echo "[0-9a-f]{64}  \/tmp\/pnpm\.tgz" \| sha256sum -c -/.test(gl) && /echo "[0-9a-f]{64}  \/tmp\/yarn\.tgz" \| sha256sum -c -/.test(gl));
  assert.match(gl, /\n\s+timeout 4m "\$\{pnpm\[@\]\}" audit --config\.ignore-pnpmfile=true --audit-level high --json /);
  assert.match(gl, /exists: \[pnpm-lock\.yaml\]\n  variables:\n(\s+#.*\n)*\s+npm_config_ignore_pnpmfile: "true"\n\s+pnpm_config_ignore_pnpmfile: "true"\n/);
  assert.ok(gl.indexOf("rm -rf .poetry/plugins") > 0 && gl.indexOf("rm -rf .poetry/plugins") < gl.indexOf("timeout 4m poetry export"));
  assert.ok(!gl.includes("yarn not run") && gl.includes("yarn=(node /tmp/audit-bin/yarn.js)"));
  for (const re of [/\|\| true/, /\|\| exit 0/, /--ignore/, /audit-level[= ](low|moderate|critical)/, /set -x/, /\bprintenv\b/, /CI_JOB_TOKEN/, /(^|[;&|(]\s*)env(\s*$|\s+[|>])/m])
    assert.ok(!re.test(gl), String(re));
});
test("gitlab: the classifier lines are the GitHub template's, byte for byte", () => {
  const set = (t: string) => [...new Set(t.split("\n").filter((l) => l.includes("# classify: ")).map((l) => l.trim()))].sort();
  assert.equal(set(gl).length, 6);
  assert.deepEqual(set(gl), set(gh));
});
test("gitlab: text: ASCII but the header's dash, check not gate, the guide URL", () => {
  gl.split("\n").forEach((l, i) => { if (i > 0) assert.ok(/^[\x09\x20-\x7e]*$/.test(l), `non-ASCII line ${i + 1}`); });
  assert.ok(!/\bgate\b/i.test(gl) && !/\d+ advisor/.test(gl) && gl.includes(`AUDIT_GUIDE: ${URL}\n`));
});
test("gitlab: the job's own shell prints the fix text and ends with the guide", () => {
  const m = /before_script:\n    - \|\n([\s\S]*?)\n\n/.exec(gl);
  assert.ok(m);
  const h = join(tmp, "gl-helper.sh");
  writeFileSync(h, m![1].split("\n").map((l) => l.slice(6)).filter((l) => !/audit-bin|sha256sum|curl /.test(l)).join("\n") + "\n");
  const r = run("bash", ["-eo", "pipefail", "-c", `. "${h}"\nout="$FIXTURE"\n${classify(gl, "go")}\naudit_result go "the command" 1 "$verdict"`],
    { env: { PATH: process.env.PATH, FIXTURE: fx("go", "reachable"), CI_PIPELINE_SOURCE: "merge_request_event", AUDIT_BRANCH: "develop", AUDIT_GUIDE: URL } });
  const log = r.out.replace(/\n$/, "").split("\n");
  assert.ok(r.code === 1 && log[0] === "Dependency audit failed: go" && log.at(-1) === `Guide: ${URL}`, r.out);
  assert.ok(r.out.includes("this merge request") && r.out.replace(/\n/g, " ").includes("reachable from this code."), r.out);
});

// --- the kit's own audit: its workflow is the template filled for develop; the public repository's copy (its tree has no
// .agent-kit/) is filled for main, its only branch ---
const kitBranch = existsSync(join(KIT, ".agent-kit")) ? "develop" : "main";
test(`kit: .github/workflows/dependency-audit.yml is the template with the development branch ${kitBranch} filled`, () => {
  const want = gh.replace('branches: ["develop"] # FILL-IN: the development branch', `branches: ["${kitBranch}"]`)
    .replace('AUDIT_BRANCH: "develop" # FILL-IN: the development branch', `AUDIT_BRANCH: "${kitBranch}"`);
  assert.equal(readFileSync(join(KIT, ".github/workflows/dependency-audit.yml"), "utf8"), want);
});

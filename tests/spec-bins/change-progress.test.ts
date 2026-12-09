// ak-verify-inputs, ak-stale-verdicts, ak-change-progress (and the resolver's CRLF read): inputs, verdicts at HEAD, the resume point.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ap, bin, commit, delLines, g, hasLine, rd, Scn, sed, w } from "./_project.ts";

const verifyInputs = bin("ak-verify-inputs"), stale = bin("ak-stale-verdicts"), progressBin = bin("ak-change-progress");
const resolver = bin("ak-resolve-change-dir"), drift = bin("ak-phase0-drift");

const s = new Scn();
const P = s.newproj("v");
const V = join(P, "docs/changes/wishlist");
const vin = s.at("vin");
const tasksMd = join(V, "5-implementation/tasks.md");
const verMd = join(V, "6-verification/verification.md");
const yaml = join(V, ".change.yaml");
let base0 = "", c2 = "", h = "";
s.do(() => { base0 = g(P, "rev-parse", "HEAD"); });
s.run(progressBin, V);
s.has("progress: planning is inferred from the files, on the status list", '"status":"in-refinement","status_source":"inferred","status_stored":"planning"');
s.has("progress: no Progress line resumes at Phase 4 step 2", '"resume":{"phase":4,"step":"2"}');
s.has("progress: says so", "Resuming at Phase 4 (step 2): no Progress line");
s.do(() => {
  mkdirSync(join(V, "5-implementation"), { recursive: true });
  mkdirSync(join(V, "6-verification"), { recursive: true });
  mkdirSync(join(P, "src"), { recursive: true });
  w(tasksMd, "- [ ] T001 [US-1] List (covers AC-1.1)\n  - Create `src/list.js`\n");
  commit(P, "tasks");
  w(join(P, "src/list.js"), "x\n");
  w(join(P, "src/extra.js"), "x\n");
  commit(P, "code");
  c2 = g(P, "rev-parse", "HEAD");
  writeFileSync(s.at("old.log"), "");
  writeFileSync(s.at("new.log"), "");
  w(verMd, `# Verification

## Gate runs

- baseline gate run · changed · passed · Checked: ${base0} · log: ${s.at("old.log")}
- 7d re-check · full · passed · Checked: ${c2} · log: \`${s.at("new.log")}\`
- simplify · changed · passed · Checked: ${c2} · log: ${s.at("gone.log")}

## Exit

- Architect (fresh): APPROVE · Checked: ${c2}
- Security: no open finding · Checked: ${c2}
`);
  commit(P, "verification");
});
s.run(verifyInputs, V, vin);
s.exits("verify inputs", 0);
s.has("no baseline: the merge-base with the development branch", () => `"base":"${base0}","base_source":"merge-base","freeze_checked":false`);
s.has("the newest gate run whose log exists", () => `"log":"${s.at("new.log")}","log_sha":"${c2}","log_counts_at_head":true,"dirty":false`);
s.holds("diff.patch: code outside the folder only", () => rd(join(vin, "diff.patch")).includes("src/list.js"));
s.holds("diff.patch: not the change folder", () => !rd(join(vin, "diff.patch")).split("\n").some((l) => l.includes("docs/changes")));
s.holds("no baseline: no freeze.patch", () => !existsSync(join(vin, "freeze.patch")));
s.holds("unplanned.txt lists the file no task names", () => hasLine(join(vin, "unplanned.txt"), "src/extra.js"));
s.run(stale, V);
s.exits("every verdict counts at HEAD after a change-folder-only commit", 0);
s.has("the newest full gate run is current, a newer changed one is not a candidate", () => `current docs/changes/wishlist/6-verification/verification.md:6 ${c2}`);
s.do(() => {
  sed(yaml, /^status: [^\n]*/, "status: in-progress");
  ap(yaml, `baseline: "${base0}"  # start\n`);
  commit(P, "baseline");
});
s.run(verifyInputs, V, vin);
s.has("a baseline is the base and the freeze is checked", () => `"base":"${base0}","base_source":"baseline","freeze_checked":true`);
s.holds("freeze.patch written", () => existsSync(join(vin, "freeze.patch")));
s.do(() => { w(join(P, "src/more.js"), "y\n"); commit(P, "more"); });
s.run(verifyInputs, V, vin);
s.has("a code commit since the log: it does not count", '"log_counts_at_head":false');
s.run(stale, V);
s.exits("a code commit makes the verdicts stale", 1);
s.has("stale line", () => `stale docs/changes/wishlist/6-verification/verification.md:12 ${c2}`);
s.do(() => ap(verMd, "- Acceptance: PASS · Checked: [sha]\n"));
s.run(stale, V);
s.has("a verdict without a sha is unknown", "unknown docs/changes/wishlist/6-verification/verification.md:13 -");
s.do(() => sed(verMd, / · full · /, " · changed · "));
s.run(stale, V);
s.exits("no full gate run: not current", 1);
s.has("no full gate run is missing", "missing docs/changes/wishlist/6-verification/verification.md:3 full");
s.run(verifyInputs, join(P, "docs/changes/CR-1-cart-rounding/5-implementation"), vin);
s.exits("no user-stories.md: nothing to verify", 2);
// ak-change-progress: one case per Progress step
s.do(() => { h = g(P, "rev-parse", "HEAD"); });
const progress = (...steps: Array<() => string>) => s.do(() => {
  w(tasksMd, "# Tasks\n\n## Progress\n\n<!-- `- <step> · <result> · <sha>` -->\n\n" + steps.map((f) => `- ${f()}\n`).join(""));
});
s.run(progressBin, V);
s.has("progress: status from .change.yaml", '"status":"in-progress","status_source":"yaml"');
s.has("progress: the baseline, quotes and comment stripped", () => `"baseline":"${base0}","tasks_without_baseline":false`);
const baseline = () => `baseline gate run · passed · ${h}`;
const build = () => `build backend-developer · T001 · ${h}`;
const verify = () => `verify and merge · T001 · ${h}`;
const simplify = () => `simplify · passed · ${h}`;
const review = () => `review · APPROVE · ${h}`;
progress(baseline);
s.run(progressBin, V);
s.has("progress: after the baseline gate run, Phase 4 step 3", '"resume":{"phase":4,"step":"3","built":[]}');
progress(baseline, build);
s.run(progressBin, V);
s.has("progress: a built seat is listed", '"resume":{"phase":4,"step":"3","built":["backend-developer"]}');
progress(baseline, build, verify);
s.run(progressBin, V);
s.has("progress: after verify and merge, Phase 6", '"resume":{"phase":6,"step":"1"}');
progress(baseline, verify, simplify);
s.run(progressBin, V);
s.has("progress: after simplify, Phase 7", '"resume":{"phase":7,"step":"1"}');
progress(baseline, verify, simplify, review);
s.run(progressBin, V);
s.has("progress: after review, Phase 8", '"resume":{"phase":8,"step":"1"}');
s.has("progress: says the last done step", () => `Resuming at Phase 8 (step 1): review ${h}`);
progress(baseline, () => `build backend-developer · T001 · deadbee`, verify);
s.run(progressBin, V);
s.has("progress: a missing sha stops the scan", '"resume":{"phase":4,"step":"3","built":[]}');
s.has("progress: names the line", "the line whose SHA is missing: - build backend-developer · T001 · deadbee");
s.do(() => delLines(yaml, /^baseline:/));
s.run(progressBin, V);
s.has("progress: tasks.md without a baseline", '"tasks_without_baseline":true');
// a CRLF .change.yaml (Windows autocrlf checkout)
s.do(() => w(yaml, `baseline: ${base0}\r\nbranch: feat/x\r\n`));
s.run(verifyInputs, V, vin);
s.exits("verify inputs: a CRLF .change.yaml", 0);
s.has("the CRLF baseline is the base", '"base_source":"baseline"');
s.run(resolver, V);
s.has("resolver: the CRLF branch without its CR", '"CHANGE_BRANCH":"feat/x",');
s.run(drift);
s.exits("drift: no phase 0", 2);
// both vocabularies: an old word is read onto the status list, a new one as written; backlog is inferred like planning
for (const [word, want, src] of [["aligned", "refined", "yaml"], ["built", "code-review", "yaml"], ["refined", "refined", "yaml"], ["backlog", "in-refinement", "inferred"], ["blocked", "blocked", "yaml"]]) {
  s.do(() => w(yaml, `branch: feat/x\nstatus: ${word}\n`));
  s.run(progressBin, V);
  s.has(`progress: status ${word} reads ${want}`, `"status":"${want}","status_source":"${src}","status_stored":"${word}"`);
}

// spec.implement keeps gate-run logs beside the change, ignored, named by their path from the worktree root
{
  const t = new Scn();
  const Q = t.newproj("logs");
  const W = join(Q, "docs/changes/wishlist");
  const rel = "docs/changes/wishlist/6-verification/logs/check-all-x.log";
  let head = "";
  t.do(() => {
    mkdirSync(join(W, "6-verification/logs"), { recursive: true });
    w(join(W, "6-verification/logs/.gitignore"), "*\n");
    w(join(Q, rel), "");
    head = g(Q, "rev-parse", "HEAD");
    w(join(W, "6-verification/verification.md"), `# Verification\n\n## Gate runs\n\n- 7d re-check · full · passed · Checked: ${head} · log: ${rel}\n`);
    commit(Q, "verification");
  });
  t.run(verifyInputs, W, t.at("vin"));
  t.has("a log beside the change, named from the root, is found and counts", () => `"log":"${rel}","log_sha":"${head}","log_counts_at_head":true,"dirty":false`);
  t.holds("the logs folder is not committed", () => g(Q, "ls-files", "docs/changes/wishlist/6-verification/logs") === "");
}

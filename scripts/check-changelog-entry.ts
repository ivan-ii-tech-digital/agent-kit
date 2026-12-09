// Gate: each plugin changed since the merge-base with BASE (default origin/develop) adds a line
// inside "## Unreleased" of its CHANGELOG, and changes neither its plugin.json version nor adds a released "## "
// heading: the publish step versions, never this repository. No Unreleased line may open like an attribution line
// (ak-forge refuses it in a PR body), and no Unreleased section gains a repeated "### <kind>" (a repeat the base
// already has passes). Skipped for changes into main (PR base, pushed branch or checkout): they come from develop,
// where this gate ran. On a workflow_dispatch run (an agent branch's CI) a changed plugin without an Unreleased line is a
// notice, not a failure: the team's lead writes the lines once before the PR, whose run requires them.
// Usage: node scripts/check-changelog-entry.ts [BASE] [HEAD]
import { ATTRIBUTION_RE, changedPlugins, gitOut, pluginVersionAt, unreleasedLines } from "./lib/changelog.ts";

const base = process.argv[2] || "origin/develop";
const head = process.argv[3] || "HEAD";
const top = gitOut(["rev-parse", "--show-toplevel"]);
if (top === null) process.exit(1);
process.chdir(top.trim());
const current = (gitOut(["symbolic-ref", "--short", "-q", "HEAD"]) ?? "").trim();
// GITHUB_BASE_REF is set on pull_request events only, GITHUB_REF_NAME is the pushed branch
const target = process.env.GITHUB_BASE_REF || process.env.GITHUB_REF_NAME || current;
if (target === "main") {
  console.log("changelog-entry: skipped, the change goes into main (from develop, where this gate ran)");
  process.exit(0);
}
if (gitOut(["rev-parse", "-q", "--verify", `${base}^{commit}`]) === null) {
  console.log(`changelog-entry: skipped, no ${base} in this clone`);
  process.exit(0);
}
const mb = gitOut(["merge-base", base, head])?.trim();
if (!mb) {
  console.log(`FAIL no merge-base between ${base} and ${head} (git fetch origin develop?)`);
  process.exit(1);
}

let bad = 0;
let checked = 0;
const dispatch = process.env.GITHUB_EVENT_NAME === "workflow_dispatch";
const fail = (m: string) => { bad++; console.log(`FAIL ${m}`); };
const log = (ref: string, p: string) => gitOut(["show", `${ref}:plugins/${p}/CHANGELOG.md`]);
const unreleased = (ref: string, p: string) => unreleasedLines(log(ref, p) ?? "");
const headings = (ref: string, p: string) => (log(ref, p) ?? "").split("\n").filter((l) => l.startsWith("## "));

// every plugin, changed or not: Unreleased sections reach PR bodies, which ak-forge refuses when a line opens like an
// attribution line (the same regex)
for (const p of (gitOut(["ls-tree", "--name-only", head, "plugins/"]) ?? "").split("\n").filter(Boolean).map((f) => f.split("/")[1])) {
  const l = unreleased(head, p).find((x) => ATTRIBUTION_RE.test(x));
  if (l !== undefined) fail(`${p}: an Unreleased line opens like an attribution line, so a PR body that copies it would be refused; reflow it: ${l}`);
  // one "### <kind>" per kind: a new entry goes under the existing heading (repeats already on the base are left alone)
  const kinds = (ref: string) => unreleased(ref, p).filter((x) => x.startsWith("### ")).map((x) => x.trim());
  const was = kinds(mb);
  for (const k of new Set(kinds(head))) {
    const n = kinds(head).filter((x) => x === k).length;
    if (n > 1 && n > was.filter((x) => x === k).length) fail(`${p}: '## Unreleased' gains a repeated '${k}'; put the entry under the existing one`);
  }
}

for (const p of changedPlugins(mb, head)) {
  if (gitOut(["cat-file", "-e", `${head}:plugins/${p}/.claude-plugin/plugin.json`]) === null) { console.log(`skip ${p}: removed in ${head}`); continue; }
  const v0 = pluginVersionAt(mb, p);
  const v1 = pluginVersionAt(head, p);
  if (v0 && v0 !== v1) fail(`${p}: plugin.json version ${v0} -> ${v1}; the publish step sets versions, never this repository`);
  const old = new Set(headings(mb, p));
  const l = headings(head, p).filter((h) => !/^## \[?Unreleased\]?(\s|$)/.test(h)).find((h) => !old.has(h));
  if (l) fail(`${p}: CHANGELOG adds the released heading '${l}'; entries stay under '## Unreleased', the publish step stamps versions`);
  const files = (gitOut(["diff", "--name-only", mb, head, "--", `plugins/${p}/`]) ?? "").split("\n").filter(Boolean);
  if (!files.some((f) => !f.endsWith("/CHANGELOG.md"))) { console.log(`skip ${p}: only its CHANGELOG changed`); continue; }
  checked++;
  if (log(head, p) === null) { fail(`${p}: CHANGELOG.md missing`); continue; }
  // a new non-blank, non-heading line inside Unreleased; an edited entry counts as new
  const before = new Set(unreleased(mb, p));
  if (unreleased(head, p).some((x) => !before.has(x) && /^\s*[^#\s]/.test(x))) console.log(`PASS ${p}: Unreleased entry added`);
  else if (dispatch) console.log(`changelog-entry: ${p} has no Unreleased line; the PR run requires it`);
  else fail(`${p}: files changed but plugins/${p}/CHANGELOG.md adds no line under '## Unreleased'`);
}
console.log(`check-changelog-entry: ${bad} failure(s), ${checked} changed plugin(s) since ${(gitOut(["rev-parse", "--short", mb]) ?? "").trim()}`);
process.exit(bad === 0 ? 0 : 1);

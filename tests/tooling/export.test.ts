import { test } from "node:test";
import assert from "node:assert/strict";
import { fresh, lines, mergeVersion, near, putSection, records, render, stripUnreleased, unreleased } from "../../scripts/lib/changelog.ts";

const hist = "## 1.0.0\n\n- loose one\n\n### Added\n\n- old added\n\n### Fixed\n\n- old fix\n";
const cl = `# Changelog\n\n## Unreleased\n\n### Added\n\n- a new skil, typo\n  over two lines\n\n### Behavior\n\n- a deny\n\n${hist}`;

test("unreleased keeps the lines under the Unreleased heading, strip keeps the rest", () => {
  assert.equal(unreleased(cl), "\n### Added\n\n- a new skil, typo\n  over two lines\n\n### Behavior\n\n- a deny\n\n");
  assert.equal(stripUnreleased(cl), `# Changelog\n\n${hist}`);
  assert.equal(unreleased("## [Unreleased]\n- x\n## 1.0.0\n- y\n"), "- x\n");
  assert.equal(unreleased("## Unreleased-ish\n- x\n"), "");
});

test("records: one per bullet, continuation lines joined, headings kept", () => {
  assert.deepEqual(records(unreleased(cl)), [
    { h: "### Added", e: "- a new skil, typo\n  over two lines" },
    { h: "### Behavior", e: "- a deny" },
  ]);
  assert.deepEqual(records("- loose\n### Fixed\n* star\n"), [{ h: "", e: "- loose" }, { h: "### Fixed", e: "* star" }]);
  assert.deepEqual(records("## 1.0.0\n- x\n"), [{ h: "", e: "- x" }]); // any "#" line resets the heading
  assert.deepEqual(lines("a\n\nb\n"), ["a", "", "b"]);
});

test("near: within 3 edits, banded", () => {
  assert.equal(near("anewskiltypo", "anewskilltypo"), true);
  assert.equal(near("abc", "abcdef"), true);
  assert.equal(near("abc", "abcdefg"), false);
  assert.equal(near("", "abc"), true);
  assert.equal(near("kitten", "sitting"), true); // 3
  assert.equal(near("kitten", "sittingx"), false); // 4
  assert.equal(near("abcdef", "uvwxyz"), false);
});

test("near equals a plain Levenshtein distance <= 3", () => {
  const lev = (a: string, b: string) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), prev[j]! + 1, cur[j - 1]! + 1);
      prev = cur;
    }
    return prev[b.length]!;
  };
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const word = () => Array.from({ length: rnd(9) }, () => "abc"[rnd(3)]).join("");
  for (let i = 0; i < 3000; i++) { const a = word(), b = word(); assert.equal(near(a, b), lev(a, b) <= 3, `${a} / ${b}`); }
});

test("fresh: a typo fix and a published first line are not new, a new entry is", () => {
  const old = records("### Added\n\n- a new skil, typo\n  over two lines\n\n### Behavior\n\n- a deny\n");
  const next = records("### Added\n\n- A new skill: typo\n  over  two lines.\n\n### Behavior\n\n- a deny\n- a brand new cache layer\n");
  assert.deepEqual(fresh(old, next), [{ h: "### Behavior", e: "- a brand new cache layer" }]);
  assert.deepEqual(fresh([], next), next);
  assert.deepEqual(fresh(records("- first\n"), records("- first\n- zzzzzzzz other\n")).map((r) => r.e), ["- zzzzzzzz other"]);
});

test("render groups by heading in first-seen order", () => {
  assert.equal(render(records("### Fixed\n- a\n### Added\n- b\n  c\n### Fixed\n- d\n")),
    "### Fixed\n\n- a\n- d\n\n### Added\n\n- b\n  c\n\n");
  assert.equal(render([]), "");
  assert.equal(render([{ h: "", e: "- x" }]), "- x\n\n");
});

test("putSection puts Unreleased above the first heading, or at the end", () => {
  assert.equal(putSection("# Changelog\n\n## 2.0.0\n\n- first\n", "### Added\n\n- n\n\n"), "# Changelog\n\n## Unreleased\n\n### Added\n\n- n\n\n## 2.0.0\n\n- first\n");
  assert.equal(putSection("# Changelog\n", "- n\n\n"), "# Changelog\n\n## Unreleased\n\n- n\n\n");
});

test("mergeVersion merges a later same-version section by kind", () => {
  const f = "# Changelog\n\n## 1.0.0 (2026-01-01)\n\n### Added\n\n- a\n\n### Behavior\n\n- b\n\n## 1.0.0\n\n- loose one\n\n### Added\n\n- old added\n\n### Fixed\n\n- old fix\n\n## 0.9.0\n\n- older\n";
  assert.equal(mergeVersion(f, "1.0.0"),
    "# Changelog\n\n## 1.0.0 (2026-01-01)\n\n### Added\n\n- a\n- loose one\n- old added\n\n### Behavior\n\n- b\n\n### Fixed\n\n- old fix\n\n## 0.9.0\n\n- older\n");
});

test("mergeVersion: loose bullets of a section with no ### go under ### Changed; one section is untouched", () => {
  assert.equal(mergeVersion("# Changelog\n\n## 3.0.0\n\n### Fixed\n\n- c fix\n\n## 3.0.0\n\n- c initial\n", "3.0.0"),
    "# Changelog\n\n## 3.0.0\n\n### Fixed\n\n- c fix\n\n### Changed\n\n- c initial\n\n");
  const one = "# Changelog\n\n## 3.0.0\n\n- x\n";
  assert.equal(mergeVersion(one, "3.0.0"), one);
});


// Gate: no commit since the merge-base with BASE (default origin/develop, else origin/main) carries a
// Co-authored-by: trailer (human or AI) or a "Generated with" line. The squash message GitHub writes at merge time
// is read after the merge: CI runs this on a push to develop over the pushed range (github.event.before..HEAD); a
// before sha of zeros or not in the clone is skipped with a notice.
// Usage: node scripts/check-commit-attribution.ts [BASE] [HEAD]
import { ATTRIBUTION_RE, gitOut } from "./lib/changelog.ts";

let base = process.argv[2] || "origin/develop";
const head = process.argv[3] || "HEAD";
const top = gitOut(["rev-parse", "--show-toplevel"]);
if (top === null) process.exit(1);
process.chdir(top.trim());
// a clone of the public repository has main only
if (!process.argv[2] && gitOut(["rev-parse", "-q", "--verify", `${base}^{commit}`]) === null) base = "origin/main";
// CI's push range: a before sha of zeros (the branch was created) or one not in the clone (a force-push) has no range
if (/^[0-9a-f]{40}$/.test(base) && (/^0+$/.test(base) || gitOut(["cat-file", "-e", `${base}^{commit}`]) === null)) {
  console.log(`::notice::commit-attribution: skipped, ${base} (the push's previous tip) is not a commit here (branch created or force-pushed)`);
  process.exit(0);
}
const mb = gitOut(["merge-base", base, head])?.trim();
if (!mb) {
  console.log(`FAIL no merge-base between ${base} and ${head} (git fetch origin develop?)`);
  process.exit(1);
}
let bad = false;
const commits = (gitOut(["rev-list", `${mb}..${head}`]) ?? "").split("\n").filter(Boolean);
for (const c of commits) {
  if ((gitOut(["log", "-1", "--format=%B", c]) ?? "").split("\n").some((l) => ATTRIBUTION_RE.test(l))) {
    bad = true;
    console.log(`FAIL ${(gitOut(["log", "-1", "--format=%h %s", c]) ?? "").trim()}: attribution line in the message; on a feature branch reword it (git rebase, then push --force-with-lease); on develop or main, never force-pushed, tell the owner`);
  }
}
if (!bad) console.log(`commit-attribution: ${commits.length} commit(s) since ${base} carry no attribution line`);
process.exit(bad ? 1 : 0);

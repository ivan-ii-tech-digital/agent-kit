// ak-fold: the lead folds an agent's delivered branch into its own. Run in the lead's worktree.
// Usage: ak-fold <branch>
// Refuses (exit 1) a lead worktree with uncommitted changes to tracked files, a branch that is not a local branch, the
// lead's own or a protected one. Then `git merge --no-ff --no-edit <branch>`; a conflict is `git merge --abort`, exit 2
// and the conflicted files, one per line (the lead hands them back to the agent). A clean merge must contain the
// branch's tip (else exit 1, nothing removed); then the agent's worktree goes (`git worktree remove`, never forced: a
// worktree with changes or untracked files is kept, with its branch), the local branch, and the remote branch when its
// tip is the folded sha. Prints `folded <branch> <sha> into <lead branch>` and one line per removal or keep.
// Exit: 0 folded, 1 refused or the merge failed, 2 conflict (merge aborted), 64 usage.
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { run, runBin } from "../lib.ts";
import { deleteRemoteHead } from "./_git-common.ts";

const say = (s: string) => process.stdout.write(`${s}\n`);
const stop = (s: string, code: number): never => (say(s), process.exit(code));
const a = process.argv.slice(2);
if (a.length !== 1 || a[0].startsWith("-")) {
  process.stderr.write("usage: ak-fold <branch>\n");
  process.exit(64);
}
const b = a[0];
const g = (...args: string[]) => run("git", args);
const out = (...args: string[]) => g(...args).stdout.trim();
const first = (s: string) => (s.split("\n").find((l) => /\S/.test(l)) ?? "").trim();

const sha = out("rev-parse", "-q", "--verify", `refs/heads/${b}^{commit}`) || stop(`refused: no local branch ${b}`, 1);
const lead = out("symbolic-ref", "-q", "--short", "HEAD") || stop("refused: the lead worktree is not on a branch", 1);
if (b === lead) stop(`refused: ${b} is the lead's own branch`, 1);
const sync = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/ak-git-sync");
if (runBin(sync, ["--is-protected", b]).status !== 1) stop(`refused: ${b} is protected`, 1);
if (out("status", "--porcelain", "--untracked-files=no")) stop("refused: the lead worktree has uncommitted changes; commit them first", 1);

const m = g("merge", "--no-ff", "--no-edit", b);
if (m.status !== 0) {
  const files = out("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  if (g("rev-parse", "-q", "--verify", "MERGE_HEAD").status === 0) g("merge", "--abort");
  if (files.length) stop([`conflict: ${b} does not merge cleanly into ${lead}; merge aborted. Files:`, ...files].join("\n"), 2);
  stop(`merge failed: ${first(m.stderr || m.stdout)}`, 1);
}
if (g("merge-base", "--is-ancestor", sha, "HEAD").status !== 0) stop(`refused: ${b} (${sha.slice(0, 7)}) is not in ${lead} after the merge; nothing removed`, 1);
say(`folded ${b} ${sha} into ${lead}`);

// the worktree holding the branch: its `worktree <path>` record names `branch refs/heads/<b>`
const wt = out("worktree", "list", "--porcelain")
  .split("\n\n")
  .find((r) => r.split("\n").includes(`branch refs/heads/${b}`))
  ?.match(/^worktree (.*)$/m)?.[1];
let keep = false;
if (wt) {
  const r = g("worktree", "remove", wt);
  keep = r.status !== 0;
  say(keep ? `kept worktree ${wt} and branch ${b}: ${first(r.stderr)}` : `removed worktree ${wt}`);
}
if (!keep) {
  const d = g("branch", "-D", b); // its tip is in HEAD: checked above
  say(d.status === 0 ? `deleted branch ${b}` : `kept branch ${b}: ${first(d.stderr)}`);
}
say(deleteRemoteHead(b, sha, false));

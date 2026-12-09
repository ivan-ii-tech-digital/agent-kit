// Usage: ak-resolve-change-dir [<path>]. Prints JSON with the absolute CHANGE_DIR: the path arg, else the folder whose
// .change.yaml names the current branch (docs/changes/<slug>/ or an epic docs/phases/<phase>/<epic>/), else the single
// such folder in a <worktrees.root>/baux-* worktree of the primary checkout whose branch: is that worktree's branch;
// never docs/archive/; exit 1 if none. Also prints DEV_BRANCH (the PR base) and WORKTREES_ROOT. --json is a no-op.
import * as fs from "node:fs";
import * as path from "node:path";
import { compact } from "../lib.ts";
import { changeKey, devBranch, safeBranch, safeName, worktreesRoot } from "./_spec-common.ts";
import { abs, fail, isDir, isFile, out, primaryRoot, print, subdirs } from "./_spec-io.ts";

const input = process.argv.slice(2).filter((a) => a !== "--json").pop() ?? "";
const err = (m: string): never => fail(`Error: ${m}`);

const top = out(["rev-parse", "--show-toplevel"]);
if (!top.ok) err("Not in a git repository");
const repoRoot = top.s;
const primary = primaryRoot();
const exists = (p: string) => fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined;

let changeDir = "";
if (input) {
  // A change or epic folder named in a checkout without its .change.yaml (a change folder exists only on its branch):
  // its work lives in the baux-* worktree ak-create-feature-branch made, so resolve to that copy.
  const m = /\/(docs\/(?:changes|phases\/[^/]+)\/[^/]+)$/.exec(abs(input));
  const wt = m && !isFile(`${input}/.change.yaml`) ? baux().find((w) => isFile(`${w}/${m[1]}/.change.yaml`)) : undefined;
  if (!wt && !isDir(input)) err(`Change folder not found: ${input} (pass the absolute CHANGE_DIR reported by /spec.specify)`);
  changeDir = wt ? `${wt}/${m![1]}` : abs(input);
  if (`${changeDir}/`.includes("/docs/archive/")) err(`${input} is archived; read archived work with: ak-archive show <id>`);
}

// the baux-* worktrees under the worktrees root
function baux(): string[] {
  return subdirs(worktreesRoot(primary)).filter((w) => path.basename(w).startsWith("baux-"));
}
// change folders: docs/changes/<slug>/ and epic folders docs/phases/<phase>/<epic>/, each with a .change.yaml
function changeDirs(root: string): string[] {
  return [...subdirs(`${root}/docs/changes`), ...subdirs(`${root}/docs/phases`).flatMap(subdirs)].filter(
    (d) => exists(`${d}/.change.yaml`) && !`${d}/`.includes("/docs/archive/"),
  );
}

if (!changeDir) {
  const branch = out(["rev-parse", "--abbrev-ref", "HEAD"]).s;
  if (branch && branch !== "HEAD") changeDir = changeDirs(repoRoot).find((d) => changeKey(d, "branch") === branch) ?? "";
  if (!changeDir && branch.startsWith("feat/") && isFile(`${repoRoot}/docs/changes/${branch.slice(5)}/.change.yaml`))
    changeDir = `${repoRoot}/docs/changes/${branch.slice(5)}`;
}

if (!changeDir) {
  // only the folder whose branch: is the worktree's own; merged folders it inherited from the base are not its work
  const matches = baux().flatMap((wt) => {
    const wb = out(["-C", wt, "rev-parse", "--abbrev-ref", "HEAD"]);
    return wb.ok ? changeDirs(wt).filter((d) => changeKey(d, "branch") === wb.s) : [];
  });
  if (matches.length > 1) fail(`Error: several change folders found; pass one explicitly:\n${matches.map((d) => `  ${d}`).join("\n")}`);
  if (!matches.length) err("Could not resolve a change folder: pass CHANGE_DIR, run from the change's branch, or run /spec.specify first");
  changeDir = matches[0];
}

const changeBranch =
  (isFile(`${changeDir}/.change.yaml`) ? changeKey(changeDir, "branch") : "") ||
  out(["-C", changeDir, "rev-parse", "--abbrev-ref", "HEAD"]).s;
const dev = devBranch(primary);
// skills paste these into git commands: a value from .change.yaml, a folder name or the config that is not a plain
// name is refused, by key (the folder's path from its docs/changes/ or docs/phases/ on; the absolute part is the
// machine's own and may hold a space)
const at = Math.max(changeDir.lastIndexOf("/docs/changes/"), changeDir.lastIndexOf("/docs/phases/"));
const bad = [
  !safeName(at >= 0 ? changeDir.slice(at + 1) : path.basename(changeDir)) && "CHANGE_DIR",
  !safeName(path.basename(changeDir)) && "CHANGE_SLUG",
  !safeBranch(changeBranch) && "CHANGE_BRANCH",
  !safeBranch(dev) && "DEV_BRANCH",
].filter(Boolean);
if (bad.length)
  err(`unsafe ${bad.join(", ")} for ${changeDir}: a branch or folder name may hold only letters, digits, . _ / - (a letter or digit first); fix the .change.yaml branch:, the folder name or git.branches.development by hand`);
print(
  compact({
    CHANGE_DIR: changeDir,
    CHANGE_SLUG: path.basename(changeDir),
    CHANGE_BRANCH: changeBranch,
    CHANGE_WORKTREE: out(["-C", changeDir, "rev-parse", "--show-toplevel"]).s,
    DEV_BRANCH: dev,
    WORKTREES_ROOT: worktreesRoot(primary),
  }),
);

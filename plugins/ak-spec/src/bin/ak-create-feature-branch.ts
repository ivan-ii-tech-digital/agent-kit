// Usage: ak-create-feature-branch --short-name <slug> <description> | --epic <phase>/<epic> | --plan <slug>. Creates
// feat/<slug> from the development branch (git.branches.development, else origin/HEAD, else the first git.branches.protected name,
// else main), worktree <worktrees.root>/baux-<slug> and docs/changes/<slug>/ in it; --epic does the same for an
// existing epic folder (feat/<epic>, its .change.yaml in docs/phases/<phase>/<epic>/); --plan creates plan/<slug> and
// worktree <worktrees.root>/plan-<slug> with no change folder. Prints JSON. --json is a no-op.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { compact, git, run } from "../lib.ts";
import { devBranch, linkLocalConfig, worktreesRoot } from "./_spec-common.ts";
import { fail, isFile, loud, out, primaryRoot, print, warn } from "./_spec-io.ts";

const USAGE = `Usage: ak-create-feature-branch --short-name <slug> <feature description>
       ak-create-feature-branch --epic <phase>/<epic> [<description>]
       ak-create-feature-branch --plan <slug>

Creates:
  - git branch feat/<slug> from the development branch (git.branches.development, else
    origin/HEAD, else the first git.branches.protected name, else main): the branch its PR targets, as fetched
    from origin; with no origin, or one that lacks it, the local branch, with a warning
  - worktree <primary>/<worktrees.root>/baux-<slug>  (worktrees.root from .agent-kit/config.json;
    default .claude/worktrees)
  - change folder <worktree>/docs/changes/<slug>/ with .change.yaml
Prints {BRANCH, CHANGE_DIR, CHANGE_SLUG, CHANGE_WORKTREE} as JSON; --json is accepted and changes nothing.
Pipeline subfolders (1-requirements/ to 6-verification/) are created by their commands.
Every new worktree gets a symlink to the primary checkout's .claude/settings.local.json and
.agent-kit/config.local.json when the primary has the file and the worktree ignores and lacks it.
A slug starting CR-<n>- keeps that prefix upper-case (a change request, docs/changes/CR-<n>-<name>/).
Refuses a taken slug (branch, local or on origin; worktree; docs/changes/<slug> or docs/archive/changes/<slug> on the development branch)
and the reserved names archive, changes, phases.

--epic <phase>/<epic> (or docs/phases/<phase>/<epic>): epic work, the same way for an epic folder that
exists on the development branch: branch feat/<epic>, worktree <worktrees.root>/baux-<epic>, and .change.yaml in
the worktree's docs/phases/<phase>/<epic>/. Refuses an epic with no requirements.md or with a .change.yaml already.

--plan <slug>: branch plan/<slug> and worktree <worktrees.root>/plan-<slug>, no change folder, for
phase and requirement edits (protected branches take no direct commits). Prints {BRANCH, WORKTREE}.
`;

let shortName = "";
let plan = false;
let epic = "";
const words: string[] = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--json") continue;
  else if (a === "--short-name" || a === "--plan") {
    shortName = args[++i] ?? "";
    if (a === "--plan") plan = true;
  } else if (a === "--epic") epic = args[++i] ?? "";
  else if (a === "--help" || a === "-h") {
    print(USAGE);
    process.exit(0);
  } else words.push(a);
}
const description = words.join(" ");
const err = (m: string): never => fail(`Error: ${m}`);

if (!out(["rev-parse", "--show-toplevel"]).ok) err("Not in a git repository");
if (epic) {
  epic = epic.replace(/^docs\/phases\//, "").replace(/\/$/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(epic) || epic.includes(".."))
    err(`--epic takes <phase>/<epic> (a folder under docs/phases/), got '${epic}'`);
  shortName = epic.slice(epic.indexOf("/") + 1);
}
if (!shortName) err("Provide --short-name <slug>, --epic <phase>/<epic> or --plan <slug>");

const slug = shortName
  .replace(/[A-Z]/g, (c) => c.toLowerCase())
  .replace(/[^a-z0-9-]/g, "-")
  .replace(/-{2,}/g, "-")
  .replace(/^-/, "")
  .replace(/-$/, "")
  .replace(/^cr-([0-9]+)(-|$)/, "CR-$1$2");
if (!slug) err("--short-name has no usable characters");
if (["archive", "changes", "phases"].includes(slug)) err(`'${slug}' is a reserved name (docs/archive, docs/changes, docs/phases); choose another`);
const primary = primaryRoot();
const base = devBranch(primary);
const wtRoot = worktreesRoot(primary);
let branch = `feat/${slug}`;
const changeWorktree = `${wtRoot}/baux-${slug}`;
const changeDir = epic ? `${changeWorktree}/docs/phases/${epic}` : `${changeWorktree}/docs/changes/${slug}`;

// origin/<base> when it can be fetched; else (no origin, or it lacks the branch) the local <base>, with a warning
let start = `origin/${base}`;
const fetched = run("git", ["fetch", "-q", "origin", base]);
if (fetched.status !== 0) {
  // any other fetch failure (offline, auth) stops: ls-remote exit 2 is an answering origin without the branch
  if (git(["remote", "get-url", "origin"]).status === 0 && git(["ls-remote", "--exit-code", "--heads", "origin", base]).status !== 2)
    err(`git fetch origin ${base} failed: ${fetched.stderr.trim().split("\n")[0]}`);
  if (git(["rev-parse", "-q", "--verify", `refs/heads/${base}^{commit}`]).status !== 0)
    err(`git fetch origin ${base} failed and there is no local ${base}`);
  start = base;
  warn(`warn: no origin/${base} (no origin, or it lacks ${base}); starting from the local ${base}\n`);
}
// taken(b): a local branch, or origin has it (any other rc, no origin included, means not taken)
const taken = (b: string) =>
  git(["rev-parse", "-q", "--verify", `refs/heads/${b}`]).status === 0 ||
  git(["ls-remote", "--exit-code", "--heads", "origin", b]).status === 0;
const onBase = (p: string) => git(["cat-file", "-e", `${start}:${p}`]).status === 0;
const exists = (p: string) => fs.existsSync(p);

if (plan) {
  branch = `plan/${slug}`;
  const worktree = `${wtRoot}/plan-${slug}`;
  if (taken(branch) || exists(worktree))
    err(`plan '${slug}' is taken (${branch} or ${worktree} exists); choose another name or work in that worktree`);
  if (!loud(["worktree", "add", "-q", "--no-track", "-b", branch, worktree, start], 2)) err("git worktree add failed");
  linkLocalConfig(primary, worktree);
  print(compact({ BRANCH: branch, WORKTREE: worktree }));
  process.exit(0);
}
if (epic) {
  if (!onBase(`docs/phases/${epic}/requirements.md`))
    err(
      `no epic docs/phases/${epic}/requirements.md on ${start}; add the epic first (/spec.roadmap epics), or merge the plan branch that adds it into ${base}`,
    );
  if (onBase(`docs/phases/${epic}/.change.yaml`))
    err(`epic ${epic} already has a .change.yaml on ${start}: its work started; pass the folder to the command instead`);
}
if (taken(branch) || exists(changeWorktree) || (!epic && (onBase(`docs/changes/${slug}`) || onBase(`docs/archive/changes/${slug}`))))
  fail(
    `Error: slug '${slug}' is taken (${branch}, ${changeWorktree}, docs/changes/${slug} or docs/archive/changes/${slug} exists).\n` +
      "Choose a different --short-name, or pass the existing change folder to /spec.specify.",
  );

if (!loud(["worktree", "add", "-q", "--no-track", "-b", branch, changeWorktree, start], 2)) err("git worktree add failed");
linkLocalConfig(primary, changeWorktree);
if (isFile(`${changeWorktree}/pnpm-lock.yaml`)) {
  const r = spawnSync("pnpm", ["install", "--offline", "--frozen-lockfile"], {
    cwd: changeWorktree,
    env: { ...process.env, CI: "true" },
    stdio: ["ignore", 2, 2],
  });
  if (r.status !== 0) warn(`warn: pnpm install failed in ${changeWorktree}; commit hooks inactive\n`);
}
fs.mkdirSync(changeDir, { recursive: true });
// a JSON string is a valid YAML double-quoted scalar: quotes escaped, no line break can add a merged: or status: line
const desc = compact((description || epic || slug).replace(/[\r\n]/g, " ")).trimEnd();
fs.writeFileSync(
  `${changeDir}/.change.yaml`,
  `schema: baux-pipeline\ndescription: ${desc}\nbranch: ${branch}\nstatus: backlog\ncreated: ${new Date().toISOString().replace(/\.\d+Z$/, "Z")}\n`,
);
warn(`# Change folder: ${changeDir}\n`);
print(compact({ BRANCH: branch, CHANGE_DIR: changeDir, CHANGE_SLUG: slug, CHANGE_WORKTREE: changeWorktree }));

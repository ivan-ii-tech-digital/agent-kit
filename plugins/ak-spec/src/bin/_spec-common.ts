// Imported by the ak-spec bins: kit config, .change.yaml keys, the worktrees root, the
// development branch, local config links, path globs and the tasks.md line readers.
import * as fs from "node:fs";
import * as path from "node:path";
import { akConfig, at, branches, git, unattendedGit } from "../lib.ts";

unattendedGit(); // git runs unattended here (skills): fail instead of waiting on a credential prompt

// kitString(root, ...keys): a string value of the effective kit config, else "".
export function kitString(root: string, ...keys: string[]): string {
  const v = at(akConfig(root), ...keys);
  return typeof v === "string" ? v : "";
}

// changeKey(dir, key): a top-level .change.yaml value; quotes, a space-led # comment, CR and trailing spaces stripped.
export function changeKey(dir: string, key: string): string {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, ".change.yaml"), "utf8");
  } catch {
    return "";
  }
  return yamlKey(text, key);
}

// yamlKey(text, key): changeKey on the text of a .change.yaml (a copy read from a branch too); the kit reads one-line
// keys only, no nested YAML.
export function yamlKey(text: string, key: string): string {
  const re = new RegExp(`^${key}:[ \\t\\n\\v\\f\\r]*`);
  const line = text.split("\n").find((l) => re.test(l));
  if (line === undefined) return "";
  return line
    .replace(re, "")
    .replace(/[ \t\v\f\r]+#.*$/s, "") // s: sed's . matches a CR too
    .replace(/["'\r]/g, "")
    .replace(/[ \t\v\f\r]*$/, "");
}

// progressSteps(lines): the `- <step> · <result> · <sha>` lines under ## Progress of a tasks.md (HTML comments
// skipped), in order: [step, result, sha, line]; result is "" on a two-field line.
export function progressSteps(lines: string[]): [string, string, string, string][] {
  const steps: [string, string, string, string][] = [];
  let p = false;
  let c = false;
  for (const l of lines) {
    if (l.startsWith("## ")) {
      p = l.startsWith("## Progress");
      continue;
    }
    if (!p) continue;
    if (l.includes("<!--")) c = true;
    if (c) {
      if (l.includes("-->")) c = false;
      continue;
    }
    if (!l.startsWith("- ")) continue;
    const f = l.slice(2).split(" · ");
    const st = f[0].replace(/\s+$/, "");
    if (st) steps.push([st, f.length > 2 ? f.slice(1, -1).join(" · ").trim() : "", f[f.length - 1].replace(/[`\s]/g, ""), l.replace(/[ \t]+$/, "")]);
  }
  return steps;
}

// Values the bins hand to skills that paste them into shell commands, checked at the source: a .change.yaml or a folder
// name is repository content, and a valid git ref can still hold $(…), a backtick or a leading -.
// safeName(v): an id or a repo-relative folder: letters, digits, . _ / -, a letter or digit first, no .. segment.
export const safeName = (v: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(v) && !v.split("/").includes("..");
// safeBranch(v): safeName and `git check-ref-format --branch`; check=false skips the git call (its rules for this
// alphabet are mirrored: no .., //, trailing / or ., segment led by ., .lock end, HEAD).
export const safeBranch = (v: string, check = true): boolean =>
  safeName(v) &&
  !/\.\.|\/\/|\/$|\.$|(^|\/)\.|\.lock(\/|$)/.test(v) &&
  v !== "HEAD" &&
  (!check || git(["check-ref-format", "--branch", v]).status === 0);
// safeSha(v): a commit id as written in .change.yaml (approved:, baseline:): 7 to 64 hex digits
export const safeSha = (v: string): boolean => /^[0-9a-fA-F]{7,64}$/.test(v);

// worktreesRoot(root): worktrees.root from the kit config (default .claude/worktrees), absolute.
export function worktreesRoot(root: string): string {
  const v = kitString(root, "worktrees", "root") || ".claude/worktrees";
  return path.isAbsolute(v) ? v : `${root}/${v}`;
}

// devBranch(root): git.branches.development, else origin/HEAD, else the first protected name (a glob names no branch),
// else main (as ak-git reads it).
export const devBranch = (root: string): string => branches(akConfig(root), root).development;

// linkLocalConfig(primary, wt): symlink the primary checkout's gitignored local config files into a new worktree; a path
// the worktree already has (file or link) or does not ignore is left alone.
export function linkLocalConfig(primary: string, wt: string): void {
  for (const f of [".claude/settings.local.json", ".agent-kit/config.local.json"]) {
    let skip = false;
    try {
      skip = !fs.statSync(path.join(primary, f)).isFile();
    } catch {
      skip = true;
    }
    if (skip || fs.existsSync(path.join(wt, f)) || isLink(path.join(wt, f))) continue;
    if (git(["-C", wt, "check-ignore", "-q", f]).status !== 0) continue;
    try {
      fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true });
      fs.symlinkSync(path.join(primary, f), path.join(wt, f));
    } catch {
      process.stderr.write(`warn: could not link ${f} into ${wt}\n`);
    }
  }
}
const isLink = (p: string): boolean => {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

// atHead(top, rel, sha): sha is a commit and nothing outside rel (the change folder) changed since.
export function atHead(top: string, rel: string, sha: string): boolean {
  return (
    git(["-C", top, "cat-file", "-t", sha]).stdout.trim() === "commit" &&
    git(["-C", top, "diff", "--quiet", sha, "HEAD", "--", ".", `:(exclude)${rel}`]).status === 0
  );
}

// pathGlobRe(glob): glob_re — an anchored regex source for a repo-relative path (** spans folders, * and ? do not).
export function pathGlobRe(g: string): string {
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] !== "*") re += "[^/]*";
      else if (g[i + 2] === "/") {
        re += "(.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "?") re += "[^/]";
    else if (".[]\\^$+(){}|".includes(c)) re += `\\${c}`;
    else re += c;
  }
  return `^${re}$`;
}

// tasks.md readers (TASKS_LIB): closed() a struck line that says dropped or moved to; taskLine() a `- [ ] T<NNN>` line
// (also `*`, ticked or struck ~~T<NNN>); fileLine() a Create/Modify/Delete line; filePath() its path (backticked, else
// the first word).
export const closed = (l: string): boolean => /~~[^~]+~~/.test(l) && /(^|[^A-Za-z])([Dd]ropped|[Mm]oved to)([^A-Za-z]|$)/.test(l);
export const taskLine = (l: string): boolean => /^\s*[-*]\s+\[[ xX]\]\s+(~~)?T[0-9]+([^A-Za-z0-9]|$)/.test(l);
export const fileLine = (l: string): boolean => /^\s*[-*]\s+(Create|Modify|Delete)[\s:]/.test(l);
export function filePath(line: string): string {
  const m = /`[^`]+`/.exec(line);
  const p = m ? m[0].slice(1, -1) : line.replace(/^\s*[-*]\s+[A-Za-z]+[\s:]+/, "").split(/\s+/)[0];
  return p.replace(/^\.\//, "").replace(/[.,;]$/, "");
}

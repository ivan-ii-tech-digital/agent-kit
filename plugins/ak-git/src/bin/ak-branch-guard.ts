// ak-branch-guard install | status | remove: git hooks that keep this repository's protected branches protected, god
// mode or not, from every worktree.
// install copies templates/git-hooks/reference-transaction and pre-push (each a POSIX sh front part and its Node logic in
// one file, marked by an "agent-kit: ak-branch-guard" line) into the folder git runs hooks from and writes the protected
// names (git.branches.protected, .development, .production) as the multi-valued git config key agentkit.protected, which
// the hooks read: they need nothing of the plugin at run time. In the shared folder or another core.hooksPath folder, a
// hook already there that it did not write is kept as <hook>.ak-chain and runs after the guard's check. With husky (9:
// .husky/_ and its runner h; 8: .husky and _/husky.sh) it writes nothing husky rewrites and nothing the repository
// tracks: reference-transaction in the folder git runs (husky stubs no such hook), pre-push as the project's
// .husky/pre-push when the project has none (untracked, in .git/info/exclude), and always a copy in
// <git common dir>/ak-branch-guard/pre-push that a marked block in husky's user-level rc file (9:
// ${XDG_CONFIG_HOME:-~/.config}/husky/init.sh, 8: ~/.huskyrc) runs before the project's own pre-push. So `npm install`
// (husky's prepare) never removes the guard. status: "ok|missing|stale|foreign|replaced  <hook>" or, for a current
// hook whose Node part cannot run (started alone on an empty stdin), "broken  <hook> — <first error line>", then
// "ok|stale  protected list". remove: deletes only the kit's files and the key; the rc block stays (it does nothing in a
// repository without the copy). Exit: 0 ok, 1 a refusal, a failure or (status) anything not ok, 2 usage.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { akConfig, branches, run } from "../lib.ts";

const HOOKS = ["reference-transaction", "pre-push"];
const MARK = "agent-kit: ak-branch-guard";
const KEY = "agentkit.protected";
const TPL = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../templates/git-hooks");

const say = (s: string) => process.stdout.write(`${s}\n`);
const die = (s: string, code: number): never => {
  process.stderr.write(`ak-branch-guard: ${s}\n`);
  process.exit(code);
};
const git = (...args: string[]) => run("git", args);
const read = (f: string): string | undefined => {
  try {
    return fs.readFileSync(f, "utf8");
  } catch {
    return undefined;
  }
};

const [cmd, ...extra] = process.argv.slice(2);
if (!["install", "status", "remove"].includes(cmd ?? "") || extra.length) die("usage: ak-branch-guard install | status | remove", 2);
const top = git("rev-parse", "--show-toplevel").stdout.trim();
const common = git("rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim();
if (!top || !common) die("not inside a git work tree", 1);
const shared = path.join(common, "hooks"); // the default folder, shared by every worktree
// the folder git runs hooks from: core.hooksPath (husky's .husky/_ and the like) when set, else the shared one
const dir = git("rev-parse", "--path-format=absolute", "--git-path", "hooks").stdout.trim() || shared;
const elsewhere = path.resolve(dir) !== path.resolve(shared);
const sorted = (l: string[]) => [...new Set(l.filter((s) => s !== ""))].sort();
const names = sorted(branches(akConfig(top)).names);
const stored = sorted(git("config", "--get-all", KEY).stdout.split("\n"));
const chainOf = (d: string, h: string) => `${path.join(d, h)}.ak-chain`;
// state(h): the hook file against the kit's template; replaced: another tool wrote its hook over the kit's again (a
// hooks manager regenerating its folder) while the one install chained is still kept
const state = (h: string, d = dir): "ok" | "missing" | "stale" | "foreign" | "replaced" => {
  const cur = read(path.join(d, h));
  if (cur === undefined) return "missing";
  if (!cur.includes(MARK)) return fs.existsSync(chainOf(d, h)) ? "replaced" : "foreign";
  return cur === read(path.join(TPL, h)) ? "ok" : "stale";
};
// unsetKey(): git config exits 5 when the key is not there, which is fine
const unsetKey = () => [0, 5].includes(git("config", "--local", "--unset-all", KEY).status ?? -1) || die(`git config --unset-all ${KEY} failed`, 1);

// keepAside(h, d): a kit hook edited by hand (stale) is copied to <hook>.ak-prev before it is replaced or removed
const keepAside = (h: string, d = dir) => {
  if (state(h, d) !== "stale") return;
  fs.copyFileSync(path.join(d, h), `${path.join(d, h)}.ak-prev`);
  say(`kept your edited copy as ${path.join(d, h)}.ak-prev`);
};

// husky: the layout git runs (9: .husky/_ with its runner h; 8: .husky with _/husky.sh) and the project's hooks folder
const husky = path.basename(dir) === "_" && fs.existsSync(path.join(dir, "h")) ? { v: 9, proj: path.dirname(dir) }
  : fs.existsSync(path.join(dir, "_", "husky.sh")) ? { v: 8, proj: dir } : undefined;
const copy = path.join(common, "ak-branch-guard", "pre-push");
const exclude = path.join(common, "info", "exclude");
const rcFile = husky?.v === 9 ? path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "husky", "init.sh")
  : path.join(os.homedir(), ".huskyrc");
const BEGIN = "# >>> agent-kit: ak-branch-guard >>>", END = "# <<< agent-kit: ak-branch-guard <<<";
// the rc block: husky sources it before the project's own hook; it runs the guard's push check first, with the same
// arguments and stdin, only where this repository has the guard's copy and the hook about to run is not the guard
const RC = [BEGIN,
  "# Written by `ak-branch-guard install` (agent-kit): in a repository with the guard's push check",
  "# (<git common dir>/ak-branch-guard/pre-push) it runs that check before the project's own pre-push; elsewhere nothing.",
  'if [ "$(basename -- "$0")" = pre-push ]; then',
  '  ak_g="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/ak-branch-guard/pre-push"',
  '  if [ -f "$ak_g" ] && ! grep -q "agent-kit: ak-branch-guard hook" "${s:-$0}" 2>/dev/null; then',
  "    ak_in=$(cat; echo .)",
  "    ak_in=${ak_in%.}",
  "    printf '%s' \"$ak_in\" | sh \"$ak_g\" \"$@\" || exit $?",
  "    ak_t=$(mktemp) || exit 1",
  "    printf '%s' \"$ak_in\" >\"$ak_t\"",
  '    exec 0<"$ak_t"',
  '    rm -f "$ak_t"',
  "  fi",
  "fi",
  END].join("\n");
// block(text, body): text with the marked block replaced by body (or taken out when body is empty)
const block = (text: string, body: string): string => {
  const i = text.indexOf(BEGIN), j = text.indexOf(END);
  const rest = i >= 0 && j > i ? text.slice(0, i) + text.slice(j + END.length).replace(/^\n/, "") : text;
  return body ? `${rest}${rest && !rest.endsWith("\n") ? "\n" : ""}${body}\n` : rest;
};
const write = (f: string, text: string, mode?: number) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.ak-new`, text, mode ? { mode } : undefined);
  if (mode) fs.chmodSync(`${f}.ak-new`, mode);
  fs.renameSync(`${f}.ak-new`, f); // one step: git never runs a half-written hook
};
const tracked = (f: string) => git("ls-files", "--error-unmatch", "--", path.relative(top, f)).status === 0;
// pushState(): the guard's push check runs on a push: the project's .husky/pre-push is the guard's, or the project
// has its own and the rc block and the copy are current
const pushState = (): "ok" | "missing" | "stale" => {
  const own = state("pre-push", husky!.proj);
  if (own === "missing") return "missing";
  if (read(copy) !== read(path.join(TPL, "pre-push")) || !read(rcFile)?.includes(RC)) return "missing";
  return own === "stale" ? "stale" : "ok";
};

// broken(f, h): the first error line of hook file f when its Node part cannot run, started the way the hook starts it
// (AK_BRANCH_GUARD_CHECK: no filter, no chained hook) on an empty stdin, which decides and changes nothing
const broken = (f: string, h: string): string | undefined => {
  const r = run("sh", [f, ...(h === "pre-push" ? ["origin", "origin"] : ["prepared"])], {
    cwd: top, input: "", env: { ...process.env, AK_BRANCH_GUARD_CHECK: "1" }, timeoutMs: 10000,
  });
  if (r.status === 0) return undefined;
  return r.stderr.split("\n").map((l) => l.trim()).find(Boolean) ?? `exit ${r.status ?? "none"}`;
};

if (cmd === "status") {
  let bad = 0;
  for (const h of HOOKS) {
    const s = husky && h === "pre-push" ? pushState() : state(h);
    // the file that runs: with husky, the project's .husky/pre-push when it is the guard's, else the guard's copy
    const f = !husky || h !== "pre-push" ? path.join(dir, h) : state(h, husky.proj) === "ok" ? path.join(husky.proj, h) : copy;
    const err = s === "ok" ? broken(f, h) : undefined;
    if (s !== "ok" || err) bad++;
    say(err ? `broken  ${h} — ${err}` : `${s}  ${h}`);
  }
  // the kit's hooks in a folder git no longer runs do not count: name the folder it runs
  if (bad && elsewhere) process.stderr.write(`ak-branch-guard: git runs hooks from ${dir} (core.hooksPath); run ak-branch-guard install to put the guard there\n`);
  const same = names.length > 0 && names.join("\n") === stored.join("\n");
  if (!same) bad++;
  say(`${same ? "ok" : "stale"}  protected list`);
  process.exit(bad ? 1 : 0);
}

if (cmd === "remove") {
  // the folder git runs and the shared one: the kit's hooks go, a chained hook comes back to its name
  for (const d of [...new Set([dir, shared])]) {
    for (const h of HOOKS) {
      const f = path.join(d, h), c = chainOf(d, h);
      if (state(h, d) === "ok" || state(h, d) === "stale") {
        keepAside(h, d);
        fs.rmSync(f);
        say(`removed ${f}`);
      }
      if (!fs.existsSync(c)) continue;
      if (!fs.existsSync(f)) {
        fs.renameSync(c, f);
        say(`restored ${f}`);
      } else if (read(f) === read(c)) fs.rmSync(c); // the manager already wrote the same hook again
      else say(`kept ${c}: ${f} is another hook now; keep the one you want`);
    }
  }
  if (husky) {
    if (state("pre-push", husky.proj) === "ok" || state("pre-push", husky.proj) === "stale") {
      keepAside("pre-push", husky.proj);
      fs.rmSync(path.join(husky.proj, "pre-push"));
      say(`removed ${path.join(husky.proj, "pre-push")}`);
    }
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
    if (read(rcFile)?.includes(BEGIN)) say(`${rcFile} keeps its agent-kit block: it does nothing in a repository without the guard; delete it when no repository needs it`);
  }
  if (read(exclude)?.includes(BEGIN)) write(exclude, block(read(exclude)!, ""));
  unsetKey();
  process.exit(0);
}

// install: refuse before writing anything
if (!names.length) die("no protected branch in .agent-kit/config.json (git.branches.protected, .development, .production); nothing installed", 1);
if (husky) {
  // husky rewrites only its own files (9: the stubs and runner in .husky/_; 8: .husky/_), so the guard lives beside them
  const rt = path.join(dir, "reference-transaction"), push = path.join(husky.proj, "pre-push");
  if (tracked(rt)) die(`${rt} is a hook the repository tracks: the guard cannot add its reference-transaction there without changing it`, 1);
  if (state("reference-transaction") === "foreign" && fs.existsSync(chainOf(dir, "reference-transaction"))) {
    die(`${rt} and ${chainOf(dir, "reference-transaction")} are both another tool's hooks and differ: keep one, then install again`, 1);
  }
  if (["foreign", "replaced"].includes(state("reference-transaction"))) {
    fs.renameSync(rt, chainOf(dir, "reference-transaction"));
    say(`kept ${rt} as ${chainOf(dir, "reference-transaction")}; it runs after the guard's check`);
  }
  keepAside("reference-transaction");
  write(rt, read(path.join(TPL, "reference-transaction"))!, 0o755);
  say(`installed ${rt}`);
  const mine = ["missing", "ok", "stale"].includes(state("pre-push", husky.proj));
  if (mine) {
    keepAside("pre-push", husky.proj);
    write(push, read(path.join(TPL, "pre-push"))!, 0o755);
    say(`installed ${push} (the project has no pre-push of its own; not tracked)`);
  }
  write(copy, read(path.join(TPL, "pre-push"))!, 0o755);
  write(rcFile, block(read(rcFile) ?? "", RC));
  say(`installed ${copy}, run before the project's own pre-push by the agent-kit block in ${rcFile}`);
  // the guard's files in the work tree stay out of git status through the repository's own exclude file
  const hide = [rt, ...(mine ? [push] : [])].filter((f) => git("check-ignore", "-q", "--", path.relative(top, f)).status !== 0);
  const lines = read(exclude)?.match(new RegExp(`${BEGIN}\\n([\\s\\S]*?)${END}`))?.[1].split("\n").filter(Boolean) ?? [];
  const all = [...new Set([...lines, ...hide.map((f) => `/${path.relative(top, f)}`)])];
  if (all.length) write(exclude, block(read(exclude) ?? "", [BEGIN, ...all, END].join("\n")));
  if (!path.isAbsolute(git("config", "--get", "core.hooksPath").stdout.trim())) {
    say(`core.hooksPath is relative, so each worktree runs hooks from its own folder: run ak-branch-guard install in each worktree that should be guarded`);
  }
  unsetKey();
  for (const n of names) if (git("config", "--local", "--add", KEY, n).status !== 0) die(`git config --add ${KEY} ${n} failed`, 1);
  say(`protected: ${names.join(" ")}`);
  process.exit(0);
}
if (elsewhere) {
  // the two folders the guard cannot use: one that serves other repositories, one the repository tracks
  const scope = git("config", "--show-scope", "--get", "core.hooksPath").stdout.split("\t")[0]?.trim();
  if (scope && scope !== "local" && scope !== "worktree") {
    die(`core.hooksPath is set in the ${scope} git config (${dir}), a folder that serves other repositories too; set it in this repository (git config --local core.hooksPath <folder>) or unset it, then install again`, 1);
  }
  const rel = path.relative(top, dir);
  const inside = rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  if (inside && HOOKS.some((h) => git("check-ignore", "-q", path.join(dir, h)).status !== 0)) {
    die(`core.hooksPath ${dir} is inside the repository and git does not ignore it: installing there would change files the repository tracks; ignore that folder (as husky's .husky/_ is) or move the hooks out, then install again`, 1);
  }
}
const clash = HOOKS.filter((h) => ["foreign", "replaced"].includes(state(h)) && fs.existsSync(chainOf(dir, h)) && read(path.join(dir, h)) !== read(chainOf(dir, h)));
if (clash.length) {
  die(clash.map((h) => `${path.join(dir, h)} and ${chainOf(dir, h)} are both another tool's hooks and differ`).join("; ") + ": keep the one git should run after the guard as <hook>.ak-chain, remove the other, then install again", 1);
}
fs.mkdirSync(dir, { recursive: true });
for (const h of HOOKS) {
  const f = path.join(dir, h);
  if (["foreign", "replaced"].includes(state(h))) {
    // never lost: the hook that was here runs after the guard's check, with the same arguments and stdin
    fs.renameSync(f, chainOf(dir, h));
    say(`kept ${f} as ${chainOf(dir, h)}; it runs after the guard's check`);
  }
  keepAside(h);
  fs.copyFileSync(path.join(TPL, h), `${f}.ak-new`);
  fs.chmodSync(`${f}.ak-new`, 0o755);
  fs.renameSync(`${f}.ak-new`, f); // one step: git never runs a half-written hook
  say(`installed ${f}`);
}
if (elsewhere && !path.isAbsolute(git("config", "--get", "core.hooksPath").stdout.trim())) {
  say(`core.hooksPath is relative, so each worktree runs hooks from its own folder: run ak-branch-guard install in each worktree that should be guarded`);
}
unsetKey();
for (const n of names) if (git("config", "--local", "--add", KEY, n).status !== 0) die(`git config --add ${KEY} ${n} failed`, 1);
say(`protected: ${names.join(" ")}`);

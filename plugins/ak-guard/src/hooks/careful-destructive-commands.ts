// ak-guard hook check careful-destructive-commands (hooks/main.mjs PreToolUse careful-destructive-commands)
// event: PreToolUse matcher: Bash decisions: deny|ask|pass fails: open
// writes: none network: none switch: hooks.destructiveCommands hooks.attribution hooks.devServers
// Asks on recursive rm, history rewrites, stopping a process this session did not start, destructive SQL, infrastructure deletes (cluster, container volume, infrastructure-as-code, cloud CLI, service stop; one ask per line), destructiveCommands (strict: hook skips, publish) outside own worktree/temp; denies devServers; attribution: denies attribution trailers, gh pr merge with no body, glab mr merge with no message.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  abspath,
  akConfig,
  ask as plainAsk,
  at,
  branches,
  branchMatch,
  deny,
  git,
  grepE,
  hookMode,
  loadConfig,
  onPath,
  ownPid,
  type Payload,
  type Result,
  run,
  shellPwd,
  text,
} from "../lib.ts";
import { attributed, cmdName, gitArgs, isGit, prefixRe, pushDests, read, readlinkF, realpath, type Run, scratch, type ShWord, under } from "../shell.ts";

const lines = (s: string): string[] => s.split("\n");
const out = (r: { status: number | null; stdout: string }): string | undefined => (r.status === 0 ? r.stdout.replace(/\n+$/, "") : undefined);
const gitIn = (dir: string, ...args: string[]) => out(git(["-C", dir, ...args]));
// list(cfg, ...keys): the items (an object's values) at cfg.<keys>, one string per line (null and false dropped).
const list = (cfg: unknown, ...keys: string[]): string[] => {
  const v = at(cfg, ...keys);
  const vals = Array.isArray(v) ? v : v !== null && typeof v === "object" ? Object.values(v) : [];
  return vals.flatMap((x) => (x === null || x === false ? [] : lines(text(x))));
};
const base = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const SQL = /^(psql|mysql|mariadb|sqlite3|sqlcmd|duckdb|clickhouse-client)$/;

// INFRA: the infrastructure deletes that ask with no config, one row per tool and verb. A run matches a row when the
// tool (lowercased basename, any word position) is followed by its need word, then its verb (on word boundaries, any
// case: a delete word off the verb position still asks), and its flag anywhere after the tool. A word holding
// whitespace is a quoted mention, never read. The ask names table words only (no option value reaches it).
type Cat = "cluster" | "volume" | "iac" | "cloud" | "service";
type Row = { cat: Cat; tool: string; need?: string; verb: RegExp; flag?: RegExp; name?: string; safer?: string };
// a dot joins a word too: `terraform apply destroy.tfplan` names a file, not the verb
// (join: more characters that join a word: for helm, a verb next to = is a --set value, `--set del=1`)
const V = (v: string, join = ""): RegExp => new RegExp(`(^|[^A-Za-z0-9_.${join}-])(${v})([^A-Za-z0-9_.${join}-]|$)`, "i");
const VOLUMES = /^(-[A-Za-z]*v[A-Za-z]*|--volumes)$/;
const RECURSIVE = /^(-[A-Za-z]*[rR][A-Za-z]*|--recursive)$/;
const INFRA: Row[] = [
  { cat: "cluster", tool: "kubectl", verb: V("delete"), name: "kubectl delete", safer: "kubectl delete --dry-run=server" },
  { cat: "cluster", tool: "helm", verb: V("uninstall|delete|del|un", "="), safer: "helm get manifest" },
  { cat: "volume", tool: "docker", need: "volume", verb: V("rm|remove|prune") },
  { cat: "volume", tool: "docker", need: "compose", verb: V("down"), flag: VOLUMES, name: "docker compose down -v" },
  { cat: "volume", tool: "docker-compose", verb: V("down"), flag: VOLUMES, name: "docker-compose down -v" },
  { cat: "iac", tool: "terraform", verb: V("destroy"), safer: "terraform plan -destroy" },
  { cat: "iac", tool: "tofu", verb: V("destroy"), safer: "tofu plan -destroy" },
  { cat: "iac", tool: "pulumi", verb: V("destroy"), safer: "pulumi destroy --preview-only" },
  { cat: "cloud", tool: "aws", need: "s3", verb: V("rm"), flag: /^--recursive$/ },
  { cat: "cloud", tool: "aws", need: "s3", verb: V("rb"), flag: /^--force$/ },
  { cat: "cloud", tool: "aws", verb: V("(delete|terminate)-[A-Za-z0-9-]*") },
  { cat: "cloud", tool: "gcloud", verb: V("delete") },
  { cat: "cloud", tool: "gcloud", need: "storage", verb: V("rm"), flag: RECURSIVE },
  { cat: "cloud", tool: "gsutil", verb: V("rm"), flag: RECURSIVE },
  { cat: "cloud", tool: "az", verb: V("delete(-batch)?") },
  { cat: "service", tool: "systemctl", verb: V("stop"), safer: "systemctl status" },
  { cat: "service", tool: "launchctl", verb: V("bootout|unload"), safer: "launchctl print" },
  { cat: "service", tool: "brew", need: "services", verb: V("stop"), name: "brew services stop", safer: "brew services list" },
];
const TOOLS = new Set(INFRA.map((r) => r.tool));
// The cloud CLIs name their subcommand words (aws ec2 terminate-instances). Every option before the verb counts as
// taking the next word (--profile acme-prod, --color on): a flag then costs a subcommand word, never leaks a value.
const NAMED = new Set(["aws", "gcloud", "az"]);
// The category sentences (number-neutral; <cmds> joined with ", ", <safer> one per matched tool joined with " or ").
const SENTENCE: Record<Cat, (cmds: string, safer: string) => string> = {
  cluster: (c, s) => `This deletes cluster resources and the data in them (${c}), and nothing here undoes it: check the cluster context and namespace; ${s} shows what it would delete.`,
  volume: (c) => `This deletes container volumes and the data in them (${c}), and nothing here undoes it: check which volumes; \`docker volume ls\` shows them, and \`docker compose down\` without \`-v\` keeps the data.`,
  iac: (c, s) => `This deletes the infrastructure its state manages (${c}), and nothing here undoes it: check the workspace or stack; ${s} shows what it would delete.`,
  cloud: (c) => `This deletes cloud resources in the account this CLI is signed in to (${c}), and nothing here undoes it: check the account, project or region and the target; a \`describe\` or \`list\` call shows the target first.`,
  service: (c, s) => `This stops a service on this host for everyone who uses it (${c}), and nothing here starts it again: check the host and the service; ${s} shows its state.`,
};

// prefixRegex(prefix): a listed command prefix as a pattern; undefined where grep -E would reject it (no match).
const prefixRegex = (prefix: string): RegExp | undefined => {
  try {
    return new RegExp(prefixRe(prefix));
  } catch {
    return undefined;
  }
};

// infraHits(w): the rows a run's words match, in order of the tool word, each with the name it shows. Each tool is read
// once per run, from its first word to the run's end (a long line of repeats stays linear).
function infraHits(w: string[]): { row: Row; name: string }[] {
  const hits: { row: Row; name: string }[] = [];
  const seen = new Set<string>();
  const plain = (j: number): boolean => !/\s/.test(w[j]);
  for (let k = 0; k < w.length; k++) {
    const tool = base(w[k]).toLowerCase();
    if (!plain(k) || !TOOLS.has(tool) || seen.has(tool)) continue;
    seen.add(tool);
    for (const row of INFRA) {
      if (row.tool !== tool) continue;
      let j = k + 1;
      if (row.need) {
        while (j < w.length && !(plain(j) && w[j].toLowerCase() === row.need)) j++;
        j++;
      }
      let m: RegExpExecArray | null = null;
      for (; j < w.length && !(plain(j) && (m = row.verb.exec(w[j]))); j++);
      if (!m || (row.flag && !w.slice(k + 1).some((x, i) => plain(k + 1 + i) && row.flag?.test(x)))) continue;
      if (tool === "kubectl") {
        // the last --dry-run word decides: bare, =server and =client delete nothing
        const dry = w.findLast((x) => /^--dry-run(=|$)/.test(x));
        if (dry !== undefined && /^--dry-run(=(server|client))?$/.test(dry)) continue;
      }
      // a preview deletes nothing: the safer form the ask names must itself pass
      if (tool === "pulumi" && w.slice(k + 1).includes("--preview-only")) continue;
      const verb = m[2].toLowerCase();
      let name = row.name ?? [tool, row.need, verb].filter(Boolean).join(" ");
      if (NAMED.has(tool)) {
        const words = [tool];
        for (let i = k + 1; i < j; i++) {
          if (!w[i].startsWith("-")) words.push(w[i]);
          else if (!w[i].includes("=")) i++;
        }
        words.push(verb);
        name = words.length <= 4 && words.every((x) => /^[a-z][a-z0-9-]*$/.test(x)) ? words.join(" ") : `${tool} ${verb}`;
      }
      hits.push({ row, name });
    }
  }
  return hits;
}

// gitCalls(runs): each `git` word (any position: `sudo -u x git`, `find -exec git`, `xargs git`), its global options
// skipped, with a subcommand the checks read, once per subcommand and command (a later `git push` in the same command
// reads a suffix of the first one's words), so a long run of git words stays linear.
const CHECKED = /^(push|reset|checkout|switch|stash|restore|filter-repo|filter-branch|reflog|gc|update-ref|clean|commit|merge|rebase|am|cherry-pick|revert|pull)$/;
type GitCall = { sub: string; args: string[] };
function gitCalls(runs: Run[]): GitCall[] {
  const calls: GitCall[] = [];
  for (const r of runs) {
    const w = r.w.map((y) => y.v);
    const seen = new Set<string>();
    for (let k = 0; k < w.length; k++) {
      if (!isGit(w[k])) continue;
      let i = k + 1;
      for (; i < w.length && w[i].startsWith("-"); i++) if (/^(-[Cc]|--(git-dir|work-tree|namespace))$/.test(w[i])) i++;
      const sub = w[i] ?? "";
      if (!CHECKED.test(sub) || seen.has(sub)) continue;
      seen.add(sub);
      calls.push({ sub, args: w.slice(i + 1) });
    }
  }
  return calls;
}
// rmRecursive(w): a word `rm` (any path) whose options (the words after it starting with -) hold -r/-R/--recursive.
const rmRecursive = (w: string[]): boolean =>
  w.some((x, k) => {
    if (base(x) !== "rm") return false;
    for (let j = k + 1; j < w.length && w[j].startsWith("-"); j++) if (/^-[a-zA-Z]*[rR]/.test(w[j]) || w[j] === "--recursive") return true;
    return false;
  });

export default function carefulDestructiveCommands(p: Payload): Result | undefined {
  // lead: the infrastructure sentences, set below; every careful ask after it opens with them (one ask per line)
  let lead = "";
  const ask = (r: string): Result => plainAsk(lead ? `[careful] ${lead} ${r.replace(/^\[careful\] /, "")}` : r);
  const command = text(at(p, "tool_input", "command"));
  const cwd = text(at(p, "cwd"));
  if (!command) return;
  const start = cwd || shellPwd();

  // One reading (shell.ts read()): every simple command, typed, in a $(…) or in the code handed to a shell, with its
  // dir. A heredoc body is data unless fed to a shell. The scan text has one command per line; quoted text with
  // blanks in it (a commit message) stays one word, its blanks \x03, so no pattern reads it as commands, but for a
  // SQL client's arguments, which are SQL.
  const reading = read(command, start);
  const runs = reading.runs;
  const words = runs.map((r) => r.w.map((y) => y.v));
  const runLines = runs.map((r) => (r.w.some((y) => SQL.test(base(y.v))) ? r.w.map((y) => y.v) : r.w.map((y) => y.v.replace(/\s/g, "\x03"))).join(" "));
  const scan = runLines.join("\n");
  const has = (re: RegExp): boolean => grepE(scan, re);
  const hasPrefix = (prefix: string): boolean => {
    const re = prefixRegex(prefix);
    return re !== undefined && has(re);
  };
  const calls = gitCalls(runs);

  const L = loadConfig(start);
  const cfg = L.config;
  if (hookMode("devServers", L).mode !== "off") {
    for (const prefix of list(cfg, "guardrails", "devServers", "commands")) {
      if (!prefix || !hasPrefix(prefix)) continue;
      const ports = list(cfg, "guardrails", "devServers", "ports").join(", ");
      return deny(
        `Only the user starts dev servers (\`${prefix}\`${ports ? `; theirs listen on ${ports}` : ""}). A second instance can displace the running one. Verify with the project's checks or read-only calls to the running server instead.`,
      );
    }
  }

  const dc = hookMode("destructiveCommands", L).mode;
  const attribution = hookMode("attribution", L).mode === "on";
  if (dc === "off" && !attribution) return;

  if (reading.deep)
    return ask(
      "[careful] This command nests shells or substitutions deeper than the guard reads (3 shells, 8 substitutions). Run the inner command directly so its effect can be checked.",
    );

  // --- Infrastructure deletes and the project's guardrails.destructiveCommands: one lead for every later ask ---
  const covered = new Set<number>(); // runs an INFRA row matched
  if (dc !== "off") {
    const cmds = new Map<Cat, string[]>(); // category -> names, both in order of first match
    const safer: Partial<Record<Cat, string[]>> = {};
    runs.forEach((r, i) => {
      for (const { row, name } of infraHits(r.w.map((y) => y.v))) {
        covered.add(i);
        const names = cmds.get(row.cat) ?? [];
        if (!names.includes(name)) names.push(name);
        cmds.set(row.cat, names);
        const s = (safer[row.cat] ??= []);
        if (row.safer && !s.includes(row.safer)) s.push(row.safer);
      }
    });
    const tick = (xs: string[]): string[] => xs.map((x) => `\`${x}\``);
    const parts = [...cmds].map(([cat, names]) => SENTENCE[cat](tick(names).join(", "), tick(safer[cat] ?? []).join(" or ")));
    // a listed prefix joins with its own sentence, unless every run it matches is an infrastructure delete already named
    for (const prefix of list(cfg, "guardrails", "destructiveCommands")) {
      const re = prefix ? prefixRegex(prefix) : undefined;
      if (!re) continue;
      const on = runLines.flatMap((l, i) => (grepE(l, re) ? [i] : []));
      if (on.some((i) => !covered.has(i))) parts.push(`\`${prefix}\` is in this project's guardrails.destructiveCommands.`);
    }
    lead = parts.join(" ");
  }

  // --- Attribution in commit, merge and PR text (hooks.attribution; deny: no Co-authored-by of any kind) ---
  if (attribution) {
    const R = String.raw`(\s+(-R|--repo)(=|\s+)[^\s]*)?`; // -R may precede the subcommand
    const forgeRe = new RegExp(
      String.raw`(^|[^A-Za-z0-9_.-])(gh\s+pr${R}\s+(merge|create|edit)|glab\s+mr${R}\s+(merge|accept|create|update))(\s|$)`,
    );
    const isMsg = (c: GitCall): boolean => c.sub === "commit" || c.sub === "merge";
    const segs = lines(scan);
    // shortcut: the whole command (heredocs included) is the message text once it holds a commit, merge or PR
    // command; an unrelated text with such a line in the same command denies too.
    if (calls.some(isMsg) || segs.some((l) => forgeRe.test(l))) {
      let hit = attributed(command);
      // message files: -F/--file/--body-file/--description-file of those commands, stdin (`< file`), `cat file`
      const files: string[] = [];
      for (const r of runs) {
        const w = r.w.map((y) => y.v);
        if (forgeRe.test(w.join(" ")) || gitCalls([r]).some(isMsg))
          for (let k = 0; k < w.length; k++) {
            const m = /^(-F|--file|--body-file|--description-file)(=(.*))?$/.exec(w[k]);
            if (m) files.push(m[2] ? m[3] : (w[++k] ?? ""));
          }
        for (const { op, t } of r.redirs) if (op === "<") files.push(t.v);
        if (cmdName(r) === "cat") files.push(...w.slice(w.findIndex((x) => base(x) === "cat") + 1).filter((x) => !x.startsWith("-")));
      }
      for (const f of files) {
        if (!f) continue;
        try {
          const fp = abspath(f, start);
          if (fs.statSync(fp).isFile() && attributed(fs.readFileSync(fp, "utf8"))) hit = true;
        } catch {
          // missing or unreadable: no message text
        }
      }
      if (hit)
        return deny(
          '[careful] This message carries an attribution line (a Co-authored-by: trailer or a "Generated with" line). No Co-authored-by trailer of any kind (human or AI) and no tool attribution in commit, merge or PR text: remove the line and run the command again.',
        );
    }
    // gh's -m is --merge, not a message; without --body GitHub writes the body from the repo default.
    if (
      segs
        .filter((l) => new RegExp(String.raw`(^|[^A-Za-z0-9_.-])gh\s+pr${R}\s+merge(\s|$)`).test(l))
        .filter((l) => /\s(--squash|--merge|-[dmrs]*[ms][dmrs]*)([^A-Za-z0-9_-]|$)/.test(l))
        .some((l) => !/\s(--body(-file)?([^A-Za-z0-9_-]|$)|-[dmrs]*[bF])/.test(l))
    )
      return deny(
        '[careful] gh pr merge --squash/--merge without a body lets GitHub write the commit body from the repository default, which can list the commits with Co-authored-by trailers. Pass an explicit body: --body-file <path> or --body "..." (merge-pr skill Step 4).',
      );
    // glab mr merge (alias accept): -m is --message (gh's is --merge), -d --remove-source-branch. Without --message glab
    // writes the MR title alone; a squash message GitLab writes comes from the project's template (Co-authored-by).
    const glabMerge = segs
      .filter((l) => new RegExp(String.raw`(^|[^A-Za-z0-9_.-])glab\s+mr${R}\s+(merge|accept)(\s|$)`).test(l))
      .filter((l) => !/\s(-h|--help)(\s|$)/.test(l));
    if (glabMerge.some((l) => !/\s(--message([=\s]|$)|-[dsry]*m)/.test(l)))
      return deny(
        '[careful] glab mr merge without --message writes the MR title alone as the merge commit message, without the See merge request line ak-roadmap reads; the kit\'s merge messages are always explicit. Pass an explicit message: --message "..." (-m).',
      );
    if (
      glabMerge
        .filter((l) => /\s(--squash([=\s]|$)|-[dry]*s)/.test(l))
        .filter((l) => !/\s(--squash|-[dry]*s)=false(\s|$)/.test(l))
        .some((l) => !/\s--squash-message([=\s]|$)/.test(l))
    )
      return deny(
        '[careful] glab mr merge --squash without --squash-message lets GitLab write the squash commit message from the project\'s template, which can carry Co-authored-by trailers. Pass an explicit one: --squash-message "<title> (!<n>)...".',
      );
  }

  if (dc === "off") return;
  const strict = dc === "strict";

  // --- The agent's own scope ---
  // A linked worktree (never the primary checkout) on a branch outside git.branches.protected is the agent's own:
  // recursive rm and working-tree resets inside it pass, and so does recursive rm in its temp dirs. Shared git state
  // (refs, reflog, objects, remote) still asks. Every target must resolve (read(): its dir, NAME=value,
  // NAME=$(mktemp …)); an rm or git in code handed to a shell, or a command that makes a link, asks.
  const inScope = (kind: "R" | "G"): boolean => {
    if (runs.some((r) => r.code > 0 && r.w.some((y) => base(y.v) === "rm" || isGit(y.v)))) return false;
    if (runs.some((r) => r.w.some((y) => base(y.v) === "ln"))) return false;
    const own = gitIn(start, "rev-parse", "--show-toplevel") ?? start;
    // a leading `cd <dir> &&` names the worktree
    const lead = runs[0] && runs[1] && !runs[0].c.up && runs[0].w[0]?.v === "cd" && runs[1].c.sep === "&&" ? runs[1].dir : start;
    const root = lead === undefined ? "" : (ownWorktree(lead) ?? "");
    let any = false;
    for (const [k, target] of scopeRecs(runs)) {
      if (k === "X" && kind === "R") return false;
      if (k !== kind) continue;
      any = true;
      let q = target;
      if (q === undefined) return false;
      // A glob is judged by the directory it expands in, which must itself be inside.
      if (/[*?[]/.test(q)) {
        q = q.slice(0, q.search(/[*?[]/));
        if (q.includes("/")) q = q.slice(0, q.lastIndexOf("/"));
      }
      if (kind === "R" && scratch(q, own)) continue;
      const r = realpath(q);
      if (r === undefined) return false;
      if (kind === "G" ? r !== root && !under(r, root) : !under(r, root)) return false;
    }
    return any;
  };

  // --- Recursive rm ---
  if (words.some(rmRecursive)) {
    // Safe exception: every recursive rm on the line is a typed `rm` naming only build artifacts, relative to a dir
    // at or below the session's (`rm -rf node_modules && npm ci`).
    const artifacts = (r: Run): boolean => {
      const k = r.w.findIndex((y) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(y.v));
      if (r.code > 0 || r.w[k]?.v !== "rm" || r.dir === undefined || (r.dir !== start && !under(r.dir, start))) return false;
      const targets = r.w.slice(k + 1).filter((y) => !y.v.startsWith("-"));
      return (
        targets.length > 0 &&
        targets.every((y) => {
          // Relative only: an absolute, ~ or $VAR path named build/ or .cache/ can be anywhere (~/.cache).
          if (y.x || /^[/~$]/.test(y.v)) return false;
          const s = `/${y.v.replace(/\/$/, "")}/`;
          return (
            !s.includes("/../") &&
            /\/(node_modules|dist|\.turbo|\.nuxt|\.next|\.svelte-kit|\.output|coverage|\.nyc_output|\.cache|\.parcel-cache|build|target|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache)\//.test(s)
          );
        })
      );
    };
    // the exception skips only this ask: the rest of the line still meets every later check. A run the lead names
    // (aws s3 rm --recursive, gsutil rm -r) is no file rm: its words, option values included, stay out of the reason.
    if (!runs.filter((r, i) => !covered.has(i) && rmRecursive(r.w.map((y) => y.v))).every(artifacts) && !inScope("R"))
      return ask(
        `[careful] Recursive rm detected: \`${command}\`. Confirm the targets are correct and state a one-line rollback (e.g. restorable from git/backup) before proceeding.`,
      );
  }

  // --- Git history / working-tree destroyers ---
  // Read from the git commands' words (gitCalls): a quoted, escaped or $'…' word is its value (`git checkout -- "."`,
  // `\.`, `$'.'`); quoted text with blanks (a commit message) is one word, never a flag.
  const hit = (sub: RegExp, f: (a: string[]) => boolean): boolean => calls.some((c) => sub.test(c.sub) && f(c.args));
  // checkout/restore of every path: `.`, `./`, `:/` or `*` among its words (after options, a tree-ish, --); restore
  // --staged without --worktree only unstages.
  const discards = (a: string[], restore: boolean): boolean =>
    a.some((w) => /^(\.\/?|:\/|\*)$/.test(w)) &&
    (!restore || !a.some((w) => /^(--staged|-[A-Za-z]*S[A-Za-z]*)$/.test(w)) || a.some((w) => /^(--worktree|-[A-Za-z]*W[A-Za-z]*)$/.test(w)));
  // --mirror force-updates (and deletes) every remote ref. A force push to the agent's own branch passes (ownPush).
  if (hit(/^push$/, forcePush) && !ownPush(runs))
    return ask(
      "[careful] git push --force rewrites remote history, here of a protected branch, every branch, or one not named literally. Force-pushing your own branch passes when named: git push --force origin HEAD:<your-branch>. Otherwise use --force-with-lease if you must, and confirm the branch.",
    );
  if (hit(/^reset$/, (a) => a.some((w) => /^--hard([^A-Za-z0-9_-]|$)/.test(w))) && !inScope("G"))
    return ask("[careful] git reset --hard discards local changes irrecoverably. Confirm nothing uncommitted is needed.");
  if (calls.some((c) => /^(checkout|restore)$/.test(c.sub) && discards(c.args, c.sub === "restore")) && !inScope("G"))
    return ask("[careful] Discarding ALL uncommitted working-tree changes. Confirm nothing in progress is lost.");
  // filter-branch with no rev-list arguments rewrites only the current branch; filter-repo, all refs.
  if (hit(/^filter-repo$/, () => true) || hit(/^filter-branch$/, (a) => a.includes("--") || !inScope("G")))
    return ask(
      "[careful] git filter-branch / filter-repo rewrites every matching commit (new hashes, filter-repo drops the remote). Confirm the branch and that a backup or the reflog keeps the old history.",
    );
  if (hit(/^reflog$/, (a) => a[0] === "expire"))
    return ask("[careful] git reflog expire drops the reflog, the only way back to reset or rebased-away commits. Confirm nothing needs recovering.");
  if (hit(/^gc$/, (a) => a.some((w, j) => /^--prune=(now|all)$/.test(w) || (w === "--prune" && /^(now|all)$/.test(a[j + 1] ?? "")))))
    return ask("[careful] git gc --prune=now deletes unreachable commits at once instead of after the grace period. Confirm nothing lost needs recovering.");
  if (hit(/^update-ref$/, (a) => a.includes("-d")))
    return ask("[careful] git update-ref -d deletes a ref directly (no reflog entry, no merged check). Confirm the ref and that its commits are reachable elsewhere.");
  if (hit(/^clean$/, (a) => a.some((w) => /^(-[a-zA-Z]*f|--force)/.test(w))) && !inScope("G"))
    return ask("[careful] git clean -f deletes untracked files permanently. Confirm the scope (-n first to preview).");

  // --- Stopping a process: only the user stops one this session did not start ---
  const why = stopsForeign(runs, text(at(p, "session_id")));
  if (why)
    return ask(
      `[careful] This stops a process this session did not start (${why}). Only the user stops processes they started (a dev server, an editor's helper, another session's work): ask them first. A process this session started (its CLAUDE_CODE_SESSION_ID) stops without asking.`,
    );

  // --- Skipping the project's git hooks (strict) ---
  // git takes any unambiguous prefix: --no-veri for commit/push/rebase (--no-ver clashes with --no-verbose), --no-v
  // for am; merge/pull need the full word (--no-verify-signatures); commit -n and am -n in a flag cluster. Read word by
  // word in each simple command after git (a flag after its subcommand), so a long line stays linear.
  const skipFlag: [RegExp, RegExp][] = [
    [/^(commit|push|merge|rebase|am|cherry-pick|revert|pull)$/, /^--no-verify(=|$)/],
    [/^(commit|push|rebase)$/, /^--no-verif?(=|$)/],
    [/^am$/, /^--no-v(e(r(i(f)?)?)?)?(=|$)/],
    [/^commit$/, /^-[a-ln-zA-Z]*n[a-zA-Z]*$/],
    [/^am$/, /^-[3cikmqrsu]*n/],
  ];
  // A message or file value is no flag: `git commit -m "--no-verify"`.
  const skipsHooks = (c: GitCall): boolean => {
    const seen: RegExp[] = [];
    const w = [c.sub, ...c.args];
    for (let k = 0; k < w.length; k++) {
      if (seen.some((f) => f.test(w[k]))) return true;
      for (const [sub, f] of skipFlag) if (sub.test(w[k]) && !seen.includes(f)) seen.push(f);
      if (/^(-[a-zA-Z]*[mF]|--(message|file|author|date|template|trailer))$/.test(w[k])) k++;
    }
    return false;
  };
  if (strict && (calls.some(skipsHooks) || words.some((w) => w.some((x) => !/\s/.test(x) && /core\.hookspath/i.test(x)))))
    return ask(
      "[careful] This skips the project's git hooks (--no-verify, commit -n or core.hooksPath). Fix what the hook reports instead; confirm only if the user wants the hooks skipped.",
    );

  // --- Switching branches over uncommitted changes, and the shared stash list ---
  // checkout -f / switch --discard-changes (-f) throw the changes away: they pass in the agent's own scope, as
  // checkout . does. Every worktree of a repository shares one stash list: clearing it asks everywhere.
  // Options are read up to `--`; the value of -b/-B/-c/-C/--orphan (a branch name such as `fix-f`) is no flag.
  const forces = (a: string[], discard: boolean): boolean => {
    for (let j = 0; j < a.length && a[j] !== "--"; j++) {
      if (/^(-[bBcC]|--orphan)$/.test(a[j])) j++;
      else if (a[j] === "--force" || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a[j]) || (discard && a[j] === "--discard-changes")) return true;
    }
    return false;
  };
  if ((hit(/^checkout$/, (a) => forces(a, false)) || hit(/^switch$/, (a) => forces(a, true))) && !inScope("G"))
    return ask(
      "[careful] git checkout -f / git switch --discard-changes throws away the uncommitted changes in this checkout. Confirm nothing in progress is lost, or do it in your own worktree.",
    );
  if (hit(/^stash$/, (a) => a[0] === "clear"))
    return ask(
      "[careful] git stash clear drops every stash entry, and all worktrees of this repository share one stash list (other sessions' work too). Drop only your own entry (git stash drop <ref>), or confirm with the user.",
    );

  // --- Publish (strict) ---
  if (strict && has(/(^|[^A-Za-z0-9_.-])(npm|pnpm|yarn)[^;&|]*\spublish([^A-Za-z0-9_-]|$)/))
    return ask(
      "[careful] This deletes data or publishes for everyone (`docker compose down -v`, `docker volume rm/prune`, `kubectl delete`, `npm publish`), and nothing here undoes it. Confirm the target and that the user wants it now.",
    );

  // --- Destructive SQL (SQL client one-liners, migration scripts run ad hoc) ---
  // TRUNCATE before an option is the truncate command (`truncate -s 0 app.log`), which empties a file: no SQL
  if (has(/(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE(\s+[^\s-]|\s+$))/i))
    return ask("[careful] Destructive SQL (DROP/TRUNCATE) detected. Confirm the target database — it may be production.");

  // --- The infrastructure deletes and listed commands alone (the lead) ---
  if (lead) return ask("[careful] Confirm the target and that the user wants it run now.");
}

// scopeRecs(runs): ["R", path] per rm -r target (git rm too), ["G", dir] per git command, ["X"] for an rm run through
// another command (xargs, find -exec, sudo); undefined where a path or dir is unknown.
function scopeRecs(runs: Run[]): [string, string | undefined][] {
  // rel(dir, word): the word as a path from that dir
  const rel = (d: string | undefined, y: ShWord): string | undefined =>
    y.x ? undefined : /^(\/|@TMP@)/.test(y.v) ? y.v : d === undefined ? undefined : `${d}/${y.v}`;
  const recs: [string, string | undefined][] = [];
  let genv = false;
  for (const r of runs) {
    let k = 0;
    while (k < r.w.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(r.w[k].v) || /^(command|env|exec|time|nohup|then|do|else|if|while|until|export|local|readonly|declare|[{}!])$/.test(r.w[k].v))) {
      if (/^GIT_(DIR|WORK_TREE|COMMON_DIR)=/.test(r.w[k].v)) genv = true;
      k++;
    }
    const cmd = base(r.w[k]?.v ?? "");
    const a = r.w.slice(k + 1);
    if (cmd === "rm") {
      if (a.some((y) => /^-[a-zA-Z]*[rR]/.test(y.v) || y.v === "--recursive")) {
        let dd = false;
        for (const y of a) {
          if (!dd && y.v === "--") dd = true;
          else if (dd || !y.v.startsWith("-")) recs.push(["R", rel(r.dir, y)]);
        }
      }
    } else if (isGit(cmd)) {
      let d = genv ? undefined : r.dir;
      let j = 0;
      for (; j < a.length; j++) {
        if (a[j].v === "-c") {
          j++;
          continue;
        }
        if (a[j].v === "-C" && j < a.length - 1) {
          d = rel(d, a[++j]);
          continue;
        }
        if (/^--(git-dir|work-tree)/.test(a[j].v)) d = undefined;
        if (!a[j].v.startsWith("-")) break;
      }
      recs.push(["G", d]);
      if (a[j]?.v === "rm") for (const y of a.slice(j + 1)) if (!y.v.startsWith("-")) recs.push(["R", rel(d, y)]);
    } else if (a.some((y) => y.v === "rm" || y.v.endsWith("/rm"))) recs.push(["X", ""]);
  }
  return recs;
}

// forcePush(args): a git push's arguments force it (--force, -f in a cluster, a +refspec, --mirror).
const forcePush = (a: string[]): boolean => a.some((w) => w === "--force" || w === "--mirror" || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(w) || /^\+./.test(w));

// ownPush(runs): every force push on the line writes only literal branches outside the protected ones (git.branches.protected
// and .development/.production; none set: main, master, develop and the remote's default branch), e.g. a reused probe branch.
// --mirror, --all/--branches, --tags, a tag, a * refspec, an unresolved destination or dir, and a bare push without a
// current branch do not count.
function ownPush(runs: Run[]): boolean {
  for (const r of runs) {
    for (let k = 0; k < r.w.length; k++) {
      if (!isGit(r.w[k].v)) continue;
      const g = gitArgs(r.w, k, r.dir ?? "$DIR", (p, from) => abspath(p, from));
      const args = r.w.slice(g.i + 1).map((y) => y.v);
      if (g.sub !== "push" || !forcePush(args)) continue;
      if (g.dir.includes("$") || args.some((a) => a === "--tags" || a === "--follow-tags")) return false;
      const set = branches(akConfig(g.dir)).names;
      const head = gitIn(g.dir, "symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD")?.replace(/^origin\//, "");
      const prot = set.length ? set : ["main", "master", "develop", ...(head ? [head] : [])];
      const { dsts, all } = pushDests(
        args,
        () => gitIn(g.dir, "symbolic-ref", "--short", "-q", "HEAD") ?? "",
        (b) => gitIn(g.dir, "rev-parse", "--abbrev-ref", "--symbolic-full-name", `${b}@{push}`)?.replace(/^[^/]*\//, "") ?? b,
      );
      const tag = (b: string) => b.startsWith("refs/tags/") || gitIn(g.dir, "show-ref", "--verify", "-q", `refs/tags/${b}`) !== undefined;
      if (all || !dsts.length || dsts.some((b) => !b || /[$`]/.test(b) || branchMatch(b, prot) || tag(b))) return false;
    }
  }
  return true;
}

// ownWorktree(dir): the real top of the linked worktree holding dir when its branch is not protected (git.branches.protected
// and .development/.production; none set: main, master, develop).
function ownWorktree(dir: string): string | undefined {
  const top = gitIn(dir, "rev-parse", "--show-toplevel");
  const gd = gitIn(dir, "rev-parse", "--absolute-git-dir");
  const cd = gitIn(dir, "rev-parse", "--git-common-dir");
  if (top === undefined || gd === undefined || cd === undefined) return;
  const common = readlinkF(path.resolve(dir, cd));
  if (common === undefined || readlinkF(gd) === common) return;
  const br = gitIn(dir, "symbolic-ref", "--short", "-q", "HEAD") ?? "";
  const prot = branches(akConfig(dir)).names.filter(Boolean);
  if (branchMatch(br, prot.length ? prot : ["main", "master", "develop"])) return;
  return readlinkF(top);
}

// stopAt(w): where a command stops processes: the index of its kill, pkill, killall or fuser -k word after NAME=value
// words, reserved words and the wrappers sudo, env, timeout, nohup, nice, find -exec, xargs and parallel (via: the one
// that feeds it its targets); undefined when it stops none. Any other first word (echo, grep) is no stop.
const WRAP: Record<string, RegExp> = {
  sudo: /^-[ugCDhprtUTR]$/,
  env: /^-[uCS]$/,
  timeout: /^-[sk]$/,
  nohup: /^$/,
  nice: /^-n$/,
  xargs: /^-[IdEaLnPs]$/,
  parallel: /^$/,
};
const RESERVED = /^([A-Za-z_][A-Za-z0-9_]*=[\s\S]*|then|do|else|elif|if|while|until|[{}!])$/;
function stopAt(w: string[]): { k: number; via: string } | undefined {
  let via = "";
  for (let k = 0; k < w.length; ) {
    const b = base(w[k]);
    if (RESERVED.test(w[k])) k++;
    else if (/^(kill|pkill|killall)$/.test(b)) return { k, via };
    else if (b === "fuser") return w.slice(k + 1).some((x) => /^-[a-zA-Z]*k/.test(x)) ? { k, via } : undefined;
    else if (b === "find") {
      const e = w.findIndex((x, i) => i > k && /^-(exec|execdir|ok|okdir)$/.test(x));
      if (e < 0) return undefined;
      k = e + 1;
    } else if (WRAP[b]) {
      if (b === "xargs" || b === "parallel") via = b;
      for (k++; k < w.length && w[k].startsWith("-"); k++) if (WRAP[b].test(w[k])) k++;
      if (b === "env") while (k < w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[k])) k++;
      if (b === "timeout") k++; // its duration
    } else return undefined;
  }
  return undefined;
}

// stopsForeign(runs, session): why the command stops a process this session did not start, "" when it does not. A
// kill passes only when every target is a literal PID this session started (ownPid), a %job or $!; a negative or 0
// target (a process group, -1 = every process) asks. pkill and killall pass only with a literal pattern (signal and
// -f/-x/-i options) whose every pgrep match is this session's; fuser -k only when every process fuser names is. Targets
// from xargs or parallel, words with an expansion left (a plain NAME=value before it fills one in: read()) and any
// other option ask.
function stopsForeign(runs: Run[], sid: string): string {
  const foreign = (pids: string[]): string => pids.find((x) => !ownPid(x, sid)) ?? "";
  const SIGNAL = /^-([0-9]+|[A-Z][A-Z0-9+]{2,})$/;
  for (const r of runs) {
    const w = r.w;
    const at = stopAt(w.map((y) => y.v));
    if (!at) continue;
    const c = base(w[at.k].v);
    if (at.via) return `\`${at.via} ${c}\` (its targets come from another command)`;
    let aw = w.slice(at.k + 1);
    // find -exec … \; or +: the command ends there
    const end = aw.findIndex((y) => !y.x && (y.v === ";" || y.v === "+"));
    if (end >= 0) aw = aw.slice(0, end);
    const a = aw.map((y) => y.v);
    if (c === "kill") {
      // the first word may be the signal (-9, -KILL, -s KILL); -0 probes and -l lists: no stop
      if (/^-(0|l|L|-list.*|-table)$/.test(a[0] ?? "")) continue;
      let i = /^(-s|-n|--signal)$/.test(a[0] ?? "") ? 2 : a[0]?.startsWith("-") && a[0] !== "--" ? 1 : 0;
      if (a[i] === "--") i++;
      for (const y of aw.slice(i)) {
        if (y.v === "$!" || (!y.x && y.v.startsWith("%"))) continue;
        if (y.x) return `\`${y.v}\` is not a literal PID`;
        if (!/^[0-9]+$/.test(y.v) || /^0+$/.test(y.v)) return `\`kill ${y.v}\` signals a process group or every process`;
        if (foreign([y.v])) return `PID ${y.v}`;
      }
    } else if (c === "pkill" || c === "killall") {
      if (aw.some((y) => y.x)) return `\`${c}\` with a computed pattern`;
      if (a.includes("")) return `\`${c}\` with an empty pattern (it matches every process)`;
      const q: string[] = [];
      for (let i = 0; i < a.length; i++) {
        if (a[i] === "--signal") i++;
        else if (a[i].startsWith("--signal=") || SIGNAL.test(a[i])) continue;
        else if (a[i].startsWith("-") && (c === "killall" || !/^-[fxi]+$/.test(a[i]))) return `\`${c} ${a[i]}\``;
        else q.push(a[i]);
      }
      if (!onPath("pgrep")) return `\`${c}\` (no pgrep here to see its targets)`;
      const pids: string[] = [];
      for (const args of c === "killall" ? q.map((x) => ["-x", "--", x]) : [q]) {
        const res = run("pgrep", args);
        if ((res.status ?? 2) > 1) return `\`${c}\` with options pgrep cannot read`;
        pids.push(...lines(res.stdout).filter(Boolean));
      }
      const f = foreign(pids);
      if (f) return `\`${c}\` matches PID ${f}`;
    } else {
      if (aw.some((y) => y.x)) return "`fuser -k` on a computed target";
      const q = a.filter((x) => x !== "-k" && !/^-[0-9A-Z]/.test(x)).map((x) => (x.startsWith("-") ? x.replaceAll("k", "") : x));
      if (!onPath("fuser")) return "`fuser -k` (no fuser here to see its targets)";
      const f = foreign(run("fuser", q).stdout.split(/[^0-9]+/).filter(Boolean));
      if (f) return `\`fuser -k\` reaches PID ${f}`;
    }
  }
  return "";
}

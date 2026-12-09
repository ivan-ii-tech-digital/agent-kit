// ak-init-apply: settings absent (created), present with a project false value (merged, the project's value wins),
// invalid (stopped, exit 2, file byte for byte the same), an unknown bundle; .gitignore lines appended once; the
// CLAUDE.md context imports once, the user's text kept, the constitution line only with the file; --print-branches
// and --branches; and the doctor's working-branch line.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { git } from "../../scripts/lib/harness.ts";
import { check, Doc, KIT, md, parse, w } from "./_doctor.ts";

const d = new Doc();
const IA = join(KIT, "plugins", "ak-discipline", "bin", "ak-init-apply");
const ip = d.at("initproj");
const ia = (...args: string[]): string => d.exec(ip, IA, args, d.env());
const f = (rel: string): string => join(ip, rel);
const rd = (p: string): string => readFileSync(p, "utf8");
/** `$(head -n N file)` and `$(tail -n N file)` */
const head = (s: string, n: number): string => s.split("\n").slice(0, n).join("\n").replace(/\n+$/, "");
const tail = (s: string, n: number): string => s.replace(/\n$/, "").split("\n").slice(-n).join("\n").replace(/\n+$/, "");
const count = (s: string, re: RegExp): number => s.split("\n").filter((l) => re.test(l)).length;
const mode644 = (p: string): boolean => (statSync(p).mode & 0o7777) === 0o644;
const RULE = "Memory: every memory written while working on this project goes into this project's memory folder, even from a session started elsewhere; never point autoMemoryDirectory at a folder shared by several projects.";

git(d.tmp, "init", "-q", ip);
w(f(".gitignore"), "node_modules/"); // no final newline
d.out = ia("--bundles", "ak-spec");
let rc = d.rc;
d.has("init-apply: gitignore entry appended", "merged .gitignore +.agent-kit/config.local.json");
d.has("init-apply: settings created", "created .claude/settings.json");
d.has("init-apply: archive deny rule", "merged .claude/settings.json permissions.deny +Read(/docs/archive/**)");
d.has("init-apply: archive .ignore", "created docs/archive/.ignore");
d.has("init-apply: worktrees folder ignored", "merged .gitignore +.claude/worktrees/");
const s1 = parse(rd(f(".claude/settings.json")));
check("init-apply: fresh project files",
  rc === 0 && head(rd(f(".gitignore")), 2) === "node_modules/\n.agent-kit/config.local.json" &&
  isDeepStrictEqual(s1?.enabledPlugins, { "ak-core@agent-kit": true, "ak-spec@agent-kit": true, "ak-team@agent-kit": true }) &&
  s1?.env?.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS === "1" && isDeepStrictEqual(s1?.attribution, { commit: "", pr: "", sessionUrl: false }),
  `init-apply fresh (${rc}):\n${rd(f(".gitignore"))}\n${rd(f(".claude/settings.json"))}`);
check("init-apply: CLAUDE.md created with the imports, no constitution line without the file",
  rd(f("CLAUDE.md")).replace(/\n+$/, "") === `## agent-kit context imports\n\n${RULE}\n\n@.agent-kit/product.md\n@.agent-kit/stack.md`, `init-apply CLAUDE.md:\n${rd(f("CLAUDE.md"))}`);
d.out = ia("--bundles", "ak-spec");
d.has("init-apply: re-run skips the CLAUDE.md imports", "skipped CLAUDE.md context imports (present)");
d.has("init-apply: re-run skips the gitignore entry", "skipped .gitignore .agent-kit/config.local.json (already ignored)");
d.has("init-apply: re-run skips the deny rule", "skipped .claude/settings.json permissions.deny Read(/docs/archive/**) (present)");
check("init-apply: gitignore line added once", count(rd(f(".gitignore")), /config.local.json/) === 1, "init-apply: gitignore line duplicated");
// An existing CLAUDE.md keeps its text; a constitution created later goes inside the block, once.
w(f("CLAUDE.md"), "# Mine\nkeep me"); // no final newline
chmodSync(f("CLAUDE.md"), 0o644);
d.out = ia("--bundles", "");
d.has("init-apply: imports appended to an existing CLAUDE.md", "merged CLAUDE.md context imports +rule @.agent-kit/product.md @.agent-kit/stack.md");
md(ip, "docs");
w(f("docs/constitution.md"), "# C\n");
d.out = ia("--bundles", "");
d.has("init-apply: constitution line added once the file exists", "merged CLAUDE.md context imports +@docs/constitution.md");
d.out = ia("--bundles", "");
const cm = rd(f("CLAUDE.md"));
check("init-apply: CLAUDE.md text kept, block once, constitution inside it, file mode kept",
  head(cm, 2) === "# Mine\nkeep me" &&
  tail(cm, 7) === `## agent-kit context imports\n\n${RULE}\n\n@docs/constitution.md\n@.agent-kit/product.md\n@.agent-kit/stack.md` &&
  mode644(f("CLAUDE.md")) && count(cm, /^@/) === 3 && count(cm, /^## agent-kit context imports$/) === 1,
  `init-apply CLAUDE.md merge:\n${cm}`);
// The rule is added once, and merged into an old block that lacks it; a copy in .claude/CLAUDE.md counts.
d.out = ia("--bundles", "");
check("init-apply: rule added once on re-run", count(rd(f("CLAUDE.md")), /^Memory: every memory/) === 1, "init-apply: rule duplicated");
w(f("CLAUDE.md"), "# Old\n\n## agent-kit context imports\n\n@.agent-kit/product.md\n@.agent-kit/stack.md\n@docs/constitution.md\n");
d.out = ia("--bundles", "");
d.has("init-apply: rule merged into an old block", "merged CLAUDE.md context imports +rule");
check("init-apply: rule merged into an old block, above the imports",
  tail(rd(f("CLAUDE.md")), 7) === `## agent-kit context imports\n\n${RULE}\n\n@.agent-kit/product.md\n@.agent-kit/stack.md\n@docs/constitution.md`,
  `init-apply old block:\n${rd(f("CLAUDE.md"))}`);
w(f("CLAUDE.md"), "# Mine\n");
md(ip, ".claude");
w(f(".claude/CLAUDE.md"), `${RULE}\n@.agent-kit/product.md\n@.agent-kit/stack.md\n@docs/constitution.md\n`);
d.out = ia("--bundles", "");
d.has("init-apply: rule in .claude/CLAUDE.md not repeated", "skipped CLAUDE.md context imports (present)");
rmSync(f(".claude/CLAUDE.md"));
w(f("CLAUDE.md"), `# Mine\n\n- ${RULE}\n\n## agent-kit context imports\n\n@.agent-kit/product.md\n@.agent-kit/stack.md\n@docs/constitution.md\n`);
d.out = ia("--bundles", "");
d.has("init-apply: rule held as a - bullet not repeated", "skipped CLAUDE.md context imports (present)");
for (const lead of ["* ", "+ ", "  - ", "\t* "]) {
  w(f("CLAUDE.md"), `# Mine\n\n${lead}${RULE}\n\n## agent-kit context imports\n\n@.agent-kit/product.md\n@.agent-kit/stack.md\n@docs/constitution.md\n`);
  d.out = ia("--bundles", "");
  d.has(`init-apply: rule held as a ${JSON.stringify(lead)} bullet not repeated`, "skipped CLAUDE.md context imports (present)");
}
// A CRLF checkout (Git for Windows' core.autocrlf): the block is found, nothing repeated, new lines keep CRLF.
const crlf = `# Mine\r\n\r\n## agent-kit context imports\r\n\r\n${RULE}\r\n\r\n@.agent-kit/product.md\r\n@.agent-kit/stack.md\r\n`;
w(f("CLAUDE.md"), `${crlf}@docs/constitution.md\r\n`);
d.out = ia("--bundles", "");
d.has("init-apply: a CRLF CLAUDE.md is not repeated", "skipped CLAUDE.md context imports (present)");
w(f("CLAUDE.md"), crlf);
d.out = ia("--bundles", "");
d.has("init-apply: a CRLF CLAUDE.md gets only the missing line", "merged CLAUDE.md context imports +@docs/constitution.md");
check("init-apply: CRLF CLAUDE.md merged in place, CRLF kept",
  rd(f("CLAUDE.md")) === crlf.replace("@.agent-kit/product.md", "@docs/constitution.md\r\n@.agent-kit/product.md"), `init-apply CRLF:\n${JSON.stringify(rd(f("CLAUDE.md")))}`);
w(f("CLAUDE.md"), "# Mine\n");
w(f(".claude/settings.json"), '{"enabledPlugins": {"ak-team@agent-kit": false}, "attribution": {"commit": "x"}, "model": "opus"}\n');
chmodSync(f(".claude/settings.json"), 0o644);
d.out = ia("--bundles", "ak-team");
check("init-apply: settings.json keeps its file mode", mode644(f(".claude/settings.json")),
  `init-apply: settings.json mode ${(statSync(f(".claude/settings.json")).mode & 0o7777).toString(8)}`);
d.has("init-apply: merged names added keys and the kept false", "merged .claude/settings.json (added: enabledPlugins.ak-core@agent-kit, env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS); kept false, the project's value: ak-team@agent-kit");
d.has("init-apply: attribution replaced, old value shown", 'merged .claude/settings.json attribution {"commit":"","pr":"","sessionUrl":false} (was {"commit":"x"})');
const s2 = parse(rd(f(".claude/settings.json")));
check("init-apply: existing values win", s2?.enabledPlugins?.["ak-team@agent-kit"] === false && s2?.model === "opus", `init-apply merge:\n${rd(f(".claude/settings.json"))}`);
const invalid = '{"enabledPlugins": ';
w(f(".claude/settings.json"), invalid);
d.out = ia("--bundles", "");
rc = d.rc;
d.has("init-apply: invalid settings stop", "stopped .claude/settings.json is not a valid JSON object");
const dotClaude = readdirSync(f(".claude"));
check("init-apply: invalid settings untouched, exit 2, no temp file",
  rc === 2 && rd(f(".claude/settings.json")) === invalid && !dotClaude.some((n) => n.startsWith("settings.json.")),
  `init-apply invalid: rc=${rc} ${dotClaude.join(" ")}`);
d.out = ia("--bundles", "ak-nope");
if (d.rc === 2) d.has("init-apply: unknown bundle refused", "unknown bundle 'ak-nope'");
else check("init-apply: unknown bundle refused", false, `init-apply unknown bundle: rc=${d.rc}`);

// .claude/worktrees/ ignored once; --print-branches proposes the branch strategy from origin; --branches writes the
// confirmed one into config.json only when it has none.
d.out = ia("--bundles", "");
d.has("init-apply: worktrees folder already ignored", "skipped .gitignore .claude/worktrees/ (already ignored)");
check("init-apply: worktrees folder ignored once", rd(f(".gitignore")).split("\n").filter((l) => l === ".claude/worktrees/").length === 1, `init-apply worktrees ignore:\n${rd(f(".gitignore"))}`);
d.out = ia("--bundles", "", "--branches", "develop");
d.has("init-apply: no config.json, no branches written", "skipped .agent-kit/config.json git.branches (no .agent-kit/config.json)");
const bp = d.at("branchproj");
git(d.tmp, "init", "-q", "-b", "develop", bp);
git(bp, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
md(bp, ".agent-kit");
w(join(bp, ".agent-kit", "config.json"), '{"git": {"forge": "github", "branches": {"protected": ["main", "develop"]}}}\n');
const bia = (...args: string[]): string => d.exec(bp, IA, args, d.env());
d.out = bia("--print-branches");
check("init-apply: no origin, nothing proposed", d.out === "development -\nproduction -", `init-apply --print-branches without origin:\n${d.out}`);
for (const b of ["main", "develop"]) git(bp, "update-ref", `refs/remotes/origin/${b}`, "HEAD");
git(bp, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
d.out = bia("--print-branches");
check("init-apply: origin/HEAD develop proposed, main as production", d.out === "development develop\nproduction main", `init-apply --print-branches develop:\n${d.out}`);
d.out = d.run([], {}, bp);
d.has("doctor: no development branch set, the protected list names another branch first", "warn  working branch — no git.branches.development: the kit takes develop (origin/HEAD), but git.branches.protected names main first");
d.out = bia("--bundles", "", "--branches", "bad..name");
if (d.rc === 2) d.has("init-apply: an invalid branch name is refused", "invalid branch 'bad..name'");
else check("init-apply: an invalid branch name is refused", false, `init-apply bad branch: rc=${d.rc}`);
d.out = bia("--bundles", "", "--branches", "develop,main");
d.has("init-apply: the confirmed branches are written", 'merged .agent-kit/config.json git.branches {"protected":["main","develop"],"development":"develop","production":"main"}');
const bc = parse(rd(join(bp, ".agent-kit", "config.json")));
check("init-apply: git.branches merged into the git object, other keys kept, no old name written",
  isDeepStrictEqual(bc?.git, { forge: "github", branches: { protected: ["main", "develop"], development: "develop", production: "main" } }) && bc?.branchStrategy === undefined,
  `init-apply git.branches:\n${rd(join(bp, ".agent-kit", "config.json"))}`);
d.out = bia("--bundles", "", "--branches", "main");
d.has("init-apply: a development branch already set is kept", "skipped .agent-kit/config.json git.branches (present)");
w(join(bp, ".agent-kit", "config.json"), '{"branchStrategy": {"development": "develop"}}\n');
d.out = bia("--bundles", "", "--branches", "main");
d.has("init-apply: the old name present adds nothing", "skipped .agent-kit/config.json git.branches (present)");
check("init-apply: the old name present: file unchanged", rd(join(bp, ".agent-kit", "config.json")) === '{"branchStrategy": {"development": "develop"}}\n');
w(join(bp, ".agent-kit", "config.json"), '{"git": {"branches": {"development": "develop", "protected": ["main"]}}}\n');
d.out = d.run([], {}, bp);
d.has("doctor: a development branch set is ok", "ok  working branch — develop (git.branches.development)");
git(bp, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
d.out = bia("--print-branches");
check("init-apply: origin/HEAD main, no separate production", d.out === "development main\nproduction -", `init-apply --print-branches main:\n${d.out}`);
// a clone without origin/HEAD: the remote's HEAD (git ls-remote --symref) is the proposal
const origin = d.at("branchorigin.git");
git(d.tmp, "init", "-q", "--bare", "-b", "develop", origin);
git(bp, "remote", "add", "origin", origin);
git(bp, "push", "-q", "origin", "develop", "develop:main");
git(bp, "symbolic-ref", "-d", "refs/remotes/origin/HEAD");
d.out = bia("--print-branches");
check("init-apply: no origin/HEAD, the remote's HEAD proposed", d.out === "development develop\nproduction main", `init-apply --print-branches via ls-remote:\n${d.out}`);

// --- REVIEW.md from review.pathChecklists: --print-review probes, --review creates it once (create-only), each
// checklist confined to the repository; the bytes never depend on the locale. ---
const API = "# API rules\n\n- Check the caller.\n\n```sh\n# comment\n```\n\n## Auth\n\n- Tokens expire.\n";
const MIG = "- Every migration has a down step.\n";
const rvProj = (name: string, checklists?: unknown, files: Record<string, string> = {}): string => {
  const p = d.at(name);
  git(d.tmp, "init", "-q", p);
  if (checklists !== undefined) {
    md(p, ".agent-kit");
    w(join(p, ".agent-kit", "config.json"), JSON.stringify({ review: { pathChecklists: checklists } }) + "\n");
  }
  for (const [rel, text] of Object.entries(files)) {
    md(join(p, rel, ".."));
    w(join(p, rel), text);
  }
  git(p, "add", "-A"); // REVIEW.md reads only checklists git tracks
  return p;
};
const ria = (p: string, extra: Record<string, string> = {}, ...args: string[]): string => d.exec(p, IA, args, d.env(extra));
const sha = (p: string): string => createHash("sha256").update(readFileSync(p)).digest("hex");
const FOUR = { "src/api/**": "docs/review/api.md", "*.sql": "docs/review/migrations.md", "lib/_x/**": "docs/review/api.md", "a`b/**": "docs/review/migrations.md" };
const API_DEMOTED = "### API rules\n\n- Check the caller.\n\n```sh\n# comment\n```\n\n#### Auth\n\n- Tokens expire.";
const WANT = `# Review instructions\n\nWritten once by /ak-init from docs/review/api.md, docs/review/migrations.md. Edit this file; /ak-init never rewrites it.\n\n` +
  `## Changes under \`src/api/**\`\n\n${API_DEMOTED}\n\n## Changes under \`*.sql\`\n\n${MIG}\n## Changes under \`lib/_x/**\`\n\n${API_DEMOTED}\n\n` +
  `## Changes under \`\`a\`b/**\`\`\n\n${MIG}`;

const none1 = rvProj("rv-none");
const none2 = rvProj("rv-empty", {});
for (const [label, p] of [["no config", none1], ["empty pathChecklists", none2]] as const) {
  d.out = ria(p, {}, "--print-review");
  check(`init-apply: ${label}: the probe offers nothing`, d.out === "review none", d.out);
  d.out = ria(p, {}, "--bundles", "", "--review");
  d.has(`init-apply: ${label}: one skipped line`, "skipped REVIEW.md (no review.pathChecklists)");
  check(`init-apply: ${label}: no REVIEW.md, no error`, d.rc === 0 && !existsSync(join(p, "REVIEW.md")), `rc=${d.rc}`);
}

const rv = rvProj("rv-four", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
d.out = ria(rv, {}, "--print-review");
check("init-apply: the probe offers REVIEW.md with its checklists", d.out === "review offer docs/review/api.md docs/review/migrations.md", d.out);
d.out = ria(rv, {}, "--bundles", "");
d.has("init-apply: without --review an offered REVIEW.md is declined", "skipped REVIEW.md (declined)");
check("init-apply: declined writes nothing", !existsSync(join(rv, "REVIEW.md")));
d.out = ria(rv, {}, "--bundles", "", "--review");
d.has("init-apply: --review creates REVIEW.md", "created REVIEW.md");
check("init-apply: REVIEW.md has one H1, the written-once line, globs in config order in code spans, headings two down, fences kept",
  rd(join(rv, "REVIEW.md")) === WANT && !readdirSync(rv).some((n) => n.startsWith(".REVIEW.md.")), `REVIEW.md:\n${rd(join(rv, "REVIEW.md"))}`);
const h1 = sha(join(rv, "REVIEW.md"));
d.out = ria(rv, {}, "--print-review");
check("init-apply: an existing REVIEW.md is never offered again", d.out === "review exists", d.out);
d.out = ria(rv, {}, "--bundles", "", "--review");
d.has("init-apply: a re-run skips the existing REVIEW.md", "skipped REVIEW.md (exists)");
check("init-apply: the existing REVIEW.md is byte-identical after a re-run", sha(join(rv, "REVIEW.md")) === h1);

// a symlink or a folder named REVIEW.md counts as existing: nothing written through it or into it
const lk = rvProj("rv-link", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
w(d.at("elsewhere.md"), "mine\n");
symlinkSync(d.at("elsewhere.md"), join(lk, "REVIEW.md"));
d.out = ria(lk, {}, "--bundles", "", "--review");
d.has("init-apply: a REVIEW.md symlink counts as existing", "skipped REVIEW.md (exists)");
check("init-apply: the symlink target is unchanged", rd(d.at("elsewhere.md")) === "mine\n");
const fo = rvProj("rv-folder", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
md(fo, "REVIEW.md");
d.out = ria(fo, {}, "--bundles", "", "--review");
d.has("init-apply: a REVIEW.md folder counts as existing", "skipped REVIEW.md (exists)");
check("init-apply: nothing written into the REVIEW.md folder", readdirSync(join(fo, "REVIEW.md")).length === 0);

// the same bytes under two locales, a non-ASCII path and text kept as they are
const LOC = { "src/**": "docs/рев'ю/api.md", "*.sql": "docs/review/migrations.md" };
const locFiles = { "docs/рев'ю/api.md": "# Правила 🚀\n\n- Перевір виклик.\n", "docs/review/migrations.md": MIG };
const l1 = rvProj("rv-loc-c", LOC, locFiles);
const l2 = rvProj("rv-loc-uk", LOC, locFiles);
ria(l1, { LC_ALL: "C", LANG: "C" }, "--bundles", "", "--review");
ria(l2, { LC_ALL: "uk_UA.UTF-8", LANG: "uk_UA.UTF-8" }, "--bundles", "", "--review");
check("init-apply: REVIEW.md is byte-identical under two locales, non-ASCII kept",
  readFileSync(join(l1, "REVIEW.md")).equals(readFileSync(join(l2, "REVIEW.md"))) && rd(join(l1, "REVIEW.md")).includes("### Правила 🚀\n\n- Перевір виклик.") &&
  rd(join(l1, "REVIEW.md")).indexOf("`src/**`") < rd(join(l1, "REVIEW.md")).indexOf("`*.sql`"), rd(join(l1, "REVIEW.md")));

// confinement: every entry but the usable ones is one "left out" line and is never read
const cf = rvProj("rv-confine", {
  "src/api/**": "docs/review/api.md", "*.sql": "docs/review/gone.md", "*.ts": "docs/review/empty.md", "a/**": "../outside.md",
  "b/**": "/etc/hostname", "c/**": "~/x.md", "d/**": "docs/review/out-link.md", "e/**": "docs/review/in-link.md",
  "f/**": "docs/review/big.md", "g/**": 42, "h\n/**": "docs/review/api.md", "i\u001b[31m/**": "docs/review/api.md",
  "j/**": "docs/review/fifo",
}, { "docs/review/api.md": API, "docs/review/empty.md": "", "docs/review/big.md": "x".repeat(64 * 1024 + 1) });
w(d.at("outside.md"), "secret\n");
symlinkSync(d.at("outside.md"), join(cf, "docs/review/out-link.md"));
symlinkSync(join(cf, "docs/review/api.md"), join(cf, "docs/review/in-link.md"));
spawnSync("mkfifo", [join(cf, "docs/review/fifo")]);
d.out = ria(cf, {}, "--bundles", "", "--review");
for (const l of ['left out "docs/review/gone.md" (missing)', 'left out "docs/review/empty.md" (empty)', 'left out "../outside.md" (outside the repository)',
  'left out "/etc/hostname" (outside the repository)', 'left out "~/x.md" (outside the repository)', 'left out "docs/review/out-link.md" (outside the repository)',
  'left out "docs/review/big.md" (too large)', "left out 42 (not a path)", 'left out "docs/review/api.md" (control character)',
  'left out "docs/review/fifo" (not a file)']) d.has(`init-apply: ${l}`, l);
const cm2 = rd(join(cf, "REVIEW.md"));
check("init-apply: only the usable checklists appear, an in-repo link included, nothing from outside",
  cm2.includes("## Changes under `src/api/**`") && cm2.includes("## Changes under `e/**`") && !cm2.includes("secret") &&
  !cm2.includes("`*.sql`") && !cm2.includes("Changes under `h") && !cm2.includes("\u001b") && count(d.out, /control character/) === 2, `${d.out}\n${cm2}`);
// only files git tracks: an ignored .env, .git/config, an untracked file and a tracked link to an ignored file stay out
const tr = rvProj("rv-tracked", { "a/**": ".env", "b/**": ".git/config", "c/**": "docs/review/new.md", "d/**": "docs/review/env-link.md",
  "e/**": "docs/review/api.md" }, { "docs/review/api.md": API, ".gitignore": ".env\n" });
w(join(tr, ".env"), "TOKEN=secret\n");
w(join(tr, "docs/review/new.md"), "untracked\n");
symlinkSync(join(tr, ".env"), join(tr, "docs/review/env-link.md"));
git(tr, "add", "docs/review/env-link.md");
d.out = ria(tr, {}, "--bundles", "", "--review");
for (const l of ['left out ".env" (not tracked by git)', 'left out ".git/config" (not tracked by git)',
  'left out "docs/review/new.md" (not tracked by git)', 'left out "docs/review/env-link.md" (not tracked by git)']) d.has(`init-apply: ${l}`, l);
check("init-apply: only tracked checklists reach REVIEW.md",
  existsSync(join(tr, "REVIEW.md")) && rd(join(tr, "REVIEW.md")).includes("## Changes under `e/**`") && !/secret|untracked|\[remote|\[core/.test(rd(join(tr, "REVIEW.md"))),
  `${d.out}\n${existsSync(join(tr, "REVIEW.md")) ? rd(join(tr, "REVIEW.md")) : ""}`);
const gone = rvProj("rv-gone", { "*.sql": "docs/review/gone.md", "*.ts": "docs/review/also-gone.md" });
d.out = ria(gone, {}, "--print-review");
check("init-apply: every checklist missing: the probe says so", d.out === 'review all-missing "docs/review/gone.md" "docs/review/also-gone.md"', d.out);
d.out = ria(gone, {}, "--bundles", "", "--review");
d.has("init-apply: every checklist missing: skipped as with none", 'skipped REVIEW.md (no usable checklist: "docs/review/gone.md", "docs/review/also-gone.md")');
check("init-apply: every checklist missing: no REVIEW.md", !existsSync(join(gone, "REVIEW.md")));

// the REVIEW.md render and ak-check-all --checklists name the same glob and checklist pairs, config.local.json included
const CA = join(KIT, "plugins", "ak-quality", "bin", "ak-check-all");
const ct = rvProj("rv-contract", { "src/api/**": "docs/review/api.md" }, { "docs/review/api.md": API, "docs/review/migrations.md": MIG, "README.md": "x\n" });
w(join(ct, ".agent-kit", "config.local.json"), JSON.stringify({ review: { pathChecklists: { "*.sql": "docs/review/migrations.md" } } }) + "\n");
git(ct, "checkout", "-qb", "main");
git(ct, "add", "README.md");
git(ct, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
git(ct, "checkout", "-qb", "feat");
md(ct, "src", "api");
w(join(ct, "src/api/a.ts"), "x\n");
w(join(ct, "001.sql"), "x\n");
const pairs = d.exec(ct, CA, ["--changed-files", "--checklists", "--base", "main"], d.env()).split("\n").map((l) => l.split("\t").slice(0, 2).join("\t")).sort();
ria(ct, {}, "--bundles", "", "--review");
const rendered = [...rd(join(ct, "REVIEW.md")).matchAll(/^## Changes under `([^`]+)`$/gm)].map((m) => m[1]);
d.out = ria(ct, {}, "--print-review");
check("init-apply: REVIEW.md and ak-check-all --checklists name the same pairs",
  isDeepStrictEqual(pairs, ["*.sql\tdocs/review/migrations.md", "src/api/**\tdocs/review/api.md"]) && isDeepStrictEqual([...rendered].sort(), ["*.sql", "src/api/**"]),
  `${pairs.join(" | ")} :: ${rendered.join(" | ")}`);

// a GitLab project is offered REVIEW.md as any other
const gl = rvProj("rv-gitlab", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
git(gl, "remote", "add", "origin", "https://gitlab.com/acme/shop.git");
d.out = ria(gl, {}, "--print-review");
check("init-apply: a GitLab project is offered REVIEW.md", d.out.startsWith("review offer "), d.out);

// a failed write: one stopped line, no REVIEW.md, no temp file, no pointer line; the other steps as before
const isRoot = process.getuid?.() === 0;
if (!isRoot) {
  const ro = rvProj("rv-readonly", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG, ".gitignore": "x\n", "CLAUDE.md": "# Mine\n" });
  md(ro, ".claude");
  chmodSync(ro, 0o555);
  d.out = ria(ro, {}, "--bundles", "", "--review");
  chmodSync(ro, 0o755);
  d.has("init-apply: a failed REVIEW.md write is one stopped line", "stopped REVIEW.md: EACCES");
  check("init-apply: a failed write leaves no REVIEW.md, no temp file and no pointer line",
    !existsSync(join(ro, "REVIEW.md")) && !readdirSync(ro).some((n) => n.startsWith(".REVIEW.md.")) && !d.out.includes("+review") &&
    d.out.includes("merged CLAUDE.md context imports +rule"), d.out);
}

// the CLAUDE.md pointer line: added once with REVIEW.md (created or existing), never after a decline, never an import
const POINTER = "Reviews, `/code-review` included, follow `REVIEW.md` at the repository root.";
const pa = rvProj("rv-ptr-created", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG, "CLAUDE.md": "# Mine\n" });
d.out = ria(pa, {}, "--bundles", "", "--review");
d.has("init-apply: REVIEW.md created: the pointer line is added", "merged CLAUDE.md context imports +rule +review @.agent-kit/product.md @.agent-kit/stack.md");
check("init-apply: the pointer line sits in the block, after the rule, before the imports",
  rd(join(pa, "CLAUDE.md")).endsWith(`## agent-kit context imports\n\n${RULE}\n\n${POINTER}\n\n@.agent-kit/product.md\n@.agent-kit/stack.md\n`) &&
  !rd(join(pa, "CLAUDE.md")).includes("@REVIEW.md"), rd(join(pa, "CLAUDE.md")));
d.out = ria(pa, {}, "--bundles", "", "--review");
d.has("init-apply: a re-run adds no second pointer line", "skipped CLAUDE.md context imports (present)");
check("init-apply: the pointer line once after a re-run", count(rd(join(pa, "CLAUDE.md")), /^Reviews, `\/code-review` included/) === 1);
const pb = rvProj("rv-ptr-existing", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG, "REVIEW.md": "# Mine\n" });
d.out = ria(pb, {}, "--bundles", "");
d.has("init-apply: an existing REVIEW.md gets the pointer line", "+rule +review");
const pc = rvProj("rv-ptr-declined", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
d.out = ria(pc, {}, "--bundles", "");
check("init-apply: declined: no pointer line", !d.out.includes("+review") && !rd(join(pc, "CLAUDE.md")).includes(POINTER), d.out);
const pe = rvProj("rv-ptr-no-claude", FOUR, { "docs/review/api.md": API, "docs/review/migrations.md": MIG });
d.out = ria(pe, {}, "--bundles", "", "--review");
d.has("init-apply: no CLAUDE.md: created with the pointer line", "created CLAUDE.md context imports +rule +review");

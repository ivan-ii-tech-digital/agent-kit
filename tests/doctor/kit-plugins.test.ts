// ak-doctor: "kit plugins current" against a directory marketplace, kit dependencies, committed kit plugins,
// secret-shaped allow rules (count, never the value) and --json (with and without jq).
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathWithout } from "../../scripts/lib/fakes.ts";
import { check, directory, Doc, installed, json, KIT, marketplace, md, parse, rm, w } from "./_doctor.ts";

const d = new Doc();
const { cfg } = d;
const cfgSettings = join(cfg, "settings.json");
const settings = d.p(".claude/settings.json");
const local = d.p(".claude/settings.local.json");
// the state the old script had reached here
w(d.p(".gitignore"), ".agent-kit/config.local.json\n");

// Kit plugins current: the enabled user-scope row against the local marketplace catalog, compared as versions
// (0.9.0 < 0.10.0, which a string compare gets wrong). A clone with no .git keeps the run offline.
json(cfgSettings, { autoCompactEnabled: false });
const mk = marketplace(d);
const corePlugin = join(mk, "plugins", "ak-core", ".claude-plugin", "plugin.json");
installed(d, "0.9.0", d.kitp);
d.out = d.run();
d.has("older kit plugin warns with the update line", "warn  kit plugins current — ak-core@agent-kit 0.9.0 -> 0.10.0 in the marketplace; run /kit-update (or: claude plugin update ak-core@agent-kit --scope user)");
installed(d, "0.10.0", d.kitp);
d.out = d.run();
d.has("current kit plugin is ok", "ok  kit plugins current — 1 enabled agent-kit plugin(s) match the local marketplace catalog");
json(corePlugin, { name: "ak-core", version: "0.9.0" });
d.out = d.run();
d.has("installed newer than the catalog is ok", "ok  kit plugins current — 1 enabled");
// Kit dependencies: claude plugin update never installs a dependency a new version adds (ak-spec -> ak-git).
const dp = d.at("depplugin");
md(dp, ".claude-plugin");
json(join(dp, ".claude-plugin", "plugin.json"), { name: "ak-core", version: "0.10.0", dependencies: ["ak-git@agent-kit", "ak-team@agent-kit"] });
json(join(cfg, "plugins", "installed_plugins.json"), { plugins: {
  "ak-core@agent-kit": [{ scope: "user", version: "0.10.0", installPath: dp }],
  "ak-team@agent-kit": [{ scope: "user", version: "0.1.0", installPath: dp }] } });
json(cfgSettings, { autoCompactEnabled: false, enabledPlugins: { "ak-team@agent-kit": false } });
d.out = d.run();
d.has("a dependency not installed is missing", "missing  kit dependencies — ak-core@agent-kit needs ak-git@agent-kit, not installed (a plugin update never adds a new dependency): claude plugin install ak-git@agent-kit");
d.has("a disabled dependency warns", "warn  kit dependencies — ak-core@agent-kit needs ak-team@agent-kit, which is disabled: claude plugin enable ak-team@agent-kit");
installed(d, "0.10.0", d.kitp);
json(cfgSettings, { autoCompactEnabled: false });
d.out = d.run();
d.has("no dependency gap is ok", "ok  kit dependencies — every dependency of the enabled agent-kit plugins is installed and enabled");
// Hooks load: the installed ak-guard's hooks/main.mjs decides a canned `git reset --hard` (ask), whatever the user's
// switches; skipped without ak-guard; a copy that cannot run is missing with the reinstall line.
d.has("hooks load: skipped without ak-guard", "ok  hooks load — skipped: ak-guard@agent-kit not installed");
const guardRow = (p: string): void => json(join(cfg, "plugins", "installed_plugins.json"), { plugins: {
  "ak-core@agent-kit": [{ scope: "user", version: "0.10.0", installPath: d.kitp }],
  "ak-guard@agent-kit": [{ scope: "user", version: "0.1.0", installPath: p }] } });
guardRow(join(KIT, "plugins", "ak-guard"));
d.out = d.run([], { HOOK_CAREFUL: "off", AK_UNATTENDED: "on" });
d.has("hooks load: the installed ak-guard asks on git reset --hard", "ok  hooks load — ak-guard's hooks/main.mjs ran its careful check: git reset --hard -> ask");
const broken = md(d.at("brokenguard"), "hooks");
w(join(broken, "main.mjs"), 'throw new Error("cannot load");\n');
guardRow(d.at("brokenguard"));
d.out = d.run();
d.has("hooks load: a guard that cannot run is missing with the fix", "missing  hooks load — ak-guard's hooks/main.mjs did not ask on a canned git reset --hard (exit 1");
d.has("hooks load: the fix reinstalls ak-guard", "reinstall it: claude plugin install ak-guard@agent-kit --scope user");
// A directory marketplace (machine A): sessions load its plugins in place from the checkout, so the doctor tests that
// copy, not the installPath cache copy (here the broken one), and no installed version is behind.
json(join(cfg, "plugins", "installed_plugins.json"), { plugins: {
  "ak-core@agent-kit": [{ scope: "user", version: "0.0.1", installPath: d.kitp }],
  "ak-guard@agent-kit": [{ scope: "user", version: "0.0.1", installPath: d.at("brokenguard") }] } });
directory(d);
d.out = d.run();
d.has("directory marketplace: hooks load runs the checkout's ak-guard", `ok  hooks load — ak-guard's hooks/main.mjs ran its careful check: git reset --hard -> ask (${KIT}/plugins/ak-guard)`);
d.has("directory marketplace: plugins load in place, none behind", `ok  kit plugins current — the agent-kit marketplace is the directory ${KIT}: its plugins load in place, as current as that checkout`);
marketplace(d);
installed(d, "0.10.0", d.kitp);
// Committed kit plugins: an @agent-kit plugin the committed .claude/settings.json enables must be one every machine's
// marketplace has: not in the catalog, or (the kit checkout's catalog) not named in its publish allowlist
// (a scripts/<folder>/public-paths.txt), warns.
json(settings, { enabledPlugins: { "ak-core@agent-kit": true, "ak-gone@agent-kit": true, "ak-off@agent-kit": false } });
d.out = d.run();
d.has("a committed plugin missing from the catalog warns", "warn  committed kit plugins — .claude/settings.json enables ak-gone@agent-kit, which the agent-kit marketplace catalog does not list");
md(mk, "plugins", "ak-priv", ".claude-plugin"); md(mk, "scripts", "pub");
json(join(mk, ".claude-plugin", "marketplace.json"), { plugins: [{ name: "ak-core", source: "./plugins/ak-core" }, { name: "ak-priv", source: "./plugins/ak-priv" }] });
w(join(mk, "scripts", "pub", "public-paths.txt"), "# allowlist\nplugins/ak-core/\n");
json(settings, { enabledPlugins: { "ak-core@agent-kit": true, "ak-priv@agent-kit": true } });
d.out = d.run();
d.has("a committed private plugin warns", "warn  committed kit plugins — .claude/settings.json enables ak-priv@agent-kit, which is not in the publish allowlist (a private plugin)");
check("a public plugin is not named", !d.out.includes("enables ak-core@agent-kit"), "a public plugin is named as private");
json(settings, { enabledPlugins: { "ak-core@agent-kit": true } });
json(local, { enabledPlugins: { "ak-priv@agent-kit": true } });
d.out = d.run();
d.has("a private plugin enabled only locally is ok", "ok  committed kit plugins — every @agent-kit plugin .claude/settings.json enables is in the public marketplace");
rm(settings, local, join(mk, "plugins", "ak-priv"), join(mk, "scripts"));
json(join(mk, ".claude-plugin", "marketplace.json"), { plugins: [{ name: "ak-core", source: "./plugins/ak-core" }] });

// Secret-shaped permissions.allow rules: file and count only, never the value; ordinary rules pass. The token is
// made at run time (no token-shaped literal in the repository).
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const tok = "ghp_" + [...randomBytes(36)].map((b) => ALNUM[b % ALNUM.length]).join("");
d.has("no secret in allow rules is ok", "ok  no secrets in allow rules");
json(local, { permissions: { allow: ["Bash(npm test:*)", "Bash(export GITHUB_TOKEN=$(gh auth token))",
  `Bash(curl -H "Authorization: token ${tok}" https://api.github.com)`, "Bash(DB_PASSWORD=hunter2hunter2 make seed)"] } });
d.out = d.run();
d.has("secret-shaped allow rules warn with file and count", ".claude/settings.local.json: 2 permissions.allow rule(s) hold a secret-shaped string (value not shown)");
check("no secret value printed", !d.out.includes(tok) && !d.out.includes("hunter2"), "the doctor printed a secret value");
// One secret list: SECRET_RE in src/lib.ts; the doctor and the secret-notice hook carry no copy.
const copies: string[] = [];
for (const p of readdirSync(join(KIT, "plugins"))) {
  for (const sub of ["bin", "hooks", "src"]) {
    const dir = join(KIT, "plugins", p, sub);
    let files: string[];
    try { files = readdirSync(dir, { recursive: true }) as string[]; } catch { continue; }
    for (const f of files) {
      const file = join(dir, f);
      if (!statSync(file).isFile() || /\/src\/lib\.ts$/.test(file.replace(/\\/g, "/"))) continue;
      if (readFileSync(file, "latin1").includes("sk-ant-")) copies.push(file);
    }
  }
}
check("secret patterns live only in src/lib.ts", copies.length === 0, `secret patterns copied outside src/lib.ts:\n${copies.join("\n")}`);

// --json: the same lines as the text run, as one JSON array; also when jq is missing (escaped in bash).
const text = d.run();
const js = d.run(["--json"]);
const arr = parse(js);
check("--json holds every text line",
  Array.isArray(arr) && arr.map((o) => `${o.status}  ${o.check} — ${o.detail}`).join("\n") === text, `--json differs from the text run:\n${js}`);
const nojq = pathWithout(["jq"], d.at("nojq"));
const js2 = d.run(["--json"], { PATH: nojq });
const arr2 = parse(js2);
check("--json without jq is valid JSON",
  Array.isArray(arr2) && arr2.some((o) => o.status === "missing" && o.check === "jq >= 1.6") && arr2.some((o) => o.check === "other checks"), `--json without jq:\n${js2}`);

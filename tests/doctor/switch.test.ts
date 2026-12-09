// ak-switch: lists the hook switches (same SOURCE strings as ak-config --explain) and saves one in
// .agent-kit/config.local.json, keeping every other key; through a worktree link; refusals save nothing.
import { chmodSync, existsSync, lstatSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { git } from "../../scripts/lib/harness.ts";
import { check, Doc, json, KIT, md, rm, w } from "./_doctor.ts";

const d = new Doc();
const { proj } = d;
const SW = join(KIT, "plugins", "ak-discipline", "bin", "ak-switch");
const noKitEnv = Object.fromEntries(Object.keys(process.env).filter((k) => /^(HOOK_|CLAUDE_PLUGIN_OPTION_HOOK_)/.test(k)).map((k) => [k, undefined]));
const sw = (args: string[], extra: Record<string, string | undefined> = {}, cwd = proj): string => d.exec(cwd, SW, args, d.env({ ...noKitEnv, ...extra }));
const local = d.p(".agent-kit/config.local.json");
const readLocal = (f = local) => JSON.parse(readFileSync(f, "utf8"));

json(d.p(".agent-kit/config.json"), { hooks: { destructiveCommands: "strict" } });
w(d.p(".gitignore"), ".agent-kit/config.local.json\n");
d.out = sw([], { HOOK_POST_EDIT_CHECKS: "off" });
d.has("list: a config.json value", 'destructiveCommands  "strict"  config.json');
d.has("list: an env value with its source", '"off"     env HOOK_POST_EDIT_CHECKS (shell)');
d.has("list: what it does on its own indented line", "\n    Asks before commands that delete work or data\n");
d.has("list: the values a switch takes", "on, strict");
check("list: the footer is last", d.out.trimEnd().endsWith("Set one: ak-switch <name> <value> saves it to\n.agent-kit/config.local.json (you, this project)."), d.out);
const plain = sw([]);
check("list: no line over 80 columns with kit-default sources", plain.split("\n").filter((l) => !l.startsWith("Hook switches")).every((l) => l.length <= 80), plain);

d.out = sw(["destructiveCommands", "on"]);
d.has("save: the line names the key, value and file", 'hooks.destructiveCommands = "on" saved in .agent-kit/config.local.json (you, this project). It applies from the next tool call.');
check("save: the kit default value is written, not removed", readLocal().hooks?.destructiveCommands === "on", readFileSync(local, "utf8"));
check("save: no gitignore line when it is ignored", !d.out.includes("not in .gitignore"), d.out);
json(local, { reflect: { extraSessionPaths: ["/x"] }, hooks: { attribution: "on" }, zeta: 1 });
d.out = sw(["hooks.endOfTurnChecks", "off"]);
check("save: other keys and their order kept", JSON.stringify(Object.keys(readLocal())) === '["reflect","hooks","zeta"]' && readLocal().hooks.attribution === "on" && readLocal().hooks.endOfTurnChecks === "off", readFileSync(local, "utf8"));
d.out = sw(["hook_careful_strict", "on"]);
check("save: an old option id writes both keys", readLocal().hooks.destructiveCommands === "strict" && readLocal().hooks.attribution === "on", readFileSync(local, "utf8"));
d.has("save: an old option id is named", "ak-switch: hook_careful_strict is an old option name; saved as hooks.destructiveCommands and hooks.attribution. Use the new name from the next release.");
d.out = sw(["postEditChecks", "on"], { HOOK_POST_EDIT_CHECKS: "off" });
d.has("save: an env value that still wins is named", "HOOK_POST_EDIT_CHECKS=off in shell still wins over this; remove it there.");
json(local, { godMode: true });
d.out = sw(["secretNotice", "off"]);
d.has("save: godMode on is named", "godMode is on in .agent-kit/config.local.json: this switch has no effect until it is off.");
rm(d.p(".gitignore"));
json(local, {});
d.out = sw(["secretNotice", "on"]);
d.has("save: a local file not in .gitignore is named", ".agent-kit/config.local.json is not in .gitignore: add it, or it will be committed.");
w(d.p(".gitignore"), ".agent-kit/config.local.json\n");

// refusals: exit codes and nothing saved
const before = readFileSync(local, "utf8");
const refused = (args: string[], code: number, text: string, label: string) => {
  d.out = sw(args);
  check(`${label}: exit ${code}`, d.rc === code, `rc ${d.rc}: ${d.out}`);
  d.has(label, text);
  check(`${label}: nothing saved`, readFileSync(local, "utf8") === before, readFileSync(local, "utf8"));
};
refused(["nope", "on"], 2, 'ak-switch: no hook switch named "nope". Names: destructiveCommands, attribution,', "an unknown name");
refused(["careful", "off"], 2, 'ak-switch: "careful" is now destructiveCommands: ak-switch destructiveCommands off', "a bare old name");
refused(["godMode", "on"], 2, "ak-switch: godMode is not a hook switch", "godMode");
refused(["allowSensitiveFiles", "true"], 2, "ak-switch: allowSensitiveFiles is not a hook switch", "allowSensitiveFiles");
refused(["attribution", "strict"], 2, 'ak-switch: attribution takes off, on, not "strict".', "a value the switch does not take");
refused(["sensitiveFiles", "off"], 2, 'ak-switch: sensitiveFiles takes on or strict, not "off". To let agents read and edit secret files, set "guardrails": { "allowSensitiveFiles": true } in .agent-kit/config.local.json.', "sensitiveFiles off");
w(local, '{"hooks": {"a": 1},');
d.out = sw(["secretNotice", "off"]);
check("broken local JSON: exit 1, nothing saved", d.rc === 1 && readFileSync(local, "utf8") === '{"hooks": {"a": 1},', d.out);
d.has("broken local JSON: line and column, no text", "ak-switch: .agent-kit/config.local.json is not valid JSON (line 1, column 20); fix it first. Nothing was saved.");
json(local, { hooks: "off" });
d.out = sw(["secretNotice", "off"]);
check("a non-object hooks: exit 1", d.rc === 1 && d.out.includes('"hooks" in .agent-kit/config.local.json is not an object'), d.out);
md(d.tmp, "nowhere");
d.out = sw(["secretNotice", "off"], {}, d.at("nowhere"));
check("no repository: exit 1", d.rc === 1 && d.out.includes("ak-switch: no project here (no git repository); run it inside the project."), d.out);

// a worktree whose local file is ak-git's link to the primary checkout's: the write goes through, the link stays
git(proj, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "x");
git(proj, "worktree", "add", "-q", "-b", "w", d.at("wt"));
json(local, { hooks: {} });
chmodSync(local, 0o600);
md(d.at("wt"), ".agent-kit");
symlinkSync(local, d.at("wt", ".agent-kit", "config.local.json"));
d.out = sw(["destructiveCommands", "strict"], {}, d.at("wt"));
check("worktree link: still a link", lstatSync(d.at("wt", ".agent-kit", "config.local.json")).isSymbolicLink(), d.out);
check("worktree link: the primary's file holds the value", readLocal().hooks.destructiveCommands === "strict", readFileSync(local, "utf8"));
check("worktree link: the file keeps its mode", (statSync(local).mode & 0o777) === 0o600, String(statSync(local).mode & 0o777));
d.has("worktree link: applies to every worktree of this checkout", "the value applies to every worktree of this checkout.");
rm(d.at("wt", ".agent-kit", "config.local.json"));
symlinkSync(d.at("gone.json"), d.at("wt", ".agent-kit", "config.local.json"));
const primaryBefore = readFileSync(local, "utf8");
d.out = sw(["destructiveCommands", "off"], {}, d.at("wt"));
check("dangling link: exit 1, nothing saved, the link named", d.rc === 1 && readFileSync(local, "utf8") === primaryBefore && d.out.includes(".agent-kit/config.local.json is a link to a file that does not exist"), d.out);
rm(d.at("wt", ".agent-kit", "config.local.json"));
json(d.p(".claude/settings.json"), {});
symlinkSync(d.p(".claude/settings.json"), d.at("wt", ".agent-kit", "config.local.json"));
d.out = sw(["destructiveCommands", "off"], {}, d.at("wt"));
check("a link to another JSON file is refused", d.rc === 1 && readFileSync(d.p(".claude/settings.json"), "utf8") === "{}\n" && d.out.includes("is no .agent-kit/config.local.json"), d.out);
check("no temp file left", !existsSync(`${local}.tmp-${process.pid}`));

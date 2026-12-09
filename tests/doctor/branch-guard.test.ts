// ak-doctor's branch guard line: with a protected branch and ak-branch-guard on PATH it runs `ak-branch-guard status`
// in the project (exit 0: ok; otherwise a warn naming each line that is not ok and the install fix); with no
// protected branch or no ak-branch-guard on PATH there is no line.
import { existsSync, readFileSync } from "node:fs";
import { delimiter } from "node:path";
import { fakeBin } from "../../scripts/lib/fakes.ts";
import { check, Doc, json, PATH0, pre } from "./_doctor.ts";

let runs = 0;
const d = new Doc();
const config = d.p(".agent-kit/config.json");
const clean = PATH0.split(delimiter).filter((p) => !p.includes("/plugins/")).join(delimiter); // no installed plugin bin
const fake = d.at("guard");
const log = d.at("guard.log");
// The fake prints $AK_BG_OUT and exits $AK_BG_RC; it logs its cwd and arguments.
fakeBin(fake, "ak-branch-guard", `require("fs").appendFileSync(${JSON.stringify(log)}, process.cwd() + " " + process.argv.slice(2).join(" ") + "\\n");
process.stdout.write(process.env.AK_BG_OUT ?? "");
process.exitCode = Number(process.env.AK_BG_RC ?? 0);`);
const runWith = (bin: boolean, out = "", rc = 0): string => d.run([], { PATH: pre(...(bin ? [fake] : []), d.at("linux"), clean), AK_BG_OUT: out, AK_BG_RC: String(rc) });
const calls = (): string[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
// The doctor ran to its end (the Orca line is its last check), so a missing line is no crash.
const guardLines = (o: string): string[] => {
  check(`the doctor ran to its end (${++runs})`, o.includes("Orca reachable"), o);
  return o.split("\n").filter((l) => l.includes("branch guard"));
};

json(config, {});
d.out = runWith(true);
check("no protected branch: no branch guard line", guardLines(d.out).length === 0, d.out);

json(config, { git: { branches: { protected: ["main"] } } });
d.out = runWith(false);
check("ak-branch-guard not on PATH: no branch guard line", guardLines(d.out).length === 0, d.out);

d.out = runWith(true, "ok  reference-transaction\nok  pre-push\nok  protected list\n", 0);
d.has("status exit 0: an ok line", "ok  branch guard — the git hooks keep the protected branches protected outside Claude Code too (ak-branch-guard status)");
check("status runs in the project", calls().at(-1) === `${d.proj} status`, calls().join("\n"));

d.out = runWith(true, "ok  reference-transaction\nmissing  pre-push\nstale  protected list\n", 1);
d.has(
  "status exit 1: a warn naming what is missing or stale and the fix",
  "warn  branch guard — missing pre-push, stale protected list: the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal) are not current; run ak-branch-guard install",
);
check("a warn, not missing: the exit code stays 0 for it", !/missing {2}branch guard/.test(d.out), d.out);

d.out = runWith(true, "foreign  pre-push\nok  reference-transaction\nok  protected list\n", 1);
d.has("a foreign hook: named, and install keeps it chained", "warn  branch guard — foreign pre-push: the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal) are not current; run ak-branch-guard install (it keeps that hook and runs it after the guard's check)");
d.out = runWith(true, "replaced  pre-push\nok  reference-transaction\nok  protected list\n", 1);
d.has("a hook a hooks manager wrote again: named, install puts the guard back in front", "warn  branch guard — replaced pre-push: the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal) are not current; run ak-branch-guard install (it keeps that hook and runs it after the guard's check)");

d.out = runWith(true, "ok  reference-transaction\nbroken  pre-push — boom: the Node part cannot start\nok  protected list\n", 1);
d.has("a hook that cannot run: named with its error, and the fix is that error, not install", "warn  branch guard — broken pre-push — boom: the Node part cannot start: the git hooks that keep protected branches protected when the Claude Code guards are off (god mode, another tool, a plain terminal) cannot run; fix the error named, then run ak-branch-guard status again");

d.out = runWith(true, "", 2);
d.has("status with no lines: its exit code is named", "warn  branch guard — ak-branch-guard status exit 2: the git hooks");

json(config, { git: { branches: { development: "develop" } } });
d.out = runWith(true, "", 0);
check("git.branches.development alone protects a branch: the line runs", guardLines(d.out).some((l) => l.startsWith("ok  branch guard")), d.out);
json(config, { git: { branches: { production: "main" } } });
d.out = runWith(true, "", 0);
check("git.branches.production alone protects a branch: the line runs", guardLines(d.out).some((l) => l.startsWith("ok  branch guard")), d.out);
check("the fake ran once per run with a protected branch", calls().length === 8, calls().join("\n"));

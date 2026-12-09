// ak-guard hooks entry: node hooks/main.mjs <event> [<check> ...] (docs/hooks-typescript.md).
import { type CheckEntry, type Payload, pretty, type Result, runCheck, runHooks } from "../lib.ts";
import blockCommitOnMain from "./block-commit-on-main.ts";
import blockSensitiveFiles from "./block-sensitive-files.ts";
import carefulDestructiveCommands from "./careful-destructive-commands.ts";
import configNotice from "./config-notice.ts";
import configProtection, { KIT } from "./config-protection.ts";
import confirmProdDatabase from "./confirm-prod-database.ts";
import postBashSecretNotice from "./post-bash-secret-notice.ts";

// signed(checks): every ask or deny reason ends with the check that gave it and the key that turns it off
// (`(ak-guard: <check>; <key>: <value> to <effect>)`; "only godMode turns it off" for a rule no hook switch turns off,
// the fail-closed deny of a check that throws included: runCheck runs inside, so that deny is signed too).
const GOD = "only godMode turns it off";
const suffix: Record<string, (reason: string) => string> = {
  "block-commit-on-main": (r) =>
    r.startsWith("An unattended run never merges")
      ? 'block-commit-on-main; hooks.unattendedMerge: "off" to disable'
      : `block-commit-on-main; ${GOD}`,
  "block-sensitive-files": (r) =>
    r.startsWith("Blocked reading")
      ? 'block-sensitive-files, strict; hooks.sensitiveFiles: "on" to allow reads'
      : r.startsWith("Blocked write to sensitive file")
        ? "block-sensitive-files; guardrails.allowSensitiveFiles: true to allow"
        : `block-sensitive-files; ${GOD}`,
  "careful-destructive-commands": (r) =>
    r.startsWith("Only the user starts dev servers")
      ? 'dev servers; hooks.devServers: "off" to disable'
      : /^\[careful\] (This message carries an attribution|gh pr merge|glab mr merge)/.test(r)
        ? 'attribution; hooks.attribution: "off" to disable'
        : /^\[careful\] (This skips the project's git hooks|This deletes data or publishes)/.test(r)
          ? 'careful-destructive-commands, strict; hooks.destructiveCommands: "on" for the default asks only'
          : 'careful-destructive-commands; hooks.destructiveCommands: "off" to disable',
  "config-protection": (r) =>
    r.startsWith(KIT)
      ? `config-protection; ${GOD}`
      : r.startsWith("[config-protection] Editing quality-gate config")
        ? 'config-protection; hooks.protectedConfigs: "off" to disable'
        : 'config-protection, strict; hooks.protectedConfigs: "on" for the protectedConfigs asks only',
  "confirm-prod-database": () => `confirm-prod-database; ${GOD}`,
};
const signed = (checks: Record<string, CheckEntry>): Record<string, CheckEntry> =>
  Object.fromEntries(
    Object.entries(checks).map(([name, c]) => [
      name,
      {
        ...c,
        run: (p: Payload): Result | undefined => {
          const r = runCheck(name, c, p);
          const o = r?.out && suffix[name] ? JSON.parse(r.out) : undefined;
          const h = o?.hookSpecificOutput;
          if (!h?.permissionDecisionReason) return r;
          h.permissionDecisionReason += ` (ak-guard: ${suffix[name](h.permissionDecisionReason)})`;
          return { ...r, out: pretty(o) };
        },
      },
    ]),
  );

runHooks(
  signed({
    "block-commit-on-main": { events: ["PreToolUse"], run: blockCommitOnMain, closed: true, gate: true },
    "block-sensitive-files": { events: ["PreToolUse"], run: blockSensitiveFiles, closed: true, gate: true },
    "careful-destructive-commands": { events: ["PreToolUse"], run: carefulDestructiveCommands, gate: true },
    // not a gate: godMode never skips it, so its godMode line shows
    "config-notice": { events: ["SessionStart"], run: configNotice },
    "config-protection": { events: ["PreToolUse"], run: configProtection, gate: true },
    "confirm-prod-database": { events: ["PreToolUse"], run: confirmProdDatabase, gate: true },
    "post-bash-secret-notice": { events: ["PostToolUse"], run: postBashSecretNotice },
  }),
);

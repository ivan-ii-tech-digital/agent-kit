// ak-guard hook check config-notice (hooks/main.mjs SessionStart config-notice)
// event: SessionStart matcher: startup|clear decisions: pass fails: open
// writes: ${TMPDIR}/agent-kit-config-notice-<session> network: none switch: none
// Once per session, one line each, shown to the user: old config names in use, godMode on, guardrails.allowSensitiveFiles on, a kit config file that is not valid JSON, a .agent-kit/ above the repository that is no longer read.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  at,
  brokenWhy,
  configAbove,
  homeDir,
  isObj,
  loadConfig,
  normpath,
  oldNamesInUse,
  shellPwd,
  shown,
  text,
  tmpDir,
  type Payload,
  type Result,
} from "../lib.ts";

export default function configNotice(p: Payload): Result | undefined {
  const sid = text(p.session_id).replace(/[^A-Za-z0-9-]/g, "");
  const marker = sid ? path.join(tmpDir(), `agent-kit-config-notice-${sid}`) : "";
  if (marker && fs.existsSync(marker)) return;
  const cwd = text(p.cwd) || shellPwd();
  const L = loadConfig(cwd);
  const home = normpath(homeDir()).replace(/\/$/, "");
  const kit = L.dir ? `${normpath(L.dir)}/.agent-kit/` : undefined;
  // name(f): a kit config file as the lines name it — .agent-kit/<file> in the config folder, else its path
  const name = (file: string): string => {
    const f = normpath(file);
    if (kit && f.startsWith(kit)) return `.agent-kit/${f.slice(kit.length)}`;
    return f.startsWith(`${home}/`) ? `~/${f.slice(home.length + 1)}` : file;
  };
  const lines: string[] = [];

  // old names: config keys set in a file, old HOOK_* env values, saved /config options (the store, every kit plugin)
  const names = oldNamesInUse(L);
  if (names.length) {
    const shownNames = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
    const one = names.length === 1;
    lines.push(
      `agent-kit: ${names.length} old config ${one ? "name" : "names"} in use (${shownNames}); ${one ? "it works" : "they work"} until the next release. /kit-doctor shows what to write instead.`,
    );
  }

  // godMode, named by the file it comes from
  if (L.config.godMode === true) {
    const from = isObj(L.local) && L.local.godMode === true ? L.localFile : L.mainFile;
    lines.push(
      `agent-kit: WARNING: godMode is on: "godMode": true in ${from ? name(from) : ".agent-kit/config.json"}; every guard and check that denies, asks or blocks is off. /kit-doctor shows how to turn it off.`,
    );
  }

  // guardrails.allowSensitiveFiles: a committed one opts every teammate in, so it is named
  if (at(L.config, "guardrails", "allowSensitiveFiles") === true) {
    const from = at(L.local, "guardrails", "allowSensitiveFiles") === true ? L.localFile : L.mainFile;
    lines.push(
      `agent-kit: guardrails.allowSensitiveFiles is true in ${from ? name(from) : ".agent-kit/config.json"}: agents in this project read and edit its secret files. /kit-doctor shows how to turn it off.`,
    );
  }

  // broken files: the reason without the file's text
  for (const b of L.broken) {
    const other = b.file === L.mainFile ? (L.local ? L.localFile : undefined) : L.main ? L.mainFile : undefined;
    lines.push(
      `agent-kit: ${name(b.file)} ${brokenWhy(b)}; it is ignored until fixed, and the kit default${other ? ` and ${name(other)}` : ""} ${other ? "apply" : "applies"}. /kit-doctor shows the error.`,
    );
  }

  // a .agent-kit/ above the repository, when the project has none of its own
  if (!L.dir) {
    const up = configAbove(cwd);
    if (up) {
      const u = normpath(up);
      const shownUp = u === home ? "~" : u.startsWith(`${home}/`) ? `~/${u.slice(home.length + 1)}` : up;
      lines.push(`agent-kit: ${shownUp}/.agent-kit/ sits above this repository and is no longer read. Copy what you need into .agent-kit/config.json; /kit-doctor names it.`);
    }
  }

  if (!lines.length) return;
  if (marker) {
    try {
      fs.writeFileSync(marker, "");
    } catch {
      // unwritable temp dir: the lines show again at the next start
    }
  }
  return shown(lines.join("\n"));
}

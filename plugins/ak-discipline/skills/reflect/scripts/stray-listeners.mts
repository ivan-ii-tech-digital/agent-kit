// node stray-listeners.mts [dir]: "<port>\t<pid>\t<cmd>\t<cwd>" per TCP listener whose cwd is this repo or one of its
// worktrees, minus guardrails.devServers.ports and agent infrastructure (claude, codex); rc 1 when the OS cannot tell
// (no listener list, or no process cwds). The stop gate (ak-quality) keeps its own filter: its worktree
// semantics differ from "anything this session left".
import * as fs from "node:fs";
import { akConfig, at, cwds, git, listeners, procArgs, shellPwd } from "../../../src/lib.ts";

const dir = process.argv[2] || shellPwd();
const real = (p: string): string | undefined => {
  try {
    return fs.realpathSync(p);
  } catch {
    return undefined;
  }
};
// `ak_config '.guardrails.devServers.ports[]?'`: an array's items or an object's values, as jq -r prints them
const raw = at(akConfig(dir), "guardrails", "devServers", "ports");
const vals = Array.isArray(raw) ? raw : raw !== null && typeof raw === "object" ? Object.values(raw) : [];
const ports = new Set(vals.map((v) => (typeof v === "string" ? v : JSON.stringify(v))));
const roots = [...git(["-C", dir, "worktree", "list", "--porcelain"]).stdout.matchAll(/^worktree (.*)$/gm)]
  .map((m) => real(m[1]))
  .filter((r): r is string => !!r);
if (!roots.length) roots.push(real(dir) ?? dir);

const list = listeners();
if (!list || !cwds(String(process.pid))) process.exit(1);
let out = "";
for (const row of [...new Set(list.map(([port, pid]) => `${port}\t${pid}`))].sort()) {
  const [port, pid] = row.split("\t");
  if (!pid || ports.has(port)) continue;
  const cmd = procArgs(pid);
  // The interactive claude session always holds an internal listener port; codex is agent infrastructure too.
  if (/^codex |\/codex |\/claude\/versions\//.test(cmd)) continue;
  const lcwd = cwds(pid)?.[0]?.[1] ?? "";
  if (roots.some((r) => `${lcwd}/`.startsWith(`${r}/`))) out += `${port}\t${pid}\t${cmd}\t${lcwd}\n`;
}
process.stdout.write(out);

// Self-test toys' runner and helpers (the real plugins use src/lib.ts): runs the named check on the stdin payload and
// fails open on a payload that is not JSON or a check that throws; ask()/deny() print a PreToolUse decision;
// akConfig reads .agent-kit/config.json (config.local.json merged over it) walking up from a dir.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Payload = Record<string, any>;
export type Check = (p: Payload) => void;

const decide = (d: "ask" | "deny", r: string) =>
  void process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: d, permissionDecisionReason: r } })}\n`);
export const ask = (r: string) => decide("ask", r);
export const deny = (r: string) => decide("deny", r);
export const block = (r: string) => void process.stdout.write(`${JSON.stringify({ decision: "block", reason: r })}\n`);

const isObj = (v: unknown): v is Payload => typeof v === "object" && v !== null && !Array.isArray(v);
const merge = (a: unknown, b: unknown): unknown =>
  isObj(a) && isObj(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b;

/** The merged config of the nearest dir at or above `start` holding .agent-kit/config.json; {} when none or unreadable. */
export function akConfig(start: string): Payload {
  for (let d = start; ; d = dirname(d)) {
    const f = join(d, ".agent-kit/config.json");
    if (existsSync(f)) {
      try {
        const l = join(d, ".agent-kit/config.local.json");
        const base = JSON.parse(readFileSync(f, "utf8"));
        const c = existsSync(l) ? merge(base, JSON.parse(readFileSync(l, "utf8"))) : base;
        return isObj(c) ? c : {};
      } catch {
        return {};
      }
    }
    if (dirname(d) === d) return {};
  }
}

/** node hooks/main.mjs <event> <check>: runs that check; an unknown check, bad stdin or a throw passes. */
export function runToys(checks: Record<string, Check>): void {
  const run = checks[process.argv[3] ?? ""];
  if (!run) return;
  let p: unknown;
  try {
    p = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  if (!isObj(p)) return;
  try {
    run(p);
  } catch {
    /* fails open */
  }
}

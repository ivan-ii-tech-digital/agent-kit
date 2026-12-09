// Self-test toy check u with fixture gaps: reads config through akConfig, honours HOOK_UNCOVERED=off and reads
// hooks.example through hookMode, but its fixtures lack the absent-config and both switch cases, so coverage must fail.
// writes: none switch: HOOK_UNCOVERED=off, hooks.example
const akConfig = (_filter: string): void => undefined;
const hookMode = (_key: string): { mode: string } => ({ mode: "on" });

export default function u(): void {
  if (process.env.HOOK_UNCOVERED === "off") return;
  if (hookMode("example").mode === "off") return;
  akConfig(".x");
}

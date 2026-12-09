// ak-quality hooks entry: node hooks/main.mjs <event> [<check> ...] (docs/hooks-typescript.md).
import { runHooks } from "../lib.ts";
import postEditGate from "./post-edit-gate.ts";
import recordEdits from "./record-edits.ts";
import stopQualityGate from "./stop-quality-gate.ts";
import weakenedTests from "./weakened-tests.ts";

runHooks({
  "record-edits": { events: ["PostToolUse"], run: recordEdits },
  "post-edit-gate": { events: ["PostToolUse"], run: postEditGate, gate: true },
  "stop-quality-gate": { events: ["Stop", "SessionStart", "SubagentStop"], run: stopQualityGate, gate: true },
  // not a gate: godMode keeps its report (the check turns "strict" into "on" itself)
  "weakened-tests": { events: ["Stop", "PostToolUse"], run: weakenedTests },
});

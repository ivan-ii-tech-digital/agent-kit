// Self-test toy check toy-stop (Stop): reads ${TMPDIR}/toy-stop-<session_id>; "json" blocks via {"decision":"block"},
// "exit2" blocks via exit 2 and stderr, anything else passes.
// writes: none switch: HOOK_TOY_STOP=off
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { block, type Payload } from "../toy.ts";

export default function toyStop(p: Payload): void {
  if (process.env.HOOK_TOY_STOP === "off") return;
  const flag = join(tmpdir(), `toy-stop-${typeof p.session_id === "string" ? p.session_id : "none"}`);
  if (!existsSync(flag)) return;
  const v = readFileSync(flag, "utf8");
  if (v === "json") return block("toy: gate failed (json)");
  else if (v === "exit2") {
    process.stderr.write("toy: gate failed (exit 2)\n");
    process.exit(2);
  }
}

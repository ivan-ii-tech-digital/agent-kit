// setsid cmd [args]: run cmd in a new session, wait, exit with its status.
import { start, status } from "./proc.ts";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  process.stderr.write("usage: setsid cmd [args]\n");
  process.exit(1);
}
start(cmd, args).on("exit", (code, sig) => process.exit(status(code, sig)));

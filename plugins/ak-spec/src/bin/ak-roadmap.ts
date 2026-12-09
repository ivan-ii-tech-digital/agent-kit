// Usage: ak-roadmap status [--tsv] | ready [--json] | questions [<scope>] [--json] | check [--links|--cover] [<scope>] | find <id> | trace <id> |
//   next-id HR|EP|CR
// Read-only. Builds the id graph of docs/phases/, docs/changes/ and docs/archive/ fresh on every call; nothing is
// written. check --links (CI) and check (the ak-archive gate) exit 1 on a finding of their mode; the rest report only
// (ready and questions exit 0 with nothing to list too).
import { roadmap } from "./_roadmap.ts";

const r = roadmap(process.argv.slice(2));
process.stdout.write(r.out);
process.stderr.write(r.err);
process.exitCode = r.code;

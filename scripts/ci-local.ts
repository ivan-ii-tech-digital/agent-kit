// Runs the kit CI gates: node scripts/ci-local.ts [--root DIR] [gate ...] (the logic lives in scripts/lib/ci-local.ts).
// Refuse a Node older than 24 before loading anything that needs it.
const major = Number(process.versions.node.split(".")[0]);
if (major < 24) {
  process.stderr.write(`agent-kit needs Node.js >= 24 (found v${process.versions.node}): install it; ak-doctor names the fix\n`);
  process.exit(1);
}
const { main } = await import("./lib/ci-local.ts");
process.exitCode = await main(process.argv.slice(2));

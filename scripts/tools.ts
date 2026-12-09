// Installs the pinned gitleaks and ripgrep into the gitignored .tools/: node scripts/tools.ts (the logic lives in scripts/lib/tools.ts).
// Refuse a Node older than 24 before loading anything that needs it.
const major = Number(process.versions.node.split(".")[0]);
if (major < 24) {
  process.stderr.write(`agent-kit needs Node.js >= 24 (found v${process.versions.node}): install it; ak-doctor names the fix\n`);
  process.exit(1);
}
// Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set when it starts: behind a proxy, start again with it.
if (!process.env.NODE_USE_ENV_PROXY && ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"].some((k) => process.env[k])) {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
  process.exit(r.status ?? 1);
}
const { kitRoot } = await import("./lib/harness.ts");
const { main } = await import("./lib/tools.ts");
process.exitCode = await main(kitRoot());

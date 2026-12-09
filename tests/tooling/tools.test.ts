import { test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PINS, install, toolsDir, type Pin } from "../../scripts/lib/tools.ts";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { git, run, tempDir } from "../../scripts/lib/harness.ts";

const noNet = (() => { throw new Error("network used"); }) as unknown as typeof fetch;

test("an installed tool at the pinned version is skipped without network", async () => {
  const root = tempDir("tools");
  mkdirSync(join(root, ".tools"));
  writeFileSync(join(root, ".tools/rg"), "#!/bin/sh\n");
  chmodSync(join(root, ".tools/rg"), 0o755);
  writeFileSync(join(root, ".tools/rg.version"), "14.1.1\n");
  const pin: Pin = { name: "rg", version: "14.1.1", url: "https://example.invalid/x.tar.gz", sha256: "0".repeat(64), member: "rg" };
  await install(root, [pin], noNet);
});

test("a sha256 mismatch fails with the url and installs nothing", async () => {
  const root = tempDir("tools");
  const archive = join(root, "a.tar.gz");
  writeFileSync(archive, "not an archive");
  const url = pathToFileURL(archive).href;
  const pin: Pin = { name: "gitleaks", version: "1.0.0", url, sha256: "0".repeat(64), member: "gitleaks" };
  await assert.rejects(install(root, [pin], fetch), { message: `tools: sha256 mismatch for ${url}` });
  assert.equal(existsSync(join(root, ".tools/gitleaks")), false);
});

test("macOS pins carry gitleaks and rg", () => {
  for (const k of ["darwin-arm64", "darwin-x64"] as const) {
    const names = PINS[k].map((p) => p.name).sort();
    assert.deepEqual(names, ["gitleaks", "rg"], k);
    for (const p of PINS[k]) assert.match(p.sha256, /^[0-9a-f]{64}$/);
  }
  assert.deepEqual(PINS["linux-x64"].map((p) => p.name), ["gitleaks", "rg"]);
});

test("toolsDir is the primary checkout's .tools from a linked worktree", () => {
  const main = tempDir("tools-main");
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "i");
  const wt = join(tempDir("tools-wt"), "w");
  git(main, "worktree", "add", "-q", wt);
  assert.equal(toolsDir(main), join(main, ".tools"));
  assert.equal(toolsDir(wt), join(main, ".tools"));
  const plain = tempDir("tools-plain");
  assert.equal(toolsDir(plain), join(plain, ".tools"));
});

test("a download is retried twice, then installs", async () => {
  const src = tempDir("tools-src");
  writeFileSync(join(src, "tool"), "#!/bin/sh\necho hi\n");
  const tgz = join(src, "a.tar.gz");
  assert.equal(run("tar", ["-czf", tgz, "-C", src, "tool"]).code, 0);
  const body = readFileSync(tgz);
  let hits = 0;
  const srv = createServer((_q, res) => { if (++hits <= 2) { res.statusCode = 503; res.end(); } else res.end(body); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  try {
    const root = tempDir("tools");
    const pin: Pin = { name: "gitleaks", version: "1.0.0", url: `http://127.0.0.1:${port}/a.tar.gz`, sha256: createHash("sha256").update(body).digest("hex"), member: "tool" };
    await install(root, [pin]);
    assert.equal(hits, 3);
    assert.equal(readFileSync(join(root, ".tools/gitleaks.version"), "utf8"), "1.0.0\n");
    hits = -100;
    const root2 = tempDir("tools");
    srv.removeAllListeners("request");
    srv.on("request", (_q, res) => { hits++; res.statusCode = 500; res.end(); });
    await assert.rejects(install(root2, [pin]), /^Error: tools: download of .* failed after 3 attempts \(HTTP 500\)$/);
    assert.equal(hits, -97);
  } finally {
    srv.close();
  }
});

test("an install replaces a held executable atomically and leaves no tmp files", async () => {
  const src = tempDir("tools-src");
  writeFileSync(join(src, "tool"), "#!/bin/sh\necho new\n");
  const tgz = join(src, "a.tar.gz");
  assert.equal(run("tar", ["-czf", tgz, "-C", src, "tool"]).code, 0);
  const root = tempDir("tools");
  mkdirSync(join(root, ".tools"));
  const dest = join(root, ".tools/gitleaks");
  writeFileSync(dest, "#!/bin/sh\necho old\n");
  chmodSync(dest, 0o755);
  const held = openSync(dest, "r");
  const oldIno = fstatSync(held).ino;
  try {
    const pin: Pin = { name: "gitleaks", version: "2.0.0", url: pathToFileURL(tgz).href, sha256: createHash("sha256").update(readFileSync(tgz)).digest("hex"), member: "tool" };
    await install(root, [pin]);
    assert.equal(readFileSync(dest, "utf8"), "#!/bin/sh\necho new\n");
    assert.equal(readFileSync(held, "utf8"), "#!/bin/sh\necho old\n");
    assert.notEqual(statSync(dest).ino, oldIno);
  } finally {
    closeSync(held);
  }
  assert.deepEqual(readdirSync(join(root, ".tools")).filter((f) => f.includes(".tmp.")), []);
  assert.equal(readFileSync(join(root, ".tools/gitleaks.version"), "utf8"), "2.0.0\n");
});

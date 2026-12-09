// ak-forge (ak-git) CI verbs through a GitHub App (git.ciApp, read only from config.local.json): an installation token
// minted in Node from the app's key, scoped to this repository and the least permissions, becomes gh's GH_TOKEN for the
// CI verbs only; every other verb keeps the repo's gh login. The token endpoint is a local HTTP server (GITHUB_API_URL);
// the gh fake logs each call's argv with the GH_TOKEN it got.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { delimiter, join } from "node:path";
import { fakeBin } from "../../scripts/lib/fakes.ts";
import { git, gitEnv, gitPath, kitRoot, tempDir } from "../../scripts/lib/harness.ts";

const B = join(kitRoot(), "plugins/ak-git/bin/ak-forge");
const tmp = tempDir("ak-forge-app");
const stub = join(tmp, "stub");
// gh: logs "<argv>\t<GH_TOKEN>"; $FAKE/out.<a0>_<a1> is stdout; $FAKE/deny.<a0>_<a1> fails the call (exit 1, that file's
// text on stderr) only under the app's token; $FAKE/fail.<a0>_<a1> fails it under any token
fakeBin(stub, "gh", `const fs = require("fs"), F = process.env.FAKE, a = process.argv.slice(2), t = process.env.GH_TOKEN || "unset";
fs.appendFileSync(F + "/gh.log", a.join(" ") + "\\t" + t + "\\n");
const k = (a[0] || "") + "_" + (a[1] || "").replace(/[^A-Za-z0-9]/g, "_");
const rd = (n) => { try { return fs.readFileSync(F + "/" + n, "utf8"); } catch { return null; } };
const deny = rd("deny." + k);
if (deny !== null && t === "ghs_APPTOKEN") { process.stderr.write(deny); process.exit(1); }
const fail = rd("fail." + k);
if (fail !== null) { process.stderr.write(fail); process.exit(1); }
if (a[0] === "auth" && a[1] === "token") { process.stdout.write("gho_LOGINTOKEN\\n"); process.exit(0); }
if (a[0] === "api" && a[1] === "rate_limit") { process.stdout.write(JSON.stringify({ resources: { core: { remaining: t === "ghs_APPTOKEN" ? 4999 : 1234, reset: 9 } } })); process.exit(0); }
process.stdout.write(rd("out." + k) ?? "[]");`);

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

// the token endpoint: POST /app/installations/42/access_tokens and GET /app; status per test
type Hit = { method: string; url: string; auth: string; body: string };
let hits: Hit[] = [];
let status = 201;
let slug = "ci-runners";
let message = "A JSON web token could not be decoded";
const server = createServer((req: IncomingMessage, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    hits.push({ method: req.method ?? "", url: req.url ?? "", auth: String(req.headers.authorization ?? ""), body });
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/app") return res.end(JSON.stringify({ slug }));
    res.statusCode = status;
    res.end(JSON.stringify(status === 201 ? { token: "ghs_APPTOKEN", expires_at: new Date(Date.now() + 36e5).toISOString() } : { message }));
  });
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const API = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
test.after(() => server.close());

let n = 0;
const APP = { git: { ciApp: { envFile: "app.env", keyFile: "app.pem" } } };
// repo(config, files, main): a GitHub repo whose gh login is "work-acct" (github.user), config its config.local.json and
// main its config.json, the app files beside it
function repo(config: unknown = APP, files: Record<string, string> = { "app.env": "APP_ID=777\nINSTALLATION_ID=42\n", "app.pem": PEM }, main: unknown = null): string {
  const F = join(tmp, `case${++n}`);
  mkdirSync(join(F, ".agent-kit"), { recursive: true });
  git(F, "init", "-q", F);
  git(F, "remote", "add", "origin", "git@github.com:o/r.git");
  git(F, "config", "github.user", "work-acct");
  if (config) writeFileSync(join(F, ".agent-kit/config.local.json"), JSON.stringify(config));
  if (main) writeFileSync(join(F, ".agent-kit/config.json"), JSON.stringify(main));
  for (const [k, v] of Object.entries(files)) writeFileSync(join(F, k), v);
  return F;
}
// the config's relative app paths resolve from the case dir (ak-forge's cwd)
type R = { rc: number; out: string; err: string; calls: string[][] };
function forge(F: string, args: string[], env: Record<string, string> = {}): Promise<R> {
  hits = [];
  const e: NodeJS.ProcessEnv = { ...gitEnv(), FAKE: F, TMPDIR: F, PATH: `${stub}${delimiter}${gitPath()}`, GITHUB_API_URL: API };
  delete e.GH_TOKEN; delete e.GITHUB_TOKEN;
  Object.assign(e, env);
  return new Promise((ok) => {
    const p = spawn(B, args, { cwd: F, env: e });
    let out = ""; let err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", (rc) => {
      let log = "";
      try { log = readFileSync(join(F, "gh.log"), "utf8"); } catch { /* no gh call */ }
      ok({ rc: rc ?? 128, out: out.trim(), err: err.trim(), calls: log.split("\n").filter(Boolean).map((l) => l.split("\t")) });
    });
  });
}
const mints = () => hits.filter((h) => h.method === "POST").length;
const tokenOf = (r: R, re: RegExp) => r.calls.find(([a]) => re.test(a))?.[1];
const LINE = "ak-forge: CI calls use your gh login";

test("run view: one POST for an installation token, gh runs with it, nothing secret printed", async () => {
  const r = await forge(repo(), ["run", "view", "5"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(hits.map((h) => `${h.method} ${h.url}`), ["POST /app/installations/42/access_tokens"]);
  assert.equal(tokenOf(r, /^run view 5/), "ghs_APPTOKEN");
  assert.equal(r.err, "");
  const all = `${r.out}${r.err}`;
  for (const s of ["ghs_APPTOKEN", "gho_LOGINTOKEN", hits[0].auth.slice(7), "PRIVATE KEY"]) assert.ok(!all.includes(s), s);
  // the token reaches gh only through its environment, never its argv
  assert.ok(r.calls.every(([a]) => !a.includes("ghs_")));
});

test("the JWT: RS256 signed by the app key, iss the APP_ID, iat a minute back, exp - iat at most 600 s", async () => {
  const before = Math.floor(Date.now() / 1000);
  await forge(repo(), ["run", "list", "--branch", "b"]);
  const after = Math.floor(Date.now() / 1000);
  assert.match(hits[0].auth, /^Bearer /);
  const [h, p, s] = hits[0].auth.slice(7).split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, "base64url")));
  const c = JSON.parse(Buffer.from(p, "base64url").toString()) as { iss: string; iat: number; exp: number };
  assert.equal(c.iss, "777");
  assert.ok(c.iat >= before - 60 && c.iat <= after - 60, `iat ${c.iat}`);
  assert.ok(c.exp - c.iat <= 600 && c.exp > after, `exp ${c.exp}`);
});

for (const args of [["rate"], ["runners"], ["run", "list", "--branch", "b"], ["run", "log", "1"], ["run", "rerun", "1"], ["run", "active", "ci.yml"],
  ["run", "notes", "1"], ["run", "watch", "1"], ["workflow", "run", "ci.yml", "--ref", "b"]]) {
  test(`CI verb '${args.join(" ")}': its gh calls carry the app's token, one mint`, async () => {
    const F = repo();
    writeFileSync(join(F, "out.workflow_run"), "https://github.com/o/r/actions/runs/9\n");
    writeFileSync(join(F, "out.api_orgs_o_actions_runners_per_page_100"), '{"runners":[]}');
    const r = await forge(F, args);
    assert.equal(r.rc, 0, r.err);
    assert.equal(mints(), 1);
    assert.equal(r.calls.find(([a]) => !a.startsWith("auth token"))?.[1], "ghs_APPTOKEN", JSON.stringify(r.calls));
  });
}

test("run active (several gh calls): one token for the whole process", async () => {
  const F = repo();
  writeFileSync(join(F, "out.run_list"), '[{"databaseId":1},{"databaseId":2}]');
  const r = await forge(F, ["run", "active", "ci.yml"]);
  assert.equal(r.rc, 0, r.err);
  assert.equal(mints(), 1);
  const used = r.calls.filter(([a]) => !a.startsWith("auth token"));
  assert.ok(used.length >= 4 && used.every(([, t]) => t === "ghs_APPTOKEN"), JSON.stringify(used));
});

for (const args of [["pr", "view", "12"], ["pr", "checks", "12"], ["pr", "list"], ["me"]]) {
  test(`'${args.join(" ")}' keeps the gh login: no mint, its token`, async () => {
    const F = repo();
    writeFileSync(join(F, "out.pr_view"), "{}");
    const r = await forge(F, args);
    assert.equal(mints(), 0);
    assert.equal(r.calls.filter(([a]) => !a.startsWith("auth token")).at(-1)?.[1], "gho_LOGINTOKEN");
    assert.ok(!r.err.includes(LINE));
  });
}

test("rate with the app: the app's budget, and the login's under login", async () => {
  const r = await forge(repo(), ["rate"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), { remaining: 4999, reset: 9, login: { remaining: 1234, reset: 9 } });
});

test("no git.ciApp: today's behaviour, silently (no mint, no line)", async () => {
  const r = await forge(repo(null), ["run", "view", "5"]);
  assert.equal(mints(), 0);
  assert.equal(tokenOf(r, /^run view/), "gho_LOGINTOKEN");
  assert.equal(r.err, "");
});

test("GH_TOKEN already set: that token, no mint, no line", async () => {
  const r = await forge(repo(), ["run", "view", "5"], { GH_TOKEN: "preset" });
  assert.equal(mints(), 0);
  assert.equal(tokenOf(r, /^run view/), "preset");
  assert.equal(r.err, "");
});

const fallbacks: [string, () => string, RegExp][] = [
  ["env file missing", () => repo(APP, { "app.pem": PEM }), /\(cannot read .*app\.env\)/],
  ["env file without INSTALLATION_ID", () => repo(APP, { "app.env": "APP_ID=777\n", "app.pem": PEM }), /\(no APP_ID or INSTALLATION_ID in .*app\.env\)/],
  ["key file missing", () => repo(APP, { "app.env": "APP_ID=777\nINSTALLATION_ID=42\n" }), /\(cannot read .*app\.pem\)/],
  ["key file not a key", () => repo(APP, { "app.env": "APP_ID=777\nINSTALLATION_ID=42\n", "app.pem": "nope\n" }), /\(cannot sign with .*app\.pem\)/],
  ["git.ciApp without a keyFile", () => repo({ git: { ciApp: { envFile: "app.env" } } }), /\(git\.ciApp needs envFile and keyFile\)/],
];
for (const [what, mk, re] of fallbacks) {
  test(`fallback, ${what}: one line naming it, then the login`, async () => {
    const r = await forge(mk(), ["run", "view", "5"]);
    assert.equal(r.rc, 0, r.err);
    assert.equal(mints(), 0);
    assert.match(r.err, re);
    assert.equal(r.err.split(LINE).length - 1, 1);
    assert.equal(tokenOf(r, /^run view/), "gho_LOGINTOKEN");
  });
}

test("fallback, the app refused the token (401): one line, then the login", async () => {
  status = 401;
  try {
    const r = await forge(repo(), ["run", "view", "5"]);
    assert.equal(r.rc, 0, r.err);
    assert.match(r.err, /^ak-forge: CI calls use your gh login \(app refused: HTTP 401 A JSON web token could not be decoded\)$/);
    assert.equal(tokenOf(r, /^run view/), "gho_LOGINTOKEN");
  } finally {
    status = 201;
  }
});

test("fallback, a call refused under the app (permission not granted yet): once, the call again as the login", async () => {
  const F = repo();
  writeFileSync(join(F, "deny.run_view"), "HTTP 403: Resource not accessible by integration (https://api.github.com/repos/o/r/actions/runs/5)\n");
  writeFileSync(join(F, "out.run_view"), '{"status":"completed","conclusion":"success","jobs":[]}');
  const r = await forge(F, ["run", "view", "5"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(r.calls.filter(([a]) => a.startsWith("run view")).map(([, t]) => t), ["ghs_APPTOKEN", "gho_LOGINTOKEN"]);
  assert.equal(r.err, `${LINE} (app refused: HTTP 403: Resource not accessible by integration (https://api.github.com/repos/o/r/actions/runs/5))`);
});

test("fallback, a 404 under the app (GitHub's answer for a private repository's resource it may not see): the call again as the login", async () => {
  const F = repo();
  writeFileSync(join(F, "deny.run_list"), "failed to get runs: HTTP 404: Not Found (https://api.github.com/repos/o/r/actions/runs?branch=b)\n");
  const r = await forge(F, ["run", "list", "--branch", "b"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(r.calls.filter(([a]) => a.startsWith("run list")).map(([, t]) => t), ["ghs_APPTOKEN", "gho_LOGINTOKEN"]);
  assert.match(r.err, /^ak-forge: CI calls use your gh login \(app refused: failed to get runs: HTTP 404: Not Found/);
});

test("a rate-limit 403 under the app is not a refusal: exit 1, no switch", async () => {
  const F = repo();
  writeFileSync(join(F, "deny.run_view"), "HTTP 403: API rate limit exceeded for installation ID 42.\n");
  const r = await forge(F, ["run", "view", "5"]);
  assert.equal(r.rc, 1);
  assert.equal(r.calls.filter(([a]) => a.startsWith("run view")).length, 1);
  assert.match(r.err, /rate limit/);
});

test("workflow run without a run URL: the run list filter is the app's bot", async () => {
  const F = repo();
  writeFileSync(join(F, "out.workflow_run"), "");
  writeFileSync(join(F, "out.run_list"), `[{"databaseId":9,"createdAt":"${new Date(Date.now() + 5000).toISOString()}","url":"u"}]`);
  const r = await forge(F, ["workflow", "run", "ci.yml", "--ref", "b"]);
  assert.equal(r.rc, 0, r.err);
  assert.ok(r.calls.some(([a]) => a.includes("--user ci-runners[bot]")), JSON.stringify(r.calls));
  assert.ok(!r.calls.some(([a]) => a.startsWith("api user")));
  assert.deepEqual(JSON.parse(r.out), { id: "9", url: "u" });
});

test("the token request: scoped to this repository, actions write and metadata read; runners adds the org runners read", async () => {
  await forge(repo(), ["run", "view", "5"]);
  assert.deepEqual(JSON.parse(hits[0].body), { repositories: ["r"], permissions: { actions: "write", metadata: "read" } });
  const F = repo();
  writeFileSync(join(F, "out.api_orgs_o_actions_runners_per_page_100"), '{"runners":[]}');
  await forge(F, ["runners"]);
  assert.deepEqual(JSON.parse(hits.find((h) => h.method === "POST")?.body ?? "{}").permissions, { actions: "write", metadata: "read", organization_self_hosted_runners: "read" });
});

test("workflow run when the app's name cannot be read: the login dispatches and the lookup filters on it, never no filter", async () => {
  slug = "";
  try {
    const F = repo();
    writeFileSync(join(F, "out.workflow_run"), "");
    writeFileSync(join(F, "out.api_user"), "work-acct\n");
    writeFileSync(join(F, "out.run_list"), `[{"databaseId":9,"createdAt":"${new Date(Date.now() + 5000).toISOString()}","url":"u"}]`);
    const r = await forge(F, ["workflow", "run", "ci.yml", "--ref", "b"]);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.err, `${LINE} (the app's name could not be read for the run lookup)`);
    assert.equal(tokenOf(r, /^workflow run/), "gho_LOGINTOKEN");
    assert.ok(r.calls.some(([a]) => a.includes("--user work-acct")), JSON.stringify(r.calls));
  } finally {
    slug = "ci-runners";
  }
});

const guards: [string, () => string, Record<string, string>, RegExp][] = [
  ["git.ciApp only in the committed config.json", () => repo(null, undefined, APP), {}, /\(git\.ciApp is read only from \.agent-kit\/config\.local\.json\)/],
  ["a GitHub Enterprise host", () => repo({ git: { ...APP.git, forgeHost: "ghe.example.com" } }), {}, /\(git\.ciApp works on github\.com only, not ghe\.example\.com\)/],
  ["GITHUB_API_URL not https", () => repo(), { GITHUB_API_URL: "http://api.example.com" }, /\(GITHUB_API_URL is not https\)/],
  ["a key file over 64 KB", () => repo(APP, { "app.env": "APP_ID=777\nINSTALLATION_ID=42\n", "app.pem": "x".repeat(70000) }), {}, /\(cannot read app\.pem\)/],
  ["an EC key", () => repo(APP, { "app.env": "APP_ID=777\nINSTALLATION_ID=42\n", "app.pem": generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString() }), {}, /\(app\.pem is not an RSA key/],
];
for (const [what, mk, env, re] of guards) {
  test(`guard, ${what}: no request at all, one line, then the login`, async () => {
    const r = await forge(mk(), ["run", "view", "5"], env);
    assert.equal(r.rc, 0, r.err);
    assert.equal(hits.length, 0);
    assert.match(r.err, re);
    assert.equal(tokenOf(r, /^run view/), "gho_LOGINTOKEN");
  });
}

test("the server's refusal text reaches the line without control characters", async () => {
  [status, message] = [401, "bad\x1b[31m red\x07"];
  try {
    const r = await forge(repo(), ["run", "view", "5"]);
    assert.ok(!/[\x00-\x09\x0b-\x1f]/.test(r.err), JSON.stringify(r.err));
    assert.match(r.err, /HTTP 401 bad \[31m red/);
  } finally {
    [status, message] = [201, "A JSON web token could not be decoded"];
  }
});

test("a 404 the login gets too is a real one: no fallback line, exit 1 with the 404", async () => {
  const F = repo();
  writeFileSync(join(F, "fail.run_view"), "HTTP 404: Not Found (https://api.github.com/repos/o/r/actions/runs/5)\n");
  const r = await forge(F, ["run", "view", "5"]);
  assert.equal(r.rc, 1);
  assert.ok(!r.err.includes(LINE), r.err);
  assert.match(r.err, /HTTP 404/);
});

test("a token handed over (AK_FORGE_APP_TOKEN, AK_FORGE_APP_BOT): no mint, gh runs with it and the run lookup filters on its bot", async () => {
  const F = repo();
  writeFileSync(join(F, "out.workflow_run"), "");
  writeFileSync(join(F, "out.run_list"), `[{"databaseId":9,"createdAt":"${new Date(Date.now() + 5000).toISOString()}","url":"u"}]`);
  const r = await forge(F, ["workflow", "run", "ci.yml", "--ref", "b"], { AK_FORGE_APP_TOKEN: "ghs_HANDED", AK_FORGE_APP_BOT: "ci-runners[bot]" });
  assert.equal(r.rc, 0, r.err);
  assert.equal(mints(), 0);
  assert.equal(tokenOf(r, /^workflow run/), "ghs_HANDED");
  assert.ok(r.calls.some(([a]) => a.includes("--user ci-runners[bot]")), JSON.stringify(r.calls));
});

test("AK_FORGE_APP_TOKEN=- (the caller already said why): the login, no mint, no line", async () => {
  const r = await forge(repo(), ["run", "view", "5"], { AK_FORGE_APP_TOKEN: "-" });
  assert.equal(mints(), 0);
  assert.equal(tokenOf(r, /^run view/), "gho_LOGINTOKEN");
  assert.equal(r.err, "");
});

// ak-forge's GitHub App for the CI verbs (git.ciApp: {envFile, keyFile}, read only from .agent-kit/config.local.json):
// an installation token minted here (an RS256 JWT signed with node:crypto, POST /app/installations/<id>/access_tokens,
// scoped to this repository with actions: write and metadata: read, plus organization_self_hosted_runners: read for
// runners) becomes gh's GH_TOKEN, so CI polling spends the app's API budget and holds only those permissions, never the
// owner's login. github.com only; the requests go to api.github.com (GITHUB_API_URL: https, or http on loopback). The
// token lives in this process's environment alone (gh inherits it), never argv, a file or output; ak-branch-ci mints one
// for its whole wait and hands it over in AK_FORGE_APP_TOKEN. Any trouble: one stderr line, then the login.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { at, homeDir, loadConfig, text } from "../lib.ts";
import { err, forge } from "./_forge.ts";

// app.on: gh runs as the app; login: the token gh ran as before (undefined: gh's active account); bot: the app's
// actor login (workflow run's own-run filter), "" when not read.
export const app = { on: false, login: undefined as string | undefined, bot: "" };

// asLogin(): gh as the login for the rest of the process; toLogin(reason): that, after one stderr line (the reason's
// control characters blanked: it can hold a server's text).
export function asLogin(): void {
  app.on = false;
  if (app.login) process.env.GH_TOKEN = app.login;
  else delete process.env.GH_TOKEN;
}
export function toLogin(reason: string): void {
  err(`ak-forge: CI calls use your gh login (${reason.replace(/[\x00-\x1f\x7f-\x9f]/g, " ")})\n`);
  asLogin();
}

// refused(stderr): gh's error for a token the app cannot use: expired or revoked (401), a permission it lacks (403), or a
// private repository's resource it may not see, which GitHub answers 404 (ghRun keeps the app when the login gets the
// 404 too); a rate limit is not one.
export const refused = (s: string): boolean => /HTTP 40[134]\b|Resource not accessible by integration/.test(s) && !/rate limit/i.test(s);

const b64 = (s: string | Buffer): string => Buffer.from(s).toString("base64url");
// small(p): a regular file's text, at most 64 KB (never a FIFO or a device that would hang the read)
function small(p: string): string {
  const f = path.resolve(p.startsWith("~/") ? path.join(homeDir(), p.slice(2)) : p);
  const st = fs.statSync(f);
  if (!st.isFile() || st.size > 65536) throw new Error("not a small regular file");
  return fs.readFileSync(f, "utf8");
}

// jwt(iss, key): iat a minute back for clock drift; GitHub refuses exp - iat over 600 s.
function jwt(iss: string, key: crypto.KeyObject): string {
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify({ iat: now - 60, exp: now + 540, iss }))}`;
  return `${data}.${b64(crypto.sign("sha256", Buffer.from(data), key))}`;
}

// mint(wantBot, runners): the app's installation token for this repository and, with wantBot, its bot login ("" when
// not read); a string: why not (the fallback line's reason); undefined: no git.ciApp in config.local.json and none in
// config.json either (silently). forge (host, path) must be set.
export async function mint(wantBot: boolean, runners: boolean): Promise<{ token: string; bot: string } | string | undefined> {
  const L = loadConfig();
  const c = at(L.local, "git", "ciApp");
  // a committed config must not pick the key and the host the JWT goes to
  if (c === undefined) return at(L.main, "git", "ciApp") === undefined ? undefined : "git.ciApp is read only from .agent-kit/config.local.json";
  const envFile = text(at(c, "envFile"));
  const keyFile = text(at(c, "keyFile"));
  if (!envFile || !keyFile) return "git.ciApp needs envFile and keyFile";
  if (forge.host !== "github.com") return `git.ciApp works on github.com only, not ${forge.host}`;
  const repo = /^[^/]+\/([^/]+)$/.exec(forge.path)?.[1];
  if (!repo) return "no origin repository to scope the token to";
  const custom = process.env.GITHUB_API_URL;
  if (custom && !/^(https:\/\/[^/]|http:\/\/(127\.0\.0\.1|localhost)(:[0-9]+)?(\/|$))/.test(custom)) return "GITHUB_API_URL is not https";
  const api = (custom || "https://api.github.com").replace(/\/+$/, "");
  let ids = "";
  try {
    ids = small(envFile);
  } catch {
    return `cannot read ${envFile}`;
  }
  const v = (k: string) => new RegExp(`^\\s*(?:export\\s+)?${k}=["']?([A-Za-z0-9]+)["']?\\s*$`, "m").exec(ids)?.[1] ?? "";
  const [appId, inst] = [v("APP_ID"), v("INSTALLATION_ID")];
  if (!appId || !/^[0-9]+$/.test(inst)) return `no APP_ID or INSTALLATION_ID in ${envFile}`;
  let pem = "";
  try {
    pem = small(keyFile);
  } catch {
    return `cannot read ${keyFile}`;
  }
  let bearer = "";
  try {
    const key = crypto.createPrivateKey(pem);
    if (key.asymmetricKeyType !== "rsa") return `${keyFile} is not an RSA key (GitHub signs RS256)`;
    bearer = jwt(appId, key);
  } catch {
    return `cannot sign with ${keyFile}`;
  }
  const req = (method: string, p: string, body?: unknown) =>
    fetch(`${api}${p}`, {
      method,
      headers: { authorization: `Bearer ${bearer}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "ak-forge", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  const permissions = { actions: "write", metadata: "read", ...(runners ? { organization_self_hosted_runners: "read" } : {}) };
  try {
    const [t, me] = await Promise.all([req("POST", `/app/installations/${inst}/access_tokens`, { repositories: [repo], permissions }), wantBot ? req("GET", "/app") : undefined]);
    const body = (await t.json().catch(() => ({}))) as { token?: unknown; message?: unknown };
    if (t.status !== 201 || typeof body.token !== "string") return `app refused: HTTP ${t.status} ${text(body.message).slice(0, 120)}`.trim();
    let bot = "";
    if (me?.ok) {
      const slug = text(((await me.json().catch(() => ({}))) as { slug?: unknown }).slug);
      if (/^[A-Za-z0-9-]+$/.test(slug)) bot = `${slug}[bot]`;
    }
    return { token: body.token, bot };
  } catch (e) {
    return `app token request failed: ${(e as Error).message}`;
  }
}

// useApp(wantBot, runners): with git.ciApp set and usable, the app's installation token as GH_TOKEN (app.on): the one
// ak-branch-ci handed over in AK_FORGE_APP_TOKEN with AK_FORGE_APP_BOT ("-": it already said why not; the login,
// silently), else one minted here. wantBot (workflow run) needs the bot login: without it, never a run filter-less
// lookup, the login instead. Without git.ciApp: nothing, silently.
export async function useApp(wantBot: boolean, runners: boolean): Promise<void> {
  const pre = process.env.AK_FORGE_APP_TOKEN;
  delete process.env.AK_FORGE_APP_TOKEN;
  if (pre === "-") return;
  app.login = process.env.GH_TOKEN;
  const m = pre ? { token: pre, bot: process.env.AK_FORGE_APP_BOT ?? "" } : await mint(wantBot, runners);
  if (m === undefined) return;
  if (typeof m === "string") return toLogin(m);
  if (wantBot && !m.bot) return toLogin("the app's name could not be read for the run lookup");
  process.env.GH_TOKEN = m.token; // every later gh call of this process inherits it
  app.on = true;
  app.bot = m.bot;
}

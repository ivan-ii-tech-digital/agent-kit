// ak-guard hook check block-sensitive-files (hooks/main.mjs PreToolUse block-sensitive-files)
// event: PreToolUse matcher: Edit|Write|NotebookEdit|Read|Grep|ReadMcpResourceTool|Bash|mcp__.* decisions: deny|pass fails: closed
// writes: none network: none switch: hooks.sensitiveFiles "strict" (reads: Read, Grep, MCP, Bash; writes, Bash's too, are default)
// Denies writes (Edit, Write, NotebookEdit, MCP, Bash; symlinked too) to .env* (not templates: .env.example, .sample, …) and the plugin cache (~/.claude or $CLAUDE_CONFIG_DIR); strict: secret reads. guardrails.allowSensitiveFiles: true lifts the secret-file denies for files inside the project that sets it, never the plugin cache.

import * as path from "node:path";
import {
  abspath,
  at,
  deny,
  globRe,
  homeDir,
  hookMode,
  loadConfig,
  normpath,
  secretFile,
  shellPwd,
  text,
  truthy,
  type Payload,
  type Result,
} from "../lib.ts";
import { globAlts, isDir, paths, read, readlinkF, under } from "../shell.ts";

type Kind = "w" | "r";

const MCP_KEY_RE = /^(path|paths|file_path|filePath|file|filename|notebook_path|source|destination|uri|uris|url|resource)$/;
const MCP_WRITE_RE = /write|edit|create|append|patch|replace|move|rename|copy|delete|remove|save|put|upload|insert/i;
const ORDINARY = ["README.md", "main.ts", "index.js", "package.json", "config.yaml", "notes.txt"];
const SECRET_NAMES = [
  ".env", ".env.local", "x.pem", "x.key", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".netrc", ".pgpass", ".npmrc", ".pypirc",
  ".git-credentials", "credentials.json", "client_secret_x.json", "credentials", "config", "config.json",
];

// A .env template (.env.example, .env.sample, .env.local.template, .env.dist) holds names, not secrets.
const envTemplate = (f: string): boolean => /(^|\/)\.env(\.[^/]+)?\.(example|sample|template|dist)$/i.test(f);

// envGlob(b): a glob file name (a shell write target bash expands) that matches a .env file; bash's * and ? skip a
// leading dot, so only a name starting with "." can.
const envGlob = (b: string): boolean => b.startsWith(".") && /[*?[]/.test(b) && [".env", ".env.local", ".env.production"].some((s) => globRe(b).test(s));

// uriPath(v): the local path of a file:// URI (host "localhost" or none, %XX decoded as UTF-8 bytes); else "".
function uriPath(v: string): string {
  if (!v.startsWith("file://")) return "";
  let p = v.slice("file://".length);
  if (p.startsWith("localhost")) p = p.slice("localhost".length);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
  const bytes: number[] = [];
  for (let i = 0; i < p.length; ) {
    const m = /^%([0-9A-Fa-f]{1,2})/.exec(p.slice(i));
    if (m) {
      bytes.push(parseInt(m[1], 16));
      i += m[0].length;
    } else {
      const ch = String.fromCodePoint(p.codePointAt(i) ?? 0);
      bytes.push(...Buffer.from(ch));
      i += ch.length;
    }
  }
  return Buffer.from(bytes).toString("utf8").replace(/\n+$/, "");
}

export default function blockSensitiveFiles(p: Payload): Result | undefined {
  const tool = text(p.tool_name);
  const cwd = text(p.cwd);
  // the loader never throws, so this fail-closed check never denies because of a config file
  const L = loadConfig(cwd || shellPwd());
  const strict = hookMode("sensitiveFiles", L).mode === "strict";
  // guardrails.allowSensitiveFiles lifts the denies only for files (symlinks resolved) inside the project that sets it
  const root = at(L.config, "guardrails", "allowSensitiveFiles") === true && L.dir ? (readlinkF(L.dir) ?? L.dir) : undefined;
  // (a path that does not resolve yet, `../svc/.env` in a dir made on the same line, is judged with its .. removed)
  const allow = (f: string): boolean => root !== undefined && under(readlinkF(f) ?? path.posix.normalize(f), root);
  if (/^(Read|Grep|ReadMcpResourceTool)$/.test(tool) && !strict) return;
  const homeN = normpath(homeDir());
  const cfgN = normpath(process.env.CLAUDE_CONFIG_DIR || `${homeDir()}/.claude`).replace(/\/$/, "");

  // Names match in any letter case: on macOS file systems .ENV is the .env file.
  const checkWrite = (f: string): Result | undefined => {
    // A regular file directly in plugins/ (installed_plugins.json, known_marketplaces.json, their backups) is
    // Claude Code's own registry, not a plugin copy; cache/, marketplaces/ (even before they exist) and every
    // other folder in it, and anything below them, are denied.
    const pluginDir = (pre: string, rest = f.slice(pre.length)) =>
      rest.includes("/") || /^(cache|marketplaces)$/i.test(rest) || isDir(f.replace(/^~\//, `${homeN}/`));
    if ([`${homeN}/.claude/plugins/`, `${cfgN}/plugins/`, "~/.claude/plugins/"].some((pre) => f.startsWith(pre) && pluginDir(pre))) {
      return deny(
        `Blocked write under the plugin cache: ${f}. Installed plugin files are copies that the next install or update overwrites. Fix the plugin at its source (the marketplace repository) instead.`,
      );
    }
    const b = f.slice(f.lastIndexOf("/") + 1).toLowerCase();
    if (!envTemplate(b) && (b === ".env" || b.startsWith(".env.") || envGlob(b)) && !allow(f)) {
      return deny(
        `Blocked write to sensitive file: ${f}. Environment files (.env*) hold secrets and should not be modified by an agent. If this change is intentional, edit the file manually.`,
      );
    }
  };

  const checkRead = (f: string): Result | undefined => {
    if (allow(f)) return;
    if (!envTemplate(f) && secretFile(f.toLowerCase())) {
      return deny(
        `Blocked reading ${f}: it holds secrets, and once read they stay in this conversation. Ask the user for the one non-secret value you need, or ask them to check the file themselves.`,
      );
    }
    // A secret directory, or a directory inside one, is searched in full (no .gitignore outside a repo);
    // a single file inside it follows the file-name rules above (id_rsa.pub, .aws/config pass).
    const l = f.toLowerCase().replace(/\/$/, "");
    if (!/\/\.(aws|kube|docker|gnupg|ssh)$/.test(l)) {
      if (!/\/\.(aws|kube|docker|gnupg|ssh)\//.test(l) || !isDir(f)) return;
    }
    return deny(
      `Blocked reading ${f}: a secret directory that holds secrets (keys, credentials), and once read they stay in this conversation. Ask the user for the one non-secret value you need.`,
    );
  };

  // check(kind, path): the path as given, then the file a symlink in it points at.
  const check = (kind: Kind, path: string): Result | undefined => {
    const one = kind === "w" ? checkWrite : checkRead;
    const f = abspath(path, cwd || shellPwd());
    const r = one(f);
    if (r) return r;
    const real = readlinkF(f);
    if (real && real !== f) return one(real);
  };

  // checkGlob(dir, glob): a glob alternative targets a secret when it matches a secret file name
  // and none of the ordinary names ("*" and "*.json" match package.json, so they pass).
  const checkGlob = (dir: string, glob: string): Result | undefined => {
    for (const alt of globAlts(glob)) {
      const base = alt.slice(alt.lastIndexOf("/") + 1);
      if (!base) continue;
      const re = globRe(base);
      if (ORDINARY.some((s) => re.test(s))) continue;
      for (const s of SECRET_NAMES) {
        const r = re.test(s) ? check("r", `${dir}/${alt.slice(0, alt.length - base.length)}${s}`) : undefined;
        if (r) return r;
      }
    }
  };

  const ti = p.tool_input;
  if (tool === "Bash") {
    // a reader that throws denies: main.ts marks this check closed. Writes always, reads in strict mode; each path once.
    const seen = new Set<string>();
    for (const [kind, path] of paths(read(text(at(ti, "command")), cwd || shellPwd()).runs, isDir)) {
      if ((kind === "r" && !strict) || seen.has(kind + path)) continue;
      seen.add(kind + path);
      const r = check(kind, path);
      if (r) return r;
    }
    return;
  }
  if (tool === "Grep") {
    const path = text(at(ti, "path"));
    const glob = text(at(ti, "glob"));
    return (path ? check("r", path) : undefined) ?? (glob ? checkGlob(path || ".", glob) : undefined);
  }
  if (tool.startsWith("mcp__") || tool === "ReadMcpResourceTool") {
    // An MCP tool that writes: a write verb in its name, or content in its arguments. Others read.
    const obj = ti !== null && typeof ti === "object" && !Array.isArray(ti) ? (ti as Record<string, unknown>) : undefined;
    let kind: Kind = "r";
    if (MCP_WRITE_RE.test(tool.includes("__") ? tool.slice(tool.lastIndexOf("__") + 2) : tool)) kind = "w";
    else if (obj && ["content", "contents", "edits", "new_string"].some((k) => k in obj)) kind = "w";
    if (kind !== "w" && !strict) return;
    for (const [key, v] of Object.entries(obj ?? {})) {
      if (!MCP_KEY_RE.test(key)) continue;
      for (const s of Array.isArray(v) ? v : [v]) {
        if (typeof s !== "string") continue;
        const path = /^(uri|uris|url|resource)$/.test(key) ? uriPath(s) : s;
        const r = path ? check(kind, normpath(path)) : undefined;
        if (r) return r;
      }
    }
    return;
  }
  const fp = at(ti, "file_path");
  const filePath = text(truthy(fp) ? fp : at(ti, "notebook_path"));
  if (!filePath) return;
  return check(tool === "Read" ? "r" : "w", normpath(filePath));
}

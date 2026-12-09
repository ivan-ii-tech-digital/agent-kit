// Installs the pinned gitleaks and ripgrep binaries into the gitignored .tools/ (sha256-verified
// release archives; the only network use in kit CI). Prints nothing on success.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, accessSync, constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, tempDir } from "./harness.ts";

export type Pin = { name: "gitleaks" | "rg"; version: string; url: string; sha256: string; member: string };

const GL = "8.24.3", RG = "14.1.1";
const gl = (f: string) => `https://github.com/gitleaks/gitleaks/releases/download/v${GL}/gitleaks_${GL}_${f}`;
const rg = (t: string) => `https://github.com/BurntSushi/ripgrep/releases/download/${RG}/ripgrep-${RG}-${t}.tar.gz`;
const gitleaks = (f: string, sha256: string): Pin => ({ name: "gitleaks", version: GL, url: gl(f), sha256, member: "gitleaks" });
const ripgrep = (t: string, sha256: string): Pin => ({ name: "rg", version: RG, url: rg(t), sha256, member: `ripgrep-${RG}-${t}/rg` });

export const PINS: Record<"linux-x64" | "darwin-arm64" | "darwin-x64", Pin[]> = {
  "linux-x64": [
    gitleaks("linux_x64.tar.gz", "9991e0b2903da4c8f6122b5c3186448b927a5da4deef1fe45271c3793f4ee29c"),
    ripgrep("x86_64-unknown-linux-musl", "4cf9f2741e6c465ffdb7c26f38056a59e2a2544b51f7cc128ef28337eeae4d8e"),
  ],
  "darwin-arm64": [
    gitleaks("darwin_arm64.tar.gz", "b90f13bb8c90ab72083d9b0c842e39dafb82c0e5c3f872f407366b7a58909013"),
    ripgrep("aarch64-apple-darwin", "24ad76777745fbff131c8fbc466742b011f925bfa4fffa2ded6def23b5b937be"),
  ],
  "darwin-x64": [
    gitleaks("darwin_x64.tar.gz", "41c44ae8ad1d6eef57d4526ad0fd67d8129eee9a856f55c2b3b9395fd3d9ec0f"),
    ripgrep("x86_64-apple-darwin", "fc87e78f7cb3fea12d69072e7ef3b21509754717b746368fd40d88963630e2b3"),
  ],
};

function executable(p: string): boolean {
  try { accessSync(p, constants.X_OK); return true; } catch { return false; }
}

/** The one folder every worktree of the repo shares: the primary checkout's .tools/ (bash readers: `git rev-parse --path-format=absolute --git-common-dir`/..). */
export function toolsDir(root: string): string {
  const r = run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root });
  return join(r.code === 0 && r.out.trim() ? dirname(r.out.trim()) : root, ".tools");
}

// Up to 3 attempts on a network error or a non-2xx answer, then a `tools:` failure.
async function download(url: string, doFetch: typeof fetch): Promise<Buffer> {
  if (url.startsWith("file:")) return readFileSync(fileURLToPath(url));
  let why = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await doFetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      why = `HTTP ${res.status}`;
    } catch (e) {
      why = (e as Error).message;
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 200 * attempt));
  }
  throw new Error(`tools: download of ${url} failed after 3 attempts (${why})`);
}

/** Installs each pin under toolsDir(root) unless its executable and .version marker already match. */
export async function install(root: string, pins: Pin[], doFetch: typeof fetch = fetch): Promise<void> {
  const tools = toolsDir(root);
  for (const p of pins) {
    const dest = join(tools, p.name), marker = join(tools, `${p.name}.version`);
    if (executable(dest) && existsSync(marker) && readFileSync(marker, "utf8").trim() === p.version) continue;
    const data = await download(p.url, doFetch);
    if (createHash("sha256").update(data).digest("hex") !== p.sha256) throw new Error(`tools: sha256 mismatch for ${p.url}`);
    const dl = tempDir("ak-tools");
    try {
    writeFileSync(join(dl, "archive"), data);
    mkdirSync(join(dl, "x"));
    const r = run("tar", ["-xf", join(dl, "archive"), "-C", join(dl, "x"), p.member]);
    if (r.code !== 0) throw new Error(`tools: extracting ${p.url} failed: ${r.err.trim()}`);
    mkdirSync(tools, { recursive: true });
    // Other worktrees read this folder: copy aside, then rename (atomic; a running old binary keeps its inode).
    const tmpBin = `${dest}.tmp.${process.pid}`, tmpMarker = `${marker}.tmp.${process.pid}`;
    try {
      copyFileSync(join(dl, "x", p.member), tmpBin);
      chmodSync(tmpBin, 0o755);
      renameSync(tmpBin, dest);
      writeFileSync(tmpMarker, `${p.version}\n`);
      renameSync(tmpMarker, marker);
    } finally {
      rmSync(tmpBin, { force: true });
      rmSync(tmpMarker, { force: true });
    }
    } finally {
      rmSync(dl, { recursive: true, force: true });
    }
  }
}

/** CLI: install the pins for this platform; exit 1 with a message on failure. */
export async function main(root: string): Promise<number> {
  const key = `${process.platform}-${process.arch}` as keyof typeof PINS;
  const pins = PINS[key];
  if (!pins) {
    console.error(`tools: pinned binaries exist for Linux x86_64 and macOS (x86_64, arm64) only (this is ${key})`);
    return 1;
  }
  try {
    await install(root, pins);
    return 0;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

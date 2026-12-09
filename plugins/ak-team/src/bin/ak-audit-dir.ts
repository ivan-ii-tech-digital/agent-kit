// /tech.audit's folders: creates this run's `docs/tech-audit/<DD_MM_YYYY>-<slug>/` under the root (`-2`, `-3`… when
// today's folder of that slug exists) and finds the newest earlier `fix-queue.md` of the same slug under
// `docs/tech-audit/`, ordered by the date in the name, then the suffix (none = 1).
// slug: the topic words kebab-cased (ak-spec's ak-create-feature-branch rule), `topic-<cksum>` for a topic with no
// a-z0-9, or `general-audit` when empty.
// Prints {"dir": <abs>, "prev": <abs fix-queue.md> | null}. Exit 2: usage.
import * as fs from "node:fs";
import * as path from "node:path";
import { onPath, pretty, run, shellPwd } from "../lib.ts";

const say = (fd: number, s: string): void => void fs.writeSync(fd, s);
const args = process.argv.slice(2);
if (args[0] !== "--root" || args.length < 2) {
  say(2, "Usage: ak-audit-dir --root <repo root> [<topic words>...]\n");
  process.exit(2);
}
const exists = (p: string): boolean => fs.existsSync(p);
const root = path.resolve(shellPwd(), args[1]);
if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
  say(2, `ak-audit-dir: no folder ${args[1]}\n`);
  process.exit(2);
}
const topic = args.slice(2).join(" ");

// cksum(s): POSIX `cksum`'s CRC (the bash original's slug, so a topic keeps its folder across versions).
function cksum(buf: Buffer): number {
  let crc = 0;
  const step = (b: number): void => {
    crc ^= b << 24;
    for (let k = 0; k < 8; k++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
    crc >>>= 0;
  };
  for (const b of buf) step(b);
  for (let n = buf.length; n > 0; n = Math.floor(n / 256)) step(n & 0xff);
  return ~crc >>> 0;
}
let slug = topic.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").replace(/^-/, "").replace(/-$/, "");
// a topic with no a-z0-9 keeps its own stable slug, never another topic's
if (!slug) slug = /\S/.test(topic) ? `topic-${cksum(Buffer.from(topic))}` : "general-audit";

// shortcut: `date` from PATH when there is one (the tests fix the clock that way), else Node's local date.
const d = new Date();
const two = (n: number): string => String(n).padStart(2, "0");
const viaDate = onPath("date") ? run("date", ["+%d_%m_%Y"]).stdout.trim() : "";
const today = /^\d{2}_\d{2}_\d{4}$/.test(viaDate) ? viaDate : `${two(d.getDate())}_${two(d.getMonth() + 1)}_${d.getFullYear()}`;

const base = `${root}/docs/tech-audit/${today}-${slug}`;
try {
  fs.mkdirSync(path.dirname(base), { recursive: true });
} catch {
  process.exit(1);
}
// Two runs started at once never share a folder: a name is tested and made only while its <name>.claim file, created
// exclusively (O_EXCL), is held. mkdir is no lock: uutils' mkdir (Ubuntu 25.10+) lets two callers succeed.
let dir = base;
for (let n = 1; ; ) {
  let claimed = false;
  try {
    fs.closeSync(fs.openSync(`${dir}.claim`, "wx"));
    claimed = true;
  } catch {
    // held by another run, or not creatable
  }
  if (claimed) {
    if (!exists(dir)) break;
    fs.rmSync(`${dir}.claim`, { force: true });
  }
  if (!exists(dir) && !exists(`${dir}.claim`)) process.exit(1);
  dir = `${base}-${++n}`;
}
try {
  fs.mkdirSync(dir, { recursive: true });
} catch {
  fs.rmSync(`${dir}.claim`, { force: true });
  process.exit(1);
}
fs.rmSync(`${dir}.claim`, { force: true });

let prev = "";
let best = "";
const top = path.dirname(base);
for (const name of fs.readdirSync(top).sort()) {
  const d = `${top}/${name}`;
  const f = `${d}/fix-queue.md`;
  if (d === dir || !fs.statSync(f, { throwIfNoEntry: false })?.isFile()) continue;
  const m = /^([0-9]{2})_([0-9]{2})_([0-9]{4})-(.+)$/s.exec(name);
  if (!m) continue;
  const [, dd, mm, yyyy, rest] = m;
  let k: number;
  const r = /^(.+)-([0-9]+)$/s.exec(rest);
  if (rest === slug) k = 1;
  // A -N folder only exists next to its day's first folder, so `x-2024` is not run 2024 of slug `x`.
  else if (r && r[1] === slug && fs.statSync(`${top}/${dd}_${mm}_${yyyy}-${slug}`, { throwIfNoEntry: false })?.isDirectory()) k = Number(r[2]);
  else continue;
  const key = `${yyyy}${mm}${dd}${String(k).padStart(6, "0")}`;
  if (key > best) [best, prev] = [key, f];
}
say(1, pretty({ dir, prev: prev || null }));

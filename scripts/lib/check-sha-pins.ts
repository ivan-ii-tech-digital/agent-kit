// Gate: marketplace sources, npx packages and GitHub Actions workflows are pinned and least-privilege.
import { join, resolve } from "node:path";
import { glob, isDir, isFile, lines, readText } from "./gate-fs.ts";
import { listFiles } from "./harness.ts";

const jqStr = (v: unknown): string => (v === null || v === undefined ? "null" : typeof v === "string" ? v : JSON.stringify(v));
const tsv = (s: string): string => s.replaceAll("\\", "\\\\").replaceAll("\t", "\\t").replaceAll("\n", "\\n").replaceAll("\r", "\\r");
const indent = (l: string): number => l.search(/[^ ]/);
const nonBlank = (l: string): boolean => /[^ \t\n]/.test(l);

/** [path, first non-flag arg] of every object with command "npx" and an args array, in document order. */
function npxHits(v: any, path: string[], out: [string, string][]): void {
  if (!v || typeof v !== "object") return;
  if (!Array.isArray(v) && v.command === "npx" && Array.isArray(v.args)) {
    out.push([path.join("."), v.args.find((a: unknown) => typeof a === "string" && !a.startsWith("-")) ?? ""]);
  }
  for (const [k, x] of Object.entries(v)) if (x && typeof x === "object") npxHits(x, [...path, k], out);
}

/** Line numbers of checkout steps that never set persist-credentials: false. */
export function checkoutLines(ls: string[]): number[] {
  const res: number[] = [];
  let open = false, ok = false, start = 0, sind = 0;
  const flush = () => { if (open && !ok) res.push(start); open = false; };
  ls.forEach((l, i) => {
    const ind = indent(l);
    if (open && nonBlank(l) && (ind < sind || (ind === sind && /^ *- /.test(l)))) flush();
    if (/^[ -]*uses:[^a-z]*actions\/checkout@/.test(l)) {
      flush(); open = true; ok = false; start = i + 1;
      const d = l.indexOf("-");
      sind = d >= 0 ? d : ind;
    }
    if (open && /persist-credentials:[^a-z]*false/.test(l)) ok = true;
  });
  flush();
  return res;
}

/** Line numbers where outsider event text appears outside an env: block. */
export function outsiderLines(ls: string[]): number[] {
  const res: number[] = [];
  let envk = -1;
  for (const [i, l] of ls.entries()) {
    const ind = indent(l);
    if (envk >= 0 && nonBlank(l) && ind <= envk) envk = -1;
    if (/^[ -]*env:[ ]*$/.test(l)) { envk = l.indexOf("env:"); continue; }
    if (envk < 0 && !/^[ -]*(#|if:)/.test(l)
      && /\$\{\{[^}]*github\.(head_ref|event\.[A-Za-z0-9_.*]*(title|body|head_ref|head\.ref))([^A-Za-z0-9_]|$)/.test(l)) res.push(i + 1);
  }
  return res;
}

/** Job names that lack permissions: when none is set at the top. */
export function missingPermissions(ls: string[]): string {
  let top = false, injobs = false, jind = -1, pind = -1, job = "";
  const jobs: string[] = [];
  const has = new Set<string>();
  for (const l of ls) {
    const ind = indent(l);
    if (/^permissions:/.test(l)) top = true;
    if (/^[^ #]/.test(l)) { injobs = /^jobs:/.test(l); continue; }
    if (!injobs || !nonBlank(l) || /^ *#/.test(l)) continue;
    if (jind < 0) jind = ind;
    if (ind === jind) {
      job = l.replace(/^[ \t]+/, "").split(/[ \t]/)[0]!.replace(/:.*/, "");
      jobs.push(job); pind = -1;
      continue;
    }
    if (pind < 0) pind = ind;
    if (ind === pind && /^ *permissions:/.test(l)) has.add(job);
  }
  return top ? "" : jobs.filter((j) => !has.has(j)).map((j) => `${j} `).join("");
}

export function checkShaPins(root: string): { out: string[]; bad: number } {
  const out: string[] = [];
  let bad = 0;
  const fail = (m: string) => { bad++; out.push(`FAIL ${m}`); };
  const mp = ".claude-plugin/marketplace.json";
  if (!isFile(join(root, mp))) return { out: [`FAIL ${mp} missing`], bad: 1 };
  let cat: any;
  try { cat = JSON.parse(readText(join(root, mp))); } catch { return { out: [`FAIL ${mp}: invalid JSON`], bad: 1 }; }

  const plugins: any[] = Array.isArray(cat.plugins) ? cat.plugins : cat.plugins && typeof cat.plugins === "object" ? Object.values(cat.plugins) : [];
  const isObj = (s: unknown) => !!s && typeof s === "object" && !Array.isArray(s);
  const objs = plugins.filter((p) => isObj(p.source));
  const n = objs.length;
  for (const p of objs) {
    if (!/^[0-9a-f]{40}$/.test(p.source.sha || "")) fail(`${mp}: ${jqStr(p.name)}: source ${jqStr(p.source.source || "?")} must pin "sha" to a full 40-char lowercase commit`);
  }
  for (const p of plugins) {
    if (typeof p.source === "string" && !p.source.startsWith("./")) fail(`${mp}: ${jqStr(p.name)}: string source ${p.source} is neither ./relative nor sha-pinned`);
  }

  let npx = 0;
  for (const f of listFiles(root, /^(templates|plugins)\/.*\.json$/)) {
    if (!isFile(join(root, f))) continue;
    let j: unknown;
    try { j = JSON.parse(readText(join(root, f))); } catch { continue; }
    const hits: [string, string][] = [];
    npxHits(j, [], hits);
    for (const [where, pkg] of hits) {
      npx++;
      if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+@[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$/.test(tsv(pkg))) {
        fail(`${f}: ${tsv(where)} npx package '${tsv(pkg)}' is not pinned as package@x.y.z`);
      }
    }
  }

  let uses = 0;
  const wfs: string[] = [];
  for (const ext of [".yml", ".yaml"]) for (const x of glob(join(root, ".github/workflows"), ext)) wfs.push(`.github/workflows/${x}`);
  for (const ext of [".yml", ".yaml"]) {
    for (const p of glob(join(root, "plugins"))) {
      for (const x of glob(join(root, "plugins", p, "templates/workflows"), ext)) wfs.push(`plugins/${p}/templates/workflows/${x}`);
    }
  }
  for (const f of wfs) {
    if (!isFile(join(root, f))) continue;
    const text = readText(join(root, f));
    const ls = lines(text);
    ls.forEach((line, i) => {
      if (!/^[ \t-]*uses:/.test(line)) return;
      const ln = i + 1;
      uses++;
      const m = /^[\s-]*uses:\s*["']?([^"'\s]+).*/.exec(line);
      const ref = m ? m[1]! : line;
      if (ref.startsWith("./") || ref.startsWith("docker://")) return;
      if (!/@[0-9a-f]{40}$/.test(ref)) fail(`${f}:${ln}: '${ref}' must pin a full 40-char commit sha`);
      if (!/#\s*v[0-9]+(\.[0-9]+)*\s*$/.test(line)) fail(`${f}:${ln}: '${ref}' needs a '# vX.Y.Z' comment`);
    });
    for (const ln of checkoutLines(ls)) fail(`${f}:${ln}: actions/checkout must set persist-credentials: false`);
    for (const ln of outsiderLines(ls)) fail(`${f}:${ln}: outsider event text (title, body, head_ref) inline; pass it through env: and quote the variable`);
    const missing = missingPermissions(ls);
    if (missing !== "") fail(`${f}: set permissions: at the top or on every job (missing on: ${missing.replace(/ $/, "")})`);
    if (ls.some((l) => /(^|[^a-z_])pull_request_target([^a-z_]|$)/.test(l))) {
      if (ls.some((l) => /github\.event\.pull_request\.head\.(sha|ref)|github\.head_ref/.test(l))) fail(`${f}: pull_request_target workflow must not check out the PR head`);
      ls.forEach((l, i) => { if (/^[^#]*refs\/pull\//.test(l)) fail(`${f}:${i + 1}: pull_request_target workflow must not check out refs/pull/<n> (the PR's code)`); });
      ls.forEach((l, i) => { if (/^[\s-]*uses:\s*["']?actions\/cache(\/[a-z]+)?@/.test(l)) fail(`${f}:${i + 1}: pull_request_target workflow must not use actions/cache (a PR can poison the base cache)`); });
    }
  }
  // Shipped GitLab templates: every image pinned by digest, its tag kept as a comment (one line: a map-form image fails).
  let images = 0;
  for (const p of glob(join(root, "plugins"))) {
    for (const ext of [".yml", ".yaml"]) {
      for (const x of glob(join(root, "plugins", p, "templates/gitlab"), ext)) {
        const f = `plugins/${p}/templates/gitlab/${x}`;
        lines(readText(join(root, f))).forEach((l, i) => {
          if (!/^[ \t-]*image:/.test(l)) return;
          images++;
          if (!/^[ \t-]*image:\s*["']?[^"'\s#]+@sha256:[0-9a-f]{64}["']?\s+#\s*\S/.test(l)) fail(`${f}:${i + 1}: image must pin @sha256:<64 hex> on one line with its tag as a '# <tag>' comment`);
        });
      }
    }
  }
  out.push(`check-sha-pins: ${bad} failure(s) (${n} external marketplace source(s), ${npx} npx package(s), ${uses} action use(s), ${images} GitLab image(s))`);
  return { out, bad };
}

export function main(argv: string[], defaultRoot: string): number {
  const root = resolve(argv[0] ?? defaultRoot);
  if (!isDir(root)) { console.error(`check-sha-pins: ${root}: not a directory`); return 1; }
  const { out, bad } = checkShaPins(root);
  console.log(out.join("\n"));
  return bad === 0 ? 0 : 1;
}

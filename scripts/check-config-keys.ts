// Gate: CONFIGURATION.md §2 and docs/SPEC.md §4.1 list exactly the config keys the kit reads: lib's KEYS, the old names
// of OLD_KEYS and the DROPPED keys (scripts/lib.canonical.ts of the tree checked). A doc key is the first cell of a
// table whose header starts "| Key" or "| Old"; a placeholder segment (`teams.<workflow>`) or a list `.*` is dropped. A doc
// key may name an object whose fields the list holds (`git.branches` for `git.branches.development`). A doc that is
// absent is skipped. And no file under plugins/*/src or plugins/*/skills names an old key outside the alias tables
// (each plugin's lib.ts), unless its line says "old".
// Usage: node scripts/check-config-keys.ts [ROOT]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(process.argv[2] || join(import.meta.dirname, ".."));
const norm = (k: string) => k.replace(/(\.<[^>]*>|\.\*)+$/, "");
const LIB = "scripts/lib.canonical.ts";
let lib: { KEYS: readonly string[]; OLD_KEYS: readonly (readonly [string, string])[]; DROPPED: readonly string[] };
try {
  lib = await import(pathToFileURL(join(ROOT, LIB)).href);
} catch {
  console.log(`FAIL ${LIB}: missing or does not load`);
  process.exit(1);
}
const keys = [...lib.KEYS, ...lib.OLD_KEYS.map(([old]) => old), ...lib.DROPPED].map(norm);

/** The first-cell keys of the "| Key" and "| Old" tables between the heading matching `from` and the next matching `to`. */
function docKeys(md: string, from: RegExp, to: RegExp): string[] {
  const out: string[] = [];
  let on = false, table = false;
  for (const l of md.split("\n")) {
    if (from.test(l)) on = true;
    else if (on && to.test(l)) break;
    if (!on) continue;
    if (!l.startsWith("|")) { table = false; continue; }
    if (/^\|\s*(Key|Old)\b/.test(l)) { table = true; continue; }
    const k = table ? /^\|\s*`([^`]+)`/.exec(l)?.[1] : undefined;
    if (k) out.push(norm(k));
  }
  return out;
}

const covers = (d: string, k: string) => k === d || k.startsWith(`${d}.`);
let bad = 0, docs = 0;
for (const [file, from, to] of [["CONFIGURATION.md", /^## 2\. /, /^## /], ["docs/SPEC.md", /^### 4\.1 /, /^##+ /]] as const) {
  if (!existsSync(join(ROOT, file))) { console.log(`config-keys: ${file} skipped, not in this tree`); continue; }
  docs++;
  const doc = docKeys(readFileSync(join(ROOT, file), "utf8"), from, to);
  if (!doc.length) { bad++; console.log(`FAIL ${file}: no "| Key" table found in its config keys section`); continue; }
  for (const k of keys) if (!doc.some((d) => covers(d, k))) { bad++; console.log(`FAIL ${file}: no row for ${k} (read by the kit, in ${LIB})`); }
  for (const d of new Set(doc)) if (!keys.some((k) => covers(d, k))) { bad++; console.log(`FAIL ${file}: row ${d} is no key the kit reads (not in ${LIB})`); }
}

// an old key named in plugin code or skill text, outside the alias tables
// each old path by its distinctive part: branchStrategy (not "development"), qualityGates.stop and skills.providers whole
const olds = [...new Set([...lib.OLD_KEYS.map(([old]) => old), ...lib.DROPPED].map((k) => {
  const seg = k.split(".");
  const leaf = seg[seg.length - 1]!;
  return /^(development|production)$/.test(leaf) ? seg[0]! : /^(stop|providers)$/.test(leaf) ? k : leaf;
}))];
const oldRe = new RegExp(`(^|[^A-Za-z0-9_.])(${olds.map((o) => o.replace(/\./g, "\\.")).join("|")})(?![A-Za-z0-9_])`);
const walk = (d: string): string[] =>
  existsSync(d) ? readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])) : [];
let scanned = 0;
for (const p of existsSync(join(ROOT, "plugins")) ? readdirSync(join(ROOT, "plugins")) : []) {
  for (const f of [...walk(join(ROOT, "plugins", p, "src")), ...walk(join(ROOT, "plugins", p, "skills"))]) {
    if (f.endsWith("/lib.ts") || !/\.(ts|mts|md)$/.test(f)) continue;
    scanned++;
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      const m = oldRe.exec(l);
      if (m && !/\bold\b/i.test(l)) { bad++; console.log(`FAIL ${f.slice(ROOT.length + 1)}:${i + 1}: names the old key ${m[2]}; use its new name (or say "old" on that line where it reads the alias)`); }
    });
  }
}
console.log(`check-config-keys: ${keys.length} key(s), ${docs} doc(s), ${scanned} plugin file(s), ${bad} failure(s)`);
process.exit(bad === 0 ? 0 : 1);

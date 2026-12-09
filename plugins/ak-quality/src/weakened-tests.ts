// The weakened-tests detector, shared by hooks/weakened-tests.ts (the Stop check) and bin/ak-check-all.ts (its step).
// git runs with argument arrays and -z output only; every Error here carries a fixed text (never a path or file text).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

// pathGlobRe(glob, strict): the RegExp a skipChecksWhenOnly glob means, .gitignore-style: * and ? stay inside one path segment,
// ** crosses /, **/ is zero or more folders, [...] is a class ([!...] negates); a glob without / matches the
// basename at any depth, one with / matches the path from the repository root; a trailing / means everything under it;
// \x escapes x (app/\[locale\]/** matches a literal [locale] folder). Case-insensitive. undefined: a pattern that
// cannot compile (a reversed range, an empty class) is unreadable, not a non-match; strict (qualityGates.testFiles
// only) also refuses an unclosed [ or {, which the default reads as a literal.
export function pathGlobRe(g: string, strict = false): RegExp | undefined {
  if (g.endsWith("/")) g += "**";
  let re = "^(.*/)?";
  if (g.includes("/")) [g, re] = [g.replace(/^\//, ""), "^"];
  for (let i = 0; i < g.length; i++) {
    let c = g[i];
    if (c === "\\") {
      c = g[++i] ?? "";
      re += c === "" ? "\\\\" : /[A-Za-z0-9]/.test(c) ? c : `\\${c}`;
    } else if (c === "*") {
      if (g[i + 1] !== "*") re += "[^/]*";
      else if (g[i + 2] === "/") [re, i] = [`${re}(.*/)?`, i + 2];
      else [re, i] = [`${re}.*`, i + 1];
    } else if (c === "?") re += "[^/]";
    else if (c === "[") {
      const e = g.indexOf("]", i + 1);
      if (e < 0) {
        if (strict) return undefined;
        re += "\\[";
      } else {
        const j = g.slice(i + 1, e);
        if (j === "") return undefined;
        re += `[${j.startsWith("!") ? `^/${j.slice(1)}` : j}]`;
        i = e;
      }
    } else if (strict && c === "{" && !g.includes("}", i + 1)) return undefined;
    else re += "].+^$()|{}".includes(c) ? `\\${c}` : c;
  }
  try {
    return new RegExp(`${re}$`, "is");
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- git

// gitBuf(root, args, deadline, input): git's stdout, undefined on a non-zero exit, a spawn error or the deadline (ms epoch;
// Infinity: none). GIT_OPTIONAL_LOCKS=0: a read never refreshes the index (no index.lock beside the user's git).
export function gitBuf(root: string, args: string[], deadline: number, input?: string): Buffer | undefined {
  const ms = deadline - Date.now();
  if (ms <= 0) return undefined;
  const r = spawnSync("git", ["-C", root, ...args], {
    input,
    timeout: Number.isFinite(ms) ? ms : undefined,
    maxBuffer: 1 << 30,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
  });
  return r.error || r.status !== 0 ? undefined : r.stdout;
}

// mergeBase(root, ref, deadline): the merge-base of HEAD with origin/<ref>, else <ref>; label names the ref that matched.
export function mergeBase(root: string, ref: string, deadline: number): { sha: string; label: string } | undefined {
  for (const label of [`origin/${ref}`, ref]) {
    const sha = gitBuf(root, ["merge-base", label, "HEAD"], deadline)?.toString().trim();
    if (sha && /^[0-9a-f]{40,64}$/.test(sha)) return { sha, label };
  }
  return undefined;
}

export interface Change {
  status: string; // A, D, M or T (U and gitlinks are left out)
  path: string;
  oldBlob: string; // all zeros: no old side
  newBlob: string; // all zeros: the working-tree file (or no new side for D)
}
export const ZERO = /^0+$/;

// changes(root, sha, deadline, head): the paths changed since sha (--no-renames: a move is a D and an A), against head in
// replay mode, else the working tree plus untracked files; undefined when git fails.
export function changes(root: string, sha: string, deadline: number, head?: string): Change[] | undefined {
  const raw = gitBuf(root, ["diff", "--raw", "-z", "--no-renames", "--abbrev=40", "--no-ext-diff", "--no-textconv", sha, ...(head ? [head] : []), "--"], deadline);
  if (!raw) return undefined;
  const out = new Map<string, Change>();
  const f = raw.toString("utf8").split("\0");
  for (let i = 0; i + 1 < f.length; i += 2) {
    const m = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])/.exec(f[i]);
    if (!m || m[5] === "U" || m[1] === "160000" || m[2] === "160000") continue;
    out.set(f[i + 1], { status: m[5], path: f[i + 1], oldBlob: m[3], newBlob: m[4] });
  }
  if (!head) {
    const o = gitBuf(root, ["ls-files", "-z", "-o", "--exclude-standard"], deadline);
    if (!o) return undefined;
    for (const p of o.toString("utf8").split("\0")) {
      if (!p) continue;
      const d = out.get(p);
      // a path removed from the index but still on disk (git rm --cached) is a change of its content, not a deletion
      out.set(p, d ? { ...d, status: "M", newBlob: "0".repeat(40) } : { status: "A", path: p, oldBlob: "0".repeat(40), newBlob: "0".repeat(40) });
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- test files

export type Lang = "js" | "py" | "go";
const JS = "(?:js|jsx|mjs|cjs|ts|tsx|mts|cts)";
// The built-in patterns, matched on the repository-relative path (README and SPEC list the same).
const BUILTIN: RegExp[] = [
  new RegExp(`(?:^|/)(?:[^/]*\\.(?:test|spec)|[^/]*[-_]test|test-[^/]*|test)\\.${JS}$`),
  new RegExp(`(?:^|/)(?:__tests__|test)/(?:[^/]+/)*[^/]+\\.${JS}$`),
  /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/,
  /(?:^|\/)[^/]*_test\.go$/,
];
const lang = (rel: string): Lang | undefined =>
  new RegExp(`\\.${JS}$`).test(rel) ? "js" : rel.endsWith(".py") ? "py" : rel.endsWith(".go") ? "go" : undefined;

// testFile(rel, globs): the language of a test file (a built-in pattern or a project glob), undefined for any other file.
export function testFile(rel: string, globs: RegExp[] = []): Lang | undefined {
  return BUILTIN.some((re) => re.test(rel)) || globs.some((re) => re.test(rel)) ? lang(rel) : undefined;
}

// ---------------------------------------------------------------- contents

export const CAP = 4 * 1024 * 1024; // a side over 4 MiB is not read (the report names the file)
const CHUNK = 32 * 1024 * 1024; // declared bytes per `git cat-file --batch` call
export type Content = string | "over" | "unreadable";
const OVER = "over";
const BAD = "unreadable";

// decode(b): UTF-8 text with \r\n read as \n; a NUL byte or invalid UTF-8 is unreadable.
export function decode(b: Buffer): Content {
  if (b.includes(0)) return BAD;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/\r\n/g, "\n");
  } catch {
    return BAD;
  }
}

// blobs(root, ids, deadline): each blob's content by id, through one `cat-file --batch-check` for the sizes and chunked
// `cat-file --batch` reads (ids only: no path reaches git's stdin); undefined when git fails or the deadline passes.
export function blobs(root: string, ids: string[], deadline: number): Map<string, Content> | undefined {
  const out = new Map<string, Content>();
  const want = [...new Set(ids)];
  if (!want.length) return out;
  const check = gitBuf(root, ["cat-file", "--batch-check"], deadline, want.map((i) => `${i}\n`).join(""));
  if (!check) return undefined;
  const sizes = new Map<string, number>();
  for (const l of check.toString().split("\n")) {
    const m = /^([0-9a-f]+) blob (\d+)$/.exec(l);
    if (m) sizes.set(m[1], Number(m[2]));
  }
  const read: string[][] = [[]];
  let sum = 0;
  for (const id of want) {
    const n = sizes.get(id);
    if (n === undefined) out.set(id, BAD);
    else if (n > CAP) out.set(id, OVER);
    else {
      if (sum + n > CHUNK && read.at(-1)!.length) {
        read.push([]);
        sum = 0;
      }
      read.at(-1)!.push(id);
      sum += n;
    }
  }
  for (const chunk of read) {
    if (!chunk.length) continue;
    const b = gitBuf(root, ["cat-file", "--batch"], deadline, chunk.map((i) => `${i}\n`).join(""));
    if (!b) return undefined;
    // each object: "<id> <type> <size>\n", <size> bytes, "\n"
    for (let at = 0; at < b.length; ) {
      const nl = b.indexOf(10, at);
      if (nl < 0) break;
      const m = /^([0-9a-f]+) (\S+) (\d+)$/.exec(b.subarray(at, nl).toString());
      if (!m) {
        at = nl + 1; // "<id> missing"
        continue;
      }
      const end = nl + 1 + Number(m[3]);
      out.set(m[1], m[2] === "blob" ? decode(b.subarray(nl + 1, end)) : BAD);
      at = end + 1;
    }
  }
  for (const id of want) if (!out.has(id)) out.set(id, BAD);
  return out;
}

// worktreeFile(root, rel): a working-tree file's content; only a regular file is read (a symlink, FIFO or device is
// unreadable), so committed content cannot hang the read or pull text from outside the checkout.
export function worktreeFile(root: string, rel: string): Content {
  const f = path.join(root, rel);
  try {
    const st = fs.lstatSync(f);
    if (!st.isFile()) return BAD;
    if (st.size > CAP) return OVER;
    const b = fs.readFileSync(f);
    return b.length > CAP ? OVER : decode(b);
  } catch {
    return BAD;
  }
}

// ---------------------------------------------------------------- lexers: comments and string contents blanked

export interface Masked {
  m: string; // same length as the source: comment text and string contents are spaces (quotes and newlines kept)
  cont: Set<number>; // 0-based lines that start inside a string or comment
}

// keywords that take an expression: a / after one (not after .) starts a regex
const RE_WORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);
// mask(src, lang): one linear pass per file; undefined (unreadable) when the file ends inside a string or comment.
export function mask(src: string, lang: Lang): Masked | undefined {
  const a = src.split("");
  const nl: number[] = []; // newlines inside a blanked span
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k++) {
      if (a[k] === "\n") nl.push(k);
      else a[k] = " ";
    }
  };
  // str(i, q, multi): the index of the quote closing the string opened at i ("\" escapes, no newline unless multi), -1 if none
  const str = (i: number, q: string, multi: boolean): number => {
    for (let j = i; j < src.length; j++) {
      const c = src[j];
      if (c === "\\") j++;
      else if (c === q[0]) return j;
      else if (c === "\n" && !multi) return -1;
    }
    return -1;
  };
  const n = src.length;
  let i = 0;
  if (lang === "py") {
    while (i < n) {
      const c = src[i];
      if (c === "#") {
        const e = src.indexOf("\n", i);
        blank(i + 1, e < 0 ? n : e);
        i = e < 0 ? n : e;
      } else if (c === "'" || c === '"') {
        const tri = src.startsWith(c.repeat(3), i);
        let j = i + (tri ? 3 : 1);
        if (tri) {
          for (; j < n && !src.startsWith(c.repeat(3), j); j++) if (src[j] === "\\") j++;
          if (j >= n) return undefined;
        } else if ((j = str(j, c, false)) < 0) return undefined;
        blank(i + (tri ? 3 : 1), j);
        i = j + (tri ? 3 : 1);
      } else i++;
    }
  } else {
    const tpl: number[] = []; // JS: brace depth at each open `${`
    let depth = 0;
    // JS, the previous-significant-token rule: value — the last token ends a value, so a / divides; dot — it is . (a word
    // after it is a property); lt — it is <; tags — the brace depth of each open JSX opening tag (<Name … >)
    let value = false;
    let dot = false;
    let lt = false;
    const tags: number[] = [];
    let inTpl = false;
    while (i < n) {
      const c = src[i];
      if (inTpl) {
        let j = i;
        for (; j < n && src[j] !== "`" && !(src[j] === "$" && src[j + 1] === "{"); j++) if (src[j] === "\\") j++;
        if (j >= n) return undefined;
        blank(i, j);
        if (src[j] === "`") [i, inTpl, value] = [j + 1, false, true];
        else [i, inTpl, value] = [j + 2, false, false], tpl.push(depth);
        [dot, lt] = [false, false];
        continue;
      }
      if (c === "/" && src[i + 1] === "/") {
        const e = src.indexOf("\n", i);
        blank(i + 2, e < 0 ? n : e);
        i = e < 0 ? n : e;
      } else if (c === "/" && src[i + 1] === "*") {
        const e = src.indexOf("*/", i + 2);
        if (e < 0) return undefined;
        blank(i + 2, e);
        i = e + 2;
      } else if (c === '"' || (c === "'" && lang === "js")) {
        const j = str(i + 1, c, false);
        if (j < 0 && c === "'") {
          // JSX text (<p>Don't</p>): a JS ' string never crosses a line, so an unclosed one is text up to the next tag,
          // expression or line end
          let e = i + 1;
          while (e < n && src[e] !== "\n" && src[e] !== "<" && src[e] !== "{") e++;
          blank(i + 1, e);
          i = e;
          continue;
        }
        if (j < 0) return undefined;
        blank(i + 1, j);
        [i, value, dot, lt] = [j + 1, true, false, false];
      } else if (c === "'" && lang === "go") {
        const j = str(i + 1, "'", false);
        if (j < 0) return undefined;
        blank(i + 1, j);
        i = j + 1;
      } else if (c === "`" && lang === "go") {
        const j = src.indexOf("`", i + 1);
        if (j < 0) return undefined;
        blank(i + 1, j);
        i = j + 1;
      } else if (c === "`") [i, inTpl] = [i + 1, true];
      // in a JSX opening tag, / before > is the self-closing marker: the tag ends and the element is a value
      else if (c === "/" && lang === "js" && tags.at(-1) === depth && /^\s*>/.test(src.slice(i + 1, i + 40))) {
        tags.pop();
        [i, value, dot, lt] = [src.indexOf(">", i) + 1, true, false, false];
      }
      // a / after a value divides; after any other token (and after < of a closing tag </p>, never a regex) it starts one
      else if (c === "/" && lang === "js" && !value && !lt) {
        let j = i + 1;
        for (let cls = false; j < n && (src[j] !== "/" || cls); j++) {
          if (src[j] === "\\") j++;
          else if (src[j] === "[") cls = true;
          else if (src[j] === "]") cls = false;
          else if (src[j] === "\n") return undefined;
        }
        if (j >= n) return undefined;
        blank(i + 1, j);
        [i, value, dot, lt] = [j + 1, true, false, false];
      } else if (/[\p{L}\p{N}_$]/u.test(c)) {
        const w = /[\p{L}\p{N}_$]+/uy;
        w.lastIndex = i;
        const word = w.exec(src)![0];
        // an identifier, a number or a property (any word after .) is a value; a keyword that takes an expression is not
        [i, value, dot, lt] = [i + word.length, dot || !RE_WORDS.has(word), false, false];
      } else {
        if (c === "{") depth++;
        else if (c === "}") {
          if (tpl.length && tpl.at(-1) === depth) {
            tpl.pop();
            [i, inTpl] = [i + 1, true];
            continue;
          }
          depth--;
        }
        if (!/\s/.test(c)) {
          const twin = (c === "+" || c === "-") && src[i + 1] === c;
          if (c === "<" && lang === "js" && !value && /[\p{L}_$>]/u.test(src[i + 1] ?? "")) tags.push(depth); // <Name or <> starts JSX
          else if (c === ">" && tags.at(-1) === depth) tags.pop(); // the opening tag ends; its children follow
          // ), ], } end a value; postfix !, ++, -- after a value keep it; every other punctuator starts an expression
          value = c === ")" || c === "]" || c === "}" || (value && (c === "!" || twin));
          [dot, lt] = [c === ".", c === "<"];
          if (twin) i++;
        }
        i++;
      }
    }
    if (inTpl || tpl.length) return undefined;
  }
  const cont = new Set<number>();
  if (nl.length) {
    const inside = new Set(nl);
    let line = 0;
    for (let k = 0; k < n; k++) if (src[k] === "\n" && (line++, inside.has(k))) cont.add(line);
  }
  return { m: a.join(""), cont };
}

// unquote(body): a JS or Python string literal's value (escapes read; quote style plays no part).
function unquote(body: string): string {
  return body.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|\r?\n|[\s\S])/g, (_, e: string, cp, u, x) => {
    if (cp || u || x) {
      const v = parseInt(cp ?? u ?? x, 16);
      return v <= 0x10ffff ? String.fromCodePoint(v) : "";
    }
    return e.startsWith("\n") || e.startsWith("\r") ? "" : ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "0": "\0" } as Record<string, string>)[e] ?? e;
  });
}

// ---------------------------------------------------------------- test names

const ID = "[\\p{L}\\p{N}_$]";
const TEST_MEMBERS = new Set(["only", "skip", "fixme", "concurrent", "failing", "serial", "sequential"]);
const JS_TEST = new RegExp(`(?<![\\p{L}\\p{N}_$.])(?:it|test|xit|xtest|fit|specify|xspecify)(?![\\p{L}\\p{N}_$])`, "gu");
const PRE_CALLS = new Set(["each", "for", "skipIf", "runIf"]); // members called before the title call (decision 49)

// chainAt(m, i, close): from the end i of a test root word, its chained members and the index of the ( that opens the
// title call (a string literal first) and of that literal's quote: it.only("t"), it.each(rows)("t"), it.each`table`("t"),
// test.skipIf(c).for(rows)("t"); open -1 when there is none.
function chainAt(m: string, i: number, close: (i: number) => number): { chain: string[]; open: number; q: number } {
  const chain: string[] = [];
  const lit = /\(\s*(['"`])/y;
  const ws = /\s*/y;
  const word = new RegExp(`\\s*(${ID}+)`, "uy");
  for (let k = i; ; ) {
    ws.lastIndex = k;
    ws.exec(m);
    k = ws.lastIndex;
    if (m[k] === ".") {
      word.lastIndex = k + 1;
      const w = word.exec(m);
      if (!w) break;
      chain.push(w[1]);
      k = word.lastIndex;
    } else if (m[k] === "(" && ((lit.lastIndex = k), lit.exec(m))) return { chain, open: k, q: lit.lastIndex - 1 };
    else if (m[k] === "(" && PRE_CALLS.has(chain.at(-1) ?? "")) {
      const e = close(k);
      if (e < 0) break;
      k = e + 1;
    } else if (m[k] === "<" && chain.length) {
      // a type argument (test.for<Row>(rows), decision 55): skip to its balanced >, never past a ; or 500 characters
      let d = 0;
      let e = k;
      for (; e < m.length && e < k + 500 && m[e] !== ";"; e++) if (m[e] === "<") d++;
      else if (m[e] === ">" && m[e - 1] !== "=" && --d === 0) break;
      if (d !== 0 || m[e] !== ">") break;
      k = e + 1;
    } else if (m[k] === "`" && chain.at(-1) === "each") {
      const e = m.indexOf("`", k + 1);
      if (e < 0) break;
      k = e + 1;
    } else break;
  }
  return { chain, open: -1, q: -1 };
}

export interface Test {
  name: string;
  line: number; // 0-based line of the title (JS) or the def/func line
  body?: string; // the source after the name to the test's end (decision 45 compares it); undefined when unbounded
  pos?: number; // JS: the index of the title's opening quote
  empty?: boolean; // its body holds no statement (decision 50: an empty new test replaces nothing)
}
// noComments(s): masked code with the comment marks left by mask() removed (their text is already blank)
const noComments = (s: string): string => s.replace(/\/\/|\/\*|\*\/|#/g, "");
// idle(code, lang): masked test code with no function call and no assertion statement (decision 52: such a test checks
// nothing): no callback, () => 0, noop, return, pass, _ = t, a bare timeout argument
const NOT_CALLS: Record<Lang, Set<string>> = {
  js: new Set(["function", "if", "for", "while", "switch", "catch", "with", "return", "typeof", "async", "await", "void", "delete", "in", "of"]),
  py: new Set(["if", "elif", "while", "for", "return", "and", "or", "not", "in", "is", "with", "yield", "await", "lambda", "del", "else", "except"]),
  go: new Set(["if", "for", "switch", "func", "return", "range", "select", "else"]),
};
function idle(code: string, lang: Lang): boolean {
  // a named function expression's own name is no call: function loads() {}, async function load(t) {}
  const c = noComments(code).replace(/(?<![\p{L}\p{N}_$])function(\s*\*)?\s+[\p{L}\p{N}_$]+/gu, "function$1");
  if (lang === "py" && /(?<![\p{L}\p{N}_])(?:assert|raise)(?![\p{L}\p{N}_])/u.test(c)) return false;
  for (const x of c.matchAll(/([\p{L}\p{N}_$]+|[)\]])\s*\(/gu)) if (!NOT_CALLS[lang].has(x[1])) return false;
  return true;
}

// closer(m, o, c): close(i), the index of the bracket c closing the bracket o at m[i], -1 if none; one linear pass over
// the masked text (no string or comment holds a bracket), run on first use.
function closer(m: string, o: string, c: string): (i: number) => number {
  let pairs: Map<number, number> | undefined;
  return (i) => {
    if (!pairs) {
      pairs = new Map();
      const st: number[] = [];
      for (let k = 0; k < m.length; k++) {
        if (m[k] === o) st.push(k);
        else if (m[k] === c && st.length) pairs.set(st.pop()!, k);
      }
    }
    return pairs.get(i) ?? -1;
  };
}
// lineAt(m): at(i), the 0-based line of index i
function lineAt(m: string): (i: number) => number {
  const nl: number[] = [];
  for (let k = m.indexOf("\n"); k >= 0; k = m.indexOf("\n", k + 1)) nl.push(k);
  return (i) => {
    let [lo, hi] = [0, nl.length]; // the count of newlines before i
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nl[mid] < i) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

// tests(src, mk, lang): the tests a file defines, in source order (a multiset: a repeated name counts twice).
// JS/TS: each it/test call (only/skip chains included) whose first argument is a string literal, named by its value.
// Python: module-level test* functions and test* methods of Test* or TestCase classes (Class.test_x). Go: top-level
// func Test<not lowercase>(… *testing.T), never TestMain. each/parametrize rows, t.Run subtests are no tests.
export function tests(src: string, mk: Masked, lang: Lang): Test[] {
  const out: Test[] = [];
  const m = mk.m;
  const at = lineAt(m);
  if (lang === "js") {
    const close = closer(m, "(", ")");
    const brace = closer(m, "{", "}");
    for (const x of m.matchAll(JS_TEST)) {
      const { chain, open, q } = chainAt(m, x.index + x[0].length, close);
      if (open < 0 || chain.some((c) => !TEST_MEMBERS.has(c) && !PRE_CALLS.has(c))) continue;
      const e = m.indexOf(m[q], q + 1);
      if (e < 0) continue;
      const title = src.slice(q + 1, e);
      if (m[q] === "`" && title.includes("${")) continue; // a computed title
      const k = close(open);
      // the body leaves out a node:test options object before the callback ({ skip: c } is no part of what the test runs)
      let from = e + 1;
      const opts = /\s*,\s*\{/y;
      opts.lastIndex = from;
      if (k >= 0 && opts.exec(m)) {
        const b = brace(opts.lastIndex - 1);
        if (b >= 0 && b < k && /^\s*,/.test(m.slice(b + 1, k))) from = b + 1;
      }
      out.push({ name: unquote(title), line: at(q), pos: q, body: k < 0 ? undefined : src.slice(from, k), empty: k >= 0 && idle(m.slice(from, k), "js") });
    }
  } else if (lang === "py") {
    const stack: { indent: number; cls?: string; test: boolean }[] = []; // test: a Test* or TestCase class
    const starts: number[] = []; // per line: the indent of a statement that starts there, -1 for none
    const defs: { t: Test; indent: number }[] = [];
    const lines = src.split("\n");
    let depth = 0; // open brackets: a line inside them continues a statement
    const mlines = m.split("\n");
    mlines.forEach((line, ln) => {
      const lineDepth = depth;
      for (const c of line) depth += "([{".includes(c) ? 1 : ")]}".includes(c) ? -1 : 0;
      if (depth < 0) depth = 0;
      const t = line.trimStart();
      starts[ln] = -1;
      if (!t || lineDepth > 0 || mk.cont.has(ln)) return;
      const indent = line.length - t.length;
      starts[ln] = indent;
      if (t.startsWith("@")) return;
      while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
      const parent = stack.at(-1);
      const cls = /^class\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?:\(([^)]*)\))?\s*:/u.exec(t);
      const def = /^(?:async\s+)?def\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(/u.exec(t);
      if (cls) stack.push({ indent, cls: cls[1], test: cls[1].startsWith("Test") || /\bTestCase\b/.test(cls[2] ?? "") });
      else if (def) {
        const name = !def[1].startsWith("test") ? undefined : !parent ? def[1] : parent.test ? `${parent.cls}.${def[1]}` : undefined;
        if (name) {
          const test: Test = { name, line: ln, body: lines[ln].slice(line.indexOf(def[1]) + def[1].length) };
          out.push(test);
          defs.push({ t: test, indent });
        }
        stack.push({ indent, test: false });
      }
    });
    // a def's body: its header after the name, then every line up to the next statement at its indent or less
    for (const { t, indent } of defs) {
      let k = t.line + 1;
      while (k < lines.length && !(starts[k] >= 0 && starts[k] <= indent)) k++;
      t.body = [t.body, ...lines.slice(t.line + 1, k)].join("\n");
      // empty: after the header's colon only pass, ..., a docstring or comments
      const code = [mlines[t.line].slice(mlines[t.line].indexOf("(")), ...mlines.slice(t.line + 1, k)].join("\n");
      const rest = /^\([\s\S]*?\)\s*(?:->[^:]*)?:([\s\S]*)$/.exec(code)?.[1];
      t.empty = rest !== undefined && idle(rest, "py");
    }
  } else {
    const close = closer(m, "{", "}");
    const re = /^func\s+(Test(?!\p{Ll})[\p{L}\p{N}_]*)\s*\(\s*[\p{L}_][\p{L}\p{N}_]*\s+\*\s*testing\.T\s*\)/gmu;
    for (const x of m.matchAll(re)) {
      if (x[1] === "TestMain") continue;
      const from = x.index + x[0].indexOf(x[1]) + x[1].length;
      const b = m.indexOf("{", x.index + x[0].length);
      const k = b < 0 ? -1 : close(b);
      out.push({ name: x[1], line: at(x.index), body: k < 0 ? undefined : src.slice(from, k + 1), empty: k >= 0 && idle(m.slice(b + 1, k), "go") });
    }
  }
  return out;
}
// names(src, mk, lang): the names of tests().
export const names = (src: string, mk: Masked, lang: Lang): string[] => tests(src, mk, lang).map((t) => t.name);

// ---------------------------------------------------------------- markers

export interface Marker {
  kind: "skip" | "only";
  line: number; // 1-based
  text: string; // the marker's source line, trimmed
  snippet: string; // from the line's first character, a call over several lines joined on single spaces
  cond?: boolean; // a skip with a condition (an expression, not true or a reason string): it.skipIf(c), { skip: c }, skipif(c, …)
  test?: string; // the test a conditional skip applies to, when it is one test (decision 44)
  group?: string[]; // the tests a conditional skip over a group or an alias applies to (decision 54)
}
const JS_ROOT = "it|test|describe|suite|context|specify|xit|xtest|xdescribe|xcontext|xspecify|fit|fdescribe";
const NOT_AFTER = "(?<![\\p{L}\\p{N}_$.])"; // model.fit( and my_it( are no markers
const JS_MARK = new RegExp(`${NOT_AFTER}(${JS_ROOT})((?:\\s*\\.\\s*${ID}+)*)\\s*\\(`, "gu");
const JS_CALL = new RegExp(`${NOT_AFTER}(it|test|describe|suite)\\s*\\(`, "gu"); // node:test calls whose options may hold skip/only
const ROWS: Record<Lang, [RegExp, "skip"][]> = {
  js: [[new RegExp(`${NOT_AFTER}(?:t|this)\\s*\\.\\s*skip\\s*\\(`, "gu"), "skip"]],
  py: [
    [/@\s*pytest\.mark\.skip(?:if)?\b/gu, "skip"],
    [/(?<![\p{L}\p{N}_.])pytest\.skip\s*\(/gu, "skip"],
    [/(?<![\p{L}\p{N}_.])pytestmark\s*=\s*\[?\s*pytest\.mark\.skip(?:if)?\b/gu, "skip"],
    [/@\s*unittest\.skip(?:If|Unless)?\b/gu, "skip"],
    [/(?<![\p{L}\p{N}_.])self\.skipTest\s*\(/gu, "skip"],
    [/(?<![\p{L}\p{N}_.])raise\s+unittest\.SkipTest\b/gu, "skip"],
  ],
  go: [[/(?<![\p{L}\p{N}_.])t\.Skip(?:f|Now)?\s*\(/gu, "skip"]],
};

// markers(src, mk, lang, ts): the skip and only markers a file holds (in code: never in a comment or string), in source
// order; ts: the file's tests (Python: a conditional decorator names the def below it).
export function markers(src: string, mk: Masked, lang: Lang, ts?: Test[]): Marker[] {
  const m = mk.m;
  const at: [number, "skip" | "only", { cond?: boolean; test?: string; group?: string[] }?][] = [];
  const close = closer(m, "(", ")");
  let lines: ((i: number) => number) | undefined; // below()'s line index, built on first use
  // title(i): the string-literal value that opens the arguments of the call whose ( is at i, undefined for none
  const title = (i: number): string | undefined => {
    const r = /\(\s*(['"`])/y;
    r.lastIndex = i;
    const x = r.exec(m);
    const e = x ? m.indexOf(x[1], r.lastIndex) : -1;
    return e < 0 || (x![1] === "`" && src.slice(r.lastIndex, e).includes("${")) ? undefined : unquote(src.slice(r.lastIndex, e));
  };
  for (const [re, kind] of ROWS[lang])
    for (const x of m.matchAll(re)) {
      // Python skipif, skipIf, skipUnless decorators: conditional unless the condition is True; their test is the def below
      if (lang === "py" && x[0].startsWith("@") && /(?:skipif|skipIf|skipUnless)$/.test(x[0])) {
        const o = /\s*\(/y;
        o.lastIndex = x.index + x[0].length;
        const k = o.exec(m) ? close(o.lastIndex - 1) : -1;
        if (k >= 0) {
          const first = src.slice(o.lastIndex, k).split(",")[0].trim();
          at.push([x.index, kind, { cond: first !== "True", test: below(k + 1) }]);
          continue;
        }
      }
      at.push([x.index, kind]);
    }
  // group(root, open): the titles a conditional skip over a group covers (decision 54): the tests inside a describe/suite/
  // context call whose ( is at open, or those called through an alias (const t = test.runIf(c); t("x", …))
  function group(root: string, open: number, i: number): string[] | undefined {
    if (open >= 0 && /^(describe|suite|context)$/.test(root)) {
      const end = close(open);
      return end < 0 ? undefined : (ts ?? tests(src, mk, lang)).filter((t) => t.pos !== undefined && t.pos > open && t.pos < end).map((t) => t.name);
    }
    const alias = open < 0 && /(?:const|let|var)\s+([\p{L}\p{N}_$]+)\s*=\s*$/u.exec(m.slice(Math.max(0, i - 200), i))?.[1];
    if (!alias) return undefined;
    const out: string[] = [];
    for (const c of m.matchAll(new RegExp(`${NOT_AFTER}${alias.replace(/\$/g, "\\$")}\\s*(?=\\()`, "gu"))) {
      const t = title(c.index + c[0].length);
      if (t !== undefined) out.push(t);
    }
    return out;
  }
  // below(i): the test defined by the first def after i past further decorators (Python); shortcut: looks 50 lines
  // ahead at most, so a stack of decorators cannot make the pass quadratic
  function below(i: number): string | undefined {
    for (let p = m.indexOf("\n", i), n = 0; p >= 0 && n < 50; n++) {
      const e = m.indexOf("\n", p + 1);
      const line = m.slice(p + 1, e < 0 ? m.length : e);
      const t = line.trimStart();
      if (t.startsWith("@")) {
        const o = line.indexOf("(");
        const k = o < 0 ? -1 : close(p + 1 + o);
        p = k < 0 ? (e < 0 ? -1 : e) : m.indexOf("\n", k) < 0 ? -1 : m.indexOf("\n", k);
        continue;
      }
      if (t === "") {
        p = e;
        continue;
      }
      if (!/^(?:async\s+)?def\s/.test(t)) return undefined;
      const ln = (lines ??= lineAt(m))(p + 1);
      return (ts ?? tests(src, mk, lang)).find((x) => x.line === ln)?.name;
    }
    return undefined;
  }
  if (lang === "js") {
    for (const x of m.matchAll(JS_MARK)) {
      const root = x[1];
      let kind: "skip" | "only" | undefined = root.startsWith("x") ? "skip" : root === "fit" || root === "fdescribe" ? "only" : undefined;
      const chain = x[2].split(".").map((s) => s.trim());
      for (const c of chain) {
        if (kind) break;
        kind = c === "only" ? "only" : c === "skip" || c === "fixme" || c === "skipIf" || c === "runIf" ? "skip" : undefined;
      }
      if (!kind) continue;
      // it.skipIf(c)("title", …), it.runIf(c)…, also before .each(rows)/.for(rows): conditional unless c is true (skipIf)
      // or false (runIf); its test is the title of the call they lead to
      const open = x.index + x[0].length - 1;
      const last = chain.at(-1);
      const k = last === "skipIf" || last === "runIf" ? close(open) : -1;
      if (k >= 0) {
        const cond = src.slice(open + 1, k).trim() !== (last === "skipIf" ? "true" : "false");
        const t = chainAt(m, x.index + root.length, close).open;
        if (/^(it|test)$/.test(root) && t >= 0) at.push([x.index, kind, { cond, test: title(t) }]);
        else at.push([x.index, kind, { cond, group: group(root, t, x.index) }]);
      } else at.push([x.index, kind]);
    }
    // node:test { skip … } / { only … }: a key of an object literal that is an argument of an it|test|describe|suite( call
    const calls = new Map([...m.matchAll(JS_CALL)].map((x) => [x.index + x[0].length - 1, x[1]]));
    const st: { call?: number; opts: boolean }[] = [];
    let [p1, p2] = ["", ""]; // the last two characters that are not blank
    const key = /(skip|only)\s*(?::\s*(false\b)?|,|\})/y;
    for (let i = 0; i < m.length; i++) {
      const c = m[i];
      if (c === "(" || c === "[" || c === "{") {
        const top = st.at(-1);
        st.push({ call: c === "(" && calls.has(i) ? i : undefined, opts: c === "{" && top?.call !== undefined && p1 !== ")" && !(p1 === ">" && p2 === "=") });
      } else if (c === ")" || c === "]" || c === "}") st.pop();
      else if ((c === "s" || c === "o") && st.at(-1)?.opts && (p1 === "{" || p1 === ",")) {
        key.lastIndex = i;
        const r = key.exec(m);
        if (r && !r[2]) {
          // { skip: true } and { skip: "reason" } always skip; { skip: <expression> } and { skip } depend on a condition
          const cond = r[1] === "skip" && !(r[0].includes(":") && /^(?:true\b|['"`])/.test(m.slice(key.lastIndex, key.lastIndex + 5)));
          const call = st.at(-2)?.call;
          at.push([i, r[1] as "skip" | "only", cond && call !== undefined && /^(it|test)$/.test(calls.get(call)!) ? { cond, test: title(call) } : undefined]);
        }
      }
      if (c !== " " && c !== "\t" && c !== "\n") [p2, p1] = [p1, c];
    }
  }
  if (!at.length) return [];
  const starts = [0];
  for (let i = src.indexOf("\n"); i >= 0; i = src.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineOf = (i: number): number => {
    let [lo, hi] = [0, starts.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const text = (l: number): string => src.slice(starts[l], (starts[l + 1] ?? src.length + 1) - 1);
  return at
    .sort((a, b) => a[0] - b[0])
    .map(([i, kind, extra]) => {
      const l = lineOf(i);
      let snippet = text(l).trim();
      // a call whose arguments go on: the next lines joined (no space after an opening bracket)
      for (let k = l + 1; k < starts.length && k < l + 5 && /[([,]$/.test(snippet) && snippet.length < 80; k++)
        snippet += (/[([]$/.test(snippet) ? "" : " ") + text(k).trim();
      return { kind, line: l + 1, text: text(l).trim(), snippet, ...(extra?.cond ? extra : {}) };
    });
}

// added(old, now, oldSrc): per kind, the markers the new side holds beyond the old side's count: those whose line is not in
// the old file first, else the last ones (a reformatted, retitled or moved base marker is none).
export function added(old: Marker[], now: Marker[], oldSrc: string): Marker[] {
  const seen = new Set(oldSrc.split("\n").map((l) => l.trim()));
  const out: Marker[] = [];
  for (const kind of ["skip", "only"] as const) {
    const n = now.filter((x) => x.kind === kind);
    const extra = n.length - old.filter((x) => x.kind === kind).length;
    if (extra <= 0) continue;
    const pick = n.filter((x) => !seen.has(x.text)).slice(0, extra);
    for (const x of n.slice().reverse()) if (pick.length < extra && !pick.includes(x)) pick.push(x);
    out.push(...pick);
  }
  return out.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------- findings

// "replaced test" (decision 48) is a note: shown in the report and /check-all, never a block or a failed run.
export type Kind = "deleted test file" | "deleted test" | "added skip" | "added only" | "replaced test";
export const KINDS: readonly Kind[] = ["deleted test file", "deleted test", "added skip", "added only", "replaced test"];
export const NOTE: Kind = "replaced test";
export interface Finding {
  kind: Kind;
  path: string; // repository-relative, as git stores it
  name?: string; // deleted or replaced test
  now?: string; // replaced test: the test that appeared in its place
  line?: number; // added marker
  snippet?: string; // added marker
}
export interface Found {
  findings: Finding[];
  over: string[]; // test files over the read cap, not checked
  unreadable: string[]; // test files not checked (binary, not UTF-8, a lexer that cannot finish)
  broke: string[]; // of those, the files readable and under the cap on the base: this change made them so (decision 58)
}
interface Side {
  src: string;
  tests: Test[];
  names: string[];
  marks: Marker[];
}
const bytewise = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));
const count = (xs: string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
// minus(a, b, key): a's items beyond b's counts (by key), in a's order
const minus = <T>(a: T[], b: T[], key: (x: T) => string = String): T[] => {
  const left = count(b.map(key));
  return a.filter((x) => {
    const n = left.get(key(x)) ?? 0;
    if (n) left.set(key(x), n - 1);
    return !n;
  });
};
const byName = (t: Test): string => t.name;
const norm = (b: string): string => b.replace(/\s+/g, " ").trim();

// findings(root, base, globs, deadline, head, pre): the weakened tests of the change since base (the working tree, or head in
// replay mode). A test is moved, not deleted, when another test file of the change gains its name; a deleted test file
// is compared with the added test file that gains most of its names; pre: the change set, when already read. undefined:
// git failed or the deadline passed.
export function findings(root: string, base: string, globs: RegExp[], deadline: number, head?: string, pre?: Change[]): Found | undefined {
  const cs = pre ?? changes(root, base, deadline, head);
  if (!cs) return undefined;
  const changed = cs.filter((c) => testFile(c.path, globs)).sort((a, b) => bytewise(a.path, b.path));
  const ids = changed.filter((c) => c.status !== "A").map((c) => c.oldBlob);
  if (head) ids.push(...changed.filter((c) => c.status !== "D").map((c) => c.newBlob));
  const b = blobs(root, ids, deadline);
  if (!b) return undefined;
  const parse = (c: Content, lang: Lang): Side | Content => {
    if (c === "over" || c === "unreadable") return c;
    const mk = mask(c, lang);
    if (!mk) return "unreadable";
    const ts = tests(c, mk, lang);
    return { src: c, tests: ts, names: ts.map(byName), marks: markers(c, mk, lang, ts) };
  };
  const out: Found = { findings: [], over: [], unreadable: [], broke: [] };
  type File = { path: string; lang: Lang; old?: Side; now?: Side };
  const files: File[] = [];
  for (const c of changed) {
    if (Date.now() > deadline) return undefined;
    const lang = testFile(c.path, globs)!;
    const old = c.status === "A" ? undefined : parse(b.get(c.oldBlob) ?? "unreadable", lang);
    const now = c.status === "D" ? undefined : parse(head ? (b.get(c.newBlob) ?? "unreadable") : worktreeFile(root, c.path), lang);
    if ((now === "over" || now === "unreadable") && typeof old === "object") out.broke.push(c.path);
    if (old === "over" || now === "over") out.over.push(c.path);
    else if (old === "unreadable" || now === "unreadable") out.unreadable.push(c.path);
    else files.push({ path: c.path, lang, old: old as Side | undefined, now: now as Side | undefined });
  }
  // a deleted test file pairs with the added one (no base at its path) that gains most of its names (the first in path
  // order on a tie); scores add up over the added files holding each name, so a moved folder pairs in about linear time
  const gone = files.filter((f) => f.old && !f.now && f.old.names.length);
  const fresh = files.filter((f) => !f.old && f.now);
  const pos = new Map(fresh.map((a, i) => [a, i]));
  const holders = new Map<string, [File, number][]>(); // lang\0name → the added files holding it, with its count there
  for (const a of fresh)
    for (const [n, k] of count(a.now!.names)) {
      const key = `${a.lang}\0${n}`;
      if (!holders.has(key)) holders.set(key, []);
      holders.get(key)!.push([a, k]);
    }
  const taken = new Set<File>();
  const units: File[] = files.filter((f) => f.old && f.now);
  const lone: File[] = [];
  for (const d of gone) {
    if (Date.now() > deadline) return undefined;
    const score = new Map<File, number>();
    for (const [n, k] of count(d.old!.names))
      for (const [a, j] of holders.get(`${d.lang}\0${n}`) ?? []) if (!taken.has(a)) score.set(a, (score.get(a) ?? 0) + Math.min(k, j));
    let best: File | undefined;
    let most = 0;
    for (const [a, n] of score) if (n > most || (n === most && pos.get(a)! < pos.get(best!)!)) [best, most] = [a, n];
    if (best) {
      taken.add(best);
      units.push({ ...best, old: d.old });
    } else lone.push(d);
  }
  units.push(...fresh.filter((a) => !taken.has(a)));
  units.sort((x, y) => bytewise(x.path, y.path));
  // a name lost in a file whose body a name the same file gains holds (whitespace aside) is renamed (decision 45); one
  // added body absorbs one loss
  const lostIn = new Map<File, string[]>();
  const renamedIn = new Map<File, string[]>(); // names a same-body rename took over (decision 51: not new)
  type Gain = { name: string; used: boolean; empty?: boolean; body?: string }; // used: it absorbed a loss of another file (a move)
  const gainIn = new Map<File, Gain[]>();
  const pool = new Map<string, Gain[]>();
  for (const u of units) {
    const gained = minus(u.now!.tests, u.old?.tests ?? [], byName);
    const bodies = new Map<string, Test[]>();
    for (const g of gained) if (g.body !== undefined) bodies.set(norm(g.body), [...(bodies.get(norm(g.body)) ?? []), g]);
    const renamed = new Set<Test>();
    const lost = minus(u.old?.tests ?? [], u.now!.tests, byName).filter((l) => {
      const g = l.body === undefined ? undefined : bodies.get(norm(l.body))?.shift();
      if (g) renamed.add(g);
      return !g;
    });
    lostIn.set(u, lost.map(byName));
    renamedIn.set(u, [...renamed].map(byName));
    // a name lost in one file is moved when another test file gains it (one gain absorbs one loss)
    const free = gained.filter((g) => !renamed.has(g)).map((g) => ({ name: g.name, used: false, empty: g.empty, body: g.body }));
    gainIn.set(u, free);
    for (const g of free) {
      const k = `${u.lang}\0${g.name}`;
      if (!pool.has(k)) pool.set(k, []);
      pool.get(k)!.push(g);
    }
  }
  const moved = (lang: Lang, n: string): boolean => {
    const g = pool.get(`${lang}\0${n}`)?.shift();
    if (g) g.used = true;
    return !!g;
  };
  const sources = [...units.map((u) => ({ u, lone: false })), ...lone.map((u) => ({ u, lone: true }))].sort((x, y) => bytewise(x.u.path, y.u.path));
  // every move is settled before a file's own new tests stand in for its missing ones
  const plan = sources.map(({ u, lone: isLone }) => {
    const lost = isLone ? u.old!.names : lostIn.get(u)!;
    return { u, isLone, lost, missing: lost.filter((n) => !moved(u.lang, n)) };
  });
  for (const { u, isLone, lost, missing } of plan) {
    // decision 48: a missing test beside a new test of the same file (in order) is a replaced test, a note; an empty new
    // test replaces nothing (decision 50)
    const fresh = isLone ? [] : gainIn.get(u)!.filter((g) => !g.used && !g.empty);
    if (isLone && missing.length === lost.length) out.findings.push({ kind: "deleted test file", path: u.path });
    else {
      const by = replacements(missing, u.old?.tests ?? [], fresh);
      missing.forEach((name, i) =>
        out.findings.push(by[i] ? { kind: NOTE, path: u.path, name, now: by[i]!.name } : { kind: "deleted test", path: u.path, name }),
      );
    }
    // decision 44: a conditional skip on a test new in this file is none (an unconditional one still counts)
    // decision 51: a test a rename or a move took over keeps the old test's standing, so it is not new
    const known = new Set([...(u.old?.names ?? []), ...(isLone ? [] : [...renamedIn.get(u)!, ...gainIn.get(u)!.filter((g) => g.used).map((g) => g.name)])]);
    // decision 54: the same for a conditional skip over a group or an alias whose tests are all new
    const isNew = (n: string): boolean => !known.has(n);
    const marks = isLone ? [] : u.now!.marks.filter((m) => !(m.cond && ((m.test !== undefined && isNew(m.test)) || (m.group?.length && m.group.every(isNew)))));
    if (!isLone)
      for (const m of added(u.old?.marks ?? [], marks, u.old?.src ?? ""))
        out.findings.push({ kind: m.kind === "skip" ? "added skip" : "added only", path: u.path, line: m.line, snippet: m.snippet });
  }
  out.findings.sort((x, y) => KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind) || bytewise(x.path, y.path) || (x.line ?? 0) - (y.line ?? 0));
  out.over.sort(bytewise);
  out.unreadable.sort(bytewise);
  out.broke.sort(bytewise);
  return out;
}

// replacements(missing, old, fresh): for each missing name, the new test that replaces it (decision 53): pairs taken by
// the highest share of body tokens (shared over the larger body's count) first (ties in file order), so a retitle lower in the file pairs with its own old test.
// shortcut: scores every pair, so a file with over 40,000 pairs keeps file order; a hand edit never comes near it.
function replacements<G extends { name: string; body?: string }>(missing: string[], old: Test[], fresh: G[]): (G | undefined)[] {
  const out: (G | undefined)[] = missing.map(() => undefined);
  if (!missing.length || !fresh.length) return out;
  if (missing.length * fresh.length > 40_000) {
    missing.forEach((_, i) => (out[i] = fresh[i]));
    return out;
  }
  const size = (t: Map<string, number>): number => [...t.values()].reduce((x, y) => x + y, 0);
  const tok = (b?: string): Map<string, number> => count((b ?? "").match(/[\p{L}\p{N}_$]+|\S/gu) ?? []);
  const bodyOf = new Map<string, string | undefined>();
  for (const t of old) if (!bodyOf.has(t.name)) bodyOf.set(t.name, t.body);
  const mt = missing.map((n) => tok(bodyOf.get(n)));
  const ft = fresh.map((g) => tok(g.body));
  const pairs: [number, number, number][] = [];
  mt.forEach((a, i) =>
    ft.forEach((b, j) => {
      // the share of the larger body: a big removed test never outscores a small retitle's own old body
      let n = 0;
      for (const [k, c] of a) n += Math.min(c, b.get(k) ?? 0);
      pairs.push([n / Math.max(size(a), size(b), 1), i, j]);
    }),
  );
  pairs.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
  const taken = new Set<number>();
  for (const [, i, j] of pairs)
    if (!out[i] && !taken.has(j)) {
      out[i] = fresh[j];
      taken.add(j);
    }
  return out;
}

// ---------------------------------------------------------------- messages: the report, block, cap, check-all and glob notices

// visible(s, cut, quoted): file or config text made safe to print: one trailing \r dropped, cut to 60 code points (…),
// then every control, format (bidi, zero-width, BOM, soft hyphen, tag) or line separator character written as its escape
// text (\t, \x1b, \u202E, \u{E0041}), so no file text can start a CI log line, reorder a finding line or hide text;
// quoted also escapes " and \.
export function visible(s: string, cut = false, quoted = false): string {
  if (s.endsWith("\r")) s = s.slice(0, -1);
  if (cut) {
    const cps = Array.from(s);
    if (cps.length > 60) s = `${cps.slice(0, 60).join("")}…`;
  }
  let o = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (quoted && (ch === '"' || ch === "\\")) o += `\\${ch}`;
    else if (c === 9 || c === 10 || c === 13) o += c === 9 ? "\\t" : c === 10 ? "\\n" : "\\r";
    else if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) o += `\\x${c.toString(16).padStart(2, "0")}`;
    else if (/[\p{Cf}\p{Zl}\p{Zp}]/u.test(ch)) o += c > 0xffff ? `\\u{${c.toString(16).toUpperCase()}}` : `\\u${c.toString(16).toUpperCase().padStart(4, "0")}`;
    else o += ch;
  }
  return o;
}

export type Surface = "report" | "block" | "cap" | "ci-report" | "ci-strict";
export interface Block {
  root?: string; // a checkout heading (Stop, several checkouts or another worktree); never in /check-all
  base: string; // the ref the merge-base came from (origin/develop)
  findings: Finding[];
  over: string[];
  unreadable?: string[];
  broke?: string[]; // files this change made unreadable or over the cap (decision 58): in the block too
}
export const MAX_LINES = 20;
export const BUDGET = 10_000; // ms for one scan (the Stop check's whole stop, one ak-check-all step); past it: no answer
const FOOT_R = '(ak-quality: weakened-tests; hooks.weakenedTests: "strict" to block, "off" to disable)';
const FOOT_S = '(ak-quality: weakened-tests; hooks.weakenedTests: "on" to report only, "off" to disable)';
const LOOSE = "Loosened assertions are not checked here; the semantic review covers them.";
const BODY_R = "These tests no longer run. Restore them, or have the agent say why each one goes (a moved test names its new path).";
const BODY_S =
  'Restore each one, or, when it must go (moved, feature removed), say why on its own line in your final message: "<path>: <reason>". Do not stop again with these tests weakened and no reason given.';
const HEAD: Record<Surface, string> = {
  report: " — report only:",
  "ci-report": " — report only:",
  block: " — restore them before finishing:",
  cap: " still present after 2 blocks — the agent ended the turn with them:",
  "ci-strict": ":",
};
const TAIL: Record<Surface, string[]> = {
  report: [BODY_R, LOOSE, FOOT_R],
  "ci-report": [BODY_R, LOOSE, FOOT_R],
  block: [BODY_S, FOOT_S],
  cap: ["Check the reasons in the agent's final message before accepting the change.", LOOSE, FOOT_S],
  "ci-strict": [BODY_R, LOOSE, FOOT_S],
};

// line(f): one finding line, plain text.
export function line(f: Finding): string {
  const p = visible(f.path);
  if (f.kind === "deleted test file") return `- deleted test file: ${p}`;
  if (f.kind === "deleted test") return `- deleted test: ${p}  "${visible(f.name ?? "", true, true)}"`;
  if (f.kind === NOTE) return `- replaced test: ${p}  "${visible(f.name ?? "", true, true)}" (now "${visible(f.now ?? "", true, true)}")`;
  const s = `- ${f.kind}: ${p}:${f.line}  ${visible(f.snippet ?? "", true)}`;
  return f.kind === "added only" ? `${s} (every other test in the file stops running)` : s;
}

// render(surface, blocks): the message, one block per checkout; at most 20 finding lines per block, then "… and <n> more";
// files over the read cap are named after them.
export function render(surface: Surface, blocks: Block[]): string {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.root !== undefined) out.push(`${visible(b.root)}:`);
    out.push(`Weakened tests (ak-quality) since ${visible(b.base)}${HEAD[surface]}`);
    // a replaced test is a note: never in the agent's block or the cap notice
    const fs = surface === "block" || surface === "cap" ? b.findings.filter((f) => f.kind !== NOTE) : b.findings;
    out.push(...fs.slice(0, MAX_LINES).map(line));
    if (fs.length > MAX_LINES) out.push(`… and ${fs.length - MAX_LINES} more`);
    // a file not checked is a note (decision 56), unless this change made it so (decision 58): that one blocks too
    const broke = new Set(b.broke ?? []);
    const why = surface === "block" || surface === "cap" || surface === "ci-strict"; // the report keeps the plain note
    const shown = (p: string): boolean => (surface !== "block" && surface !== "cap") || broke.has(p);
    out.push(...b.over.filter(shown).map((p) => `- not checked: ${visible(p)} (over the 4 MiB read cap${why && broke.has(p) ? "; under it on the base" : ""})`));
    out.push(...(b.unreadable ?? []).filter(shown).map((p) => `- not checked: ${visible(p)} (cannot be read${why && broke.has(p) ? "; it could be on the base" : ""})`));
  }
  return [...out, ...TAIL[surface]].join("\n");
}

// globNotice(glob, reason): the one-line notice for a qualityGates.testFiles entry the check ignores (C7).
export const globNotice = (glob: string, reason: string): string =>
  `Weakened tests: ignored test-file glob "${visible(glob, true, true)}" (${reason}); built-in conventions still checked. (ak-quality: weakened-tests; hooks.weakenedTests: "off" to disable)`;

// ---------------------------------------------------------------- project globs

// testGlobs(v): the qualityGates.testFiles globs (strict syntax) and the entries dropped, each with its reason; a glob
// leaving the repository or with more than 4 ** cannot run (it is matched against every changed path).
export function testGlobs(v: unknown): { res: RegExp[]; bad: [string, string][] } {
  const out: { res: RegExp[]; bad: [string, string][] } = { res: [], bad: [] };
  if (v === undefined) return out;
  if (!Array.isArray(v)) return { ...out, bad: [[typeof v === "string" ? v : JSON.stringify(v) ?? String(v), "not a list"]] };
  for (const g of v) {
    if (typeof g !== "string") out.bad.push([JSON.stringify(g) ?? String(g), "not a string"]);
    else if (g.startsWith("/") || g.split("/").includes("..")) out.bad.push([g, "leaves the repository"]);
    else {
      const re = g && (g.match(/\*\*/g)?.length ?? 0) <= 4 ? pathGlobRe(g, true) : undefined;
      if (re) out.res.push(re);
      else out.bad.push([g, "cannot compile"]);
    }
  }
  return out;
}

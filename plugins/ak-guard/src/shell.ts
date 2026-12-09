// ak-guard shell reader: how the guards read a Bash command. One tokenizer (shellParse) reads it once; read() walks
// its commands, the code it hands a shell (3 levels deep) and the cd / NAME=value state, and every hook decides from
// that reading. Honest accidents, not adversaries (README "What the guards do not see"): what is not literal text
// asks (or denies, in the two fail-closed hooks) rather than being resolved. Only ak-guard reads shell commands.

import * as fs from "node:fs";
import * as path from "node:path";
import { grepE, homeDir, normpath } from "./lib.ts";

export const TMP = "@TMP@"; // a fresh mktemp dir (NAME=$(mktemp …)), in a path read()'s state resolves

// ---------------------------------------------------------------- the shell tokenizer
// shellParse(cmd): a command line as bash reads it, in one linear pass: simple commands (words with quotes and
// escapes removed), heredocs, here-strings and pipes. Quotes ('…', "…", $'…'), \ escapes, \⏎ continuations (none in
// '…' or in a quoted-tag heredoc body), # comments, operators, redirections (`redirs`, their target is no word), $(…),
// `…` and <(…) (their commands are commands too, `up` = the command they sit in), $((…)) and ((…)) (arithmetic: no
// heredoc, no command). A heredoc's tag is its whole word, quotes removed; its body starts at the line's end and runs
// to the line that equals the tag (<<-: tabs stripped). An unclosed quote or heredoc reads the rest as code too (fail
// safe). Nesting past DEEP levels sets `deep` (the guards then ask, or deny, instead of reading on).
export interface ShWord {
  v: string; // the value bash passes: quotes and escapes removed, $… kept as written
  x: boolean; // holds an expansion ($…, `…`)
}
export interface ShCmd {
  w: ShWord[];
  docs: ShDoc[]; // its heredocs
  strs: ShWord[]; // its here-strings (<<<)
  next?: ShCmd; // the command its stdout pipes into
  up?: ShCmd; // the command whose word holds this $(…), `…` or <(…)
  sep: string; // the operator before it in its list ("" first, ";" also for a newline or `)`, "&&", "||", "|", "&", …)
  grps: number[]; // the ( … ) subshells of its list it sits in, outermost first (ids unique per process)
  redirs: { op: string; t: ShWord }[]; // its redirections but heredocs and here-strings (`2>&1`: op ">&", t "1")
}
export interface ShDoc {
  tag: string;
  quoted: boolean; // a quoted tag: the body is literal (no expansion, no \⏎)
  strip: boolean; // <<-
  body: string;
  start: number; // body start and end (terminator line included) in the parsed text; -1 when parsed from another text
  end: number;
  closed: boolean;
  code: boolean; // fed to a shell (shellParse sets it): its command, a command it pipes into or one around it runs
  // code (runsCode), or a command on its line does (as before: `{ cat <<EOF; } | sh`)
  cmd: ShCmd;
  line: ShCmd[];
}
export interface ShParse {
  cmds: ShCmd[]; // every simple command, nested ones included, in reading order
  docs: ShDoc[];
  deep: boolean;
  feeds: (c: ShCmd | undefined) => boolean; // c, a command it pipes into or one around it runs code
}

// A word that runs its stdin (or here-string, or -c operand) as code: a shell (any path, case, .exe), eval, at/batch.
const SH_NAME = /^(sh|bash|rbash|dash|ash|ksh|ksh93|mksh|zsh|yash|csh|tcsh|fish|pwsh|powershell|eval|at|batch)(\.exe)?$/i;
const SH_C = /^(sh|bash|rbash|dash|ash|ksh|ksh93|mksh|zsh|yash|csh|tcsh|fish|pwsh|powershell)(\.exe)?$/i;
const wordBase = (v: string): string => v.slice(Math.max(v.lastIndexOf("/"), v.lastIndexOf("\\")) + 1);
// runsCode(c): one of c's words names a shell, eval, at or batch, c sources /dev/stdin or /dev/fd/N, or its command
// word holds an unresolved expansion.
// expansionCmd(c): c's command word (after NAME=value words) holds an expansion the guards cannot resolve (`$SHELL`,
// `"$BASH"`, `${X}sh`, `/bin/$S`, `$(command -v bash)`, `` `which bash` ``): it may be a shell, so it counts as one
// (fail safe).
const expansionCmd = (c: ShCmd): number => {
  const k = c.w.findIndex((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w.v));
  return k >= 0 && c.w[k].x ? k : -1;
};
export const runsCode = (c: ShCmd): boolean =>
  expansionCmd(c) >= 0 ||
  c.w.some((w, k) => SH_NAME.test(wordBase(w.v)) || (/^(source|\.)$/.test(w.v) && /^\/dev\/(stdin|fd\/[0-9]+)$/.test(c.w[k + 1]?.v ?? "")));

const blank = (c: string): boolean => c === " " || c === "\t";
const DEEP = 8;
let groups = 0; // subshell ids
const REDIR = /(?:[0-9]+|\{[A-Za-z_][A-Za-z0-9_]*\})?(<<<|<<-|<<|<>|<&|>>|>&|>\||&>>|&>|<|>)/y;

function parse(src: string, depth: number, again = false): ShParse {
  const n = src.length;
  const cmds: ShCmd[] = [];
  const docs: ShDoc[] = [];
  let rest = -1; // where an unclosed quote opened: the text after it is read as code too (once: a later one is a suffix)
  let pending: ShDoc[] = [];
  let misses = 0; // heredocs bash never closes
  let line: ShCmd[] = [];
  let i = 0;
  let deep = false;
  let x = false;

  const unclosed = (at: number): void => {
    if (!again && (rest < 0 || at < rest)) rest = at;
  };
  const nested = (body: string, up: ShCmd | undefined, noRest = again): void => {
    if (depth >= DEEP) {
      deep = true;
      return;
    }
    const p = parse(body, depth + 1, noRest);
    for (const c of p.cmds) {
      c.up ??= up;
      cmds.push(c);
    }
    for (const d of p.docs) {
      d.start = -1;
      docs.push(d);
    }
    deep ||= p.deep;
  };
  // sub(up): $(…), <(…) or >(…) at i: its commands are read in place
  const sub = (up: ShCmd | undefined): string => {
    const st = i;
    i += 2;
    if (depth >= DEEP) {
      deep = true;
      for (let d = 1; i < n && d > 0; i++) d += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0;
    } else {
      depth++;
      list(up, true);
      depth--;
      if (src[i] === ")") i++;
    }
    x = true;
    return src.slice(st, i);
  };
  // tick(up): `…` at i; \\, \` and \$ unescaped, then read as commands
  const tick = (up: ShCmd | undefined): string => {
    const st = i;
    let body = "";
    for (i++; i < n && src[i] !== "`"; i++) {
      if (src[i] === "\\" && i + 1 < n) body += "$`\\".includes(src[++i]) ? src[i] : `\\${src[i]}`;
      else body += src[i];
    }
    i = Math.min(i + 1, n);
    nested(body, up);
    x = true;
    return src.slice(st, i);
  };
  // arith(up): ((…)) at i, its $(…) and `…` read; null when it is no arithmetic (`$( (a) )`), i unchanged
  const arith = (up: ShCmd | undefined): string | null => {
    const st = i;
    let d = 0;
    for (i += 2; i < n; i++) {
      const c = src[i];
      if (c === "$" && src[i + 1] === "(" && src[i + 2] !== "(") {
        sub(up);
        i--;
      } else if (c === "`") {
        tick(up);
        i--;
      } else if (c === "(") d++;
      else if (c === ")") {
        if (d > 0) d--;
        else if (src[i + 1] === ")") {
          i += 2;
          // its words are read as commands too (bash fails on `((rm -rf x))`, the old scans asked): no heredoc
          nested(src.slice(st + 2, i - 2).replace(/<</g, "  "), up);
          x = true;
          return src.slice(st, i);
        } else {
          i = st;
          return null;
        }
      }
    }
    return src.slice(st);
  };
  const ansi = (): string => {
    const st = i;
    const esc: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" };
    let v = "";
    for (; i < n && src[i] !== "'"; i++) {
      if (src[i] !== "\\" || i + 1 >= n) {
        v += src[i];
        continue;
      }
      const e = src[++i];
      const m = /^(x[0-9A-Fa-f]{1,2}|[0-7]{1,3})/.exec(src.slice(i, i + 3));
      if (m) {
        v += String.fromCharCode(m[0][0] === "x" ? parseInt(m[0].slice(1), 16) : parseInt(m[0], 8));
        i += m[0].length - 1;
      } else v += esc[e] ?? ("\\'\"?".includes(e) ? e : `\\${e}`);
    }
    if (i >= n) unclosed(st);
    i++;
    return v;
  };
  // dollar(up, dq): the text a $ at i stands for
  const dollar = (up: ShCmd | undefined, dq: boolean): string => {
    const c = src[i + 1];
    if (c === "(") {
      if (src[i + 2] === "(") {
        i++;
        const r = arith(up);
        if (r !== null) return `$${r}`;
        i--;
      }
      return sub(up);
    }
    if (c === "{") {
      const st = i;
      i += 2;
      if (depth >= DEEP) {
        deep = true;
        for (let d = 1; i < n && d > 0; i++) d += src[i] === "{" ? 1 : src[i] === "}" ? -1 : 0;
        return src.slice(st, i);
      }
      depth++;
      for (let d = 1; i < n && d > 0; ) {
        const b = src[i];
        if (b === "\\") i += 2;
        else if (b === "'" && !dq) {
          const j = src.indexOf("'", i + 1);
          i = j < 0 ? n : j + 1;
        } else if (b === '"') {
          i++;
          dquote(up);
        } else if (b === "$") dollar(up, true);
        else if (b === "`") tick(up);
        else {
          d += b === "{" ? 1 : b === "}" ? -1 : 0;
          i++;
        }
      }
      depth--;
      x = true;
      return src.slice(st, i);
    }
    if (!dq && c === "'") {
      i += 2;
      return ansi();
    }
    i++;
    if (!dq && c === '"') return "";
    if (c !== undefined && /[A-Za-z0-9_@*#?$!-]/.test(c)) x = true;
    return "$";
  };
  // dquote(up): "…" after its opening quote: \ escapes only $ ` " \ and ⏎
  const dquote = (up: ShCmd | undefined): string => {
    const st = i;
    let v = "";
    while (i < n) {
      const c = src[i];
      if (c === '"') {
        i++;
        return v;
      }
      if (c === "\\") {
        const e = src[i + 1] ?? "";
        if (e === "\n") i += 2;
        else if (e !== "" && '$`"\\'.includes(e)) {
          v += e;
          i += 2;
        } else {
          v += c;
          i++;
        }
      } else if (c === "$") v += dollar(up, true);
      else if (c === "`") v += tick(up);
      else {
        v += c;
        i++;
      }
    }
    unclosed(st);
    return v;
  };
  // word(up): one word at i, up to a blank, newline or operator
  const word = (up: ShCmd | undefined): ShWord => {
    let v = "";
    let wx = false;
    while (i < n) {
      const c = src[i];
      if ("\n;&|()<>".includes(c) || blank(c)) break;
      x = false;
      if (c === "\\") {
        if (src[i + 1] !== "\n") v += src[i + 1] ?? "";
        i += 2;
      } else if (c === "'") {
        const j = src.indexOf("'", i + 1);
        if (j < 0) unclosed(i + 1);
        v += src.slice(i + 1, j < 0 ? n : j);
        i = j < 0 ? n : j + 1;
      } else if (c === '"') {
        i++;
        v += dquote(up);
      } else if (c === "$") v += dollar(up, false);
      else if (c === "`") v += tick(up);
      else {
        v += c;
        i++;
      }
      wx ||= x;
    }
    return { v, x: wx };
  };
  // bodies(): the pending heredocs' bodies, from i (a line start). One bash never closes is data to its end in bash;
  // here it ends at a line that equals its tag but for blanks (`EOF  `, `EOF\r`: what bash reads after it is data
  // too, so reading it as code hides nothing), else it stays code. Past 16 such searches the rest stay code (linear).
  const find = (d: ShDoc, loose: boolean): boolean => {
    while (i < n) {
      const ls = i;
      const parts: string[] = [];
      for (;;) {
        let j = src.indexOf("\n", i);
        if (j < 0) j = n;
        const seg = src.slice(i, j);
        i = Math.min(j + 1, n);
        let k = seg.length;
        while (k > 0 && seg[k - 1] === "\\") k--;
        if (d.quoted || j === n || (seg.length - k) % 2 === 0) {
          parts.push(seg);
          break;
        }
        parts.push(seg.slice(0, -1));
      }
      let l = parts.join("");
      if (d.strip) l = l.replace(/^\t+/, "");
      if (l === d.tag || (loose && l.trim() === d.tag)) {
        d.closed = true;
        d.body = src.slice(d.start, ls);
        d.end = i;
        return true;
      }
    }
    return false;
  };
  const bodies = (): void => {
    for (const d of pending) {
      if (misses >= 16) break;
      d.start = i;
      if (find(d, false)) continue;
      misses++;
      i = d.start;
      if (!find(d, true)) {
        i = d.start;
        break;
      }
    }
    pending = [];
  };
  const list = (up: ShCmd | undefined, inSub: boolean): void => {
    let cur: ShCmd | undefined;
    let prev: ShCmd | undefined;
    let piped = false;
    const grps: number[] = [];
    let sep = "";
    const start = (): ShCmd => {
      const c: ShCmd = { w: [], docs: [], strs: [], up, sep, grps: [...grps], redirs: [] };
      cmds.push(c);
      line.push(c);
      if (piped && prev) prev.next = c;
      piped = false;
      cur = c;
      return c;
    };
    const end = (op: string): void => {
      // a `(` right after `&&` keeps the `&&` (the subshell runs only when the test passes)
      if (cur || op !== ";" || sep === "") sep = op;
      if (cur) prev = cur;
      cur = undefined;
      piped = op === "|" || op === "|&";
    };
    while (i < n) {
      const c = src[i];
      const c2 = src[i + 1];
      if (blank(c)) i++;
      else if (c === "\\" && c2 === "\n") i += 2;
      else if (c === "\n") {
        if (cur) end(";");
        i++;
        bodies();
        line = [];
      } else if (c === "#") {
        const j = src.indexOf("\n", i);
        i = j < 0 ? n : j;
      } else if (c === ")") {
        if (inSub && !grps.length) return;
        grps.pop();
        end(";");
        i++;
      } else if (c === "(" && !(c2 === "(" && !cur && arith(up) !== null)) {
        end(";");
        grps.push(++groups);
        i++;
      } else if (c === "(") continue; // an arithmetic command, read
      else if ((c === ";" || c === "|" || c === "&") && !(c === "&" && c2 === ">")) {
        const op = c2 === c || (c === "|" && c2 === "&") || (c === ";" && c2 === "&") ? c + c2 : c;
        end(op);
        i += op.length;
      } else {
        REDIR.lastIndex = i;
        const m = /[0-9{<>&]/.test(c) ? REDIR.exec(src) : null;
        const cmd = cur ?? start();
        if (m && !(/^[<>]$/.test(m[1]) && src[i + m[0].length] === "(")) {
          i += m[0].length;
          while (i < n && blank(src[i])) i++;
          const st = i;
          const t = word(cmd);
          if (m[1] === "<<<") cmd.strs.push(t);
          else if (m[1] !== "<<" && m[1] !== "<<-") cmd.redirs.push({ op: m[1], t });
          else if (i > st) {
            const d: ShDoc = { tag: t.v, quoted: /['"\\]/.test(src.slice(st, i)), strip: m[1] === "<<-", body: "", start: -1, end: -1, closed: false, code: false, cmd, line };
            cmd.docs.push(d);
            docs.push(d);
            pending.push(d);
          }
        } else if (c === "<" || c === ">") cmd.w.push({ v: sub(cmd), x: true });
        else {
          const st = i;
          const w = word(cmd);
          if (i === st) i++;
          else cmd.w.push(w);
        }
      }
    }
  };
  list(undefined, false);
  if (rest >= 0) nested(src.slice(rest), undefined, true);
  return { cmds, docs, deep, feeds: () => false };
}

export function shellParse(cmd: string): ShParse {
  const p = parse(cmd, 0);
  const fed = new Map<ShCmd, boolean>();
  const lineRuns = new Map<ShCmd[], boolean>();
  // feeds(c): c runs code, or a command after it in its pipeline does, or one around it (`up`) does; along the
  // pipeline iteratively (a long pipeline is no deep recursion), memoized (each command read once)
  const feeds = (c: ShCmd | undefined): boolean => {
    const path: ShCmd[] = [];
    let r = false;
    for (let y = c; y; y = y.next) {
      const m = fed.get(y);
      if (m !== undefined) {
        r = m;
        break;
      }
      fed.set(y, false);
      path.push(y);
      if (runsCode(y) || feeds(y.up)) {
        r = true;
        break;
      }
    }
    for (const y of path) fed.set(y, r);
    return r;
  };
  for (const d of p.docs) {
    if (!lineRuns.has(d.line)) lineRuns.set(d.line, d.line.some(runsCode));
    d.code = !d.closed || feeds(d.cmd) || lineRuns.get(d.line) === true;
  }
  p.feeds = feeds;
  return p;
}

// shellCode(p): the code a command line hands to a shell, one level, each with the command handing it: a heredoc or
// here-string fed to one, a shell's -c operand (`bash -lc '…'`, `sudo -u x sh -c '…'`, `pwsh -Command '…'`), eval's
// and cmd /c's words, the -c/--command string of su, runuser, script and flock, and watch's words.
export function shellCode(p: ShParse): [string, ShCmd][] {
  const out: [string, ShCmd][] = [];
  for (const c of p.cmds) {
    for (const d of c.docs) if (d.code && d.closed) out.push([d.body, c]);
    if (c.strs.length && (p.feeds(c) || c.docs.some((d) => d.code))) for (const s of c.strs) out.push([s.v, c]);
    const w = c.w.map((y) => y.v);
    const ek = expansionCmd(c);
    for (let k = 0; k < w.length; k++) {
      const b = k === ek ? "sh" : wordBase(w[k]).toLowerCase();
      if (b === "eval" || (/^cmd(\.exe)?$/.test(b) && /^\/[ck]$/i.test(w[k + 1] ?? ""))) {
        out.push([w.slice(k + (b === "eval" ? 1 : 2)).join(" "), c]);
        break;
      }
      // watch runs its words through sh -c; su, runuser, script and flock run the string after -c/--command
      if (b === "watch") {
        let j = k + 1;
        for (; j < w.length && w[j].startsWith("-"); j++) if (/^(-n|--interval)$/.test(w[j])) j++;
        if (j < w.length) out.push([w.slice(j).join(" "), c]);
        break;
      }
      if (/^(su|runuser|script|flock)$/.test(b)) {
        const j = w.findIndex((x, i) => i > k && (/^-[A-Za-z]*c$/.test(x) || x === "--command" || x.startsWith("--command=")));
        if (j > 0) {
          out.push([w[j].startsWith("--command=") ? w[j].slice(10) : (w[j + 1] ?? ""), c]);
          break;
        }
      }
      if (!SH_C.test(b)) continue;
      const ps = /^(pwsh|powershell)/.test(b);
      let j = k + 1;
      let dashC = false;
      for (; j < w.length && /^[-+]./.test(w[j]); j++) {
        if (ps ? /^-(c|command)$/i.test(w[j]) : /^-[A-Za-z]*c/.test(w[j])) dashC = true;
        else if (ps ? /^-(ExecutionPolicy|ep|WorkingDirectory|wd)$/i.test(w[j]) : /^(--(rcfile|init-file)|[-+][oO])$/.test(w[j])) j++;
      }
      if (dashC && j < w.length) out.push([w[j], c]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- read(): the one reading the guards decide from
export interface Run {
  w: ShWord[]; // its words, a leading ~ and $HOME, $TMPDIR and variables set earlier filled in; x: an expansion is left
  redirs: { op: string; t: ShWord }[]; // its redirections, filled in the same way
  dir: string | undefined; // where it runs: an absolute path or TMP/…; undefined = unknown
  code: number; // 0: typed; n: in code handed to a shell n levels down (a -c operand, eval, a heredoc fed to one)
  c: ShCmd;
}
export interface Reading {
  runs: Run[]; // every simple command: typed, in a $(…), and in the code handed to a shell
  deep: boolean; // nested past what the guards read (DEEP substitutions, CODE_LEVELS shells): they ask or deny
}
const CODE_LEVELS = 3;
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const MKTEMP = /^\$\((cd "?\$\()?mktemp\b[^)]*\)("? *&& *pwd( -P)?\))?$/;
// a command after which a cd in the same && chain may not have run
const CONDITIONAL = /^(test|\[\[?|false|e?f?grep|rg|command|type|which|hash)$/;
const KEYWORD = /^(then|do|else|elif|if|while|until|[{}!])$/;
const OPAQUE = /^(cmd|pwsh|powershell)(\.exe)?$/i;

// read(cmd, start): the command line's simple commands, each with the dir it runs in and its words. The dir starts at
// start and follows a plain `cd <literal>`: one behind a test (test, [, grep, ||, a subshell, …) holds only to the
// end of its && chain, a ( … ) subshell's ends with it, anything else (pushd, cd -, cd $(…), a cd after then/do)
// makes it unknown. NAME=value commands (also export/local, NAME=$(mktemp …) = TMP; not in a subshell, until unset
// or, behind a test or ||, until that chain ends) fill later words. The code a
// command hands a shell is read the same way from that command's dir, CODE_LEVELS deep; a pipe into a shell, and any
// command when the code holds an expansion or runs through cmd /c or PowerShell, has its words with blanks read as
// code too. CRLF line ends read as LF (a \r at the very end too).
export function read(cmd: string, start: string, env: { home?: string; tmp?: string } = {}): Reading {
  const home = env.home ?? normpath(homeDir());
  const tmp = env.tmp ?? process.env.TMPDIR ?? "";
  const runs: Run[] = [];
  let deep = false;
  const walk = (src: string, from: string | undefined, level: number): void => {
    const p = shellParse(src.replace(/\r(?=\n|$)/g, ""));
    deep ||= p.deep;
    const vars = new Map<string, string>([["HOME", home]]);
    if (tmp) vars.set("TMPDIR", tmp);
    const fill = (y: ShWord): ShWord => {
      const v = y.v.replace(/^~(?=\/|$)/, home);
      if (!y.x) return { v, x: false };
      const f = v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => vars.get(a ?? b) ?? m);
      return { v: f, x: /[$`]/.test(f) };
    };
    let dir = from;
    let cnd = false; // this && chain holds a test: a cd in it may not have run
    let pend = false; // a cd behind such a test: the dir is unknown once the chain ends
    const subs: { g: number; dir: string | undefined }[] = [];
    const scoped = new Set<string>(); // set behind a test or ||: known only until that chain ends
    const dirs = new Map<ShCmd, string | undefined>();
    for (const c of p.cmds) {
      let at = c.up ? dirs.get(c.up) : dir;
      if (!c.up) {
        while (subs.length && !c.grps.includes(subs[subs.length - 1].g)) {
          dir = subs[subs.length - 1].dir;
          subs.pop();
          cnd = true;
        }
        for (const g of c.grps) if (!subs.some((s) => s.g === g)) subs.push({ g, dir });
        if (c.sep !== "&&") {
          if (pend) dir = undefined;
          pend = cnd = false;
          for (const name of scoped) vars.delete(name);
          scoped.clear();
        }
        at = dir;
        const w = c.w.map((y) => y.v);
        let b = !["", ";", "&&"].includes(c.sep);
        let k = 0;
        for (; k < w.length - 1 && (ASSIGN.test(w[k]) || KEYWORD.test(w[k])); k++) if (!ASSIGN.test(w[k]) && !/^(if|[{}])$/.test(w[k])) b = true;
        if (w[0] === "!" || CONDITIONAL.test(w[k] ?? "") || /^(\|\|?|\|&|&)$/.test(c.sep) || c.w.slice(0, k).some((y) => y.x && /[$`]\(?/.test(y.v))) cnd = true;
        const j = /^(export|local|declare|readonly|typeset)$/.test(w[0] ?? "") ? 1 : 0;
        if (w[0] === "unset") for (const name of w.slice(1)) vars.delete(name);
        else if (w.length > j && !c.grps.length && w.slice(j).every((x) => ASSIGN.test(x)))
          for (const y of c.w.slice(j)) {
            const name = y.v.slice(0, y.v.indexOf("="));
            const raw = { v: y.v.slice(name.length + 1), x: y.x };
            const f = raw.x && MKTEMP.test(raw.v) ? { v: TMP, x: false } : fill(raw);
            if (f.x) vars.delete(name);
            else vars.set(name, f.v);
            if (cnd) scoped.add(name);
          }
        if (w[k] === "cd") {
          const t = c.w.length === k + 2 ? fill(c.w[k + 1]) : undefined;
          if (b || !t || t.x || t.v.startsWith("-")) dir = undefined;
          else {
            dir = /^(\/|@TMP@)/.test(t.v) ? t.v : dir === undefined ? undefined : `${dir}/${t.v}`;
            if (cnd) pend = true;
          }
        } else if (/^(pushd|popd)$/.test(w[k] ?? "")) dir = undefined;
      }
      dirs.set(c, at);
      runs.push({ w: c.w.map(fill), redirs: c.redirs.map((r) => ({ op: r.op, t: fill(r.t) })), dir: at, code: level, c });
    }
    const more = (code: string, c: ShCmd): void => {
      if (level >= CODE_LEVELS) deep = true;
      else walk(code, dirs.get(c), level + 1);
    };
    const code = shellCode(p);
    for (const [x, c] of code) more(x, c);
    const opaque = code.some(([x]) => /[$`]/.test(x)) || p.cmds.some((c) => c.w.some((y) => OPAQUE.test(wordBase(y.v))));
    for (const c of p.cmds) if (opaque || p.feeds(c.next)) for (const y of c.w) if (/[\s;&|]/.test(y.v)) more(y.v, c);
  };
  walk(cmd, start, 0);
  return { runs, deep };
}

// cmdWord(w): the index of the command word after NAME=value words, keywords and the wrappers skipWrappers reads, plus
// sudo, doas, stdbuf and runuser -u with their options (sudo -u x, sudo -Eu x, sudo --user x, stdbuf -o 0), until none
// is left: the path readers' command.
// WRAP: the short option letters and long options of those wrappers that take a value.
const WRAP: Record<string, [string, RegExp]> = {
  sudo: ["ugCDhprtUTR", /^--(user|group|chdir|close-from|host|prompt|role|type|other-user|command-timeout)$/],
  doas: ["Cu", /^$/],
  stdbuf: ["ioe", /^--(input|output|error)$/],
  runuser: ["ugGsw", /^--(user|group|supp-group|shell|whitelist-environment)$/],
};
const cmdWord = (w: ShWord[]): number => {
  const v = w.map((y) => y.v);
  for (let k = 0; ; ) {
    let n = skipWrappers(v, k).k;
    const b = wordBase(v[n] ?? "").toLowerCase();
    const o = WRAP[b];
    if (o) {
      let m = n + 1;
      let user = false; // runuser runs a command only with -u; else its next word is a user name
      for (; m < v.length && v[m].startsWith("-"); m++) {
        const x = v[m];
        if (x === "--") {
          m++;
          break;
        }
        // a long option's value is the next word unless =; a short cluster's value is the rest of it or the next word
        if (x.startsWith("--")) {
          if (/^--user(=|$)/.test(x)) user = true;
          if (o[1].test(x)) m++;
        } else {
          const i = [...x.slice(1)].findIndex((c) => o[0].includes(c));
          if (x[i + 1] === "u") user = true;
          if (i >= 0 && i === x.length - 2) m++;
        }
      }
      if (b !== "runuser" || user) n = m;
    }
    if (n === k) return k;
    k = n;
  }
};
export const cmdName = (r: Run): string => wordBase(r.w[cmdWord(r.w)]?.v ?? "");

// The readers whose first operand is a pattern or program, not a file (`jq '.env' f`, `grep -A 3 '.env' src`): the
// short options that take a value, the long ones that take one (two: jq's --arg), and the options that give the
// pattern instead (then every operand is a file).
const GREP = { s: "ABCDdefm", l: /^(regexp|file|include|exclude|exclude-dir|exclude-from|max-count|context|after-context|before-context|label|binary-files|devices|directories)$/, l2: /^$/, g: "ef", gl: /^(regexp|file)$/ };
const PATTERN_FIRST: Record<string, typeof GREP> = {
  grep: GREP,
  egrep: GREP,
  fgrep: GREP,
  rg: {
    s: "ABCEMTdefgjmrt",
    l: /^(regexp|file|glob|iglob|type|type-not|max-count|max-depth|context|after-context|before-context|replace|threads|sort|sortr|color|colors|ignore-file|pre|engine|encoding)$/,
    l2: /^$/,
    g: "ef",
    gl: /^(regexp|file|files|type-list)$/,
  },
  awk: { s: "Ffv", l: /^(field-separator|assign|file)$/, l2: /^$/, g: "f", gl: /^file$/ },
  sed: { s: "efl", l: /^(expression|file|line-length)$/, l2: /^$/, g: "ef", gl: /^(expression|file)$/ },
  jq: { s: "fL", l: /^(from-file|indent)$/, l2: /^(arg|argjson|slurpfile|rawfile)$/, g: "f", gl: /^from-file$/ },
};
// operands(o, args): the file operands of a pattern-first reader, its options and their values skipped.
function operands(o: typeof GREP, args: string[]): string[] {
  const ops: string[] = [];
  let given = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      ops.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const n = a.slice(2).split("=")[0];
      if (o.gl.test(n)) given = true;
      if (!a.includes("=")) i += o.l2.test(n) ? 2 : o.l.test(n) ? 1 : 0;
    } else if (a.length > 1 && a.startsWith("-")) {
      // a short cluster: the first letter that takes a value takes the rest of the word, or the next word
      for (let j = 1; j < a.length; j++) {
        if (o.g.includes(a[j])) given = true;
        if (o.s.includes(a[j])) {
          if (j === a.length - 1) i++;
          break;
        }
      }
    } else ops.push(a);
  }
  return given ? ops : ops.slice(1);
}

// globAlts(glob): one entry per brace alternative ("*.{env,ts}" -> "*.env", "*.ts"), the last group first.
export function globAlts(glob: string): string[] {
  const m = /^([\s\S]*)\{([^{}]*)\}([\s\S]*)$/.exec(glob);
  return m ? m[2].split(",").flatMap((alt) => globAlts(m[1] + alt + m[3])) : [glob];
}
// braces(word): a writer's operand as bash expands its {a,b} groups (.env{.example,} -> .env.example, .env).
// shortcut: brace words past 256 alternatives (or 4096 characters) are judged unexpanded, upgrade if one is ever met
const braces = (x: string): string[] => {
  const groups = x.length <= 4096 ? (x.match(/\{[^{}]*\}/g) ?? []) : [];
  if (!groups.some((g) => g.includes(","))) return [x];
  return groups.reduce((n, g) => n * (g.split(",").length), 1) <= 256 ? globAlts(x) : [x];
};

// copyOps(cmd, args): a cp/mv/install's operands, its target directory (-t DIR, -tDIR, --target-directory[=]DIR) and
// whether -T/--no-target-directory makes the last operand a file; option values (-S/--suffix, install's -m/-o/-g and
// their long forms) skipped. none: install -d (it makes directories, no file).
function copyOps(cmd: string, args: string[]): { ops: string[]; dir: string | undefined; file: boolean; none: boolean } {
  const ops: string[] = [];
  let dir: string | undefined;
  let file = false;
  let none = false;
  const valued = cmd === "install" ? "Smog" : "S";
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      ops.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const n = eq < 0 ? a : a.slice(0, eq);
      if (n === "--target-directory") dir = eq < 0 ? args[++i] : a.slice(eq + 1);
      else if (n === "--no-target-directory") file = true;
      else if (cmd === "install" && n === "--directory") none = true;
      else if (eq < 0 && (n === "--suffix" || (cmd === "install" && /^--(mode|owner|group)$/.test(n)))) i++;
    } else if (a.length > 1 && a.startsWith("-")) {
      for (let j = 1; j < a.length; j++) {
        if (a[j] === "t") {
          dir = j < a.length - 1 ? a.slice(j + 1) : args[++i];
          break;
        }
        if (a[j] === "T") file = true;
        if (cmd === "install" && a[j] === "d") none = true;
        if (valued.includes(a[j])) {
          if (j === a.length - 1) i++;
          break;
        }
      }
    } else ops.push(a);
  }
  return { ops, dir, file, none };
}

// paths(runs, isDir): [kind, path] per path a command writes ("w": >, >>, tee, sed -i, the file a cp/mv/install
// writes) or reads ("r": <, cat, head, source, grep, a cp source, …): absolute, TMP/…, joined to its dir, or as written
// where that is unknown. A copy into a directory (-t, a target that isDir reports, or one ending in / or naming . or ..)
// writes <dir>/<source basename> per source. isDir must not throw.
export function paths(runs: Run[], isDir: (p: string) => boolean = () => false): ["w" | "r", string][] {
  const out: ["w" | "r", string][] = [];
  for (const r of runs) {
    const join = (p: string): string => (/^(\/|@TMP@)/.test(p) || r.dir === undefined ? p : `${r.dir}/${p}`);
    const put = (kind: "w" | "r", p: string | undefined): void => {
      if (p === undefined || p === "" || p.startsWith("-")) return;
      out.push([kind, join(p)]);
    };
    for (const { op, t } of r.redirs) if (!op.endsWith("&") || !/^([0-9]+|-)$/.test(t.v)) put(op.startsWith("<") && op !== "<>" ? "r" : "w", t.v);
    const k = cmdWord(r.w);
    // any letter case: macOS file systems run TEE as tee
    const cmd = wordBase(r.w[k]?.v ?? "").toLowerCase();
    const opts = r.w.slice(k + 1).filter((y) => y.v.startsWith("-")).map((y) => y.v);
    const a = r.w.slice(k + 1).filter((y) => !y.v.startsWith("-")).map((y) => y.v);
    if (cmd === "tee") for (const x of a.flatMap(braces)) put("w", x);
    else if (/^(cp|mv|install)$/.test(cmd)) {
      const c = copyOps(cmd, r.w.slice(k + 1).flatMap((y) => braces(y.v)));
      // into(d, s): the file a copy of s into directory d writes
      const into = (d: string, s: string): string => {
        const b = wordBase(s.replace(/\/+$/, ""));
        return /^\.\/?$/.test(d) ? b : `${d.replace(/\/+$/, "")}/${b}`;
      };
      if (c.none) continue;
      if (c.dir !== undefined) {
        for (const s of c.ops) {
          put("r", s);
          put("w", into(c.dir, s));
        }
        continue;
      }
      const t = c.ops[c.ops.length - 1];
      const srcs = c.ops.slice(0, -1);
      for (const s of srcs) put("r", s);
      if (t === undefined) continue;
      const toDir = !c.file && srcs.length > 0 && (/(^|\/)\.\.?\/?$/.test(t) || t.endsWith("/") || isDir(join(t)));
      if (toDir) for (const s of srcs) put("w", into(t, s));
      else put("w", t);
    } else if (cmd === "sed" && opts.some((o) => /^(-[a-zA-Z]*i|--in-place)/.test(o))) {
      // every file it edits; -i takes the rest of its word as the backup suffix (-i.bak, -ni.l)
      const args = r.w.slice(k + 1).flatMap((y) => (/^-[A-Za-z]*i/.test(y.v) ? [y.v.replace(/^(-[A-Za-hj-z]*i).*$/, "$1")] : braces(y.v)));
      for (const x of operands(PATTERN_FIRST.sed, args)) put("w", x);
    }
    else if (Object.hasOwn(PATTERN_FIRST, cmd)) for (const x of operands(PATTERN_FIRST[cmd], r.w.slice(k + 1).map((y) => y.v))) put("r", x);
    else if (/^(cat|tac|head|tail|less|more|bat|nl|source|\.|xxd|od|strings|base64|cut|sort|diff)$/.test(cmd)) for (const x of a) put("r", x);
  }
  return out;
}

// skipWrappers(w, k): the index of the command word after NAME=value words, command/builtin/coproc/exec/time/nohup,
// shell keywords, `function NAME`, env (and its options; -C/--chdir makes the dir unknown), nice, timeout and xargs (and
// their options); chdir: env -C seen.
export function skipWrappers(w: string[], k = 0): { k: number; chdir: boolean } {
  let chdir = false;
  while (k < w.length) {
    const x = w[k];
    if (x === "function" || x === "xargs") {
      // function NAME { …: its body; xargs and its options (-a/-I/-d/-E/-L/-n/-P/-s take a value)
      k += x === "function" ? 2 : 1;
      if (x === "xargs") while ((w[k] ?? "").startsWith("-")) k += /^-[aIdELnPs]$/.test(w[k]) ? 2 : 1;
    } else if (/^[A-Za-z_][\s\S]*=/.test(x) || /^(command|builtin|coproc|exec|time|nohup|if|elif|while|until|then|do|else|[{}!])$/.test(x)) {
      k++;
      if (/^-[pla]$/.test(w[k] ?? "")) {
        if (w[k] === "-a") k++;
        k++;
      }
    } else if (x === "env") {
      k++;
      while ((w[k] ?? "").startsWith("-")) {
        const o = w[k];
        if (o === "-u" || o === "--unset") k += 2;
        else if (o.startsWith("-C") || o.startsWith("--chdir")) {
          chdir = true;
          if (o === "-C" || o === "--chdir") k++;
          k++;
        } else k++;
      }
    } else if (x === "nice") {
      k++;
      if (w[k] === "-n") k += 2;
      if (/^(-[0-9]+|--adjustment=[\s\S]*)$/.test(w[k] ?? "")) k++;
    } else if (x === "timeout") {
      k++;
      while ((w[k] ?? "").startsWith("-")) k += /^(-s|-k|--signal|--kill-after)$/.test(w[k]) ? 2 : 1;
      k++;
    } else break;
  }
  return { k, chdir };
}

// gitArgs(w, k, dir, resolve): reads `git` at w[k] and its global options: -C <dir> (resolve(dir, from); one with an
// expansion left is "$DIR"), -c/--namespace <v>, --git-dir/--work-tree ("$GIT_DIR"). sub: the subcommand ("" when
// none); i: its index.
export function gitArgs(
  w: ShWord[],
  k: number,
  dir: string,
  resolve: (p: string, from: string) => string,
): { sub: string; i: number; dir: string } {
  let i: number;
  for (i = k + 1; i < w.length; i++) {
    const a = w[i].v;
    if (a === "-C") {
      const p = w[++i];
      dir = !p || p.v === "" || p.x ? "$DIR" : resolve(p.v, dir);
    } else if (a === "-c" || a === "--namespace") i++;
    else if (a === "--git-dir" || a === "--work-tree") {
      i++;
      dir = "$GIT_DIR";
    } else if (a.startsWith("--git-dir=") || a.startsWith("--work-tree=")) dir = "$GIT_DIR";
    else if (a.startsWith("-")) continue;
    else return { sub: a, i, dir };
  }
  return { sub: "", i, dir };
}

// pushDests(args, here, target): the branches `git push <args>` writes: each refspec's <dst> after the remote (`+`
// and refs/heads/ dropped, HEAD = here(); with --delete each name), else, with no refspec, target(here()) (its
// @{push} target) and here() itself (none when here() is empty: detached or no repo). A destination holding $ or `
// stays as written. all: --all, --branches, --mirror or a * refspec (every local branch).
export function pushDests(args: string[], here: () => string, target: (b: string) => string): { dsts: string[]; all: boolean } {
  let all = false;
  let del = false;
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (["--repo", "-o", "--push-option", "--receive-pack", "--exec"].includes(a)) i++;
    else if (["--all", "--branches", "--mirror"].includes(a)) all = true;
    else if (a === "-d" || a === "--delete") del = true;
    else if (!a.startsWith("-")) pos.push(a);
  }
  if (pos.length <= 1 && !all) {
    const b = here();
    return { dsts: b ? [target(b), b] : [], all };
  }
  const dsts: string[] = [];
  for (let a of pos.slice(1)) {
    a = a.replace(/^\+/, "");
    let dst = del ? a : a.slice(a.indexOf(":") + 1);
    if (dst === "HEAD") dst = here();
    dst = dst.replace(/^refs\/heads\//, "");
    if (!/[$`]/.test(dst) && dst.includes("*")) all = true;
    else dsts.push(dst);
  }
  return { dsts, all };
}

// isGit(word): the command word runs git: its basename, lowercased and without a trailing .exe, is git (macOS file
// systems ignore case; WSL runs git.exe).
export const isGit = (w: string): boolean => /^git(\.exe)?$/i.test(w.slice(w.lastIndexOf("/") + 1));

// prefixRe(prefix): a RegExp source for a config command prefix, on word boundaries, any spaces between words.
export function prefixRe(prefix: string): string {
  let re = prefix.replace(/[\][\\.*^$+?(){}|]/g, "\\$&").replace(/[ \t\n\v\f\r]+/g, "\\s+");
  if (/^[A-Za-z0-9_]/.test(prefix)) re = `\\b${re}`;
  if (/[A-Za-z0-9_]$/.test(prefix)) re = `${re}\\b`;
  return re;
}

// ATTRIBUTION_RE / attributed(text): a line (also after a quote, a literal \n or a --trailer option, also abbreviated
// as git takes it: --tr, --trai, …; quotes in its value removed as the shell does) opening with a Co-authored-by:
// trailer or a "Generated with" line.
export const ATTRIBUTION_RE = /^[^A-Za-z0-9]*(co-authored-by[:=]|generated\s+with\s)/i;
export const attributed = (s: string): boolean =>
  grepE(
    s
      .replaceAll("\\n", "\n")
      .replace(/--tr(?:a(?:i(?:l(?:er?)?)?)?)?[= \t]+(\S*)/g, (_m: string, v: string) => `\n${v.replace(/["'`]/g, "").replace(/\\(.)/g, "$1")}\n`)
      .replace(/["'`]/g, "\n"),
    ATTRIBUTION_RE,
  );

// ---------------------------------------------------------------- paths

// readlinkF(p): `readlink -f` — every symlink resolved; the last component may be missing.
export function readlinkF(p: string): string | undefined {
  return readlinkNative(p);
}
function readlinkNative(p: string, depth = 0): string | undefined {
  try {
    return fs.realpathSync(p);
  } catch {
    // missing or a dangling link: resolve the parent, then the last component by hand
  }
  if (depth > 40) return undefined;
  let dir: string;
  try {
    dir = fs.realpathSync(path.dirname(path.resolve(p)));
  } catch {
    return undefined;
  }
  const full = path.join(dir, path.basename(p));
  let target: string;
  try {
    target = fs.readlinkSync(full);
  } catch {
    return full;
  }
  return readlinkNative(path.resolve(dir, target), depth + 1);
}

// realpath(p): ".." taken off by name, then the symlinks of the longest existing prefix followed. A relative path
// reads from /.
export function realpath(p: string): string | undefined {
  let out = "";
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") out = out.slice(0, Math.max(0, out.lastIndexOf("/")));
    else out = `${out}/${seg}`;
  }
  let q = out || "/";
  let rest = "";
  const exists = (x: string) => {
    try {
      fs.lstatSync(x);
      return true;
    } catch {
      return false;
    }
  };
  while (q !== "/" && !exists(q)) {
    rest = `/${q.slice(q.lastIndexOf("/") + 1)}${rest}`;
    q = q.slice(0, q.lastIndexOf("/")) || "/";
  }
  const r = readlinkF(q);
  return r === undefined ? undefined : r.replace(/\/$/, "") + rest;
}

// isDir(p): p is a directory (any fs error: no).
export const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// under(p, root): p lies strictly inside root.
export const under = (p: string, root: string): boolean => root !== "" && p.startsWith(`${root}/`) && p.length > root.length + 1;

// scratch(p, project): an absolute path, or @TMP@/... (a fresh mktemp dir, no ".."), in a temp dir and outside
// <project>: Claude Code's temp root (${CLAUDE_CODE_TMPDIR:-/tmp}/claude-<uid>) or a per-user $TMPDIR (a shared /tmp
// is not one).
export function scratch(p: string, project: string): boolean {
  const u = `claude-${process.getuid?.() ?? 0}`;
  if (p.startsWith(TMP)) return !`/${p.slice(TMP.length)}/`.includes("/../");
  if (!p.startsWith("/")) return false;
  const r = realpath(p);
  if (r === undefined) return false;
  if (project) {
    const o = realpath(project);
    if (o !== undefined && (r === o || r.startsWith(`${o}/`))) return false;
  }
  let t = readlinkF(`${process.env.CLAUDE_CODE_TMPDIR || "/tmp"}/${u}`);
  if (t !== undefined && under(r, t)) return true;
  t = readlinkF(process.env.TMPDIR || "/");
  if (t === undefined) return false;
  if (["/", "/tmp", "/var/tmp", "/private/tmp"].includes(t)) t = `${t}/${u}`;
  return under(r, t);
}

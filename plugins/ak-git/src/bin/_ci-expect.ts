// Imported by ak-pr-wait: whether a GitHub Actions workflow runs for a PR, read from its `on:` triggers, so "no checks"
// can say whether CI was expected. workflowRuns() answers true (runs), false (its events or filters skip the PR) or
// undefined (outside the YAML and glob subset read here: the caller then cannot tell). Only pull_request,
// pull_request_target and push start on a PR; their branches, types and paths filters follow GitHub's rules.
// shortcut: no anchors, flow mappings, block scalars or the ? + [ ] { } \ glob forms (all undefined); GitLab rules:changes
// is not read. Extend when a real workflow needs one.

export type Pr = { files: string[]; base: string; head: string };
type Filters = Record<string, string[]>;
class Unknown extends Error {}
const no = (): never => {
  throw new Unknown();
};

// strip(line): the line without its comment (a # at the start or after a space, outside quotes)
function strip(line: string): string {
  let q = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) q = c === q ? "" : q;
    else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function scalar(s: string): string {
  s = s.trim();
  if (/^(["']).*\1$/.test(s)) return s.slice(1, -1);
  if (!s || /^[&*!|>{[]/.test(s)) no(); // anchors, aliases, tags, block scalars, flow collections
  return s;
}

// list(v): a flow list `[a, 'b']` (commas inside quotes kept)
function list(v: string): string[] {
  if (!/^\[.*\]$/.test(v)) no();
  const inner = v.slice(1, -1).trim();
  if (!inner) return [];
  const out: string[] = [];
  let q = "";
  let cur = "";
  for (const c of inner) {
    if (q) q = c === q ? "" : q;
    else if (c === '"' || c === "'") q = c;
    else if (c === ",") {
      out.push(scalar(cur));
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(scalar(cur));
  return out;
}

const PR_EVENTS = new Set(["pull_request", "pull_request_target", "push"]);
const indent = (l: string): number => l.length - l.trimStart().length;
const keyRe = /^("[^"]*"|'[^']*'|[A-Za-z0-9_-]+):(?:\s+(.*))?$/;

// triggers(yaml): event -> its filters, from the top-level `on:` key
export function triggers(yaml: string): Map<string, Filters> {
  const lines = yaml.split(/\r?\n/).map(strip);
  const at = lines.findIndex((l) => /^(on|"on"|'on'|true):(\s|$)/.test(l));
  if (at < 0) no();
  const ev = new Map<string, Filters>();
  const inline = (lines[at].match(keyRe)?.[2] ?? "").trim();
  if (inline) {
    for (const e of inline.startsWith("[") ? list(inline) : [scalar(inline)]) ev.set(e, {});
    return ev;
  }
  const block: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.trim()) continue;
    if (indent(l) === 0) break;
    block.push(l);
  }
  if (!block.length) no();
  const evIndent = indent(block[0]);
  let cur: Filters | undefined; // the filters of the PR event being read; undefined: skip the body
  let fIndent = -1;
  let key = "";
  for (const l of block) {
    const d = indent(l);
    const t = l.trim();
    if (d === evIndent) {
      cur = undefined;
      if (t.startsWith("- ")) {
        ev.set(scalar(t.slice(2)), {});
        continue;
      }
      const m = t.match(keyRe) ?? no();
      const name = scalar(m[1]);
      ev.set(name, {});
      if (!PR_EVENTS.has(name)) continue; // never starts on a PR: its body (schedule's crons, inputs) is not read
      const v = (m[2] ?? "").trim();
      if (v && !["null", "~", "{}"].includes(v)) no();
      cur = ev.get(name);
      fIndent = -1;
      key = "";
    } else if (d < evIndent) no();
    else if (!cur) continue;
    else if (fIndent < 0 || d === fIndent) {
      fIndent = d;
      const m = t.match(keyRe) ?? no();
      key = scalar(m[1]);
      const v = (m[2] ?? "").trim();
      cur[key] = v ? (v.startsWith("[") ? list(v) : [scalar(v)]) : [];
    } else if (d > fIndent && t.startsWith("- ")) cur[key].push(scalar(t.slice(2)));
    else no();
  }
  return ev;
}

// glob(p): GitHub's filter pattern as a regex: ** any path, **/ any folders (none too), * anything but /
function glob(p: string): RegExp {
  if (/[?+[\]{}\\]/.test(p)) no();
  const esc = (s: string) => s.replace(/[.^$()|]/g, "\\$&");
  const re = p
    .split("**/")
    .map((a) => a.split("**").map((b) => b.split("*").map(esc).join("[^/]*")).join(".*"))
    .join("(?:.*/)?");
  return new RegExp(`^${re}$`);
}

// included(x, patterns): the last matching pattern decides; a ! pattern excludes
function included(x: string, patterns: string[]): boolean {
  let hit = false;
  for (const p of patterns) {
    const neg = p.startsWith("!");
    if (glob(neg ? p.slice(1) : p).test(x)) hit = !neg;
  }
  return hit;
}

// passes(f, name, xs, every): the filter pair name / name-ignore lets xs through (no filter: yes)
function passes(f: Filters, name: string, xs: string[]): boolean {
  if (f[name]) return xs.some((x) => included(x, f[name]));
  if (f[`${name}-ignore`]) return !xs.every((x) => f[`${name}-ignore`].some((p) => glob(p).test(x)));
  return true;
}

export function workflowRuns(yaml: string, pr: Pr): boolean | undefined {
  try {
    if (pr.files.length > 300) no(); // GitHub reads only the first 300 changed files for path filters
    for (const [e, f] of triggers(yaml)) {
      if (e === "pull_request" || e === "pull_request_target") {
        if (f.types && !f.types.some((t) => ["opened", "synchronize", "reopened"].includes(t))) continue;
        if (passes(f, "branches", [pr.base]) && passes(f, "paths", pr.files)) return true;
      } else if (e === "push") {
        const tagsOnly = (f.tags || f["tags-ignore"]) && !(f.branches || f["branches-ignore"]);
        if (!tagsOnly && passes(f, "branches", [pr.head]) && passes(f, "paths", pr.files)) return true;
      }
    }
    return false;
  } catch (e) {
    if (e instanceof Unknown) return undefined;
    throw e;
  }
}

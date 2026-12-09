#!/usr/bin/env node
// The release-bump rules for a plugin marketplace repo that versions at release; /release (ak-git) runs it from
// scripts/check-release-bump.mjs, and the kit's own publish step applies it. Each plugin changed since the
// merge-base with BASE bumps its plugin.json version, has a "## <version>" CHANGELOG heading, and bumps major when
// that section lists Breaking (a change that breaks how something worked before), at least minor for Behavior,
// Removed, Added, Deprecated or a changed skill/plugin description, else patch. A skill, hook, command or bin on BASE that is gone at HEAD must be named under ### Removed and, in an
// earlier release, ### Deprecated.
// --plan prints "<plugin>\t<old|new>\t<major|minor|patch|keep>\t<next>" per changed plugin still on its released
// version, derived from its "## Unreleased" section; --apply writes those versions and headings into this checkout.
// One self-contained file (node: imports only): copy it alone into a repo's scripts/.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const USAGE = 'usage: check-release-bump.mjs [--plan] <base-ref> [head-ref] | --apply <base-ref>';
const usage = () => { console.error(USAGE); process.exit(64); };

let args = process.argv.slice(2);
let mode = 'check';
if (args[0] === '--help' || args[0] === '-h') { console.log(USAGE); process.exit(0); }
if (args[0] === '--plan' || args[0] === '--apply') mode = args.shift().slice(2);
else if (args[0]?.startsWith('-')) usage();
if (args.length < 1) usage();
if (mode === 'apply' && args.length > 1) usage(); // apply edits this checkout, so head is HEAD
const base = args[0];
const head = args[1] ?? 'HEAD';

const run = (a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const git = (a) => { const r = run(a); return r.status === 0 ? r.stdout : null; }; // null: git failed
const top = run(['rev-parse', '--show-toplevel']);
if (top.status !== 0) { process.stderr.write(top.stderr); process.exit(1); }
process.chdir(top.stdout.trim());
const mbOut = run(['merge-base', base, head]);
if (mbOut.status !== 0) { console.log(`FAIL no merge-base between ${base} and ${head}`); process.exit(1); }
const mb = mbOut.stdout.trim();

const lines = (s) => s.split('\n');
const trimNl = (s) => s.replace(/\n+$/, '');
const semverRe = /^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const unrelRe = /^## \[?Unreleased\]?(\s|$)/;
const bmRe = /^### Breaking/m;
const adRe = /^### (Behavior|Removed|Added|Deprecated)/m;

// jq -r '.version // empty' (or .description): '' when absent, null, false or unparseable
function jqField(text, key) {
  let v;
  try { v = JSON.parse(text)?.[key]; } catch { return ''; }
  if (v == null || v === false) return '';
  return typeof v === 'string' ? trimNl(v) : JSON.stringify(v);
}
const showField = (ref, path, key) => { const t = git(['show', `${ref}:${path}`]); return t === null ? '' : jqField(t, key); };

// semverCmp a b: -1, 0 or 1; a prerelease sorts below its release
function semverCmp(a, b) {
  a = a.split('+')[0]; b = b.split('+')[0];
  const A = a.split('-')[0].split('.'), B = b.split('-')[0].split('.');
  for (let i = 0; i < 3; i++) {
    const x = Number(A[i] || 0), y = Number(B[i] || 0);
    if (x > y) return 1;
    if (x < y) return -1;
  }
  if (a === b) return 0;
  if (a.includes('-') && !b.includes('-')) return -1;
  if (!a.includes('-') && b.includes('-')) return 1;
  return 0;
}
function minor0(v) { // 1.2.3-rc -> 1.2.0
  const p = v.split(/[-+]/)[0].split('.');
  return `${p[0] || 0}.${p[1] || 0}.0`;
}
// components <ref> <plugin>: skills/<n>, hooks/<n> (hooks/<n>.sh, or src/hooks/<n>.ts, which hooks/main.mjs runs by
// that name; main.ts is the entry), commands/<n>, bin/<n>; helpers named _* left out
function components(ref, p) {
  const out = git(['ls-tree', '-r', '--name-only', ref, '--', `plugins/${p}/`]) ?? '';
  const res = [
    /^plugins\/[^/]+\/(skills\/[^/]+)\/SKILL\.md$/, /^plugins\/[^/]+\/(hooks\/[^_/][^/]*)\.sh$/,
    /^plugins\/[^/]+\/src\/(hooks\/(?!main\.ts$)[^_/][^/]*)\.ts$/,
    /^plugins\/[^/]+\/(commands\/[^/]+)\.md$/, /^plugins\/[^/]+\/(bin\/[^_/][^/]*)$/,
  ];
  const found = [];
  for (const l of lines(out)) for (const re of res) { const m = re.exec(l); if (m) { found.push(m[1]); break; } }
  return found.sort();
}
// desc <ref> <path>: plugin.json .description, or a SKILL.md front-matter description block
function desc(ref, path) {
  if (path.endsWith('.json')) return showField(ref, path, 'description');
  const t = git(['show', `${ref}:${path}`]);
  if (t === null) return '';
  const out = [];
  let f = false, d = false;
  lines(t).forEach((l, i) => {
    if (i === 0 && l.startsWith('---')) { f = true; return; }
    if (f === 'done') return;
    if (f && l.startsWith('---')) { f = 'done'; return; }
    if (f && /^[^\s]/.test(l)) d = l.startsWith('description:');
    if (f && d) out.push(l);
  });
  return trimNl(out.join('\n'));
}
function described(p) { // a skill or plugin description changed between mb and head
  const files = git(['diff', '--name-only', '-z', mb, head, '--', `plugins/${p}/skills/*/SKILL.md`, `plugins/${p}/.claude-plugin/plugin.json`]) ?? '';
  return files.split('\0').filter(Boolean).some((f) => {
    const a = desc(mb, f), b = desc(head, f);
    return a !== '' && b !== '' && a !== b;
  });
}

let bad = 0, checked = 0;
const fail = (m) => { bad++; console.log(`FAIL ${m}`); };
const plugins = [...new Set((git(['diff', '--name-only', '-z', mb, head, '--', 'plugins/']) ?? '').split('\0').filter(Boolean).map((f) => f.split('/')[1]))].sort();
const hasFile = (ref, path) => run(['cat-file', '-e', `${ref}:${path}`]).status === 0;

// bumpPlan: the --plan rows; the largest rule wins (Breaking major; Behavior, Removed, Added, Deprecated or
// a changed description minor; else patch). A new plugin keeps its version.
const rows = [];
function bumpPlan() {
  for (const p of plugins) {
    if (!p) continue;
    const manifest = `plugins/${p}/.claude-plugin/plugin.json`;
    if (!hasFile(head, manifest)) continue;
    const cur = showField(head, manifest, 'version');
    const old = showField(mb, manifest, 'version');
    if (old !== '' && cur !== old) continue; // already bumped: the check judges it
    const logLines = lines(git(['show', `${head}:plugins/${p}/CHANGELOG.md`]) ?? '');
    if (!logLines.some((l) => unrelRe.test(l))) {
      if (old !== '') fail(`plugins/${p} changed since ${base} but its CHANGELOG has no Unreleased section`);
      continue;
    }
    let on = false;
    const secLines = [];
    for (const l of logLines) { if (l.startsWith('## ')) on = unrelRe.test(l); else if (on) secLines.push(l); }
    let loose = false;
    for (const l of secLines) { if (l.startsWith('### ')) break; if (/^\s*[-*] /.test(l)) { loose = true; break; } }
    if (loose) { fail(`plugins/${p}/CHANGELOG.md has Unreleased entries outside a ### subsection`); continue; }
    if (old === '') { rows.push([p, 'new', 'keep', cur]); continue; }
    if (!semverRe.test(old)) { fail(`${p}: version '${old}' in ${manifest} is not semver`); continue; }
    const sec = secLines.join('\n');
    const size = bmRe.test(sec) ? 'major' : adRe.test(sec) || described(p) ? 'minor' : 'patch';
    const [M, m, n] = old.split(/[-+]/)[0].split('.');
    const next = size === 'major' ? `${BigInt(M) + 1n}.0.0` : size === 'minor' ? `${M}.${BigInt(m) + 1n}.0` : `${M}.${m}.${BigInt(n) + 1n}`;
    rows.push([p, old, size, next]);
  }
}

if (mode !== 'check') {
  bumpPlan();
  if (bad !== 0) process.exit(1);
  if (rows.length) console.log(rows.map((r) => r.join('\t')).join('\n'));
  if (mode === 'plan') process.exit(0);
  for (const [p, , , next] of rows) {
    let f = `plugins/${p}/.claude-plugin/plugin.json`;
    const j = JSON.parse(readFileSync(f, 'utf8'));
    j.version = next;
    writeFileSync(f, `${JSON.stringify(j, null, 2)}\n`);
    f = `plugins/${p}/CHANGELOG.md`;
    const ls = lines(readFileSync(f, 'utf8'));
    const i = ls.findIndex((l) => unrelRe.test(l));
    if (i >= 0) ls[i] = `## ${next}`;
    writeFileSync(f, ls.join('\n').replace(/\n?$/, '\n'));
  }
  process.exit(0);
}

for (const p of plugins) {
  if (!p) continue;
  const manifest = `plugins/${p}/.claude-plugin/plugin.json`;
  if (!hasFile(head, manifest)) { console.log(`skip ${p}: removed in ${head}`); continue; }
  checked++;
  const neu = showField(head, manifest, 'version');
  const old = showField(mb, manifest, 'version');
  if (!semverRe.test(neu)) { fail(`${p}: version '${neu}' in ${manifest} is not semver`); continue; }
  if (old !== '' && semverCmp(neu, old) !== 1) { fail(`${p}: files changed but version ${old} -> ${neu} is not a bump`); continue; }
  const logText = git(['show', `${head}:plugins/${p}/CHANGELOG.md`]);
  if (logText === null) { fail(`${p}: CHANGELOG.md missing`); continue; }
  const logLines = lines(logText);
  const headRe = new RegExp(`^## \\[?v?${neu.replaceAll('.', '\\.')}\\]?(\\s|$)`);
  if (!logLines.some((l) => headRe.test(l))) { fail(`${p}: CHANGELOG.md has no '## ${neu}' heading`); continue; }
  let on = false;
  const secLines = [];
  for (const l of logLines) { if (l.startsWith('## ')) on = headRe.test(l); else if (on) secLines.push(l); }
  const section = secLines.join('\n');
  // a component on the released baseline that is gone at head: under ### Removed here, ### Deprecated earlier
  const field2 = (l) => l.split(/[ \t]+/)[1];
  let rm = false;
  const removed = secLines.filter((l) => { if (l.startsWith('### ')) rm = field2(l) === 'Removed'; return rm; }).join('\n');
  let cur = false, past = false, dep = false;
  const deprecatedLines = [];
  for (const l of logLines) {
    if (l.startsWith('## ')) { if (cur) past = true; cur = headRe.test(l); dep = false; } else if (l.startsWith('### ')) dep = field2(l) === 'Deprecated';
    else if (past && dep) deprecatedLines.push(l);
  }
  const deprecated = deprecatedLines.join('\n');
  const headNames = new Set(components(head, p));
  for (const c of components(base, p)) {
    if (headNames.has(c)) continue;
    const n = c.slice(c.lastIndexOf('/') + 1);
    let re;
    try { re = new RegExp(`\`/?${n.replaceAll('.', '\\.')}(\\.sh|\\.ts|\\.md)?\``); } catch { re = /(?!)/; }
    if (!re.test(removed)) { fail(`${p}: ${c} is gone since ${base} but no \`${n}\` under ### Removed in ${neu}`); continue; }
    if (!re.test(deprecated)) fail(`${p}: ${c} is removed in ${neu} with no \`${n}\` under ### Deprecated in an earlier release`);
  }
  if (old !== '' && bmRe.test(section)) {
    if (!(Number(neu.split('.')[0]) > Number(old.split('.')[0]))) fail(`${p}: ${neu} lists Breaking changes but is not a major bump over ${old}`);
  } else if (old !== '' && (adRe.test(section) || described(p))) {
    if (semverCmp(minor0(neu), minor0(old)) !== 1) fail(`${p}: ${neu} lists Behavior, Removed, Added or Deprecated entries or changes a skill/plugin description but is a patch bump over ${old}`);
  }
  if (bad === 0) console.log(`PASS ${p}: ${old || 'new'} -> ${neu}`);
}
const short = run(['rev-parse', '--short', mb]).stdout.trim();
console.log(`check-release-bump: ${bad} failure(s), ${checked} changed plugin(s) since ${short}`);
process.exit(bad === 0 ? 0 : 1);

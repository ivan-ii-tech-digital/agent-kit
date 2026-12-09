// Values the spec bins hand to skills that paste them into shell commands (a branch, an id, a folder, a commit) are
// checked at the source: ak-roadmap ready leaves out a piece with an unsafe one and status says which key;
// ak-resolve-change-dir and ak-change-progress refuse one.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { safeBranch, safeName, safeSha } from "../../plugins/ak-spec/src/bin/_spec-common.ts";
import { ap, bin, commit, g, Scn, w } from "./_project.ts";

const roadmap = bin("ak-roadmap"), resolver = bin("ak-resolve-change-dir"), progress = bin("ak-change-progress");
const mk = (...p: string[]) => mkdirSync(join(...p), { recursive: true });
const change = (P: string, slug: string, yaml: string) => {
  mk(P, "docs/changes", slug, "1-requirements");
  w(join(P, "docs/changes", slug, "1-requirements/user-stories.md"), "## US-1: x (P1)\n\n- **AC-1.1**: Given a, When b, Then c\n");
  w(join(P, "docs/changes", slug, ".change.yaml"), yaml);
};

test("safeName: letters, digits, . _ / -; a letter or digit first; no .. segment", () => {
  for (const v of ["CR-4-free", "EP-2", "docs/changes/CR-4-free", "phase1-mvp/account", "a..b"]) assert.ok(safeName(v), v);
  for (const v of ["", "-x", ".x", "a b", "a$(id)", "a`id`", "a;b", "a/../b", "..", "docs/changes/..", "a\nb", "a\"b"]) assert.ok(!safeName(v), v);
});
test("safeBranch: safeName and git check-ref-format --branch", () => {
  for (const v of ["feat/x", "feat/CR-4-free", "release/1.2"]) assert.ok(safeBranch(v), v);
  for (const v of ["feat/x$(id)", "feat/`id`", "-feat/x", "--upload-pack=x", "feat/d e", "feat//x", "feat/x.lock", "feat/x.", "feat/.x", "feat/x/", "HEAD", "feat/a..b"])
    assert.ok(!safeBranch(v), v);
});
test("safeSha: 7 to 64 hex digits", () => {
  assert.ok(safeSha("0123abc") && safeSha("0123456789abcdef0123456789abcdef01234567"));
  for (const v of ["", "HEAD", "main", "012345", "--output=x", "0123abc;id"]) assert.ok(!safeSha(v), v);
});

// --- ready and status: an unsafe branch, id, dir or approved: value ---
{
  const s = new Scn();
  const P = s.newproj("unsafe");
  s.do(() => {
    change(P, "CR-1-ok", "branch: feat/CR-1-ok\nstatus: refined\n");
    change(P, "CR-2-dollar", "branch: feat/x$(id)\nstatus: refined\n");
    change(P, "CR-3-tick", "branch: feat/x`id`\nstatus: refined\n");
    change(P, "CR-4-dash", "branch: --upload-pack=touch${IFS}x\nstatus: refined\n");
    change(P, "CR-5-space", "branch: feat/d e\nstatus: refined\n");
    change(P, "CR-6 sp", "branch: feat/CR-6-sp\nstatus: refined\n");
    change(P, "CR-7;semi", "branch: feat/CR-7-semi\nstatus: refined\n");
    change(P, "CR-8-head", "branch: feat/CR-8-head\nstatus: refined\napproved: HEAD\n");
    commit(P, "folders");
    const a = g(P, "rev-parse", "HEAD");
    for (const d of ["CR-1-ok", "CR-2-dollar", "CR-3-tick", "CR-4-dash", "CR-5-space", "CR-6 sp", "CR-7;semi"]) ap(join(P, "docs/changes", d, ".change.yaml"), `approved: ${a}\n`);
    commit(P, "approve");
  });
  s.run(roadmap, "ready", "--json");
  s.exits("ready --json", 0);
  s.has("a normal piece is still listed", '"id":"CR-1-ok","dir":"docs/changes/CR-1-ok","branch":"feat/CR-1-ok"');
  for (const [label, v] of [["a branch with $(", "CR-2-dollar"], ["a branch with a backtick", "CR-3-tick"], ["a branch with a leading -", "CR-4-dash"], ["a branch with a space", "CR-5-space"], ["an id and dir with a space", "CR-6 sp"], ["an id and dir with ;", "CR-7;semi"], ["approved: not a commit id", "CR-8-head"]])
    s.hasnt(`ready --json leaves out ${label}`, v);
  s.run(roadmap, "ready");
  s.has("ready: a normal piece", "ready  CR-1-ok  docs/changes/CR-1-ok/  feat/CR-1-ok");
  for (const v of ["CR-2-dollar", "CR-3-tick", "CR-4-dash", "CR-5-space", "CR-6 sp", "CR-7;semi", "$(", "`"]) s.hasnt(`ready (text) never prints ${v}`, v);
  s.run(roadmap, "status");
  s.has("status names the unsafe key: branch ($()", "  CR-2-dollar: Selected for Development (unsafe branch: not listed by ready)");
  s.has("status: branch (backtick)", "  CR-3-tick: Selected for Development (unsafe branch: not listed by ready)");
  s.has("status: branch (leading -)", "  CR-4-dash: Selected for Development (unsafe branch: not listed by ready)");
  s.has("status: branch (space)", "  CR-5-space: Selected for Development (unsafe branch: not listed by ready)");
  s.has("status: id and dir", "  CR-6 sp: Selected for Development (unsafe id, dir: not listed by ready)");
  s.has("status: id and dir (;)", "  CR-7;semi: Selected for Development (unsafe id, dir: not listed by ready)");
  s.has("status: approved: not a commit id names the key, not the value", "  CR-8-head: Refined (approved: is not a commit id)");
  s.hasnt("status: the unsafe branch value is never printed", "$(id)");
}

// --- ak-resolve-change-dir and ak-change-progress refuse an unsafe value ---
{
  const s = new Scn();
  const P = s.newproj("resolve");
  const C = join(P, "docs/changes/wishlist");
  s.run(resolver, C);
  s.exits("a safe folder resolves", 0);
  s.has("its branch", '"CHANGE_BRANCH":"feat/wishlist"');
  s.do(() => w(join(C, ".change.yaml"), "branch: feat/x$(id)\n"));
  s.run(resolver, C);
  s.exits("resolver: an unsafe branch: is refused", 1);
  s.has("resolver: names the key", "CHANGE_BRANCH");
  s.hasnt("resolver: prints no JSON", "CHANGE_DIR");
  s.do(() => {
    mk(P, "docs/changes/bad$(id)");
    w(join(P, "docs/changes/bad$(id)/.change.yaml"), "branch: feat/bad\n");
  });
  s.run(resolver, join(P, "docs/changes/bad$(id)"));
  s.exits("resolver: an unsafe folder name is refused", 1);
  s.has("resolver: names CHANGE_SLUG", "CHANGE_SLUG");
  s.do(() => w(join(C, ".change.yaml"), "branch: feat/wishlist\nbaseline: HEAD;id\n"));
  s.run(progress, C);
  s.exits("progress: an unsafe baseline: is refused", 1);
  s.has("progress: names the key", "baseline");
  s.do(() => w(join(C, ".change.yaml"), "branch: feat/wishlist\nbaseline: 0123abc\n"));
  s.run(progress, C);
  s.exits("progress: a hex baseline passes", 0);
}

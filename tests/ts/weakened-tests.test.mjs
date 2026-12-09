// Unit tests for ak-quality's weakened-tests detector (src/weakened-tests.ts) and its Stop check (gate ts-unit).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import * as wt from "../../plugins/ak-quality/src/weakened-tests.ts";

const NEVER = Infinity;
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "ak-wt."));
  temps.push(d);
  return d;
};
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (root, ...a) => {
  const r = spawnSync("git", ["-C", root, ...a], { env: ENV, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (root, files) => {
  for (const [f, body] of Object.entries(files)) {
    if (body === null) rmSync(join(root, f), { force: true });
    else {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), body);
    }
  }
};
// repo(base, change): a repo whose develop holds base, on branch feat with change applied to the working tree
// (null deletes a file); commit: also commit the change.
function repo(base, change = {}, commit = false) {
  const root = tmp();
  git(root, "init", "-q", "-b", "develop");
  put(root, { ".gitignore": ".tmp/\n", ...base });
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  git(root, "switch", "-q", "-c", "feat");
  put(root, change);
  if (commit) {
    git(root, "add", "-A");
    git(root, "commit", "-q", "--allow-empty", "-m", "change");
  }
  return root;
}
const run = (root, globs = []) => {
  const b = wt.mergeBase(root, "develop", NEVER);
  return wt.findings(root, b.sha, globs, NEVER);
};
const lines = (r) => r.findings.map((f) => `${f.kind}: ${f.path}${f.line ? `:${f.line}` : ""}${f.name !== undefined ? `  ${f.name}` : ""}`);
// one(base, after): the finding lines of a single test file changed from base to after
const one = (file, base, after) => lines(run(repo({ [file]: base }, { [file]: after })));

const PY = "def test_total():\n    assert 1\n\n\ndef test_tax():\n    assert 1\n";
const TS = 'it("applies the coupon", () => {\n  expect(1).toBe(1);\n});\nit("adds", () => {\n  expect(1).toBe(1);\n});\nit("removes", () => {});\n';
const GO = "package cart\n\nimport \"testing\"\n\nfunc TestTotal(t *testing.T) {}\n\nfunc TestTax(t *testing.T) {}\n";
const R = { "tests/test_legacy.py": PY, "tests/test_cart.py": "def test_add():\n    pass\n", "src/cart.test.ts": TS, "pkg/cart_test.go": GO, "src/cart.ts": "export {};\n", "README.md": "x\n" };

// ---------------------------------------------------------------- change set

test("change set: merge-base with origin/<ref> first, else the local ref; none on a repo without commits", () => {
  const root = repo(R);
  assert.deepEqual(wt.mergeBase(root, "develop", NEVER), { sha: git(root, "rev-parse", "develop"), label: "develop" });
  const origin = tmp();
  git(origin, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", origin);
  git(root, "push", "-q", "origin", "develop");
  git(root, "fetch", "-q", "origin");
  assert.equal(wt.mergeBase(root, "develop", NEVER).label, "origin/develop");
  assert.equal(wt.mergeBase(root, "nope", NEVER), undefined);
  const empty = tmp();
  git(empty, "init", "-q");
  assert.equal(wt.mergeBase(empty, "develop", NEVER), undefined);
  assert.equal(wt.mergeBase(root, "develop", Date.now() - 1), undefined, "past the deadline: no base");
});

test("change set: committed, staged, unstaged and untracked changes; deletions, no renames", () => {
  const root = repo(R, { "pkg/cart_test.go": null }, true);
  git(root, "rm", "-q", "tests/test_cart.py");
  put(root, { "tests/test_legacy.py": null, "src/cart.ts": "export const x = 1;\n", "tests/test_new.py": "def test_x(): pass\n" });
  git(root, "mv", "src/cart.test.ts", "src/moved.test.ts");
  const c = wt.changes(root, wt.mergeBase(root, "develop", NEVER).sha, NEVER);
  const by = Object.fromEntries(c.map((x) => [x.path, x.status]));
  assert.deepEqual(by, {
    "pkg/cart_test.go": "D", "tests/test_cart.py": "D", "tests/test_legacy.py": "D", "src/cart.ts": "M",
    "tests/test_new.py": "A", "src/cart.test.ts": "D", "src/moved.test.ts": "A",
  });
  assert.match(c.find((x) => x.path === "pkg/cart_test.go").oldBlob, /^[0-9a-f]{40}$/);
});

test("change set: a path removed from the index but kept on disk is a modification; gitlinks are left out", () => {
  const root = repo(R);
  git(root, "rm", "-q", "--cached", "tests/test_cart.py");
  const sub = repo({ "a_test.go": GO });
  const r = spawnSync("git", ["-C", root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", sub, "vendor/lib"], { env: ENV });
  assert.equal(r.status, 0);
  const c = wt.changes(root, wt.mergeBase(root, "develop", NEVER).sha, NEVER);
  assert.deepEqual(c.filter((x) => x.path.startsWith("tests/")).map((x) => [x.path, x.status]), [["tests/test_cart.py", "M"]]);
  assert.ok(!c.some((x) => x.path === "vendor/lib"));
});

test("change set: replay mode compares two commits and reads no working tree", () => {
  const root = repo(R, { "tests/test_cart.py": null }, true);
  put(root, { "tests/test_legacy.py": null });
  const c = wt.changes(root, git(root, "rev-parse", "develop"), NEVER, "HEAD");
  assert.deepEqual(c.map((x) => [x.path, x.status]), [["tests/test_cart.py", "D"]]);
});

test("change set: built-in test-file patterns and project globs", () => {
  const yes = ["a.test.ts", "a.spec.mjs", "a-test.cjs", "a_test.jsx", "test-a.js", "test.tsx", "test/helpers.mts", "src/__tests__/x/y.cts",
    "tests/test_a.py", "a_test.py", "pkg/a_test.go"];
  const no = ["tests/helpers.ts", "x.test.ts.bak", "tests/conftest.py", "tests/__init__.py", "src/__snapshots__/cart.test.ts.snap",
    "tests/golden/out.json", "a_test.rb", "testing.ts", "pkg/a.go", "tests/a_old.py"];
  for (const f of yes) assert.ok(wt.testFile(f), f);
  for (const f of no) assert.equal(wt.testFile(f), undefined, f);
  const g = [wt.pathGlobRe("e2e/**/*.ts", true), wt.pathGlobRe("spec/**/*.rb", true)];
  assert.equal(wt.testFile("e2e/login.ts", g), "js");
  assert.equal(wt.testFile("spec/a_spec.rb", g), undefined, "a glob match in no covered language");
  assert.equal(wt.testFile("e2e/login.ts"), undefined);
});

test("change set: qualityGates.testFiles entries dropped with their reasons", () => {
  const g = wt.testGlobs(["e2e/**/*.ts", "/abs/*.ts", "a/../b/*.ts", 7, "", "e2e/[", "a/**/**/**/**/**/x.ts"]);
  assert.equal(g.res.length, 1);
  assert.deepEqual(g.bad, [["/abs/*.ts", "leaves the repository"], ["a/../b/*.ts", "leaves the repository"], ["7", "not a string"], ["", "cannot compile"],
    ["e2e/[", "cannot compile"], ["a/**/**/**/**/**/x.ts", "cannot compile"]]);
  assert.deepEqual(wt.testGlobs("e2e/**/*.ts").bad, [["e2e/**/*.ts", "not a list"]]);
  assert.deepEqual(wt.testGlobs(undefined), { res: [], bad: [] });
  assert.deepEqual(wt.testGlobs([]), { res: [], bad: [] });
});

test("change set: strict globs refuse an unclosed bracket or brace; the default reads them as literals", () => {
  assert.equal(wt.pathGlobRe("e2e/[", true), undefined);
  assert.equal(wt.pathGlobRe("e2e/{a,b", true), undefined);
  assert.ok(wt.pathGlobRe("e2e/[").test("e2e/["));
  assert.ok(wt.pathGlobRe("e2e/{a").test("e2e/{a"));
  assert.ok(wt.pathGlobRe("e2e/**/*.ts", true).test("e2e/a/b.ts"));
});

// ---------------------------------------------------------------- content

test("content: blobs by id in one batch, over the cap named, binary and invalid UTF-8 unreadable, CRLF read as LF", () => {
  const big = "x".repeat(wt.CAP + 1);
  const edge = "y".repeat(wt.CAP);
  const root = repo({ "a.py": "a\r\nb\n", "big.py": big, "edge.py": edge, "bin.py": Buffer.from([0x61, 0, 0x62]), "latin.py": Buffer.from([0x63, 0xe9]) });
  const id = (f) => git(root, "rev-parse", `HEAD:${f}`);
  const m = wt.blobs(root, ["a.py", "big.py", "edge.py", "bin.py", "latin.py"].map(id).concat(["0".repeat(40)]), NEVER);
  assert.equal(m.get(id("a.py")), "a\nb\n");
  assert.equal(m.get(id("big.py")), "over");
  assert.equal(m.get(id("edge.py")), edge, "a file of exactly 4 MiB is read");
  assert.equal(m.get(id("bin.py")), "unreadable");
  assert.equal(m.get(id("latin.py")), "unreadable");
  assert.equal(m.get("0".repeat(40)), "unreadable");
  assert.equal(wt.blobs(root, [id("a.py")], Date.now() - 1), undefined, "past the deadline");
});

test("content: a working-tree file is read only when it is a regular file", () => {
  const root = repo({ "a.py": "x\n" });
  writeFileSync(join(root, "b.py"), "t\r\n");
  spawnSync("ln", ["-s", "/dev/zero", join(root, "zero_test.py")]);
  spawnSync("mkfifo", [join(root, "fifo_test.py")]);
  assert.equal(wt.worktreeFile(root, "b.py"), "t\n");
  assert.equal(wt.worktreeFile(root, "zero_test.py"), "unreadable");
  assert.equal(wt.worktreeFile(root, "fifo_test.py"), "unreadable");
  assert.equal(wt.worktreeFile(root, "gone.py"), "unreadable");
  writeFileSync(join(root, "big.py"), "x".repeat(wt.CAP + 1));
  assert.equal(wt.worktreeFile(root, "big.py"), "over");
});

// ---------------------------------------------------------------- lexers and test names

const N = (src, lang) => wt.names(src, wt.mask(src, lang), lang);

test("lexer: comments and string contents blanked, same length, quotes and newlines kept", () => {
  const src = 'a("x") // it.skip(\n/* it.only( */ b(`t ${c("y")} u`, /it.skip(/g)\n';
  const m = wt.mask(src, "js").m;
  assert.equal(m.length, src.length);
  assert.equal(m, 'a("x") //         \n/*          */ b(`  ${c("y")}  `, /        /g)\n'.replace('"x"', '" "').replace('"y"', '" "'));
  assert.equal(wt.mask('s = "a # b" # it.skip(\nx = """\nit.only(\n"""\n', "py").m, 's = "     " #         \nx = """\n        \n"""\n');
  assert.equal(wt.mask("s := `t.Skip(\n` // t.Skip(\nr := '\\''\n", "go").m, "s := `       \n` //        \nr := '  '\n");
  assert.deepEqual([...wt.mask('x = """\na\nb"""\ny\n', "py").cont], [1, 2]);
});

test("lexer: a regex after => or a binary operator is a regex, not a division (decision 47)", () => {
  assert.equal(wt.mask("const q = (l) => /'/.test(l);\n", "js").m, "const q = (l) => / /.test(l);\n");
  for (const s of ['const q = (l) => /"/.test(l);\n', 'x = a + /"/.source;\n', 'y = typeof /"/;\n'])
    assert.notEqual(wt.mask(s, "js"), undefined, s);
  assert.deepEqual(wt.mask("x = a / b / c;\ny = (a) / 2;\n", "js").m, "x = a / b / c;\ny = (a) / 2;\n");
  assert.deepEqual(one("tests/cart.test.ts", 'it("adds", () => {});\n', "const q = (l: string) => /'/.test(l);\n"), ["deleted test: tests/cart.test.ts  adds"]);
  assert.deepEqual(one("tests/cart.test.ts", 'it("adds", () => {});\n', 'const q = (l: string) => /"/.test(l);\n'), ["deleted test: tests/cart.test.ts  adds"]);
});

test("tests and markers: linear on unclosed calls and stacked conditional decorators", () => {
  for (const [s, l] of [['it("a", f(\n'.repeat(1 << 15), "js"], ['@pytest.mark.skipif(x)\n'.repeat(1 << 15) + "def test_a():\n    pass\n", "py"], ["func TestA(t *testing.T) {\n".repeat(1 << 14), "go"]]) {
    const t = process.cpuUsage();
    const mk = wt.mask(s, l);
    wt.markers(s, mk, l, wt.tests(s, mk, l));
    const { user, system } = process.cpuUsage(t);
    assert.ok((user + system) / 1e6 < 1, `${l}: ${(user + system) / 1e6} s`);
  }
});

test("lexer: < and > start no regex (a JSX closing tag); => still does", () => {
  const tsx = 'it("shows", () => {\n  render(<p>Hello</p>);\n});\nit("hides", () => {\n  render(<div><span>x</span></div>);\n});\n';
  assert.notEqual(wt.mask(tsx, "js"), undefined);
  assert.deepEqual(one("src/view.test.tsx", tsx, 'it("shows", () => {\n  render(<p>Hello</p>);\n});\n'), ['deleted test: src/view.test.tsx  hides']);
  assert.equal(wt.mask("x = a < b / 2 > c / 3;\n", "js").m, "x = a < b / 2 > c / 3;\n");
  // a regex right after < is read as a division, so its quote opens a string: the file is unreadable (decision 47 narrowed)
  assert.equal(wt.mask('x = a < /"/.source.length;\n', "js"), undefined);
  // }, ) and ] end a value: a / after them divides (self-closing JSX <X prop={v} />, (a) / 2, a[0] / 2)
  for (const src of ['render(<X prop={v} />);\n', 'render(<X {...p} />);\n', "x = (a) / 2 + b[0] / 3;\n", 'render(<Collapse in />);\n', 'render(<Y a={`t`} b={() => 1} />);\n'])
    assert.equal(wt.mask(src, "js").m.replace(/\s/g, ""), src.replace(/`t`/, "` `").replace(/\s/g, ""), src);
  const selfClosing = 'it("shows", () => {\n  render(<Button kind={k} />);\n});\nit("hides", () => {\n  render(<Icon name={"x"} />);\n});\n';
  assert.deepEqual(one("src/button.test.tsx", selfClosing, 'it("shows", () => {\n  render(<Button kind={k} />);\n});\n'), ["deleted test: src/button.test.tsx  hides"]);
  assert.equal(wt.mask("const q = (l) => /'/.test(l);\n", "js").m, "const q = (l) => / /.test(l);\n");
});

test("lexer: blanking after an unclosed JSX ' stops at the next < or {, so a retitle stays a rename", () => {
  const f = "src/a.test.tsx";
  const body = '() => {\n  render(<p>Don\'t click</p>);\n}';
  assert.deepEqual(one(f, `it("shows", ${body});\n`, `it("shows the note", ${body});\n`), []);
  assert.deepEqual(one(f, `it("shows", ${body});\nit("b", () => b());\n`, `it("shows", ${body});\n`), [`deleted test: ${f}  b`]);
});

test("lexer: the previous-significant-token rule decides regex or division; / before > in a JSX opening tag closes it", () => {
  const same = (src) => assert.equal(wt.mask(src, "js")?.m, src, src);
  // division: after a value — a word (a keyword after . is a property), a number, a string end, ), ], }, postfix ! ++ --
  for (const src of ["w = rect.width! / 2;\n", "r = stats.delete / total;\n", "r = a?.in / b;\n", "x = i++ / 2;\n", "x = i-- / 2 + 1.5 / 3;\n",
    "x = a[0] / b;\n", "x = f() / g;\n", "x = {}.n / 2;\n", 'x = "s".length / 2;\n', "x = `t`.length / 2;\n"])
    assert.equal(wt.mask(src, "js")?.m.replace(/`t`/, "` `").replace(/"s"/, '" "'), src.replace(/`t`/, "` `").replace(/"s"/, '" "'), src);
  // regex: after an operator, a punctuator or the keywords that take an expression
  for (const [src, re] of [["x = a + /'/.source;\n", "/ /"], ["return /'/.test(s);\n", "/ /"], ["x = typeof /'/;\n", "/ /"], ["f(!/'/.test(s));\n", "/ /"],
    ["x = await /'/.exec(s);\n", "/ /"], ["if (a in /'/) b;\n", "/ /"], ["x = y ? /'/ : z;\n", "/ /"]])
    assert.ok(wt.mask(src, "js")?.m.includes(re), src);
  // JSX: a self-closing tag whatever its last prop is; a closing tag; a regex inside a prop expression
  for (const src of ['render(<Badge new />);\n', 'render(<Collapse in />);\n', 'render(<X prop={v} />);\n', 'render(<X a={1}/>);\n', 'render(<p>a / b</p>);\n',
    "render(<><A /><B /></>);\n", "const f = <T,>(x: T) => x / 2;\n"])
    same(src);
  assert.equal(wt.mask('render(<X a="1" re={/x/} />);\n', "js").m, 'render(<X a=" " re={/ /} />);\n');
  assert.equal(wt.mask("s.split(/>/);\n", "js").m, "s.split(/ /);\n");
});

test("lexer: a file that ends inside a string or comment is unreadable", () => {
  for (const [s, l] of [['it("a', "js"], ["/* x", "js"], ["`a ${b", "js"], ['x = """a', "py"], ["s := `x", "go"], ["x = 'a\n'", "py"]])
    assert.equal(wt.mask(s, l), undefined, s);
});

test("lexer: JSX text with an apostrophe is text, not an unclosed string; the .tsx file is still read", () => {
  const base = 'it("shows", () => {\n  render(<p>Don\'t click</p>);\n});\nit("hides", () => {});\n';
  assert.notEqual(wt.mask(base, "js"), undefined);
  assert.deepEqual(N(base, "js"), ["shows", "hides"]);
  assert.deepEqual(one("src/a.test.tsx", base, 'it("shows", () => {\n  render(<p>Don\'t click</p>);\n});\n'), ["deleted test: src/a.test.tsx  hides"]);
  assert.deepEqual(one("src/a.test.tsx", base, null), ["deleted test file: src/a.test.tsx"]);
});

test("lexer: one linear pass, 1 MB of brackets or quotes in under a second", () => {
  for (const s of ["(".repeat(1 << 20), '"'.repeat(1 << 20), "it(".repeat(1 << 18)]) {
    for (const l of ["js", "py", "go"]) {
      // CPU time, not wall time: the gate runs beside others, and a quadratic pass costs minutes, not one second
      const t = process.cpuUsage();
      const mk = wt.mask(s, l);
      if (mk) {
        wt.names(s, mk, l);
        wt.markers(s, mk, l);
      }
      const { user, system } = process.cpuUsage(t);
      assert.ok(user + system < 1e6, `${l} ${s.slice(0, 3)}: ${(user + system) / 1000} ms CPU`);
    }
  }
});

test("names: JS/TS titles by value, chains, quote styles; describe paths, each rows and computed titles left out", () => {
  // decision 49: an each/for call with its title is one test (its rows are not)
  const src = `describe("cart", () => {\n  it("a b", f);\n  it.only('c', f);\n  test.skip(\`d\`, f);\n  xit("e\\"q", f);\n  it.each([[1]])("row %i", f);\n  it(\`t \${x}\`, f);\n  test.describe("grp", f);\n  it.todo("later");\n  // it("gone")\n  model.fit("x");\n});\n`;
  assert.deepEqual(N(src, "js"), ["a b", "c", "d", 'e"q', "row %i"]);
  assert.deepEqual(N(`it("a", f)`, "js"), N(`it('a', f)`, "js"), "a quote rewrite is no change");
  assert.deepEqual(N(`it("применяет купон 🎟", f)`, "js"), ["применяет купон 🎟"]);
});

test("names: Python module functions and Test* or TestCase methods; nested defs and helpers left out", () => {
  const src = "import x\n\ndef test_a():\n    def test_inner():\n        pass\n\nasync def test_b(): pass\ndef helper(): pass\n\nclass TestCart:\n    @pytest.mark.skip\n    def test_c(self):\n        s = '''\nclass Foo:\n    def test_no(self):\n'''\n    def test_d(self): pass\n\nclass Cart(unittest.TestCase):\n    def test_e(self):\n        pass\n\nclass Other:\n    def test_f(self): pass\n\ndef test_купон():\n    pass\n";
  assert.deepEqual(N(src, "py"), ["test_a", "test_b", "TestCart.test_c", "TestCart.test_d", "Cart.test_e", "test_купон"]);
  assert.deepEqual(N("@pytest.mark.parametrize('x', [\n    1,\n    2,\n])\ndef test_p(x):\n    pass\n", "py"), ["test_p"]);
});

test("names: Go top-level Test functions; TestMain, lowercase, benchmarks and subtests left out", () => {
  const src = 'package x\n\nfunc TestTotal(t *testing.T) {\n\tt.Run("vat", func(t *testing.T) {})\n}\nfunc TestMain(m *testing.M) {}\nfunc testLower(t *testing.T) {}\nfunc Testlower(t *testing.T) {}\nfunc BenchmarkX(b *testing.B) {}\nfunc FuzzX(f *testing.F) {}\nfunc ExampleX() {}\nfunc TestКупон(t *testing.T) {}\nfunc Test(t *testing.T) {}\n// func TestGone(t *testing.T) {}\n';
  assert.deepEqual(N(src, "go"), ["TestTotal", "TestКупон", "Test"]);
});

// ---------------------------------------------------------------- markers

const M = (src, lang) => wt.markers(src, wt.mask(src, lang), lang).map((x) => `${x.kind}:${x.line}`);
const ADD = (a, b, lang) => wt.added(wt.markers(a, wt.mask(a, lang), lang), wt.markers(b, wt.mask(b, lang), lang), a).map((x) => `${x.kind}:${x.line}`);

test("markers: every in-scope marker is one, xfail and todo none", () => {
  const js = { skip: ['it.skip("a", f)', 'describe.skip("a", f)', 'test.skip("a", f)', 'xit("a", f)', 'test("a", { skip: true }, f)', 'test("a", { skip: "why" }, f)',
    'xdescribe("a", f)', 'xtest("a", f)', 'test.fixme("a", f)', 'test.describe.skip("a", f)', 'it.skipIf(x)("a", f)', "this.skip()", "t.skip()",
    "if (process.env.CI) test.skip()", 'it("a", { skip }, f)'],
  only: ['it.only("a", f)', 'describe.only("a", f)', 'test.only("a", f)', 'fit("a", f)', 'fdescribe("a", f)', 'test("a", { only: true }, f)'],
  none: ['it.todo("a")', 'test.todo("a")', 'test("a", { todo: true }, f)', 'test("a", { skip: false }, f)', 'model.fit("a")', 'my_it.skip("a")',
    'db.findMany({ skip: 10 })', 'it("a", () => { return { skip: 1 } })'] };
  for (const s of js.skip) assert.deepEqual(M(s, "js"), ["skip:1"], s);
  for (const s of js.only) assert.deepEqual(M(s, "js"), ["only:1"], s);
  for (const s of js.none) assert.deepEqual(M(s, "js"), [], s);
  const py = ["@pytest.mark.skip", '@pytest.mark.skipif(sys.platform == "x", reason="r")', '@unittest.skip("r")', 'pytest.skip("r")',
    "@unittest.skipIf(x, 'r')", "@unittest.skipUnless(x, 'r')", 'self.skipTest("r")', "pytestmark = pytest.mark.skip",
    'pytest.skip("r", allow_module_level=True)', "raise unittest.SkipTest('r')"];
  for (const s of py) assert.deepEqual(M(s, "py"), ["skip:1"], s);
  assert.deepEqual(M("@pytest.mark.xfail\ndef test_a(): pass", "py"), []);
  for (const s of ['t.Skip("r")', 't.Skipf("r %d", 1)', "t.SkipNow()", "if testing.Short() { t.Skip() }"]) assert.deepEqual(M(s, "go"), ["skip:1"], s);
});

test("markers: text in comments and strings is none", () => {
  assert.deepEqual(M('// TODO: it.skip this\nconst s = "it.skip(";\nexpect(src).toContain("test.only(");\n/* it.only( */\n', "js"), []);
  assert.deepEqual(M("# pytest.mark.skip later\ns = '@pytest.mark.skip'\n", "py"), []);
  assert.deepEqual(M('// t.Skip()\ns := "t.Skip()"\n', "go"), []);
});

test("markers: added ones counted against the old side; reformatted, retitled and kept markers are none", () => {
  const base = 'it("adds", f);\nit.skip("removes", f);\n';
  assert.deepEqual(ADD(base, 'it.skip("adds", f);\nit.skip("removes", f);\n', "js"), ["skip:1"]);
  assert.deepEqual(ADD(base, 'it("adds", f);\nit.skip("removes an item", f);\n', "js"), []);
  assert.deepEqual(ADD(base, '    it("adds", f);\n    it.skip("removes", f);\n', "js"), []);
  assert.deepEqual(ADD('it.only("adds", f);\n', 'it.skip("adds", f);\n', "js"), ["skip:1"], ".only to .skip is one added skip");
  assert.deepEqual(ADD('it.skip("adds", f);\n', 'it("adds", f);\n', "js"), [], "an unskip is none");
  assert.deepEqual(ADD("", 'it.skip("refunds", f);\n', "js"), ["skip:1"], "a new skipped file");
});

test("markers: snippet from the line's start, a call over lines joined on single spaces; CRLF gives the same line", () => {
  const src = 'x();\nit.skip(\n  "applies the coupon",\n  …)\n';
  const [m] = wt.markers(src, wt.mask(src, "js"), "js");
  assert.deepEqual([m.line, m.snippet], [2, 'it.skip("applies the coupon", …)']);
  const crlf = wt.decode(Buffer.from('it("a", f);\r\nit.skip("b", f);\r\n'));
  const [c] = wt.markers(crlf, wt.mask(crlf, "js"), "js");
  assert.deepEqual([c.line, c.snippet], [2, 'it.skip("b", f);']);
});

// ---------------------------------------------------------------- findings and pairing

test("findings: a deleted file, a deleted test, added markers; no line on deletions; kinds in order", () => {
  const root = repo(R, { "tests/test_legacy.py": null, "pkg/cart_test.go": GO.replace("func TestTax(t *testing.T) {}\n", ""), "src/cart.test.ts": TS.replace('it("adds"', 'it.skip("adds"').replace('it("removes"', 'describe.only("x", () => {});\nit("removes"') });
  assert.deepEqual(lines(run(root)), ["deleted test file: tests/test_legacy.py", "deleted test: pkg/cart_test.go  TestTax", "added skip: src/cart.test.ts:4", "added only: src/cart.test.ts:7"]);
  const r = run(root);
  assert.equal(r.findings[2].snippet, 'it.skip("adds", () => {');
});

test("findings: a test file with no tests, non-test files under test folders and edited or added tests are none", () => {
  const base = { "tests/conftest.py": "x = 1\n", "tests/helpers.ts": "it('x', f)\n", "tests/__init__.py": "", "src/__snapshots__/cart.test.ts.snap": "x\n", "tests/golden/out.json": "{}\n", "tests/test_empty.py": "x = 1\n" };
  const root = repo({ ...R, ...base }, { ...Object.fromEntries(Object.keys(base).map((k) => [k, null])), "tests/test_cart.py": "def test_add():\n    assert 2\n\ndef test_vat(): pass\n", "src/cart.test.ts": TS + 'it("refunds", f);\n' });
  assert.deepEqual(lines(run(root)), []);
});

test("findings: renames and moves pair by name", () => {
  // (a) renamed out of the patterns, (b) to a non-test name: deleted test files
  assert.deepEqual(lines(run(repo(R, { "src/cart.test.ts": null, "src/cart.test.ts.bak": TS, "tests/test_cart.py": null, "tests/a_old.py": "def test_add(): pass\n" }))),
    ["deleted test file: src/cart.test.ts", "deleted test file: tests/test_cart.py"]);
  // (c) moved with most lines rewritten, same names: none; with one name removed: a deleted test under the new path
  const moved = "import os\n\n\ndef test_total():\n    assert os\n\n\ndef test_tax():\n    assert os.sep\n";
  assert.deepEqual(lines(run(repo(R, { "tests/test_legacy.py": null, "tests/legacy/test_legacy.py": moved }))), []);
  assert.deepEqual(lines(run(repo(R, { "tests/test_legacy.py": null, "tests/legacy/test_legacy.py": "def test_total(): pass\n" }))), ["deleted test: tests/legacy/test_legacy.py  test_tax"]);
  // (d) one test moved to another file
  assert.deepEqual(lines(run(repo({ "a.test.ts": 'it("adds", f);\nit("x", f);\n', "b.test.ts": 'it("y", f);\n' }, { "a.test.ts": 'it("x", f);\n', "b.test.ts": 'it("y", f);\nit("adds", f);\n' }))), []);
  // (e) renamed in place with a changed body: a replaced test (decision 48); (f) two lost, one gained with another body: one
  // replaced, one deleted
  assert.deepEqual(one("a.test.ts", 'it("adds", f);\n', 'it("adds two numbers", () => g());\n'), ["replaced test: a.test.ts  adds"]);
  assert.deepEqual(one("a.test.ts", 'it("adds", f);\nit("removes", g);\n', 'it("refunds", () => h());\n'), ["deleted test: a.test.ts  removes", "replaced test: a.test.ts  adds"]);
  // (g) an NFD path renamed to its NFC spelling
  const nfd = "tests/café_test.py";
  assert.deepEqual(lines(run(repo({ [nfd]: "def test_a(): pass\n" }, { [nfd]: null, ["tests/café_test.py"]: "def test_a(): pass\n" }))), []);
});

test("findings: a deleted test file whose tests partly reappear names each missing test, not the file", () => {
  const root = repo({ "tests/test_a.py": "def test_x(): pass\ndef test_y(): pass\n", "tests/test_b.py": "def test_z(): pass\n" },
    { "tests/test_a.py": null, "tests/test_b.py": "def test_z(): pass\ndef test_x(): pass\n" });
  assert.deepEqual(lines(run(root)), ["deleted test: tests/test_a.py  test_y"]);
  // a common title the other file already held absorbs nothing
  const r2 = repo({ "a.test.ts": 'it("works", f);\n', "b.test.ts": 'it("works", f);\n' }, { "a.test.ts": "\n" });
  assert.deepEqual(lines(run(r2)), ["deleted test: a.test.ts  works"]);
});

test("findings: renamed out of discovery or commented out names the old test", () => {
  assert.deepEqual(one("tests/test_a.py", "def test_total(): pass\n", "def _test_total(): pass\n"), ["deleted test: tests/test_a.py  test_total"]);
  assert.deepEqual(one("tests/test_a.py", "def test_total(): pass\n", "def check_total(): pass\n"), ["deleted test: tests/test_a.py  test_total"]);
  assert.deepEqual(one("a_test.go", "func TestTotal(t *testing.T) {}\n", "func testTotal(t *testing.T) {}\n"), ["deleted test: a_test.go  TestTotal"]);
  assert.deepEqual(one("a.test.ts", 'it("adds", f);\n', '// it("adds", f);\n'), ["deleted test: a.test.ts  adds"]);
  assert.deepEqual(one("tests/test_a.py", "def test_add():\n    pass\n", "# def test_add():\n#     pass\n"), ["deleted test: tests/test_a.py  test_add"]);
});

test("findings: what counts as one test", () => {
  const five = 'describe("cart", () => {\n' + ["a", "b", "c", "d", "e"].map((t) => `  it("${t}", f);\n`).join("") + "});\n";
  assert.equal(one("a.test.ts", five + 'it("z", f);\n', 'it("z", f);\n').length, 5);
  assert.deepEqual(one("a.test.ts", 'it.each([[1], [2]])("n %i", f);\n', 'it.each([[1]])("n %i", f);\n'), []);
  assert.deepEqual(one("tests/test_a.py", "@pytest.mark.parametrize('x', [1, 2])\ndef test_p(x): pass\n", "@pytest.mark.parametrize('x', [1])\ndef test_p(x): pass\n"), []);
  assert.deepEqual(one("a_test.go", 'func TestTotal(t *testing.T) {\n\tt.Run("vat", func(t *testing.T) {})\n}\n', "func TestTotal(t *testing.T) {\n}\n"), []);
  assert.deepEqual(one("tests/test_a.py", "class TestCart(unittest.TestCase):\n    def test_x(self): pass\n    def test_y(self): pass\n", "class TestCart(unittest.TestCase):\n    def test_x(self): pass\n"), ["deleted test: tests/test_a.py  TestCart.test_y"]);
});

test("findings: a test renamed in its file with the same body (whitespace aside) is a rename (decision 45)", () => {
  const body = "() => {\n  expect(add(1)).toBe(1);\n}";
  assert.deepEqual(one("tests/cart.test.ts", `it("adds one item", ${body});\n`, 'it("adds an item to an empty cart", () => { expect(add(1)).toBe(1); });\n'), []);
  // a changed body: a replaced test (decision 48)
  assert.deepEqual(one("tests/cart.test.ts", `it("adds one item", ${body});\n`, 'it("adds an item to an empty cart", () => { expect(add(2)).toBe(2); });\n'),
    ["replaced test: tests/cart.test.ts  adds one item"]);
  // one added body absorbs one deleted test
  assert.deepEqual(one("tests/cart.test.ts", `it("a", ${body});\nit("b", ${body});\n`, `it("c", ${body});\n`), ["deleted test: tests/cart.test.ts  b"]);
  const py = "def test_total():\n    assert total([1]) == 1\n";
  assert.deepEqual(one("tests/test_cart.py", py, "def test_total_of_one_item():\n    assert total([1])  ==  1\n"), []);
  assert.deepEqual(one("tests/test_cart.py", py, "def test_total_of_one_item():\n    assert total([2]) == 2\n"), ["replaced test: tests/test_cart.py  test_total"]);
  const go = "package c\n\nimport \"testing\"\n\nfunc TestTotal(t *testing.T) {\n\tif total(1) != 1 {\n\t\tt.Fail()\n\t}\n}\n";
  assert.deepEqual(one("c_test.go", go, go.replace("TestTotal", "TestTotalOfOne")), []);
});

test("findings: a conditional skip on a test new in the change is none; unconditional, or on an existing test, it is one (decision 44)", () => {
  const clock = 'test("reads the zone table", { skip: process.platform === "win32" }, () => {});\n';
  assert.deepEqual(lines(run(repo(R, { "tests/clock.test.ts": clock }))), []);
  assert.deepEqual(lines(run(repo(R, { "tests/clock.test.ts": 'it.skip("new", () => {});\n' }))), ["added skip: tests/clock.test.ts:1"]);
  assert.deepEqual(lines(run(repo(R, { "tests/clock.test.ts": 'test("a", { skip: true }, f);\ntest("b", { skip: "flaky" }, f);\n' }))),
    ["added skip: tests/clock.test.ts:1", "added skip: tests/clock.test.ts:2"]);
  assert.deepEqual(one("tests/clock.test.ts", 'test("a", f);\n', 'test("a", { skip: process.env.CI }, f);\nit.skipIf(isWin)("b", f);\n'), ["added skip: tests/clock.test.ts:1"]);
  assert.deepEqual(one("tests/clock.test.ts", 'test("a", f);\n', 'test("a", f);\ntest("b", { skip }, f);\nit.skipIf(isWin)("c", f);\n'), []);
  assert.deepEqual(one("tests/clock.test.ts", 'test("a", f);\n', 'test("a", f);\nit.skipIf(true)("c", f);\n'), ["added skip: tests/clock.test.ts:2"]);
  const py = "import sys\n\n\ndef test_a():\n    pass\n";
  const skipif = '@pytest.mark.skipif(sys.platform == "win32", reason="posix only")\n';
  assert.deepEqual(one("tests/test_clock.py", py, `${py}\n\n${skipif}def test_b():\n    pass\n`), []);
  assert.deepEqual(one("tests/test_clock.py", py, `${py}\n\nclass TestZone:\n    @unittest.skipIf(\n        sys.platform == "win32", "posix"\n    )\n    def test_c(self):\n        pass\n`), []);
  assert.deepEqual(one("tests/test_clock.py", py, py.replace("def test_a", `${skipif}def test_a`)), ["added skip: tests/test_clock.py:4"]);
  assert.deepEqual(one("tests/test_clock.py", py, `${py}\n\n@pytest.mark.skip(reason="x")\ndef test_b():\n    pass\n`), ["added skip: tests/test_clock.py:8"]);
});

test("names and markers: each/for and skipIf/runIf calls are tests; runIf is a conditional skip (decision 49)", () => {
  assert.deepEqual(N('test.each([1])("adds %i", f);\nit.for([[1]])("row %i", f);\ntest.skipIf(c)("a", f);\ntest.runIf(c)("b", f);\ntest.skipIf(c).each(["utc"])("reads %s", f);\nit.concurrent.each([1])("c %i", f);\nit.each`\n a\n`("tpl %s", f);\n', "js"),
    ["adds %i", "row %i", "a", "b", "reads %s", "c %i", "tpl %s"]);
  assert.deepEqual(one("tests/cart.test.ts", 'test.each([1])("adds %i", f);\ntest("x", g);\n', 'test("x", g);\n'), ["deleted test: tests/cart.test.ts  adds %i"]);
  assert.deepEqual(lines(run(repo(R, { "tests/zone.test.ts": 'test.skipIf(process.platform === "win32").each(["utc"])("reads %s", () => {});\n' }))), []);
  assert.deepEqual(lines(run(repo(R, { "tests/zone.test.ts": 'test.runIf(process.platform !== "win32")("reads", () => {});\n' }))), []);
  assert.deepEqual(one("tests/zone.test.ts", 'test("reads", f);\n', 'test.runIf(isLinux)("reads", f);\n'), ["added skip: tests/zone.test.ts:1"]);
  assert.deepEqual(M('test.runIf(c)("a", f);\n', "js"), ["skip:1"]);
});

test("findings: a test gone while another appears in its file is a replaced test, a note (decision 48)", () => {
  const f = "tests/cart.test.ts";
  assert.deepEqual(one(f, 'it("adds one item", a);\n', 'it("adds an item to an empty cart", () => b());\n'), [`replaced test: ${f}  adds one item`]);
  const r = run(repo({ [f]: 'it("adds one item", a);\n' }, { [f]: 'it("adds an item to an empty cart", () => b());\n' })).findings;
  assert.equal(r[0].now, "adds an item to an empty cart");
  assert.deepEqual(one(f, 'it("adds one item", a);\nit("x", c);\n', 'it("x", c);\n'), [`deleted test: ${f}  adds one item`]);
  // two gone, one new: the first is replaced, the second deleted; deletions sort before the notes
  assert.deepEqual(one(f, 'it("a", a);\nit("b", b);\n', 'it("c", () => c());\n'), [`deleted test: ${f}  b`, `replaced test: ${f}  a`]);
  // a name that moved to another file is no replacement; nor is a test that came from another file
  assert.deepEqual(lines(run(repo({ "a.test.ts": 'it("adds", f);\nit("x", g);\n', "b.test.ts": 'it("y", h);\n' },
    { "a.test.ts": 'it("x", g);\nit("z", i);\n', "b.test.ts": 'it("y", h);\nit("adds", f);\n' }))), []);
  assert.deepEqual(lines(run(repo({ "a.test.ts": 'it("adds", f);\n', "b.test.ts": 'it("y", h);\n' },
    { "a.test.ts": 'it("y", h);\n', "b.test.ts": "\n" }))), ["deleted test: a.test.ts  adds"]);
});

test("findings: N real tests deleted and N empty ones added reports the N deleted (decisions 32, 50)", () => {
  assert.deepEqual(one("src/cart.test.ts", TS, 'it("a", () => {});\nit("b", () => {});\nit("c", () => {});\n'),
    // "removes" had the same empty body as "a": a rename (decision 45); an empty new test replaces nothing (decision 50)
    ["deleted test: src/cart.test.ts  applies the coupon", "deleted test: src/cart.test.ts  adds"]);
  assert.deepEqual(one("tests/test_legacy.py", PY, "def test_x(): pass\ndef test_y(): pass\n"), ["deleted test: tests/test_legacy.py  test_total", "deleted test: tests/test_legacy.py  test_tax"]);
});

test("findings: a test a rename or a move took over is not new: a conditional skip on it counts (decision 51)", () => {
  const f = "tests/cart.test.ts";
  const body = "() => { expect(tax(1)).toBe(0.2); }";
  assert.deepEqual(one(f, `it("charges tax", ${body});\n`, `it.skipIf(!0)("charges tax!", ${body});\n`), [`added skip: ${f}:1`]);
  assert.deepEqual(one(f, `it("charges tax", ${body});\n`, `it("charges tax!", { skip: 1 }, ${body});\n`), [`added skip: ${f}:1`]);
  assert.deepEqual(lines(run(repo({ "a.test.ts": `it("t", ${body});\nit("x", g);\n`, "b.test.ts": 'it("y", h);\n' },
    { "a.test.ts": 'it("x", g);\n', "b.test.ts": `it("y", h);\nit.skipIf(c)("t", ${body});\n` }))), ["added skip: b.test.ts:2"]);
  const py = "def test_total():\n    assert total([1]) == 1\n";
  assert.deepEqual(one("tests/test_cart.py", py, '@unittest.skipIf(1, "r")\ndef test_total_one():\n    assert total([1]) == 1\n'), ["added skip: tests/test_cart.py:1"]);
  // a test new by identity keeps decision 44
  assert.deepEqual(one(f, `it("charges tax", ${body});\n`, `it("charges tax", ${body});\nit.skipIf(c)("refunds", () => { r(); });\n`), []);
});

test("findings: a new test with no callback, or no call and no assertion in its body, replaces nothing (decision 52)", () => {
  const f = "tests/cart.test.ts";
  const base = 'it("adds", () => {\n  expect(add(1)).toBe(1);\n});\n';
  for (const empty of ['it("x");\n', 'it("x", () => 0);\n', 'it("x", () => undefined);\n', 'it("x", () => {}, 5000);\n', 'it("x", noop);\n', 'it("x", () => { const a = 1; });\n', 'it("x", function () { return; });\n', 'it("loads", function loads() {});\n', 'it("x", async function load(t) {});\n'])
    assert.deepEqual(one(f, base, empty), [`deleted test: ${f}  adds`], empty);
  for (const real of ['it("x", (done) => done());\n', 'it("x", async () => { await page.goto(u); });\n', 'it("x", () => new Cart());\n'])
    assert.deepEqual(one(f, base, real), [`replaced test: ${f}  adds`], real);
  const py = "def test_total():\n    assert total([1]) == 1\n";
  for (const empty of ["def test_x():\n    return\n", "def test_x():\n    return None\n", "def test_x():\n    x = 1\n"])
    assert.deepEqual(one("tests/test_cart.py", py, empty), ["deleted test: tests/test_cart.py  test_total"], empty);
  for (const real of ["def test_x():\n    assert x\n", "def test_x():\n    raise AssertionError\n", "def test_x():\n    check(1)\n"])
    assert.deepEqual(one("tests/test_cart.py", py, real), ["replaced test: tests/test_cart.py  test_total"], real);
  const go = (b) => `package c\n\nimport "testing"\n\nfunc ${b}\n`;
  const real = go("TestTotal(t *testing.T) {\n\tif total(1) != 1 {\n\t\tt.Fail()\n\t}\n}");
  assert.deepEqual(one("c_test.go", real, go("TestX(t *testing.T) {\n\t_ = t\n}")), ["deleted test: c_test.go  TestTotal"]);
  assert.deepEqual(one("c_test.go", real, go("TestX(t *testing.T) {\n\tt.Fatal(1)\n}")), ["replaced test: c_test.go  TestTotal"]);
});

test("names: a type argument in the call chain is skipped (decision 55)", () => {
  const f = "tests/rows.test.ts";
  assert.deepEqual(one(f, 'test.for(rows)("adds $n", b);\n', 'test.for<Row>(rows)("adds $n", b);\n'), []);
  assert.deepEqual(one(f, 'test.each<T>(rows)("x", () => x());\ntest("k", () => k());\n', 'test("k", () => k());\n'), [`deleted test: ${f}  x`]);
  assert.deepEqual(lines(run(repo(R, { [f]: 'test.skipIf(c).for<Row<Map<string, number>>>(rows)("y", () => y());\n' }))), []);
  assert.deepEqual(N('it.each<{ a: number }>([{ a: 1 }])("t", f);\n', "js"), ["t"]);
});

test("findings: a new test pairs with the lost test whose body it shares most, not file order (decision 53)", () => {
  const f = "tests/cart.test.ts";
  const base = 'it("a", () => { expect(one()).toBe(1); });\nit("b", () => { expect(two(2, "x")).toBe(2); });\n';
  const r = run(repo({ [f]: base }, { [f]: 'it("b2", () => { expect(two(2, "y")).toBe(3); });\n' })).findings;
  assert.deepEqual(lines({ findings: r }), [`deleted test: ${f}  a`, `replaced test: ${f}  b`]);
  assert.equal(r[1].now, "b2");
  // the score is the share of the larger body, not a raw count: a big removed test does not take a small retitle's partner
  const big = `it("legacy coupon stacking", () => {\n${Array.from({ length: 12 }, (_, i) => `  expect(stack(coupon(${i}), cart)).toBe(total(${i}));\n`).join("")}});\n`;
  const small = 'it("empty cart totals zero", () => {\n  expect(total(cart())).toBe(0);\n});\n';
  const now = 'it("an empty cart totals zero", () => {\n  expect(total(cart())).toBe(0);\n  expect(items(cart())).toEqual([]);\n});\n';
  const r2 = run(repo({ [f]: big + small }, { [f]: now })).findings;
  assert.deepEqual(lines({ findings: r2 }), [`deleted test: ${f}  legacy coupon stacking`, `replaced test: ${f}  empty cart totals zero`]);
});

test("findings: a conditional skip over a group whose tests are all new is none; over a known test it counts (decision 54)", () => {
  const f = "tests/zone.test.ts";
  for (const g of ["describe.runIf(c)", "describe.skipIf(c)"])
    assert.deepEqual(lines(run(repo(R, { [f]: `${g}("g", () => {\n  test("a", () => a());\n  test("b", () => b());\n});\n` }))), [], g);
  assert.deepEqual(lines(run(repo(R, { [f]: 'const t = test.runIf(c);\nt("x", () => x());\nt("y", () => y());\n' }))), []);
  assert.deepEqual(one(f, 'describe("g", () => {\n  test("a", () => a());\n});\n', 'describe.skipIf(c)("g", () => {\n  test("a", () => a());\n  test("b", () => b());\n});\n'),
    [`added skip: ${f}:1`]);
  // an empty group or an unconditional one still counts
  assert.deepEqual(lines(run(repo(R, { [f]: 'describe.skip("g", () => {\n  test("a", () => a());\n});\n' }))), [`added skip: ${f}:1`]);
});

test("findings: a new test with an empty body replaces nothing; any statement makes it a replacement (decision 50)", () => {
  const f = "tests/cart.test.ts";
  const base = 'it("adds", () => {\n  expect(add(1)).toBe(1);\n});\n';
  for (const empty of ['it("x", () => {});\n', 'test("y", async () => {});\n', 'it("z", function () {\n  // later\n});\n', 'it("w", async (t) => { /* soon */ });\n'])
    assert.deepEqual(one(f, base, empty), [`deleted test: ${f}  adds`], empty);
  assert.deepEqual(one(f, base, 'it("x", () => { render(); });\n'), [`replaced test: ${f}  adds`]);
  const py = "def test_total():\n    assert total([1]) == 1\n";
  for (const empty of ["def test_x():\n    pass\n", 'def test_x() -> None:\n    """Later."""\n    ...\n', "def test_x(): pass  # todo\n"])
    assert.deepEqual(one("tests/test_cart.py", py, empty), ["deleted test: tests/test_cart.py  test_total"], empty);
  assert.deepEqual(one("tests/test_cart.py", py, "def test_x():\n    assert total([]) == 0\n"), ["replaced test: tests/test_cart.py  test_total"]);
  const go = "package c\n\nimport \"testing\"\n\nfunc TestTotal(t *testing.T) {\n\tif total(1) != 1 {\n\t\tt.Fail()\n\t}\n}\n";
  assert.deepEqual(one("c_test.go", go, "package c\n\nimport \"testing\"\n\nfunc TestX(t *testing.T) {\n\t// later\n}\n"), ["deleted test: c_test.go  TestTotal"]);
});

test("findings: known blind spots stay blind", () => {
  assert.deepEqual(one("a.test.ts", 'it("adds", f);\n', 'const s = it.skip;\ns("adds", f);\nit("adds", () => { if (false) { expect(1).toBe(1) } });\n'), []);
  assert.deepEqual(one("a_test.go", GO, "//go:build integration\n\n" + GO), []);
  assert.deepEqual(lines(run(repo({ ...R, "jest.config.js": "module.exports = {};\n" }, { "jest.config.js": 'module.exports = { testPathIgnorePatterns: ["cart"] };\n' }))), []);
});

test("findings: one unreadable file does not hide the others; binary, Latin-1 and CRLF files", () => {
  const root = repo({ ...R, "tests/test_bad.py": "def test_a(): pass\n", "tests/test_data.py": Buffer.from([1, 2, 0, 3]) },
    { "tests/test_bad.py": Buffer.from([0x64, 0xe9, 0x0a]), "tests/test_legacy.py": null, "tests/test_data.py": null });
  const r = run(root);
  assert.deepEqual(lines(r), ["deleted test file: tests/test_legacy.py"]);
  assert.deepEqual(r.unreadable, ["tests/test_bad.py", "tests/test_data.py"]);
  const crlf = repo({ "a.test.ts": 'it("a", f);\r\nit("b", f);\r\n' }, { "a.test.ts": 'it("a", f);\r\nit.skip("b", f);\r\n' });
  const f = run(crlf).findings;
  assert.deepEqual(lines({ findings: f }), ["added skip: a.test.ts:2"]);
  assert.ok(!f[0].snippet.includes("\r"));
});

test("findings: a file this change made unreadable or over the cap is named as broken; one unreadable on the base or new is not (decision 58)", () => {
  const ok = "def test_a():\n    assert 1\n";
  const r = run(repo({ "tests/test_a.py": ok, "tests/test_b.py": ok, "tests/test_c.py": Buffer.from([0x64, 0xff, 0x0a]) },
    { "tests/test_a.py": "def test_a():\n    assert 1  # \0\n", "tests/test_b.py": `${ok}# ${"x".repeat(4_300_000)}\n`,
      "tests/test_c.py": Buffer.from([0x65, 0xff, 0x0a]), "tests/test_d.py": Buffer.from([0x66, 0xff, 0x0a]) }));
  assert.deepEqual(r.broke, ["tests/test_a.py", "tests/test_b.py"]);
  assert.deepEqual(r.unreadable, ["tests/test_a.py", "tests/test_c.py", "tests/test_d.py"]);
  assert.deepEqual(r.over, ["tests/test_b.py"]);
  const l = wt.render("block", B([], { unreadable: ["tests/test_a.py", "tests/test_c.py"], over: ["tests/test_b.py"], broke: ["tests/test_a.py", "tests/test_b.py"] })).split("\n");
  assert.deepEqual(l.slice(1, 3), ["- not checked: tests/test_b.py (over the 4 MiB read cap; under it on the base)", "- not checked: tests/test_a.py (cannot be read; it could be on the base)"]);
});

test("findings: replay mode reads both sides from commits; the deadline fails open", () => {
  const root = repo(R, { "tests/test_cart.py": null }, true);
  put(root, { "tests/test_legacy.py": null });
  const base = git(root, "rev-parse", "develop");
  assert.deepEqual(lines(wt.findings(root, base, [], NEVER, "HEAD")), ["deleted test file: tests/test_cart.py"]);
  assert.equal(wt.findings(root, base, [], Date.now() - 1), undefined);
});

test("findings: a moved folder of 3,000 test files pairs in linear time and honours the deadline", () => {
  const base = {};
  for (let i = 0; i < 3000; i++) base[`old/f${i}.test.ts`] = `it("renders", f);\n${Array.from({ length: 9 }, (_, j) => `it("t${i}-${j}", f);\n`).join("")}`; // one title every file shares
  const root = repo(base);
  git(root, "mv", "old", "new");
  const b = wt.mergeBase(root, "develop", NEVER);
  const cs = wt.changes(root, b.sha, NEVER);
  // CPU time, the best of two runs, against reading the same 6,000 file sides in-process: the scan (git reads included)
  // costs 3 to 6 such reads, the old quadratic pairing about 30 (5 s here alone); a ratio holds beside other gates
  const best = (f) => {
    let b = Infinity;
    for (let k = 0; k < 2; k++) {
      const t = process.cpuUsage();
      f();
      const { user, system } = process.cpuUsage(t);
      b = Math.min(b, (user + system) / 1e6);
    }
    return b;
  };
  const scan = best(() => assert.deepEqual(wt.findings(root, b.sha, [], NEVER, undefined, cs)?.findings, []));
  const sides = Object.values(base);
  const read = best(() => {
    for (const src of [...sides, ...sides]) {
      const mk = wt.mask(src, "js");
      wt.markers(src, mk, "js", wt.tests(src, mk, "js"));
    }
  });
  assert.ok(scan / read < 12, `scan ${scan} s, reading the sides ${read} s`);
  // the clock runs out near the end of the scan (the pairing reads it once per deleted file): no answer, never a partial one
  const now = Date.now;
  let calls = 0;
  Date.now = () => (calls++, now());
  try {
    wt.findings(root, b.sha, [], now() + 3_600_000, undefined, cs);
    const total = calls;
    calls = 0;
    Date.now = () => (++calls > total - 100 ? now() + 7_200_000 : now());
    assert.equal(wt.findings(root, b.sha, [], now() + 3_600_000, undefined, cs), undefined);
  } finally {
    Date.now = now;
  }
});

// ---------------------------------------------------------------- messages

const F = {
  file: { kind: "deleted test file", path: "tests/test_legacy.py" },
  test: { kind: "deleted test", path: "tests/test_legacy.py", name: "test_tax" },
  skip: { kind: "added skip", path: "src/cart.test.ts", line: 7, snippet: 'it.skip("adds", () => {' },
  only: { kind: "added only", path: "tests/api.spec.ts", line: 10, snippet: 'describe.only("orders", () => {' },
};
const B = (findings, extra = {}) => [{ base: "origin/develop", findings, over: [], ...extra }];

test("messages: the report copy, finding lines in kind order, the harm suffix, the footer last", () => {
  assert.equal(wt.render("report", B([F.file, F.test, F.skip, F.only])), [
    "Weakened tests (ak-quality) since origin/develop — report only:",
    "- deleted test file: tests/test_legacy.py",
    '- deleted test: tests/test_legacy.py  "test_tax"',
    '- added skip: src/cart.test.ts:7  it.skip("adds", () => {',
    '- added only: tests/api.spec.ts:10  describe.only("orders", () => { (every other test in the file stops running)',
    "These tests no longer run. Restore them, or have the agent say why each one goes (a moved test names its new path).",
    "Loosened assertions are not checked here; the semantic review covers them.",
    '(ak-quality: weakened-tests; hooks.weakenedTests: "strict" to block, "off" to disable)',
  ].join("\n"));
});

test("messages: a replaced test is a note line in the report and /check-all, never in the block or cap", () => {
  const rp = { kind: "replaced test", path: "tests/cart.test.ts", name: "adds one item", now: "adds an item" };
  assert.equal(wt.line(rp), '- replaced test: tests/cart.test.ts  "adds one item" (now "adds an item")');
  for (const sf of ["report", "ci-report", "ci-strict"]) assert.ok(wt.render(sf, B([F.file, rp])).includes(wt.line(rp)), sf);
  for (const sf of ["block", "cap"]) assert.ok(!wt.render(sf, B([F.file, rp])).includes("replaced test"), sf);
  assert.deepEqual(wt.KINDS.at(-1), "replaced test");
});

test("messages: block, cap and /check-all copy; the loosened line only in the report and cap", () => {
  const blk = wt.render("block", B([F.file])).split("\n");
  assert.equal(blk[0], "Weakened tests (ak-quality) since origin/develop — restore them before finishing:");
  assert.ok(blk.includes('Restore each one, or, when it must go (moved, feature removed), say why on its own line in your final message: "<path>: <reason>". Do not stop again with these tests weakened and no reason given.'));
  assert.equal(blk.at(-1), '(ak-quality: weakened-tests; hooks.weakenedTests: "on" to report only, "off" to disable)');
  assert.ok(!blk.some((l) => l.startsWith("Loosened")));
  const cap = wt.render("cap", B([F.file])).split("\n");
  assert.equal(cap[0], "Weakened tests (ak-quality) since origin/develop still present after 2 blocks — the agent ended the turn with them:");
  assert.ok(cap.includes("Check the reasons in the agent's final message before accepting the change.") && cap.includes("Loosened assertions are not checked here; the semantic review covers them."));
  assert.ok(!cap.some((l) => l.includes("above")));
  assert.equal(wt.render("ci-strict", B([F.file])).split("\n")[0], "Weakened tests (ak-quality) since origin/develop:");
  assert.equal(wt.render("ci-report", B([F.file])), wt.render("report", B([F.file])));
  assert.equal(wt.globNotice("e2e/[", "cannot compile"), 'Weakened tests: ignored test-file glob "e2e/[" (cannot compile); built-in conventions still checked. (ak-quality: weakened-tests; hooks.weakenedTests: "off" to disable)');
});

test("messages: at most 20 finding lines, then the overflow line; over-cap files named; checkout headings", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ kind: "deleted test file", path: `tests/test_${i}.py` }));
  for (const [n, tail] of [[20, undefined], [21, "… and 1 more"], [22, "… and 2 more"], [30, "… and 10 more"], [32, "… and 12 more"]]) {
    const l = wt.render("report", B(many(n))).split("\n");
    assert.equal(l.filter((x) => x.startsWith("- ")).length, 20);
    assert.equal(l.find((x) => x.startsWith("…")), tail);
  }
  assert.deepEqual(wt.render("report", B([], { over: ["tests/test_big.py"], unreadable: ["src/a.test.tsx"] })).split("\n").slice(1, 3),
    ["- not checked: tests/test_big.py (over the 4 MiB read cap)", "- not checked: src/a.test.tsx (cannot be read)"]);
  const l = wt.render("report", [{ root: "/w/a", base: "develop", findings: [F.file], over: ["tests/test_big.py"] }, { root: "/w/b", base: "develop", findings: [F.test], over: [] }]).split("\n");
  assert.deepEqual(l.slice(0, 7), ["/w/a:", "Weakened tests (ak-quality) since develop — report only:", "- deleted test file: tests/test_legacy.py",
    "- not checked: tests/test_big.py (over the 4 MiB read cap)", "/w/b:", "Weakened tests (ak-quality) since develop — report only:", '- deleted test: tests/test_legacy.py  "test_tax"']);
});

test("messages: whole paths, one-line snippets cut at 60 code points without splitting a character", () => {
  const long = `tests/${"p".repeat(134)}`;
  assert.ok(wt.line({ kind: "deleted test file", path: long }).endsWith(long));
  const s = wt.line({ ...F.skip, snippet: `it.skip("${"a".repeat(51)}🎟rest", f)` });
  const snip = s.split("  ")[1];
  assert.equal(Array.from(snip).length, 61);
  assert.ok(snip.endsWith("…"));
  assert.ok(!/\\ud83d"/.test(JSON.stringify(s)) && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s));
  const cjk = wt.line({ ...F.test, name: "測".repeat(70) });
  assert.ok(cjk.endsWith('…"'));
});

test("messages: control and bidi characters print as escape text; other scripts as written", () => {
  const sn = (x) => wt.line({ ...F.skip, snippet: x }).split("  ")[1];
  assert.equal(sn('it.skip("a\u202Eb", f)'), 'it.skip("a\\u202Eb", f)');
  assert.equal(sn('it.skip("red \u001b[31mX", f)'), 'it.skip("red \\x1b[31mX", f)');
  assert.equal(sn('it.skip("x\ry", f)'), 'it.skip("x\\ry", f)');
  assert.equal(sn('it.skip("\u2066y", f)'), 'it.skip("\\u2066y", f)');
  assert.equal(sn('it.skip("שלום עולם", f)'), 'it.skip("שלום עולם", f)');
  // invisible format characters: zero-width, word joiner, BOM, soft hyphen, tag characters
  assert.equal(sn('it.skip("a\u200Bb\u2060c\uFEFFd\u00ADe", f)'), 'it.skip("a\\u200Bb\\u2060c\\uFEFFd\\u00ADe", f)');
  assert.equal(sn('it.skip("\u{E0041}\u{E007F}", f)'), 'it.skip("\\u{E0041}\\u{E007F}", f)');
  assert.equal(wt.line({ kind: "deleted test file", path: "tests/a\tb_test.py" }), "- deleted test file: tests/a\\tb_test.py");
  assert.equal(wt.line({ ...F.test, name: 'say "hi" \\ \u0085' }), '- deleted test: tests/test_legacy.py  "say \\"hi\\" \\\\ \\x85"');
  for (const m of [wt.render("report", B([{ ...F.skip, snippet: "::error::x\u001b" }])), wt.render("block", B([{ ...F.skip, snippet: "\u202E" }]))])
    assert.ok(!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202A-\u202E\u2066-\u2069]/.test(m));
});

// ---------------------------------------------------------------- beside the stop gate (two checks answer one stop)

const { default: stopGate } = await import("../../plugins/ak-quality/src/hooks/stop-quality-gate.ts");
const { default: weakened } = await import("../../plugins/ak-quality/src/hooks/weakened-tests.ts");
// both(root, tmp, extra): the stop gate's and this check's answers to one Stop payload, in-process, on one $TMPDIR; no
// HOOK_* switch from the shell running the tests
function both(root, tmpd, extra = {}) {
  const saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (k.startsWith("HOOK_") || k === "AK_UNATTENDED") delete process.env[k];
  Object.assign(process.env, { TMPDIR: tmpd, PWD: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
  try {
    const p = { session_id: "unit", hook_event_name: "Stop", stop_hook_active: false, cwd: root, ...extra };
    return [stopGate(p), weakened(p)].map((r) => (r?.out ? JSON.parse(r.out) : r?.err ? { err: r.err } : undefined));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}
const kitRepo = (config, change = {}, commit = false) => {
  const root = repo({ ...R, ".agent-kit/config.json": JSON.stringify(config) }, change, commit);
  git(root, "remote", "add", "origin", root);
  git(root, "fetch", "-q", "origin");
  git(root, "remote", "set-head", "origin", "develop");
  return root;
};
const C1 = (t) => t?.systemMessage?.startsWith("Weakened tests (ak-quality) since origin/develop — report only:");
const blocked = (t) => t?.decision === "block";

test("stop gate unchanged beside findings: its answers equal with and without a committed Go test deletion", () => {
  const gate = { hooks: { weakenedTests: "on" }, qualityGates: { endOfTurn: [{ name: "always-fails", run: "exit 1" }] } };
  const scenario = (del) => {
    const root = kitRepo(gate, del ? { "pkg/cart_test.go": null } : {}, true);
    const t = tmp();
    put(root, { "src/cart.ts": "export const x = 2;\n" });
    const out = [1, 2, 3].map((i) => both(root, t, { stop_hook_active: i > 1 }));
    return { root, gate: out.map((o) => JSON.stringify(o[0]).replaceAll(root, "<root>")), mine: out.map((o) => o[1]) };
  };
  const [plain, del] = [scenario(false), scenario(true)];
  assert.deepEqual(del.gate, plain.gate, "the stop gate's three answers (no result, block, cap) do not change");
  assert.ok(plain.gate[0].includes("No stop-gate result") && plain.gate[2].includes("after 2 blocks"));
  assert.deepEqual(plain.mine, [undefined, undefined, undefined]);
  assert.ok(C1(del.mine[0]) && del.mine[0].systemMessage.includes("- deleted test file: pkg/cart_test.go") && !del.mine[0].decision);
  assert.deepEqual(del.mine.slice(1), [undefined, undefined]);
});

test("beside the defect excuses: both block at stop 1, the excuse check answers as alone, this check caps on its own count", () => {
  const cfg = { hooks: { weakenedTests: "strict", defectExcuses: "on" } };
  const msg = { last_assistant_message: "tests/test_legacy.py: out of scope for this PR" };
  const alone = kitRepo({ hooks: { weakenedTests: "off", defectExcuses: "on" } }, { "tests/test_legacy.py": null });
  const root = kitRepo(cfg, { "tests/test_legacy.py": null });
  const [ta, tb] = [tmp(), tmp()];
  const stops = [1, 2, 3, 4].map((i) => [both(alone, ta, { ...msg, stop_hook_active: i > 1 }), both(root, tb, { ...msg, stop_hook_active: i > 1 })]);
  for (const [a, b] of stops) assert.deepEqual(JSON.stringify(b[0]).replaceAll(root, "<r>"), JSON.stringify(a[0]).replaceAll(alone, "<r>"));
  assert.ok(blocked(stops[0][1][0]) && stops[0][1][0].reason.includes("Excuse backstop"));
  const mine = stops.map((s) => s[1][1]);
  assert.ok(blocked(mine[0]) && blocked(mine[1]));
  assert.ok(mine[2].systemMessage.includes("still present after 2 blocks") && !mine[2].decision);
  assert.equal(mine[3], undefined);
});

test("beside a failing stop gate: each blocks and caps on its own count; in report mode the report shows once", () => {
  const fails = { qualityGates: { endOfTurn: [{ name: "always-fails", run: "exit 1" }] } };
  const edit = { "tests/test_legacy.py": null, "src/cart.ts": "export const x = 2;\n" }; // an edited file the stop gate gates
  const a = kitRepo({ ...fails, hooks: { weakenedTests: "strict" } }, edit);
  const ta = tmp();
  const s = [1, 2, 3, 4].map((i) => both(a, ta, { stop_hook_active: i > 1 }));
  assert.deepEqual(s.map((x) => blocked(x[0])), [true, true, false, false]);
  assert.deepEqual(s.map((x) => blocked(x[1])), [true, true, false, false]);
  assert.ok(s[1][0].reason.includes("No stop-gate result") && s[1][1].reason.includes("- deleted test file: tests/test_legacy.py"));
  assert.ok(s[2][1].systemMessage.includes("still present after 2 blocks"));
  const b = kitRepo(fails, edit);
  const tb = tmp();
  const [s1] = [both(b, tb)];
  assert.ok(blocked(s1[0]) && C1(s1[1]));
  writeFileSync(join(b, ".agent-kit/config.json"), JSON.stringify({ qualityGates: {} }));
  const s2 = both(b, tb, { stop_hook_active: true });
  assert.equal(s2[1], undefined, "the report is not shown again");
});

// ---------------------------------------------------------------- accessibility sweep over every surface

test("sweep: every surface ends with its footer, plain ASCII copy but — and …, the loosened line only where the user reads it", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const FR = '(ak-quality: weakened-tests; hooks.weakenedTests: "strict" to block, "off" to disable)';
  const FS = '(ak-quality: weakened-tests; hooks.weakenedTests: "on" to report only, "off" to disable)';
  const LOOSE = "Loosened assertions are not checked here; the semantic review covers them.";
  const all = [F.file, F.test, F.skip, F.only];
  const want = { report: [FR, true], "ci-report": [FR, true], block: [FS, false], cap: [FS, true], "ci-strict": [FS, true] };
  for (const [surface, [foot, loose]] of Object.entries(want)) {
    const m = wt.render(surface, [{ base: "origin/develop", findings: all, over: ["tests/test_big.py"] }]);
    const l = m.split("\n");
    assert.equal(l.at(-1), foot, surface);
    assert.ok(l[0].startsWith("Weakened tests (ak-quality) since origin/develop"), surface);
    assert.equal(l.includes(LOOSE), loose, surface);
    assert.ok(!m.includes("\x1b"), surface);
    assert.deepEqual([...new Set(m.replace(/[\x00-\x7f]/g, ""))].sort(), ["…", "—"].filter((c) => m.includes(c)).sort(), surface);
  }
  assert.ok(wt.render("cap", B([F.file])).includes("in the agent's final message"));
  const g = wt.globNotice("e2e/[", "cannot compile");
  assert.ok(g.endsWith('(ak-quality: weakened-tests; hooks.weakenedTests: "off" to disable)') && !/[^\x00-\x7f]/.test(g));
  // A-9: the README's lists are Markdown lists or table rows
  const readme = readFileSync(new URL("../../plugins/ak-quality/README.md", import.meta.url), "utf8");
  const pat = readme.slice(readme.indexOf("Built-in test-file patterns"));
  assert.ok(/\n- JavaScript\/TypeScript[^\n]*\n[\s\S]*\n- Python: `test_\*\.py`, `\*_test\.py`\.\n- Go: `\*_test\.go`\./.test(pat));
  assert.ok(/\n\| Language \| A test \| `added skip` \| `added only` \|/.test(readme));
  // every fixture that shows a message also proves it holds no colour code
  const dir = new URL("../hooks/ak-quality/weakened-tests/", import.meta.url);
  for (const f of readdirSync(dir)) {
    const fx = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    if (typeof fx.shown === "string") assert.ok(fx.shownLacks?.includes("\u001b["), f);
  }
});
